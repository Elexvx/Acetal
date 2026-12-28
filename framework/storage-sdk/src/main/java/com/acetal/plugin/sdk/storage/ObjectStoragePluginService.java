/**
 * 对象存储插件通用服务：负责配置持久化、凭据加密存储、连通性测试、默认写入后端切换与 BlobStorageProviderPort 实现。
 *
 * <p>Shared runtime service for object storage plugins managing settings persistence, encrypted
 * credentials, connection testing, active backend routing, and BlobStorageProviderPort operations.
 */
package com.acetal.plugin.sdk.storage;

import com.acetal.platform.common.AuditPort;
import com.acetal.platform.common.BlobStorageProviderPort;
import com.acetal.platform.common.BlobStorageRoutingPort;
import com.acetal.platform.common.SecretStorePort;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

public final class ObjectStoragePluginService implements BlobStorageProviderPort, AutoCloseable {
    /** 插件静态描述符（表名与后端标识在编译期固定，杜绝动态 SQL 注入）。 Static plugin descriptor. */
    public record Descriptor(
            String pluginId,
            String backendId,
            String displayName,
            String tableName,
            String defaultRegion,
            boolean defaultPathStyleAccess) {
        public Descriptor {
            if (pluginId == null || !pluginId.matches("^[a-z][a-z0-9-]{1,62}$")) {
                throw new IllegalArgumentException("Invalid pluginId: " + pluginId);
            }
            if (backendId == null || !backendId.matches("^[a-z][a-z0-9_-]{1,31}$")) {
                throw new IllegalArgumentException("Invalid backendId: " + backendId);
            }
            if (tableName == null || !tableName.matches("^plugin_[a-z0-9_]{1,55}_settings$")) {
                throw new IllegalArgumentException("Invalid tableName: " + tableName);
            }
            displayName = (displayName == null || displayName.isBlank()) ? pluginId : displayName;
            defaultRegion =
                    (defaultRegion == null || defaultRegion.isBlank())
                            ? "us-east-1"
                            : defaultRegion;
        }

        public String secretContext() {
            return "plugin:" + pluginId + "/credentials";
        }
    }

    /** 面向前端管理页的脱敏配置视图。 Sanitized settings view for the admin UI. */
    public record SettingsView(
            String pluginId,
            String backendId,
            String displayName,
            boolean enabled,
            boolean activeDefault,
            boolean configured,
            String activeWriteBackend,
            boolean isActiveWriteBackend,
            long version,
            String endpoint,
            String region,
            String bucket,
            String keyPrefix,
            boolean pathStyleAccess,
            boolean accessKeyConfigured,
            boolean secretKeyConfigured,
            String accessKeyMasked,
            Instant updatedAt) {}

    /** 前端提交的配置更新请求。 Settings update payload submitted by admin UI. */
    public record SettingsUpdate(
            Long expectedVersion,
            boolean enabled,
            boolean activeDefault,
            String endpoint,
            String region,
            String bucket,
            String keyPrefix,
            boolean pathStyleAccess,
            String accessKey,
            String secretKey) {}

    /** 连通性测试请求（支持测试未保存的表单参数）。 Connection test payload supporting unsaved form values. */
    public record ConnectionTestRequest(
            String endpoint,
            String region,
            String bucket,
            String keyPrefix,
            Boolean pathStyleAccess,
            String accessKey,
            String secretKey) {}

    /** 连通性测试响应。 Connection test result with latency. */
    public record ConnectionTestResult(boolean ok, String detail, long latencyMs) {}

    private record Row(
            boolean enabled,
            boolean activeDefault,
            String endpoint,
            String region,
            String bucket,
            String keyPrefix,
            boolean pathStyleAccess,
            long version,
            Instant updatedAt) {}

    private record Credentials(String accessKey, String secretKey) {
        boolean complete() {
            return !accessKey.isBlank() && !secretKey.isBlank();
        }
    }

    private final Descriptor descriptor;
    private final JdbcClient jdbc;
    private final SecretStorePort secrets;
    private final BlobStorageRoutingPort routing;
    private final AuditPort audit;

    public ObjectStoragePluginService(
            Descriptor descriptor,
            JdbcClient jdbc,
            SecretStorePort secrets,
            BlobStorageRoutingPort routing,
            AuditPort audit) {
        this.descriptor = Objects.requireNonNull(descriptor, "descriptor");
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc");
        this.secrets = Objects.requireNonNull(secrets, "secrets");
        this.routing = Objects.requireNonNull(routing, "routing");
        this.audit = Objects.requireNonNull(audit, "audit");
        ensureRow();
        activateIfConfiguredDefault();
    }

    @Override
    public String backendId() {
        return descriptor.backendId();
    }

    @Override
    public String displayName() {
        return descriptor.displayName();
    }

    @Override
    public StagedUpload stage(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        return requireClient().stage(key, objectKey, source, maximumBytes);
    }

    @Override
    public InputStream open(UUID key, String objectKey) throws IOException {
        return requireClient().open(key, objectKey);
    }

    @Override
    public void delete(UUID key, String objectKey) throws IOException {
        requireClient().delete(key, objectKey);
    }

    @Override
    public HealthStatus healthCheck() {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        if (!row.enabled()) {
            return new HealthStatus(false, "disabled");
        }
        if (!isConfigured(row, creds)) {
            return new HealthStatus(false, "not_configured");
        }
        return buildClient(row, creds).healthCheck();
    }

    @Override
    public Optional<String> presignedDownloadUrl(UUID key, String objectKey, Duration ttl) {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        if (!isConfigured(row, creds)) return Optional.empty();
        return buildClient(row, creds).presignedDownloadUrl(key, objectKey, ttl);
    }

    /** 插件停用或卸载时，若自身是当前默认写入后端则安全回退到 local。 Resets active backend to local on close. */
    @Override
    public void close() {
        routing.resetToLocalDefaultIfActive(descriptor.backendId());
    }

    /** 读取脱敏后的当前插件配置视图。 Reads the sanitized settings view. */
    public SettingsView settings() {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        return toView(row, creds);
    }

    /** 保存配置、加密凭据并实时同步默认写入后端路由。 Saves settings, encrypts secrets, and updates routing. */
    public SettingsView updateSettings(String actor, SettingsUpdate input) {
        if (input == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "storageSettingsInvalid");
        }
        Row current = loadRow();
        if (input.expectedVersion() != null && input.expectedVersion() != current.version()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "staleRecord");
        }

        String endpoint = trimOrEmpty(input.endpoint()).replaceAll("/+$", "");
        String region = trimOrEmpty(input.region());
        if (region.isEmpty()) region = descriptor.defaultRegion();
        String bucket = trimOrEmpty(input.bucket());
        String keyPrefix = trimOrEmpty(input.keyPrefix()).replaceAll("^/+|/+$", "");

        if (!endpoint.isEmpty()) {
            validateEndpoint(endpoint);
        }
        if (bucket.length() > 128 || keyPrefix.length() > 128 || region.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "storageSettingsInvalid");
        }

        Credentials existingCreds = loadCredentials();
        String nextAccessKey =
                isBlank(input.accessKey()) ? existingCreds.accessKey() : input.accessKey().trim();
        String nextSecretKey =
                isBlank(input.secretKey()) ? existingCreds.secretKey() : input.secretKey().trim();
        Credentials nextCreds = new Credentials(nextAccessKey, nextSecretKey);

        boolean configured = !endpoint.isEmpty() && !bucket.isEmpty() && nextCreds.complete();
        boolean nextEnabled = input.enabled();
        boolean nextActiveDefault = nextEnabled && input.activeDefault();
        if (nextEnabled && !configured) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "storageSettingsIncomplete");
        }

        if (!isBlank(input.accessKey()) || !isBlank(input.secretKey())) {
            saveCredentials(nextCreds);
        }

        Instant now = Instant.now();
        int updated =
                jdbc.sql(
                                "UPDATE "
                                        + descriptor.tableName()
                                        + " SET enabled = :enabled, active_default = :activeDefault,"
                                        + " endpoint = :endpoint, region = :region, bucket = :bucket,"
                                        + " key_prefix = :keyPrefix, path_style_access = :pathStyle,"
                                        + " version = version + 1, updated_at = :updatedAt"
                                        + " WHERE id = 1 AND version = :expectedVersion")
                        .param("enabled", nextEnabled)
                        .param("activeDefault", nextActiveDefault)
                        .param("endpoint", endpoint)
                        .param("region", region)
                        .param("bucket", bucket)
                        .param("keyPrefix", keyPrefix)
                        .param("pathStyle", input.pathStyleAccess())
                        .param("updatedAt", java.sql.Timestamp.from(now))
                        .param("expectedVersion", current.version())
                        .update();
        if (updated != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "staleRecord");
        }

        if (nextActiveDefault) {
            routing.activatePluginWriteBackend(descriptor.backendId());
        } else {
            routing.resetToLocalDefaultIfActive(descriptor.backendId());
        }

        audit.append(actor, descriptor.pluginId() + ".settings.updated", null);
        return toView(loadRow(), nextCreds);
    }

    /** 将本插件切换为当前默认文件写入后端。 Activates this plugin as the active default write backend. */
    public SettingsView activateAsDefault(String actor) {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        if (!row.enabled() || !isConfigured(row, creds)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "storageSettingsIncomplete");
        }
        jdbc.sql(
                        "UPDATE "
                                + descriptor.tableName()
                                + " SET active_default = TRUE, version = version + 1,"
                                + " updated_at = CURRENT_TIMESTAMP WHERE id = 1")
                .update();
        routing.activatePluginWriteBackend(descriptor.backendId());
        audit.append(actor, descriptor.pluginId() + ".activated", null);
        return toView(loadRow(), creds);
    }

    /** 使用表单输入或已保存配置执行实时 Bucket HEAD 连通性测试。 Tests live bucket connectivity. */
    public ConnectionTestResult testConnection(ConnectionTestRequest request) {
        Row row = loadRow();
        Credentials saved = loadCredentials();
        String endpoint =
                (request != null && !isBlank(request.endpoint()))
                        ? request.endpoint().trim().replaceAll("/+$", "")
                        : row.endpoint();
        String region =
                (request != null && !isBlank(request.region()))
                        ? request.region().trim()
                        : row.region();
        String bucket =
                (request != null && !isBlank(request.bucket()))
                        ? request.bucket().trim()
                        : row.bucket();
        String keyPrefix =
                (request != null && request.keyPrefix() != null)
                        ? request.keyPrefix().trim()
                        : row.keyPrefix();
        boolean pathStyle =
                (request != null && request.pathStyleAccess() != null)
                        ? request.pathStyleAccess()
                        : row.pathStyleAccess();
        String accessKey =
                (request != null && !isBlank(request.accessKey()))
                        ? request.accessKey().trim()
                        : saved.accessKey();
        String secretKey =
                (request != null && !isBlank(request.secretKey()))
                        ? request.secretKey().trim()
                        : saved.secretKey();

        if (endpoint.isEmpty() || bucket.isEmpty() || accessKey.isEmpty() || secretKey.isEmpty()) {
            return new ConnectionTestResult(false, "storageSettingsIncomplete", 0);
        }
        try {
            validateEndpoint(endpoint);
        } catch (ResponseStatusException invalid) {
            return new ConnectionTestResult(false, "invalidEndpoint", 0);
        }

        long start = System.nanoTime();
        var client =
                new S3ObjectStorageClient(
                        new S3ObjectStorageClient.Config(
                                endpoint,
                                region.isEmpty() ? descriptor.defaultRegion() : region,
                                bucket,
                                accessKey,
                                secretKey,
                                keyPrefix,
                                pathStyle,
                                Duration.ofSeconds(8),
                                Duration.ofSeconds(15)));
        HealthStatus status = client.healthCheck();
        long latencyMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        return new ConnectionTestResult(status.healthy(), status.detail(), latencyMs);
    }

    private void activateIfConfiguredDefault() {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        if (row.enabled() && row.activeDefault() && isConfigured(row, creds)) {
            routing.activatePluginWriteBackend(descriptor.backendId());
        }
    }

    private S3ObjectStorageClient requireClient() throws IOException {
        Row row = loadRow();
        Credentials creds = loadCredentials();
        if (!isConfigured(row, creds)) {
            throw new IOException("storageNotConfigured:" + descriptor.backendId());
        }
        return buildClient(row, creds);
    }

    private S3ObjectStorageClient buildClient(Row row, Credentials creds) {
        return new S3ObjectStorageClient(
                new S3ObjectStorageClient.Config(
                        row.endpoint(),
                        row.region(),
                        row.bucket(),
                        creds.accessKey(),
                        creds.secretKey(),
                        row.keyPrefix(),
                        row.pathStyleAccess(),
                        Duration.ofSeconds(10),
                        Duration.ofMinutes(5)));
    }

    private void ensureRow() {
        jdbc.sql(
                        "INSERT INTO "
                                + descriptor.tableName()
                                + " (id, enabled, active_default, endpoint, region, bucket,"
                                + " key_prefix, path_style_access, version)"
                                + " VALUES (1, FALSE, FALSE, '', :region, '', 'acetal', :pathStyle, 1)"
                                + " ON CONFLICT (id) DO NOTHING")
                .param("region", descriptor.defaultRegion())
                .param("pathStyle", descriptor.defaultPathStyleAccess())
                .update();
    }

    private Row loadRow() {
        return jdbc.sql(
                        "SELECT enabled, active_default, endpoint, region, bucket, key_prefix,"
                                + " path_style_access, version, updated_at FROM "
                                + descriptor.tableName()
                                + " WHERE id = 1")
                .query(
                        (rs, n) ->
                                new Row(
                                        rs.getBoolean("enabled"),
                                        rs.getBoolean("active_default"),
                                        rs.getString("endpoint"),
                                        rs.getString("region"),
                                        rs.getString("bucket"),
                                        rs.getString("key_prefix"),
                                        rs.getBoolean("path_style_access"),
                                        rs.getLong("version"),
                                        rs.getTimestamp("updated_at") == null
                                                ? null
                                                : rs.getTimestamp("updated_at").toInstant()))
                .single();
    }

    private Credentials loadCredentials() {
        Optional<byte[]> raw = secrets.reveal(descriptor.secretContext());
        if (raw.isEmpty()) return new Credentials("", "");
        byte[] bytes = raw.get();
        try {
            String text = new String(bytes, StandardCharsets.UTF_8);
            int sep = text.indexOf('\n');
            if (sep < 0) return new Credentials("", "");
            return new Credentials(text.substring(0, sep), text.substring(sep + 1));
        } finally {
            Arrays.fill(bytes, (byte) 0);
        }
    }

    private void saveCredentials(Credentials creds) {
        SecretStorePort.State state = secrets.state(descriptor.secretContext());
        byte[] payload =
                (creds.accessKey() + "\n" + creds.secretKey()).getBytes(StandardCharsets.UTF_8);
        try {
            secrets.save(descriptor.secretContext(), state.version(), payload);
        } finally {
            Arrays.fill(payload, (byte) 0);
        }
    }

    private SettingsView toView(Row row, Credentials creds) {
        String activeBackend = routing.activeWriteBackend();
        boolean isActive = descriptor.backendId().equals(activeBackend);
        boolean configured = isConfigured(row, creds);
        return new SettingsView(
                descriptor.pluginId(),
                descriptor.backendId(),
                descriptor.displayName(),
                row.enabled(),
                row.activeDefault(),
                configured,
                activeBackend,
                isActive,
                row.version(),
                row.endpoint(),
                row.region(),
                row.bucket(),
                row.keyPrefix(),
                row.pathStyleAccess(),
                !creds.accessKey().isBlank(),
                !creds.secretKey().isBlank(),
                maskAccessKey(creds.accessKey()),
                row.updatedAt());
    }

    private static boolean isConfigured(Row row, Credentials creds) {
        return !isBlank(row.endpoint()) && !isBlank(row.bucket()) && creds.complete();
    }

    private static void validateEndpoint(String endpoint) {
        try {
            URI uri = URI.create(endpoint);
            String scheme = uri.getScheme();
            if (scheme == null
                    || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))
                    || uri.getHost() == null
                    || uri.getHost().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidEndpoint");
            }
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidEndpoint");
        }
    }

    private static String maskAccessKey(String accessKey) {
        if (accessKey == null || accessKey.isBlank()) return "";
        if (accessKey.length() <= 6) return "***";
        return accessKey.substring(0, 3) + "****" + accessKey.substring(accessKey.length() - 3);
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}

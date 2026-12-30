/**
 * 零外部依赖的 S3 协议对象存储客户端（AWS Signature Version 4），统一支持阿里云 OSS、腾讯云 COS、AWS S3 与 MinIO。
 *
 * <p>Zero-dependency S3-protocol object storage client using JDK HttpClient and AWS Signature V4
 * (AWS4-HMAC-SHA256), supporting Aliyun OSS, Tencent Cloud COS, AWS S3, and MinIO.
 */
package com.acetal.plugin.sdk.storage;

import com.acetal.platform.common.BlobStorageProviderPort;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class S3ObjectStorageClient {
    /** 上传体积超限时抛出的异常。 Thrown when an upload exceeds the permitted byte limit. */
    public static final class PayloadTooLargeException extends IOException {
        public PayloadTooLargeException() {
            super("fileTooLarge");
        }
    }

    /** 连接与签名参数。 Endpoint, region, bucket, credentials, and addressing style. */
    public record Config(
            String endpoint,
            String region,
            String bucket,
            String accessKey,
            String secretKey,
            String keyPrefix,
            boolean pathStyleAccess,
            Duration connectTimeout,
            Duration requestTimeout) {
        public Config {
            endpoint = requireNonBlank(endpoint, "endpoint").replaceAll("/+$", "");
            region = (region == null || region.isBlank()) ? "us-east-1" : region.trim();
            bucket = requireNonBlank(bucket, "bucket");
            accessKey = requireNonBlank(accessKey, "accessKey");
            secretKey = requireNonBlank(secretKey, "secretKey");
            keyPrefix = normalizePrefix(keyPrefix);
            connectTimeout = connectTimeout == null ? Duration.ofSeconds(10) : connectTimeout;
            requestTimeout = requestTimeout == null ? Duration.ofMinutes(5) : requestTimeout;
        }
    }

    private static final String EMPTY_SHA256 =
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    private static final DateTimeFormatter AMZ_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter DATE_STAMP =
            DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);

    private final Config config;
    private final HttpClient http;
    private final Clock clock;

    /** 使用系统 UTC 时钟构建客户端。 Constructs a client with the system UTC clock. */
    public S3ObjectStorageClient(Config config) {
        this(config, Clock.systemUTC());
    }

    /** 使用指定时钟构建客户端（便于测试）。 Constructs a client with an injectable clock. */
    public S3ObjectStorageClient(Config config, Clock clock) {
        this.config = Objects.requireNonNull(config, "config");
        this.clock = Objects.requireNonNull(clock, "clock");
        this.http =
                HttpClient.newBuilder()
                        .connectTimeout(config.connectTimeout())
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build();
    }

    /** 暂存上传流到临时对象键并校验字节上限与 SHA-256。 Stages an upload stream and enforces max size. */
    public BlobStorageProviderPort.StagedUpload stage(
            UUID key, String objectKey, InputStream source, long maximumBytes) throws IOException {
        Objects.requireNonNull(key, "key");
        Objects.requireNonNull(source, "source");
        if (maximumBytes < 0 || maximumBytes == Long.MAX_VALUE) {
            throw new IllegalArgumentException("Invalid upload limit");
        }
        String finalKey = resolveObjectKey(key, objectKey);
        String stagingKey = stagingObjectKey(key);
        Path tempFile = Files.createTempFile("acetal-oss-stage-", ".tmp");
        try {
            MessageDigest digest = sha256();
            long size = 0;
            byte[] buffer = new byte[64 * 1024];
            try (FileChannel channel =
                    FileChannel.open(
                            tempFile,
                            StandardOpenOption.WRITE,
                            StandardOpenOption.TRUNCATE_EXISTING)) {
                while (true) {
                    int toRead = (int) Math.min(buffer.length, maximumBytes - size + 1);
                    int count = source.read(buffer, 0, toRead);
                    if (count < 0) break;
                    if (count == 0) continue;
                    if (count > maximumBytes - size) throw new PayloadTooLargeException();
                    digest.update(buffer, 0, count);
                    ByteBuffer bytes = ByteBuffer.wrap(buffer, 0, count);
                    while (bytes.hasRemaining()) channel.write(bytes);
                    size += count;
                }
            }
            String contentSha256 = HexFormat.of().formatHex(digest.digest());
            putObject(stagingKey, tempFile, contentSha256);
            var stored =
                    new BlobStorageProviderPort.StoredObject(key, finalKey, size, contentSha256);
            return new BlobStorageProviderPort.StagedUpload() {
                private boolean closed;
                private boolean published;

                @Override
                public BlobStorageProviderPort.StoredObject metadata() {
                    return stored;
                }

                @Override
                public synchronized void publish() throws IOException {
                    if (closed || published) {
                        throw new IllegalStateException("Staged upload already finalized");
                    }
                    copyObject(stagingKey, finalKey);
                    published = true;
                    deleteQuietly(stagingKey);
                }

                @Override
                public synchronized void close() throws IOException {
                    if (closed) return;
                    closed = true;
                    if (!published) deleteObject(stagingKey);
                }
            };
        } finally {
            Files.deleteIfExists(tempFile);
        }
    }

    /** 打开已发布对象读取流。 Opens a read stream for a published object. */
    public InputStream open(UUID key, String objectKey) throws IOException {
        String resolvedKey = resolveObjectKey(key, objectKey);
        HttpRequest request =
                signedRequest(
                        "GET",
                        resolvedKey,
                        Map.of(),
                        EMPTY_SHA256,
                        HttpRequest.BodyPublishers.noBody());
        HttpResponse<InputStream> response =
                send(request, HttpResponse.BodyHandlers.ofInputStream());
        if (response.statusCode() == 404) {
            closeQuietly(response.body());
            throw new NoSuchFileException(resolvedKey);
        }
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            closeQuietly(response.body());
            throw new IOException("objectStorageReadFailed:" + response.statusCode());
        }
        return response.body();
    }

    /** 幂等删除已发布及临时暂存对象。 Idempotently deletes both final and staging objects. */
    public void delete(UUID key, String objectKey) throws IOException {
        deleteObject(resolveObjectKey(key, objectKey));
        deleteObject(stagingObjectKey(key));
    }

    /** 通过 HEAD Bucket 检查存储桶与凭据连通性。 Checks bucket reachability and credentials via HEAD. */
    public BlobStorageProviderPort.HealthStatus healthCheck() {
        try {
            HttpRequest request =
                    signedRequest(
                            "HEAD",
                            "",
                            Map.of(),
                            EMPTY_SHA256,
                            HttpRequest.BodyPublishers.noBody());
            HttpResponse<Void> response = send(request, HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                return new BlobStorageProviderPort.HealthStatus(true, "ok");
            }
            return new BlobStorageProviderPort.HealthStatus(false, "http_" + response.statusCode());
        } catch (IOException error) {
            return new BlobStorageProviderPort.HealthStatus(
                    false, error.getMessage() == null ? "connection_failed" : error.getMessage());
        }
    }

    /** 生成短时效预签名下载链接。 Generates a short-lived SigV4 presigned GET URL. */
    public Optional<String> presignedDownloadUrl(UUID key, String objectKey, Duration ttl) {
        if (key == null || ttl == null || ttl.isNegative() || ttl.isZero()) return Optional.empty();
        long expiresSeconds = Math.min(Math.max(1L, ttl.toSeconds()), 604800L);
        String resolvedKey = resolveObjectKey(key, objectKey);
        var now = clock.instant();
        String amzDate = AMZ_DATE.format(now);
        String dateStamp = DATE_STAMP.format(now);
        String credentialScope = dateStamp + "/" + config.region() + "/s3/aws4_request";

        Target target = targetFor(resolvedKey);
        TreeMap<String, String> query = new TreeMap<>();
        query.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
        query.put("X-Amz-Credential", config.accessKey() + "/" + credentialScope);
        query.put("X-Amz-Date", amzDate);
        query.put("X-Amz-Expires", Long.toString(expiresSeconds));
        query.put("X-Amz-SignedHeaders", "host");

        String canonicalQuery = buildCanonicalQuery(query);
        String canonicalHeaders = "host:" + target.hostHeader() + "\n";
        String canonicalRequest =
                "GET\n"
                        + target.canonicalUri()
                        + "\n"
                        + canonicalQuery
                        + "\n"
                        + canonicalHeaders
                        + "\nhost\nUNSIGNED-PAYLOAD";
        String stringToSign =
                "AWS4-HMAC-SHA256\n"
                        + amzDate
                        + "\n"
                        + credentialScope
                        + "\n"
                        + sha256Hex(canonicalRequest);
        String signature =
                HexFormat.of().formatHex(hmacSha256(signingKey(dateStamp), stringToSign));
        return Optional.of(
                target.baseUrl()
                        + target.canonicalUri()
                        + "?"
                        + canonicalQuery
                        + "&X-Amz-Signature="
                        + signature);
    }

    /** 校验相对对象键，阻止路径穿越与非法控制字符。 Validates relative object keys against traversal. */
    public static String validateRelativeKey(String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            throw new IllegalArgumentException("Object key must not be blank");
        }
        String trimmed = objectKey.trim();
        if (trimmed.length() > 512
                || trimmed.startsWith("/")
                || trimmed.endsWith("/")
                || trimmed.contains("\\")
                || trimmed.contains("\0")) {
            throw new IllegalArgumentException("Invalid storage object key: " + objectKey);
        }
        for (String segment : trimmed.split("/", -1)) {
            if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) {
                throw new IllegalArgumentException("Invalid storage object key: " + objectKey);
            }
            for (int i = 0; i < segment.length(); i++) {
                if (Character.isISOControl(segment.charAt(i))) {
                    throw new IllegalArgumentException("Invalid storage object key: " + objectKey);
                }
            }
        }
        return trimmed;
    }

    private void putObject(String objectKey, Path file, String payloadSha256) throws IOException {
        HttpRequest request =
                signedRequest(
                        "PUT",
                        objectKey,
                        Map.of("content-type", "application/octet-stream"),
                        payloadSha256,
                        HttpRequest.BodyPublishers.ofFile(file));
        HttpResponse<Void> response = send(request, HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new IOException("objectStorageWriteFailed:" + response.statusCode());
        }
    }

    private void copyObject(String sourceKey, String destinationKey) throws IOException {
        String copySource = "/" + encodeSegment(config.bucket()) + "/" + encodePath(sourceKey);
        HttpRequest request =
                signedRequest(
                        "PUT",
                        destinationKey,
                        Map.of("x-amz-copy-source", copySource),
                        EMPTY_SHA256,
                        HttpRequest.BodyPublishers.noBody());
        HttpResponse<Void> response = send(request, HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new IOException("objectStoragePublishFailed:" + response.statusCode());
        }
    }

    private void deleteObject(String objectKey) throws IOException {
        HttpRequest request =
                signedRequest(
                        "DELETE",
                        objectKey,
                        Map.of(),
                        EMPTY_SHA256,
                        HttpRequest.BodyPublishers.noBody());
        HttpResponse<Void> response = send(request, HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() == 404) return;
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new IOException("objectStorageDeleteFailed:" + response.statusCode());
        }
    }

    private void deleteQuietly(String objectKey) {
        try {
            deleteObject(objectKey);
        } catch (IOException ignored) {
            // Best-effort compensation delete on failed upload.
        }
    }

    private <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> handler)
            throws IOException {
        try {
            return http.send(request, handler);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException("objectStorageInterrupted", interrupted);
        }
    }

    private HttpRequest signedRequest(
            String method,
            String objectKey,
            Map<String, String> extraHeaders,
            String payloadSha256,
            HttpRequest.BodyPublisher body) {
        var now = clock.instant();
        String amzDate = AMZ_DATE.format(now);
        String dateStamp = DATE_STAMP.format(now);
        Target target = targetFor(objectKey);

        TreeMap<String, String> headers = new TreeMap<>();
        headers.put("host", target.hostHeader());
        headers.put("x-amz-content-sha256", payloadSha256);
        headers.put("x-amz-date", amzDate);
        for (var entry : extraHeaders.entrySet()) {
            headers.put(entry.getKey().toLowerCase(), entry.getValue().trim());
        }

        StringBuilder canonicalHeaders = new StringBuilder();
        StringBuilder signedHeaders = new StringBuilder();
        for (var entry : headers.entrySet()) {
            canonicalHeaders
                    .append(entry.getKey())
                    .append(':')
                    .append(entry.getValue())
                    .append('\n');
            if (!signedHeaders.isEmpty()) signedHeaders.append(';');
            signedHeaders.append(entry.getKey());
        }

        String canonicalRequest =
                method
                        + "\n"
                        + target.canonicalUri()
                        + "\n\n"
                        + canonicalHeaders
                        + "\n"
                        + signedHeaders
                        + "\n"
                        + payloadSha256;

        String credentialScope = dateStamp + "/" + config.region() + "/s3/aws4_request";
        String stringToSign =
                "AWS4-HMAC-SHA256\n"
                        + amzDate
                        + "\n"
                        + credentialScope
                        + "\n"
                        + sha256Hex(canonicalRequest);
        String signature =
                HexFormat.of().formatHex(hmacSha256(signingKey(dateStamp), stringToSign));
        String authorization =
                "AWS4-HMAC-SHA256 Credential="
                        + config.accessKey()
                        + "/"
                        + credentialScope
                        + ", SignedHeaders="
                        + signedHeaders
                        + ", Signature="
                        + signature;

        HttpRequest.Builder builder =
                HttpRequest.newBuilder(URI.create(target.baseUrl() + target.canonicalUri()))
                        .timeout(config.requestTimeout())
                        .method(method, body)
                        .header("Authorization", authorization)
                        .header("x-amz-content-sha256", payloadSha256)
                        .header("x-amz-date", amzDate);
        for (var entry : extraHeaders.entrySet()) {
            builder.header(entry.getKey(), entry.getValue());
        }
        return builder.build();
    }

    private record Target(String baseUrl, String hostHeader, String canonicalUri) {}

    private Target targetFor(String objectKey) {
        URI endpoint = URI.create(config.endpoint());
        String scheme = endpoint.getScheme();
        String host = endpoint.getHost();
        int port = endpoint.getPort();
        String encodedKey = (objectKey == null || objectKey.isEmpty()) ? "" : encodePath(objectKey);
        if (config.pathStyleAccess()) {
            String hostHeader = port > 0 ? host + ":" + port : host;
            String baseUrl = scheme + "://" + hostHeader;
            String uri =
                    encodedKey.isEmpty()
                            ? "/" + encodeSegment(config.bucket())
                            : "/" + encodeSegment(config.bucket()) + "/" + encodedKey;
            return new Target(baseUrl, hostHeader, uri);
        }
        String virtualHost = config.bucket() + "." + host;
        String hostHeader = port > 0 ? virtualHost + ":" + port : virtualHost;
        String baseUrl = scheme + "://" + hostHeader;
        String uri = encodedKey.isEmpty() ? "/" : "/" + encodedKey;
        return new Target(baseUrl, hostHeader, uri);
    }

    private String resolveObjectKey(UUID key, String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            String shard = key.toString().substring(0, 2);
            String relative = shard + "/" + key + ".blob";
            return config.keyPrefix().isEmpty() ? relative : config.keyPrefix() + "/" + relative;
        }
        String validated = validateRelativeKey(objectKey);
        return config.keyPrefix().isEmpty() ? validated : config.keyPrefix() + "/" + validated;
    }

    private String stagingObjectKey(UUID key) {
        String relative = ".staging/" + key + ".upload";
        return config.keyPrefix().isEmpty() ? relative : config.keyPrefix() + "/" + relative;
    }

    private byte[] signingKey(String dateStamp) {
        byte[] kDate =
                hmacSha256(
                        ("AWS4" + config.secretKey()).getBytes(StandardCharsets.UTF_8), dateStamp);
        byte[] kRegion = hmacSha256(kDate, config.region());
        byte[] kService = hmacSha256(kRegion, "s3");
        return hmacSha256(kService, "aws4_request");
    }

    private static byte[] hmacSha256(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException | InvalidKeyException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String sha256Hex(String value) {
        return HexFormat.of().formatHex(sha256().digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    private static String buildCanonicalQuery(TreeMap<String, String> query) {
        StringBuilder out = new StringBuilder();
        for (var entry : query.entrySet()) {
            if (!out.isEmpty()) out.append('&');
            out.append(encodeSegment(entry.getKey()))
                    .append('=')
                    .append(encodeSegment(entry.getValue()));
        }
        return out.toString();
    }

    private static String encodePath(String path) {
        String[] segments = path.split("/", -1);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < segments.length; i++) {
            if (i > 0) out.append('/');
            out.append(encodeSegment(segments[i]));
        }
        return out.toString();
    }

    private static String encodeSegment(String segment) {
        return URLEncoder.encode(segment, StandardCharsets.UTF_8)
                .replace("+", "%20")
                .replace("*", "%2A")
                .replace("%7E", "~");
    }

    private static String normalizePrefix(String prefix) {
        if (prefix == null || prefix.isBlank()) return "";
        return prefix.trim().replaceAll("^/+|/+$", "");
    }

    private static String requireNonBlank(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Object storage '" + field + "' must not be blank");
        }
        return value.trim();
    }

    private static void closeQuietly(InputStream stream) {
        if (stream == null) return;
        try {
            stream.close();
        } catch (IOException ignored) {
            // Quiet close helper intentionally suppresses secondary close errors.
        }
    }
}

/**
 * 远程插件应用市场服务：拉取静态 catalog.json 目录、校验 HTTPS/回环来源与 SHA-256 摘要，并按拓扑依赖顺序下载导入插件包。 Remote plugin
 * marketplace service: fetches static catalog.json registries, validates HTTPS/loopback origins and
 * SHA-256 digests, and downloads/imports plugin packages in topological dependency order.
 */
package com.acetal.platform.plugins;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.common.PlatformInstallAuthority;
import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.common.PlatformPageId;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * 远程插件应用市场客户端：仅对接外部静态 catalog.json 市场，包含短时缓存、安全重定向与 SSRF IP 校验、Ed25519 目录签名验签、大小上限与强制 SHA-256 摘要校验。
 * Remote plugin marketplace client exclusively connecting to external static catalog.json
 * registries, with short-TTL caching, safe redirect & SSRF IP checks, Ed25519 catalog signature
 * verification, size caps and mandatory SHA-256 digest verification.
 */
@Service
public class PluginMarketplaceService {
    private static final int MAX_REDIRECTS = 3;
    private static final long MAX_CATALOG_BYTES = 2L * 1024 * 1024;
    private static final long MAX_SIGNATURE_BYTES = 4096L;
    private static final Pattern PLUGIN_ID_PATTERN = Pattern.compile("[a-z][a-z0-9-]{0,63}");
    private static final Pattern SHA256_PATTERN = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern GITHUB_REPO_PATTERN =
            Pattern.compile("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+");
    private static final Pattern GITHUB_SEGMENT_PATTERN = Pattern.compile("[A-Za-z0-9_.-]+");
    private static final Set<String> LOOPBACK_HOSTS = Set.of("localhost", "127.0.0.1", "::1");

    public record Catalog(int formatVersion, String generatedAt, List<CatalogEntry> plugins) {
        public Catalog {
            plugins = List.copyOf(plugins == null ? List.of() : plugins);
        }
    }

    public record CatalogEntry(
            String id,
            String name,
            String version,
            String description,
            String category,
            List<String> dependencies,
            String downloadUrl,
            String sha256,
            long sizeBytes) {
        public CatalogEntry {
            dependencies = List.copyOf(dependencies == null ? List.of() : dependencies);
        }
    }

    public record MarketplaceItem(
            String id,
            String name,
            String version,
            String description,
            String category,
            List<String> dependencies,
            String sha256,
            long sizeBytes,
            boolean core,
            boolean downloaded,
            boolean installed,
            boolean enabled,
            String localVersion,
            boolean updateAvailable) {}

    public record CatalogView(
            boolean configured,
            String registryUrl,
            String generatedAt,
            String error,
            boolean lifecycleChangesAllowed,
            String lifecycleBlockReason,
            List<MarketplaceItem> plugins) {}

    public record DownloadResult(
            String moduleId, List<String> downloaded, List<PluginRuntime.View> plugins) {}

    private record CachedCatalog(Catalog catalog, long expiresAtNanos) {}

    private final PluginRuntime plugins;
    private final AdministrationPort guard;
    private final ObjectMapper mapper;
    private final String registryUrl;
    private final PublicKey signingPublicKey;
    private final boolean requireSignature;
    private final Duration connectTimeout;
    private final Duration readTimeout;
    private final Duration cacheTtl;
    private final boolean allowInsecureHttp;
    private final HttpClient httpClient;
    private final Object cacheLock = new Object();
    private volatile CachedCatalog cachedCatalog;

    public PluginMarketplaceService(
            PluginRuntime plugins,
            AdministrationPort guard,
            ObjectMapper mapper,
            String registryUrl,
            long connectTimeoutMs,
            long readTimeoutMs,
            long cacheTtlSeconds,
            boolean allowInsecureHttp) {
        this(
                plugins,
                guard,
                mapper,
                registryUrl,
                "",
                "plugin-marketplace",
                "catalog.json",
                "",
                false,
                connectTimeoutMs,
                readTimeoutMs,
                cacheTtlSeconds,
                allowInsecureHttp);
    }

    public PluginMarketplaceService(
            PluginRuntime plugins,
            AdministrationPort guard,
            ObjectMapper mapper,
            String registryUrl,
            String publicKey,
            boolean requireSignature,
            long connectTimeoutMs,
            long readTimeoutMs,
            long cacheTtlSeconds,
            boolean allowInsecureHttp) {
        this(
                plugins,
                guard,
                mapper,
                registryUrl,
                "",
                "plugin-marketplace",
                "catalog.json",
                publicKey,
                requireSignature,
                connectTimeoutMs,
                readTimeoutMs,
                cacheTtlSeconds,
                allowInsecureHttp);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public PluginMarketplaceService(
            PluginRuntime plugins,
            AdministrationPort guard,
            ObjectMapper mapper,
            @Value("${acetal.plugins.marketplace.registry-url:}") String registryUrl,
            @Value("${acetal.plugins.marketplace.github-repo:}") String githubRepo,
            @Value("${acetal.plugins.marketplace.github-release-tag:plugin-marketplace}")
                    String githubReleaseTag,
            @Value("${acetal.plugins.marketplace.github-catalog-asset:catalog.json}")
                    String githubCatalogAsset,
            @Value("${acetal.plugins.marketplace.public-key:}") String publicKey,
            @Value("${acetal.plugins.marketplace.require-signature:false}")
                    boolean requireSignature,
            @Value("${acetal.plugins.marketplace.connect-timeout-ms:5000}") long connectTimeoutMs,
            @Value("${acetal.plugins.marketplace.read-timeout-ms:60000}") long readTimeoutMs,
            @Value("${acetal.plugins.marketplace.cache-ttl-seconds:60}") long cacheTtlSeconds,
            @Value("${acetal.plugins.marketplace.allow-insecure-http:false}")
                    boolean allowInsecureHttp) {
        this.plugins = Objects.requireNonNull(plugins);
        this.guard = Objects.requireNonNull(guard);
        this.mapper = Objects.requireNonNull(mapper);
        this.registryUrl =
                resolveRegistryUrl(registryUrl, githubRepo, githubReleaseTag, githubCatalogAsset);
        this.signingPublicKey = parseEd25519PublicKey(publicKey);
        this.requireSignature = requireSignature;
        this.connectTimeout = Duration.ofMillis(Math.max(500L, connectTimeoutMs));
        this.readTimeout = Duration.ofMillis(Math.max(1000L, readTimeoutMs));
        this.cacheTtl = Duration.ofSeconds(Math.max(0L, cacheTtlSeconds));
        this.allowInsecureHttp = allowInsecureHttp;
        this.httpClient =
                HttpClient.newBuilder()
                        .connectTimeout(this.connectTimeout)
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build();
    }

    static String resolveRegistryUrl(
            String explicitUrl, String githubRepo, String githubReleaseTag, String catalogAsset) {
        String trimmedUrl = explicitUrl == null ? "" : explicitUrl.strip();
        if (!trimmedUrl.isBlank()) {
            return trimmedUrl;
        }
        String repo = githubRepo == null ? "" : githubRepo.strip();
        if (repo.isBlank()) {
            return "";
        }
        String tag =
                githubReleaseTag == null || githubReleaseTag.isBlank()
                        ? "plugin-marketplace"
                        : githubReleaseTag.strip();
        String asset =
                catalogAsset == null || catalogAsset.isBlank()
                        ? "catalog.json"
                        : catalogAsset.strip();
        if (!GITHUB_REPO_PATTERN.matcher(repo).matches()
                || !GITHUB_SEGMENT_PATTERN.matcher(tag).matches()
                || !GITHUB_SEGMENT_PATTERN.matcher(asset).matches()) {
            return "";
        }
        try {
            return new URI(
                            "https",
                            "github.com",
                            "/" + repo + "/releases/download/" + tag + "/" + asset,
                            null)
                    .toString();
        } catch (java.net.URISyntaxException ignored) {
            return "";
        }
    }

    public CatalogView catalog(String actor, boolean refresh) {
        guard.requireGlobal(actor, PlatformPageId.MODULES.accessPermission());
        plugins.requireRuntimeReady();
        String blockReason = plugins.lifecycleBlockReason();
        boolean lifecycleAllowed = blockReason == null;
        if (registryUrl.isBlank()) {
            return new CatalogView(false, "", null, null, lifecycleAllowed, blockReason, List.of());
        }
        try {
            Catalog catalog = loadCatalog(refresh);
            Map<String, PluginRuntime.View> localById = new HashMap<>();
            for (PluginRuntime.View view : plugins.views()) {
                localById.put(view.id(), view);
            }
            List<MarketplaceItem> items =
                    catalog.plugins().stream()
                            .filter(entry -> !plugins.isCoreModule(entry.id()))
                            .sorted(Comparator.comparing(CatalogEntry::id))
                            .map(
                                    entry -> {
                                        PluginRuntime.View local = localById.get(entry.id());
                                        boolean downloaded = local != null;
                                        boolean installed = local != null && local.installed();
                                        boolean enabled = local != null && local.enabled();
                                        String localVersion =
                                                local == null ? null : local.version();
                                        boolean updateAvailable =
                                                local != null
                                                        && (!Objects.equals(
                                                                        local.version(),
                                                                        entry.version())
                                                                || !Objects.equals(
                                                                        local.digest(),
                                                                        entry.sha256()));
                                        return new MarketplaceItem(
                                                entry.id(),
                                                entry.name(),
                                                entry.version(),
                                                entry.description(),
                                                entry.category(),
                                                entry.dependencies(),
                                                entry.sha256(),
                                                entry.sizeBytes(),
                                                false,
                                                downloaded,
                                                installed,
                                                enabled,
                                                localVersion,
                                                updateAvailable);
                                    })
                            .toList();
            return new CatalogView(
                    true,
                    registryUrl,
                    catalog.generatedAt(),
                    null,
                    lifecycleAllowed,
                    blockReason,
                    items);
        } catch (ResponseStatusException failure) {
            return new CatalogView(
                    true,
                    registryUrl,
                    null,
                    failure.getReason() != null ? failure.getReason() : "marketplaceUnavailable",
                    lifecycleAllowed,
                    blockReason,
                    List.of());
        } catch (RuntimeException failure) {
            return new CatalogView(
                    true,
                    registryUrl,
                    null,
                    "marketplaceUnavailable",
                    lifecycleAllowed,
                    blockReason,
                    List.of());
        }
    }

    public DownloadResult download(String actor, String pluginId) throws Exception {
        guard.requireGlobal(actor, PlatformPageId.MODULES.accessPermission());
        guard.requireGlobal(actor, PlatformOperation.MODULE_INSTALL.permission());
        PlatformInstallAuthority.require(guard, actor);
        plugins.requireRuntimeReady();
        if (pluginId == null || !PLUGIN_ID_PATTERN.matcher(pluginId).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidPluginId");
        }
        if (plugins.isCoreModule(pluginId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "pluginCoreConflict");
        }
        if (registryUrl.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "marketplaceNotConfigured");
        }
        Catalog catalog = loadCatalog(false);
        Map<String, CatalogEntry> entriesById = indexCatalog(catalog);
        if (!entriesById.containsKey(pluginId)) {
            catalog = loadCatalog(true);
            entriesById = indexCatalog(catalog);
        }
        if (!entriesById.containsKey(pluginId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "marketplacePluginNotFound");
        }

        Map<String, PluginRuntime.View> localById = new HashMap<>();
        for (PluginRuntime.View view : plugins.views()) {
            if (!plugins.isCoreModule(view.id())) {
                localById.put(view.id(), view);
            }
        }
        List<CatalogEntry> order = resolveDownloadOrder(pluginId, entriesById, localById);
        URI catalogUri = parseAndValidateUri(registryUrl);
        List<String> downloaded = new ArrayList<>();
        List<PluginRuntime.View> latestViews =
                plugins.views().stream().filter(view -> !plugins.isCoreModule(view.id())).toList();

        for (CatalogEntry entry : order) {
            if (plugins.isCoreModule(entry.id())) {
                continue;
            }
            PluginRuntime.View existing = localById.get(entry.id());
            if (existing != null && Objects.equals(existing.digest(), entry.sha256())) {
                continue;
            }
            byte[] bytes =
                    fetchBytes(
                            resolveAndValidatePackageUri(catalogUri, entry.downloadUrl()),
                            PluginArchive.MAX_BYTES);
            String actualDigest = PluginArchive.digest(bytes);
            if (!actualDigest.equalsIgnoreCase(entry.sha256())) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceDigestMismatch");
            }
            latestViews = plugins.importPackage(actor, bytes);
            downloaded.add(entry.id());
            for (PluginRuntime.View view : latestViews) {
                localById.put(view.id(), view);
            }
        }
        return new DownloadResult(pluginId, List.copyOf(downloaded), latestViews);
    }

    private Catalog loadCatalog(boolean refresh) {
        long now = System.nanoTime();
        CachedCatalog current = cachedCatalog;
        if (!refresh
                && current != null
                && cacheTtl.toNanos() > 0
                && now - current.expiresAtNanos() < 0) {
            return current.catalog();
        }
        synchronized (cacheLock) {
            now = System.nanoTime();
            current = cachedCatalog;
            if (!refresh
                    && current != null
                    && cacheTtl.toNanos() > 0
                    && now - current.expiresAtNanos() < 0) {
                return current.catalog();
            }
            URI uri = parseAndValidateUri(registryUrl);
            byte[] payload = fetchBytes(uri, MAX_CATALOG_BYTES);
            verifyCatalogSignatureIfRequired(uri, payload);
            Catalog parsed;
            try {
                parsed = mapper.readValue(payload, Catalog.class);
            } catch (Exception error) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "invalidMarketplaceCatalog", error);
            }
            validateCatalog(parsed);
            if (cacheTtl.toNanos() > 0) {
                cachedCatalog = new CachedCatalog(parsed, System.nanoTime() + cacheTtl.toNanos());
            }
            return parsed;
        }
    }

    private void validateCatalog(Catalog catalog) {
        if (catalog == null || catalog.formatVersion() != 1) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "invalidMarketplaceCatalog");
        }
        Set<String> seen = new HashSet<>();
        for (CatalogEntry entry : catalog.plugins()) {
            if (entry == null
                    || entry.id() == null
                    || !PLUGIN_ID_PATTERN.matcher(entry.id()).matches()
                    || !seen.add(entry.id())
                    || entry.version() == null
                    || entry.version().isBlank()
                    || entry.downloadUrl() == null
                    || entry.downloadUrl().isBlank()
                    || entry.sha256() == null
                    || !SHA256_PATTERN.matcher(entry.sha256()).matches()
                    || entry.sizeBytes() < 0) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "invalidMarketplaceCatalog");
            }
        }
    }

    private Map<String, CatalogEntry> indexCatalog(Catalog catalog) {
        Map<String, CatalogEntry> map = new LinkedHashMap<>();
        for (CatalogEntry entry : catalog.plugins()) {
            map.put(entry.id(), entry);
        }
        return map;
    }

    private List<CatalogEntry> resolveDownloadOrder(
            String targetId,
            Map<String, CatalogEntry> entriesById,
            Map<String, PluginRuntime.View> localById) {
        List<CatalogEntry> result = new ArrayList<>();
        Set<String> visiting = new HashSet<>();
        Set<String> visited = new HashSet<>();
        visit(targetId, entriesById, localById, visiting, visited, result);
        return result;
    }

    private void visit(
            String id,
            Map<String, CatalogEntry> entriesById,
            Map<String, PluginRuntime.View> localById,
            Set<String> visiting,
            Set<String> visited,
            List<CatalogEntry> result) {
        if (visited.contains(id) || plugins.isCoreModule(id)) return;
        if (!visiting.add(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "pluginDependencyCycle");
        }
        CatalogEntry entry = entriesById.get(id);
        if (entry == null) {
            if (localById.containsKey(id)) {
                visiting.remove(id);
                visited.add(id);
                return;
            }
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "marketplaceDependencyMissing:" + id);
        }
        for (String dep : entry.dependencies()) {
            if (dep == null || dep.isBlank() || plugins.isCoreModule(dep)) continue;
            visit(dep, entriesById, localById, visiting, visited, result);
        }
        visiting.remove(id);
        visited.add(id);
        result.add(entry);
    }

    private static PublicKey parseEd25519PublicKey(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String cleaned =
                raw.replace("-----BEGIN PUBLIC KEY-----", "")
                        .replace("-----END PUBLIC KEY-----", "")
                        .replaceAll("\\s+", "");
        if (cleaned.isBlank()) {
            return null;
        }
        try {
            byte[] der = Base64.getDecoder().decode(cleaned);
            return KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(der));
        } catch (IllegalArgumentException | GeneralSecurityException error) {
            throw new IllegalArgumentException("Invalid Ed25519 marketplace public key", error);
        }
    }

    private void verifyCatalogSignatureIfRequired(URI catalogUri, byte[] catalogPayload) {
        if (signingPublicKey == null) {
            if (requireSignature) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceSignatureRequired");
            }
            return;
        }
        URI signatureUri = buildSignatureUri(catalogUri);
        byte[] rawSigBytes;
        try {
            rawSigBytes = fetchBytes(signatureUri, MAX_SIGNATURE_BYTES);
        } catch (ResponseStatusException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "marketplaceSignatureMissing", error);
        }
        String encoded = new String(rawSigBytes, StandardCharsets.UTF_8).strip();
        byte[] signatureBytes;
        try {
            signatureBytes = Base64.getDecoder().decode(encoded);
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "marketplaceSignatureInvalid", error);
        }
        if (signatureBytes.length != 64) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "marketplaceSignatureInvalid");
        }
        try {
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(signingPublicKey);
            verifier.update(catalogPayload);
            if (!verifier.verify(signatureBytes)) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceSignatureInvalid");
            }
        } catch (GeneralSecurityException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "marketplaceSignatureInvalid", error);
        }
    }

    private static URI buildSignatureUri(URI catalogUri) {
        String path = catalogUri.getPath();
        if (path == null || path.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidMarketplaceUrl");
        }
        try {
            return new URI(
                    catalogUri.getScheme(), catalogUri.getAuthority(), path + ".sig", null, null);
        } catch (java.net.URISyntaxException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "invalidMarketplaceUrl", error);
        }
    }

    private URI resolveAndValidatePackageUri(URI catalogUri, String downloadUrl) {
        URI resolved;
        try {
            resolved = catalogUri.resolve(downloadUrl.strip());
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "invalidMarketplaceUrl", error);
        }
        validateUriPolicy(resolved, isLoopbackHost(catalogUri));
        return resolved;
    }

    private URI parseAndValidateUri(String raw) {
        URI uri;
        try {
            uri = URI.create(raw.strip());
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "invalidMarketplaceUrl", error);
        }
        validateUriPolicy(uri, true);
        return uri;
    }

    private static boolean isLoopbackHost(URI uri) {
        if (uri == null || uri.getHost() == null) return false;
        String host = normalizeHost(uri.getHost());
        return LOOPBACK_HOSTS.contains(host);
    }

    private static String normalizeHost(String rawHost) {
        String host = rawHost.toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) {
            return host.substring(1, host.length() - 1);
        }
        return host;
    }

    private void validateUriPolicy(URI uri, boolean allowLoopback) {
        if (uri == null || !uri.isAbsolute() || uri.getHost() == null || uri.getHost().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidMarketplaceUrl");
        }
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        String host = normalizeHost(uri.getHost());
        boolean loopback = LOOPBACK_HOSTS.contains(host);
        if (!"https".equals(scheme)) {
            if (!("http".equals(scheme) && (allowInsecureHttp || (allowLoopback && loopback)))) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "marketplaceHttpsRequired");
            }
        }
        if (loopback) {
            if (!allowLoopback && !allowInsecureHttp) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "marketplaceHostBlocked");
            }
            return;
        }
        if (allowInsecureHttp) {
            return;
        }
        try {
            for (InetAddress address : InetAddress.getAllByName(host)) {
                if (isBlockedAddress(address)) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_REQUEST, "marketplaceHostBlocked");
                }
            }
        } catch (UnknownHostException error) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY, "marketplaceUnavailable", error);
        }
    }

    private static boolean isBlockedAddress(InetAddress address) {
        if (address.isAnyLocalAddress()
                || address.isLoopbackAddress()
                || address.isLinkLocalAddress()
                || address.isSiteLocalAddress()
                || address.isMulticastAddress()) {
            return true;
        }
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            int b0 = bytes[0] & 0xFF;
            int b1 = bytes[1] & 0xFF;
            // 100.64.0.0/10 (CGNAT) and 0.0.0.0/8
            if (b0 == 0 || (b0 == 100 && b1 >= 64 && b1 <= 127)) {
                return true;
            }
        } else if (bytes.length == 16) {
            int b0 = bytes[0] & 0xFF;
            // fc00::/7 Unique Local IPv6
            if ((b0 & 0xFE) == 0xFC) {
                return true;
            }
        }
        return false;
    }

    private byte[] fetchBytes(URI initialUri, long maxBytes) {
        boolean allowLoopback = isLoopbackHost(initialUri);
        URI current = initialUri;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            validateUriPolicy(current, allowLoopback);
            HttpRequest request =
                    HttpRequest.newBuilder(current)
                            .GET()
                            .timeout(readTimeout)
                            .header("Accept", "application/json, application/octet-stream, */*")
                            .build();
            HttpResponse<InputStream> response;
            try {
                response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceUnavailable", interrupted);
            } catch (IOException error) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceUnavailable", error);
            }
            int status = response.statusCode();
            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                closeQuietly(response.body());
                String location = response.headers().firstValue("Location").orElse("");
                if (location.isBlank() || hop == MAX_REDIRECTS) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_GATEWAY, "marketplaceUnavailable");
                }
                try {
                    current = current.resolve(location.strip());
                } catch (IllegalArgumentException error) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_GATEWAY, "invalidMarketplaceUrl", error);
                }
                continue;
            }
            if (status < 200 || status >= 300) {
                closeQuietly(response.body());
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceHttpError:" + status);
            }
            try (InputStream stream = response.body()) {
                return readBounded(stream, maxBytes);
            } catch (IOException error) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY, "marketplaceUnavailable", error);
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "marketplaceUnavailable");
    }

    private static byte[] readBounded(InputStream stream, long maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        long total = 0;
        int read;
        while ((read = stream.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "pluginPackageTooLarge");
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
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

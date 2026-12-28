/**
 * 统一管理内置与热插拔插件（通过 PluginExtensionsPort）的对象存储注册、健康检查与当前写入后端路由。
 *
 * <p>Manages built-in and hot-swappable plugin BlobStorageProviderPort implementations (via
 * PluginExtensionsPort) and the active default write backend.
 */
package com.acetal.platform.files;

import com.acetal.platform.common.BlobStorageProviderPort;
import com.acetal.platform.common.BlobStorageRoutingPort;
import com.acetal.platform.common.PluginExtensionsPort;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.ObjectProvider;

public final class BlobStorageRegistry implements BlobStorageRoutingPort {
    private final Map<String, BlobStore> providers = new ConcurrentHashMap<>();
    private final ObjectProvider<PluginExtensionsPort> pluginExtensions;
    private volatile String activeWriteBackend;

    public BlobStorageRegistry(
            Map<String, BlobStore> initialProviders, String defaultWriteBackend) {
        this(initialProviders, defaultWriteBackend, null);
    }

    public BlobStorageRegistry(
            Map<String, BlobStore> initialProviders,
            String defaultWriteBackend,
            ObjectProvider<PluginExtensionsPort> pluginExtensions) {
        Objects.requireNonNull(initialProviders, "initialProviders");
        this.pluginExtensions = pluginExtensions;
        for (var entry : initialProviders.entrySet()) {
            register(entry.getKey(), entry.getValue());
        }
        setActiveWriteBackend(defaultWriteBackend);
    }

    public void register(BlobStore provider) {
        Objects.requireNonNull(provider, "provider");
        register(provider.backendId(), provider);
    }

    public void register(String backendId, BlobStore provider) {
        String normalized = normalizeBackendId(backendId);
        Objects.requireNonNull(provider, "provider");
        providers.put(normalized, provider);
    }

    public void unregister(String backendId) {
        String normalized = normalizeBackendId(backendId);
        if (normalized.equals(activeWriteBackend)) {
            throw new IllegalStateException(
                    "Cannot unregister active write backend: " + normalized);
        }
        providers.remove(normalized);
    }

    public Optional<BlobStore> find(String backendId) {
        if (backendId == null || backendId.isBlank()) return Optional.empty();
        String normalized = backendId.trim().toLowerCase(Locale.ROOT);
        BlobStore builtIn = providers.get(normalized);
        if (builtIn != null) return Optional.of(builtIn);
        if (hasPluginProvider(normalized)) {
            return Optional.of(new PluginDelegatedBlobStore(normalized, pluginExtensions));
        }
        return Optional.empty();
    }

    public BlobStore require(String backendId) throws IOException {
        return find(backendId).orElseThrow(() -> new IOException("unsupportedFileStorageBackend"));
    }

    public Set<String> registeredBackends() {
        Set<String> all = new LinkedHashSet<>(providers.keySet());
        PluginExtensionsPort extensions =
                pluginExtensions == null ? null : pluginExtensions.getIfAvailable();
        if (extensions != null) {
            for (String pluginBackend :
                    extensions.extensions(
                            BlobStorageProviderPort.class, BlobStorageProviderPort::backendId)) {
                if (pluginBackend != null && !pluginBackend.isBlank()) {
                    all.add(pluginBackend.trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        return Set.copyOf(all);
    }

    @Override
    public String activeWriteBackend() {
        String current = activeWriteBackend;
        if (providers.containsKey(current) || hasPluginProvider(current)) {
            return current;
        }
        return BlobStore.LOCAL_BACKEND;
    }

    @Override
    public void setActiveWriteBackend(String backendId) {
        String normalized = normalizeBackendId(backendId);
        if (!providers.containsKey(normalized) && !hasPluginProvider(normalized)) {
            throw new IllegalArgumentException(
                    "Unknown file storage backend '"
                            + normalized
                            + "'; registered backends: "
                            + registeredBackends());
        }
        this.activeWriteBackend = normalized;
    }

    @Override
    public void activatePluginWriteBackend(String backendId) {
        this.activeWriteBackend = normalizeBackendId(backendId);
    }

    @Override
    public void resetToLocalDefaultIfActive(String backendId) {
        if (backendId == null || backendId.isBlank()) return;
        String normalized = normalizeBackendId(backendId);
        if (normalized.equals(this.activeWriteBackend)) {
            this.activeWriteBackend = BlobStore.LOCAL_BACKEND;
        }
    }

    private boolean hasPluginProvider(String normalized) {
        PluginExtensionsPort extensions =
                pluginExtensions == null ? null : pluginExtensions.getIfAvailable();
        if (extensions == null) return false;
        return extensions
                .extensions(BlobStorageProviderPort.class, BlobStorageProviderPort::backendId)
                .stream()
                .filter(Objects::nonNull)
                .map(id -> id.trim().toLowerCase(Locale.ROOT))
                .anyMatch(normalized::equals);
    }

    private static String normalizeBackendId(String backendId) {
        if (backendId == null || backendId.isBlank()) {
            throw new IllegalArgumentException("Storage backend id must not be blank");
        }
        String normalized = backendId.trim().toLowerCase(Locale.ROOT);
        if (normalized.length() > 32 || !normalized.matches("^[a-z][a-z0-9_-]{0,31}$")) {
            throw new IllegalArgumentException("Invalid storage backend id: " + backendId);
        }
        return normalized;
    }

    /** 通过运行时租约调用插件存储扩展，绝不在宿主长期持有插件类加载器实例。 */
    private static final class PluginDelegatedBlobStore implements BlobStore {
        private final String backendId;
        private final ObjectProvider<PluginExtensionsPort> pluginExtensions;

        private PluginDelegatedBlobStore(
                String backendId, ObjectProvider<PluginExtensionsPort> pluginExtensions) {
            this.backendId = backendId;
            this.pluginExtensions = pluginExtensions;
        }

        @Override
        public String backendId() {
            return backendId;
        }

        @Override
        public Staged stage(UUID key, InputStream source, long maximumBytes) throws IOException {
            return stageAt(key, null, source, maximumBytes);
        }

        @Override
        public Staged stageAt(UUID key, String objectKey, InputStream source, long maximumBytes)
                throws IOException {
            BlobStorageProviderPort.StagedUpload upload =
                    invoke(provider -> provider.stage(key, objectKey, source, maximumBytes));
            BlobStorageProviderPort.StoredObject meta = upload.metadata();
            Stored stored = new Stored(meta.key(), meta.size(), meta.sha256());
            return new Staged() {
                @Override
                public Stored metadata() {
                    return stored;
                }

                @Override
                public void publish() throws IOException {
                    upload.publish();
                }

                @Override
                public void close() throws IOException {
                    upload.close();
                }
            };
        }

        @Override
        public InputStream open(UUID key) throws IOException {
            return open(key, null);
        }

        @Override
        public InputStream open(UUID key, String objectKey) throws IOException {
            return invoke(provider -> provider.open(key, objectKey));
        }

        @Override
        public void delete(UUID key) throws IOException {
            delete(key, null);
        }

        @Override
        public void delete(UUID key, String objectKey) throws IOException {
            invoke(
                    provider -> {
                        provider.delete(key, objectKey);
                        return Boolean.TRUE;
                    });
        }

        @Override
        public boolean deletionPending(UUID key) throws IOException {
            return deletionPending(key, null);
        }

        @Override
        public boolean deletionPending(UUID key, String objectKey) throws IOException {
            return Boolean.TRUE.equals(
                    invoke(provider -> provider.deletionPending(key, objectKey)));
        }

        @FunctionalInterface
        private interface ProviderCall<R> {
            R run(BlobStorageProviderPort provider) throws IOException;
        }

        private <R> R invoke(ProviderCall<R> call) throws IOException {
            PluginExtensionsPort extensions =
                    pluginExtensions == null ? null : pluginExtensions.getIfAvailable();
            if (extensions == null) throw new IOException("unsupportedFileStorageBackend");
            IOException[] failure = new IOException[1];
            var results =
                    extensions.extensions(
                            BlobStorageProviderPort.class,
                            provider -> {
                                String id = provider.backendId();
                                if (id == null
                                        || !backendId.equals(id.trim().toLowerCase(Locale.ROOT))) {
                                    return null;
                                }
                                try {
                                    return call.run(provider);
                                } catch (IOException error) {
                                    failure[0] = error;
                                    return null;
                                }
                            });
            if (failure[0] != null) throw failure[0];
            for (R result : results) {
                if (result != null) return result;
            }
            throw new IOException("unsupportedFileStorageBackend");
        }
    }
}

/**
 * 按注册表与元数据动态路由文件存储：新文件写入当前激活后端（默认 local 独立磁盘，未来可无缝切换 S3/OSS）， 历史文件按 platform_file.storage_backend
 * 精准读取与清理。
 *
 * <p>Routes new writes to the active configured storage backend (defaulting to local disk, ready
 * for pluggable S3/OSS providers) while routing reads and deletions by each file's persisted
 * storage_backend metadata.
 */
package com.acetal.platform.files;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.NoSuchFileException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

public final class RoutedBlobStore implements BlobStore {
    private final FileRepository files;
    private final BlobStorageRegistry registry;

    public RoutedBlobStore(FileRepository files, LocalBlobStore local, PostgresBlobStore postgres) {
        this(files, defaultRegistry(local, postgres));
    }

    public RoutedBlobStore(FileRepository files, BlobStorageRegistry registry) {
        this.files = Objects.requireNonNull(files, "files");
        this.registry = Objects.requireNonNull(registry, "registry");
    }

    private static BlobStorageRegistry defaultRegistry(
            LocalBlobStore local, PostgresBlobStore postgres) {
        Map<String, BlobStore> providers = new LinkedHashMap<>();
        providers.put(LOCAL_BACKEND, local);
        providers.put(POSTGRES_BACKEND, postgres);
        return new BlobStorageRegistry(providers, LOCAL_BACKEND);
    }

    @Override
    public String backendId() {
        return registry.activeWriteBackend();
    }

    @Override
    public Staged stage(UUID key, InputStream source, long maximumBytes) throws IOException {
        var location = files.storageLocation(key).orElse(null);
        String targetBackend =
                location == null ? registry.activeWriteBackend() : location.backend();
        String objectKey = location == null ? null : location.objectKey();
        return registry.require(targetBackend).stageAt(key, objectKey, source, maximumBytes);
    }

    @Override
    public Staged stageAt(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        var location = files.storageLocation(key).orElse(null);
        String targetBackend =
                location == null ? registry.activeWriteBackend() : location.backend();
        String resolvedKey =
                (objectKey != null && !objectKey.isBlank())
                        ? objectKey
                        : (location == null ? null : location.objectKey());
        return registry.require(targetBackend).stageAt(key, resolvedKey, source, maximumBytes);
    }

    @Override
    public InputStream open(UUID key) throws IOException {
        var location =
                files.storageLocation(key)
                        .orElseThrow(() -> new NoSuchFileException(key.toString()));
        BlobStore provider = registry.require(location.backend());
        try {
            return provider.open(key, location.objectKey());
        } catch (NoSuchFileException missing) {
            // 并发迁移可能在这两次调用之间切换了元数据行并清理了原位置。
            // A concurrent migration may have switched storage_backend and removed the old copy.
            var current = files.storageLocation(key).orElse(null);
            if (current != null
                    && (!current.backend().equals(location.backend())
                            || !Objects.equals(current.objectKey(), location.objectKey()))) {
                return registry.require(current.backend()).open(key, current.objectKey());
            }
            throw missing;
        }
    }

    @Override
    public void delete(UUID key) throws IOException {
        var location = files.storageLocation(key).orElse(null);
        if (location == null) {
            for (String registered : registry.registeredBackends()) {
                var store = registry.find(registered);
                if (store.isPresent()) store.get().delete(key);
            }
            return;
        }
        registry.require(location.backend()).delete(key, location.objectKey());
        if (POSTGRES_BACKEND.equals(location.backend()) && files.legacyLocalCleanupPending(key)) {
            var local = registry.find(LOCAL_BACKEND);
            if (local.isPresent()) local.get().delete(key, location.objectKey());
            files.finishLegacyLocalCleanup(key);
        }
    }

    @Override
    public boolean deletionPending(UUID key) throws IOException {
        var location = files.storageLocation(key).orElse(null);
        if (location == null) return false;
        boolean providerPending =
                registry.require(location.backend()).deletionPending(key, location.objectKey());
        if (POSTGRES_BACKEND.equals(location.backend())) {
            return files.legacyLocalCleanupPending(key) || providerPending;
        }
        return providerPending;
    }
}

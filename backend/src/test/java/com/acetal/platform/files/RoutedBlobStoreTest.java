package com.acetal.platform.files;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class RoutedBlobStoreTest {

    @Test
    void writesDefaultToLocalAndReadsHistoricalPostgresAndFutureOssProviders(@TempDir Path tempDir)
            throws Exception {
        var repo = mock(FileRepository.class);
        var local = new LocalBlobStore(tempDir);
        var postgres = mock(PostgresBlobStore.class);
        var oss = mock(BlobStore.class);
        when(oss.backendId()).thenReturn("aliyun-oss");

        Map<String, BlobStore> providers = new LinkedHashMap<>();
        providers.put(BlobStore.LOCAL_BACKEND, local);
        providers.put(BlobStore.POSTGRES_BACKEND, postgres);
        var registry = new BlobStorageRegistry(providers, BlobStore.LOCAL_BACKEND);
        registry.register(oss);

        var routed = new RoutedBlobStore(repo, registry);
        assertEquals("local", routed.backendId());

        // New upload stages and publishes to local disk by default.
        UUID localId = UUID.randomUUID();
        when(repo.storageBackend(localId)).thenReturn(Optional.of("local"));
        byte[] payload = "acetal-local-file".getBytes(StandardCharsets.UTF_8);
        var stored = routed.put(localId, new ByteArrayInputStream(payload), payload.length);
        assertEquals(payload.length, stored.size());
        try (InputStream in = routed.open(localId)) {
            assertArrayEquals(payload, in.readAllBytes());
        }

        // Historical postgres files remain readable without migration.
        UUID pgId = UUID.randomUUID();
        byte[] pgPayload = "legacy-db-file".getBytes(StandardCharsets.UTF_8);
        when(repo.storageBackend(pgId)).thenReturn(Optional.of("postgres"));
        when(postgres.open(pgId)).thenReturn(new ByteArrayInputStream(pgPayload));
        try (InputStream in = routed.open(pgId)) {
            assertArrayEquals(pgPayload, in.readAllBytes());
        }

        // Future OSS plugin backend can be activated for new writes dynamically.
        registry.setActiveWriteBackend("aliyun-oss");
        assertEquals("aliyun-oss", routed.backendId());
        UUID ossId = UUID.randomUUID();
        when(repo.storageBackend(ossId)).thenReturn(Optional.of("aliyun-oss"));
        byte[] ossPayload = "oss-object".getBytes(StandardCharsets.UTF_8);
        when(oss.open(ossId)).thenReturn(new ByteArrayInputStream(ossPayload));
        try (InputStream in = routed.open(ossId)) {
            assertArrayEquals(ossPayload, in.readAllBytes());
        }

        // Deletion routes to the owning backend.
        routed.delete(ossId);
        verify(oss).delete(ossId);
    }

    @Test
    void registryPreventsUnregisteringActiveWriteBackend() throws IOException {
        var local = mock(BlobStore.class);
        var s3 = mock(BlobStore.class);
        var registry =
                new BlobStorageRegistry(Map.of("local", local, "s3", s3), BlobStore.LOCAL_BACKEND);

        assertThrows(IllegalStateException.class, () -> registry.unregister("local"));
        registry.setActiveWriteBackend("s3");
        registry.unregister("local");
        assertFalse(registry.registeredBackends().contains("local"));
    }
}

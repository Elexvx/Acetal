package com.acetal.platform.files;

import static org.junit.jupiter.api.Assertions.*;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class StorageObjectKeyLayoutTest {
    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-27T12:00:00Z"), ZoneOffset.UTC);

    @Test
    void formatsReadableCategorizedKeyWithChineseAndEnglishNames() {
        UUID id = UUID.fromString("eb98400e-c57f-4ce1-bc70-1aea0f8069b1");
        assertEquals(
                "branding/2026-12/branding-favicon__eb98400e.png",
                StorageObjectKeyLayout.forUpload(
                        StorageObjectKeyLayout.CATEGORY_BRANDING,
                        id,
                        "branding-favicon.png",
                        FIXED_CLOCK));
        assertEquals(
                "files/2026-12/2026年度-财务汇报-终稿__eb98400e.pdf",
                StorageObjectKeyLayout.forUpload(
                        StorageObjectKeyLayout.CATEGORY_FILES,
                        id,
                        "2026年度 财务汇报 (终稿?).PDF",
                        FIXED_CLOCK));
        assertEquals(
                "avatars/2026-12/avatar__eb98400e.png",
                StorageObjectKeyLayout.forUpload(
                        StorageObjectKeyLayout.CATEGORY_AVATARS, id, "avatar.png", FIXED_CLOCK));
    }

    @Test
    void rejectsPathTraversalAndUnsafeObjectKeys() {
        assertThrows(
                IllegalArgumentException.class,
                () -> StorageObjectKeyLayout.validateRelativeKey("../secret.txt"));
        assertThrows(
                IllegalArgumentException.class,
                () -> StorageObjectKeyLayout.validateRelativeKey("/etc/passwd"));
        assertThrows(
                IllegalArgumentException.class,
                () -> StorageObjectKeyLayout.validateRelativeKey("files//report.pdf"));
        assertThrows(
                IllegalArgumentException.class,
                () -> StorageObjectKeyLayout.validateRelativeKey("files\\report.pdf"));
    }

    @Test
    void localBlobStorePersistsReadableHierarchyAndKeepsLegacyFallback(@TempDir Path tempDir)
            throws Exception {
        LocalBlobStore store = new LocalBlobStore(tempDir);
        UUID structuredId = UUID.fromString("11223344-5566-7788-99aa-bbccddeeff00");
        String objectKey =
                StorageObjectKeyLayout.forUpload(
                        StorageObjectKeyLayout.CATEGORY_FILES,
                        structuredId,
                        "测试报告.txt",
                        FIXED_CLOCK);
        byte[] payload = "readable-layout-check".getBytes(StandardCharsets.UTF_8);

        try (var staged =
                store.stageAt(structuredId, objectKey, new ByteArrayInputStream(payload), 1024)) {
            staged.publish();
        }

        Path expectedDiskPath = tempDir.resolve("files/2026-12/测试报告__11223344.txt");
        assertTrue(Files.isRegularFile(expectedDiskPath));
        try (var in = store.open(structuredId, objectKey)) {
            assertArrayEquals(payload, in.readAllBytes());
        }

        store.delete(structuredId, objectKey);
        assertFalse(Files.exists(expectedDiskPath));

        UUID legacyId = UUID.fromString("aabbccdd-1122-3344-5566-77889900aabb");
        try (var staged = store.stage(legacyId, new ByteArrayInputStream(payload), 1024)) {
            staged.publish();
        }
        assertTrue(Files.isRegularFile(tempDir.resolve("aa/" + legacyId + ".blob")));
    }
}

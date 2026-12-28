package com.acetal.platform.files;

import java.io.*;
import java.util.UUID;

/**
 * Opaque storage keys only. Authorization and original filenames belong to the metadata service.
 */
public interface BlobStore {
    String LOCAL_BACKEND = "local";
    String POSTGRES_BACKEND = "postgres";

    record Stored(UUID key, long size, String sha256) {}

    /** Identifier persisted in platform_file.storage_backend for newly staged objects. */
    default String backendId() {
        return LOCAL_BACKEND;
    }

    /** Single-owner staging handle; closing discards temporary bytes, never published bytes. */
    interface Staged extends AutoCloseable {
        Stored metadata();

        void publish() throws IOException;

        @Override
        void close() throws IOException;
    }

    /** Does not close the caller's input stream; consumes at most maximumBytes + 1 bytes. */
    default Stored put(InputStream source, long maximumBytes) throws IOException {
        return put(UUID.randomUUID(), source, maximumBytes);
    }

    /** Publishes once under a pre-reserved metadata key; an existing object is never replaced. */
    default Stored put(UUID key, InputStream source, long maximumBytes) throws IOException {
        try (var staged = stage(key, source, maximumBytes)) {
            staged.publish();
            return staged.metadata();
        }
    }

    Staged stage(UUID key, InputStream source, long maximumBytes) throws IOException;

    /**
     * 按工整可读的相对对象键暂存并发布文件；未提供对象键时回退到默认 UUID 分片路径。
     *
     * <p>Stages and publishes an object under an explicit readable relative key when provided,
     * falling back to the legacy UUID shard path when blank.
     */
    default Staged stageAt(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        return stage(key, source, maximumBytes);
    }

    InputStream open(UUID key) throws IOException;

    default InputStream open(UUID key, String objectKey) throws IOException {
        return open(key);
    }

    /** Removes published and temporary bytes. Caller must first fence out any publisher. */
    void delete(UUID key) throws IOException;

    default void delete(UUID key, String objectKey) throws IOException {
        delete(key);
    }

    /** True while asynchronous storage deletion still leaves bytes for this key. */
    default boolean deletionPending(UUID key) throws IOException {
        return false;
    }

    default boolean deletionPending(UUID key, String objectKey) throws IOException {
        return deletionPending(key);
    }

    final class TooLarge extends IOException {
        public TooLarge() {
            super("fileTooLarge");
        }
    }
}

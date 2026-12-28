package com.acetal.platform.common;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/**
 * 可插拔对象存储提供方契约；支持内置磁盘、S3 兼容存储及未来热插拔云存储插件（如阿里云 OSS、AWS S3）。
 *
 * <p>Pluggable blob storage provider contract shared between L0 and storage plugins (such as Aliyun
 * OSS or AWS S3).
 */
public interface BlobStorageProviderPort {
    /** 已暂存对象的物理元数据。 Physical metadata of a staged blob. */
    record StoredObject(UUID key, String objectKey, long size, String sha256) {}

    /** 存储后端健康检查结果。 Health check result of a storage backend. */
    record HealthStatus(boolean healthy, String detail) {}

    /** 单持有者暂存句柄；未发布前关闭会回收临时字节，绝不删除已发布对象。 Single-owner staging handle. */
    interface StagedUpload extends AutoCloseable {
        /** 返回暂存对象的大小、摘要与对象键。 Returns staged size, SHA-256 digest and object key. */
        StoredObject metadata();

        /** 将暂存字节原子发布到正式位置。 Atomically publishes staged bytes to the final object key. */
        void publish() throws IOException;

        @Override
        void close() throws IOException;
    }

    /** 返回稳定后端标识（写入 platform_file.storage_backend）。 Returns stable backend id. */
    String backendId();

    /** 返回面向管理界面的可读名称。 Returns human-readable backend display name. */
    default String displayName() {
        return backendId();
    }

    /** 暂存上传流并校验字节上限与 SHA-256。 Stages an upload stream with size limit and SHA-256. */
    StagedUpload stage(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException;

    /** 打开已发布对象读取流。 Opens an input stream for a published object. */
    InputStream open(UUID key, String objectKey) throws IOException;

    /** 删除已发布及残留暂存字节（幂等）。 Idempotently deletes published and temporary bytes. */
    void delete(UUID key, String objectKey) throws IOException;

    /** 异步删除尚未彻底清空时返回 true。 Returns true while asynchronous deletion is still pending. */
    default boolean deletionPending(UUID key, String objectKey) throws IOException {
        return false;
    }

    /** 返回后端连通性健康状态。 Checks backend connectivity and readiness. */
    default HealthStatus healthCheck() {
        return new HealthStatus(true, "ok");
    }

    /** 可选能力：生成短时效预签名下载链接。 Optional capability: generates a short-lived presigned URL. */
    default Optional<String> presignedDownloadUrl(UUID key, String objectKey, Duration ttl) {
        return Optional.empty();
    }
}

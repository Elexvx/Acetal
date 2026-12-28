/**
 * 零外部依赖的 S3 协议兼容对象存储实现（委托给 storage-sdk 的 S3ObjectStorageClient），统一支持 AWS S3、MinIO、 阿里云 OSS（S3
 * 兼容模式）、腾讯云 COS 等对象存储服务。
 *
 * <p>Zero-dependency S3-compatible BlobStore delegating to S3ObjectStorageClient from storage-sdk,
 * supporting AWS S3, MinIO, Aliyun OSS, Tencent Cloud COS, and Cloudflare R2.
 */
package com.acetal.platform.files;

import com.acetal.platform.common.BlobStorageProviderPort;
import com.acetal.plugin.sdk.storage.S3ObjectStorageClient;
import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.Duration;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

public final class S3CompatibleBlobStore implements BlobStore, BlobStorageProviderPort {
    public static final String BACKEND_ID = "s3";

    public record Config(
            String backendId,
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
            backendId =
                    (backendId == null || backendId.isBlank())
                            ? BACKEND_ID
                            : backendId.trim().toLowerCase();
        }
    }

    private final Config config;
    private final S3ObjectStorageClient client;

    public S3CompatibleBlobStore(Config config) {
        this(config, Clock.systemUTC());
    }

    S3CompatibleBlobStore(Config config, Clock clock) {
        this.config = Objects.requireNonNull(config, "config");
        this.client =
                new S3ObjectStorageClient(
                        new S3ObjectStorageClient.Config(
                                config.endpoint(),
                                config.region(),
                                config.bucket(),
                                config.accessKey(),
                                config.secretKey(),
                                config.keyPrefix(),
                                config.pathStyleAccess(),
                                config.connectTimeout(),
                                config.requestTimeout()),
                        Objects.requireNonNull(clock, "clock"));
    }

    @Override
    public String backendId() {
        return config.backendId();
    }

    @Override
    public String displayName() {
        return "S3 Compatible (" + config.bucket() + ")";
    }

    @Override
    public Staged stage(UUID key, InputStream source, long maximumBytes) throws IOException {
        return stageAt(key, null, source, maximumBytes);
    }

    @Override
    public Staged stageAt(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        BlobStorageProviderPort.StagedUpload upload = stage(key, objectKey, source, maximumBytes);
        BlobStorageProviderPort.StoredObject meta = upload.metadata();
        var stored = new Stored(meta.key(), meta.size(), meta.sha256());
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
    public StagedUpload stage(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        try {
            return client.stage(key, objectKey, source, maximumBytes);
        } catch (S3ObjectStorageClient.PayloadTooLargeException tooLarge) {
            throw new BlobStore.TooLarge();
        }
    }

    @Override
    public InputStream open(UUID key) throws IOException {
        return open(key, null);
    }

    @Override
    public InputStream open(UUID key, String objectKey) throws IOException {
        return client.open(key, objectKey);
    }

    @Override
    public void delete(UUID key) throws IOException {
        delete(key, null);
    }

    @Override
    public void delete(UUID key, String objectKey) throws IOException {
        client.delete(key, objectKey);
    }

    @Override
    public boolean deletionPending(UUID key, String objectKey) {
        return false;
    }

    @Override
    public HealthStatus healthCheck() {
        return client.healthCheck();
    }

    @Override
    public Optional<String> presignedDownloadUrl(UUID key, String objectKey, Duration ttl) {
        return client.presignedDownloadUrl(key, objectKey, ttl);
    }
}

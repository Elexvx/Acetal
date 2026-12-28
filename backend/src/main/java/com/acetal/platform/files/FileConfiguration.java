package com.acetal.platform.files;

import com.acetal.platform.common.PluginExtensionsPort;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;

@Configuration
public class FileConfiguration {
    @Bean
    FileQuota fileQuota(
            @Value("${acetal.files.default-bytes:${acetal.files.maximum-bytes:1073741824}}")
                    long bytes,
            @Value("${acetal.files.default-files:${acetal.files.maximum-files:1000}}") long files) {
        return new FileQuota(bytes, files);
    }

    @Bean
    LocalBlobStore localBlobStore(@Value("${acetal.files.local-root:.runtime/files}") String root)
            throws IOException {
        return new LocalBlobStore(Path.of(root));
    }

    @Bean
    PostgresBlobStore postgresBlobStore(
            JdbcTemplate jdbc, FileRepository files, PlatformTransactionManager manager) {
        return new PostgresBlobStore(jdbc, files, manager);
    }

    @Bean
    BlobStorageRegistry blobStorageRegistry(
            LocalBlobStore local,
            PostgresBlobStore postgres,
            ObjectProvider<PluginExtensionsPort> pluginExtensions,
            @Value("${acetal.files.storage-backend:local}") String defaultBackend,
            @Value("${acetal.files.s3.enabled:false}") boolean s3Enabled,
            @Value("${acetal.files.s3.endpoint:}") String s3Endpoint,
            @Value("${acetal.files.s3.region:us-east-1}") String s3Region,
            @Value("${acetal.files.s3.bucket:}") String s3Bucket,
            @Value("${acetal.files.s3.access-key:}") String s3AccessKey,
            @Value("${acetal.files.s3.secret-key:}") String s3SecretKey,
            @Value("${acetal.files.s3.key-prefix:acetal}") String s3KeyPrefix,
            @Value("${acetal.files.s3.path-style-access:true}") boolean s3PathStyle) {
        Map<String, BlobStore> providers = new LinkedHashMap<>();
        providers.put(BlobStore.LOCAL_BACKEND, local);
        providers.put(BlobStore.POSTGRES_BACKEND, postgres);
        if (s3Enabled) {
            providers.put(
                    S3CompatibleBlobStore.BACKEND_ID,
                    new S3CompatibleBlobStore(
                            new S3CompatibleBlobStore.Config(
                                    S3CompatibleBlobStore.BACKEND_ID,
                                    s3Endpoint,
                                    s3Region,
                                    s3Bucket,
                                    s3AccessKey,
                                    s3SecretKey,
                                    s3KeyPrefix,
                                    s3PathStyle,
                                    Duration.ofSeconds(10),
                                    Duration.ofMinutes(5))));
        }
        return new BlobStorageRegistry(providers, defaultBackend, pluginExtensions);
    }

    @Bean
    @Primary
    BlobStore blobStore(FileRepository files, BlobStorageRegistry registry) {
        return new RoutedBlobStore(files, registry);
    }
}

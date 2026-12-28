/**
 * 可选的存量迁出任务：将历史上写入 PostgreSQL 分块表的文件安全迁出到当前默认外部存储（如 local 磁盘或未来 OSS）， 校验大小与 SHA-256
 * 并在切换元数据后再清理数据库分块；默认关闭，不再把本地文件倒灌进数据库。
 *
 * <p>Optional outward migrator that moves historical PostgreSQL-stored files to the configured
 * external backend (e.g. local disk or future OSS) after verifying size and SHA-256, then discards
 * old DB chunks. Disabled by default; local-to-postgres ingestion is permanently retired.
 */
package com.acetal.platform.files;

import java.io.IOException;
import java.io.InputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public final class LegacyFileBlobMigrator implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(LegacyFileBlobMigrator.class);
    private static final long MIGRATION_LOCK = 481_027L;

    private final FileRepository files;
    private final BlobStorageRegistry registry;
    private final PostgresBlobStore postgres;
    private final DataSource dataSource;
    private final TransactionTemplate transaction;
    private final boolean migrateOutOfPostgres;

    public LegacyFileBlobMigrator(
            FileRepository files,
            BlobStorageRegistry registry,
            PostgresBlobStore postgres,
            DataSource dataSource,
            PlatformTransactionManager transactionManager,
            @Value("${acetal.files.migrate-postgres-to-active:false}")
                    boolean migrateOutOfPostgres) {
        this.files = files;
        this.registry = registry;
        this.postgres = postgres;
        this.dataSource = dataSource;
        this.transaction = new TransactionTemplate(transactionManager);
        this.migrateOutOfPostgres = migrateOutOfPostgres;
    }

    @Override
    public void run(ApplicationArguments arguments) {
        if (!migrateOutOfPostgres) return;
        String targetBackend = registry.activeWriteBackend();
        if (BlobStore.POSTGRES_BACKEND.equals(targetBackend)) return;
        migratePostgresToTarget(targetBackend);
    }

    public int migratePostgresToTarget(String targetBackend) {
        if (BlobStore.POSTGRES_BACKEND.equals(targetBackend)) return 0;
        int migratedCount = 0;
        try (Connection connection = dataSource.getConnection()) {
            if (!acquireLock(connection, true)) return 0;
            try {
                BlobStore target = registry.require(targetBackend);
                while (true) {
                    var batch = files.readyPostgresFiles(50);
                    if (batch.isEmpty()) break;
                    for (var entry : batch) {
                        if (migrateOne(entry, target, targetBackend)) migratedCount++;
                    }
                }
                if (migratedCount > 0) {
                    log.info(
                            "Migrated {} file(s) from postgres to {} storage backend",
                            migratedCount,
                            targetBackend);
                }
                return migratedCount;
            } finally {
                releaseLock(connection);
            }
        } catch (SQLException | IOException | RuntimeException failure) {
            throw new IllegalStateException(
                    "File storage migration from postgres to " + targetBackend + " failed",
                    failure);
        }
    }

    private boolean migrateOne(FileRepository.Entry entry, BlobStore target, String targetBackend)
            throws IOException {
        if (entry.sizeBytes() == null || entry.sha256() == null) return false;
        try (InputStream source = postgres.open(entry.id());
                BlobStore.Staged staged = target.stage(entry.id(), source, entry.sizeBytes())) {
            BlobStore.Stored stored = staged.metadata();
            if (stored.size() != entry.sizeBytes() || !stored.sha256().equals(entry.sha256())) {
                throw new IOException("fileMigrationIntegrityCheckFailed");
            }
            boolean switched =
                    Boolean.TRUE.equals(
                            transaction.execute(
                                    status -> {
                                        if (!files.lockBlobWrite(
                                                entry.id(),
                                                BlobStore.POSTGRES_BACKEND,
                                                "READY",
                                                entry.version(),
                                                false)) {
                                            return false;
                                        }
                                        try {
                                            staged.publish();
                                        } catch (IOException error) {
                                            throw new java.io.UncheckedIOException(error);
                                        }
                                        return files.markMigratedToBackend(
                                                entry.id(),
                                                BlobStore.POSTGRES_BACKEND,
                                                targetBackend,
                                                entry.version(),
                                                stored.size(),
                                                stored.sha256());
                                    }));
            if (!switched) return false;
        } catch (java.io.UncheckedIOException error) {
            throw error.getCause();
        }
        postgres.discard(entry.id());
        return true;
    }

    private boolean acquireLock(Connection connection, boolean wait) throws SQLException {
        String sql = wait ? "SELECT pg_advisory_lock(?)" : "SELECT pg_try_advisory_lock(?)";
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, MIGRATION_LOCK);
            try (ResultSet result = statement.executeQuery()) {
                return wait || (result.next() && result.getBoolean(1));
            }
        }
    }

    private void releaseLock(Connection connection) throws SQLException {
        try (PreparedStatement statement =
                connection.prepareStatement("SELECT pg_advisory_unlock(?)")) {
            statement.setLong(1, MIGRATION_LOCK);
            statement.execute();
        }
    }
}

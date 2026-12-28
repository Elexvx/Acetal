package com.acetal.platform.common;

import java.util.Collection;
import java.util.List;
import org.flywaydb.core.api.CoreMigrationType;
import org.flywaydb.core.api.MigrationVersion;
import org.flywaydb.core.api.resolver.MigrationResolver;
import org.flywaydb.core.api.resolver.ResolvedMigration;
import org.flywaydb.core.internal.resolver.ChecksumCalculator;
import org.flywaydb.core.internal.resolver.ResolvedMigrationImpl;
import org.flywaydb.core.internal.resolver.sql.SqlMigrationExecutor;
import org.flywaydb.core.internal.resource.classpath.ClassPathResource;

/**
 * 固定解析唯一的宿主主基线脚本 {@code db/migration/main.sql}，禁止扫描额外增量脚本。 Deterministically resolves the single
 * host baseline script {@code db/migration/main.sql} without scanning incremental scripts.
 */
public final class MainDatabaseMigrationResolver implements MigrationResolver {
    public static final String SCRIPT = "main.sql";
    public static final String RESOURCE_PATH = "db/migration/" + SCRIPT;
    public static final String VERSION = "1";
    public static final String DESCRIPTION = "main";

    @Override
    public Collection<ResolvedMigration> resolveMigrations(Context context) {
        var resource =
                new ClassPathResource(
                        null,
                        RESOURCE_PATH,
                        context.configuration.getClassLoader(),
                        context.configuration.getEncoding());
        if (!resource.exists()) {
            throw new IllegalStateException("Missing host database baseline: " + RESOURCE_PATH);
        }
        var sqlScript =
                context.sqlScriptFactory.createSqlScript(
                        resource, context.configuration.isMixed(), context.resourceProvider);
        int checksum = ChecksumCalculator.calculate(resource);
        var executor =
                new SqlMigrationExecutor(context.sqlScriptExecutorFactory, sqlScript, false, false);
        return List.of(
                new ResolvedMigrationImpl(
                        MigrationVersion.fromVersion(VERSION),
                        DESCRIPTION,
                        SCRIPT,
                        checksum,
                        null,
                        CoreMigrationType.SQL,
                        resource.getAbsolutePathOnDisk(),
                        executor));
    }
}

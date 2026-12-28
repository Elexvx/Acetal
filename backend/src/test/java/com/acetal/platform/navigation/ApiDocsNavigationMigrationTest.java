package com.acetal.platform.navigation;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.acetal.platform.common.MainDatabaseMigrationResolver;
import java.util.HashSet;
import java.util.Set;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** Applies the fresh-install baseline to an explicitly provisioned disposable database. */
@EnabledIfEnvironmentVariable(named = "ACETAL_MIGRATION_TEST_DB_URL", matches = ".+")
class ApiDocsNavigationMigrationTest {
    private static JdbcTemplate jdbc;
    private static Flyway flyway;

    @BeforeAll
    static void migrateFreshDatabase() {
        String url = System.getenv("ACETAL_MIGRATION_TEST_DB_URL");
        String user = System.getenv("ACETAL_MIGRATION_TEST_DB_USER");
        String password = System.getenv("ACETAL_MIGRATION_TEST_DB_PASSWORD");
        var dataSource = new DriverManagerDataSource(url, user, password);
        jdbc = new JdbcTemplate(dataSource);

        String database = jdbc.queryForObject("SELECT current_database()", String.class);
        assertTrue(
                database != null && database.startsWith("acetal_api_docs_qa_"),
                "Full migration tests require the dedicated acetal_api_docs_qa_* database.");
        assertEquals(
                0,
                jdbc.queryForObject(
                        "SELECT count(*) FROM information_schema.tables "
                                + "WHERE table_schema = 'public' AND table_name = 'flyway_schema_history'",
                        Integer.class),
                "The dedicated migration-test database must be fresh.");

        flyway =
                Flyway.configure()
                        .dataSource(dataSource)
                        .locations("classpath:db/migration")
                        .skipDefaultResolvers(true)
                        .resolvers(new MainDatabaseMigrationResolver())
                        .schemas("public")
                        .defaultSchema("public")
                        .load();
        flyway.migrate();
    }

    @Test
    void freshInitializationBaselineSeedsOnlyCoreCatalogsAndCorePages() {
        assertTrue(
                flyway.info().applied().length == 1,
                "A fresh database should apply the single B52 initialization baseline.");
        assertEquals("1", flyway.info().current().getVersion().getVersion());
        assertEquals("main.sql", flyway.info().current().getScript());

        Set<String> catalogs =
                new HashSet<>(
                        jdbc.queryForList(
                                "SELECT menu_code FROM platform_navigation_menu "
                                        + "WHERE menu_type = 'CATALOG' AND NOT deleted",
                                String.class));
        assertEquals(
                Set.of("overview", "user-management", "operations", "administration"),
                catalogs,
                "Only core navigation catalogs should be seeded in the baseline.");

        Set<String> pages =
                new HashSet<>(
                        jdbc.queryForList(
                                "SELECT section_key FROM platform_navigation_menu "
                                        + "WHERE menu_type = 'PAGE' AND NOT deleted",
                                String.class));
        assertEquals(
                Set.of(
                        "home",
                        "users",
                        "roles",
                        "profile-fields",
                        "security",
                        "audit",
                        "modules",
                        "branding",
                        "navigation",
                        "dictionaries"),
                pages,
                "Only deployed core pages should be seeded in the baseline.");
    }
}

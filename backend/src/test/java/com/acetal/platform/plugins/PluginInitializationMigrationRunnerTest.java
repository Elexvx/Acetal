package com.acetal.platform.plugins;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class PluginInitializationMigrationRunnerTest {
    private static Path root() {
        for (Path path = Path.of("").toAbsolutePath(); path != null; path = path.getParent())
            if (Files.isRegularFile(path.resolve("plugins/bootstrap.json"))) return path;
        throw new IllegalStateException("Plugin sources not found");
    }

    @Test
    void eachBundledPluginAndExampleContainsOneFinalInitializationAndMetadataOnlyHistory()
            throws Exception {
        var directories = new ArrayList<Path>();
        try (var children = Files.list(root().resolve("plugins"))) {
            children.filter(Files::isDirectory)
                    .map(directory -> directory.resolve("migrations"))
                    .filter(Files::isDirectory)
                    .sorted()
                    .forEach(directories::add);
        }
        try (var examples = Files.list(root().resolve("plugins/sdk/examples"))) {
            examples.filter(Files::isDirectory)
                    .map(directory -> directory.resolve("migrations"))
                    .filter(Files::isDirectory)
                    .sorted()
                    .forEach(directories::add);
        }
        assertTrue(directories.size() >= 2, "Expected bundled SDK example plugin migrations");
        for (Path directory : directories) {
            String id = directory.getParent().getFileName().toString();
            PluginMigrationGrantGuard.rejectUntrustedMutations(directory);
            var catalog = PluginInitializationMigrationRunner.readCatalog(id, directory);
            assertFalse(
                    Files.readString(directory.resolve(catalog.script())).isBlank(),
                    "Empty initialization script in " + id);
        }
    }

    private static ArrayList<Map<String, Object>> history(
            PluginInitializationMigrationRunner.Catalog catalog) {
        var rows = new ArrayList<Map<String, Object>>();
        for (var entry : catalog.publishedMigrations())
            rows.add(
                    new LinkedHashMap<>(
                            Map.of(
                                    "version",
                                    entry.version(),
                                    "description",
                                    entry.description(),
                                    "script",
                                    entry.script(),
                                    "checksum",
                                    entry.checksum(),
                                    "type",
                                    "SQL",
                                    "success",
                                    true)));
        return rows;
    }
}

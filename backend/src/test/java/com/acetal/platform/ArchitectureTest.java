package com.acetal.platform;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * 冻结模块依赖图；新增跨功能依赖必须经过显式评审，公共内核不能反向依赖业务。 Freezes the module dependency graph. A new edge between
 * feature modules is an architectural decision: it fails here until the allow-list below is edited
 * on purpose, in review.
 *
 * <p>{@code common} and {@code modules} form the shared kernel; feature modules may use them but
 * the kernel must never reach back into a feature module.
 */
class ArchitectureTest {
    private static final String ROOT = "com.acetal.platform";

    /**
     * 模块到允许依赖的功能邻居；共享内核默认允许。 module -> feature modules it is allowed to depend on (kernel packages
     * are always allowed).
     */
    private static final Map<String, Set<String>> ALLOWED =
            Map.ofEntries(
                    Map.entry("ai", Set.of()),
                    Map.entry("audit", Set.of()),
                    Map.entry("communication", Set.of()),
                    Map.entry("content", Set.of()),
                    Map.entry("dictionaries", Set.of("identity")),
                    // 兼容桥接层仅使用共享租约服务契约；Compatibility bridge uses only shared leased service
                    // contracts.
                    Map.entry("directory", Set.of()),
                    Map.entry("events", Set.of()),
                    Map.entry(
                            "feedback",
                            Set.of("content", "dictionaries", "identity", "notifications")),
                    Map.entry("files", Set.of("identity", "settings")),
                    Map.entry("identity", Set.of()),
                    Map.entry("ledger", Set.of()),
                    Map.entry("localization", Set.of()),
                    Map.entry("mfa", Set.of("identity")),
                    Map.entry("mail", Set.of("communication")),
                    Map.entry("moduleadmin", Set.of("plugins")),
                    Map.entry("plugins", Set.of()),
                    Map.entry("monitoring", Set.of()),
                    Map.entry("navigation", Set.of()),
                    Map.entry("notifications", Set.of()),
                    Map.entry("sensitive", Set.of("dictionaries")),
                    Map.entry("settings", Set.of("dictionaries", "identity")),
                    Map.entry("sms", Set.of("communication")));

    private static final Set<String> KERNEL = Set.of("common", "modules");
    private static JavaClasses production;
    private static final Set<String> publicSourceRoots = new TreeSet<>();

    @BeforeAll
    static void importProduction() throws Exception {
        var paths = new java.util.ArrayList<Path>();
        paths.add(Path.of("target/classes"));
        // 保留已解包的契约 JAR 以便暴露缺失覆盖；Keep extracted contract JARs in the graph instead of hiding missing
        // coverage with empty
        // rules.
        for (Class<?> contract :
                java.util.List.of(
                        com.acetal.platform.content.RichText.class,
                        com.acetal.plugin.sdk.PluginEntry.class,
                        com.acetal.plugin.sdk.common.PaymentCrypto.class)) {
            var source = contract.getProtectionDomain().getCodeSource().getLocation().toURI();
            paths.add(Path.of(source));
            publicSourceRoots.add(Path.of(source).toAbsolutePath().normalize().toString());
        }
        for (String id :
                java.util.List.of(
                        "ai", "feedback", "localization", "sensitive-words", "mfa", "monitoring")) {
            Path candidate =
                    Path.of(
                            "target/test-classes/com/acetal/platform/"
                                    + (id.equals("sensitive-words") ? "sensitive" : id));
            if (Files.isDirectory(candidate)) paths.add(candidate);
        }
        var locations = new java.util.ArrayList<com.tngtech.archunit.core.importer.Location>();
        for (var path : paths) {
            if (path.toString().endsWith(".jar")) {
                try (var jar = new java.util.jar.JarFile(path.toFile())) {
                    locations.add(com.tngtech.archunit.core.importer.Location.of(jar));
                }
            } else if (Files.exists(path)) {
                locations.add(com.tngtech.archunit.core.importer.Location.of(path));
            }
        }
        production =
                new ClassFileImporter()
                        .withImportOption(
                                location ->
                                        !location.toString().contains("Test.class")
                                                && !location.toString().contains("Test$"))
                        .importLocations(locations);
        for (Class<?> contract :
                java.util.List.of(
                        com.acetal.platform.content.RichText.class,
                        com.acetal.plugin.sdk.PluginEntry.class,
                        com.acetal.plugin.sdk.common.PaymentCrypto.class)) {
            assertTrue(
                    production.contain(contract),
                    "SDK artifact missing from architecture graph: " + contract.getName());
        }
    }

    @Test
    void publicArtifactsDoNotReachPrivateHostImplementations() {
        Set<String> publicNames = new TreeSet<>();
        production.forEach(
                type -> {
                    String source =
                            type.getSource()
                                    .map(
                                            value ->
                                                    value.getUri()
                                                            .toString()
                                                            .replaceFirst("^jar:", "")
                                                            .replaceFirst("^file:/+", "/"))
                                    .orElse("");
                    if (publicSourceRoots.stream()
                            .anyMatch(
                                    root ->
                                            source.startsWith(
                                                    root.endsWith(".jar")
                                                            ? root + "!/"
                                                            : root + "/")))
                        publicNames.add(type.getName());
                });
        assertTrue(
                publicNames.size() >= 54,
                "SDK classes must be scanned from their actual artifact locations");
        Set<String> forbidden = new TreeSet<>();
        production.forEach(
                type -> {
                    if (!publicNames.contains(type.getName())) return;
                    type.getDirectDependenciesFromSelf()
                            .forEach(
                                    dependency -> {
                                        String target = dependency.getTargetClass().getName();
                                        if (target.startsWith("com.acetal.")
                                                && !publicNames.contains(target))
                                            forbidden.add(type.getName() + " -> " + target);
                                    });
                });
        assertTrue(
                forbidden.isEmpty(),
                () -> "SDK reaches private host implementations: " + forbidden);
    }

    @Test
    void everyModuleIsDeclaredInTheAllowList() {
        Set<String> found = new TreeSet<>();
        production.forEach(
                c -> {
                    String pkg = c.getPackageName();
                    if (pkg.startsWith(ROOT + ".")) {
                        found.add(pkg.substring(ROOT.length() + 1).split("\\.")[0]);
                    }
                });
        Set<String> known = new TreeSet<>(ALLOWED.keySet());
        known.addAll(KERNEL);
        known.add("web");
        Set<String> undeclared = new TreeSet<>(found);
        undeclared.removeAll(known);
        if (!undeclared.isEmpty()) {
            throw new AssertionError(
                    "New module package(s) "
                            + undeclared
                            + " must be added to ArchitectureTest.ALLOWED");
        }
    }

    @Test
    void featureModulesOnlyDependOnDeclaredNeighbours() {
        Set<String> everyone = new TreeSet<>(ALLOWED.keySet());
        for (var entry : ALLOWED.entrySet()) {
            Set<String> forbidden = new TreeSet<>(everyone);
            forbidden.remove(entry.getKey());
            forbidden.removeAll(entry.getValue());
            noClasses()
                    .that()
                    .resideInAPackage(ROOT + "." + entry.getKey() + "..")
                    .should()
                    .dependOnClassesThat()
                    .resideInAnyPackage(
                            forbidden.stream()
                                    .map(m -> ROOT + "." + m + "..")
                                    .toArray(String[]::new))
                    .because(entry.getKey() + " may only depend on " + entry.getValue())
                    .allowEmptyShould(true)
                    .check(production);
        }
    }

    @Test
    void directoryModuleUsesSharedContractsAndKernelNeverReachesIntoBuiltInModules() {
        noClasses()
                .that()
                .resideInAPackage(ROOT + "..")
                .should()
                .dependOnClassesThat()
                .resideInAPackage("com.acetal.plugins..")
                .check(production);
        var directoryClasses =
                production.stream()
                        .filter(
                                type ->
                                        type.getPackageName()
                                                .startsWith("com.acetal.plugins.directory"))
                        .toList();
        assertTrue(!directoryClasses.isEmpty(), "Import built-in directory production classes");
        var forbidden = new TreeSet<String>();
        for (var source : directoryClasses) {
            for (var dependency : source.getDirectDependenciesFromSelf()) {
                String target = dependency.getTargetClass().getPackageName();
                if (target.startsWith(ROOT + ".")
                        && !target.equals(ROOT + ".common")
                        && !target.startsWith(ROOT + ".common.")
                        && !target.equals(ROOT + ".modules")
                        && !target.startsWith(ROOT + ".modules.")
                        && !target.equals(ROOT + ".identity.api")
                        && !target.startsWith(ROOT + ".identity.api."))
                    forbidden.add(
                            source.getName() + " -> " + dependency.getTargetClass().getName());
            }
        }
        assertTrue(
                forbidden.isEmpty(), () -> "Directory may only use shared contracts: " + forbidden);
    }

    @Test
    void feedbackDependsOnlyOnIdentityPublicApi() {
        Set<String> forbidden = new TreeSet<>();
        for (var source : production) {
            String sourcePackage = source.getPackageName();
            if (!sourcePackage.equals(ROOT + ".feedback")
                    && !sourcePackage.startsWith(ROOT + ".feedback.")) continue;
            for (var dependency : source.getDirectDependenciesFromSelf()) {
                var target = dependency.getTargetClass();
                String targetPackage = target.getPackageName();
                boolean identityPackage =
                        targetPackage.equals(ROOT + ".identity")
                                || targetPackage.startsWith(ROOT + ".identity.");
                if (identityPackage
                        && !targetPackage.equals(ROOT + ".identity.api")
                        && !targetPackage.startsWith(ROOT + ".identity.api.")) {
                    forbidden.add(source.getName() + " -> " + target.getName());
                }
            }
        }
        assertTrue(
                forbidden.isEmpty(),
                () -> "Feedback may only depend on identity.api contracts: " + forbidden);
    }

    @Test
    void kernelNeverReachesIntoFeatureModules() {
        String[] features =
                ALLOWED.keySet().stream().map(m -> ROOT + "." + m + "..").toArray(String[]::new);
        noClasses()
                .that()
                .resideInAnyPackage(ROOT + ".common..", ROOT + ".modules..")
                .should()
                .dependOnClassesThat()
                .resideInAnyPackage(features)
                .check(production);
    }

    @Test
    void controllersDoNotExposeRepositoryRecordsInResponseSignatures() {
        for (var controller : production) {
            if (!controller.isAnnotatedWith(
                    org.springframework.web.bind.annotation.RestController.class)) continue;
            for (var method : controller.getMethods()) {
                for (var type : method.getReturnType().getAllInvolvedRawTypes()) {
                    if (type.getName().contains("Repository$")) {
                        throw new AssertionError(
                                method.getFullName() + " exposes " + type.getName());
                    }
                }
            }
        }
    }

    @Test
    void modulesAreFreeOfCycles() {
        slices().matching(ROOT + ".(*)..").should().beFreeOfCycles().check(production);
    }

    @Test
    void siteConsoleDependsOnlyOnSharedAndSettingsFoundation() {
        noClasses()
                .that()
                .resideInAPackage("com.acetal.plugins.siteconsole..")
                .should()
                .dependOnClassesThat()
                .resideInAnyPackage(
                        "com.acetal.platform.files..",
                        "com.acetal.platform.identity.UserRepository",
                        "com.acetal.plugins.directory..")
                .check(production);
    }

    @Test
    void profileConsoleDependsOnlyOnProfileContractsAndStorage() {
        noClasses()
                .that()
                .resideInAPackage("com.acetal.plugins.profileconsole..")
                .should()
                .dependOnClassesThat()
                .resideInAnyPackage(
                        "com.acetal.platform.files..",
                        "com.acetal.platform.identity.ProfileRepository",
                        "com.acetal.plugins.directory..")
                .check(production);
    }

    @Test
    void authenticationConsoleDependsOnlyOnKernelContractsAndStorage() {
        com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes()
                .that()
                .resideInAPackage("com.acetal.plugins.authenticationconsole..")
                .should()
                .onlyDependOnClassesThat()
                .resideInAnyPackage(
                        "java..",
                        "org..",
                        "tools..",
                        "com.fasterxml.jackson..",
                        "com.acetal.plugin.sdk..",
                        "com.acetal.plugins.authenticationconsole..",
                        "com.acetal.platform.common..",
                        "com.acetal.platform.settings..",
                        "com.acetal.platform.identity.api..",
                        "com.acetal.platform.modules..")
                .check(production);
    }

    @Test
    void navigationConsoleDependsOnlyOnKernelContractsAndNavigationApi() {
        com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes()
                .that()
                .resideInAPackage("com.acetal.plugins.navigationconsole..")
                .should()
                .onlyDependOnClassesThat()
                .resideInAnyPackage(
                        "java..",
                        "jakarta..",
                        "org..",
                        "tools..",
                        "com.fasterxml.jackson..",
                        "com.acetal.plugin.sdk..",
                        "com.acetal.plugins.navigationconsole..",
                        "com.acetal.platform.common..",
                        "com.acetal.platform.navigation.api..",
                        "com.acetal.platform.modules..")
                .check(production);
    }
}

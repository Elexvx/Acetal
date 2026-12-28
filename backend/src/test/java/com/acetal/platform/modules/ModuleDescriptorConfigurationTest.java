package com.acetal.platform.modules;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.acetal.platform.audit.AuditModuleConfiguration;
import com.acetal.platform.communication.CommunicationModuleConfiguration;
import com.acetal.platform.dictionaries.DictionariesModuleConfiguration;
import com.acetal.platform.events.EventsModuleConfiguration;
import com.acetal.platform.files.FilesModuleConfiguration;
import com.acetal.platform.identity.IdentityModuleConfiguration;
import com.acetal.platform.moduleadmin.PlatformModuleDescriptorConfiguration;
import com.acetal.platform.navigation.NavigationModuleConfiguration;
import com.acetal.platform.settings.SettingsModuleConfiguration;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class ModuleDescriptorConfigurationTest {
    @Test
    void hostConfigurationsContributeCoreDescriptorsToTheKernelRegistry() {
        new ApplicationContextRunner()
                .withUserConfiguration(
                        ModuleConfiguration.class,
                        AuditModuleConfiguration.class,
                        DictionariesModuleConfiguration.class,
                        IdentityModuleConfiguration.class,
                        PlatformModuleDescriptorConfiguration.class,
                        SettingsModuleConfiguration.class,
                        FilesModuleConfiguration.class,
                        EventsModuleConfiguration.class,
                        NavigationModuleConfiguration.class,
                        CommunicationModuleConfiguration.class)
                .run(
                        context -> {
                            var registry = context.getBean(ModuleRegistry.class);
                            var ids = registry.modules().stream().map(PlatformModule::id).toList();
                            assertEquals(List.of("identity", "platform"), ids.subList(0, 2));
                            assertEquals(
                                    Set.of(
                                            "identity",
                                            "platform",
                                            "audit-console",
                                            "communication",
                                            "dictionaries",
                                            "settings",
                                            "files",
                                            "events",
                                            "navigation"),
                                    Set.copyOf(ids));
                            assertTrue(registry.require("audit-console").core());
                            assertTrue(registry.require("dictionaries").core());
                        });
    }
}

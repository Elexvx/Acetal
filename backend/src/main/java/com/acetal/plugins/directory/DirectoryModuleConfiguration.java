package com.acetal.plugins.directory;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Built-in permanent core descriptor for user, role, and online-session management. */
@Configuration(proxyBeanMethods = false)
public class DirectoryModuleConfiguration {
    @Bean
    PlatformModule directoryModule() {
        return new PlatformModule(
                "directory", "用户与角色", "1.0.0", List.of("identity", "platform", "files"), true);
    }
}

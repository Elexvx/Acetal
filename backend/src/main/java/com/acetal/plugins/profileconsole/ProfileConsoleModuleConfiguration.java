package com.acetal.plugins.profileconsole;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Built-in permanent core descriptor for account profile field administration. */
@Configuration(proxyBeanMethods = false)
public class ProfileConsoleModuleConfiguration {
    @Bean
    PlatformModule profileConsoleModule() {
        return new PlatformModule(
                "profile-console",
                "资料字段",
                "1.0.0",
                List.of("identity", "settings", "dictionaries"),
                true);
    }
}

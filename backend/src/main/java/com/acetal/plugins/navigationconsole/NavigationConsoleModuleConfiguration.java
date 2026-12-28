package com.acetal.plugins.navigationconsole;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Built-in permanent core descriptor for navigation menu administration. */
@Configuration(proxyBeanMethods = false)
public class NavigationConsoleModuleConfiguration {
    @Bean
    PlatformModule navigationConsoleModule() {
        return new PlatformModule(
                "navigation-console", "导航管理控制台", "1.0.0", List.of("platform", "navigation"), true);
    }
}

package com.acetal.plugins.authenticationconsole;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Built-in permanent core descriptor for authentication and registration security settings. */
@Configuration(proxyBeanMethods = false)
public class AuthenticationConsoleModuleConfiguration {
    @Bean
    PlatformModule authenticationConsoleModule() {
        return new PlatformModule(
                "authentication-console", "认证与安全", "1.0.0", List.of("identity", "settings"), true);
    }
}

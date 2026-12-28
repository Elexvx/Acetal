package com.acetal.plugins.siteconsole;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Built-in permanent core descriptor for branding, watermark, agreements, and maintenance. */
@Configuration(proxyBeanMethods = false)
public class SiteConsoleModuleConfiguration {
    @Bean
    PlatformModule siteConsoleModule() {
        return new PlatformModule(
                "site-console", "站点设置", "1.0.0", List.of("files", "settings"), true);
    }
}

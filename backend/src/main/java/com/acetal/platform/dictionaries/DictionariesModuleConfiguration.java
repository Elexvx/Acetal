package com.acetal.platform.dictionaries;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Runtime descriptor owned by the core dictionary management module. */
@Configuration(proxyBeanMethods = false)
public class DictionariesModuleConfiguration {
    @Bean
    PlatformModule dictionariesModule() {
        return new PlatformModule(
                "dictionaries", "字典管理", "1.0.0", List.of("identity", "platform"), true);
    }
}

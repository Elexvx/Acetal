package com.acetal.platform.audit;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Runtime descriptor owned by the core audit query module. */
@Configuration(proxyBeanMethods = false)
public class AuditModuleConfiguration {
    @Bean
    PlatformModule auditModule() {
        return new PlatformModule("audit-console", "审计查询", "1.0.0", List.of("platform"), true);
    }
}

package com.acetal.platform.ledger;

import com.acetal.platform.modules.PlatformModule;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 收支台账业务模块的运行时描述符。 Runtime descriptor owned by the ledger business module.
 */
@Configuration(proxyBeanMethods = false)
public class LedgerModuleConfiguration {
    @Bean
    PlatformModule ledgerModule() {
        return new PlatformModule(
                "ledger", "收支台账", "1.0.0", List.of("identity", "platform"), true);
    }
}

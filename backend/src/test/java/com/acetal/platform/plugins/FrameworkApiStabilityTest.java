package com.acetal.platform.plugins;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.common.AuditPort;
import com.acetal.platform.common.PluginExtensionsPort;
import com.acetal.platform.common.SecretStorePort;
import com.acetal.platform.modules.ModuleEndpoint;
import com.acetal.plugin.sdk.PluginEntry;
import com.acetal.plugin.sdk.common.PaymentCoreAdminPort;
import com.acetal.plugin.sdk.common.PaymentGatewayPort;
import java.lang.reflect.Modifier;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * 锁定 framework 公开契约类名与核心接口，防止底座升级破坏下游独立子系统或插件二进制兼容性。 Locks public framework contract FQNs and core
 * interfaces so platform upgrades do not silently break independent subsystems or plugins.
 */
class FrameworkApiStabilityTest {
    @Test
    void publicFrameworkContractFqnsRemainStable() {
        var expected =
                List.of(
                        new Contract(
                                "com.acetal.platform.common.AdministrationPort",
                                AdministrationPort.class),
                        new Contract("com.acetal.platform.common.AuditPort", AuditPort.class),
                        new Contract(
                                "com.acetal.platform.common.SecretStorePort",
                                SecretStorePort.class),
                        new Contract(
                                "com.acetal.platform.common.PluginExtensionsPort",
                                PluginExtensionsPort.class),
                        new Contract(
                                "com.acetal.platform.modules.ModuleEndpoint", ModuleEndpoint.class),
                        new Contract("com.acetal.plugin.sdk.PluginEntry", PluginEntry.class),
                        new Contract(
                                "com.acetal.plugin.sdk.common.PaymentGatewayPort",
                                PaymentGatewayPort.class),
                        new Contract(
                                "com.acetal.plugin.sdk.common.PaymentCoreAdminPort",
                                PaymentCoreAdminPort.class));
        for (Contract contract : expected) {
            assertEquals(contract.fqn(), contract.type().getName());
            assertTrue(
                    Modifier.isPublic(contract.type().getModifiers()),
                    contract.fqn() + " must stay public");
        }
    }

    @Test
    void paymentGatewayAndCorePortsPreserveRequiredMethods() throws Exception {
        assertTrue(PaymentGatewayPort.class.isInterface());
        assertEquals(String.class, PaymentGatewayPort.class.getMethod("id").getReturnType());
        assertEquals(
                String.class, PaymentGatewayPort.class.getMethod("callbackPath").getReturnType());
        assertTrue(PaymentCoreAdminPort.class.isInterface());
        assertEquals(
                String.class,
                PaymentCoreAdminPort.class.getMethod("ownerPluginId").getReturnType());
    }

    private record Contract(String fqn, Class<?> type) {}
}

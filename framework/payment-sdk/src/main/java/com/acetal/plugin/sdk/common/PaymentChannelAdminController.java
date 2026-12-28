package com.acetal.plugin.sdk.common;

import com.acetal.platform.common.BoundedBody;
import com.acetal.platform.common.PluginExtensionsPort;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;

/**
 * 支付渠道驱动插件共用的管理配置 HTTP 控制器（仅负责本渠道参数与加密凭据维护，不耦合订单流水）。 Shared HTTP controller for payment channel
 * driver configuration endpoints (manages channel parameters and encrypted credentials only,
 * keeping unified order ledger operations in payment-core).
 */
public abstract class PaymentChannelAdminController {
    private final PluginExtensionsPort extensions;
    private final PaymentCoreAdminPort.PageContext settingsPage;

    /**
     * 使用枚举配置页上下文构造渠道配置控制器。 Constructs the channel settings controller with an enum page context.
     */
    protected PaymentChannelAdminController(
            PluginExtensionsPort extensions, PaymentCoreAdminPort.Page settingsPage) {
        this(extensions, (PaymentCoreAdminPort.PageContext) settingsPage);
    }

    /**
     * 使用通用配置页上下文构造渠道配置控制器。 Constructs the channel settings controller with a generic page context.
     */
    protected PaymentChannelAdminController(
            PluginExtensionsPort extensions, PaymentCoreAdminPort.PageContext settingsPage) {
        this.extensions = extensions;
        this.settingsPage = settingsPage;
    }

    /** 读取当前支付渠道的脱敏配置与凭据就绪状态。 Reads sanitized settings and credential readiness of this channel. */
    @GetMapping("/settings")
    public PaymentCoreAdminPort.SettingsView settings(Authentication auth) {
        return call(service -> service.settings(auth.getName(), settingsPage));
    }

    /** 更新当前支付渠道的参数与加密密钥凭据。 Updates channel parameters and encrypted credentials. */
    @PutMapping("/settings")
    public PaymentCoreAdminPort.SettingsView updateSettings(
            Authentication auth,
            @RequestBody @BoundedBody(maxBytes = 32 * 1024, errorCode = "paymentSettingsInvalid")
                    PaymentCoreAdminPort.SettingsUpdate input) {
        return call(service -> service.updateSettings(auth.getName(), settingsPage, input));
    }

    private <T> T call(java.util.function.Function<PaymentCoreAdminPort, T> action) {
        return PaymentCoreAdminClient.call(extensions, action);
    }
}

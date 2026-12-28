package com.acetal.platform.common;

/**
 * 由支付核心插件导出并受宿主生命周期租约保护的动态支付渠道服务契约。 Drainable plugin service contract exported by payment-core for
 * dynamic channel discovery and self-service billing.
 */
public interface PaymentPublicChannelServicePort
        extends PluginServicePort, PaymentPublicChannelPort {
    /** 返回拥有动态支付渠道服务的插件标识。 Returns the plugin ID owning the public payment channel service. */
    @Override
    default String ownerPluginId() {
        return "payment-core";
    }

    /** 返回动态支付渠道服务的契约类型标识。 Returns the contract type identifier for public payment channels. */
    @Override
    default String serviceType() {
        return "payment-public-channels";
    }
}

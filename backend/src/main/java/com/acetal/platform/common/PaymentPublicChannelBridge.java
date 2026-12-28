package com.acetal.platform.common;

import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * 宿主级公用支付渠道桥接器；当 payment-core 未安装或已停用时平滑返回 enabled=false 与空渠道列表，绝不抛出 503。 Host-level public payment
 * channel bridge; degrades gracefully to enabled=false and an empty channel list when payment-core
 * is disabled or uninstalled instead of throwing 503.
 */
@Component
public final class PaymentPublicChannelBridge implements PaymentPublicChannelPort {
    private final ObjectProvider<PluginServicesPort> plugins;

    /**
     * 使用插件服务提供方构造宿主支付渠道桥接器。 Constructs the host payment channel bridge backed by plugin services.
     */
    public PaymentPublicChannelBridge(ObjectProvider<PluginServicesPort> plugins) {
        this.plugins = plugins;
    }

    /**
     * 返回当前已启用且配置就绪的支付渠道；支付核心停用时平滑返回空列表。 Returns ready payment channels or an empty disabled
     * response.
     */
    @Override
    public ChannelsResponse channels() {
        try {
            return plugins.getObject()
                    .service(
                            "payment-core",
                            PaymentPublicChannelServicePort.class,
                            PaymentPublicChannelServicePort::channels);
        } catch (ResponseStatusException unavailable) {
            if (unavailable.getStatusCode().value() == 503) {
                return new ChannelsResponse(false, List.of());
            }
            throw unavailable;
        }
    }

    /** 查询登录用户本人支付订单列表；支付核心停用时平滑返回空分页。 Lists caller's orders or an empty page when disabled. */
    @Override
    public AccountOrderPage listAccountOrders(
            String actor, String providerId, String status, int page, int size) {
        int safePage = Math.max(1, page);
        int safeSize = Math.clamp(size, 1, 100);
        try {
            return plugins.getObject()
                    .service(
                            "payment-core",
                            PaymentPublicChannelServicePort.class,
                            service ->
                                    service.listAccountOrders(
                                            actor, providerId, status, safePage, safeSize));
        } catch (ResponseStatusException unavailable) {
            if (unavailable.getStatusCode().value() == 503) {
                return new AccountOrderPage(List.of(), 0, safePage, safeSize);
            }
            throw unavailable;
        }
    }

    /** 代理登录用户自服务预下单请求至支付核心插件。 Delegates self-service order creation to payment-core. */
    @Override
    public AccountOrderView createAccountOrder(
            String actor, CreateAccountOrderRequest input, String clientIp) {
        return plugins.getObject()
                .service(
                        "payment-core",
                        PaymentPublicChannelServicePort.class,
                        service -> service.createAccountOrder(actor, input, clientIp));
    }

    /** 代理登录用户本人订单查单请求至支付核心插件。 Delegates self-service order status query to payment-core. */
    @Override
    public AccountOrderView queryAccountOrder(String actor, UUID orderId) {
        return plugins.getObject()
                .service(
                        "payment-core",
                        PaymentPublicChannelServicePort.class,
                        service -> service.queryAccountOrder(actor, orderId));
    }

    /** 代理登录用户本人关单请求至支付核心插件。 Delegates self-service order closure to payment-core. */
    @Override
    public AccountOrderView closeAccountOrder(String actor, UUID orderId) {
        return plugins.getObject()
                .service(
                        "payment-core",
                        PaymentPublicChannelServicePort.class,
                        service -> service.closeAccountOrder(actor, orderId));
    }
}

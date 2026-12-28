package com.acetal.platform.common;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * 宿主级公用动态支付渠道发现与个人自服务收银台契约；仅暴露已安装、已启用且凭据配置就绪的支付渠道，绝不泄露商户密钥。 Host-level dynamic payment channel
 * discovery and self-service cashier contract; exposes only installed, enabled, and
 * credential-ready channels without leaking merchant secrets.
 */
public interface PaymentPublicChannelPort {
    /**
     * 脱敏后的就绪支付渠道摘要。 Sanitized summary of an active and configured payment channel.
     *
     * @param channelId 渠道唯一标识 / Unique channel provider ID
     * @param displayName 渠道展示名称 / Human-readable channel name
     * @param currency 结算币种 / Settlement currency code
     * @param modes 支持的支付交互模式 / Supported payment interaction modes
     */
    record ChannelInfo(String channelId, String displayName, String currency, List<String> modes) {
        public ChannelInfo {
            modes = List.copyOf(modes == null ? List.of() : modes);
        }
    }

    /**
     * 动态支付渠道发现响应；当支付核心未启用时返回 enabled=false 与空列表。 Dynamic channel discovery payload; returns
     * enabled=false and an empty list when payment-core is disabled.
     *
     * @param enabled 支付核心引擎是否已启用 / Whether payment-core is currently active
     * @param channels 当前可用且已配置就绪的渠道列表 / Currently active and configured channels
     */
    record ChannelsResponse(boolean enabled, List<ChannelInfo> channels) {
        public ChannelsResponse {
            channels = List.copyOf(channels == null ? List.of() : channels);
        }
    }

    /** 登录用户个人自服务支付订单视图。 Self-service payment order view scoped to the authenticated caller. */
    record AccountOrderView(
            UUID orderId,
            String merchantOrderNo,
            String providerId,
            long amountFen,
            String currency,
            String subject,
            String status,
            String codeUrl,
            Instant expiresAt,
            Instant paidAt,
            Instant createdAt,
            Instant refundedAt,
            String refundStatus,
            String providerTradeNo) {}

    /** 登录用户个人自服务订单分页结果。 Paginated self-service payment orders for the authenticated caller. */
    record AccountOrderPage(List<AccountOrderView> items, long total, int page, int size) {
        public AccountOrderPage {
            items = List.copyOf(items == null ? List.of() : items);
        }
    }

    /** 登录用户个人自服务下单请求参数。 Self-service payment order creation input. */
    record CreateAccountOrderRequest(
            UUID idempotencyKey, String providerId, long amountFen, String subject) {}

    /**
     * 返回当前所有已启用且配置校验通过的动态支付渠道列表。 Lists all currently enabled and configuration-validated payment
     * channels.
     */
    ChannelsResponse channels();

    /**
     * 分页列出当前登录用户本人的支付订单。 Lists paginated payment orders belonging strictly to the authenticated
     * actor.
     */
    AccountOrderPage listAccountOrders(
            String actor, String providerId, String status, int page, int size);

    /** 为当前登录用户发起一笔自服务支付预下单。 Initiates a self-service payment order for the authenticated actor. */
    AccountOrderView createAccountOrder(
            String actor, CreateAccountOrderRequest input, String clientIp);

    /**
     * 主动查询当前登录用户本人指定订单的最新支付状态。 Queries the latest payment status of an order owned by the actor.
     */
    AccountOrderView queryAccountOrder(String actor, UUID orderId);

    /** 关闭当前登录用户本人尚未支付的订单。 Closes an unpaid order owned by the authenticated actor. */
    AccountOrderView closeAccountOrder(String actor, UUID orderId);
}

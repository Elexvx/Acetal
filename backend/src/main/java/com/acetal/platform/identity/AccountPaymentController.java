package com.acetal.platform.identity;

import com.acetal.platform.common.BoundedBody;
import com.acetal.platform.common.PaymentPublicChannelPort;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 面向所有已登录用户的宿主级公用动态支付渠道发现与个人自服务收银台接口（0 项后台 RBAC 权限门槛）。 Host-level public dynamic payment channel
 * discovery and self-service cashier endpoints for authenticated users (zero RBAC authorities
 * required).
 */
@RestController
@com.acetal.platform.modules.ModuleEndpoint("identity")
@RequestMapping("/api/account/payments")
public class AccountPaymentController {
    private final PaymentPublicChannelPort payments;

    /** 注入宿主支付渠道桥接器。 Constructs the account payment controller with the host payment bridge. */
    public AccountPaymentController(PaymentPublicChannelPort payments) {
        this.payments = payments;
    }

    /**
     * 动态列出当前所有已安装、已启用且配置校验通过的支付渠道。 Dynamically lists all installed, enabled, and configured payment
     * channels.
     */
    @GetMapping("/channels")
    public PaymentPublicChannelPort.ChannelsResponse channels() {
        return payments.channels();
    }

    /** 分页查询当前登录用户本人的支付订单记录。 Lists paginated payment orders owned by the authenticated user. */
    @GetMapping("/orders")
    public PaymentPublicChannelPort.AccountOrderPage orders(
            Authentication auth,
            @RequestParam(required = false) String providerId,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        return payments.listAccountOrders(auth.getName(), providerId, status, page, size);
    }

    /**
     * 由当前登录用户选择任一动态就绪渠道发起扫码支付订单。 Creates a QR payment order for the authenticated user on an active
     * channel.
     */
    @PostMapping("/orders")
    public PaymentPublicChannelPort.AccountOrderView createOrder(
            Authentication auth,
            @RequestBody @BoundedBody(maxBytes = 4096, errorCode = "paymentOrderInvalid")
                    PaymentPublicChannelPort.CreateAccountOrderRequest input,
            HttpServletRequest request) {
        return payments.createAccountOrder(auth.getName(), input, request.getRemoteAddr());
    }

    /** 查询当前登录用户本人订单的最新支付状态。 Queries the latest payment status of an order owned by the caller. */
    @PostMapping("/orders/{id}/query")
    public PaymentPublicChannelPort.AccountOrderView queryOrder(
            Authentication auth, @PathVariable UUID id) {
        return payments.queryAccountOrder(auth.getName(), id);
    }

    /** 关闭当前登录用户本人未支付的订单。 Closes an unpaid payment order owned by the caller. */
    @PostMapping("/orders/{id}/close")
    public PaymentPublicChannelPort.AccountOrderView closeOrder(
            Authentication auth, @PathVariable UUID id) {
        return payments.closeAccountOrder(auth.getName(), id);
    }
}

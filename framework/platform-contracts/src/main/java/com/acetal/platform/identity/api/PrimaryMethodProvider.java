package com.acetal.platform.identity.api;

import com.acetal.platform.common.PrimaryMethod;

/**
 * 插件提供的主认证方式扩展契约（如通行密钥、邮箱验证码、短信验证码、微信登录），由宿主通过插件扩展端口动态发现。 Plugin-owned primary authentication
 * method provider (Passkey, Email OTP, SMS OTP, WeChat), discovered dynamically by the host via
 * {@link com.acetal.platform.common.PluginExtensionsPort}.
 */
public interface PrimaryMethodProvider {
    /** 返回主认证提供方唯一标识。 Return the unique provider identifier. */
    String id();

    /** 返回对应的主认证方式枚举值。 Return the primary authentication method handled by this provider. */
    PrimaryMethod method();

    /**
     * 返回当前提供方是否已完成配置并可用于主认证。 Return whether this provider is configured and ready for primary
     * authentication.
     */
    boolean ready();

    /**
     * 返回用于配置该提供方的可选前端路由标识，无配置页时返回空。 Return the optional frontend route ID for configuring this
     * provider, or {@code null} when none exists.
     */
    default String configurationRoute() {
        return null;
    }
}

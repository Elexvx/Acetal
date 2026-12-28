package com.acetal.platform.common;

import java.util.UUID;

/**
 * 面向身份与通知流程的短信契约；服务商凭据保留在通信模块内部。 Identity-facing SMS contract; provider credentials stay inside
 * communication.
 */
public interface SmsSender {
    /**
     * 能力未就绪返回状态；持久化和基础设施异常仍向上传播。 Non-throwing readiness check; persistence and infrastructure
     * failures propagate.
     */
    default boolean ready() {
        return false;
    }

    /** 组装包含指定验证码的标准验证短信文本。 Formats the localized verification SMS message for a code. */
    String verificationMessage(String code);

    /**
     * 将短信投递请求入队并绑定操作标识与有效期，未就绪时返回 false。 Enqueues an SMS delivery bound to an operation ID and TTL,
     * returning false when unconfigured.
     */
    boolean enqueue(UUID operationId, String recipient, String text, int lifetimeSeconds);

    /**
     * 将验证码短信入队投递，复用统一验证码模板与过期控制。 Enqueues a verification code SMS using the standard template and
     * lifetime policy.
     */
    default boolean enqueueVerification(
            UUID operationId, String recipient, String code, int lifetimeSeconds) {
        return enqueue(operationId, recipient, verificationMessage(code), lifetimeSeconds);
    }
}

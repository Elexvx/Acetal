package com.acetal.platform.common;

import java.util.Set;

/**
 * Exact legacy delivery settings administration grants retain ordinary global delegation after
 * extraction.
 */
public final class DeliverySettingsAuthorityCodes {
    private static final Set<String> SMTP_VALUES =
            Set.of("platform:smtp:access", "platform:smtp:update", "platform:smtp:test");
    private static final Set<String> SMS_VALUES =
            Set.of("platform:sms:access", "platform:sms:update", "platform:sms:test");
    private static final Set<String> VALUES =
            Set.of(
                    "platform:smtp:access",
                    "platform:smtp:update",
                    "platform:smtp:test",
                    "platform:sms:access",
                    "platform:sms:update",
                    "platform:sms:test");

    public static Set<String> smtpValues() {
        return SMTP_VALUES;
    }

    public static Set<String> smsValues() {
        return SMS_VALUES;
    }

    public static Set<String> values() {
        return VALUES;
    }

    private DeliverySettingsAuthorityCodes() {}
}

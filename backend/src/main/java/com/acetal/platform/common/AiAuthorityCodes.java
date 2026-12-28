package com.acetal.platform.common;

import java.util.Set;

/** Exact legacy AI grants retained when their implementation is an external optional plugin. */
public final class AiAuthorityCodes {
    private static final Set<String> VALUES =
            Set.of(
                    "platform:ai-console:access",
                    "platform:ai-console:read-users",
                    "platform:ai-console:create-user",
                    "platform:ai-console:update-user",
                    "platform:ai-console:delete-user",
                    "platform:ai-models:access",
                    "platform:ai-models:create",
                    "platform:ai-models:update",
                    "platform:ai-models:delete",
                    "platform:ai-models:test");

    public static Set<String> values() {
        return VALUES;
    }

    private AiAuthorityCodes() {}
}

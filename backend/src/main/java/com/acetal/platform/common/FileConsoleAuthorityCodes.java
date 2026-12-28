package com.acetal.platform.common;

import java.util.Set;

/** Exact legacy file-center grants retain ordinary global delegation after extraction. */
public final class FileConsoleAuthorityCodes {
    private static final Set<String> VALUES =
            Set.of(
                    "platform:files-all:access",
                    "platform:files-all:update-quota",
                    "platform:files-all:delete",
                    "platform:files-all:purge",
                    "platform:files-all:preview",
                    "platform:files-all:download",
                    "platform:files-all:restore");

    public static Set<String> values() {
        return VALUES;
    }

    private FileConsoleAuthorityCodes() {}
}

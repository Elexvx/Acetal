package com.acetal.platform.common;

import java.util.*;
import java.util.stream.*;

/** Exact legacy site administration grants retain ordinary global delegation after extraction. */
public final class SiteConsoleAuthorityCodes {
    private static final Set<PlatformPageId> PAGES = Set.of(PlatformPageId.BRANDING);
    private static final Set<String> VALUES =
            Stream.concat(
                            PAGES.stream().map(PlatformPageId::accessPermission),
                            Arrays.stream(PlatformOperation.values())
                                    .filter(op -> PAGES.contains(op.page()))
                                    .map(PlatformOperation::permission))
                    .collect(Collectors.toUnmodifiableSet());

    public static Set<String> values() {
        return VALUES;
    }

    private SiteConsoleAuthorityCodes() {}
}

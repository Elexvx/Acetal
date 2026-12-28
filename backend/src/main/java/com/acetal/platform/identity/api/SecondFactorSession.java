package com.acetal.platform.identity.api;

/** Attribute name for the server-side session marker bound to a requirement version. */
public final class SecondFactorSession {
    public static final String REQUIREMENT_VERSION_ATTRIBUTE =
            "acetal.identity.second-factor-requirement-version";

    private SecondFactorSession() {}
}

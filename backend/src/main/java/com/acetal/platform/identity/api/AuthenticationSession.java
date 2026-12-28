package com.acetal.platform.identity.api;

import java.util.List;

/** Server-side, non-secret evidence recorded after final authentication. */
public final class AuthenticationSession {
    public static final String PRIMARY_METHOD = "acetal.identity.primary-method";
    public static final String VERIFIED_FACTORS = "acetal.identity.verified-factors";
    public static final String AUTHENTICATED_AT = "acetal.identity.authenticated-at";
    public static final String AUTHENTICATION_REVISION = "acetal.identity.authentication-revision";
    public static final String PRIMARY_CREDENTIAL_REVISION =
            "acetal.identity.primary-credential-revision";
    public static final String FACTOR_CREDENTIAL_REVISION =
            "acetal.identity.factor-credential-revision";

    private AuthenticationSession() {}

    public static List<String> factors(Object value) {
        if (value instanceof List<?> values)
            return values.stream()
                    .filter(String.class::isInstance)
                    .map(String.class::cast)
                    .toList();
        return List.of();
    }
}

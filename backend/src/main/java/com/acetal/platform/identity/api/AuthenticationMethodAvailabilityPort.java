package com.acetal.platform.identity.api;

import com.acetal.platform.common.PrimaryMethod;
import java.util.Set;

/**
 * Current provider installation and readiness for primary methods that administrators may enable.
 */
public interface AuthenticationMethodAvailabilityPort {
    Set<PrimaryMethod> availableMethods();

    /**
     * Primary methods whose provider module/plugin is currently active (always includes PASSWORD).
     */
    default Set<PrimaryMethod> installedMethods() {
        return availableMethods();
    }

    default boolean available(PrimaryMethod method) {
        return method != null && availableMethods().contains(method);
    }

    default boolean installed(PrimaryMethod method) {
        return method != null && installedMethods().contains(method);
    }
}

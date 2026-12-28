package com.acetal.platform.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class NavigationMenuGrantAlignerTest {
    @Test
    void hostPagesUseAccessGrantsAndTheCatalogScope() {
        var users =
                NavigationMenuGrantAligner.hostPages().stream()
                        .filter(page -> "users".equals(page.sectionKey()))
                        .findFirst()
                        .orElseThrow();
        var branding =
                NavigationMenuGrantAligner.hostPages().stream()
                        .filter(page -> "branding".equals(page.sectionKey()))
                        .findFirst()
                        .orElseThrow();

        assertEquals("platform:users:access", users.permissionKey());
        assertFalse(users.globalOnly());
        assertEquals("platform:branding:access", branding.permissionKey());
        assertTrue(branding.globalOnly());
        assertTrue(
                NavigationMenuGrantAligner.needsUpdate(
                        "platform:feedback:read", false, "platform:feedback:access", false));
        assertTrue(
                NavigationMenuGrantAligner.needsUpdate(
                        "platform:branding:access", false, "platform:branding:access", true));
        assertFalse(
                NavigationMenuGrantAligner.needsUpdate(
                        "platform:users:access", false, "platform:users:access", false));
    }
}

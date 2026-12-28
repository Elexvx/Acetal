package com.acetal.platform.common;

import java.util.Arrays;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Built-in menu rows keep the page access grant and the same global/scoped rule as the catalog.
 * Startup aligns any existing built-in host rows without inserting optional extension pages.
 */
public final class NavigationMenuGrantAligner {
    public record Desired(String sectionKey, String permissionKey, boolean globalOnly) {}

    private NavigationMenuGrantAligner() {}

    public static List<Desired> hostPages() {
        return Arrays.stream(PlatformPageId.values())
                .map(
                        page ->
                                new Desired(
                                        page.id(),
                                        page.accessPermission(),
                                        page.scope() == PlatformOperation.Scope.GLOBAL))
                .toList();
    }

    public static boolean needsUpdate(
            String permissionKey,
            boolean globalOnly,
            String desiredPermission,
            boolean desiredGlobal) {
        return (permissionKey == null
                        ? desiredPermission != null
                        : !permissionKey.equals(desiredPermission))
                || globalOnly != desiredGlobal;
    }

    public static void alignHost(JdbcClient jdbc) {
        if (jdbc == null || !menuTablePresent(jdbc)) return;
        for (Desired desired : hostPages()) alignBuiltIn(jdbc, desired, null);
    }

    public static void alignBuiltIn(JdbcClient jdbc, Desired desired, String moduleId) {
        if (jdbc == null
                || desired == null
                || desired.sectionKey() == null
                || desired.sectionKey().isBlank()) return;
        jdbc.sql(
                        """
                        UPDATE platform_navigation_menu
                           SET permission_key=:permission,
                               global_only=:globalOnly,
                               version=version+1,
                               updated_at=now()
                         WHERE section_key=:section
                           AND menu_type='PAGE'
                           AND deleted=false
                           AND built_in=true
                           AND (CAST(:module AS varchar) IS NULL OR module_id=:module)
                           AND (permission_key IS DISTINCT FROM :permission
                                OR global_only IS DISTINCT FROM :globalOnly)
                        """)
                .param("permission", desired.permissionKey())
                .param("globalOnly", desired.globalOnly())
                .param("section", desired.sectionKey())
                .param("module", moduleId)
                .update();
    }

    private static boolean menuTablePresent(JdbcClient jdbc) {
        return Boolean.TRUE.equals(
                jdbc.sql("SELECT to_regclass('public.platform_navigation_menu') IS NOT NULL")
                        .query(Boolean.class)
                        .single());
    }
}

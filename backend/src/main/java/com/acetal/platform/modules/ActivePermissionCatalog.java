/**
 * 合并固定内置的核心平台权限与当前已安装且启用插件的权限目录，防止已停用或已卸载模块的残留授权继续生效。 Combines fixed built-in core permissions with
 * active enabled-plugin declarations so disabled or uninstalled grants remain dormant.
 */
package com.acetal.platform.modules;

import com.acetal.platform.common.PlatformInstallAuthority;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * 汇集固定内置的核心权限与当前已启用外部插件声明的权限。 Fixed built-in core permissions plus permissions declared by external
 * plugins that are currently installed and enabled.
 */
public final class ActivePermissionCatalog {
    private ActivePermissionCatalog() {}

    public static Set<String> current() {
        var permissions =
                new LinkedHashSet<>(PlatformInstallAuthority.currentPlatformPermissions());
        permissions.addAll(PluginPermissions.values());
        return Set.copyOf(permissions);
    }

    public static Set<String> retain(Collection<String> authorities) {
        if (authorities == null || authorities.isEmpty()) return Set.of();
        var active = current();
        var kept = new LinkedHashSet<String>();
        for (String authority : authorities)
            if (authority != null && active.contains(authority)) kept.add(authority);
        return Set.copyOf(kept);
    }
}

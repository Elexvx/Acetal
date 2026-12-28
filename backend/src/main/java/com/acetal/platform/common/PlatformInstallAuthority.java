package com.acetal.platform.common;

import java.util.LinkedHashSet;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * 安装插件会在进程内加载代码并执行数据库迁移；操作者必须全局持有全部固定内置的核心平台权限，不耦合任何外部可选插件。 Installing a plugin loads in-process
 * code and runs migrations; the actor must globally hold every fixed built-in core platform
 * permission without depending on external optional extensions.
 */
public final class PlatformInstallAuthority {
    private static final Set<String> BUILTIN_CORE_PERMISSIONS = buildCorePermissions();

    private PlatformInstallAuthority() {}

    private static Set<String> buildCorePermissions() {
        var permissions = new LinkedHashSet<String>();
        for (PlatformPageId page : PlatformPageId.values()) {
            permissions.add(page.accessPermission());
        }
        for (PlatformOperation operation : PlatformOperation.values()) {
            permissions.add(operation.permission());
        }
        return Set.copyOf(permissions);
    }

    public static Set<String> currentPlatformPermissions() {
        return BUILTIN_CORE_PERMISSIONS;
    }

    public static void require(AdministrationPort guard, String actor) {
        for (String permission : BUILTIN_CORE_PERMISSIONS)
            if (!guard.hasGlobal(actor, permission))
                throw new ResponseStatusException(
                        HttpStatus.FORBIDDEN, "moduleInstallRequiresPlatformAuthority");
    }
}

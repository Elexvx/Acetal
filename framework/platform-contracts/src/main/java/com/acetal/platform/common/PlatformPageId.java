package com.acetal.platform.common;

/**
 * 常驻内置核心控制台页面的稳定标识；外部可选扩展插件的页面权限由各自 plugin.json 独立声明，不写入宿主枚举。 Stable IDs for built-in permanent
 * core dashboard pages; optional external plugins declare their own page permissions in plugin.json
 * rather than in this host enum.
 */
public enum PlatformPageId {
    USERS("users", PlatformOperation.Scope.SCOPED),
    ROLES("roles", PlatformOperation.Scope.GLOBAL),
    AUDIT("audit", PlatformOperation.Scope.GLOBAL),
    DICTIONARIES("dictionaries", PlatformOperation.Scope.GLOBAL),
    BRANDING("branding", PlatformOperation.Scope.GLOBAL),
    PROFILE_FIELDS("profile-fields", PlatformOperation.Scope.GLOBAL),
    SECURITY("security", PlatformOperation.Scope.GLOBAL),
    MODULES("modules", PlatformOperation.Scope.GLOBAL),
    NAVIGATION("navigation", PlatformOperation.Scope.GLOBAL),
    LEDGER("ledger", PlatformOperation.Scope.SCOPED);

    private final String id;
    private final PlatformOperation.Scope scope;

    PlatformPageId(String id, PlatformOperation.Scope scope) {
        this.id = id;
        this.scope = scope;
    }

    /** 返回页面稳定短标识。 Returns the stable short page identifier. */
    public String id() {
        return id;
    }

    /** 返回进入该页面所需的访问权限编码。 Returns the access permission code required for this page. */
    public String accessPermission() {
        return "platform:" + id + ":access";
    }

    /** 返回该页面默认的全局或受限数据范围。 Returns the default global or scoped data scope for this page. */
    public PlatformOperation.Scope scope() {
        return scope;
    }
}

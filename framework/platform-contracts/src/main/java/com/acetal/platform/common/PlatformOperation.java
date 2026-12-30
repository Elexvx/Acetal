package com.acetal.platform.common;

/**
 * 常驻内置核心声明的操作；每个操作只属于一个内置核心页面。外部可选扩展插件的操作权限由各自 plugin.json 独立声明。 Built-in permanent core
 * operations. Each operation belongs to one built-in core page; optional external plugins declare
 * their own operation permissions in plugin.json.
 */
public enum PlatformOperation {
    USER_CREATE(PlatformPageId.USERS, "create", Scope.SCOPED),
    USER_UPDATE(PlatformPageId.USERS, "update", Scope.SCOPED),
    USER_DELETE(PlatformPageId.USERS, "delete", Scope.SCOPED),
    USER_RESET_PASSWORD(PlatformPageId.USERS, "reset-password", Scope.SCOPED),
    USER_ASSIGN_ROLES(PlatformPageId.USERS, "assign-roles", Scope.SCOPED),
    USER_ASSIGN_ORGANIZATIONS(PlatformPageId.USERS, "assign-organizations", Scope.SCOPED),
    USER_EXPORT(PlatformPageId.USERS, "export", Scope.SCOPED),
    USER_IMPORT(PlatformPageId.USERS, "import", Scope.SCOPED),
    USER_READ_ROLES(PlatformPageId.USERS, "read-roles"),
    USER_ONLINE_USERS(PlatformPageId.USERS, "online-users"),
    USER_TERMINATE_SESSION(PlatformPageId.USERS, "terminate-session"),
    ROLE_CREATE(PlatformPageId.ROLES, "create"),
    ROLE_UPDATE(PlatformPageId.ROLES, "update"),
    ROLE_DELETE(PlatformPageId.ROLES, "delete"),
    ROLE_PREVIEW(PlatformPageId.ROLES, "preview"),
    ROLE_READ_AUTHENTICATION_POLICY(PlatformPageId.ROLES, "read-authentication-policy"),
    ROLE_UPDATE_AUTHENTICATION_POLICY(PlatformPageId.ROLES, "update-authentication-policy"),
    DICTIONARY_CREATE(PlatformPageId.DICTIONARIES, "create"),
    DICTIONARY_UPDATE(PlatformPageId.DICTIONARIES, "update"),
    DICTIONARY_DELETE(PlatformPageId.DICTIONARIES, "delete"),
    DICTIONARY_IMPORT(PlatformPageId.DICTIONARIES, "import"),
    DICTIONARY_EXPORT(PlatformPageId.DICTIONARIES, "export"),
    LEDGER_CREATE(PlatformPageId.LEDGER, "create", Scope.SCOPED),
    LEDGER_UPDATE(PlatformPageId.LEDGER, "update", Scope.SCOPED),
    LEDGER_DELETE(PlatformPageId.LEDGER, "delete", Scope.SCOPED),
    BRANDING_UPDATE(PlatformPageId.BRANDING, "update"),
    BRANDING_WATERMARK_ACCESS(PlatformPageId.BRANDING, "watermark-access"),
    BRANDING_WATERMARK_UPDATE(PlatformPageId.BRANDING, "watermark-update"),
    BRANDING_AGREEMENTS_ACCESS(PlatformPageId.BRANDING, "agreements-access"),
    BRANDING_AGREEMENTS_UPDATE(PlatformPageId.BRANDING, "agreements-update"),
    BRANDING_MAINTENANCE_ACCESS(PlatformPageId.BRANDING, "maintenance-access"),
    BRANDING_MAINTENANCE_UPDATE(PlatformPageId.BRANDING, "maintenance-update"),
    PROFILE_FIELDS_UPDATE(PlatformPageId.PROFILE_FIELDS, "update"),
    PROFILE_FIELDS_READ_DICTIONARIES(PlatformPageId.PROFILE_FIELDS, "read-dictionaries"),
    SECURITY_UPDATE(PlatformPageId.SECURITY, "update"),
    SECURITY_AUTHENTICATION_ACCESS(PlatformPageId.SECURITY, "authentication-access"),
    SECURITY_AUTHENTICATION_UPDATE(PlatformPageId.SECURITY, "authentication-update"),
    SECURITY_REGISTRATION_ACCESS(PlatformPageId.SECURITY, "registration-access"),
    SECURITY_REGISTRATION_UPDATE(PlatformPageId.SECURITY, "registration-update"),
    SECURITY_REGISTRATION_READ_ROLES(PlatformPageId.SECURITY, "registration-read-roles"),
    SECURITY_REGISTRATION_ASSIGN_DEFAULT_ROLE(
            PlatformPageId.SECURITY, "registration-assign-default-role"),
    MODULE_INSTALL(PlatformPageId.MODULES, "install"),
    MODULE_UPDATE(PlatformPageId.MODULES, "update"),
    MODULE_UNINSTALL(PlatformPageId.MODULES, "uninstall"),
    NAVIGATION_CREATE(PlatformPageId.NAVIGATION, "create"),
    NAVIGATION_UPDATE(PlatformPageId.NAVIGATION, "update"),
    NAVIGATION_DELETE(PlatformPageId.NAVIGATION, "delete");

    private final PlatformPageId page;
    private final String action;
    private final Scope scope;

    public enum Scope {
        GLOBAL,
        SCOPED
    }

    PlatformOperation(PlatformPageId page, String action) {
        this(page, action, Scope.GLOBAL);
    }

    PlatformOperation(PlatformPageId page, String action, Scope scope) {
        this.page = page;
        this.action = action;
        this.scope = scope;
    }

    public PlatformPageId page() {
        return page;
    }

    public String action() {
        return action;
    }

    public Scope scope() {
        return scope;
    }

    public String permission() {
        return "platform:" + page.id() + ":" + action;
    }
}

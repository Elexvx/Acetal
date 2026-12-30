package com.acetal.plugins.directory.roles;

import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.common.PlatformPageId;
import java.util.*;

/** Versioned, declarative catalog for all built-in permanent core pages and their grants. */
final class PlatformPermissionCatalog {
    static final int VERSION = 2;

    record Permission(String code, String label, List<String> requires) {
        Permission {
            requires = List.copyOf(requires == null ? List.of() : requires);
        }

        Permission(String code, String label) {
            this(code, label, List.of());
        }
    }

    record Page(
            String id,
            String path,
            String title,
            String navigationGroup,
            int navigationOrder,
            String accessPermission,
            String accessScope,
            List<String> operationPermissions,
            Map<String, String> operationScopes) {
        Page {
            operationPermissions = List.copyOf(operationPermissions);
            operationScopes = Map.copyOf(operationScopes);
        }
    }

    record Group(String id, String title, List<Page> pages, List<Permission> permissions) {
        Group {
            pages = List.copyOf(pages);
            permissions = List.copyOf(permissions);
        }
    }

    private static Page page(
            PlatformPageId page,
            String title,
            String navigationGroup,
            int navigationOrder,
            PlatformOperation... operations) {
        for (var operation : operations)
            if (operation.page() != page)
                throw new IllegalArgumentException(
                        "Operation belongs to another page: " + operation);
        return new Page(
                page.id(),
                "/dashboard/" + page.id(),
                title,
                navigationGroup,
                navigationOrder,
                page.accessPermission(),
                page.scope().name().toLowerCase(Locale.ROOT),
                Arrays.stream(operations).map(PlatformOperation::permission).toList(),
                Arrays.stream(operations)
                        .collect(
                                java.util.stream.Collectors.toUnmodifiableMap(
                                        PlatformOperation::permission,
                                        operation ->
                                                operation
                                                        .scope()
                                                        .name()
                                                        .toLowerCase(Locale.ROOT))));
    }

    private static Group group(String id, String title, Page... pages) {
        List<Page> pageList = List.of(pages);
        var permissions = new LinkedHashMap<String, Permission>();
        for (var page : pageList) {
            permissions.put(
                    page.accessPermission(),
                    new Permission(page.accessPermission(), "permissionPageAccess"));
            for (var code : page.operationPermissions())
                permissions.put(
                        code, new Permission(code, actionLabel(code), actionRequires(code)));
        }
        return new Group(id, title, pageList, List.copyOf(permissions.values()));
    }

    static List<Group> groups() {
        return List.of(
                group(
                        "users",
                        "userManagement",
                        page(
                                PlatformPageId.USERS,
                                "userList",
                                "user-management",
                                10,
                                PlatformOperation.USER_CREATE,
                                PlatformOperation.USER_UPDATE,
                                PlatformOperation.USER_DELETE,
                                PlatformOperation.USER_RESET_PASSWORD,
                                PlatformOperation.USER_ASSIGN_ROLES,
                                PlatformOperation.USER_ASSIGN_ORGANIZATIONS,
                                PlatformOperation.USER_READ_ROLES,
                                PlatformOperation.USER_EXPORT,
                                PlatformOperation.USER_IMPORT,
                                PlatformOperation.USER_ONLINE_USERS,
                                PlatformOperation.USER_TERMINATE_SESSION)),
                group(
                        "roles",
                        "roles",
                        page(
                                PlatformPageId.ROLES,
                                "roles",
                                "user-management",
                                30,
                                PlatformOperation.ROLE_CREATE,
                                PlatformOperation.ROLE_UPDATE,
                                PlatformOperation.ROLE_DELETE,
                                PlatformOperation.ROLE_PREVIEW,
                                PlatformOperation.ROLE_READ_AUTHENTICATION_POLICY,
                                PlatformOperation.ROLE_UPDATE_AUTHENTICATION_POLICY)),
                group(
                        "settings",
                        "systemSettings",
                        page(
                                PlatformPageId.BRANDING,
                                "siteSettings",
                                "administration",
                                20,
                                PlatformOperation.BRANDING_UPDATE,
                                PlatformOperation.BRANDING_WATERMARK_ACCESS,
                                PlatformOperation.BRANDING_WATERMARK_UPDATE,
                                PlatformOperation.BRANDING_AGREEMENTS_ACCESS,
                                PlatformOperation.BRANDING_AGREEMENTS_UPDATE,
                                PlatformOperation.BRANDING_MAINTENANCE_ACCESS,
                                PlatformOperation.BRANDING_MAINTENANCE_UPDATE),
                        page(
                                PlatformPageId.PROFILE_FIELDS,
                                "profileFields",
                                "user-management",
                                50,
                                PlatformOperation.PROFILE_FIELDS_UPDATE,
                                PlatformOperation.PROFILE_FIELDS_READ_DICTIONARIES),
                        page(
                                PlatformPageId.SECURITY,
                                "authenticationSecurity",
                                "user-management",
                                60,
                                PlatformOperation.SECURITY_UPDATE,
                                PlatformOperation.SECURITY_AUTHENTICATION_ACCESS,
                                PlatformOperation.SECURITY_AUTHENTICATION_UPDATE,
                                PlatformOperation.SECURITY_REGISTRATION_ACCESS,
                                PlatformOperation.SECURITY_REGISTRATION_UPDATE,
                                PlatformOperation.SECURITY_REGISTRATION_READ_ROLES,
                                PlatformOperation.SECURITY_REGISTRATION_ASSIGN_DEFAULT_ROLE)),
                group(
                        "modules",
                        "modules",
                        page(
                                PlatformPageId.MODULES,
                                "modules",
                                "administration",
                                10,
                                PlatformOperation.MODULE_INSTALL,
                                PlatformOperation.MODULE_UPDATE,
                                PlatformOperation.MODULE_UNINSTALL)),
                group(
                        "navigation",
                        "navigationManagement",
                        page(
                                PlatformPageId.NAVIGATION,
                                "navigationManagement",
                                "administration",
                                60,
                                PlatformOperation.NAVIGATION_CREATE,
                                PlatformOperation.NAVIGATION_UPDATE,
                                PlatformOperation.NAVIGATION_DELETE)),
                group("audit", "audit", page(PlatformPageId.AUDIT, "audit", "operations", 30)),
                group(
                        "dictionaries",
                        "dictionaries",
                        page(
                                PlatformPageId.DICTIONARIES,
                                "dictionaries",
                                "administration",
                                70,
                                PlatformOperation.DICTIONARY_CREATE,
                                PlatformOperation.DICTIONARY_UPDATE,
                                PlatformOperation.DICTIONARY_DELETE,
                                PlatformOperation.DICTIONARY_IMPORT,
                                PlatformOperation.DICTIONARY_EXPORT)),
                group(
                        "ledger",
                        "ledger",
                        page(
                                PlatformPageId.LEDGER,
                                "ledger",
                                "overview",
                                20,
                                PlatformOperation.LEDGER_CREATE,
                                PlatformOperation.LEDGER_UPDATE,
                                PlatformOperation.LEDGER_DELETE)));
    }

    static Set<String> permissions() {
        return groups().stream()
                .flatMap(group -> group.permissions().stream())
                .map(Permission::code)
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    static Set<String> accessPermissions() {
        return groups().stream()
                .flatMap(group -> group.pages().stream())
                .map(Page::accessPermission)
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    static Set<String> operationPermissions() {
        return Arrays.stream(PlatformOperation.values())
                .map(PlatformOperation::permission)
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    private static List<String> actionRequires(String permission) {
        return switch (permission) {
            case "platform:users:assign-organizations" -> List.of("platform:organizations:access");
            case "platform:users:terminate-session" -> List.of("platform:users:online-users");
            case "platform:branding:watermark-update" ->
                    List.of("platform:branding:watermark-access");
            case "platform:branding:agreements-update" ->
                    List.of("platform:branding:agreements-access");
            case "platform:branding:maintenance-update" ->
                    List.of("platform:branding:maintenance-access");
            case "platform:security:authentication-update" ->
                    List.of("platform:security:authentication-access");
            case "platform:security:registration-update",
                            "platform:security:registration-read-roles" ->
                    List.of("platform:security:registration-access");
            case "platform:security:registration-assign-default-role" ->
                    List.of(
                            "platform:security:registration-access",
                            "platform:security:registration-read-roles");
            default -> List.of();
        };
    }

    private static String actionLabel(String permission) {
        if ("platform:roles:preview".equals(permission)) return "permissionPreviewRole";
        String action = permission.substring(permission.lastIndexOf(':') + 1);
        return switch (action) {
            case "create" -> "permissionCreate";
            case "update" -> "permissionUpdate";
            case "delete" -> "permissionDelete";
            case "import" -> "permissionImport";
            case "export" -> "permissionExport";
            case "install" -> "installPlugin";
            case "uninstall" -> "uninstallPlugin";
            case "reset-password" -> "resetPassword";
            case "online-users" -> "permissionOnlineUsers";
            case "terminate-session" -> "revokeOnlineSession";
            case "assign-roles" -> "permissionAssignRoles";
            case "assign-organizations" -> "permissionAssignOrganizations";
            case "read-roles" -> "permissionReadRoles";
            case "read-authentication-policy" -> "permissionReadAuthenticationPolicy";
            case "update-authentication-policy" -> "permissionUpdateAuthenticationPolicy";
            case "read-dictionaries" -> "permissionReadDictionaries";
            case "watermark-access" -> "permissionWatermarkAccess";
            case "watermark-update" -> "permissionWatermarkUpdate";
            case "agreements-access" -> "permissionAgreementsAccess";
            case "agreements-update" -> "permissionAgreementsUpdate";
            case "maintenance-access" -> "permissionMaintenanceAccess";
            case "maintenance-update" -> "permissionMaintenanceUpdate";
            case "authentication-access" -> "permissionAuthenticationAccess";
            case "authentication-update" -> "permissionAuthenticationUpdate";
            case "registration-access" -> "permissionRegistrationAccess";
            case "registration-update" -> "permissionRegistrationUpdate";
            case "registration-read-roles" -> "permissionRegistrationReadRoles";
            case "registration-assign-default-role" -> "permissionAssignDefaultRole";
            default -> action;
        };
    }

    private PlatformPermissionCatalog() {}
}

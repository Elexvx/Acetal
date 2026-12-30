/**
 * 显式映射全部常驻内置核心路由所需的页面和操作权限及数据范围，未匹配路由交由外部插件授权端口判断，避免根据路径命名推测权限。 Explicitly maps all built-in
 * permanent core routes to page and operation authorities with their scopes, delegating unmatched
 * routes to external plugin authorization rather than inferring permissions from path names.
 */
package com.acetal.platform.identity;

import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.common.PlatformPageId;
import com.acetal.platform.common.PluginAuthorizationPort;
import com.acetal.platform.identity.api.AuthenticationRequestContext;
import com.acetal.platform.identity.api.RequestAuthorizationContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.util.AntPathMatcher;

/** 宿主内置工作台 API 的路由归属式 HTTP 授权策略。 Route-owned HTTP authorization for the built-in dashboard API. */
final class PlatformHttpPermissionPolicy {
    private static final AntPathMatcher PATHS = new AntPathMatcher();
    private static final List<Route> ROUTES = routes();

    record Route(
            String method,
            String path,
            PlatformPageId page,
            List<PlatformOperation> operationsAny,
            List<PlatformPageId> pagesAll,
            boolean previewReadOnly) {
        Route(
                String method,
                String path,
                PlatformPageId page,
                List<PlatformOperation> operationsAny) {
            this(method, path, page, operationsAny, List.of(page), false);
        }

        Route(
                String method,
                String path,
                PlatformPageId page,
                List<PlatformOperation> operationsAny,
                List<PlatformPageId> pagesAll) {
            this(method, path, page, operationsAny, pagesAll, false);
        }

        Route {
            operationsAny = List.copyOf(operationsAny);
            pagesAll = List.copyOf(pagesAll);
            if (!pagesAll.contains(page))
                throw new IllegalArgumentException("Route page must be required");
            if (operationsAny.stream().anyMatch(operation -> operation.page() != page))
                throw new IllegalArgumentException("Route operation belongs to another page");
        }
    }

    private PlatformHttpPermissionPolicy() {}

    static boolean authorize(
            Authentication authentication,
            HttpServletRequest request,
            PluginAuthorizationPort pluginAuthorization) {
        String method = request.getMethod();
        String path = pathWithinApplication(request);
        Route route = routeFor(method, path);
        if (route != null) {
            if (authentication == null
                    || !authentication.isAuthenticated()
                    || authentication instanceof AnonymousAuthenticationToken) return false;
            RequestAuthorizationContext context = authorizationContext(authentication);
            return context != null && matchesContext(route, context);
        }

        return authorizePlugin(authentication, request, pluginAuthorization);
    }

    static boolean previewReadOnly(
            String method, String path, RequestAuthorizationContext context) {
        if (!"GET".equals(method) || context == null) return false;
        Route route = routeFor(method, path);
        return route != null && route.previewReadOnly() && matchesContext(route, context);
    }

    private static boolean matchesContext(Route route, RequestAuthorizationContext context) {
        for (PlatformPageId requiredPage : route.pagesAll()) {
            if (!grantsFor(context, requiredPage.scope()).contains(requiredPage.accessPermission()))
                return false;
        }
        if (route.operationsAny().isEmpty()) return true;
        return route.operationsAny().stream()
                .anyMatch(
                        operation ->
                                grantsFor(context, operation.scope())
                                        .contains(operation.permission()));
    }

    private static boolean authorizePlugin(
            Authentication authentication,
            HttpServletRequest request,
            PluginAuthorizationPort pluginAuthorization) {
        if (pluginAuthorization == null) return false;
        Set<String> authorities =
                authentication == null
                        ? Set.of()
                        : authentication.getAuthorities().stream()
                                .map(GrantedAuthority::getAuthority)
                                .collect(java.util.stream.Collectors.toUnmodifiableSet());
        return pluginAuthorization.authorize(
                request.getMethod(),
                pathWithinApplication(request),
                authorities,
                authentication != null
                        && authentication.isAuthenticated()
                        && !(authentication instanceof AnonymousAuthenticationToken));
    }

    private static RequestAuthorizationContext authorizationContext(Authentication authentication) {
        AuthenticationRequestContext.Snapshot snapshot = AuthenticationRequestContext.current();
        if (snapshot == null
                || snapshot.authorization() == null
                || !authentication.getName().equals(snapshot.principalName())) return null;
        return snapshot.authorization();
    }

    static Route routeFor(String method, String path) {
        for (Route route : ROUTES)
            if (route.method().equals(method) && PATHS.match(route.path(), path)) return route;
        return null;
    }

    static List<Route> routesForTesting() {
        return ROUTES;
    }

    private static Set<String> grantsFor(
            RequestAuthorizationContext context, PlatformOperation.Scope scope) {
        return scope == PlatformOperation.Scope.GLOBAL
                ? context.effectiveGlobalAuthorities()
                : context.effectiveAuthorities();
    }

    private static String pathWithinApplication(HttpServletRequest request) {
        String path = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && path.startsWith(contextPath + "/"))
            return path.substring(contextPath.length());
        return path;
    }

    private static List<Route> routes() {
        var routes = new ArrayList<Route>();

        // 1. 模块管理 / MODULES (built-in plugin runtime & marketplace management)
        page(routes, HttpMethod.GET, PlatformPageId.MODULES, false, "/api/platform/modules");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.MODULES,
                PlatformOperation.MODULE_UPDATE,
                "/api/platform/modules/*/state");
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.MODULES,
                false,
                "/api/platform/modules/plugins",
                "/api/platform/modules/plugins/marketplace",
                "/api/platform/modules/plugins/operations/*");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.MODULES,
                PlatformOperation.MODULE_INSTALL,
                "/api/platform/modules/plugins/import",
                "/api/platform/modules/plugins/marketplace/*/download",
                "/api/platform/modules/plugins/*/install-plan",
                "/api/platform/modules/plugins/*/install");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.MODULES,
                PlatformOperation.MODULE_UNINSTALL,
                "/api/platform/modules/plugins/*/uninstall-plan",
                "/api/platform/modules/plugins/*/uninstall");
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.MODULES,
                false,
                "/api/platform/modules/system-update/status");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.MODULES,
                PlatformOperation.MODULE_UPDATE,
                "/api/platform/modules/system-update/check",
                "/api/platform/modules/system-update/apply");

        // 2. 审计日志 / AUDIT
        page(routes, HttpMethod.GET, PlatformPageId.AUDIT, true, "/api/platform/audit");

        // 3. 字典管理 / DICTIONARIES
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.DICTIONARIES,
                false,
                "/api/platform/dictionaries",
                "/api/platform/dictionaries/*",
                "/api/platform/dictionaries/*/items",
                "/api/platform/dictionaries/*/items/*",
                "/api/platform/dictionaries/*/items/*/ancestors");
        action(
                routes,
                HttpMethod.GET,
                PlatformPageId.DICTIONARIES,
                PlatformOperation.DICTIONARY_EXPORT,
                "/api/platform/dictionaries/*/export");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.DICTIONARIES,
                PlatformOperation.DICTIONARY_IMPORT,
                "/api/platform/dictionaries/preview",
                "/api/platform/dictionaries/import",
                "/api/platform/dictionaries/file-preview",
                "/api/platform/dictionaries/file-import");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.DICTIONARIES,
                PlatformOperation.DICTIONARY_CREATE,
                "/api/platform/dictionaries",
                "/api/platform/dictionaries/*/items");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.DICTIONARIES,
                PlatformOperation.DICTIONARY_UPDATE,
                "/api/platform/dictionaries/*",
                "/api/platform/dictionaries/*/items/*");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.DICTIONARIES,
                PlatformOperation.DICTIONARY_DELETE,
                "/api/platform/dictionaries/*",
                "/api/platform/dictionaries/*/items/*");

        // 4. 导航管理 / NAVIGATION (navigation-console built-in core)
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.NAVIGATION,
                false,
                "/api/platform/navigation/menus",
                "/api/platform/navigation/menus/*");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.NAVIGATION,
                PlatformOperation.NAVIGATION_CREATE,
                "/api/platform/navigation/menus");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.NAVIGATION,
                PlatformOperation.NAVIGATION_UPDATE,
                "/api/platform/navigation/menus/reorder",
                "/api/platform/navigation/menus/*");
        action(
                routes,
                HttpMethod.PATCH,
                PlatformPageId.NAVIGATION,
                PlatformOperation.NAVIGATION_UPDATE,
                "/api/platform/navigation/menus/*/status");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.NAVIGATION,
                PlatformOperation.NAVIGATION_DELETE,
                "/api/platform/navigation/menus/*");

        // 5. 资料字段 / PROFILE_FIELDS (profile-console built-in core)
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.PROFILE_FIELDS,
                List.of(PlatformOperation.PROFILE_FIELDS_READ_DICTIONARIES),
                true,
                "/api/platform/settings/profile-fields/dictionaries");
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.PROFILE_FIELDS,
                true,
                "/api/platform/settings/profile-fields",
                "/api/platform/settings/profile-fields/history",
                "/api/platform/settings/profile-fields/history/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.PROFILE_FIELDS,
                PlatformOperation.PROFILE_FIELDS_UPDATE,
                "/api/platform/settings/profile-fields");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.PROFILE_FIELDS,
                PlatformOperation.PROFILE_FIELDS_UPDATE,
                "/api/platform/settings/profile-fields/rollback");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.PROFILE_FIELDS,
                List.of(PlatformOperation.PROFILE_FIELDS_READ_DICTIONARIES),
                false,
                "/api/dictionaries/*/items",
                "/api/dictionaries/*/items/*");

        // 6. 品牌站点 / BRANDING (site-console built-in core)
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.BRANDING,
                true,
                "/api/platform/settings/branding",
                "/api/platform/settings/branding/history",
                "/api/platform/settings/branding/history/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_UPDATE,
                "/api/platform/settings/branding");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_UPDATE,
                "/api/platform/settings/branding/assets",
                "/api/platform/settings/branding/rollback");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.BRANDING,
                List.of(PlatformOperation.BRANDING_AGREEMENTS_ACCESS),
                true,
                "/api/platform/settings/agreements",
                "/api/platform/settings/agreements/history",
                "/api/platform/settings/agreements/history/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_AGREEMENTS_UPDATE,
                "/api/platform/settings/agreements");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_AGREEMENTS_UPDATE,
                "/api/platform/settings/agreements/rollback");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.BRANDING,
                List.of(PlatformOperation.BRANDING_WATERMARK_ACCESS),
                true,
                "/api/platform/settings/watermark",
                "/api/platform/settings/watermark/history",
                "/api/platform/settings/watermark/history/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_WATERMARK_UPDATE,
                "/api/platform/settings/watermark");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_WATERMARK_UPDATE,
                "/api/platform/settings/watermark/rollback");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.BRANDING,
                List.of(PlatformOperation.BRANDING_MAINTENANCE_ACCESS),
                true,
                "/api/platform/settings/maintenance",
                "/api/platform/settings/maintenance/history",
                "/api/platform/settings/maintenance/history/*");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.BRANDING,
                List.of(PlatformOperation.BRANDING_MAINTENANCE_UPDATE),
                true,
                "/api/platform/settings/maintenance/roles");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_MAINTENANCE_UPDATE,
                "/api/platform/settings/maintenance");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.BRANDING,
                PlatformOperation.BRANDING_MAINTENANCE_UPDATE,
                "/api/platform/settings/maintenance/rollback");

        // 7. 安全设置 / SECURITY (authentication-console built-in core)
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.SECURITY,
                true,
                "/api/platform/settings/security");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.SECURITY,
                PlatformOperation.SECURITY_UPDATE,
                "/api/platform/settings/security");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.SECURITY,
                List.of(PlatformOperation.SECURITY_AUTHENTICATION_ACCESS),
                true,
                "/api/platform/settings/authentication");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.SECURITY,
                PlatformOperation.SECURITY_AUTHENTICATION_UPDATE,
                "/api/platform/settings/authentication");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.SECURITY,
                List.of(PlatformOperation.SECURITY_REGISTRATION_ACCESS),
                true,
                "/api/platform/settings/registration");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.SECURITY,
                List.of(
                        PlatformOperation.SECURITY_REGISTRATION_READ_ROLES,
                        PlatformOperation.SECURITY_REGISTRATION_ASSIGN_DEFAULT_ROLE),
                true,
                "/api/platform/settings/registration/roles");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.SECURITY,
                PlatformOperation.SECURITY_REGISTRATION_UPDATE,
                "/api/platform/settings/registration");

        // 8. 角色管理 / ROLES (directory built-in core)
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.ROLES,
                false,
                "/api/platform/permission-catalog");
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.ROLES,
                true,
                "/api/platform/permissions",
                "/api/platform/roles");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.ROLES,
                PlatformOperation.ROLE_CREATE,
                "/api/platform/roles");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.ROLES,
                List.of(
                        PlatformOperation.ROLE_READ_AUTHENTICATION_POLICY,
                        PlatformOperation.ROLE_UPDATE_AUTHENTICATION_POLICY),
                false,
                "/api/platform/roles/*/authentication-policy");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.ROLES,
                PlatformOperation.ROLE_UPDATE_AUTHENTICATION_POLICY,
                "/api/platform/roles/*/authentication-policy");
        page(routes, HttpMethod.GET, PlatformPageId.ROLES, true, "/api/platform/roles/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.ROLES,
                PlatformOperation.ROLE_UPDATE,
                "/api/platform/roles/*");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.ROLES,
                PlatformOperation.ROLE_DELETE,
                "/api/platform/roles/*");

        // 8b. 账本示例 / LEDGER (built-in demo income/expense CRUD; strictly server-timestamped &
        // scoped)
        page(routes, HttpMethod.GET, PlatformPageId.LEDGER, true, "/api/platform/ledger");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.LEDGER,
                PlatformOperation.LEDGER_CREATE,
                "/api/platform/ledger");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.LEDGER,
                PlatformOperation.LEDGER_UPDATE,
                "/api/platform/ledger/*");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.LEDGER,
                PlatformOperation.LEDGER_DELETE,
                "/api/platform/ledger/*");

        // 9. 用户与在线会话 / USERS & ONLINE SESSIONS (directory built-in core; specific paths precede /*)
        action(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                PlatformOperation.USER_ONLINE_USERS,
                "/api/platform/online-users");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.USERS,
                PlatformOperation.USER_TERMINATE_SESSION,
                "/api/platform/online-users/user/*",
                "/api/platform/online-users/*");
        action(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                PlatformOperation.USER_IMPORT,
                "/api/platform/users/import/template.xlsx",
                "/api/platform/users/import/fields",
                "/api/platform/users/import/*/errors.xlsx",
                "/api/platform/users/import/tasks/*");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.USERS,
                PlatformOperation.USER_IMPORT,
                "/api/platform/users/import/columns",
                "/api/platform/users/import/preview",
                "/api/platform/users/import/*/commit");
        action(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                PlatformOperation.USER_EXPORT,
                "/api/platform/users/export/fields");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.USERS,
                PlatformOperation.USER_EXPORT,
                "/api/platform/users/export.xlsx");
        page(routes, HttpMethod.GET, PlatformPageId.USERS, true, "/api/platform/users");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.USERS,
                PlatformOperation.USER_CREATE,
                "/api/platform/users");
        page(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                true,
                "/api/platform/users/*/profile-values",
                "/api/platform/users/*/profile-dictionaries/*/items",
                "/api/platform/users/*/profile-dictionaries/*/items/*",
                "/api/platform/users/*/file-quota");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                List.of(PlatformOperation.USER_ASSIGN_ROLES),
                true,
                "/api/platform/users/*/file-quota/preview");
        any(
                routes,
                HttpMethod.GET,
                PlatformPageId.USERS,
                List.of(PlatformOperation.USER_READ_ROLES, PlatformOperation.USER_ASSIGN_ROLES),
                false,
                "/api/platform/users/*/role-options",
                "/api/platform/users/*/roles");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.USERS,
                PlatformOperation.USER_ASSIGN_ROLES,
                "/api/platform/users/*/roles");
        action(
                routes,
                HttpMethod.POST,
                PlatformPageId.USERS,
                PlatformOperation.USER_RESET_PASSWORD,
                "/api/platform/users/*/password-reset");
        any(
                routes,
                HttpMethod.PUT,
                PlatformPageId.USERS,
                List.of(
                        PlatformOperation.USER_UPDATE,
                        PlatformOperation.USER_ASSIGN_ROLES,
                        PlatformOperation.USER_ASSIGN_ORGANIZATIONS),
                false,
                "/api/platform/users/*/editor");
        page(routes, HttpMethod.GET, PlatformPageId.USERS, true, "/api/platform/users/*");
        action(
                routes,
                HttpMethod.PUT,
                PlatformPageId.USERS,
                PlatformOperation.USER_UPDATE,
                "/api/platform/users/*");
        action(
                routes,
                HttpMethod.DELETE,
                PlatformPageId.USERS,
                PlatformOperation.USER_DELETE,
                "/api/platform/users/*");

        return List.copyOf(routes);
    }

    private static void page(
            List<Route> routes,
            HttpMethod method,
            PlatformPageId page,
            boolean previewReadOnly,
            String... paths) {
        for (String path : paths)
            routes.add(
                    new Route(
                            method.name(), path, page, List.of(), List.of(page), previewReadOnly));
    }

    private static void action(
            List<Route> routes,
            HttpMethod method,
            PlatformPageId page,
            PlatformOperation operation,
            String... paths) {
        for (String path : paths)
            routes.add(new Route(method.name(), path, page, List.of(operation)));
    }

    private static void any(
            List<Route> routes,
            HttpMethod method,
            PlatformPageId page,
            List<PlatformOperation> operations,
            boolean previewReadOnly,
            String... paths) {
        for (String path : paths)
            routes.add(
                    new Route(
                            method.name(), path, page, operations, List.of(page), previewReadOnly));
    }
}

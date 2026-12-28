package com.acetal.plugin.sdk;

import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * 面向插件业务表的双归属戳（owner_id + scope_group_id）SQL 数据范围过滤构造器；原生兼容角色预览、逐权限范围覆写、员工调岗历史归属隔离与组织模块热插拔自动收缩。 SQL
 * predicate builder for dual-stamped (owner_id + scope_group_id) plugin business tables; natively
 * supports role preview, per-permission scope overrides, historical transfer isolation, and
 * automatic Fail-Closed contraction when the organizations plugin is disabled.
 */
public final class DataScopeSql {
    private DataScopeSql() {}

    /**
     * 生成要求多个权限同时满足的数据范围 SQL 谓词（例如页面访问门禁 + 读取动作权限）。 Builds a conjunctive SQL WHERE predicate
     * requiring all specified permission parameters to authorize visibility over (ownerColumn,
     * groupColumn).
     *
     * @param ownerColumn 业务记录创建人列引用（如 f.owner_id） / Owner column expression
     * @param groupColumn 业务记录归属组列引用（如 f.scope_group_id） / Stamped group column expression
     * @param previewActive 当前请求是否处于角色预览上下文 / Whether role preview is active
     * @param permissionParamNames 权限参数名列表（不含冒号） / JDBC parameter names for permissions
     * @return 可直接嵌入 WHERE 的安全 SQL 布尔表达式 / Safe SQL boolean predicate
     */
    public static String recordPredicate(
            String ownerColumn,
            String groupColumn,
            boolean previewActive,
            String... permissionParamNames) {
        Objects.requireNonNull(ownerColumn, "ownerColumn");
        Objects.requireNonNull(groupColumn, "groupColumn");
        if (permissionParamNames == null || permissionParamNames.length == 0) {
            throw new IllegalArgumentException("At least one permission parameter is required");
        }
        var clauses = new java.util.ArrayList<String>(permissionParamNames.length);
        for (String param : permissionParamNames) {
            if (param == null || !param.matches("[A-Za-z][A-Za-z0-9_]*")) {
                throw new IllegalArgumentException("Invalid permission parameter name: " + param);
            }
            clauses.add(singlePermissionClause(ownerColumn, groupColumn, previewActive, param));
        }
        return "(" + String.join(" AND ", clauses) + ")";
    }

    private static String singlePermissionClause(
            String ownerColumn, String groupColumn, boolean previewActive, String param) {
        String visibleUsersFn =
                previewActive
                        ? "platform_role_preview_visible_users(:actor, :"
                                + param
                                + ", :targetRoleId, :targetRoleVersion)"
                        : "platform_visible_users(:actor, :" + param + ")";
        String visibleGroupsFn =
                previewActive
                        ? "platform_role_preview_visible_scope_groups(:actor, :"
                                + param
                                + ", :targetRoleId, :targetRoleVersion)"
                        : "platform_visible_scope_groups(:actor, :" + param + ")";
        String globalCheck =
                previewActive
                        ? "EXISTS (SELECT 1 FROM platform_role r"
                                + " JOIN platform_role_authority ra ON ra.role_id = r.id AND ra.authority = :"
                                + param
                                + " JOIN platform_user actor_u ON actor_u.username = :actor AND actor_u.enabled"
                                + " JOIN platform_global_authority pga ON pga.user_id = actor_u.id AND pga.authority = :"
                                + param
                                + " WHERE r.id = :targetRoleId AND r.enabled AND r.version = :targetRoleVersion"
                                + " AND COALESCE(ra.data_scope_override, r.data_scope) = 'ALL')"
                        : "EXISTS (SELECT 1 FROM platform_global_authority pga"
                                + " JOIN platform_user actor_u ON actor_u.id = pga.user_id"
                                + " WHERE actor_u.username = :actor AND actor_u.enabled AND pga.authority = :"
                                + param
                                + ")";
        return "("
                + globalCheck
                + " OR ("
                + ownerColumn
                + " = (SELECT u.id FROM platform_user u WHERE u.username = :actor AND u.enabled)"
                + " AND "
                + ownerColumn
                + " IN (SELECT vu.user_id FROM "
                + visibleUsersFn
                + " vu))"
                + " OR ("
                + groupColumn
                + " IS NOT NULL AND "
                + groupColumn
                + " IN (SELECT vg.group_id FROM "
                + visibleGroupsFn
                + " vg)))";
    }

    /**
     * 向查询参数映射绑定操作者与可选角色预览上下文参数。 Binds actor and optional role-preview parameters into the JDBC
     * parameter map.
     */
    public static void bindContext(
            Map<String, Object> params,
            String actor,
            boolean previewActive,
            UUID targetRoleId,
            Long targetRoleVersion) {
        params.put("actor", actor);
        if (previewActive) {
            params.put("targetRoleId", targetRoleId);
            params.put("targetRoleVersion", targetRoleVersion);
        }
    }
}

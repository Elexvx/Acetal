package com.acetal.platform.common;

import java.util.Optional;
import java.util.UUID;

/**
 * 可插拔企业级分组数据范围引擎契约；当组织分组模块（organizations）未安装或已停用时，所有分组范围自动故障关闭（Fail-Closed）收缩为仅本人（SELF）。 Pluggable
 * enterprise group data-scope contract; automatically contracts all group-based scopes to SELF
 * (Fail-Closed) whenever the optional organizations module is disabled or uninstalled.
 */
public interface DataScopePort {
    /**
     * 解析当前操作者所属的主业务分组标识（用于业务单据创建时的双归属戳固化）；当组织模块停用或操作者无有效分组时返回空值。 Resolves the primary active group
     * ID of the actor for dual-stamping new business records; returns empty when the organizations
     * module is inactive or the actor belongs to no active group.
     */
    default Optional<UUID> resolvePrimaryGroupId(String actor) {
        return Optional.empty();
    }

    /**
     * 校验操作者对带有双归属戳（ownerId + scopeGroupId）的业务记录是否同时满足指定权限集合的数据范围。 Reports whether the actor holds
     * data-scope visibility over a dual-stamped business record across all required permissions.
     */
    default boolean canAccessRecord(
            String actor, UUID ownerId, UUID scopeGroupId, String... permissions) {
        return false;
    }

    /**
     * 要求操作者对指定双归属戳业务记录满足全部权限的数据范围，不满足则抛出 403。 Requires data-scope access over the dual-stamped
     * business record across all given permissions, throwing 403 otherwise.
     */
    default void requireRecord(
            String actor, UUID ownerId, UUID scopeGroupId, String... permissions) {}
}

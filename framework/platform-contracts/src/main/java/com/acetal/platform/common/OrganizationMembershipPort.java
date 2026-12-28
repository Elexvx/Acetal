package com.acetal.platform.common;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * 跨插件组织成员关系与可见性契约；由独立组织插件提供实现，目录等消费方通过运行时租约按需调用。 Cross-plugin contract for organization memberships
 * and visibility; implemented by the standalone organizations plugin and invoked on demand under
 * runtime leases.
 */
public interface OrganizationMembershipPort extends PluginServicePort {
    record Membership(long version, List<UUID> organizationIds) {}

    record OrganizationSummary(
            UUID id,
            UUID parentId,
            String code,
            String name,
            boolean enabled,
            int sortNo,
            long version) {}

    /** 返回提供该契约的归属插件标识。 Returns the owning plugin identifier for this contract. */
    @Override
    default String ownerPluginId() {
        return "organizations";
    }

    /** 返回插件内唯一的服务类型编码。 Returns the unique service type identifier within the plugin. */
    @Override
    default String serviceType() {
        return "organization-membership";
    }

    /**
     * 读取指定用户在操作人可见范围内的组织成员关系与版本号。 Reads the target user's organization memberships and version
     * visible to the actor.
     */
    Membership membershipsForContract(UUID userId, String actor);

    /**
     * 在乐观锁校验下更新用户组织归属并返回更新后快照。 Assigns organization memberships under optimistic locking and
     * returns the updated snapshot.
     */
    Membership assign(UUID userId, Long version, Set<UUID> organizationIds, String actor);

    /**
     * 在操作人具备可见性时返回目标组织的摘要信息。 Returns the organization summary when visible to the requesting actor.
     */
    Optional<OrganizationSummary> findSummaryIfVisible(UUID id, String actor);
}

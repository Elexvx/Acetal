package com.acetal.platform.common;

import java.util.Set;
import java.util.UUID;

/** Roles-owned allow-list and assignment operations for the single public-registration role. */
public interface RegistrationRolePort {
    /**
     * 默认公共注册角色允许授予的后台权限集合（极简 Tier-1 自服务模式下为 0 项后台权限）。 Allowed backend authorities for the default
     * public-registration role (empty under Tier-1 self-service).
     */
    Set<String> SELF_SERVICE_AUTHORITIES = Set.of();

    PageResult<Candidate> candidates(PageRequest page);

    Candidate candidate(UUID roleId);

    /**
     * Hold a shared role-row lock and fail unless it remains enabled, SELF-scoped and allow-listed.
     */
    void lockAndRequireEligible(UUID roleId);

    /** Revalidate under a shared role-row lock and assign inside the caller transaction. */
    void assignToNewAccount(UUID accountId, UUID roleId);

    boolean isDefaultRole(UUID roleId);

    record Candidate(
            UUID id, String code, String name, long version, boolean eligible, String reason) {}
}

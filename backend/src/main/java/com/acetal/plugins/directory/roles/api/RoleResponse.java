package com.acetal.plugins.directory.roles.api;

import com.acetal.plugins.directory.roles.RoleRepository;
import java.util.*;

/** Explicit HTTP response; persistence records remain internal to the feature. */
public record RoleResponse(
        UUID id,
        String code,
        String name,
        boolean enabled,
        long version,
        String dataScope,
        Long fileQuotaBytesLimit,
        Long fileQuotaFilesLimit,
        List<String> authorities,
        Map<String, String> authorityScopes,
        List<UUID> customOrganizationIds,
        boolean defaultRegistrationRole) {
    public RoleResponse {
        authorities = List.copyOf(authorities == null ? List.of() : authorities);
        authorityScopes = Map.copyOf(authorityScopes == null ? Map.of() : authorityScopes);
        customOrganizationIds =
                List.copyOf(customOrganizationIds == null ? List.of() : customOrganizationIds);
    }

    public RoleResponse(
            UUID id,
            String code,
            String name,
            boolean enabled,
            long version,
            String dataScope,
            Long fileQuotaBytesLimit,
            Long fileQuotaFilesLimit,
            List<String> authorities,
            boolean defaultRegistrationRole) {
        this(
                id,
                code,
                name,
                enabled,
                version,
                dataScope,
                fileQuotaBytesLimit,
                fileQuotaFilesLimit,
                authorities,
                Map.of(),
                List.of(),
                defaultRegistrationRole);
    }

    public static RoleResponse from(RoleRepository.Role value) {
        if (value == null) return null;
        return new RoleResponse(
                value.id(),
                value.code(),
                value.name(),
                value.enabled(),
                value.version(),
                value.dataScope(),
                value.fileQuotaBytesLimit(),
                value.fileQuotaFilesLimit(),
                value.authorities(),
                value.authorityScopes(),
                value.customOrganizationIds(),
                value.defaultRegistrationRole());
    }
}

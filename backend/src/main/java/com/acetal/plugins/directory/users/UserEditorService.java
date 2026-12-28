package com.acetal.plugins.directory.users;

import com.acetal.platform.common.OrganizationMembershipPort;
import com.acetal.platform.common.PluginServicesPort;
import com.acetal.platform.identity.api.UserProfileValuesPort;
import com.acetal.plugins.directory.roles.RoleService;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Coordinates the independently authorized user-management updates as one transaction. */
@Service
public class UserEditorService {
    public record Profile(String displayName, Boolean enabled) {}

    public record Change(
            Long version,
            Profile profile,
            Set<UUID> roleIds,
            Set<UUID> organizationIds,
            Long profileSchemaVersion,
            Map<String, String> profileValues) {}

    public record Saved(long version) {}

    private final UserService users;
    private final RoleService roles;
    private final OrganizationMembershipPort directOrganizations;
    private final ObjectProvider<PluginServicesPort> pluginServices;
    private final UserProfileValuesPort profileValues;

    public UserEditorService(
            UserService users,
            RoleService roles,
            OrganizationMembershipPort organizations,
            UserProfileValuesPort profileValues) {
        this.users = users;
        this.roles = roles;
        this.directOrganizations = organizations;
        this.pluginServices = null;
        this.profileValues = profileValues;
    }

    @Autowired
    public UserEditorService(
            UserService users,
            RoleService roles,
            ObjectProvider<PluginServicesPort> pluginServices,
            UserProfileValuesPort profileValues) {
        this.users = users;
        this.roles = roles;
        this.directOrganizations = null;
        this.pluginServices = pluginServices;
        this.profileValues = profileValues;
    }

    @Transactional
    public Saved save(UUID id, Change input, String actor) {
        if (input == null
                || input.version() == null
                || (input.profile() == null
                        && input.roleIds() == null
                        && input.organizationIds() == null
                        && input.profileValues() == null)
                || (input.profileValues() != null && input.profileSchemaVersion() == null)
                || (input.profileValues() == null && input.profileSchemaVersion() != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidUser");
        }

        long version = input.version();
        if (input.profileValues() != null) {
            users.requireUpdate(id, actor);
            version =
                    profileValues.writeForEditor(
                            id,
                            actor,
                            version,
                            input.profileSchemaVersion(),
                            input.profileValues());
        }
        if (input.profile() != null) {
            var profile = input.profile();
            var updated =
                    users.update(
                            id,
                            new UserService.UpdateUser(
                                    profile.displayName(), profile.enabled(), version),
                            actor);
            version = updated.version();
        }
        if (input.roleIds() != null) {
            var updated =
                    roles.assign(id, new RoleService.Assignment(version, input.roleIds()), actor);
            version = updated.version();
        }
        if (input.organizationIds() != null) {
            long expectedVersion = version;
            var updated = assignOrganizations(id, expectedVersion, input.organizationIds(), actor);
            version = updated.version();
        }
        return new Saved(version);
    }

    private OrganizationMembershipPort.Membership assignOrganizations(
            UUID id, long version, Set<UUID> organizationIds, String actor) {
        if (directOrganizations != null) {
            return directOrganizations.assign(id, version, organizationIds, actor);
        }
        PluginServicesPort services =
                pluginServices == null ? null : pluginServices.getIfAvailable();
        if (services == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "moduleUnavailable");
        }
        return services.service(
                "organizations",
                OrganizationMembershipPort.class,
                organizations -> organizations.assign(id, version, organizationIds, actor));
    }
}

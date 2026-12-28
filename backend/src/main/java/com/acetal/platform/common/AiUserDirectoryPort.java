package com.acetal.platform.common;

import java.util.UUID;

/** User operations that an external AI plugin may request on behalf of an authorized actor. */
public interface AiUserDirectoryPort {
    /** Safe account projection returned to the AI client; it contains no credential material. */
    record UserView(
            UUID id,
            String username,
            String displayName,
            boolean enabled,
            long version,
            Long fileQuotaBytesOverride,
            Long fileQuotaFilesOverride) {}

    record CreateUser(String username, String displayName, String password) {}

    record UpdateUser(String displayName, Boolean enabled, Long version) {}

    PageResult<UserView> list(PageRequest request, String actor);

    /** Read one currently visible user through the directory's normal authorization path. */
    UserView find(UUID id, String actor);

    /** Load only the target needed by the named AI-console operation permission code. */
    UserView findForOperation(UUID id, String actor, String operationPermission);

    default UserView findForOperation(UUID id, String actor, PlatformOperation operation) {
        if (operation == null) throw new IllegalArgumentException("Operation is required");
        return findForOperation(id, actor, operation.permission());
    }

    UserView create(CreateUser input, String actor);

    UserView update(UUID id, UpdateUser input, String actor);

    void delete(UUID id, long version, String actor);
}

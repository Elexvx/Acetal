package com.acetal.platform.files;

import com.acetal.platform.common.*;
import com.acetal.platform.identity.api.AccountOwnerPort;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Composes kernel file storage adapters directly for host storage regressions. */
final class TestFileWorkflow extends FileService {
    record Usage(
            long chargedBytes,
            long fileCount,
            long pendingDeletingCount,
            long pendingDeletingBytes,
            long maximumBytes,
            long maximumFiles) {}

    private final AccountFileStorageAdapter storage;
    private final FileManagementStorageAdapter management;
    private final AccountOwnerPort accounts;
    private final FileQuotaPolicyPort policies;
    private final AuditPort audit;
    private final TransactionTemplate transactions;
    private final com.acetal.plugins.directory.users.UserFileQuotaService quotaViews;

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota) {
        this(files, accounts, blobs, manager, audit, quota, null);
    }

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota,
            AdministrationPort guard) {
        this(files, accounts, blobs, manager, audit, quota, guard, defaults(quota));
    }

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota,
            AdministrationPort guard,
            FileQuotaPolicyPort policies) {
        this(files, accounts, blobs, manager, audit, quota, guard, policies, null);
    }

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota,
            AdministrationPort guard,
            FileQuotaPolicyPort policies,
            AuthorizationContextBoundaryPort authorization) {
        this(
                files,
                accounts,
                blobs,
                manager,
                audit,
                quota,
                guard,
                policies,
                authorization,
                () -> new FileQuotaPolicyPort.Limits(quota.maximumBytes(), quota.maximumFiles()));
    }

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota,
            AdministrationPort guard,
            FileQuotaPolicyPort policies,
            AuthorizationContextBoundaryPort authorization,
            FileQuotaDefaultsPort quotaDefaults) {
        this(
                files,
                accounts,
                blobs,
                manager,
                audit,
                quota,
                guard,
                policies,
                authorization,
                quotaDefaults,
                null);
    }

    TestFileWorkflow(
            FileRepository files,
            AccountOwnerPort accounts,
            BlobStore blobs,
            PlatformTransactionManager manager,
            AuditPort audit,
            FileQuota quota,
            AdministrationPort guard,
            FileQuotaPolicyPort policies,
            AuthorizationContextBoundaryPort authorization,
            FileQuotaDefaultsPort quotaDefaults,
            RoleAssignmentPreviewPort rolePreview) {
        super(files, accounts, blobs, manager, audit, policies, authorization);
        this.storage = new AccountFileStorageAdapter(files, this);
        this.management = new FileManagementStorageAdapter(files, blobs, audit, manager);
        this.accounts = accounts;
        this.policies = policies;
        this.audit = audit;
        this.transactions = new TransactionTemplate(manager);
        this.quotaViews =
                new com.acetal.plugins.directory.users.UserFileQuotaService(
                        this.storage, policies, quotaDefaults, guard, rolePreview);
    }

    Usage usage(String actor) {
        UUID owner = accounts.id(actor, false);
        var current = storage.usage(owner);
        var limits = policies.forUser(owner);
        return new Usage(
                current.chargedBytes(),
                current.fileCount(),
                current.pendingDeletingCount(),
                current.pendingDeletingBytes(),
                limits.maximumBytes(),
                limits.maximumFiles());
    }

    void delete(String actor, UUID id, long version) {
        transactions.executeWithoutResult(
                status -> {
                    UUID owner = accounts.id(actor, false);
                    var current =
                            storage.findOwned(id, owner)
                                    .orElseThrow(
                                            () ->
                                                    new ResponseStatusException(
                                                            HttpStatus.NOT_FOUND, "fileNotFound"));
                    if (current.version() != version || !storage.requestTrash(id, owner, version)) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "staleRecord");
                    }
                    audit.append(actor, "file.trash", id);
                });
    }

    void restore(String actor, UUID id, long version) {
        transactions.executeWithoutResult(
                status -> {
                    UUID owner = accounts.id(actor, true);
                    var current =
                            storage.findOwned(id, owner)
                                    .orElseThrow(
                                            () ->
                                                    new ResponseStatusException(
                                                            HttpStatus.NOT_FOUND, "fileNotFound"));
                    if (current.version() != version || !storage.restoreOwned(id, owner, version)) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "staleRecord");
                    }
                    audit.append(actor, "file.restore", id);
                });
    }

    void purge(String actor, UUID id, long version) {
        long deletingVersion =
                transactions.execute(
                        status -> {
                            UUID owner = accounts.id(actor, true);
                            var current =
                                    storage.findOwned(id, owner)
                                            .orElseThrow(
                                                    () ->
                                                            new ResponseStatusException(
                                                                    HttpStatus.NOT_FOUND,
                                                                    "fileNotFound"));
                            if (current.version() != version
                                    || !storage.purgeOwned(id, owner, version)) {
                                throw new ResponseStatusException(
                                        HttpStatus.CONFLICT, "staleRecord");
                            }
                            audit.append(actor, "file.purgeRequested", id);
                            return version + 1;
                        });
        management.finishDeletion(id, deletingVersion);
    }

    com.acetal.plugins.directory.users.UserFileQuotaService.UserQuotaView userQuota(
            String actor, UUID userId) {
        return quotaViews.userQuota(actor, userId);
    }

    com.acetal.plugins.directory.users.UserFileQuotaService.UserQuotaPreview previewUserQuota(
            String actor, UUID userId, java.util.Set<UUID> roles) {
        return quotaViews.previewUserQuota(actor, userId, roles);
    }

    private static FileQuotaPolicyPort defaults(FileQuota quota) {
        return new FileQuotaPolicyPort() {
            @Override
            public Limits forUser(UUID user) {
                return new Limits(quota.maximumBytes(), quota.maximumFiles());
            }

            @Override
            public Limits forRoles(java.util.Collection<UUID> roles) {
                return new Limits(quota.maximumBytes(), quota.maximumFiles());
            }
        };
    }
}

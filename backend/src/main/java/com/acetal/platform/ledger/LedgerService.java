package com.acetal.platform.ledger;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.common.AuditPort;
import com.acetal.platform.common.DataScopePort;
import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.common.PlatformPageId;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * 演示收支台账服务：所有时间戳（created_at、updated_at、deleted_at）与归属字段（created_by、owner_id） 均由服务端和 PostgreSQL
 * CURRENT_TIMESTAMP 决定，绝不接收客户端时间输入以防止篡改。
 */
@Service
public class LedgerService {
    private static final BigDecimal MAX_AMOUNT = new BigDecimal("9999999999999999.99");
    private final JdbcClient jdbc;
    private final AdministrationPort guard;
    private final DataScopePort dataScope;
    private final AuditPort audit;

    public LedgerService(
            JdbcClient jdbc, AdministrationPort guard, DataScopePort dataScope, AuditPort audit) {
        this.jdbc = jdbc;
        this.guard = guard;
        this.dataScope = dataScope;
        this.audit = audit;
    }

    public record LedgerEntry(
            UUID id,
            String title,
            String entryType,
            BigDecimal amount,
            UUID createdBy,
            String createdByName,
            UUID ownerId,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt,
            long version) {}

    public record LedgerSummary(
            BigDecimal totalIncome, BigDecimal totalExpense, BigDecimal balance) {}

    public record LedgerListResponse(
            List<LedgerEntry> items, long total, int page, int pageSize, LedgerSummary summary) {}

    public record CreateLedgerInput(String title, String entryType, BigDecimal amount) {}

    public record UpdateLedgerInput(
            String title, String entryType, BigDecimal amount, Long version) {}

    private UUID resolveActorId(String actor) {
        return jdbc.sql(
                        "SELECT id FROM platform_user WHERE username = :actor AND enabled AND deleted_at IS NULL")
                .param("actor", actor)
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "forbidden"));
    }

    private static String normalizeTitle(String raw) {
        if (raw == null || raw.strip().isEmpty() || raw.strip().length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerTitle");
        }
        return raw.strip();
    }

    private static String normalizeType(String raw) {
        if (raw == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerType");
        }
        String normalized = raw.strip().toUpperCase();
        if (!"INCOME".equals(normalized) && !"EXPENSE".equals(normalized)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerType");
        }
        return normalized;
    }

    private static BigDecimal normalizeAmount(BigDecimal raw) {
        if (raw == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerAmount");
        }
        BigDecimal scaled = raw.setScale(2, RoundingMode.HALF_UP);
        if (scaled.compareTo(BigDecimal.ZERO) <= 0 || scaled.compareTo(MAX_AMOUNT) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerAmount");
        }
        return scaled;
    }

    private boolean hasGlobalAccess(String actor, String permission) {
        return dataScope.canAccessRecord(actor, null, null, permission);
    }

    private static LedgerEntry mapRow(ResultSet rs, int row) throws SQLException {
        return new LedgerEntry(
                rs.getObject("id", UUID.class),
                rs.getString("title"),
                rs.getString("entry_type"),
                rs.getBigDecimal("amount"),
                rs.getObject("created_by", UUID.class),
                rs.getString("created_by_name"),
                rs.getObject("owner_id", UUID.class),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getObject("updated_at", OffsetDateTime.class),
                rs.getLong("version"));
    }

    @Transactional(readOnly = true)
    public LedgerListResponse list(
            String actor, String search, String entryType, int page, int pageSize) {
        guard.require(actor, PlatformPageId.LEDGER.accessPermission());
        UUID actorId = resolveActorId(actor);
        boolean isGlobal = hasGlobalAccess(actor, PlatformPageId.LEDGER.accessPermission());

        int safePage = Math.max(1, page);
        int safePageSize = Math.min(100, Math.max(1, pageSize));
        int offset = (safePage - 1) * safePageSize;

        String safeSearch = search == null ? "" : search.strip();
        String safeType =
                (entryType == null || entryType.isBlank()) ? "" : normalizeType(entryType);

        String where =
                " WHERE e.deleted_at IS NULL"
                        + (isGlobal
                                ? ""
                                : " AND (e.created_by = :actorId OR e.owner_id = :actorId)")
                        + (safeSearch.isEmpty()
                                ? ""
                                : " AND strpos(lower(e.title), lower(:search)) > 0")
                        + (safeType.isEmpty() ? "" : " AND e.entry_type = :entryType");

        String listSql =
                "SELECT e.id, e.title, e.entry_type, e.amount, e.created_by, COALESCE(u.display_name, u.username, '') AS created_by_name,"
                        + " e.owner_id, e.created_at, e.updated_at, e.version"
                        + " FROM platform_ledger_entry e"
                        + " LEFT JOIN platform_user u ON u.id = e.created_by"
                        + where
                        + " ORDER BY e.created_at DESC, e.id DESC"
                        + " LIMIT :limit OFFSET :offset";

        String countSql =
                "SELECT COUNT(*),"
                        + " COALESCE(SUM(CASE WHEN e.entry_type = 'INCOME' THEN e.amount ELSE 0 END), 0),"
                        + " COALESCE(SUM(CASE WHEN e.entry_type = 'EXPENSE' THEN e.amount ELSE 0 END), 0)"
                        + " FROM platform_ledger_entry e"
                        + where;

        Map<String, Object> params = new java.util.HashMap<>();
        if (!isGlobal) params.put("actorId", actorId);
        if (!safeSearch.isEmpty()) params.put("search", safeSearch);
        if (!safeType.isEmpty()) params.put("entryType", safeType);

        Object[] stats =
                jdbc.sql(countSql)
                        .params(params)
                        .query(
                                (rs, rowNum) ->
                                        new Object[] {
                                            rs.getLong(1),
                                            rs.getBigDecimal(2).setScale(2, RoundingMode.HALF_UP),
                                            rs.getBigDecimal(3).setScale(2, RoundingMode.HALF_UP)
                                        })
                        .single();

        long total = (long) stats[0];
        BigDecimal totalIncome = (BigDecimal) stats[1];
        BigDecimal totalExpense = (BigDecimal) stats[2];
        BigDecimal balance = totalIncome.subtract(totalExpense);

        params.put("limit", safePageSize);
        params.put("offset", offset);
        List<LedgerEntry> items =
                jdbc.sql(listSql).params(params).query(LedgerService::mapRow).list();

        return new LedgerListResponse(
                items,
                total,
                safePage,
                safePageSize,
                new LedgerSummary(totalIncome, totalExpense, balance));
    }

    @Transactional
    public LedgerEntry create(CreateLedgerInput input, String actor) {
        guard.requireOperation(actor, PlatformOperation.LEDGER_CREATE);
        if (input == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerInput");
        }
        String title = normalizeTitle(input.title());
        String type = normalizeType(input.entryType());
        BigDecimal amount = normalizeAmount(input.amount());
        UUID actorId = resolveActorId(actor);
        UUID id = UUID.randomUUID();
        UUID scopeGroupId = dataScope.resolvePrimaryGroupId(actor).orElse(null);

        jdbc.sql(
                        "INSERT INTO platform_ledger_entry(id, title, entry_type, amount, created_by, owner_id, scope_group_id, created_at, updated_at, version)"
                                + " VALUES(:id, :title, :entryType, :amount, :actorId, :actorId, :scopeGroupId, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)")
                .param("id", id)
                .param("title", title)
                .param("entryType", type)
                .param("amount", amount)
                .param("actorId", actorId)
                .param("scopeGroupId", scopeGroupId)
                .update();

        audit.append(actor, "ledger.create", id);
        return findById(id);
    }

    @Transactional
    public LedgerEntry update(UUID id, UpdateLedgerInput input, String actor) {
        guard.requireOperation(actor, PlatformOperation.LEDGER_UPDATE);
        if (input == null || input.version() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLedgerInput");
        }
        LedgerEntry existing = findByIdOrThrow(id);
        if (!dataScope.canAccessRecord(
                actor,
                existing.ownerId() != null ? existing.ownerId() : existing.createdBy(),
                null,
                PlatformPageId.LEDGER.accessPermission(),
                PlatformOperation.LEDGER_UPDATE.permission())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "forbidden");
        }

        String title = normalizeTitle(input.title());
        String type = normalizeType(input.entryType());
        BigDecimal amount = normalizeAmount(input.amount());

        int updated =
                jdbc.sql(
                                "UPDATE platform_ledger_entry"
                                        + " SET title = :title, entry_type = :entryType, amount = :amount,"
                                        + " updated_at = CURRENT_TIMESTAMP, version = version + 1"
                                        + " WHERE id = :id AND version = :version AND deleted_at IS NULL")
                        .param("id", id)
                        .param("title", title)
                        .param("entryType", type)
                        .param("amount", amount)
                        .param("version", input.version())
                        .update();

        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "staleRecord");
        }
        audit.append(actor, "ledger.update", id);
        return findById(id);
    }

    @Transactional
    public void delete(UUID id, String actor) {
        guard.requireOperation(actor, PlatformOperation.LEDGER_DELETE);
        LedgerEntry existing = findByIdOrThrow(id);
        if (!dataScope.canAccessRecord(
                actor,
                existing.ownerId() != null ? existing.ownerId() : existing.createdBy(),
                null,
                PlatformPageId.LEDGER.accessPermission(),
                PlatformOperation.LEDGER_DELETE.permission())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "forbidden");
        }

        int deleted =
                jdbc.sql(
                                "UPDATE platform_ledger_entry"
                                        + " SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, version = version + 1"
                                        + " WHERE id = :id AND deleted_at IS NULL")
                        .param("id", id)
                        .update();
        if (deleted == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "notFound");
        }
        audit.append(actor, "ledger.delete", id);
    }

    private LedgerEntry findByIdOrThrow(UUID id) {
        LedgerEntry entry = findById(id);
        if (entry == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "notFound");
        }
        return entry;
    }

    private LedgerEntry findById(UUID id) {
        return jdbc.sql(
                        "SELECT e.id, e.title, e.entry_type, e.amount, e.created_by, COALESCE(u.display_name, u.username, '') AS created_by_name,"
                                + " e.owner_id, e.created_at, e.updated_at, e.version"
                                + " FROM platform_ledger_entry e"
                                + " LEFT JOIN platform_user u ON u.id = e.created_by"
                                + " WHERE e.id = :id AND e.deleted_at IS NULL")
                .param("id", id)
                .query(LedgerService::mapRow)
                .optional()
                .orElse(null);
    }
}

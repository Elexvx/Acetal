/**
 * 在图级事务锁下执行模块拓扑级联启停与挂起记忆恢复、保存启停状态及审计，并结合插件存活状态判断可用性；行政授权由调用适配层负责。 Executes topological cascade
 * enable/disable with dependency-suspension memory under a graph-wide transaction lock, persists
 * state and audit records, and combines state with plugin liveness.
 */
package com.acetal.platform.modules;

import com.acetal.platform.common.AuditPort;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 内部状态引擎；管理授权与请求放行由适配器负责。 Internal state engine. Administrative authorization and request gating
 * belong in adapters.
 */
@Repository
public class ModuleStateStore implements ModuleRuntime, ModuleCapabilityPort {
    private static final ThreadLocal<Map<String, Boolean>> REQUEST_CACHE = new ThreadLocal<>();

    public interface Scope extends AutoCloseable {
        @Override
        void close();
    }

    public static Scope openScope(Map<String, Boolean> initial) {
        var previous = REQUEST_CACHE.get();
        var cache = new HashMap<String, Boolean>();
        if (previous != null) cache.putAll(previous);
        if (initial != null) cache.putAll(initial);
        REQUEST_CACHE.set(cache);
        return () -> {
            if (previous == null) REQUEST_CACHE.remove();
            else REQUEST_CACHE.set(previous);
        };
    }

    public static void populateScope(Map<String, Boolean> states) {
        var cache = REQUEST_CACHE.get();
        if (cache != null && states != null) {
            cache.putAll(states);
        }
    }

    public static void invalidateScope() {
        var cache = REQUEST_CACHE.get();
        if (cache != null) {
            cache.clear();
        }
    }

    public static final String DEFAULT_CHANGE_REASON =
            "Module state changed through module management.";

    public record State(
            String moduleId,
            boolean enabled,
            long version,
            boolean suspendedByDependency,
            List<String> cascadedModules) {
        public State {
            cascadedModules = List.copyOf(cascadedModules == null ? List.of() : cascadedModules);
        }

        public State(String moduleId, boolean enabled, long version) {
            this(moduleId, enabled, version, false, List.of());
        }

        public State(
                String moduleId, boolean enabled, long version, boolean suspendedByDependency) {
            this(moduleId, enabled, version, suspendedByDependency, List.of());
        }
    }

    private record Stored(
            UUID id,
            String moduleId,
            boolean enabled,
            long version,
            boolean suspendedByDependency) {}

    public static class Rejected extends IllegalStateException {
        public Rejected(String code) {
            super(code);
        }
    }

    private final JdbcClient jdbc;
    private final ModuleRegistry registry;
    private final AuditPort audit;

    public ModuleStateStore(JdbcClient jdbc, ModuleRegistry registry, AuditPort audit) {
        this.jdbc = jdbc;
        this.registry = registry;
        this.audit = audit;
    }

    private Map<String, Stored> stored() {
        var result = new HashMap<String, Stored>();
        jdbc.sql(
                        "SELECT id,module_id,enabled,version,suspended_by_dependency FROM platform_module_state")
                .query(Stored.class)
                .list()
                .forEach(row -> result.put(row.moduleId(), row));
        return result;
    }

    private State state(PlatformModule module, Map<String, Stored> records) {
        var row = records.get(module.id());
        boolean enabled =
                module.core() || (row != null && row.enabled() && registry.isLive(module.id()));
        boolean suspended =
                !module.core() && !enabled && row != null && row.suspendedByDependency();
        return new State(
                module.id(), enabled, row == null ? 0 : row.version(), suspended, List.of());
    }

    @Transactional(readOnly = true)
    public List<State> states() {
        var records = stored();
        return registry.modules().stream().map(module -> state(module, records)).toList();
    }

    @Transactional(readOnly = true)
    public Set<String> suspendedModules() {
        var out = new HashSet<String>();
        jdbc.sql(
                        "SELECT module_id FROM platform_module_state WHERE suspended_by_dependency = true AND NOT enabled")
                .query(String.class)
                .list()
                .forEach(out::add);
        return Set.copyOf(out);
    }

    @Override
    @Transactional(propagation = Propagation.SUPPORTS, readOnly = true)
    public boolean isEnabled(String moduleId) {
        var module =
                registry.modules().stream()
                        .filter(m -> m.id().equals(moduleId))
                        .findFirst()
                        .orElse(null);
        if (module == null || !registry.isLive(moduleId)) return false;
        if (module.core()) return true;
        var reqStates = REQUEST_CACHE.get();
        if (reqStates != null) {
            Boolean cached = reqStates.get(moduleId);
            if (cached != null) return cached;
            boolean enabled = queryEnabled(moduleId);
            reqStates.put(moduleId, enabled);
            return enabled;
        }
        var txStates = readOnlyTransactionStates();
        if (txStates.isPresent())
            return txStates.get().computeIfAbsent(moduleId, this::queryEnabled);
        return queryEnabled(moduleId);
    }

    private boolean queryEnabled(String moduleId) {
        return jdbc.sql("SELECT enabled FROM platform_module_state WHERE module_id=:module")
                .param("module", moduleId)
                .query(Boolean.class)
                .optional()
                .orElse(false);
    }

    private Optional<Map<String, Boolean>> readOnlyTransactionStates() {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager
                        .isActualTransactionActive()
                || !org.springframework.transaction.support.TransactionSynchronizationManager
                        .isCurrentTransactionReadOnly()
                || !org.springframework.transaction.support.TransactionSynchronizationManager
                        .isSynchronizationActive()) return Optional.empty();
        for (var sync :
                org.springframework.transaction.support.TransactionSynchronizationManager
                        .getSynchronizations()) {
            if (sync instanceof ReadOnlyStateSynchronization current && current.owner() == this) {
                return Optional.of(current.states());
            }
        }
        var created = new ReadOnlyStateSynchronization();
        org.springframework.transaction.support.TransactionSynchronizationManager
                .registerSynchronization(created);
        return Optional.of(created.states());
    }

    private final class ReadOnlyStateSynchronization
            implements org.springframework.transaction.support.TransactionSynchronization {
        private final Map<String, Boolean> states = new HashMap<>();

        ModuleStateStore owner() {
            return ModuleStateStore.this;
        }

        Map<String, Boolean> states() {
            return states;
        }

        @Override
        public void afterCompletion(int status) {
            states.clear();
        }
    }

    @Override
    @Transactional(readOnly = true)
    public List<String> enabledModules() {
        return states().stream().filter(State::enabled).map(State::moduleId).toList();
    }

    @Override
    @Transactional(propagation = Propagation.SUPPORTS, readOnly = true)
    public int totalModules() {
        return registry.modules().size();
    }

    /**
     * 在调用方已持有图锁的事务内直接写入单个模块启停与挂起标记。 Persists a single module state and suspension flag inside a
     * caller-locked graph transaction.
     */
    @Transactional
    public State persistTransition(
            String moduleId,
            boolean enabled,
            boolean suspendedByDependency,
            String actor,
            String auditAction) {
        var existing =
                jdbc.sql(
                                "SELECT id,module_id,enabled,version,suspended_by_dependency FROM platform_module_state WHERE module_id=:module FOR UPDATE")
                        .param("module", moduleId)
                        .query(Stored.class)
                        .optional()
                        .orElse(null);
        UUID id = existing == null ? UUID.randomUUID() : existing.id();
        long currentVersion = existing == null ? 0L : existing.version();
        boolean currentEnabled = existing != null && existing.enabled();
        boolean currentSuspended = existing != null && existing.suspendedByDependency();
        if (existing != null
                && currentEnabled == enabled
                && currentSuspended == suspendedByDependency) {
            return new State(moduleId, enabled, currentVersion, suspendedByDependency, List.of());
        }
        long nextVersion = Math.addExact(currentVersion, 1L);
        jdbc.sql(
                        "INSERT INTO platform_module_state(id,module_id,enabled,version,suspended_by_dependency) "
                                + "VALUES(:id,:module,:enabled,:version,:suspended) "
                                + "ON CONFLICT(module_id) DO UPDATE SET "
                                + "enabled=EXCLUDED.enabled,version=EXCLUDED.version,"
                                + "suspended_by_dependency=EXCLUDED.suspended_by_dependency,updated_at=now()")
                .param("id", id)
                .param("module", moduleId)
                .param("enabled", enabled)
                .param("version", nextVersion)
                .param("suspended", suspendedByDependency)
                .update();
        if (auditAction != null && !auditAction.isBlank()) {
            audit.append(actor, auditAction, id);
        }
        invalidateScope();
        return new State(moduleId, enabled, nextVersion, suspendedByDependency, List.of());
    }

    /**
     * 锁顺序：适配器先获取 AdministrationPort 的锁，再获取此模块图全局锁；自动解析上下游拓扑依赖并保存挂起记忆。 Lock order: adapters acquire
     * AdministrationPort first, then this graph-wide lock; automatically cascades parent/child
     * topological dependencies with suspension memory.
     */
    @Transactional
    public State change(
            String moduleId, boolean enabled, long expectedVersion, String actor, String reason) {
        if (expectedVersion < 0
                || actor == null
                || actor.isBlank()
                || actor.length() > 100
                || reason == null
                || reason.isBlank()
                || reason.length() > 1000) throw new Rejected("invalidModuleChange");
        var orderedModules = registry.modules();
        Map<String, PlatformModule> byId = new LinkedHashMap<>();
        orderedModules.forEach(m -> byId.put(m.id(), m));
        var module = byId.get(moduleId);
        if (module == null) throw new Rejected("moduleNotFound");
        jdbc.sql("SELECT pg_advisory_xact_lock(481027)")
                .query(
                        rs -> {
                            rs.next();
                            return 0;
                        });
        var records = stored();
        var current = state(module, records);
        if (current.version() != expectedVersion) throw new Rejected("staleRecord");
        if (module.core() && !enabled) throw new Rejected("requiredModule");
        if (current.enabled() == enabled && !current.suspendedByDependency()) return current;

        var proposed = new HashMap<String, Boolean>();
        orderedModules.forEach(m -> proposed.put(m.id(), state(m, records).enabled()));

        var cascaded = new ArrayList<String>();
        State targetResult = current;

        if (enabled) {
            var toEnable = new LinkedHashSet<String>();
            collectUpstreamDependencies(moduleId, byId, proposed, toEnable);
            toEnable.add(moduleId);
            proposed.put(moduleId, true);
            for (String up : toEnable) proposed.put(up, true);

            // 按拓扑正序自动唤醒曾因父模块关闭而挂起的子模块。
            // Automatically wake up installed dependents previously suspended by dependency.
            for (var candidate : orderedModules) {
                var row = records.get(candidate.id());
                if (row != null
                        && !proposed.get(candidate.id())
                        && row.suspendedByDependency()
                        && registry.isLive(candidate.id())
                        && candidate.dependencies().stream()
                                .allMatch(dep -> Boolean.TRUE.equals(proposed.get(dep)))) {
                    toEnable.add(candidate.id());
                    proposed.put(candidate.id(), true);
                }
            }

            for (var m : orderedModules) {
                if (!toEnable.contains(m.id()) || m.core()) continue;
                boolean isTarget = m.id().equals(moduleId);
                State updated =
                        persistTransition(
                                m.id(),
                                true,
                                false,
                                actor,
                                isTarget ? "module.enabled" : "module.cascadeEnabled");
                if (isTarget) targetResult = updated;
                else cascaded.add(m.id());
            }
        } else {
            var toDisable = new LinkedHashSet<String>();
            collectDownstreamDependents(moduleId, orderedModules, proposed, toDisable);
            var reverseOrder = new ArrayList<>(orderedModules);
            Collections.reverse(reverseOrder);
            for (var m : reverseOrder) {
                if (!toDisable.contains(m.id())) continue;
                if (m.core()) throw new Rejected("requiredModule");
                boolean isTarget = m.id().equals(moduleId);
                State updated =
                        persistTransition(
                                m.id(),
                                false,
                                !isTarget,
                                actor,
                                isTarget ? "module.disabled" : "module.suspendedByDependency");
                if (isTarget) targetResult = updated;
                else cascaded.add(m.id());
            }
        }

        invalidateScope();
        return new State(
                targetResult.moduleId(),
                targetResult.enabled(),
                targetResult.version(),
                targetResult.suspendedByDependency(),
                cascaded);
    }

    private static void collectUpstreamDependencies(
            String id,
            Map<String, PlatformModule> byId,
            Map<String, Boolean> currentEnabled,
            Set<String> acc) {
        var mod = byId.get(id);
        if (mod == null) return;
        for (String dep : mod.dependencies()) {
            collectUpstreamDependencies(dep, byId, currentEnabled, acc);
            if (!Boolean.TRUE.equals(currentEnabled.get(dep))) {
                acc.add(dep);
            }
        }
    }

    private static void collectDownstreamDependents(
            String id,
            List<PlatformModule> orderedModules,
            Map<String, Boolean> currentEnabled,
            Set<String> acc) {
        acc.add(id);
        boolean added = true;
        while (added) {
            added = false;
            for (var candidate : orderedModules) {
                if (acc.contains(candidate.id())) continue;
                if (!Boolean.TRUE.equals(currentEnabled.get(candidate.id()))) continue;
                for (String dep : candidate.dependencies()) {
                    if (acc.contains(dep)) {
                        acc.add(candidate.id());
                        added = true;
                        break;
                    }
                }
            }
        }
    }
}

"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Descriptions, Empty, Input, Pagination, Select, Space, Spin, Switch, Tag, Tooltip } from "antd";
import { usePluginManager } from "./plugin-manager";
import { useSubmitAction } from "@/platform/forms/use-submit-action";
import { api, mutate, ApiError } from "@/platform/api/client";
import type { ModuleInfo as ApiModuleInfo, ModuleStateChangeResult } from "@/platform/modules/api-types";
import type { PluginView } from "@/platform/modules/plugin-runtime";
import { FeedbackBubble } from "@/platform/components/feedback-bubble";
import { PlatformDrawer } from "@/platform/components/platform-drawer";
import { usePreferences } from "@/platform/providers";
import { isMessageKey, type MessageKey } from "@/platform/i18n/messages";
import { accountAvatarKey } from "@/platform/api/account-avatar-contract";
import { SystemUpdateCard } from "./system-update-card";
import "./modules-page.css";

const moduleErrorKeys = ["requiredModule", "moduleDependencyConflict", "secondFactorUnavailable", "invalidModuleChange", "staleRecord", "pluginFixedGraph", "pluginClusterLifecycleUnsupported", "pluginClusterOperationActive", "pluginGraphChanged"] as const satisfies readonly MessageKey[];

const PLATFORM_CORE_MODULE_IDS = new Set([
  "authentication-console",
  "directory",
  "navigation-console",
  "profile-console",
  "site-console",
]);

const marketplaceCategoryLabels: Record<string, { zh: string; en: string }> = {
  payments: { zh: "支付", en: "Payments" },
  ai: { zh: "AI 与智能体", en: "AI & Agents" },
  files: { zh: "文件管理", en: "Files" },
  storage: { zh: "对象存储", en: "Object Storage" },
  messaging: { zh: "消息与触达", en: "Messaging" },
  operations: { zh: "运维与监控", en: "Operations" },
  security: { zh: "安全合规", en: "Security" },
  workspace: { zh: "协作与工作空间", en: "Workspace" },
  optional: { zh: "扩展模块", en: "Extensions" },
};

function inferPluginCategory(category?: string | null): string {
  const trimmed = category?.trim();
  return trimmed || "optional";
}

type PluginManifestWithDependencies = PluginView["manifest"] & { dependencies?: readonly { id: string; version?: string }[] };
type ManagedModule = ApiModuleInfo & {
  core: false;
  hasModuleState: boolean;
  installed: boolean;
  plugin: PluginView | null;
  moduleDisplayName: string;
  moduleDescription: string;
};

type UnifiedMarketplaceItem = {
  id: string;
  name: string;
  moduleDisplayName: string;
  version: string;
  moduleDescription: string;
  category: string;
  dependencies: readonly string[];
  sizeBytes: number | null;
  downloaded: boolean;
  installed: boolean;
  enabled: boolean;
  suspendedByDependency: boolean;
  updateAvailable: boolean;
  inCatalog: boolean;
  plugin: PluginView | null;
  managedModule: ManagedModule | null;
};

function isCoreModule(row: Pick<ApiModuleInfo, "id" | "core" | "required">) {
  return Boolean(row.core ?? row.required) || PLATFORM_CORE_MODULE_IDS.has(row.id);
}

function pluginDependencies(plugin: PluginView) {
  return (plugin.manifest as PluginManifestWithDependencies).dependencies?.map(dependency => dependency.id);
}

/** Merge the registered non-core module state with every imported external plugin artifact by id. */
function mergeManageableModules(modules: ApiModuleInfo[], pluginViews: PluginView[]): Omit<ManagedModule, "moduleDisplayName" | "moduleDescription">[] {
  const modulesById = new Map(modules.map(module => [module.id, module]));
  const pluginsById = new Map(pluginViews.map(plugin => [plugin.id, plugin]));
  const merged = new Map<string, Omit<ManagedModule, "moduleDisplayName" | "moduleDescription">>();

  for (const module of modules) {
    if (isCoreModule(module)) continue;
    const plugin = pluginsById.get(module.id) ?? null;
    const dependencies = plugin ? pluginDependencies(plugin) ?? module.dependencies : module.dependencies;
    merged.set(module.id, {
      ...module,
      name: plugin?.name ?? module.name,
      version: plugin?.version ?? module.version,
      description: plugin?.manifest.description ?? module.description,
      dependencies,
      enabled: plugin && !plugin.installed ? false : module.enabled,
      core: false,
      hasModuleState: true,
      installed: plugin ? plugin.installed : true,
      plugin,
    });
  }

  for (const plugin of pluginViews) {
    const module = modulesById.get(plugin.id);
    if (merged.has(plugin.id) || PLATFORM_CORE_MODULE_IDS.has(plugin.id) || module && isCoreModule(module)) continue;
    merged.set(plugin.id, {
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      description: plugin.manifest.description,
      dependencies: pluginDependencies(plugin) ?? [],
      required: false,
      core: false,
      enabled: plugin.installed && plugin.enabled,
      stateVersion: 0,
      hasModuleState: false,
      installed: plugin.installed,
      plugin,
    });
  }

  return [...merged.values()];
}

export function ModulesPage({ canInstall, canUpdate, canUninstall }: { canInstall: boolean; canUpdate: boolean; canUninstall: boolean }) {
  const { locale, t } = usePreferences();
  const { message } = App.useApp();
  const client = useQueryClient();
  const [pendingSwitch, setPendingSwitch] = useState<{ id: string; enabled: boolean } | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [marketplaceSearch, setMarketplaceSearch] = useState("");
  const [marketplaceCategory, setMarketplaceCategory] = useState<string | undefined>(undefined);
  const [marketplaceStatus, setMarketplaceStatus] = useState<"enabled" | "disabled" | "uninstalled" | undefined>(undefined);
  const [marketplacePage, setMarketplacePage] = useState(1);
  const [marketplacePageSize, setMarketplacePageSize] = useState(48);
  const plugins = usePluginManager(canInstall, canUninstall, { marketplaceEnabled: true });
  const query = useQuery({ queryKey: ["modules"], queryFn: ({ signal }) => api<ApiModuleInfo[]>("/platform/modules", { signal }), staleTime: 0 });
  const { pending, run, isPending } = useSubmitAction({
    errorKeys: moduleErrorKeys,
    onError: async key => {
      void message.error(t(key));
      await Promise.all([query.refetch(), plugins.query.refetch()]);
    },
  });

  useEffect(() => { setMarketplacePage(1); }, [marketplaceSearch, marketplaceCategory, marketplaceStatus]);

  const isZhLocale = locale.startsWith("zh");
  const descriptionLabel = isZhLocale ? "简介" : "Description";
  const categoryLabelText = isZhLocale ? "分类" : "Category";
  const formatCategory = (category: string) => {
    const label = marketplaceCategoryLabels[category];
    return label ? (isZhLocale ? label.zh : label.en) : category;
  };
  const moduleName = (row: Pick<ApiModuleInfo, "id" | "name">) => row.id === "identity" ? t("identityModule")
    : row.id === "platform" ? t("platformModule")
      : row.id === "audit-console" ? t("auditConsole") : row.name;
  const moduleNameById = new Map<string, string>();
  for (const row of query.data ?? []) moduleNameById.set(row.id, moduleName(row));
  for (const plugin of plugins.query.data ?? []) {
    if (!moduleNameById.has(plugin.id)) moduleNameById.set(plugin.id, moduleName(plugin));
  }
  for (const item of plugins.marketplaceQuery.data?.plugins ?? []) {
    if (!moduleNameById.has(item.id)) moduleNameById.set(item.id, item.name);
  }
  const formatDependencies = (dependencies: readonly string[]) => {
    if (!dependencies.length) return { labels: "—", raw: "—" };
    const separator = isZhLocale ? "、" : ", ";
    const labels = dependencies.map(id => moduleNameById.get(id) ?? id).join(separator);
    const raw = dependencies.join(", ");
    return { labels, raw };
  };
  const resolveDescription = (id: string, explicit?: string | null) => {
    const trimmed = explicit?.trim();
    return trimmed || id;
  };

  const coreIds = new Set([...PLATFORM_CORE_MODULE_IDS, ...(query.data ?? []).filter(isCoreModule).map(row => row.id)]);
  const manageableRows: ManagedModule[] = mergeManageableModules(query.data ?? [], plugins.query.data ?? [])
    .map(row => ({ ...row, moduleDisplayName: moduleName(row), moduleDescription: resolveDescription(row.id, row.description ?? row.plugin?.manifest.description) }));
  const manageableById = new Map(manageableRows.map(row => [row.id, row]));

  const unifiedMap = new Map<string, UnifiedMarketplaceItem>();
  for (const item of plugins.marketplaceQuery.data?.plugins ?? []) {
    if (item.core || coreIds.has(item.id)) continue;
    const managed = manageableById.get(item.id) ?? null;
    unifiedMap.set(item.id, {
      id: item.id,
      name: managed?.name ?? item.name,
      moduleDisplayName: managed?.moduleDisplayName ?? moduleName(item),
      version: managed?.version ?? item.version,
      moduleDescription: resolveDescription(item.id, managed?.description ?? item.description),
      category: inferPluginCategory(item.category),
      dependencies: managed ? managed.dependencies : item.dependencies,
      sizeBytes: item.sizeBytes,
      downloaded: Boolean(managed?.plugin || item.downloaded),
      installed: managed ? managed.installed : item.installed,
      enabled: managed ? managed.enabled : item.enabled,
      suspendedByDependency: Boolean(managed?.suspendedByDependency),
      updateAvailable: item.updateAvailable,
      inCatalog: true,
      plugin: managed?.plugin ?? null,
      managedModule: managed,
    });
  }
  for (const managed of manageableRows) {
    if (unifiedMap.has(managed.id) || coreIds.has(managed.id)) continue;
    unifiedMap.set(managed.id, {
      id: managed.id,
      name: managed.name,
      moduleDisplayName: managed.moduleDisplayName,
      version: managed.version,
      moduleDescription: managed.moduleDescription,
      category: inferPluginCategory(),
      dependencies: managed.dependencies,
      sizeBytes: null,
      downloaded: Boolean(managed.plugin),
      installed: managed.installed,
      enabled: managed.enabled,
      suspendedByDependency: Boolean(managed.suspendedByDependency),
      updateAvailable: false,
      inCatalog: false,
      plugin: managed.plugin,
      managedModule: managed,
    });
  }

  const unifiedMarketplaceItems = [...unifiedMap.values()].sort((a, b) => {
    const rank = (item: UnifiedMarketplaceItem) => item.installed ? (item.enabled ? 0 : 1) : item.downloaded ? 2 : 3;
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const selectedItem = selectedModuleId ? unifiedMarketplaceItems.find(item => item.id === selectedModuleId) ?? null : null;
  const pageError = query.error ?? plugins.query.error;

  const save = async (row: ManagedModule, enabled: boolean) => {
    if (row.core || !row.hasModuleState || row.plugin && !row.plugin.installed || !canUpdate || pending || isPending() || plugins.pending) return;
    setPendingSwitch({ id: row.id, enabled });
    try {
      await run(async () => {
        const updated = await mutate<ModuleStateChangeResult>(`/platform/modules/${encodeURIComponent(row.id)}/state`, "PUT", { enabled, version: row.stateVersion });
        await Promise.all([
          client.invalidateQueries({ queryKey: ["modules"] }),
          client.invalidateQueries({ queryKey: ["plugins"] }),
          client.invalidateQueries({ queryKey: ["plugin-marketplace"] }),
          client.invalidateQueries({ queryKey: ["plugin-frontend"] }),
          client.invalidateQueries({ queryKey: ["navigation-runtime"] }),
          client.invalidateQueries({ queryKey: ["payment-channels"] }),
          client.invalidateQueries({ queryKey: ["session"] }),
          client.invalidateQueries({ queryKey: ["permission-catalog"] }),
          client.invalidateQueries({ queryKey: accountAvatarKey }),
        ]);
        client.removeQueries({ queryKey: ["audit"] });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("acetal:modules-changed"));
        }
        if (typeof BroadcastChannel !== "undefined") {
          const channel = new BroadcastChannel("acetal:modules");
          channel.postMessage("changed");
          channel.close();
        }
        const cascaded = updated?.cascadedModules ?? [];
        if (cascaded.length > 0) {
          const names = cascaded.map((id: string) => moduleNameById.get(id) ?? id).join("、");
          void message.success(isZhLocale
            ? (enabled ? `已启用，并自动联动唤醒：${names}` : `已停用，并自动级联挂起：${names}`)
            : (enabled ? `Enabled with cascaded dependencies: ${names}` : `Disabled and suspended dependents: ${names}`));
        } else {
          void message.success(t("settingsSaved"));
        }
      });
    } finally {
      setPendingSwitch(current => current?.id === row.id ? null : current);
    }
  };

  const suspendedLabel = isZhLocale ? "随父模块挂起" : "Suspended by dependency";
  const itemStatus = (item: UnifiedMarketplaceItem) => {
    if (!item.installed) {
      return item.downloaded
        ? { label: t("marketplaceDownloaded"), color: "geekblue" as const }
        : { label: t("marketplaceNotDownloaded"), color: "default" as const };
    }
    if (item.plugin?.status === "FAILED") return { label: t("moduleUnavailable"), color: "error" as const };
    const enabled = item.plugin ? item.plugin.status === "RUNNING" : item.enabled;
    if (!enabled && item.suspendedByDependency) return { label: suspendedLabel, color: "warning" as const };
    return { label: t(enabled ? "enabled" : "disabled"), color: enabled ? "success" as const : "default" as const };
  };

  const lifecycleBlocked = plugins.pending || !plugins.lifecycleChangesAllowed;
  const updateBlocked = plugins.query.isPending || plugins.query.isError || pending || plugins.pending
    || !plugins.lifecycleChangesAllowed || Boolean(plugins.lifecycleBlockReason) || !canUpdate;

  const catalog = plugins.marketplaceQuery.data;
  const formatSize = (bytes: number) => bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const categories = [...new Set(unifiedMarketplaceItems.map(item => item.category).filter(Boolean))].sort();
  const keyword = marketplaceSearch.trim().toLowerCase();
  const filteredItems = unifiedMarketplaceItems.filter(item => {
    if (marketplaceCategory && item.category !== marketplaceCategory) return false;
    if (marketplaceStatus === "enabled" && !(item.installed && item.enabled)) return false;
    if (marketplaceStatus === "disabled" && !(item.installed && !item.enabled)) return false;
    if (marketplaceStatus === "uninstalled" && item.installed) return false;
    if (!keyword) return true;
    return item.moduleDisplayName.toLowerCase().includes(keyword)
      || item.name.toLowerCase().includes(keyword)
      || item.id.toLowerCase().includes(keyword)
      || item.moduleDescription.toLowerCase().includes(keyword);
  });
  const pagedItems = filteredItems.slice((marketplacePage - 1) * marketplacePageSize, marketplacePage * marketplacePageSize);
  const installDisabled = lifecycleBlocked || plugins.query.isPending || plugins.query.isError;
  const errorMessage = (() => {
    if (!catalog?.error) return null;
    if (catalog.error.startsWith("marketplaceHttpError:")) {
      return t("marketplaceHttpError", { status: catalog.error.slice("marketplaceHttpError:".length) });
    }
    return isMessageKey(catalog.error) ? t(catalog.error) : t("marketplaceUnavailable");
  })();
  const loading = query.isFetching || plugins.query.isFetching || plugins.marketplaceQuery.isFetching;

  return <>
    {plugins.drawer}
    {plugins.lifecycleBlockReason && <Alert className="mb-4" type="info" showIcon title={t(plugins.lifecycleBlockReason)} />}
    <SystemUpdateCard canUpdate={canUpdate} />

    <section className="modules-manageable" aria-label={t("pluginMarketplace")}>
      <FeedbackBubble content={pageError ? t(pageError instanceof ApiError && pageError.status === 403 ? "forbidden" : "unavailable") : undefined} />
      <div className="modules-manageable__toolbar">
        <Input
          aria-label={t("marketplaceSearchPlaceholder")}
          placeholder={t("marketplaceSearchPlaceholder")}
          allowClear
          value={marketplaceSearch}
          onChange={event => setMarketplaceSearch(event.target.value)}
        />
        <Select
          aria-label={t("marketplaceAllCategories")}
          placeholder={t("marketplaceAllCategories")}
          allowClear
          value={marketplaceCategory}
          options={categories.map(category => ({ label: formatCategory(category), value: category }))}
          onChange={value => setMarketplaceCategory(value)}
        />
        <Select
          aria-label={t("status")}
          placeholder={t("status")}
          allowClear
          value={marketplaceStatus}
          options={[
            { label: t("enabled"), value: "enabled" },
            { label: t("disabled"), value: "disabled" },
            { label: t("pluginUninstalled"), value: "uninstalled" },
          ]}
          onChange={value => setMarketplaceStatus(value)}
        />
        <Space className="modules-manageable__toolbar-actions" wrap>
          {pageError && <Button loading={query.isFetching || plugins.query.isFetching} onClick={() => { void query.refetch(); void plugins.query.refetch(); }}>{t("retry")}</Button>}
          <Button loading={plugins.marketplaceQuery.isFetching} onClick={() => void plugins.refreshMarketplace()}>{t("marketplaceRefresh")}</Button>
          {plugins.controls}
        </Space>
      </div>
      {catalog && !catalog.configured && <Alert className="mb-4" type="info" showIcon title={t("marketplaceNotConfigured")} description={t("marketplaceNotConfiguredHint")} />}
      {errorMessage && <Alert className="mb-4" type="warning" showIcon title={errorMessage} />}
      <Spin spinning={loading}>
        {filteredItems.length > 0 ? <div className="modules-card-grid">
          {pagedItems.map(item => {
            const isDownloading = plugins.downloadingId === item.id;
            const managed = item.managedModule;
            const switchDisabled = updateBlocked || !managed || !managed.hasModuleState || managed.core || (managed.plugin !== null && !managed.installed);
            const displayedEnabled = pendingSwitch?.id === item.id ? pendingSwitch.enabled : item.enabled;
            return <Card key={item.id} className="modules-card" size="small">
              <div className="modules-card__heading">
                <button type="button" className="modules-card__title-trigger" onClick={() => setSelectedModuleId(item.id)} aria-label={`${item.moduleDisplayName} ${t("details")}`}>
                  <span className="modules-card__name">{item.moduleDisplayName}</span>
                </button>
                {item.installed && managed
                  ? <Switch
                      checked={displayedEnabled}
                      loading={pending && pendingSwitch?.id === item.id}
                      disabled={switchDisabled}
                      aria-label={`${t(displayedEnabled ? "disableModule" : "enableModule")} ${item.moduleDisplayName}`}
                      onChange={enabled => void save(managed, enabled)}
                    />
                  : <Tag>{formatCategory(item.category)}</Tag>}
              </div>
              <button type="button" className="modules-card__details-trigger" onClick={() => setSelectedModuleId(item.id)} aria-label={`${item.moduleDisplayName} ${t("details")}`}>
                <Tooltip title={item.moduleDescription} placement="topLeft">
                  <span className="modules-card__description">{item.moduleDescription}</span>
                </Tooltip>
                <span className="modules-card__summary">
                  <span>
                    {t("version")} {item.version}
                    {item.sizeBytes !== null ? ` · ${formatSize(item.sizeBytes)}` : ""}
                    {item.installed ? ` · ${formatCategory(item.category)}` : ""}
                  </span>
                </span>
              </button>
              <div className="modules-card__operations">
                <Space size={4} wrap>
                  {item.installed
                    ? <Tag color="blue">{t("installed")}</Tag>
                    : item.downloaded
                      ? <Tag color="geekblue">{t("marketplaceDownloaded")}</Tag>
                      : <Tag>{t("marketplaceNotDownloaded")}</Tag>}
                  {item.installed && !item.enabled && item.suspendedByDependency && <Tag color="warning">{suspendedLabel}</Tag>}
                  {item.updateAvailable && <Tag color="orange">{t("marketplaceUpdateAvailable")}</Tag>}
                </Space>
                <Space size="small" wrap>
                  {!item.installed && canInstall && !item.downloaded && item.inCatalog && <Button type="primary" disabled={installDisabled} loading={isDownloading} onClick={() => void plugins.downloadAndInstall(item.id)}>{isDownloading ? t("marketplaceDownloading") : t("marketplaceDownloadAndInstall")}</Button>}
                  {!item.installed && canInstall && item.downloaded && <Button type="primary" disabled={installDisabled} loading={plugins.pending} onClick={() => void plugins.prepare(item.id, "install")}>{t("installPlugin")}</Button>}
                  {item.installed && canUninstall && <Button disabled={installDisabled} loading={plugins.pending} onClick={() => void plugins.prepare(item.id, "uninstall")}>{t("uninstallPlugin")}</Button>}
                </Space>
              </div>
            </Card>;
          })}
        </div> : !loading && <Empty />}
      </Spin>
      {filteredItems.length > 0 && <div className="modules-manageable__pagination">
        <Pagination
          size="small"
          current={marketplacePage}
          pageSize={marketplacePageSize}
          pageSizeOptions={[12, 24, 48]}
          total={filteredItems.length}
          showSizeChanger
          showTotal={total => t("totalRecords", { count: total })}
          onChange={(page, pageSize) => {
            setMarketplacePage(pageSize === marketplacePageSize ? page : 1);
            setMarketplacePageSize(pageSize);
          }}
        />
      </div>}
    </section>

    <PlatformDrawer open={Boolean(selectedItem)} title={t("details")} onClose={() => setSelectedModuleId(null)}>
      {selectedItem && <Descriptions size="small" bordered column={1} items={[
        { key: "id", label: t("id"), children: selectedItem.id },
        { key: "name", label: t("module"), children: selectedItem.moduleDisplayName },
        { key: "description", label: descriptionLabel, children: selectedItem.moduleDescription },
        { key: "category", label: categoryLabelText, children: formatCategory(selectedItem.category) },
        { key: "version", label: t("version"), children: selectedItem.version },
        { key: "dependencies", label: t("dependencies"), children: (() => {
          const { labels, raw } = formatDependencies(selectedItem.dependencies);
          return labels !== raw ? <Tooltip title={raw}><span>{labels}</span></Tooltip> : labels;
        })() },
        { key: "type", label: t("moduleType"), children: t("pluginMarketplace") },
        { key: "installed", label: t("installation"), children: selectedItem.installed ? t("installed") : selectedItem.downloaded ? t("marketplaceDownloaded") : t("marketplaceNotDownloaded") },
        { key: "status", label: t("status"), children: <Tag color={itemStatus(selectedItem).color}>{itemStatus(selectedItem).label}</Tag> },
      ]} />}
    </PlatformDrawer>
  </>;
}

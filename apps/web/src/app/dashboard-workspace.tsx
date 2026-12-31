/**
 * 组装会话、导航及宿主／插件页面并协调缓存和状态展示，前端可见性判断不能替代后端请求及数据范围校验。
 * Compose sessions, navigation and host or plugin pages with cache and status handling, keeping UI visibility checks separate from backend request and data-scope enforcement.
 */
"use client";

import { AccountSettingsLayout, AccountSettingsLoadingSkeleton } from "@/features/account/account-settings-layout";
import {
  ACCOUNT_SETTINGS_CANONICAL_ROUTE,
  accountSettingsTabByRoute,
  isAccountSettingsRoute,
  resolveAccountSettingsRouteFromHash,
} from "@/features/account/manifest";
import { updateFragment } from "@/platform/routing/tab-anchor";
import { ApiError, api, getAuthorizationContext, logout, mutate, sessionMe, shouldRefreshAuthorizationContextRevision } from "@/platform/api/client";
import type { AuthorizationContext, CurrentUser } from "@/platform/auth/api-types";
import { refreshAuthorizationScopedQueries } from "@/platform/auth/authorization-cache";
import { effectiveAuthorizationSignature, runtimeNavigationQueryKey } from "@/platform/auth/authorization-signature";
import { AcetalLogo } from "@/platform/branding/acetal-logo";
import { BrandFooter } from "@/platform/branding/footer";
import { PlatformWatermark } from "@/platform/branding/watermark";
import { useBranding } from "@/platform/branding/provider";
import { AccountAvatar } from "@/platform/components/account-avatar";
import { PLATFORM_DRAWER_WIDTH } from "@/platform/components/platform-drawer";
import { StatusPage } from "@/platform/components/status-page";
import { ThemeSwitcher } from "@/platform/components/theme-switcher";
import { useOnlineStatus } from "@/platform/components/use-online-status";
import { EmbeddedFrontendPage } from "@/platform/modules/embedded-page";
import type { FrontendPageContext } from "@/platform/modules/types";
import { LanguageSwitcher } from "@/platform/i18n/language-switcher";
import { isPluginRoutePending, usePluginRuntime } from "@/platform/modules/plugin-runtime";
import { frontendPluginRoute } from "@/platform/modules/page-store";
import { renderFrontendPage } from "@/app/dashboard-modules";
import { productWorkbenchWidgets } from "@/product";
import "@/product/product.css";
import type { RuntimeNavigationNode } from "@/platform/navigation/runtime-types";
import { usePreferences } from "@/platform/providers";
import {
  PageContainer,
  ProCard,
  ProLayout,
  SettingDrawer,
  type ProSettings,
} from "@ant-design/pro-components";
import { SettingOutlined } from "@ant-design/icons";
import { history, Link, useLocation } from "@umijs/max";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Breadcrumb, Button, Skeleton, Space, Typography } from "antd";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccountMenu } from "@/platform/shell/account-menu";
import { DynamicPage } from "@/platform/shell/dynamic-page";
import { GlobalSearch } from "@/platform/shell/global-search";
import { resolvePageComponent } from "@/platform/shell/page-component-registry";
import { WorkspaceModuleActions } from "@/platform/shell/workspace-module-actions";
import { WorkspaceTabBar } from "@/platform/shell/workspace-tab-bar";
import {
  canonicalizeWorkspaceTabs,
  closeAllWorkspaceTabs,
  closeLeftWorkspaceTabs,
  closeOtherWorkspaceTabs,
  closeRightWorkspaceTabs,
  closeWorkspaceTab,
  createHomeTab,
  normalizeTabPath,
  readStoredWorkspaceTabs,
  reorderWorkspaceTabs,
  toggleWorkspaceTabPin,
  upsertWorkspaceTab,
  writeStoredWorkspaceTabs,
  type WorkspaceTab,
} from "@/platform/shell/workspace-tabs";
import {
  parseForbiddenReason,
  parseStatusSection,
  resolveStatusRedirectTarget,
  type StatusPageKind,
} from "@/platform/shell/status-routes";
import { workspaceRouteState } from "@/platform/shell/workspace-route-state";
import { useDisplayScale } from "@/platform/display/use-display-scale";
import { buildProLayoutRoute } from "@/platform/shell/navigation";
import { formatDateTime } from "@/platform/i18n/format";
import { syncMenuState, type MenuState } from "@/platform/shell/menu-state";
import { currentSessionRevision, currentSessionUserId, subscribeSessionBoundary } from "@/platform/auth/session-lifecycle";
const coreRolePreviewPageIds = new Set([
  "home",
  "ledger",
  "users",
  "roles",
  "audit",
  "account-role-preview",
  "account-profile",
  "account-security",
  "account-password",
  "account-sessions",
]);
const isRolePreviewAllowed = (routeId: string) =>
  coreRolePreviewPageIds.has(routeId) || Boolean(frontendPluginRoute(routeId));
import {
  availableNavigation,
  canAccessSection,
  canOperateSection,
  canonicalTabPageIdForRoute,
  collapseTabbedNavigation,
  isSection,
  localizedNavigationLabel,
  mergeRuntimeNavigation,
  navigationPageIdForRoute,
  runtimeNavigationPageNode,
  runtimeBreadcrumbLabels,
  runtimeNavigationTrail,
  routes,
  type Section,
} from "@/platform/shell/routes";

export function Workspace({ children = null }: { children?: React.ReactNode }) {
  const pluginCatalog = usePluginRuntime();
  const sessionRevision = useSyncExternalStore(
    notify => subscribeSessionBoundary(() => notify()),
    currentSessionRevision,
    currentSessionRevision,
  );
  const { pathname, search, hash } = useLocation();
  const online = useOnlineStatus();
  const wasOffline = useRef(!online);
  const displayScale = useDisplayScale();
  const section = pathname.split("/").filter(Boolean)[1] ?? "home";
  const branding = useBranding();
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [mobileCollapsed, setMobileCollapsed] = useState(true);
  const [mobileShell, setMobileShell] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  const [menuState, setMenuState] = useState<MenuState>({ activeGroup: null, openGroups: [] });
  const [collapsedOpenKeys, setCollapsedOpenKeys] = useState<string[]>([]);
  const [workspaceTabs, setWorkspaceTabs] = useState<WorkspaceTab[]>(() => [createHomeTab("工作台")]);
  const [pageRefreshKey, setPageRefreshKey] = useState(0);
  const [contentMaximized, setContentMaximized] = useState(false);
  const [settingDrawerOpen, setSettingDrawerOpen] = useState(false);
  const [savingLayoutSettings, setSavingLayoutSettings] = useState(false);
  const [resettingLayoutSettings, setResettingLayoutSettings] = useState(false);
  const hydratedTabsOwner = useRef<string | null>(null);
  const previousSessionRevision = useRef(sessionRevision);
  const previousAuthorizationSignature = useRef<string | null>(null);
  const client = useQueryClient();
  const { dark, t, locale, layoutSettings, updatePreferences, updateLayoutSettings, saveLayoutSettings, resetLayoutSettings } = usePreferences();
  const { message, notification } = App.useApp();
  const errorText = (error: unknown) =>
    t(error instanceof ApiError && error.status === 403 ? "forbidden" : "unavailable");

  // ProLayout 的移动导航触发器只是带点击处理的 span；为其补充角色、可访问名称及键盘激活，让无指针操作可达，同时保持布局实现不变。
  // ProLayout renders its mobile navigation trigger as a bare <span onClick>. Give it a role, a name
  // and keyboard activation so it is reachable without a pointer; the layout itself is untouched.
  useEffect(() => {
    const selector = ".ant-pro-global-header-collapsed-button";
    const label = t("openMenu");
    const patch = () => document.querySelectorAll<HTMLElement>(selector).forEach((element) => {
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", label);
      element.tabIndex = 0;
    });
    const onKeyDown = (event: KeyboardEvent) => {
      const trigger = (event.target as HTMLElement | null)?.closest?.<HTMLElement>(selector);
      if (trigger && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        trigger.click();
      }
    };
    patch();
    let rafId = 0;
    const schedulePatch = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        patch();
      });
    };
    const target = document.querySelector(".ant-pro-global-header") ?? document.body;
    const observer = new MutationObserver(schedulePatch);
    observer.observe(target, { childList: true, subtree: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [t]);

  const user = useQuery({
    queryKey: ["session"],
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 5_000,
    queryFn: ({ signal }) => sessionMe<CurrentUser>("workspace-session", signal),
  });
  const authorizationSignature = user.data ? effectiveAuthorizationSignature(user.data) : null;
  useEffect(() => {
    if (!authorizationSignature) {
      previousAuthorizationSignature.current = null;
      return;
    }
    const previous = previousAuthorizationSignature.current;
    previousAuthorizationSignature.current = authorizationSignature;
    if (previous === null || previous === authorizationSignature) return;
    void refreshAuthorizationScopedQueries(client, runtimeNavigationQueryKey(user.data, sessionRevision));
    const isZh = String(locale || "").toLowerCase().startsWith("zh");
    notification.info({
      key: "acetal-authorization-changed",
      message: isZh ? "权限信息已变更" : "Permissions updated",
      description: isZh
        ? "权限已更新并自动同步，如有异常请刷新页面。"
        : "Permissions updated and synced automatically. Reload if needed.",
      duration: 8,
      btn: (
        <Button type="primary" size="small" onClick={() => window.location.reload()}>
          {isZh ? "立即刷新" : "Reload now"}
        </Button>
      ),
    });
  }, [authorizationSignature, client, locale, notification, sessionRevision, user.data]);
  useEffect(() => {
    if (previousSessionRevision.current === sessionRevision) return;
    previousSessionRevision.current = sessionRevision;
    setMenuState({ activeGroup: null, openGroups: [] });
  }, [sessionRevision]);
  useEffect(() => {
    let refreshGeneration = 0;
    const reauthenticate = () => {
      const generation = ++refreshGeneration;
      const revision = currentSessionRevision();
      void client.cancelQueries({ queryKey: ["session"], exact: true }).then(() => {
        if (generation !== refreshGeneration || revision !== currentSessionRevision()) return;
        return client.fetchQuery({
          queryKey: ["session"],
          staleTime: 0,
          queryFn: ({ signal }) => sessionMe<CurrentUser>("workspace-session", signal),
        });
      }).catch(() => {});
    };
    window.addEventListener("acetal:session-revalidate", reauthenticate);
    return () => {
      refreshGeneration++;
      window.removeEventListener("acetal:session-revalidate", reauthenticate);
    };
  }, [client]);
  const runtimeNavigation = useQuery({
    queryKey: runtimeNavigationQueryKey(user.data, sessionRevision),
    queryFn: ({ signal }) => api<RuntimeNavigationNode[]>("/platform/navigation", { signal }),
    enabled: Boolean(user.data),
    staleTime: 0,
    refetchInterval: 5_000,
    refetchOnWindowFocus: true,
  });
  const paymentCoreEnabled = (user.data?.enabledModules ?? []).includes("payment-core");
  const feedbackModuleEnabled = (user.data?.enabledModules ?? []).includes("feedback");
  const paymentChannels = useQuery({
    queryKey: ["payment-channels"],
    queryFn: ({ signal }) => api<{ enabled: boolean; channels: { channelId: string }[] }>("/account/payments/channels", { signal }),
    enabled: Boolean(user.data) && paymentCoreEnabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const paymentChannelsPending = paymentCoreEnabled && paymentChannels.isPending;
  const paymentFeatureReady = paymentCoreEnabled
    && Boolean(paymentChannels.data?.enabled)
    && (paymentChannels.data?.channels?.length ?? 0) > 0;
  const hiddenWorkspaceSections = new Set<string>();
  if (!paymentFeatureReady) hiddenWorkspaceSections.add("my-payments");
  if (!feedbackModuleEnabled) hiddenWorkspaceSections.add("my-feedback");
  const isRenderableRuntimePage = (node: RuntimeNavigationNode) => {
    const id = node.sectionKey?.trim() || node.menuCode?.trim() || "";
    if (!id) return false;
    if (isSection(id)) return true;
    if (frontendPluginRoute(id)) return true;
    if (isPluginRoutePending(pluginCatalog.data, pluginCatalog.isPending, id)) return true;
    const componentKey = node.componentKey?.trim() || node.menuCode?.trim() || id;
    return Boolean(resolvePageComponent(componentKey));
  };
  const visibleRuntimeNavigation = runtimeNavigation.data
    ? filterRuntimeNavigation(runtimeNavigation.data, hiddenWorkspaceSections, isRenderableRuntimePage)
    : undefined;
  const removedDraftsRoute = section === "account-drafts";
  const runtimePageNode = removedDraftsRoute ? undefined : runtimeNavigationPageNode(visibleRuntimeNavigation ?? [], section, pathname);
  const routeSection = runtimePageNode?.sectionKey?.trim() || section;
  const statusSection = parseStatusSection(routeSection);
  const previewActive = user.data?.authorizationContext?.preview?.state === "ACTIVE";
  const accountSettingsPage = isAccountSettingsRoute(routeSection);
  const resolvedAccountRouteFromHash = resolveAccountSettingsRouteFromHash(hash);
  const accountSettingsRouteId = accountSettingsPage
    ? (routeSection === ACCOUNT_SETTINGS_CANONICAL_ROUTE
        ? (previewActive && !isRolePreviewAllowed(resolvedAccountRouteFromHash)
            ? ACCOUNT_SETTINGS_CANONICAL_ROUTE
            : resolvedAccountRouteFromHash)
        : routeSection)
    : null;
  const routeForTitle = isSection(routeSection) ? routes[routeSection] : undefined;
  const runtimeTrail = runtimeNavigationTrail(visibleRuntimeNavigation ?? [], routeSection, pathname);
  const runtimePageForTitle = runtimeTrail?.at(-1) ?? null;
  const sessionUser = user.data;
  const hasGlobal = (permission: string) => sessionUser?.globalAuthorities?.includes(permission) ?? false;
  const activeRoute = routeForTitle;
  const runtimePage = runtimePageForTitle;
  const moduleDenied = Boolean(activeRoute?.module && !(sessionUser?.enabledModules ?? []).includes(activeRoute.module));
  const previewUnavailable = previewActive && !isRolePreviewAllowed(routeSection);
  const runtimeLoading = (!activeRoute && !statusSection && runtimeNavigation.isPending)
    || (section === "my-payments" && paymentChannelsPending);
  const { unknownSection, denied } = sessionUser && !statusSection
    ? workspaceRouteState({
        registeredSection: isSection(routeSection),
        accountSettingsPage,
        removedDraftsRoute,
        runtimeLoading,
        runtimePageExists: Boolean(runtimePage),
        runtimePageRoutable: runtimePageNode?.routable,
        previewUnavailable,
        activeRouteAccess: frontendPluginRoute(routeSection)
          ? (() => {
              const route = frontendPluginRoute(routeSection)!;
              return !moduleDenied && (route.permission === null || ((route.accessScope ?? (route.global ? "global" : "scoped")) === "global"
                ? hasGlobal(route.permission) : sessionUser.authorities.includes(route.permission)));
            })()
          : activeRoute
            ? canAccessSection(routeSection as Section, sessionUser.authorities, sessionUser.enabledModules ?? [], sessionUser.globalAuthorities ?? [])
            : null,
      })
    : { unknownSection: false, denied: false };
  const redirectTarget = sessionUser && online
    ? resolveStatusRedirectTarget({
        statusSection,
        runtimeLoading,
        removedDraftsRoute,
        unknownSection,
        denied,
        previewUnavailable,
        moduleDenied,
      })
    : null;
  const allNavigation = collapseTabbedNavigation(mergeRuntimeNavigation(
    availableNavigation(
      user.data?.authorities ?? [],
      user.data?.enabledModules ?? [],
      user.data?.globalAuthorities ?? [],
    ),
    visibleRuntimeNavigation,
  ))
    .map(group => ({ ...group, pages: group.pages.filter(page => !hiddenWorkspaceSections.has(page.id)) }))
    .filter(group => group.pages.length > 0);
  const navigation = previewActive
    ? allNavigation
        .map(group => ({ ...group, pages: group.pages.filter(page => isRolePreviewAllowed(page.id)) }))
        .filter(group => group.pages.length > 0)
    : allNavigation;
  const navigationSection = navigationPageIdForRoute(routeSection, navigation);
  const activeGroup = navigation.find((group) =>
    group.pages.some((page) => page.id === navigationSection || page.path === pathname),
  );
  const menuGroupId = (group: (typeof navigation)[number] | undefined) =>
    group?.standalone ? group.pages[0]?.id ?? null : group?.id ?? null;
  const activeGroupId = menuGroupId(activeGroup);
  const availableGroupIds = navigation.map(group => menuGroupId(group)).filter((id): id is string => Boolean(id));
  const availableGroupKey = JSON.stringify(availableGroupIds);
  // 同组内的哈希、查询参数及页签路由变化，不改变用户手动展开状态。
  // Hash/query changes and Tab routes within the same group leave manual expansion untouched.
  useEffect(() => {
    setMenuState(current => syncMenuState(current, JSON.parse(availableGroupKey) as string[], activeGroupId));
  }, [availableGroupKey, activeGroupId]);
  const statusTitle = (status: StatusPageKind) =>
    status === "403"
      ? t("status403Title")
      : status === "404"
        ? t("notFound")
        : status === "500"
          ? t("status500Title")
          : t("statusOfflineTitle");
  const resolvedPageTitle = !online
    ? statusTitle("offline")
    : statusSection
      ? statusTitle(statusSection)
      : runtimePageForTitle
        ? localizedNavigationLabel(runtimePageForTitle.labelKey, runtimePageForTitle.labelDefault, t)
        : routeForTitle
          ? t(routeForTitle.label)
          : t("notFound");

  useEffect(() => {
    document.title = `${resolvedPageTitle} - ${branding.websiteName}`;
  }, [branding.websiteName, resolvedPageTitle]);

  const normalizedPathname = normalizeTabPath(pathname);
  const currentUserId = user.data?.userId ?? "";
  const tabsOwnerKey = currentUserId ? `${currentUserId}:${sessionRevision}` : "";
  const homeTabTitle = t("home");
  const canAccessRouteId = (routeId: string) => {
    if (!sessionUser) return false;
    if (isSection(routeId)) {
      return canAccessSection(
        routeId as Section,
        sessionUser.authorities,
        sessionUser.enabledModules ?? [],
        sessionUser.globalAuthorities ?? [],
      );
    }
    const pluginRoute = frontendPluginRoute(routeId);
    if (!pluginRoute) return false;
    const scope = pluginRoute.accessScope ?? (pluginRoute.global ? "global" : "scoped");
    return pluginRoute.permission === null
      || (scope === "global" ? hasGlobal(pluginRoute.permission) : sessionUser.authorities.includes(pluginRoute.permission));
  };
  const canonicalSection = accountSettingsPage
    ? ACCOUNT_SETTINGS_CANONICAL_ROUTE
    : canonicalTabPageIdForRoute(routeSection, canAccessRouteId);
  const canonicalTabRedirect = sessionUser
    && !statusSection
    && !removedDraftsRoute
    && !unknownSection
    && !denied
    && canonicalSection !== routeSection
    ? `/dashboard/${canonicalSection}${search}${updateFragment(hash, {
        tab: isAccountSettingsRoute(routeSection) ? accountSettingsTabByRoute[routeSection] : routeSection,
      })}`
    : null;
  const canTrackCurrentTab = Boolean(
    currentUserId
      && !statusSection
      && !removedDraftsRoute
      && !unknownSection
      && !denied
      && !canonicalTabRedirect
      && (isSection(routeSection) || Boolean(runtimePageForTitle) || accountSettingsPage),
  );
  const validNavigationSectionsKey = JSON.stringify(
    navigation.flatMap(group => group.pages.map(page => page.id)),
  );
  const pendingPluginRoutesKey = JSON.stringify(
    (pluginCatalog.data ?? [])
      .flatMap(plugin => plugin.manifest.routes.map(route => route.id))
      .filter(id => isPluginRoutePending(pluginCatalog.data, pluginCatalog.isPending, id)),
  );

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      void client.invalidateQueries();
    }
  }, [client, online]);

  useEffect(() => {
    if (!canonicalTabRedirect) return;
    if (`${pathname}${search}${hash}` !== canonicalTabRedirect) {
      history.replace(canonicalTabRedirect);
    }
  }, [canonicalTabRedirect, hash, pathname, search]);

  useEffect(() => {
    if (!redirectTarget || !currentUserId) return;
    setWorkspaceTabs(current => {
      const pruned = current.filter(tab => tab.path !== normalizedPathname || tab.path === "/dashboard/home");
      if (pruned.length === current.length) return current;
      writeStoredWorkspaceTabs(currentUserId, pruned);
      return pruned;
    });
    if (`${pathname}${search}` !== redirectTarget) {
      history.replace(redirectTarget);
    }
  }, [currentUserId, normalizedPathname, pathname, redirectTarget, search]);

  useEffect(() => {
    if (!tabsOwnerKey) return;
    const prunedSections = new Set<string>();
    if (!paymentChannelsPending && !paymentFeatureReady) prunedSections.add("my-payments");
    if (!feedbackModuleEnabled) prunedSections.add("my-feedback");
    const navigationSettled = !runtimeNavigation.isPending && !pluginCatalog.isPending;
    const validNavigationSections = new Set<string>(JSON.parse(validNavigationSectionsKey) as string[]);
    const pendingPluginSections = new Set<string>(JSON.parse(pendingPluginRoutesKey) as string[]);
    const pruneHiddenTabs = (tabs: WorkspaceTab[]) => {
      const filtered = tabs.filter(tab => {
        if (tab.path === "/dashboard/home") return true;
        const tabSection = tab.section || tab.path.split("/").filter(Boolean)[1] || "";
        if (prunedSections.has(tabSection)) return false;
        if (!navigationSettled || pendingPluginSections.has(tabSection)) return true;
        return isAccountSettingsRoute(tabSection)
          || canAccessRouteId(tabSection)
          || validNavigationSections.has(tabSection)
          || Boolean(runtimeNavigationPageNode(visibleRuntimeNavigation ?? [], tabSection, tab.path));
      });
      return filtered.length === tabs.length ? tabs : filtered;
    };
    const resolveStoredTab = (tab: WorkspaceTab) => {
      const tabSection = tab.section || tab.path.split("/").filter(Boolean)[1] || "";
      const canonicalId = isAccountSettingsRoute(tabSection)
        ? ACCOUNT_SETTINGS_CANONICAL_ROUTE
        : canonicalTabPageIdForRoute(tabSection, canAccessRouteId);
      if (canonicalId === tabSection) return tab;
      const canonicalRoute = isSection(canonicalId) ? routes[canonicalId] : undefined;
      return {
        path: `/dashboard/${canonicalId}`,
        section: canonicalId,
        title: canonicalRoute ? t(canonicalRoute.label) : tab.title,
      };
    };
    if (hydratedTabsOwner.current !== tabsOwnerKey) {
      hydratedTabsOwner.current = tabsOwnerKey;
      const stored = pruneHiddenTabs(canonicalizeWorkspaceTabs(
        readStoredWorkspaceTabs(currentUserId, homeTabTitle),
        resolveStoredTab,
        homeTabTitle,
      ));
      const next = canTrackCurrentTab
        ? upsertWorkspaceTab(stored, { path: normalizedPathname, section: routeSection, title: resolvedPageTitle }, homeTabTitle)
        : stored;
      setWorkspaceTabs(next);
      writeStoredWorkspaceTabs(currentUserId, next);
      return;
    }
    setWorkspaceTabs(current => {
      const canonicalized = pruneHiddenTabs(canonicalizeWorkspaceTabs(current, resolveStoredTab, homeTabTitle));
      const next = canTrackCurrentTab
        ? upsertWorkspaceTab(
            canonicalized,
            { path: normalizedPathname, section: routeSection, title: resolvedPageTitle },
            homeTabTitle,
          )
       : canonicalized;
      const unchanged = current === next || (
        current.length === next.length
        && current.every((item, index) => {
          const other = next[index];
          return Boolean(other)
            && item.path === other.path
            && item.section === other.section
            && item.title === other.title
            && Boolean(item.pinned) === Boolean(other.pinned);
        })
      );
      if (unchanged) return current;
      writeStoredWorkspaceTabs(currentUserId, next);
      return next;
    });
  }, [authorizationSignature, canTrackCurrentTab, currentUserId, feedbackModuleEnabled, homeTabTitle, normalizedPathname, paymentChannelsPending, paymentFeatureReady, pendingPluginRoutesKey, pluginCatalog.isPending, resolvedPageTitle, routeSection, runtimeNavigation.isPending, tabsOwnerKey, validNavigationSectionsKey]);

  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries();
    };
    const channel = new BroadcastChannel("acetal:modules");
    channel.onmessage = refresh;
    window.addEventListener("acetal:modules-changed", refresh);
    return () => {
      channel.close();
      window.removeEventListener("acetal:modules-changed", refresh);
    };
  }, [client]);

  useEffect(() => {
    let refreshInFlight: Promise<void> | null = null;
    const refresh = () => {
      if (refreshInFlight) return refreshInFlight;
      refreshInFlight = (async () => {
        await client.invalidateQueries({ queryKey: ["session"] });
      })().finally(() => { refreshInFlight = null; });
      return refreshInFlight;
    };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("acetal:authorization-context");
    let lastSeenRevision = getAuthorizationContext()?.revision ?? null;
    if (channel) channel.onmessage = event => {
        const value = event.data as { revision?: unknown } | null;
        if (!value || (value.revision !== null && typeof value.revision !== "string")) return;
        const revision = value.revision as string | null;
        const currentRevision = getAuthorizationContext()?.revision ?? null;
        if (!shouldRefreshAuthorizationContextRevision(revision, lastSeenRevision, currentRevision)) {
          lastSeenRevision = revision;
          return;
        }
        lastSeenRevision = revision;
        refresh();
      };
    window.addEventListener("acetal:authorization-context-refresh", refresh);
    return () => {
      channel?.close();
      window.removeEventListener("acetal:authorization-context-refresh", refresh);
    };
  }, [client]);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 767px)");
    const syncMobileShell = () => {
      setMobileShell(mobile.matches);
      setMobileCollapsed(true);
    };
    syncMobileShell();
    mobile.addEventListener("change", syncMobileShell);
    return () => {
      mobile.removeEventListener("change", syncMobileShell);
    };
  }, []);

  useEffect(() => {
    if (!contentMaximized) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContentMaximized(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [contentMaximized]);

  if (user.isPending) {
    return <main className="workspace-loading"><Skeleton active paragraph={{ rows: 10 }} /></main>;
  }
  if (user.data && user.data.userId !== currentSessionUserId()) {
    return <main className="workspace-loading"><Skeleton active paragraph={{ rows: 10 }} /></main>;
  }
  if (!user.data) {
    const failureStatus: StatusPageKind = !online
      ? "offline"
      : user.error instanceof ApiError && user.error.status === 403
        ? "403"
        : "500";
    return (
      <main className="workspace-status">
        <StatusPage
          status={failureStatus}
          title={failureStatus === "offline" ? undefined : t("accountError")}
          subTitle={failureStatus === "offline" ? undefined : errorText(user.error)}
          showBackHome={false}
          onRetry={() => void user.refetch()}
        />
      </main>
    );
  }

  const accountActions = {
    onProfile: () => history.push("/dashboard/account-security"),
    onLogout: async () => {
      try {
        await logout();
        client.clear();
        history.replace("/user/login");
      } catch (error) {
        void message.error(errorText(error));
      }
    },
  };
  const hasRouteAccess = (routeId: string) => {
    if (isSection(routeId)) {
      return canAccessSection(
        routeId as Section,
        user.data.authorities,
        user.data.enabledModules ?? [],
        user.data.globalAuthorities ?? [],
      );
    }
    const pluginRoute = frontendPluginRoute(routeId);
    if (!pluginRoute) return false;
    const scope = pluginRoute.accessScope ?? (pluginRoute.global ? "global" : "scoped");
    return pluginRoute.permission === null
      || (scope === "global" ? hasGlobal(pluginRoute.permission) : user.data.authorities.includes(pluginRoute.permission));
  };
  const hasRouteOperation = (routeId: string, actionId: string) => {
    if (isSection(routeId)) {
      return canOperateSection(
        routeId,
        actionId,
        user.data.authorities,
        user.data.enabledModules ?? [],
        user.data.globalAuthorities ?? [],
      );
    }
    const pluginRoute = frontendPluginRoute(routeId);
    if (!pluginRoute || !hasRouteAccess(routeId)) return false;
    const operation = pluginRoute.operations?.[actionId];
    if (!operation) return false;
    return pluginRoute.scopedOperations?.includes(actionId)
      ? user.data.authorities.includes(operation)
      : hasGlobal(operation);
  };
  const hasOperation = (actionId: string) => hasRouteOperation(routeSection, actionId);
  const activeStatusPage: StatusPageKind | null = !online
    ? "offline"
    : statusSection
      ? statusSection
      : removedDraftsRoute || unknownSection
        ? "404"
        : denied
          ? "403"
          : null;
  const forbiddenReason = statusSection === "403"
    ? parseForbiddenReason(search)
    : previewUnavailable
      ? "preview"
      : moduleDenied
        ? "module"
        : "forbidden";
  const statusSubTitle = activeStatusPage === "403"
    ? t(forbiddenReason === "preview"
        ? "rolePreviewPageUnavailable"
        : forbiddenReason === "module"
          ? "moduleUnavailable"
          : "status403Description")
    : undefined;
  const title = resolvedPageTitle;
  const pageContext: FrontendPageContext = {
        authorities: user.data.authorities,
        enabledModules: user.data.enabledModules ?? [],
        hasGlobal,
        hasRouteAccess,
        hasRouteOperation,
        hasOperation,
        readOnlyPreview: Boolean(user.data.authorizationContext?.preview),
      };
  const effectiveFeatureRoute = accountSettingsRouteId ?? routeSection;
  const featurePage = !activeStatusPage && !denied && routeSection !== "home"
    ? renderFrontendPage(effectiveFeatureRoute, pageContext)
    : null;
  const pluginPagePending = !activeStatusPage
    && !denied
    && routeSection !== "home"
    && !featurePage
    && isPluginRoutePending(pluginCatalog.data, pluginCatalog.isPending, effectiveFeatureRoute);
  const layoutRoute = buildProLayoutRoute(navigation, t);
  const activeMenuPage = navigation.flatMap((group) => group.pages)
    .find((page) => page.id === navigationSection || page.path === pathname);
  const layoutPath = activeMenuPage?.path || (activeMenuPage ? `/dashboard/${activeMenuPage.id}` : pathname);
  const breadcrumbItems = runtimeBreadcrumbLabels(
    runtimeTrail,
    title,
    node => localizedNavigationLabel(node.labelKey, node.labelDefault, t),
  ).map((label) => ({ title: label }));
  const utilityActions = (compact = false) => [
    <WorkspaceModuleActions key="module-actions" />,
    <GlobalSearch
      key="global-search"
      navigation={navigation}
      userId={currentUserId}
      onNavigate={targetPath => history.push(targetPath)}
      compact={compact}
    />,
    <ThemeSwitcher key="theme" />,
    <LanguageSwitcher key="language" />,
    <Button
      type="text"
      key="layout-settings"
      icon={<SettingOutlined />}
      onClick={() => setSettingDrawerOpen(true)}
      aria-label={t("layoutSettings")}
    />,
  ];
  const accountTrigger = (compact = false) => (
    // ProLayout 将 aria-hidden 视为跳过动作外层悬停效果的指示；AccountMenu 不会将此属性传给 DOM。
    // ProLayout reads aria-hidden as a request to skip the action-wrapper hover; AccountMenu does not forward it to the DOM.
    <AccountMenu {...accountActions} aria-hidden>
      <button type="button" className="pro-account-trigger" aria-label={t("account")}>
        <AccountAvatar size={displayScale.accountAvatarSize} />
        {!compact && <span>{user.data.displayName}</span>}
      </button>
    </AccountMenu>
  );
  const layoutCollapsed = mobileShell ? mobileCollapsed : desktopCollapsed;
  const activeLayoutMode = mobileShell ? "side" : (layoutSettings.layout ?? "side");
  const showProHeaderActions = mobileShell || activeLayoutMode !== "side";
  const showWorkspaceTopHeader = !mobileShell && activeLayoutMode === "side" && layoutSettings.headerRender !== false;

  return (
    <PlatformWatermark key={`${user.data.userId}:${sessionRevision}`}>
      <div className={`workspace-shell${contentMaximized ? " workspace-shell--maximized" : ""}`}>
        <ProLayout
          className="workspace"
          token={{
            bgLayout: "var(--surface)",
            header: {
              heightLayoutHeader: 40,
              colorBgHeader: "var(--surface)",
              colorBgScrollHeader: "var(--surface)",
            },
            pageContainer: {
              paddingInlinePageContainerContent: mobileShell ? 16 : 24,
              paddingBlockPageContainerContent: mobileShell ? 16 : 24,
            },
            ...(dark ? {
              sider: {
                paddingBlockLayoutMenu: 0,
                paddingInlineLayoutMenu: 0,
                colorMenuBackground: "var(--surface)",
                colorBgMenuItemSelected: "var(--panel)",
                colorTextMenuSelected: "var(--ant-color-text)",
                colorTextSubMenuSelected: "var(--ant-color-text)",
              },
            } : {
              sider: {
                paddingBlockLayoutMenu: 0,
                paddingInlineLayoutMenu: 0,
              },
            }),
          }}
          logo={branding.websiteLogoUrl
            ? <img src={branding.websiteLogoUrl} alt="" />
            : <AcetalLogo size={28} />}
          title={branding.websiteName}
          onMenuHeaderClick={() => history.push("/dashboard/home")}
          actionsRender={showProHeaderActions ? () => [...utilityActions(mobileShell), accountTrigger(mobileShell)] : () => []}
          route={layoutRoute}
          location={{ pathname: layoutPath }}
          layout={activeLayoutMode}
          navTheme={dark ? "realDark" : "light"}
          contentWidth={activeLayoutMode === "side" ? "Fluid" : (layoutSettings.contentWidth ?? "Fluid")}
          fixedHeader={mobileShell || Boolean(layoutSettings.fixedHeader)}
          fixSiderbar={layoutSettings.fixSiderbar ?? true}
          siderMenuType={layoutSettings.siderMenuType ?? "sub"}
          splitMenus={activeLayoutMode === "mix" && Boolean(layoutSettings.splitMenus)}
          headerRender={layoutSettings.headerRender === false ? false : undefined}
          menuRender={layoutSettings.menuRender === false ? false : undefined}
          menuHeaderRender={layoutSettings.menuHeaderRender === false ? false : undefined}
          breakpoint={false}
          disableMobile={!mobileShell}
          siderWidth={displayScale.siderWidth}
          menu={{ collapsedWidth: displayScale.collapsedSiderWidth, defaultOpenAll: false }}
          collapsed={layoutCollapsed}
          menuProps={{
            selectedKeys: activeMenuPage ? [activeMenuPage.id] : [],
            openKeys: layoutCollapsed ? collapsedOpenKeys : menuState.openGroups,
            onOpenChange: (keys) => {
              const nextKeys = keys.map(String).filter(key => availableGroupIds.includes(key));
              // 折叠态使用独立的悬浮展开键，既支持鼠标移入弹出子菜单，又不覆盖展开态的分组记忆。
              // Track hover-open keys separately while collapsed so hover popups work without clobbering expanded groups.
              if (layoutCollapsed) setCollapsedOpenKeys(nextKeys);
              else setMenuState(current => ({ ...current, openGroups: nextKeys }));
            },
          }}
          onCollapse={(nextCollapsed) => {
            setCollapsedOpenKeys([]);
            if (mobileShell) setMobileCollapsed(nextCollapsed);
            else setDesktopCollapsed(nextCollapsed);
          }}
          menuItemRender={(item, dom) => item.path && !item.path.includes("#")
            ? <Link to={item.path} title={typeof item.name === "string" ? item.name : undefined} onClick={() => { if (mobileShell) setMobileCollapsed(true); }}>{dom}</Link>
            : dom}
          ErrorBoundary={false}
          footerRender={false}
          pageTitleRender={() => `${title} - ${branding.websiteName}`}
        >
          <div className="workspace-main">
            <div className="workspace-sticky-bars">
              {showWorkspaceTopHeader && (
                <header className="workspace-top-header">
                  <div className="workspace-header-content">
                    <Breadcrumb className="workspace-header-breadcrumb" items={breadcrumbItems} />
                  </div>
                  <div className="workspace-header-actions">
                    {utilityActions()}
                    {accountTrigger()}
                  </div>
                </header>
              )}
              <WorkspaceTabBar
                tabs={workspaceTabs}
                activePath={normalizedPathname}
                maximized={contentMaximized}
                onSelect={(targetPath) => {
                  if (targetPath !== normalizedPathname) history.push(targetPath);
                }}
                onClose={(targetPath) => {
                  const { tabs: nextTabs, nextActivePath } = closeWorkspaceTab(workspaceTabs, targetPath, normalizedPathname);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                  if (nextActivePath && nextActivePath !== normalizedPathname) history.push(nextActivePath);
                }}
                onTogglePin={(targetPath) => {
                  const nextTabs = toggleWorkspaceTabPin(workspaceTabs, targetPath);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                }}
                onReorder={(sourcePath, targetPath, placement) => {
                  const nextTabs = reorderWorkspaceTabs(workspaceTabs, sourcePath, targetPath, placement);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                }}
                onToggleMaximize={() => {
                  setContentMaximized(current => !current);
                }}
                onOpenInNewWindow={(targetPath) => {
                  window.open(targetPath, "_blank", "noopener,noreferrer");
                }}
                onCloseOthers={(keepPath) => {
                  const { tabs: nextTabs, nextActivePath } = closeOtherWorkspaceTabs(workspaceTabs, keepPath);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                  if (nextActivePath !== normalizedPathname) history.push(nextActivePath);
                }}
                onCloseLeft={(anchorPath) => {
                  const { tabs: nextTabs, nextActivePath } = closeLeftWorkspaceTabs(workspaceTabs, anchorPath, normalizedPathname);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                  if (nextActivePath && nextActivePath !== normalizedPathname) history.push(nextActivePath);
                }}
                onCloseRight={(anchorPath) => {
                  const { tabs: nextTabs, nextActivePath } = closeRightWorkspaceTabs(workspaceTabs, anchorPath, normalizedPathname);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                  if (nextActivePath && nextActivePath !== normalizedPathname) history.push(nextActivePath);
                }}
                onCloseAll={() => {
                  const { tabs: nextTabs, nextActivePath } = closeAllWorkspaceTabs(workspaceTabs, homeTabTitle);
                  setWorkspaceTabs(nextTabs);
                  writeStoredWorkspaceTabs(currentUserId, nextTabs);
                  if (nextActivePath !== normalizedPathname) history.push(nextActivePath);
                }}
                onRefresh={() => {
                  setPageRefreshKey(current => current + 1);
                  void client.invalidateQueries();
                }}
              />
            </div>
            {user.data.authorizationContext?.rolePreviewSupported && user.data.authorizationContext.preview && effectiveFeatureRoute !== "account-role-preview" && <RolePreviewBanner context={user.data.authorizationContext} actorName={user.data.displayName} />}
            <PageContainer
              key={pageRefreshKey}
              className={`workspace-page${activeStatusPage ? " workspace-page--status" : ""}`}
              title={accountSettingsPage || activeStatusPage ? false : <Typography.Title level={2} className="page-title">{title}</Typography.Title>}
              breadcrumbRender={false}
            >
              {children}
              {activeStatusPage ? (
                <StatusPage
                  status={activeStatusPage}
                  subTitle={statusSubTitle}
                  onRetry={() => {
                    setPageRefreshKey(current => current + 1);
                    void client.invalidateQueries();
                  }}
                />
              ) : accountSettingsRouteId ? (
                <AccountSettingsLayout
                  key={accountSettingsRouteId}
                  routeId={accountSettingsRouteId}
                  rolePreviewAvailable={user.data.authorizationContext?.rolePreviewSupported === true}
                  rolePreviewActive={previewActive}
                  wechatAvailable={user.data.effectiveAuthentication?.allowedMethods.includes("WECHAT") === true}
                >
                  {runtimeLoading || pluginPagePending ? (
                    <AccountSettingsLoadingSkeleton routeId={accountSettingsRouteId} />
                  ) : featurePage ? (
                    <Suspense fallback={<AccountSettingsLoadingSkeleton routeId={accountSettingsRouteId} />}>
                      {featurePage}
                    </Suspense>
                  ) : runtimePage ? (
                    <DynamicPage
                      title={title}
                      path={runtimePage.path ?? `/dashboard/${routeSection}`}
                      componentKey={runtimePage.componentKey ?? runtimePage.menuCode ?? runtimePage.sectionKey}
                    />
                  ) : (
                    <StatusPage status="404" />
                  )}
                </AccountSettingsLayout>
              ) : runtimeLoading || pluginPagePending ? (
                <Skeleton active paragraph={{ rows: 8 }} />
              ) : routeSection === "home" ? (
                <Workbench
                  pageContext={pageContext}
                  displayName={user.data.displayName}
                  previewActive={previewActive}
                  navigation={navigation}
                />
              ) : featurePage ? (
                <Suspense fallback={<Skeleton active paragraph={{ rows: 8 }} />}>
                  {featurePage}
                </Suspense>
              ) : runtimePage ? (
                <DynamicPage
                  title={title}
                  path={runtimePage.path ?? `/dashboard/${routeSection}`}
                  componentKey={runtimePage.componentKey ?? runtimePage.menuCode ?? runtimePage.sectionKey}
                />
              ) : (
                <StatusPage status="404" />
              )}
              {layoutSettings.footerRender !== false && (
                <footer className="workspace-footer">
                  <BrandFooter />
                </footer>
              )}
            </PageContainer>
          </div>
        </ProLayout>
        <SettingDrawer
          enableDarkTheme
          disableUrlParams
          hideHintAlert
          hideCopyButton
          pathname={layoutPath}
          collapse={settingDrawerOpen}
          onCollapseChange={setSettingDrawerOpen}
          drawerProps={{
            size: PLATFORM_DRAWER_WIDTH,
            footer: (
              <div style={{ display: "flex", gap: 8 }}>
                <Button
                  block
                  loading={resettingLayoutSettings}
                  disabled={savingLayoutSettings || previewActive}
                  onClick={async () => {
                    setResettingLayoutSettings(true);
                    try {
                      await resetLayoutSettings();
                      void message.success(t("layoutSettingsResetDone"));
                    } catch (error) {
                      void message.error(errorText(error));
                    } finally {
                      setResettingLayoutSettings(false);
                    }
                  }}
                >
                  {t("layoutSettingsReset")}
                </Button>
                <Button
                  type="primary"
                  block
                  loading={savingLayoutSettings}
                  disabled={resettingLayoutSettings || previewActive}
                  onClick={async () => {
                    setSavingLayoutSettings(true);
                    try {
                      await saveLayoutSettings({ dark });
                      setSettingDrawerOpen(false);
                      void message.success(t("layoutSettingsSaved"));
                    } catch (error) {
                      void message.error(errorText(error));
                    } finally {
                      setSavingLayoutSettings(false);
                    }
                  }}
                >
                  {t("layoutSettingsSave")}
                </Button>
              </div>
            ),
          }}
          settings={{
            ...layoutSettings,
            navTheme: dark ? "realDark" : "light",
          }}
          onSettingChange={(nextSettings: Partial<ProSettings>) => {
            const nextDark = nextSettings.navTheme === "realDark";
            if (nextDark !== dark) {
              updatePreferences({ dark: nextDark });
            }
            updateLayoutSettings({
              layout: nextSettings.layout,
              contentWidth: nextSettings.contentWidth,
              fixedHeader: nextSettings.fixedHeader,
              fixSiderbar: nextSettings.fixSiderbar,
              siderMenuType: nextSettings.siderMenuType,
              splitMenus: nextSettings.splitMenus,
              colorPrimary: nextSettings.colorPrimary,
              colorWeak: nextSettings.colorWeak,
              headerRender: nextSettings.headerRender === false ? false : undefined,
              footerRender: nextSettings.footerRender === false ? false : undefined,
              menuRender: nextSettings.menuRender === false ? false : undefined,
              menuHeaderRender: nextSettings.menuHeaderRender === false ? false : undefined,
            });
          }}
        />
      </div>
    </PlatformWatermark>
  );
}

function RolePreviewBanner({ context, actorName }: { context: AuthorizationContext; actorName: string }) {
  const { t, locale } = usePreferences();
  const client = useQueryClient();
  const { message } = App.useApp();
  const [pending, setPending] = useState(false);
  const preview = context.preview;
  if (!preview) return null;

  async function exit() {
    if (!context.revision || pending) return;
    setPending(true);
    try {
      await mutate<void>("/account/role-preview", "DELETE", { authorizationContextRevision: context.revision });
      await client.invalidateQueries();
    } catch (error) {
      void message.error(t(error instanceof ApiError && error.message === "authorizationContextChanged" ? "authorizationContextChanged" : error instanceof ApiError && error.status === 403 ? "rolePreviewBlocked" : "unavailable"));
    } finally {
      setPending(false);
    }
  }

  return <Alert
    className="workspace-role-preview-banner"
    showIcon
    type={preview.state === "BLOCKED" ? "warning" : "info"}
    message={t(preview.state === "BLOCKED" ? "rolePreviewBlocked" : "rolePreviewActive", { role: preview.roleName })}
    description={<Space wrap size={[8, 4]}>
      <span>{t("rolePreviewActor", { name: actorName })}</span>
      <span>{t("rolePreviewExpires", { time: formatDateTime(preview.expiresAt, locale) })}</span>
      {preview.limitedByActor && <span>{t("rolePreviewLimitedByActor")}</span>}
    </Space>}
    action={<Space wrap>
      {preview.state === "BLOCKED" && <Button size="small" onClick={() => history.push("/dashboard/account-security#tab=role-preview")}>{t("rolePreviewChoose")}</Button>}
      <Button size="small" danger loading={pending} disabled={!context.revision} onClick={() => void exit()}>{t("rolePreviewExit")}</Button>
    </Space>}
  />;
}

function Workbench({
  pageContext,
  displayName,
  previewActive,
  navigation,
}: {
  pageContext: FrontendPageContext;
  displayName: string;
  previewActive: boolean;
  navigation: ReturnType<typeof mergeRuntimeNavigation>;
}) {
  const { t } = usePreferences();
  const [greetingKey, setGreetingKey] = useState<WorkbenchGreetingKey>(() =>
    workbenchGreetingForHour(new Date().getHours()),
  );
  const canReadSystemOverview = !previewActive
    && navigation.some(group => group.pages.some(page => page.id === "monitoring"));
  const profileValues = useQuery({
    queryKey: ["profile-values"],
    queryFn: ({ signal }) => api<WorkbenchProfileValues>("/account/profile-values", { signal }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  useEffect(() => {
    const refreshGreeting = () =>
      setGreetingKey(workbenchGreetingForHour(new Date().getHours()));
    const interval = window.setInterval(refreshGreeting, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const { title: greetingTitle, subtitle: greetingSubtitle } = splitWorkbenchGreeting(
    t(greetingKey, { name: WORKBENCH_GREETING_NAME_TOKEN }),
    displayName,
  );
  const signatureText = resolveWorkbenchSignature(profileValues.data) || greetingSubtitle;

  return (
    <div className="workbench">
      <ProCard variant="outlined" className="workbench-greeting-card">
        <div className="workbench-greeting">
          <div className="workbench-greeting-avatar">
            <AccountAvatar size={64} />
          </div>
          <div className="workbench-greeting-body">
            <Typography.Title level={4} className="workbench-title">
              {greetingTitle}
            </Typography.Title>
            {signatureText && (
              <Typography.Text type="secondary" className="workbench-signature">
                {signatureText}
              </Typography.Text>
            )}
          </div>
        </div>
      </ProCard>
      {productWorkbenchWidgets.map((Widget, index) => (
        <Suspense key={index} fallback={null}>
          <Widget pageContext={pageContext} previewActive={previewActive} />
        </Suspense>
      ))}
      {!canReadSystemOverview && (
        <Suspense fallback={null}>
          <EmbeddedFrontendPage routeId="files" context={{ ...pageContext, embedded: { presentation: "summary" } }} />
        </Suspense>
      )}
    </div>
  );
}

type WorkbenchProfileValues = {
  fields?: Array<{ key?: string; label?: string }>;
  values?: Record<string, string>;
};

const WORKBENCH_GREETING_NAME_TOKEN = "\u0000";
const WORKBENCH_SIGNATURE_KEYS = new Set(["signature", "bio", "motto", "tagline", "intro", "headline"]);

function splitWorkbenchGreeting(templateWithToken: string, displayName: string): { title: string; subtitle: string } {
  const match = templateWithToken.match(/^([\s\S]*?\u0000[^\S\r\n]*[!！?.。])\s*([\s\S]*)$/);
  if (match) {
    return {
      title: match[1].replaceAll(WORKBENCH_GREETING_NAME_TOKEN, displayName).trim(),
      subtitle: match[2].trim(),
    };
  }
  return {
    title: templateWithToken.replaceAll(WORKBENCH_GREETING_NAME_TOKEN, displayName).trim(),
    subtitle: "",
  };
}

function resolveWorkbenchSignature(data: WorkbenchProfileValues | undefined): string {
  const values = data?.values;
  if (!values) return "";
  for (const [key, rawValue] of Object.entries(values)) {
    if (WORKBENCH_SIGNATURE_KEYS.has(key.trim().toLowerCase())) {
      const value = rawValue?.trim();
      if (value) return value;
    }
  }
  for (const field of data?.fields ?? []) {
    const key = field.key?.trim();
    const label = field.label?.trim().toLowerCase() ?? "";
    if (!key) continue;
    if (label.includes("签名") || label.includes("signature") || label.includes("bio") || label.includes("motto")) {
      const value = values[key]?.trim();
      if (value) return value;
    }
  }
  return "";
}

type WorkbenchGreetingKey =
  | "greetingDawn"
  | "greetingMorning"
  | "greetingNoon"
  | "greetingAfternoon"
  | "greetingEvening"
  | "greetingNight";

function filterRuntimeNavigation(
  nodes: readonly RuntimeNavigationNode[],
  hiddenSections: ReadonlySet<string>,
  isRenderablePage: (node: RuntimeNavigationNode) => boolean,
): RuntimeNavigationNode[] {
  const filtered: RuntimeNavigationNode[] = [];
  for (const node of nodes) {
    const sectionKey = node.sectionKey?.trim() ?? "";
    const menuCode = node.menuCode?.trim() ?? "";
    if (node.menuType === "PAGE" && (hiddenSections.has(sectionKey) || hiddenSections.has(menuCode))) {
      continue;
    }
    const children = node.children?.length
      ? filterRuntimeNavigation(node.children, hiddenSections, isRenderablePage)
      : node.children;
    if (node.menuType === "PAGE" && !isRenderablePage(node) && (!children || children.length === 0)) {
      continue;
    }
    if (node.menuType === "CATALOG" && (!children || children.length === 0)) {
      continue;
    }
    filtered.push(children === node.children ? node : { ...node, children });
  }
  return filtered;
}

function workbenchGreetingForHour(hour: number): WorkbenchGreetingKey {
  if (hour >= 5 && hour < 8) return "greetingDawn";
  if (hour >= 8 && hour < 11) return "greetingMorning";
  if (hour >= 11 && hour < 14) return "greetingNoon";
  if (hour >= 14 && hour < 18) return "greetingAfternoon";
  if (hour >= 18 && hour < 22) return "greetingEvening";
  return "greetingNight";
}

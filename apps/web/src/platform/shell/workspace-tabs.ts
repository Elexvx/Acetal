/**
 * 管理工作台多标签页状态转换与会话持久化，所有纯函数不直接依赖浏览器历史或页面组件实现。
 * Pure state transitions and session persistence for workspace multi-tabs without coupling to browser history or page components.
 */

export interface WorkspaceTab {
  readonly path: string;
  readonly section: string;
  readonly title: string;
  readonly pinned?: boolean;
}

export const HOME_TAB_PATH = "/dashboard/home";
export const HOME_TAB_SECTION = "home";
const MAX_WORKSPACE_TABS = 24;

export function normalizeTabPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed === "/" || trimmed === "/dashboard" || trimmed === "/dashboard/") {
    return HOME_TAB_PATH;
  }
  const withoutTrailing = trimmed.length > 1 && trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
  return withoutTrailing;
}

export function createHomeTab(title: string, pinned = true): WorkspaceTab {
  return {
    path: HOME_TAB_PATH,
    section: HOME_TAB_SECTION,
    title,
    pinned,
  };
}

export function upsertWorkspaceTab(
  tabs: readonly WorkspaceTab[],
  incoming: WorkspaceTab,
  homeTitle: string,
): WorkspaceTab[] {
  const normalizedPath = normalizeTabPath(incoming.path);
  const next: WorkspaceTab[] = tabs.length > 0
    ? tabs.map(tab => (tab.path === HOME_TAB_PATH ? { ...tab, title: homeTitle } : tab))
    : [createHomeTab(homeTitle)];

  const existingIndex = next.findIndex(tab => tab.path === normalizedPath);
  const existing = existingIndex >= 0 ? next[existingIndex] : undefined;
  const normalizedIncoming: WorkspaceTab = {
    path: normalizedPath,
    section: incoming.section,
    title: normalizedPath === HOME_TAB_PATH ? homeTitle : incoming.title,
    pinned: Boolean(incoming.pinned ?? existing?.pinned),
  };

  if (existingIndex >= 0 && existing) {
    if (
      existing.title === normalizedIncoming.title
      && existing.section === normalizedIncoming.section
      && Boolean(existing.pinned) === Boolean(normalizedIncoming.pinned)
    ) {
      return next;
    }
    next[existingIndex] = normalizedIncoming;
    return next;
  }

  next.push(normalizedIncoming);
  if (next.length > MAX_WORKSPACE_TABS) {
    const evictIndex = next.findIndex(tab => !tab.pinned && tab.path !== normalizedPath);
    if (evictIndex >= 0) next.splice(evictIndex, 1);
  }
  return next;
}

export function closeWorkspaceTab(
  tabs: readonly WorkspaceTab[],
  targetPath: string,
  activePath: string,
): { tabs: WorkspaceTab[]; nextActivePath: string | null } {
  const normalizedTarget = normalizeTabPath(targetPath);
  const normalizedActive = normalizeTabPath(activePath);
  const index = tabs.findIndex(tab => tab.path === normalizedTarget);
  if (index < 0 || tabs[index].pinned || tabs.length <= 1) {
    return { tabs: [...tabs], nextActivePath: null };
  }
  const remaining = tabs.filter((_, idx) => idx !== index);
  if (normalizedTarget !== normalizedActive) {
    return { tabs: remaining, nextActivePath: null };
  }
  const fallback = remaining[index] ?? remaining[index - 1] ?? remaining[0];
  return {
    tabs: remaining,
    nextActivePath: fallback?.path ?? HOME_TAB_PATH,
  };
}

export function closeOtherWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  keepPath: string,
): { tabs: WorkspaceTab[]; nextActivePath: string } {
  const normalizedKeep = normalizeTabPath(keepPath);
  const remaining = tabs.filter(tab => tab.pinned || tab.path === normalizedKeep);
  return {
    tabs: remaining,
    nextActivePath: remaining.some(tab => tab.path === normalizedKeep) ? normalizedKeep : (remaining[0]?.path ?? HOME_TAB_PATH),
  };
}

export function closeLeftWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  anchorPath: string,
  activePath: string,
): { tabs: WorkspaceTab[]; nextActivePath: string | null } {
  const normalizedAnchor = normalizeTabPath(anchorPath);
  const normalizedActive = normalizeTabPath(activePath);
  const anchorIndex = tabs.findIndex(tab => tab.path === normalizedAnchor);
  if (anchorIndex <= 0) return { tabs: [...tabs], nextActivePath: null };
  const remaining = tabs.filter((tab, idx) => tab.pinned || idx >= anchorIndex);
  const activeStillOpen = remaining.some(tab => tab.path === normalizedActive);
  return {
    tabs: remaining,
    nextActivePath: activeStillOpen ? null : normalizedAnchor,
  };
}

export function closeRightWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  anchorPath: string,
  activePath: string,
): { tabs: WorkspaceTab[]; nextActivePath: string | null } {
  const normalizedAnchor = normalizeTabPath(anchorPath);
  const normalizedActive = normalizeTabPath(activePath);
  const anchorIndex = tabs.findIndex(tab => tab.path === normalizedAnchor);
  if (anchorIndex < 0 || anchorIndex >= tabs.length - 1) return { tabs: [...tabs], nextActivePath: null };
  const remaining = tabs.filter((tab, idx) => tab.pinned || idx <= anchorIndex);
  const activeStillOpen = remaining.some(tab => tab.path === normalizedActive);
  return {
    tabs: remaining,
    nextActivePath: activeStillOpen ? null : normalizedAnchor,
  };
}

export function closeAllWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  homeTitle: string,
): { tabs: WorkspaceTab[]; nextActivePath: string } {
  const pinned = tabs.filter(tab => tab.pinned);
  const remaining = pinned.length > 0 ? pinned : [createHomeTab(homeTitle, false)];
  return {
    tabs: remaining,
    nextActivePath: remaining[0].path,
  };
}

export function toggleWorkspaceTabPin(
  tabs: readonly WorkspaceTab[],
  targetPath: string,
): WorkspaceTab[] {
  const normalizedTarget = normalizeTabPath(targetPath);
  const index = tabs.findIndex(tab => tab.path === normalizedTarget);
  if (index < 0) return [...tabs];
  const toggled: WorkspaceTab = { ...tabs[index], pinned: !tabs[index].pinned };
  const others = tabs.filter((_, idx) => idx !== index);
  const pinnedTabs = others.filter(tab => tab.pinned);
  const unpinnedTabs = others.filter(tab => !tab.pinned);
  return [...pinnedTabs, toggled, ...unpinnedTabs];
}

export function reorderWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  sourcePath: string,
  targetPath: string,
  placement?: "before" | "after",
): WorkspaceTab[] {
  const normalizedSource = normalizeTabPath(sourcePath);
  const normalizedTarget = normalizeTabPath(targetPath);
  if (normalizedSource === normalizedTarget) return [...tabs];
  const sourceIndex = tabs.findIndex(tab => tab.path === normalizedSource);
  const targetIndex = tabs.findIndex(tab => tab.path === normalizedTarget);
  if (sourceIndex < 0 || targetIndex < 0) return [...tabs];

  const resolvedPlacement = placement ?? (sourceIndex < targetIndex ? "after" : "before");
  const moved = tabs[sourceIndex];
  const remaining = tabs.filter((_, idx) => idx !== sourceIndex);
  const targetInRemaining = remaining.findIndex(tab => tab.path === normalizedTarget);
  if (targetInRemaining < 0) return [...tabs];

  const rawInsertIndex = resolvedPlacement === "after" ? targetInRemaining + 1 : targetInRemaining;
  const remainingPinnedCount = remaining.filter(tab => tab.pinned).length;
  const insertIndex = moved.pinned
    ? Math.min(Math.max(rawInsertIndex, 0), remainingPinnedCount)
    : Math.min(Math.max(rawInsertIndex, remainingPinnedCount), remaining.length);

  if (insertIndex === sourceIndex) return [...tabs];
  const next = [...remaining];
  next.splice(insertIndex, 0, moved);
  return next;
}

function storageKey(userId: string): string {
  return `acetal:workspace-tabs:${userId}`;
}

export function readStoredWorkspaceTabs(userId: string, homeTitle: string): WorkspaceTab[] {
  if (typeof window === "undefined" || !userId) return [createHomeTab(homeTitle)];
  try {
    const raw = window.sessionStorage.getItem(storageKey(userId));
    if (!raw) return [createHomeTab(homeTitle)];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [createHomeTab(homeTitle)];
    const valid: WorkspaceTab[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const path = typeof item.path === "string" ? normalizeTabPath(item.path) : "";
      const section = typeof item.section === "string" ? item.section.trim() : "";
      const title = typeof item.title === "string" ? item.title.trim() : "";
      if (!path.startsWith("/dashboard/") || !section || !title || seen.has(path)) continue;
      seen.add(path);
      valid.push({
        path,
        section,
        title: path === HOME_TAB_PATH ? homeTitle : title,
        pinned: Boolean(item.pinned),
      });
    }
    if (valid.length === 0) return [createHomeTab(homeTitle)];
    return valid.slice(0, MAX_WORKSPACE_TABS);
  } catch {
    return [createHomeTab(homeTitle)];
  }
}

export function canonicalizeWorkspaceTabs(
  tabs: readonly WorkspaceTab[],
  resolveCanonical: (tab: WorkspaceTab) => { path: string; section: string; title?: string },
  homeTitle: string,
): WorkspaceTab[] {
  const next: WorkspaceTab[] = [];
  const indexByPath = new Map<string, number>();

  for (const tab of tabs) {
    const resolved = resolveCanonical(tab);
    const normalizedPath = normalizeTabPath(resolved.path);
    const title = normalizedPath === HOME_TAB_PATH ? homeTitle : (resolved.title?.trim() || tab.title);
    const existingIndex = indexByPath.get(normalizedPath);
    if (existingIndex !== undefined) {
      const existing = next[existingIndex];
      const mergedPinned = Boolean(existing.pinned || tab.pinned);
      if (existing.pinned !== mergedPinned || existing.title !== title || existing.section !== resolved.section) {
        next[existingIndex] = {
          ...existing,
          section: resolved.section,
          title,
          pinned: mergedPinned,
        };
      }
      continue;
    }
    indexByPath.set(normalizedPath, next.length);
    next.push({
      path: normalizedPath,
      section: resolved.section,
      title,
      pinned: Boolean(tab.pinned),
    });
  }

  if (next.length === 0) return [createHomeTab(homeTitle)];
  const unchanged = next.length === tabs.length && next.every((tab, idx) =>
    tab.path === tabs[idx].path
    && tab.section === tabs[idx].section
    && tab.title === tabs[idx].title
    && Boolean(tab.pinned) === Boolean(tabs[idx].pinned),
  );
  return unchanged ? (tabs as WorkspaceTab[]) : next.slice(0, MAX_WORKSPACE_TABS);
}

export function writeStoredWorkspaceTabs(userId: string, tabs: readonly WorkspaceTab[]): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.sessionStorage.setItem(storageKey(userId), JSON.stringify(tabs));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

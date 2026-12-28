"use client";

import { history, useLocation } from "@umijs/max";
import { useEffect } from "react";
import { Tabs } from "antd";
import type { ReactNode } from "react";
import type { MessageKey } from "../i18n/messages";
import { usePreferences } from "../providers";
import { useTabAnchor } from "../routing/use-tab-anchor";
import { updateFragment } from "../routing/tab-anchor";

export type RouteTab = {
  key: string;
  path: string;
  label: MessageKey;
  children: ReactNode;
};

/** Keep related views as in-page hash tabs on one canonical page path. */
export function RouteTabs({ tabs, preserveContent = false }: { tabs: readonly RouteTab[]; preserveContent?: boolean }) {
  const { pathname, hash } = useLocation();
  const { t } = usePreferences();
  const pathSegment = pathname.split("/").filter(Boolean)[1] ?? "";
  const pathTab =
    tabs.find((tab) => tab.path === pathname)
    ?? tabs.find((tab) => tab.key === pathSegment)
    ?? tabs[0];
  const canonicalPath = tabs[0]?.path ?? pathname;
  const usesHashTabs = tabs.length > 1;
  const [activeKey, setActiveKey] = useTabAnchor(
    "",
    tabs.map((tab) => tab.key),
    pathTab?.key ?? "",
    usesHashTabs && pathname === canonicalPath,
  );
  const activeKeyFromHash = new URLSearchParams(hash.replace(/^#/, "")).get("tab");
  const resolvedKey = usesHashTabs
    ? (pathname === canonicalPath
        ? activeKey
        : (activeKeyFromHash && tabs.some((tab) => tab.key === activeKeyFromHash) ? activeKeyFromHash : pathTab?.key ?? ""))
    : (pathTab?.key ?? "");
  const activeTab = tabs.find((tab) => tab.key === resolvedKey) ?? pathTab;

  useEffect(() => {
    if (!activeTab || window.location.pathname !== pathname) return;
    const currentHash = window.location.hash;
    const hasTabParam = new URLSearchParams(currentHash.replace(/^#/, "")).has("tab");
    const nextHash = updateFragment(currentHash, { tab: usesHashTabs ? activeTab.key : null });
    if (canonicalPath !== pathname || (!usesHashTabs && hasTabParam)) {
      history.replace(`${canonicalPath}${window.location.search}${nextHash}`);
    }
  }, [activeTab?.key, canonicalPath, usesHashTabs, pathname, hash]);

  if (!activeTab) return null;
  if (tabs.length === 1) return <>{activeTab.children}</>;

  return (
    <Tabs
      activeKey={activeTab.key}
      destroyOnHidden={!preserveContent}
      onChange={(key) => {
        const next = tabs.find((tab) => tab.key === key);
        if (!next) return;
        if (pathname !== canonicalPath) {
          const nextHash = updateFragment(window.location.hash, { tab: next.key });
          history.replace(`${canonicalPath}${window.location.search}${nextHash}`);
        } else {
          setActiveKey(next.key);
        }
      }}
      items={tabs.map((tab) => ({
        key: tab.key,
        label: t(tab.label),
        children: tab.children,
      }))}
    />
  );
}

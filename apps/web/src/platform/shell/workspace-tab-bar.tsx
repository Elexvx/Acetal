/**
 * 渲染位于顶部面包屑下方的多标签页切换栏，支持切换、关闭、固定、最大化、右键菜单及刷新操作。
 * Renders the multi-tab switcher bar directly below the top header breadcrumb with switching, closing, pinning, maximize, context menu, and refresh controls.
 */
"use client";

import { usePreferences } from "@/platform/providers";
import {
  AppstoreOutlined,
  CloseOutlined,
  CompressOutlined,
  DoubleLeftOutlined,
  DoubleRightOutlined,
  ExportOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  PushpinFilled,
  PushpinOutlined,
  ReloadOutlined,
  SwapOutlined,
  VerticalLeftOutlined,
  VerticalRightOutlined,
} from "@ant-design/icons";
import { Button, Dropdown, Tooltip } from "antd";
import type { MenuProps } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { HOME_TAB_PATH, type WorkspaceTab } from "./workspace-tabs";

interface WorkspaceTabBarProps {
  tabs: readonly WorkspaceTab[];
  activePath: string;
  maximized: boolean;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onTogglePin: (path: string) => void;
  onReorder?: (sourcePath: string, targetPath: string, placement: "before" | "after") => void;
  onToggleMaximize: () => void;
  onOpenInNewWindow: (path: string) => void;
  onCloseOthers: (path: string) => void;
  onCloseLeft: (path: string) => void;
  onCloseRight: (path: string) => void;
  onCloseAll: () => void;
  onRefresh: () => void;
}

export function WorkspaceTabBar({
  tabs,
  activePath,
  maximized,
  onSelect,
  onClose,
  onTogglePin,
  onReorder,
  onToggleMaximize,
  onOpenInNewWindow,
  onCloseOthers,
  onCloseLeft,
  onCloseRight,
  onCloseAll,
  onRefresh,
}: WorkspaceTabBarProps) {
  const { t } = usePreferences();
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLDivElement | null>(null);
  const draggedPathRef = useRef<string | null>(null);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ path: string; placement: "before" | "after" } | null>(null);
  const [scrollState, setScrollState] = useState({ overflow: false, canScrollLeft: false, canScrollRight: false });

  const resetDragState = () => {
    draggedPathRef.current = null;
    setDraggedPath(null);
    setDropTarget(null);
  };

  const syncScrollState = useCallback(() => {
    const el = tabListRef.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    const canScrollLeft = overflow && el.scrollLeft > 1;
    const canScrollRight = overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollState(current => (
      current.overflow === overflow
      && current.canScrollLeft === canScrollLeft
      && current.canScrollRight === canScrollRight
        ? current
        : { overflow, canScrollLeft, canScrollRight }
    ));
  }, []);

  const ensureTabVisible = useCallback((targetEl: HTMLElement | null, behavior: ScrollBehavior = "smooth") => {
    const listEl = tabListRef.current;
    if (!listEl || !targetEl) return;
    const listRect = listEl.getBoundingClientRect();
    const tabRect = targetEl.getBoundingClientRect();
    const edgePadding = 12;
    if (tabRect.left < listRect.left + edgePadding - 1) {
      const nextScrollLeft = Math.max(0, listEl.scrollLeft + (tabRect.left - listRect.left - edgePadding));
      listEl.scrollTo({ left: nextScrollLeft, behavior });
    } else if (tabRect.right > listRect.right - edgePadding + 1) {
      const maxScrollLeft = Math.max(0, listEl.scrollWidth - listEl.clientWidth);
      const nextScrollLeft = Math.min(maxScrollLeft, listEl.scrollLeft + (tabRect.right - listRect.right + edgePadding));
      listEl.scrollTo({ left: nextScrollLeft, behavior });
    }
  }, []);

  const scrollTabs = useCallback((direction: "left" | "right") => {
    const el = tabListRef.current;
    if (!el) return;
    const step = Math.max(200, Math.round(el.clientWidth * 0.6));
    el.scrollBy({ left: direction === "left" ? -step : step, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const el = tabListRef.current;
    if (!el) return;
    const handleResize = () => {
      syncScrollState();
      ensureTabVisible(activeTabRef.current, "auto");
    };
    const rafId = window.requestAnimationFrame(syncScrollState);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(handleResize);
    observer?.observe(el);
    window.addEventListener("resize", handleResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, [syncScrollState, ensureTabVisible, tabs, activePath]);

  useEffect(() => {
    let timer = 0;
    const rafId = window.requestAnimationFrame(() => {
      syncScrollState();
      ensureTabVisible(activeTabRef.current, "smooth");
      timer = window.setTimeout(syncScrollState, 260);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (timer) window.clearTimeout(timer);
    };
  }, [activePath, tabs, scrollState.overflow, syncScrollState, ensureTabVisible]);

  const buildTabMenu = (tab: WorkspaceTab, index: number): MenuProps => {
    const isPinned = Boolean(tab.pinned);
    const canCloseCurrent = !isPinned && tabs.length > 1;
    const hasClosableLeft = tabs.slice(0, index).some(item => !item.pinned);
    const hasClosableRight = tabs.slice(index + 1).some(item => !item.pinned);
    const hasClosableOthers = tabs.some(item => !item.pinned && item.path !== tab.path);
    const hasAnyClosable = tabs.some(item => !item.pinned)
      && !(tabs.length === 1 && tabs[0].path === HOME_TAB_PATH);

    return {
      items: [
        {
          key: "close-current",
          icon: <CloseOutlined />,
          label: t("tabClose"),
          disabled: !canCloseCurrent,
          onClick: () => onClose(tab.path),
        },
        {
          key: "toggle-pin",
          icon: isPinned ? <PushpinFilled /> : <PushpinOutlined />,
          label: t(isPinned ? "tabUnpin" : "tabPin"),
          onClick: () => onTogglePin(tab.path),
        },
        {
          key: "toggle-maximize",
          icon: maximized ? <FullscreenExitOutlined /> : <FullscreenOutlined />,
          label: t(maximized ? "tabRestore" : "tabMaximize"),
          onClick: () => {
            if (tab.path !== activePath) onSelect(tab.path);
            onToggleMaximize();
          },
        },
        {
          key: "refresh",
          icon: <ReloadOutlined />,
          label: t("tabReload"),
          disabled: tab.path !== activePath,
          onClick: onRefresh,
        },
        {
          key: "open-new-window",
          icon: <ExportOutlined />,
          label: t("tabOpenInNewWindow"),
          onClick: () => onOpenInNewWindow(tab.path),
        },
        { type: "divider" },
        {
          key: "close-left",
          icon: <VerticalRightOutlined />,
          label: t("tabCloseLeft"),
          disabled: !hasClosableLeft,
          onClick: () => onCloseLeft(tab.path),
        },
        {
          key: "close-right",
          icon: <VerticalLeftOutlined />,
          label: t("tabCloseRight"),
          disabled: !hasClosableRight,
          onClick: () => onCloseRight(tab.path),
        },
        { type: "divider" },
        {
          key: "close-others",
          icon: <CompressOutlined />,
          label: t("tabCloseOthers"),
          disabled: !hasClosableOthers,
          onClick: () => onCloseOthers(tab.path),
        },
        {
          key: "close-all",
          icon: <SwapOutlined />,
          label: t("tabCloseAll"),
          disabled: !hasAnyClosable,
          onClick: onCloseAll,
        },
      ],
    };
  };

  const activeIndex = Math.max(0, tabs.findIndex(tab => tab.path === activePath));
  const activeTab = tabs[activeIndex] ?? tabs[0];

  const canReorder = Boolean(onReorder) && tabs.length > 1;

  return (
    <div className={`workspace-tab-bar${scrollState.overflow ? " workspace-tab-bar--overflow" : ""}`} role="region" aria-label={t("tabActions")}>
      {scrollState.overflow && (
        <button
          type="button"
          className="workspace-tab-scroll-btn workspace-tab-scroll-btn--left"
          aria-label={t("tabScrollLeft")}
          disabled={!scrollState.canScrollLeft}
          onClick={() => scrollTabs("left")}
        >
          <DoubleLeftOutlined />
        </button>
      )}
      <div
        ref={tabListRef}
        className="workspace-tab-list"
        role="tablist"
        onScroll={syncScrollState}
        onWheel={(event) => {
          if (!scrollState.overflow || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
          event.preventDefault();
          event.currentTarget.scrollLeft += event.deltaY;
          syncScrollState();
        }}
        onDragOver={(event) => {
          if (!canReorder || !draggedPathRef.current) return;
          if (event.target !== event.currentTarget) return;
          const lastTab = tabs[tabs.length - 1];
          if (!lastTab || lastTab.path === draggedPathRef.current) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTarget(current => (current?.path === lastTab.path && current.placement === "after"
            ? current
            : { path: lastTab.path, placement: "after" }));
        }}
        onDrop={(event) => {
          if (!canReorder) return;
          if (event.target !== event.currentTarget) return;
          const source = draggedPathRef.current || event.dataTransfer.getData("text/plain");
          const lastTab = tabs[tabs.length - 1];
          if (source && lastTab && source !== lastTab.path) {
            event.preventDefault();
            onReorder?.(source, lastTab.path, "after");
          }
          resetDragState();
        }}
      >
        {tabs.map((tab, index) => {
          const isActive = tab.path === activePath;
          const canClose = !tab.pinned && tabs.length > 1;
          const isDragging = draggedPath === tab.path;
          const dropClass = dropTarget?.path === tab.path
            ? dropTarget.placement === "before"
              ? " workspace-tab-item--drop-before"
              : " workspace-tab-item--drop-after"
            : "";
          return (
            <Dropdown
              key={tab.path}
              menu={buildTabMenu(tab, index)}
              trigger={["contextMenu"]}
              classNames={{ root: "workspace-tab-context-menu" }}
            >
              <div
                ref={isActive ? activeTabRef : undefined}
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                draggable={canReorder}
                className={`workspace-tab-item${isActive ? " workspace-tab-item--active" : ""}${isDragging ? " workspace-tab-item--dragging" : ""}${dropClass}`}
                onDragStart={(event) => {
                  if (!canReorder || (event.target as HTMLElement | null)?.closest("button")) {
                    event.preventDefault();
                    return;
                  }
                  draggedPathRef.current = tab.path;
                  setDraggedPath(tab.path);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", tab.path);
                }}
                onDragOver={(event) => {
                  const source = draggedPathRef.current;
                  if (!canReorder || !source || source === tab.path) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const rect = event.currentTarget.getBoundingClientRect();
                  const placement = event.clientX < rect.left + rect.width / 2 ? "before" : "after";
                  setDropTarget(current => (current?.path === tab.path && current.placement === placement
                    ? current
                    : { path: tab.path, placement }));
                }}
                onDrop={(event) => {
                  if (!canReorder) return;
                  const source = draggedPathRef.current || event.dataTransfer.getData("text/plain");
                  if (source && source !== tab.path) {
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    const placement = event.clientX < rect.left + rect.width / 2 ? "before" : "after";
                    onReorder?.(source, tab.path, placement);
                  }
                  resetDragState();
                }}
                onDragEnd={resetDragState}
                onClick={(event) => {
                  ensureTabVisible(event.currentTarget, "smooth");
                  onSelect(tab.path);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1 && canClose) {
                    event.preventDefault();
                    onClose(tab.path);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    ensureTabVisible(event.currentTarget, "smooth");
                    onSelect(tab.path);
                  }
                }}
              >
                <span className="workspace-tab-label">{tab.title}</span>
                {tab.pinned ? (
                  <Tooltip title={t("tabUnpin")}>
                    <button
                      type="button"
                      className="workspace-tab-pin workspace-tab-pin-btn"
                      aria-label={`${t("tabUnpin")}: ${tab.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onTogglePin(tab.path);
                      }}
                    >
                      <PushpinFilled />
                    </button>
                  </Tooltip>
                ) : canClose ? (
                  <button
                    type="button"
                    className="workspace-tab-close"
                    aria-label={`${t("tabCloseCurrent")}: ${tab.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClose(tab.path);
                    }}
                  >
                    <CloseOutlined />
                  </button>
                ) : null}
              </div>
            </Dropdown>
          );
        })}
      </div>

      {scrollState.overflow && (
        <button
          type="button"
          className="workspace-tab-scroll-btn workspace-tab-scroll-btn--right"
          aria-label={t("tabScrollRight")}
          disabled={!scrollState.canScrollRight}
          onClick={() => scrollTabs("right")}
        >
          <DoubleRightOutlined />
        </button>
      )}

      <div className="workspace-tab-actions">
        <Tooltip title={t("tabReload")}>
          <Button
            type="text"
            size="small"
            className="workspace-tab-action-btn"
            icon={<ReloadOutlined />}
            aria-label={t("tabReload")}
            onClick={onRefresh}
          />
        </Tooltip>
        <Tooltip title={t(maximized ? "tabRestore" : "tabMaximize")}>
          <Button
            type="text"
            size="small"
            className="workspace-tab-action-btn"
            icon={maximized ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            aria-label={t(maximized ? "tabRestore" : "tabMaximize")}
            onClick={onToggleMaximize}
          />
        </Tooltip>
        {activeTab && (
          <Dropdown
            menu={buildTabMenu(activeTab, activeIndex)}
            trigger={["click"]}
            placement="bottomRight"
            classNames={{ root: "workspace-tab-context-menu" }}
          >
            <Button
              type="text"
              size="small"
              className="workspace-tab-action-btn"
              icon={<AppstoreOutlined />}
              aria-label={t("tabActions")}
            />
          </Dropdown>
        )}
      </div>
    </div>
  );
}

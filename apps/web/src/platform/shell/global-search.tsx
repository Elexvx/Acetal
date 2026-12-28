/**
 * 顶栏全局导航搜索入口与命令面板弹窗（⌘K / Ctrl+K），仅索引当前用户已授权的导航菜单，并提供本地搜索历史与键盘导航。
 * Header global navigation search trigger and command-palette modal (⌘K / Ctrl+K), indexing only the user's authorized navigation menu with per-user search history and keyboard navigation.
 */
"use client";

import { CloseOutlined, EnterOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Modal } from "antd";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePreferences } from "../providers";
import { pageIcon, pagePath } from "./navigation";
import { localizedNavigationLabel, type NavigationGroup } from "./routes";

const MAX_HISTORY_ITEMS = 8;

type SearchableNavItem = {
  id: string;
  path: string;
  title: string;
  groupTitle: string;
  icon: ReactNode;
  searchText: string;
};

function historyStorageKey(userId: string): string {
  return `acetal:global-search-history:${userId || "anonymous"}`;
}

function readSearchHistory(userId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(historyStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0).slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function writeSearchHistory(userId: string, paths: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(historyStorageKey(userId), JSON.stringify(paths.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // 忽略隐私模式或配额限制导致的写入失败 / Ignore storage quota or private-mode errors.
  }
}

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    ?? navigator.platform
    ?? navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function GlobalSearch({
  navigation,
  userId,
  onNavigate,
  compact = false,
}: {
  navigation: readonly NavigationGroup[];
  userId: string;
  onNavigate: (path: string) => void;
  compact?: boolean;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [historyPaths, setHistoryPaths] = useState<string[]>(() => readSearchHistory(userId));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const mac = useMemo(() => isMacPlatform(), []);

  useEffect(() => {
    setHistoryPaths(readSearchHistory(userId));
  }, [userId]);

  const allItems = useMemo<SearchableNavItem[]>(() => {
    const seen = new Set<string>();
    const items: SearchableNavItem[] = [];
    for (const group of navigation) {
      const groupTitle = group.standalone ? "" : localizedNavigationLabel(group.label, group.labelDefault, t);
      for (const page of group.pages) {
        const path = pagePath(page);
        if (seen.has(path)) continue;
        seen.add(path);
        const title = localizedNavigationLabel(page.label, page.labelDefault, t);
        items.push({
          id: page.id,
          path,
          title,
          groupTitle,
          icon: pageIcon(page.id),
          searchText: `${title} ${groupTitle} ${page.id} ${path}`.toLowerCase(),
        });
      }
    }
    return items;
  }, [navigation, t]);

  const itemByPath = useMemo(() => new Map(allItems.map(item => [item.path, item])), [allItems]);

  useEffect(() => {
    if (navigation.length === 0) return;
    setHistoryPaths(current => {
      const next = current.filter(path => itemByPath.has(path));
      if (next.length === current.length) return current;
      writeSearchHistory(userId, next);
      return next;
    });
  }, [itemByPath, navigation.length, userId]);

  const trimmedQuery = query.trim();

  const displayedItems = useMemo<SearchableNavItem[]>(() => {
    if (!trimmedQuery) {
      return historyPaths
        .map(path => itemByPath.get(path))
        .filter((item): item is SearchableNavItem => Boolean(item));
    }
    const terms = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = allItems.filter(item => terms.every(term => item.searchText.includes(term)));
    const lowered = trimmedQuery.toLowerCase();
    return matches.sort((left, right) => {
      const leftExact = left.title.toLowerCase() === lowered ? 0 : left.title.toLowerCase().startsWith(lowered) ? 1 : 2;
      const rightExact = right.title.toLowerCase() === lowered ? 0 : right.title.toLowerCase().startsWith(lowered) ? 1 : 2;
      return leftExact - rightExact;
    });
  }, [allItems, historyPaths, itemByPath, trimmedQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, open]);

  useEffect(() => {
    if (activeIndex >= displayedItems.length && displayedItems.length > 0) {
      setActiveIndex(displayedItems.length - 1);
    }
  }, [activeIndex, displayedItems.length]);

  const openModal = useCallback(() => {
    setQuery("");
    setActiveIndex(0);
    setOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(current => {
          if (current) return false;
          setQuery("");
          setActiveIndex(0);
          return true;
        });
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const rafId = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeElement = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeElement?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, displayedItems.length]);

  const handleSelect = useCallback((item: SearchableNavItem) => {
    setHistoryPaths(current => {
      const next = [item.path, ...current.filter(path => path !== item.path)].slice(0, MAX_HISTORY_ITEMS);
      writeSearchHistory(userId, next);
      return next;
    });
    setOpen(false);
    onNavigate(item.path);
  }, [onNavigate, userId]);

  const handleRemoveHistory = useCallback((path: string) => {
    setHistoryPaths(current => {
      const next = current.filter(entry => entry !== path);
      writeSearchHistory(userId, next);
      return next;
    });
  }, [userId]);

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      if (displayedItems.length === 0) return;
      event.preventDefault();
      setActiveIndex(current => (current + 1) % displayedItems.length);
      return;
    }
    if (event.key === "ArrowUp") {
      if (displayedItems.length === 0) return;
      event.preventDefault();
      setActiveIndex(current => (current - 1 + displayedItems.length) % displayedItems.length);
      return;
    }
    if (event.key === "Enter") {
      const selected = displayedItems[activeIndex];
      if (!selected) return;
      event.preventDefault();
      handleSelect(selected);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeModal();
    }
  };

  const shortcutText = mac ? "⌘ K" : "Ctrl K";

  return (
    <>
      {compact ? (
        <Button
          type="text"
          icon={<SearchOutlined />}
          onClick={openModal}
          aria-label={t("search")}
        />
      ) : (
        <button
          type="button"
          className="workspace-global-search-trigger"
          onClick={openModal}
          aria-label={`${t("search")} (${shortcutText})`}
        >
          <SearchOutlined className="workspace-global-search-trigger-icon" />
          <span className="workspace-global-search-trigger-label">{t("search")}</span>
          <kbd className="workspace-global-search-trigger-kbd">{shortcutText}</kbd>
        </button>
      )}
      <Modal
        open={open}
        onCancel={closeModal}
        footer={null}
        closable={false}
        centered={false}
        width={640}
        style={{ top: "14vh" }}
        className="workspace-global-search-modal"
        styles={{ body: { padding: 0 } }}
      >
        <div className="workspace-global-search-panel">
          <div className="workspace-global-search-header">
            <SearchOutlined className="workspace-global-search-input-icon" />
            <input
              ref={inputRef}
              type="text"
              className="workspace-global-search-input"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={t("globalSearchPlaceholder")}
              aria-label={t("globalSearchPlaceholder")}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="workspace-global-search-close"
              onClick={closeModal}
              aria-label={t("globalSearchClose")}
            >
              <CloseOutlined />
            </button>
          </div>
          <div className="workspace-global-search-body" ref={listRef} role="listbox">
            {displayedItems.length === 0 ? (
              <div className="workspace-global-search-empty">
                {trimmedQuery ? t("globalSearchNoResults") : t("globalSearchNoHistory")}
              </div>
            ) : (
              <div className="workspace-global-search-list">
                {!trimmedQuery && (
                  <div className="workspace-global-search-section-title">{t("globalSearchHistory")}</div>
                )}
                {displayedItems.map((item, index) => {
                  const active = index === activeIndex;
                  return (
                    <div
                      key={item.path}
                      role="option"
                      aria-selected={active}
                      data-active={active ? "true" : "false"}
                      className={`workspace-global-search-item${active ? " workspace-global-search-item--active" : ""}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => handleSelect(item)}
                    >
                      <span className="workspace-global-search-item-icon">{item.icon}</span>
                      <span className="workspace-global-search-item-text">
                        <span className="workspace-global-search-item-title">{item.title}</span>
                        {item.groupTitle && (
                          <span className="workspace-global-search-item-group">{item.groupTitle}</span>
                        )}
                      </span>
                      {!trimmedQuery ? (
                        <button
                          type="button"
                          className="workspace-global-search-item-remove"
                          aria-label={t("globalSearchRemoveHistory")}
                          onClick={event => {
                            event.stopPropagation();
                            handleRemoveHistory(item.path);
                          }}
                        >
                          <CloseOutlined />
                        </button>
                      ) : active ? (
                        <span className="workspace-global-search-item-enter" aria-hidden="true">
                          <EnterOutlined />
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="workspace-global-search-footer">
            <span className="workspace-global-search-hint">
              <kbd>↵</kbd>
              <span>{t("globalSearchSelect")}</span>
            </span>
            <span className="workspace-global-search-hint">
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              <span>{t("globalSearchNavigate")}</span>
            </span>
            <span className="workspace-global-search-hint">
              <kbd>ESC</kbd>
              <span>{t("globalSearchClose")}</span>
            </span>
          </div>
        </div>
      </Modal>
    </>
  );
}

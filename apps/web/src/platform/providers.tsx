/**
 * 组合查询缓存、主题语言、品牌和错误边界，并在账号切换时撤销旧缓存；跨标签页通知只触发服务端会话重验。
 * Compose query caching, locale, theme, branding and error boundaries, retiring old account caches while treating cross-tab signals only as requests to revalidate the server session.
 */
"use client";
import {BrandingProvider} from "./branding/provider";
import type {Branding} from "./branding/model";
import { history } from "@umijs/max";
import { safeReturnPath } from "./auth/return-path";
import { App, ConfigProvider, theme } from "antd";
import { ProConfigProvider } from "@ant-design/pro-components";
import { StyleProvider } from "antd-style";
import enUS from "antd/locale/en_US";
import {
  loadLocaleMessages,
  resolveLocale,
  translate,
  type Locale,
  type MessageKey,
} from "./i18n/messages";
async function loadAntLocale(locale: Locale) {
  switch (locale) {
    case "zh-CN": return (await import("antd/locale/zh_CN")).default;
    case "zh-TW": return (await import("antd/locale/zh_TW")).default;
    case "ja": return (await import("antd/locale/ja_JP")).default;
    case "ko": return (await import("antd/locale/ko_KR")).default;
    case "fr": return (await import("antd/locale/fr_FR")).default;
    case "es": return (await import("antd/locale/es_ES")).default;
    case "de": return (await import("antd/locale/de_DE")).default;
    case "en": return enUS;
  }
}
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useRef } from "react";
import { canonicalLocale, defaultPreferences, PREFERENCES_COOKIE, parsePreferences, resolveEffectiveDark, resolveSystemDark, serializePreferences, type PreferencesValue, type ThemeMode } from "./preferences/model";
import {
  defaultLayoutSettings,
  layoutSettingsEqual,
  layoutSettingsStorageKey,
  normalizeLayoutSettings,
  parseStoredAccountLayoutSettings,
  readStoredLayoutSettings,
  type LayoutSettingsValue,
} from "./preferences/layout-settings";
import { api, mutate } from "./api/client";
import type { CurrentUser } from "./auth/api-types";
import { createAccountLocaleSync } from "./preferences/account-locale-sync";
import {
  createAccountLayoutSettingsSync,
  type AccountLayoutSettingsResponse,
} from "./preferences/account-layout-settings-sync";
import { AppErrorBoundary } from "./shell/app-error-boundary";
import { useDisplayScale } from "./display/use-display-scale";
import { clearAuthorizationContext } from "./api/client";
import { currentSessionUserId, invalidateSession, SESSION_STORAGE_KEY, subscribeSessionBoundary } from "./auth/session-lifecycle";
const Preferences = createContext({
  ...defaultPreferences,
  updatePreferences: (_patch: Partial<PreferencesValue>) => {},
  layoutSettings: defaultLayoutSettings,
  updateLayoutSettings: (_patch: Partial<LayoutSettingsValue>) => {},
  saveLayoutSettings: async (_override?: { dark?: boolean }) => {},
  resetLayoutSettings: async () => {},
  themeMode: defaultPreferences.themeMode as ThemeMode,
  dark: false,
  locale: "zh-CN",
  t: (key: string, params?: Record<string, string | number>) =>
    translate("zh-CN", key as MessageKey, params),
  setThemeMode: (_mode: ThemeMode) => {},
  toggleDark: () => {},
  setLocale: async (_locale: string) => {},
});
export const usePreferences = () => useContext(Preferences);
export function Providers({ children, initialBranding, initialPreferences, hasSavedPreferences }: { initialBranding:Branding; children: React.ReactNode; initialPreferences: PreferencesValue; hasSavedPreferences: boolean }) {
  const [preferences, setPreferences] = useState(initialPreferences);
  const [systemDark, setSystemDark] = useState<boolean>(() => resolveSystemDark());
  const [layoutSettings, setLayoutSettings] = useState<LayoutSettingsValue>(() =>
    normalizeLayoutSettings(readStoredLayoutSettings(currentSessionUserId())),
  );
  const displayScale = useDisplayScale();
  const [staticLocaleRevision, setStaticLocaleRevision] = useState(0);
  const [antLocale, setAntLocale] = useState(enUS);
  const [runtimeMessages, setRuntimeMessages] = useState<Record<string, string>>({});
  const [runtimeRevision, setRuntimeRevision] = useState(0);
  const current = useRef(preferences);
  const systemDarkRef = useRef(systemDark);
  systemDarkRef.current = systemDark;
  const currentLayoutSettings = useRef(layoutSettings);
  const { themeMode, locale } = preferences;
  const dark = resolveEffectiveDark(themeMode, systemDark);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemDark = () => setSystemDark(media.matches);
    syncSystemDark();
    media.addEventListener("change", syncSystemDark);
    return () => media.removeEventListener("change", syncSystemDark);
  }, []);
  const updatePreferences = useCallback((patch: Partial<PreferencesValue>) => {
    const resolvedThemeMode: ThemeMode = patch.themeMode
      ?? (typeof patch.dark === "boolean" ? (patch.dark ? "dark" : "light") : current.current.themeMode);
    const resolvedDark = resolveEffectiveDark(resolvedThemeMode, systemDarkRef.current);
    const next = parsePreferences(serializePreferences({
      ...current.current,
      ...patch,
      themeMode: resolvedThemeMode,
      dark: resolvedDark,
    }));
    current.current = next;
    setPreferences(next);
    document.cookie = `${PREFERENCES_COOKIE}=${serializePreferences(next)}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    try { localStorage.setItem(PREFERENCES_COOKIE, serializePreferences(next)); } catch { /* 忽略存储配额或受限模式错误（Cookie 已持久化偏好）；Ignore storage quota or restricted-mode errors; cookie persists preferences. */ }
  }, []);
  const applyLayoutSettings = useCallback((nextSettings: LayoutSettingsValue, nextDark?: boolean) => {
    const normalized = normalizeLayoutSettings(nextSettings);
    if (!layoutSettingsEqual(currentLayoutSettings.current, normalized)) {
      currentLayoutSettings.current = normalized;
      setLayoutSettings(normalized);
    }
    if (typeof nextDark === "boolean" && nextDark !== resolveEffectiveDark(current.current.themeMode, systemDarkRef.current)) {
      updatePreferences({ themeMode: nextDark ? "dark" : "light", dark: nextDark });
    }
  }, [updatePreferences]);
  const updateLayoutSettings = useCallback((patch: Partial<LayoutSettingsValue>) => {
    const next = normalizeLayoutSettings({ ...currentLayoutSettings.current, ...patch });
    if (layoutSettingsEqual(currentLayoutSettings.current, next)) return;
    currentLayoutSettings.current = next;
    setLayoutSettings(next);
  }, []);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: false,
          },
          mutations: { retry: false },
        },
      }),
  );
  const [accountLocale] = useState(() => createAccountLocaleSync({
    load: (signal) => api<{ locale: string | null }>("/account/locale", { signal }),
    save: (value, signal) => mutate<{ locale: string | null }>("/account/locale", "PUT", { locale: value }, signal),
    apply: (value) => updatePreferences({ locale: value }),
  }));
  const [accountLayoutSettings] = useState(() => createAccountLayoutSettingsSync({
    load: (signal) => api<AccountLayoutSettingsResponse>("/account/layout-settings", { signal }),
    save: (value, signal) => mutate<AccountLayoutSettingsResponse>("/account/layout-settings", "PUT", value, signal),
    reset: (signal) => mutate<AccountLayoutSettingsResponse>("/account/layout-settings", "DELETE", undefined, signal),
    apply: applyLayoutSettings,
  }));
  const saveLayoutSettings = useCallback(
    (override?: { dark?: boolean }) =>
      accountLayoutSettings.save({
        ...currentLayoutSettings.current,
        dark: override?.dark ?? current.current.dark,
      }),
    [accountLayoutSettings],
  );
  const resetLayoutSettings = useCallback(
    () => accountLayoutSettings.reset(),
    [accountLayoutSettings],
  );
  useEffect(() => {
    const syncAccount = () => {
      const user = client.getQueryData<CurrentUser>(["session"]);
      const userId = user?.userId ?? null;
      void accountLocale.setAccount(userId);
      void accountLayoutSettings.setAccount(userId);
    };
    const unsubscribe = client.getQueryCache().subscribe(syncAccount);
    syncAccount();
    return () => { unsubscribe(); accountLocale.dispose(); accountLayoutSettings.dispose(); };
  }, [client, accountLocale, accountLayoutSettings]);
  useEffect(() => {
    const pendingRevalidations = new Set<number>();
    const unsubscribe = subscribeSessionBoundary(({ kind, userId }) => {
      if (kind === "invalidated") {
        client.clear();
        clearAuthorizationContext();
        void accountLayoutSettings.setAccount(null);
      } else {
        // 保留确立新身份的在途 /auth/me 查询；其他账户范围查询全部移除，必须重新加载。
        // Keep the in-flight /auth/me query that established the new identity;
        // every account-scoped query is removed and must be loaded again.
        client.removeQueries({ predicate: query => query.queryKey[0] !== "session" });
        clearAuthorizationContext();

        // 其他启动调用可能先确立新身份，使同会话代次的重复 /auth/me 未通过代次校验；若尚未缓存已接受用户，则等待确立身份的请求完成后重验，避免工作区一直停在临时错误状态直到下次轮询。
        // Another bootstrap caller can establish the new identity first, which
        // makes a same-epoch duplicate /auth/me fail its epoch guard. If the
        // session query has not already cached the accepted user, revalidate it
        // after the establishing promise can settle instead of leaving the
        // workspace in the transient error state until its next poll.
        const timer = window.setTimeout(() => {
          pendingRevalidations.delete(timer);
          if (!userId || currentSessionUserId() !== userId) return;
          const cached = client.getQueryData<CurrentUser>(["session"]);
          if (cached?.userId === userId) return;
          window.dispatchEvent(new Event("acetal:session-revalidate"));
        }, 0);
        pendingRevalidations.add(timer);
      }
    });
    return () => {
      unsubscribe();
      pendingRevalidations.forEach(timer => window.clearTimeout(timer));
    };
  }, [client]);
  useEffect(() => {
    const reauthenticate = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY || !event.newValue) return;
      invalidateSession(false);
      clearAuthorizationContext();
      window.dispatchEvent(new Event("acetal:session-revalidate"));
    };
    window.addEventListener("storage", reauthenticate);
    return () => window.removeEventListener("storage", reauthenticate);
  }, []);
  useEffect(() => {
    const refresh = () => setRuntimeRevision((value) => value + 1);
    window.addEventListener("acetal:localization-changed", refresh);
    return () => window.removeEventListener("acetal:localization-changed", refresh);
  }, []);
  useEffect(() => {
    const expire = () => {
      if (!window.location.pathname.startsWith("/dashboard/")) return;
      const returnTo = safeReturnPath(window.location.pathname + window.location.search + window.location.hash);
      invalidateSession(true);
      client.clear();
      history.replace(`/user/login?returnTo=${encodeURIComponent(returnTo)}`);
    };
    window.addEventListener("acetal:session-expired", expire);
    return () => window.removeEventListener("acetal:session-expired", expire);
  }, [client]);
  useEffect(() => {
    // 一次性迁移旧版仅本地保存的偏好；后续客户端启动从 Cookie 恢复偏好。
    // Migrate legacy local-only preferences once; subsequent client startup restores them from the cookie.
    if (!hasSavedPreferences) {
      try {
        const saved = localStorage.getItem(PREFERENCES_COOKIE);
        if (saved) updatePreferences(parsePreferences(saved));
        else {
          const legacyTheme = localStorage.getItem("acetal.theme");
          const legacyLocale = localStorage.getItem("acetal.locale");
          if (legacyTheme === "dark" || legacyTheme === "light") {
            updatePreferences({
              themeMode: legacyTheme,
              dark: legacyTheme === "dark",
              locale: resolveLocale(legacyLocale),
            });
          } else if (legacyLocale) {
            updatePreferences({
              themeMode: "system",
              locale: resolveLocale(legacyLocale),
            });
          }
        }
      } catch { /* 忽略受限浏览上下文中不可用的 localStorage；Ignore unavailable localStorage in restricted browsing contexts. */ }
    }
    const sync = (event: StorageEvent) => {
      if (event.key === PREFERENCES_COOKIE && event.newValue) {
        const next = parsePreferences(event.newValue);
        current.current = next;
        setPreferences(next);
        return;
      }
      const activeUserId = accountLayoutSettings.currentOwner() ?? currentSessionUserId();
      if (activeUserId && event.key === layoutSettingsStorageKey(activeUserId)) {
        const parsed = parseStoredAccountLayoutSettings(event.newValue);
        if (parsed) {
          applyLayoutSettings(parsed, parsed.dark);
        } else {
          applyLayoutSettings(defaultLayoutSettings);
        }
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [accountLayoutSettings, applyLayoutSettings, hasSavedPreferences, updatePreferences]);
  useEffect(() => {
    const controller = new AbortController();
    api<Array<{ locale?: unknown }>>("/public/localization/locales", { signal: controller.signal })
      .then((registered) => {
        if (!registered || !Array.isArray(registered)) return;
        const locales = new Set(registered.flatMap((item) => typeof item?.locale === "string" ? [item.locale] : []));
        const saved = canonicalLocale(current.current.locale);
        if (!saved || !locales.has(saved)) updatePreferences({ locale: defaultPreferences.locale });
      })
      .catch(() => { /* 语言注册表不可访问时，保留已保存的语言。 Keep the saved locale while the registry is unreachable. */ });
    return () => controller.abort();
  }, [locale, updatePreferences]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.lang = locale;
    const proLocale = locale === "en" ? "en-US" : locale === "ko" ? "ko-KR" : locale;
    try { localStorage.setItem("umi_locale", proLocale); } catch { /* 忽略存储配额或受限模式错误；Ignore storage quota or restricted-mode errors. */ }
    document.dispatchEvent(new Event("languagechange"));
  }, [dark, locale]);
  useEffect(() => {
    document.body.classList.toggle("colorWeak", Boolean(layoutSettings.colorWeak));
  }, [layoutSettings.colorWeak]);
  useEffect(() => {
    let active = true;
    const selectedLocale = resolveLocale(locale);
    void Promise.all([loadLocaleMessages(selectedLocale), loadAntLocale(selectedLocale)])
      .then(([, loadedAntLocale]) => {
        if (!active) return;
        setAntLocale(loadedAntLocale);
        setStaticLocaleRevision((revision) => revision + 1);
      })
      .catch(() => {
        // 语言分块加载失败时，英语仍提供完整静态回退。
        // English remains a complete static fallback when a locale chunk fails.
        if (active) setAntLocale(enUS);
      });
    return () => { active = false; };
  }, [locale]);
  useEffect(() => {
    const controller = new AbortController();
    setRuntimeMessages({});
    api<{ messages?: unknown }>(`/public/localization/bundle/${encodeURIComponent(locale)}`, { signal: controller.signal })
      .then((payload) => {
        if (!payload || !payload.messages || typeof payload.messages !== "object") return;
        const entries = Object.entries(payload.messages as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string")
          .slice(0, 20_000);
        setRuntimeMessages(Object.fromEntries(entries));
      })
      .catch(() => { /* 静态文案继续作为可靠回退。 Static messages remain the resilient fallback. */ });
    return () => controller.abort();
  }, [locale, runtimeRevision]);
  const setThemeMode = useCallback((mode: ThemeMode) => {
    updatePreferences({ themeMode: mode, dark: resolveEffectiveDark(mode, systemDarkRef.current) });
  }, [updatePreferences]);
  const toggleDark = useCallback(() => {
    const effective = resolveEffectiveDark(current.current.themeMode, systemDarkRef.current);
    updatePreferences({ themeMode: effective ? "light" : "dark", dark: !effective });
  }, [updatePreferences]);
  const setLocale = useCallback((next: string) => accountLocale.select(next), [accountLocale]);
  // 静态词典异步装载后需要新函数身份，让缓存翻译的消费者重算。
  // Static dictionary arrival must change translator identity so memoized consumers recompute.
  const t = useCallback((key: string, params?: Record<string, string | number>) => {
    const template = runtimeMessages[key] ?? translate(resolveLocale(locale), key as MessageKey, params);
    return runtimeMessages[key]
      ? template.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params?.[name] ?? placeholder))
      : template;
  }, [locale, runtimeMessages, staticLocaleRevision]);
  const preferencesValue = useMemo(() => ({
    ...preferences, updatePreferences, layoutSettings, updateLayoutSettings, saveLayoutSettings, resetLayoutSettings, themeMode, dark, locale, setThemeMode, toggleDark, setLocale, t,
  }), [preferences, updatePreferences, layoutSettings, updateLayoutSettings, saveLayoutSettings, resetLayoutSettings, themeMode, dark, locale, setThemeMode, toggleDark, setLocale, t]);
  return (
    <Preferences.Provider value={preferencesValue}>
      <QueryClientProvider client={client}>
        <ConfigProvider
          locale={antLocale}
          modal={{ centered: true }}
          theme={{
            cssVar: { key: "acetal" },
            algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
            components: {
              Form: {
                itemMarginBottom: displayScale.formItemGap,
                inlineItemMarginBottom: Math.max(12, displayScale.formItemGap - 4),
                verticalLabelPadding: "0 0 4px",
                verticalLabelMargin: 0,
              },
              Table: {
                headerColor: "var(--ant-color-text-heading)",
                borderColor: "var(--ant-color-border-secondary)",
                headerSplitColor: "var(--ant-color-border-secondary)",
                ...(dark ? {
                  headerBg: "#2C2C2E",
                  rowHoverBg: "#2A2A2C",
                } : {
                  headerBg: "#FAFAFA",
                }),
              },
              Button: {
                primaryShadow: "none",
                defaultShadow: "none",
                dangerShadow: "none",
                ...(dark ? {
                  defaultBg: "#2C2C2E",
                  defaultBorderColor: "#3A3A3C",
                  defaultHoverBg: "#323234",
                  defaultActiveBg: "#28282A",
                } : {}),
              },
              Drawer: {
                footerPaddingBlock: 16,
                footerPaddingInline: 24,
              },
              ...(dark ? {
                Card: {
                  colorBgContainer: "#242426",
                  colorBorderSecondary: "#323234",
                },
                Avatar: {
                  colorTextPlaceholder: "#2C2C2E",
                },
                Input: {
                  colorBgContainer: "#2C2C2E",
                  activeBg: "#28282A",
                  hoverBg: "#323234",
                },
                InputNumber: {
                  colorBgContainer: "#2C2C2E",
                  activeBg: "#28282A",
                  hoverBg: "#323234",
                },
                Select: {
                  colorBgContainer: "#2C2C2E",
                  selectorBg: "#2C2C2E",
                },
                DatePicker: {
                  colorBgContainer: "#2C2C2E",
                  activeBg: "#28282A",
                  hoverBg: "#323234",
                },
              } : {}),
            },
            token: {
              colorPrimary: layoutSettings.colorPrimary ?? "#1677ff",
              borderRadius: 6,
              boxShadow: "none",
              boxShadowSecondary: "none",
              boxShadowTertiary: "none",
              fontSize: displayScale.fontSize,
              controlHeight: displayScale.controlHeight,
              controlHeightSM: displayScale.controlHeightSM,
              controlHeightLG: displayScale.controlHeightLG,
              fontFamily:
                '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif',
              ...(dark ? {
                colorBgLayout: "#1C1C1E",
                colorBgContainer: "#242426",
                colorBgContainerDisabled: "rgba(255, 255, 255, 0.08)",
                colorBgElevated: "#2C2C2E",
                colorBorder: "#3A3A3C",
                colorBorderSecondary: "#323234",
                colorSplit: "#323234",
                colorFill: "rgba(255, 255, 255, 0.12)",
                colorFillSecondary: "rgba(255, 255, 255, 0.08)",
                colorFillTertiary: "rgba(255, 255, 255, 0.05)",
                colorFillQuaternary: "rgba(255, 255, 255, 0.03)",
                colorBgTextHover: "rgba(255, 255, 255, 0.06)",
                colorBgTextActive: "rgba(255, 255, 255, 0.10)",
                colorText: "rgba(255, 255, 255, 0.80)",
                colorTextHeading: "rgba(255, 255, 255, 0.82)",
                colorTextSecondary: "rgba(255, 255, 255, 0.45)",
                colorTextTertiary: "rgba(255, 255, 255, 0.30)",
                colorTextQuaternary: "rgba(255, 255, 255, 0.25)",
                colorTextDisabled: "rgba(255, 255, 255, 0.25)",
              } : {
                colorBgLayout: "#F5F5F5",
                colorBorder: "#D9D9D9",
                colorBorderSecondary: "#F0F0F0",
                colorSplit: "rgba(0, 0, 0, 0.06)",
                colorText: "#1F1F1F",
                colorTextHeading: "#1F1F1F",
                colorTextSecondary: "#8C8C8C",
                colorTextDisabled: "#BFBFBF",
              }),
            },
          }}
        >
          <StyleProvider prefix="acetal" ssrInline>
            <ProConfigProvider dark={dark}>
              <App>
                <BrandingProvider initial={initialBranding}>
                  <AppErrorBoundary locale={locale} t={t}>
                    {children}
                  </AppErrorBoundary>
                </BrandingProvider>
              </App>
            </ProConfigProvider>
          </StyleProvider>
        </ConfigProvider>
      </QueryClientProvider>
    </Preferences.Provider>
  );
}

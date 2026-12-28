export const PREFERENCES_COOKIE = "acetal.preferences";
export type ThemeMode = "system" | "light" | "dark";
export interface PreferencesValue {
  themeMode: ThemeMode;
  dark: boolean;
  locale: string;
}
export const defaultPreferences: PreferencesValue = {
  themeMode: "system",
  dark: false,
  locale: "zh-CN",
};
export function resolveSystemDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
export function resolveEffectiveDark(themeMode: ThemeMode, systemDark: boolean): boolean {
  if (themeMode === "system") return systemDark;
  return themeMode === "dark";
}
/** Syntax validation only; the public locale registry validates registration at runtime. */
export function canonicalLocale(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 63 || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(value)) return null;
  try { return Intl.getCanonicalLocales(value)[0] ?? null; }
  catch { return null; }
}
function parseThemeMode(value: Record<string, unknown>): { themeMode: ThemeMode; dark: boolean } {
  if (value.themeMode === "system") {
    return { themeMode: "system", dark: value.dark === true };
  }
  if (value.themeMode === "light") {
    return { themeMode: "light", dark: false };
  }
  if (value.themeMode === "dark") {
    return { themeMode: "dark", dark: true };
  }
  if (typeof value.dark === "boolean") {
    return { themeMode: value.dark ? "dark" : "light", dark: value.dark };
  }
  return { themeMode: defaultPreferences.themeMode, dark: defaultPreferences.dark };
}
export function parsePreferences(raw?: string | null): PreferencesValue {
  try {
    const value = JSON.parse(decodeURIComponent(raw ?? ""));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ...defaultPreferences };
    const locale = canonicalLocale((value as Record<string, unknown>).locale);
    const { themeMode, dark } = parseThemeMode(value as Record<string, unknown>);
    return {
      themeMode,
      dark,
      locale: locale ?? defaultPreferences.locale,
    };
  } catch { return { ...defaultPreferences }; }
}
export function serializePreferences(value: PreferencesValue): string {
  return encodeURIComponent(JSON.stringify(value));
}

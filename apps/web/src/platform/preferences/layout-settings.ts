/**
 * 管理 Ant Design ProLayout 与 SettingDrawer 的布局及主题偏好，并按当前登录用户 ID 隔离缓存，配合后端账号偏好实现千人千面。
 * Manage Ant Design ProLayout and SettingDrawer layout/theme preferences with per-user storage isolation backed by account persistence.
 */
import type { ProSettings } from "@ant-design/pro-components";

export const LAYOUT_SETTINGS_STORAGE_PREFIX = "acetal.layout-settings:";

export type LayoutSettingsValue = Partial<ProSettings> & {
  colorPrimary?: string;
  colorWeak?: boolean;
};

export type AccountLayoutSettingsPayload = LayoutSettingsValue & {
  dark?: boolean;
};

export const defaultLayoutSettings: LayoutSettingsValue = {
  layout: "side",
  contentWidth: "Fluid",
  fixedHeader: false,
  fixSiderbar: true,
  siderMenuType: "sub",
  splitMenus: false,
  colorPrimary: "#1677ff",
  colorWeak: false,
  footerRender: false,
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function layoutSettingsStorageKey(userId: string): string {
  return `${LAYOUT_SETTINGS_STORAGE_PREFIX}${userId}`;
}

function normalizeLayout(value: unknown): LayoutSettingsValue["layout"] {
  return value === "side" || value === "top" || value === "mix" ? value : defaultLayoutSettings.layout;
}

function normalizeContentWidth(value: unknown): LayoutSettingsValue["contentWidth"] {
  return value === "Fixed" || value === "Fluid" ? value : defaultLayoutSettings.contentWidth;
}

function normalizeSiderMenuType(value: unknown): LayoutSettingsValue["siderMenuType"] {
  return value === "sub" || value === "group" ? value : defaultLayoutSettings.siderMenuType;
}

function normalizeColorPrimary(value: unknown): string {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value.trim())
    ? value.trim()
    : defaultLayoutSettings.colorPrimary!;
}

function normalizeRenderFlag(value: unknown): false | undefined {
  return value === false ? false : undefined;
}

export function normalizeLayoutSettings(input?: Partial<LayoutSettingsValue> | null): LayoutSettingsValue {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const layout = normalizeLayout(source.layout);
  return {
    layout,
    contentWidth: layout === "side" ? "Fluid" : normalizeContentWidth(source.contentWidth),
    fixedHeader: typeof source.fixedHeader === "boolean" ? source.fixedHeader : defaultLayoutSettings.fixedHeader,
    fixSiderbar: typeof source.fixSiderbar === "boolean" ? source.fixSiderbar : defaultLayoutSettings.fixSiderbar,
    siderMenuType: normalizeSiderMenuType(source.siderMenuType),
    splitMenus: layout === "mix" && source.splitMenus === true,
    colorPrimary: normalizeColorPrimary(source.colorPrimary),
    colorWeak: source.colorWeak === true,
    headerRender: normalizeRenderFlag(source.headerRender),
    footerRender: source.footerRender === false ? false : undefined,
    menuRender: normalizeRenderFlag(source.menuRender),
    menuHeaderRender: normalizeRenderFlag(source.menuHeaderRender),
  };
}

export function normalizeAccountLayoutSettings(
  input?: Partial<AccountLayoutSettingsPayload> | null,
): AccountLayoutSettingsPayload {
  const normalized = normalizeLayoutSettings(input);
  return {
    ...normalized,
    ...(typeof input?.dark === "boolean" ? { dark: input.dark } : {}),
  };
}

export function parseStoredAccountLayoutSettings(raw?: string | null): AccountLayoutSettingsPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AccountLayoutSettingsPayload> | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return normalizeAccountLayoutSettings(parsed);
  } catch {
    return null;
  }
}

export function readStoredLayoutSettings(userId?: string | null): AccountLayoutSettingsPayload | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    return parseStoredAccountLayoutSettings(window.localStorage.getItem(layoutSettingsStorageKey(userId)));
  } catch {
    return null;
  }
}

export function writeStoredLayoutSettings(
  userId: string | null | undefined,
  value: AccountLayoutSettingsPayload,
): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.setItem(
      layoutSettingsStorageKey(userId),
      JSON.stringify(normalizeAccountLayoutSettings(value)),
    );
  } catch {
    // Ignore storage write failures in restricted browsing modes.
  }
}

export function clearStoredLayoutSettings(userId: string | null | undefined): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.removeItem(layoutSettingsStorageKey(userId));
  } catch {
    // Ignore storage removal failures in restricted browsing modes.
  }
}

export function layoutSettingsEqual(a: LayoutSettingsValue, b: LayoutSettingsValue): boolean {
  return (
    a.layout === b.layout
    && a.contentWidth === b.contentWidth
    && a.fixedHeader === b.fixedHeader
    && a.fixSiderbar === b.fixSiderbar
    && a.siderMenuType === b.siderMenuType
    && a.splitMenus === b.splitMenus
    && a.colorPrimary === b.colorPrimary
    && a.colorWeak === b.colorWeak
    && a.headerRender === b.headerRender
    && a.footerRender === b.footerRender
    && a.menuRender === b.menuRender
    && a.menuHeaderRender === b.menuHeaderRender
  );
}

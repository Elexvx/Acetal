import type { FrontendModuleManifest } from "../../platform/modules/types.ts";

/** Identity owns account drawers and auth capabilities, even without a dashboard page. */
export const identityManifest = {
  id: "identity",
  version: "1.0.0",
  required: true,
  dependencies: [],
  routes: [
    { id: "account-profile", label: "profile", permission: null, hidden: true, group: "user-management", order: 24 },
    { id: "account-security", label: "profile", permission: null, hidden: true, group: "user-management", order: 25 },
    { id: "account-authentication-security", label: "accountSecurity", permission: null, hidden: true, group: "user-management", order: 26 },
    { id: "account-role-preview", label: "rolePreview", permission: null, hidden: true, group: "user-management", order: 27 },
    { id: "account-wechat", label: "wechatBinding", permission: null, hidden: true, group: "user-management", order: 28 },
    { id: "account-password", label: "changePassword", permission: null, hidden: true, group: "user-management", order: 29 },
    { id: "account-sessions", label: "mySessions", permission: null, hidden: true, group: "user-management", order: 30 },
  ],
} as const satisfies FrontendModuleManifest;

export const accountSettingsRouteIds = [
  "account-profile",
  "account-security",
  "account-authentication-security",
  "account-role-preview",
  "account-password",
  "account-sessions",
  "account-wechat",
] as const;

export type AccountSettingsRouteId = (typeof accountSettingsRouteIds)[number];

export const ACCOUNT_SETTINGS_CANONICAL_ROUTE: AccountSettingsRouteId = "account-security";

export const accountSettingsTabByRoute = {
  "account-profile": "profile",
  "account-security": "profile",
  "account-authentication-security": "security",
  "account-role-preview": "role-preview",
  "account-wechat": "wechat",
  "account-password": "password",
  "account-sessions": "sessions",
} as const satisfies Record<AccountSettingsRouteId, string>;

export type AccountSettingsTabKey = (typeof accountSettingsTabByRoute)[AccountSettingsRouteId];

export const accountSettingsRouteByTab = {
  profile: "account-security",
  security: "account-authentication-security",
  "role-preview": "account-role-preview",
  wechat: "account-wechat",
  password: "account-password",
  sessions: "account-sessions",
} as const satisfies Record<AccountSettingsTabKey, AccountSettingsRouteId>;

export function isAccountSettingsRoute(routeId: string): routeId is AccountSettingsRouteId {
  return accountSettingsRouteIds.includes(routeId as AccountSettingsRouteId);
}

export function resolveAccountSettingsRouteFromHash(hash: string): AccountSettingsRouteId {
  const rawTab = new URLSearchParams(hash.replace(/^#/, "")).get("tab");
  if (rawTab && Object.hasOwn(accountSettingsRouteByTab, rawTab)) {
    return accountSettingsRouteByTab[rawTab as AccountSettingsTabKey];
  }
  return ACCOUNT_SETTINGS_CANONICAL_ROUTE;
}

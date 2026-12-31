/**
 * 汇总全部静态内置核心模块的清单元数据供路由和导航使用；外部可选扩展插件通过运行时动态加载注册页面。
 * Collect all built-in permanent core module manifest metadata for routes and navigation; optional external plugins register dynamically at runtime.
 */
import { orderModuleGraph } from "./graph.ts";
import type { FrontendModuleManifest, FrontendRoute } from "./types.ts";
import { validateFrontendModuleManifest } from "./contracts.ts";
import { authenticationConsoleManifest } from "../../features/authentication-console/manifest.ts";
import { profileConsoleManifest } from "../../features/profile-console/manifest.ts";
import { siteConsoleManifest } from "../../features/site-console/manifest.ts";
import { directoryManifest } from "../../features/directory/manifest.ts";
import { navigationManifest as navigationConsoleManifest } from "../../features/navigation-console/manifest.ts";
import { identityManifest } from "../../features/account/manifest.ts";
import { platformManifest } from "../../features/platform/manifest.ts";
import { dictionariesManifest } from "../../features/dictionaries/manifest.ts";
import { filesManifest } from "../../features/files/manifest.ts";
import { settingsManifest } from "../../features/settings/manifest.ts";
import { eventsManifest } from "../../features/events/manifest.ts";
import { navigationManifest } from "../../features/navigation/manifest.ts";
import { auditManifest } from "../../features/audit/manifest.ts";
import { communicationManifest } from "../../features/communication/manifest.ts";
import { ledgerManifest } from "../../features/ledger/manifest.ts";
import { productManifests } from "../../product/manifest.ts";

const coreCandidates = [
  authenticationConsoleManifest,
  profileConsoleManifest,
  siteConsoleManifest,
  navigationConsoleManifest,
  identityManifest,
  platformManifest,
  directoryManifest,
  dictionariesManifest,
  filesManifest,
  settingsManifest,
  eventsManifest,
  navigationManifest,
  auditManifest,
  communicationManifest,
  ledgerManifest,
] as const;

const candidates: readonly FrontendModuleManifest[] = [
  ...coreCandidates,
  ...productManifests,
];

type CandidateModule = (typeof coreCandidates)[number];
export type FrontendRouteId = CandidateModule["routes"][number]["id"] | (string & {});
type RegisteredFrontendModule = FrontendModuleManifest;

/**
 * 可安全用于服务端的纯目录：此处不导入 JSX 或功能页面实现。
 * Server-safe catalog: no JSX and no feature page implementation is imported here.
 */
export const frontendModuleManifests: readonly RegisteredFrontendModule[] = orderModuleGraph(candidates);
const catalogRouteOwners = new Map<string, string>();
for (const module of frontendModuleManifests) {
  validateFrontendModuleManifest(module);
  for (const route of module.routes) {
    const owner = catalogRouteOwners.get(route.id);
    if (owner) throw new Error(`Duplicate frontend route: ${route.id}`);
    catalogRouteOwners.set(route.id, module.id);
  }
}
export const frontendRoutes = (): readonly FrontendRoute[] => frontendModuleManifests.flatMap((module) => module.routes);
export const frontendTabGroups = [
  ...frontendModuleManifests.flatMap((module) => (module.tabGroups ?? []).map((group) => ({ moduleId: module.id, ...group }))),
];

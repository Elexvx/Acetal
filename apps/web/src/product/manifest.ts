/**
 * 衍生产品的无 JSX 扩展清单入口（模块清单、自定义导航分组与增量词典）；底座保持空实现，下游产品仅覆写此目录即可零侵入扩展。
 * Server-safe (no JSX) product extension manifest entry (manifests, custom navigation groups, and extra i18n messages); kept empty in base Acetal so downstream products extend without editing base files.
 */
import type { FrontendModuleManifest } from "../platform/modules/types.ts";

export type ProductNavigationGroupSpec = {
  readonly id: string;
  readonly label: string;
  readonly subgroup: null;
};

export const productManifests: readonly FrontendModuleManifest[] = [];

export const productNavigationGroups: readonly ProductNavigationGroupSpec[] = [];

export const productMessages: Readonly<Record<string, Readonly<Record<string, string>>>> = {};

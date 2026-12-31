/**
 * 衍生产品的浏览器端扩展入口（前端模块、导航图标与工作台插槽组件）；底座保持空实现，下游产品仅覆写此目录即可零侵入扩展。
 * Browser-side product extension entry (frontend modules, navigation icons, and workbench widgets); kept empty in base Acetal so downstream products extend without editing base files.
 */
import type { ComponentType, ReactNode } from "react";
import type { FrontendModule, FrontendPageContext } from "@/platform/modules/types";

export type ProductWorkbenchSlotProps = {
  readonly pageContext: FrontendPageContext;
  readonly previewActive: boolean;
};

export const productModules: readonly FrontendModule[] = [];

export const productGroupIcons: Readonly<Record<string, () => ReactNode>> = {};

export const productPageIcons: Readonly<Record<string, () => ReactNode>> = {};

export const productWorkbenchWidgets: readonly ComponentType<ProductWorkbenchSlotProps>[] = [];

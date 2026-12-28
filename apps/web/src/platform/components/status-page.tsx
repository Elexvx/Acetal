/**
 * 统一渲染 403、404、500 与离线缺省页，自适应明暗主题并在容器内上下左右居中展示。
 * Render unified 403, 404, 500 and offline status pages with light/dark theme adaptation and centered layout.
 */
"use client";

import { usePreferences } from "../providers";
import { StatusPageView, type StatusPageProps } from "./status-page-view";

export type { StatusPageProps };

export function StatusPage(props: StatusPageProps) {
  const { t } = usePreferences();
  return <StatusPageView {...props} t={t} />;
}

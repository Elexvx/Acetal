import type { ReactNode } from "react";
import type { RouteTab } from "../components/route-tabs";
import type { FrontendModuleManifest } from "./types";

/** Build tab labels and shared canonical page path from the module route catalog. */
export function routeTabsForGroup(
  manifest: FrontendModuleManifest,
  groupId: string,
  childrenByRoute: Readonly<Record<string, ReactNode | undefined>>,
): RouteTab[] {
  const group = manifest.tabGroups?.find((candidate) => candidate.id === groupId);
  if (!group) throw new Error(`Missing frontend tab group: ${manifest.id}:${groupId}`);

  const visibleEntries = group.routes.flatMap((routeId) => {
    const route = manifest.routes.find((candidate) => candidate.id === routeId);
    if (!route) throw new Error(`Unknown frontend tab route: ${manifest.id}:${groupId}:${routeId}`);
    const children = childrenByRoute[routeId];
    if (children === undefined) return [];
    return [{ route, children }];
  });

  if (visibleEntries.length === 0) return [];
  const canonicalRouteId = visibleEntries.some(({ route }) => route.id === group.anchor)
    ? group.anchor
    : visibleEntries[0].route.id;
  const canonicalPath = `/dashboard/${canonicalRouteId}`;

  return visibleEntries.map(({ route, children }) => ({
    key: route.id,
    path: canonicalPath,
    label: (route.tabLabel ?? route.label) as RouteTab["label"],
    children,
  }));
}

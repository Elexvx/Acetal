"use client";
import { useSyncExternalStore } from "react";
import { frontendRouteRegistrationKey, renderFrontendPage, subscribeFrontendWorkspaceActions } from "./page-store";
import type { FrontendPageContext } from "./types";

/** Subscribes to dynamic plugin route registration and authorization state. */
export function useFrontendRouteAvailable(routeId: string, context: FrontendPageContext): boolean {
  const registration = useSyncExternalStore(
    subscribeFrontendWorkspaceActions,
    () => frontendRouteRegistrationKey(routeId),
    () => null,
  );
  return Boolean(registration) && context.hasRouteAccess(routeId);
}

/** Plugin route composition follows registration and authorization, including unload/replacement. */
export function EmbeddedFrontendPage({ routeId, context, onSaved }: { routeId: string; context: FrontendPageContext; onSaved?: () => void | Promise<void> }) {
  const registration = useSyncExternalStore(
    subscribeFrontendWorkspaceActions,
    () => frontendRouteRegistrationKey(routeId),
    () => null,
  );
  if (!registration || !context.hasRouteAccess(routeId)) return null;
  return <div key={`${registration}:${routeId}`}>{renderFrontendPage(routeId, {
    ...context,
    embedded: { ...context.embedded, onSaved: onSaved ?? context.embedded?.onSaved },
  })}</div>;
}

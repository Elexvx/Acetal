/**
 * 统一定义工作台与独立缺省页状态路由及重定向目标，确保未知或受限路径直接收敛到标准状态页。
 * Define workspace and standalone status routes and redirect targets so unknown or denied paths converge directly onto standard status pages.
 */

export type StatusPageKind = "403" | "404" | "500" | "offline";
export type ForbiddenReason = "forbidden" | "module" | "preview";

export const STATUS_PAGE_KINDS = ["403", "404", "500", "offline"] as const;

export const WORKSPACE_STATUS_PATHS: Record<StatusPageKind, string> = {
  "403": "/dashboard/403",
  "404": "/dashboard/404",
  "500": "/dashboard/500",
  offline: "/dashboard/offline",
};

export const STANDALONE_STATUS_PATHS: Record<StatusPageKind, string> = {
  "403": "/403",
  "404": "/404",
  "500": "/500",
  offline: "/offline",
};

export function parseStatusSection(value: string | undefined | null): StatusPageKind | null {
  if (!value) return null;
  return (STATUS_PAGE_KINDS as readonly string[]).includes(value)
    ? (value as StatusPageKind)
    : null;
}

export function isStatusSection(value: string | undefined | null): value is StatusPageKind {
  return parseStatusSection(value) !== null;
}

export function parseForbiddenReason(search: string): ForbiddenReason {
  const params = new URLSearchParams(search);
  const reason = params.get("reason");
  if (reason === "preview" || reason === "module") return reason;
  return "forbidden";
}

export function resolveStatusRedirectTarget(input: {
  statusSection: StatusPageKind | null;
  runtimeLoading: boolean;
  removedDraftsRoute: boolean;
  unknownSection: boolean;
  denied: boolean;
  previewUnavailable: boolean;
  moduleDenied: boolean;
}): string | null {
  if (input.statusSection || input.runtimeLoading) return null;
  if (input.removedDraftsRoute || input.unknownSection) {
    return WORKSPACE_STATUS_PATHS["404"];
  }
  if (input.denied) {
    const reason: ForbiddenReason = input.previewUnavailable
      ? "preview"
      : input.moduleDenied
        ? "module"
        : "forbidden";
    return reason === "forbidden"
      ? WORKSPACE_STATUS_PATHS["403"]
      : `${WORKSPACE_STATUS_PATHS["403"]}?reason=${reason}`;
  }
  return null;
}

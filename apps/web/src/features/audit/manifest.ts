import type { FrontendModuleManifest } from "../../platform/modules/types.ts";

export const auditManifest = {
  id: "audit-console",
  version: "1.0.0",
  required: true,
  dependencies: ["platform"],
  routes: [
    { id: "audit", label: "audit", permission: "platform:audit:access", accessScope: "global", global: true, group: "operations", order: 30 },
  ],
} as const satisfies FrontendModuleManifest;

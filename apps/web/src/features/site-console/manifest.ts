import type { FrontendModuleManifest } from "../../platform/modules/types.ts";

export const siteConsoleManifest = {
  id: "site-console",
  version: "1.0.0",
  required: true,
  dependencies: ["files", "settings"],
  routes: [
    {
      id: "branding",
      label: "siteSettings",
      tabLabel: "branding",
      permission: "platform:branding:access",
      accessScope: "global",
      operations: {
        update: "platform:branding:update",
        watermarkAccess: "platform:branding:watermark-access",
        watermarkUpdate: "platform:branding:watermark-update",
        agreementsAccess: "platform:branding:agreements-access",
        agreementsUpdate: "platform:branding:agreements-update",
        maintenanceAccess: "platform:branding:maintenance-access",
        maintenanceUpdate: "platform:branding:maintenance-update",
      },
      group: "administration",
      order: 20,
    },
  ],
} as const satisfies FrontendModuleManifest;

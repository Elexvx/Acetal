import type { FrontendModuleManifest } from "../../../apps/web/src/platform/modules/types.ts";

export const captchaPluginManifest = {
  id: "captcha",
  version: "1.0.0",
  required: false,
  dependencies: ["identity", "settings"],
  routes: [
    {
      id: "captcha",
      label: "captchaSettingsTitle",
      permission: "platform:security:captcha-access",
      accessScope: "global",
      hidden: true,
      operations: {
        update: "platform:security:captcha-update",
      },
      group: "user-management",
      order: 65,
    },
  ],
} as const satisfies FrontendModuleManifest;

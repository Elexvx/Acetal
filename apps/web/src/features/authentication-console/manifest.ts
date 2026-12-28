import type { FrontendModuleManifest } from "../../platform/modules/types.ts";

export const authenticationConsoleManifest = {
  id: "authentication-console",
  version: "1.0.0",
  required: true,
  dependencies: ["identity", "settings"],
  routes: [
    {
      id: "security",
      label: "authenticationSecurity",
      tabLabel: "securitySettings",
      permission: "platform:security:access",
      accessScope: "global",
      operations: {
        update: "platform:security:update",
        authenticationAccess: "platform:security:authentication-access",
        authenticationUpdate: "platform:security:authentication-update",
        registrationAccess: "platform:security:registration-access",
        registrationUpdate: "platform:security:registration-update",
        registrationReadRoles: "platform:security:registration-read-roles",
        registrationAssignDefaultRole: "platform:security:registration-assign-default-role",
      },
      group: "user-management",
      order: 60,
    },
  ],
} as const satisfies FrontendModuleManifest;

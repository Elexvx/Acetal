import type { FrontendModuleManifest } from "../../platform/modules/types.ts";

export const ledgerManifest = {
  id: "ledger",
  version: "1.0.0",
  required: true,
  dependencies: ["identity", "platform"],
  routes: [
    {
      id: "ledger",
      label: "ledger",
      permission: "platform:ledger:access",
      accessScope: "scoped",
      operations: {
        create: "platform:ledger:create",
        update: "platform:ledger:update",
        delete: "platform:ledger:delete",
      },
      scopedOperations: ["create", "update", "delete"],
      group: "overview",
      order: 20,
    },
  ],
} as const satisfies FrontendModuleManifest;

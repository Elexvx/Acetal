import type { FrontendModule } from "@/platform/modules/types";
import { lazy } from "react";
import { ledgerManifest } from "./manifest";

const LedgerPage = lazy(() =>
  import("./ledger-page").then(({ LedgerPage }) => ({ default: LedgerPage })),
);

export const ledgerFrontendModule = {
  ...ledgerManifest,
  pages: {
    ledger: ({ hasRouteOperation, readOnlyPreview }) => (
      <LedgerPage
        canCreate={!readOnlyPreview && hasRouteOperation("ledger", "create")}
        canUpdate={!readOnlyPreview && hasRouteOperation("ledger", "update")}
        canDelete={!readOnlyPreview && hasRouteOperation("ledger", "delete")}
      />
    ),
  },
} satisfies FrontendModule;

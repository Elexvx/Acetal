import type { FrontendModule, FrontendPageContext } from "@/platform/modules/types";
import { lazy } from "react";
import { RouteTabs, type RouteTab } from "@/platform/components/route-tabs";
import { siteConsoleManifest } from "./manifest";

const BrandingPage = lazy(() => import("./branding-page").then(({ BrandingPage }) => ({ default: BrandingPage })));
const WatermarkPage = lazy(() => import("./watermark-page").then(({ WatermarkPage }) => ({ default: WatermarkPage })));
const AgreementsPage = lazy(() => import("./agreements-page").then(({ AgreementsPage }) => ({ default: AgreementsPage })));
const MaintenancePage = lazy(() => import("./maintenance-page").then(({ MaintenancePage }) => ({ default: MaintenancePage })));

function SiteTabs({ hasRouteAccess, hasRouteOperation }: FrontendPageContext) {
  const tabs: RouteTab[] = [];
  if (hasRouteAccess("branding")) {
    tabs.push({
      key: "branding",
      path: "/dashboard/branding",
      label: "branding",
      children: <BrandingPage canWrite={hasRouteOperation("branding", "update")} />,
    });
  }
  if (hasRouteOperation("branding", "watermarkAccess")) {
    tabs.push({
      key: "watermark",
      path: "/dashboard/branding",
      label: "watermark",
      children: <WatermarkPage canWrite={hasRouteOperation("branding", "watermarkUpdate")} />,
    });
  }
  if (hasRouteOperation("branding", "agreementsAccess")) {
    tabs.push({
      key: "agreements",
      path: "/dashboard/branding",
      label: "agreements",
      children: <AgreementsPage canWrite={hasRouteOperation("branding", "agreementsUpdate")} />,
    });
  }
  if (hasRouteOperation("branding", "maintenanceAccess")) {
    tabs.push({
      key: "maintenance",
      path: "/dashboard/branding",
      label: "maintenance",
      children: <MaintenancePage canWrite={hasRouteOperation("branding", "maintenanceUpdate")} />,
    });
  }
  return <RouteTabs preserveContent tabs={tabs} />;
}

export const siteConsoleFrontendModule = {
  ...siteConsoleManifest,
  pages: {
    branding: context => <SiteTabs {...context} />,
  },
} satisfies FrontendModule;

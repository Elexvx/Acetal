import { useEffect } from "react";
import { useBranding } from "@/platform/branding/provider";
import { StatusPage } from "@/platform/components/status-page";
import { usePreferences } from "@/platform/providers";
import type { StatusPageKind } from "@/platform/shell/status-routes";

export function StandaloneStatusRoute({ status }: { status: StatusPageKind }) {
  const { t } = usePreferences();
  const branding = useBranding();

  useEffect(() => {
    const title = status === "403"
      ? t("status403Title")
      : status === "404"
        ? t("notFound")
        : status === "500"
          ? t("status500Title")
          : t("statusOfflineTitle");
    document.title = `${title} - ${branding.websiteName}`;
  }, [branding.websiteName, status, t]);

  return (
    <main className="workspace-status">
      <StatusPage status={status} />
    </main>
  );
}

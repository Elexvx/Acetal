"use client";

import { Space } from "antd";
import type { ReactNode } from "react";
import { AcetalLogo } from "@/platform/branding/acetal-logo";
import { BrandFooter } from "@/platform/branding/footer";
import { useBranding } from "@/platform/branding/provider";
import { ThemeSwitcher } from "@/platform/components/theme-switcher";
import { LanguageSwitcher } from "@/platform/i18n/language-switcher";
import { usePreferences } from "@/platform/providers";

export function AuthPageLayout({
  children,
  inert = false,
}: {
  children: ReactNode;
  inert?: boolean;
}) {
  const branding = useBranding();
  const { t } = usePreferences();
  const backgroundUrl = branding.loginBackgroundUrl.trim();

  return <main className="login-page" data-has-background={Boolean(backgroundUrl)} style={{ height: "auto", minHeight: "100dvh", overflowY: "auto" }}>
    {backgroundUrl && <div className="login-hero" aria-hidden="true" style={{ backgroundImage: `url(${JSON.stringify(backgroundUrl)})` }} />}
    <section className="login-shell" inert={inert}>
      <Space className="login-utilities">
        <ThemeSwitcher />
        <LanguageSwitcher />
      </Space>
      <div className="login-content">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          {branding.websiteLogoUrl ? (
            <img src={branding.websiteLogoUrl} alt="" style={{ height: 32, maxWidth: 120, objectFit: "contain" }} />
          ) : (
            <AcetalLogo size={32} />
          )}
          <h1 style={{ margin: 0 }}>{t("welcome", { name: branding.websiteName })}</h1>
        </div>
        {children}
      </div>
      <footer><BrandFooter /></footer>
    </section>
  </main>;
}

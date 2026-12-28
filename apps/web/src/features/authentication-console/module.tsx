import type { FrontendModule, FrontendPageContext } from "@/platform/modules/types";
import { authenticationConsoleManifest } from "./manifest";
import { ProCard } from "@ant-design/pro-components";
import { lazy, type ReactNode } from "react";
import { RouteTabs, type RouteTab } from "@/platform/components/route-tabs";
import { EmbeddedFrontendPage, useFrontendRouteAvailable } from "@/platform/modules/embedded-page";
import "./authentication-security-layout.css";

const AuthenticationPage = lazy(() => import("./authentication-page").then(({ AuthenticationPage }) => ({ default: AuthenticationPage })));
const RegistrationPage = lazy(() => import("./registration-page").then(({ RegistrationPage }) => ({ default: RegistrationPage })));
const SecurityPage = lazy(() => import("./security-page").then(({ SecurityPage }) => ({ default: SecurityPage })));

function SettingsCard({ children }: { children: ReactNode }) {
  return <ProCard className="platform-settings-card">{children}</ProCard>;
}

function AuthenticationSecurityTabs(context: FrontendPageContext) {
  const { hasRouteAccess, hasRouteOperation } = context;
  const passkeyAvailable = useFrontendRouteAvailable("passkey", context);
  const wechatAvailable = useFrontendRouteAvailable("wechat", context);
  const captchaAvailable = useFrontendRouteAvailable("captcha", context);
  const tabs: RouteTab[] = [];
  if (hasRouteAccess("security")) {
    tabs.push({
      key: "security",
      path: "/dashboard/security",
      label: "securitySettings",
      children: <SecurityPage canWrite={hasRouteOperation("security", "update")} />,
    });
  }
  if (hasRouteOperation("security", "authenticationAccess")) {
    tabs.push({
      key: "authentication",
      path: "/dashboard/security",
      label: "authenticationMethods",
      children: <SettingsCard><AuthenticationPage
        canWrite={hasRouteOperation("security", "authenticationUpdate")}
        pageContext={context}
      /></SettingsCard>,
    });
  }
  if (passkeyAvailable) {
    tabs.push({
      key: "passkey",
      path: "/dashboard/security",
      label: "passkeySettings",
      children: <EmbeddedFrontendPage routeId="passkey" context={context} />,
    });
  }
  if (wechatAvailable) {
    tabs.push({
      key: "wechat",
      path: "/dashboard/security",
      label: "wechatSettings",
      children: <SettingsCard><EmbeddedFrontendPage routeId="wechat" context={context} /></SettingsCard>,
    });
  }
  if (captchaAvailable) {
    tabs.push({
      key: "captcha",
      path: "/dashboard/security",
      label: "captchaSettingsTitle",
      children: <SettingsCard><EmbeddedFrontendPage routeId="captcha" context={context} /></SettingsCard>,
    });
  }
  if (hasRouteOperation("security", "registrationAccess")) {
    tabs.push({
      key: "registration",
      path: "/dashboard/security",
      label: "registrationSettingsTitle",
      children: <SettingsCard><RegistrationPage
        canWrite={hasRouteOperation("security", "registrationUpdate")}
        canReadRoles={hasRouteOperation("security", "registrationReadRoles") || hasRouteOperation("security", "registrationAssignDefaultRole")}
        canAssignDefaultRole={hasRouteOperation("security", "registrationAssignDefaultRole")}
      /></SettingsCard>,
    });
  }
  return <RouteTabs preserveContent tabs={tabs} />;
}

function AuthenticationSecurityView(context: FrontendPageContext) {
  return <div className="authentication-security-workspace">
    <AuthenticationSecurityTabs {...context} />
  </div>;
}

export const authenticationConsoleFrontendModule = {
  ...authenticationConsoleManifest,
  pages: {
    security: context => <AuthenticationSecurityView {...context} />,
  },
} satisfies FrontendModule;

import type { FrontendModule } from "@/platform/modules/types";
import { lazy } from "react";
import { captchaPluginManifest } from "./manifest";

const CaptchaPage = lazy(() => import("./captcha-page").then(({ CaptchaPage }) => ({ default: CaptchaPage })));

export const captchaFrontendModule = {
  ...captchaPluginManifest,
  pages: {
    captcha: context => <CaptchaPage canWrite={context.hasOperation("update")} />,
  },
} satisfies FrontendModule;

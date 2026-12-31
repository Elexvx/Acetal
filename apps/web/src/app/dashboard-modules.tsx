/**
 * 按依赖顺序静态装配全部内置常驻核心模块并初始化页面存储；公共运行时不得反向导入此入口以免形成业务依赖循环。
 * Statically assemble all built-in permanent core modules in dependency order and initialize the page store without reverse imports from the shared runtime.
 */
import { orderModuleGraph } from "@/platform/modules/graph";
import { initializeHostPages } from "@/platform/modules/page-store";
import type { FrontendModule } from "@/platform/modules/types";
import { identityFrontendModule } from "@/features/account/module";
import { platformFrontendModule } from "@/features/platform/module";
import { auditFrontendModule } from "@/features/audit/module";
import { dictionariesFrontendModule } from "@/features/dictionaries/module";
import { filesFrontendModule } from "@/features/files/module";
import { settingsFrontendModule } from "@/features/settings/module";
import { navigationManifest } from "@/features/navigation/manifest";
import { authenticationConsoleFrontendModule } from "@/features/authentication-console/module";
import { directoryFrontendModule } from "@/features/directory/module";
import { navigationFrontendModule as navigationConsoleFrontendModule } from "@/features/navigation-console/module";
import { profileConsoleFrontendModule } from "@/features/profile-console/module";
import { siteConsoleFrontendModule } from "@/features/site-console/module";
import { ledgerFrontendModule } from "@/features/ledger/module";
import { productModules } from "@/product";

const navigationFoundationModule: FrontendModule = {
  ...navigationManifest,
  pages: {},
};

const candidates: readonly FrontendModule[] = [
  identityFrontendModule,
  platformFrontendModule,
  auditFrontendModule,
  dictionariesFrontendModule,
  filesFrontendModule,
  settingsFrontendModule,
  navigationFoundationModule,
  authenticationConsoleFrontendModule,
  directoryFrontendModule,
  navigationConsoleFrontendModule,
  profileConsoleFrontendModule,
  siteConsoleFrontendModule,
  ledgerFrontendModule,
  ...productModules,
];

export const frontendModules = orderModuleGraph(candidates);
initializeHostPages(frontendModules);
export {
  renderFrontendPage,
  frontendRouteOwner,
  registerPluginPages,
  frontendRouteRegistrationKey,
  frontendWorkspaceActions,
  subscribeFrontendWorkspaceActions,
} from "@/platform/modules/page-store";

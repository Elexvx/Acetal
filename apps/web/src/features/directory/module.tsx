import type { FrontendModule } from "@/platform/modules/types";
import { directoryManifest } from "./manifest";
import { lazy } from "react";
import { RouteTabs, type RouteTab } from "@/platform/components/route-tabs";
import { isRolePreviewReadOnly } from "@/platform/api/client";

const OnlineUsersPage = lazy(() => import("./users/online-users-page").then(({ OnlineUsersPage }) => ({ default: OnlineUsersPage })));
const RolesPage = lazy(() => import("./roles/roles-page").then(({ RolesPage }) => ({ default: RolesPage })));
const UsersPage = lazy(() => import("./users/users-page").then(({ UsersPage }) => ({ default: UsersPage })));

function UserManagementTabs({ hasRouteAccess, hasRouteOperation, readOnlyPreview = false }: { hasRouteAccess: (routeId: string) => boolean; hasRouteOperation: (routeId: string, actionId: string) => boolean; readOnlyPreview?: boolean }) {
  const previewReadOnly = readOnlyPreview || isRolePreviewReadOnly();
  const tabs: RouteTab[] = [];
  if (hasRouteAccess("users")) {
    tabs.push({
      key: "users",
      path: "/dashboard/users",
      label: "userList",
      children: <UsersPage
        readOnlyPreview={previewReadOnly}
        canCreate={hasRouteOperation("users", "create")}
        canUpdate={hasRouteOperation("users", "update")}
        canDelete={hasRouteOperation("users", "delete")}
        canResetPassword={hasRouteOperation("users", "resetPassword")}
        canAssignOrganizations={hasRouteOperation("users", "assignOrganizations") && hasRouteAccess("organizations")}
        canAssignRoles={hasRouteOperation("users", "assignRoles")}
        canReadRoles={hasRouteOperation("users", "readRoles") || hasRouteOperation("users", "assignRoles")}
        canExport={hasRouteOperation("users", "export")}
        canImport={hasRouteOperation("users", "import")}
      />,
    });
  }
  if (!previewReadOnly && hasRouteOperation("users", "onlineUsers")) {
    tabs.push({
      key: "online-users",
      path: "/dashboard/users",
      label: "onlineUsers",
      children: <OnlineUsersPage canTerminateSessions={hasRouteOperation("users", "terminateSession")} />,
    });
  }
  return <RouteTabs tabs={tabs} />;
}

export const directoryFrontendModule = {
  ...directoryManifest,
  pages: {
    roles: ({ hasGlobal, hasRouteOperation, hasRouteAccess, authorities, readOnlyPreview }) => <RolesPage
      canCreate={hasRouteOperation("roles", "create")}
      canUpdate={hasRouteOperation("roles", "update")}
      canDelete={hasRouteOperation("roles", "delete")}
      canPreview={hasRouteOperation("roles", "preview")}
      canManagePluginPermissions={hasRouteOperation("modules", "install")}
      authorities={authorities.filter((permission) => hasGlobal(permission))}
      canReadAuthenticationPolicy={hasRouteOperation("roles", "readAuthenticationPolicy")}
      canManageAuthenticationPolicy={hasRouteOperation("roles", "updateAuthenticationPolicy")}
      canReadRegistrationSettings={!readOnlyPreview && hasRouteOperation("security", "registrationAccess")}
      canReadFileQuota={!readOnlyPreview && hasRouteAccess("files-all")}
      readOnlyPreview={readOnlyPreview}
    />,
    users: ({ hasRouteAccess, hasRouteOperation, readOnlyPreview }) => <UserManagementTabs hasRouteAccess={hasRouteAccess} hasRouteOperation={hasRouteOperation} readOnlyPreview={readOnlyPreview} />,
  },
} satisfies FrontendModule;

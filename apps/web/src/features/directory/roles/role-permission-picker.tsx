"use client";

/** 权限目录与树选择的显式授权边界。
 * Explicit grant boundaries for the permission catalog and tree selection.
 */

import { useEffect, useRef, useState } from "react";
import { Button, Card, Input, Select, Space, Tag, Tooltip, Tree, Typography } from "antd";
import type { DataScopeValue } from "./types";
import type { DataNode } from "antd/es/tree";
import { navigationGroups } from "@/platform/shell/routes";
import {
  canEditRolePermission,
  checkedPermissionTreeKeys,
  filterPermissionCatalog,
  isRetiredPermissionGroup,
  missingRequiredPermissions,
  permissionSearchExpansionKeys,
  editableActivePermissionCodes,
  mergePermissionPageRows,
  permissionOperationNodeKey,
  permissionPageNodeKey,
  permissionPageTreeActions,
  permissionTreeNodeCheckable,
  pageAccessPermissionCodes,
  permissionCatalogMap,
  permissionTreeKey,
  updateRoleAuthorities,
  updateAllEditableActiveRoleAuthorities,
  type PermissionCatalogGroup,
  type PermissionCatalogPage,
  type PermissionTreeNodeAction,
} from "./role-permission-model";
import "./role-permission-picker.css";

type PermissionTreeNode = DataNode & { children?: PermissionTreeNode[] };
type PermissionPickerProps = {
  value?: string[];
  onChange?: (value: string[]) => void;
  groups: PermissionCatalogGroup[];
  actorAuthorities: string[];
  canEdit: boolean;
  canManagePluginPermissions: boolean;
  registrationOnly?: boolean;
  roleDataScope?: DataScopeValue;
  authorityScopes?: Record<string, DataScopeValue>;
  onAuthorityScopesChange?: (next: Record<string, DataScopeValue>) => void;
  locale?: string;
  t: (key: string, variables?: Record<string, string | number>) => string;
};

const permissionRootKeys = {
  platform: "permission-root:platform",
  plugin: "permission-root:plugin",
} as const;

function permissionLabel(label: string, code: string, t: PermissionPickerProps["t"]) {
  if (label === "update") return t(code === "platform:modules:update" ? "permissionUpdateModule" : "permissionUpdate");
  return t(label);
}

function permissionGroupTitle(group: PermissionCatalogGroup, t: PermissionPickerProps["t"]) {
  return t(group.title === "settings" ? "systemSettings" : group.title);
}

function pageTitle(page: PermissionCatalogPage, t: PermissionPickerProps["t"]) {
  return t(page.title);
}

function rootTreeKey(scope: "platform" | "plugin") {
  return permissionRootKeys[scope];
}

function navigationGroupTitle(groupId: string | null | undefined, t: PermissionPickerProps["t"]) {
  const group = navigationGroups.find((candidate) => candidate.id === groupId);
  return group ? t(group.label) : t("permissionAccessUnmapped");
}

function orphanNodeKey(group: PermissionCatalogGroup, code: string) {
  return `unmapped:${permissionTreeKey(`${group.source}:${group.id}:${code}`)}`;
}

function disabledReason(
  groups: PermissionCatalogGroup[],
  code: string | undefined,
  canEditItem: boolean,
  registrationOnly: boolean,
  t: PermissionPickerProps["t"],
): string | null {
  if (canEditItem || !code) return null;
  const entry = permissionCatalogMap(groups).get(code);
  if (registrationOnly && entry?.permission.registrationEligible !== true) {
    return t("permissionDisabledRegistrationRole");
  }
  return t("permissionDisabledNotDelegable");
}

export function RolePermissionPicker({
  value = [], onChange, groups, actorAuthorities, canEdit, canManagePluginPermissions, registrationOnly = false, roleDataScope = "SELF", authorityScopes = {}, onAuthorityScopesChange, locale = "zh-CN", t,
}: PermissionPickerProps) {
  const isZh = locale.startsWith("zh");
  const localizedScopeName = (scope: DataScopeValue) => {
    switch (scope) {
      case "SELF": return t("scopeSelf");
      case "ORGANIZATION": return t("scopeOrganization");
      case "SUBTREE": return t("scopeSubtree");
      case "CUSTOM": return isZh ? "指定自定义分组" : "Custom groups";
      case "ALL": return t("scopeAll");
      default: return scope;
    }
  };
  const scopeOverrideOptions = [
    { value: "__INHERIT__", label: isZh ? `继承默认（${localizedScopeName(roleDataScope)}）` : `Inherit (${localizedScopeName(roleDataScope)})` },
    { value: "SELF", label: t("scopeSelf") },
    { value: "ORGANIZATION", label: t("scopeOrganization") },
    { value: "SUBTREE", label: t("scopeSubtree") },
    { value: "CUSTOM", label: isZh ? "指定自定义分组" : "Custom groups" },
    { value: "ALL", label: t("scopeAll") },
  ];
  const renderScopeSelector = (code: string, isScoped: boolean) => {
    if (!isScoped || !value.includes(code) || registrationOnly || !onAuthorityScopesChange) return null;
    const current: DataScopeValue | "__INHERIT__" = authorityScopes[code] ?? "__INHERIT__";
    return (
      <span className="role-permission-picker__scope-select" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
        <Select<DataScopeValue | "__INHERIT__">
          size="small"
          variant="filled"
          disabled={!canEdit}
          value={current}
          aria-label={`scope-override-${code}`}
          popupMatchSelectWidth={false}
          style={{ minWidth: 136 }}
          options={scopeOverrideOptions as Array<{ value: DataScopeValue | "__INHERIT__"; label: string }>}
          onChange={(selectedValue) => {
            const next = { ...authorityScopes };
            if (selectedValue === "__INHERIT__" || selectedValue === roleDataScope) {
              delete next[code];
            } else {
              next[code] = selectedValue as DataScopeValue;
            }
            onAuthorityScopesChange(next);
          }}
        />
      </span>
    );
  };
  const [search, setSearch] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const initializedExpandedKeys = useRef(false);
  const activeGroups = groups.filter((group) => !isRetiredPermissionGroup(group));
  const permissionMap = permissionCatalogMap(activeGroups);
  const searchResults = filterPermissionCatalog(activeGroups, search, {
    group: (group) => permissionGroupTitle(group, t),
    page: (page) => `${pageTitle(page, t)} ${navigationGroupTitle(page.navigationGroup, t)}`,
    permission: (permission) => permissionLabel(permission.label, permission.code, t),
  });
  const searchText = search.trim().toLocaleLowerCase();
  const navigationOrder = new Map<string, number>(navigationGroups.map((group, index) => [group.id, index]));
  const nodeActions = new Map<string, PermissionTreeNodeAction>();
  const allPages = mergePermissionPageRows(activeGroups.flatMap((group) => group.pages.map((page) => ({
    group,
    page,
    operations: (page.operationPermissions ?? []).map((code) => permissionMap.get(code)?.permission ?? { code, label: code }),
  }))));
  const treeData: PermissionTreeNode[] = [];

  const describeMissingRequires = (code: string) => {
    const missing = missingRequiredPermissions(activeGroups, code, value);
    if (missing.length === 0) return null;
    const names = missing.map((reqCode) => {
      const target = permissionMap.get(reqCode);
      return target ? `${permissionLabel(target.permission.label, reqCode, t)} (${reqCode})` : reqCode;
    }).join(", ");
    return t("permissionMissingRequires", { permissions: names });
  };

  for (const scope of ["platform", "plugin"] as const) {
    const scopeResults = searchResults.filter(({ group }) => group.source === scope);
    const pageRows = mergePermissionPageRows(scopeResults.flatMap(({ group, pages }) => pages.map(({ page, operations }) => ({ group, page, operations }))));
    const navigationDomains = [...new Set(pageRows.map(({ page }) => page.navigationGroup ?? ""))]
      .sort((left, right) => (navigationOrder.get(left) ?? Number.MAX_SAFE_INTEGER) - (navigationOrder.get(right) ?? Number.MAX_SAFE_INTEGER)
        || left.localeCompare(right));
    const domainNodes: PermissionTreeNode[] = navigationDomains.flatMap((navigationGroup) => {
      const domainRows = pageRows.filter(({ page }) => (page.navigationGroup ?? "") === navigationGroup);
      const pages = [...domainRows].sort((left, right) => (left.page.navigationOrder ?? Number.MAX_SAFE_INTEGER) - (right.page.navigationOrder ?? Number.MAX_SAFE_INTEGER)
        || left.page.path.localeCompare(right.page.path));
      const pageNodes = pages.map(({ group, page, operations }) => {
        const key = permissionPageNodeKey(group, page);
        const accessCode = pageAccessPermissionCodes(page)[0];
        const mappedPage = page.mappingStatus !== "UNASSIGNED" && !!accessCode;
        for (const [actionKey, action] of permissionPageTreeActions(group, page, operations.map(({ code }) => code))) {
          nodeActions.set(actionKey, action);
        }
        const canEditAccess = mappedPage && canEdit && canEditRolePermission(
          groups,
          accessCode,
          value,
          actorAuthorities,
          canManagePluginPermissions,
          !value.includes(accessCode),
          registrationOnly,
        );
        const pageDisabledReason = disabledReason(groups, accessCode, canEditAccess, registrationOnly, t);

        const operationNodes: PermissionTreeNode[] = operations.map(({ code, label }) => {
          const operationKey = permissionOperationNodeKey(group, page, code);
          const canEditOperation = canEdit && canEditRolePermission(groups, code, value, actorAuthorities, canManagePluginPermissions, !value.includes(code), registrationOnly);
          const pageAccessGranted = !!accessCode && value.includes(accessCode);
          const actionUnavailable = value.includes(code) && !pageAccessGranted;
          const missingRequiresNotice = value.includes(code) ? describeMissingRequires(code) : null;
          const opDisabledReason = disabledReason(groups, code, canEditOperation, registrationOnly, t);
          return {
            key: operationKey,
            checkable: permissionTreeNodeCheckable("operation"),
            disableCheckbox: !canEditOperation,
            title: <Tooltip title={<Space direction="vertical" size={0} className="role-permission-picker__tooltip">
              <span>{code}</span>
              {opDisabledReason && <span>{opDisabledReason}</span>}
              {actionUnavailable && <span>{t("permissionActionUnavailable")}</span>}
              {missingRequiresNotice && <span>{missingRequiresNotice}</span>}
              {code === "platform:mfa:management-reset" && <span>{t("permissionMfaResetScope")}</span>}
            </Space>}>
              <span className="role-permission-picker__operation-row">
                <span className="role-permission-picker__operation" data-permission-code={code} data-permission-operation="true">
                  {permissionLabel(label, code, t)}
                </span>
                {renderScopeSelector(code, page.operationScopes?.[code] === "scoped")}
                {actionUnavailable && <Typography.Text type="warning" className="role-permission-picker__unavailable" data-permission-unavailable="true">
                  {t("permissionActionUnavailable")}
                </Typography.Text>}
                {!actionUnavailable && missingRequiresNotice && <Typography.Text type="warning" className="role-permission-picker__unavailable" data-permission-missing-requires="true">
                  {missingRequiresNotice}
                </Typography.Text>}
              </span>
            </Tooltip>,
          };
        });

        return {
          key,
          checkable: permissionTreeNodeCheckable("page", mappedPage),
          disableCheckbox: !canEditAccess,
          title: <Tooltip title={<Space direction="vertical" size={0} className="role-permission-picker__tooltip">
            <span>{page.path}</span>
            {accessCode && <span>{accessCode}</span>}
            {pageDisabledReason && <span>{pageDisabledReason}</span>}
          </Space>}>
            <span
              className="role-permission-picker__page-title"
              data-permission-page={page.path}
              data-permission-access-code={mappedPage ? accessCode : undefined}
            >
              <span>{pageTitle(page, t)}</span>
              {mappedPage && accessCode && renderScopeSelector(accessCode, page.accessScope === "scoped")}
              {!mappedPage && <Tag>{t("permissionAccessUnmapped")}</Tag>}
            </span>
          </Tooltip>,
          children: operationNodes.length > 0 ? operationNodes : undefined,
        };
      });

      const domainKey = `domain:${scope}:${permissionTreeKey(navigationGroup || "unassigned")}`;
      return [{
        key: domainKey,
        checkable: permissionTreeNodeCheckable("group"),
        title: <span className="role-permission-picker__domain" data-permission-navigation-group={navigationGroup || "unassigned"}>
          {navigationGroupTitle(navigationGroup, t)}
        </span>,
        children: pageNodes,
      }];
    });

    const unmappedGroups = scopeResults.flatMap(({ group, unmappedPermissions }) => unmappedPermissions.length > 0
      ? [{ group, permissions: unmappedPermissions }]
      : []);
    const unmappedNodes: PermissionTreeNode[] = unmappedGroups.map(({ group, permissions: groupPermissions }) => ({
      key: `unmapped-domain:${permissionTreeKey(`${group.source}:${group.id}`)}`,
      checkable: permissionTreeNodeCheckable("group"),
      title: <span className="role-permission-picker__domain">{permissionGroupTitle(group, t)}</span>,
      children: groupPermissions.map(({ code, label }) => {
        const key = orphanNodeKey(group, code);
        const canEditPermission = canEdit && canEditRolePermission(groups, code, value, actorAuthorities, canManagePluginPermissions, !value.includes(code), registrationOnly);
        const unmappedDisabledReason = disabledReason(groups, code, canEditPermission, registrationOnly, t);
        nodeActions.set(key, { codes: [code] });
        return {
          key,
          checkable: permissionTreeNodeCheckable("unmapped-permission"),
          disableCheckbox: !canEditPermission,
          title: <Tooltip title={<Space direction="vertical" size={0} className="role-permission-picker__tooltip">
            <span>{code}</span>
            {unmappedDisabledReason && <span>{unmappedDisabledReason}</span>}
          </Space>}>
            <span className="role-permission-picker__operation" data-permission-code={code}>
              {permissionLabel(label, code, t)}
            </span>
          </Tooltip>,
        };
      }),
    }));

    const hasNodes = domainNodes.length > 0 || unmappedNodes.length > 0;
    if (!hasNodes) continue;
    treeData.push({
      key: rootTreeKey(scope),
      checkable: permissionTreeNodeCheckable("root"),
      title: <span className="role-permission-picker__root" data-permission-scope={scope}>{t(scope === "platform" ? "permissionPlatformRoot" : "permissionPluginRoot")}</span>,
      children: [
        ...domainNodes,
        ...(unmappedNodes.length > 0 ? [{
          key: `unmapped-root:${scope}`,
          checkable: permissionTreeNodeCheckable("group"),
          title: <span className="role-permission-picker__domain">{t("permissionUnmappedPermissions")}</span>,
          children: unmappedNodes,
        }] : []),
      ],
    });
  }

  const groupSignature = allPages.map(({ group, page }) => `${group.source}:${page.path}:${page.navigationGroup ?? ""}`).join("\u001f")
    + activeGroups.map((group) => `${group.source}:${group.id}:${group.permissions.map(({ code }) => code).join("|")}`).join("\u001e");
  useEffect(() => {
    if (initializedExpandedKeys.current || activeGroups.length === 0) return;
    const roots = treeData.map((node) => String(node.key));
    const domains = treeData.flatMap((root) => (root.children ?? []).map((child) => String(child.key)));
    setExpandedKeys([...new Set([...roots, ...domains])]);
    initializedExpandedKeys.current = true;
  }, [groupSignature]);

  // 按完整展开键触发，避免新数组循环更新或漏掉导航组变化。
  // Depend on complete expansion keys to avoid array-driven loops and missed navigation-group changes.
  const searchExpansionKey = JSON.stringify(permissionSearchExpansionKeys(searchResults));
  useEffect(() => {
    if (!searchText) return;
    const keys: string[] = JSON.parse(searchExpansionKey);
    setExpandedKeys((current) => [...new Set([...current, ...keys])]);
  }, [searchText, searchExpansionKey]);

  const checkedKeys = checkedPermissionTreeKeys(nodeActions, value);
  const disabledTree = !canEdit;
  const bulkCodes = editableActivePermissionCodes(groups, actorAuthorities, canManagePluginPermissions, registrationOnly);
  const bulkAllSelected = bulkCodes.length > 0 && bulkCodes.every((code) => value.includes(code));
  const bulkClearHasChanges = bulkCodes.some((code) => value.includes(code));

  const updateBulk = (selected: boolean) => {
    const next = updateAllEditableActiveRoleAuthorities(
      value,
      groups,
      actorAuthorities,
      selected,
      canManagePluginPermissions,
      registrationOnly,
    );
    onChange?.(next);
  };

  return <Card size="small" className="role-permission-picker" styles={{ body: { padding: 12 } }}>
    <Space wrap className="role-permission-picker__bulk-actions">
      <Button size="small" disabled={disabledTree || bulkCodes.length === 0 || bulkAllSelected} onClick={() => updateBulk(true)}>{t("permissionSelectAllActive")}</Button>
      <Button size="small" disabled={disabledTree || bulkCodes.length === 0 || !bulkClearHasChanges} onClick={() => updateBulk(false)}>{t("permissionClearActive")}</Button>
    </Space>
    <Typography.Text type="secondary" className="role-permission-picker__bulk-hint">{t("permissionBulkScopeHint")}</Typography.Text>
    <Input
      allowClear
      size="small"
      aria-label={t("permissionSearch")}
      data-permission-search="true"
      placeholder={t("permissionSearch")}
      value={search}
      onChange={(event) => setSearch(event.target.value)}
    />
    <Typography.Text type="secondary" className="role-permission-picker__hint">{t("permissionPageTreeSearchHint")}</Typography.Text>
    {treeData.length > 0 ? <Tree
      aria-label={t("permissions")}
      checkable
      checkStrictly
      blockNode
      selectable={false}
      className="role-permission-tree"
      expandedKeys={expandedKeys}
      checkedKeys={{ checked: checkedKeys, halfChecked: [] }}
      treeData={treeData}
      style={{ width: "100%", minWidth: 0, overflowX: "hidden" }}
      onExpand={(keys) => setExpandedKeys(keys.map(String))}
      onCheck={(_, info) => {
        const action = nodeActions.get(String(info.node.key));
        if (!action || disabledTree) return;
        const checked = info.checked;
        const next = updateRoleAuthorities(value, checked
          ? { add: action.codes }
          : { remove: action.codes }, groups, actorAuthorities, canManagePluginPermissions, registrationOnly);
        onChange?.(next);
      }}
    /> : <Typography.Text type="secondary" className="role-permission-picker__empty">{t("permissionNoMatches")}</Typography.Text>}
  </Card>;
}

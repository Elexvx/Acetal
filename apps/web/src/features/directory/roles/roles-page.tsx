"use client";
import { useEffect, useRef, useState } from "react";
import { PlatformForm as Form } from "@/platform/components/platform-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Input, InputNumber, Spin, Switch, Tag, Select, Space, Typography } from "antd";
import { TableActions } from "@/platform/components/table-actions";
import { api, isRolePreviewReadOnly, mutate } from "@/platform/api/client";
import { useCrudDrawer } from "@/platform/forms/use-crud-drawer";
import { saveRecord, pageAfterRemoval } from "@/platform/api/records";
import { ResourceTable } from "@/platform/components/resource-table";
import type { PageResult } from "@/platform/api/pagination";
import { DeleteAction } from "@/platform/components/delete-action";
import { FormDrawer } from "@/platform/components/form-drawer";
import { usePreferences } from "@/platform/providers";
import type { MessageKey } from "@/platform/i18n/messages";
import { useListRequest } from "@/platform/routing/use-list-request";
import { FeedbackBubble } from "@/platform/components/feedback-bubble";
import type { CurrentUser } from "@/platform/auth/api-types";

import { roleErrorKeys } from "./role-errors";
const roleErrorAliases = { duplicateRecord: "duplicateRole" } as const satisfies Readonly<Record<string, MessageKey>>;
import { QueryFailure } from "@/platform/components/query-failure";
import { listRequestParams } from "@/platform/api/pagination";
import { useCenteredModalConfirm } from "@/platform/components/use-centered-modal-confirm";
import { RoleAuthenticationEditor } from "./role-authentication-editor";
import { RolePermissionPicker } from "./role-permission-picker";
import { activePermissionCodes, roleContainsUndelegableActiveGrant, type PermissionCatalogGroup } from "./role-permission-model";
import { formatQuotaLimitBytes, formatQuotaLimitCount } from "@/platform/i18n/format";

import type { DataScopeValue, Role } from "./types";

const GIB = 1024 ** 3;
const MAX_SAFE_QUOTA = Number.MAX_SAFE_INTEGER;
const DATA_SCOPE_RANK: Record<string, number> = { SELF: 0, ORGANIZATION: 1, CUSTOM: 2, SUBTREE: 2, ALL: 3 };

type OrgOption = { id: string; code: string; name: string; kind?: string; enabled: boolean };

export function RolesPage({ canCreate, canUpdate, canDelete, canPreview = false, canManagePluginPermissions = false, authorities, canManageAuthenticationPolicy = false, canReadAuthenticationPolicy = false, canReadRegistrationSettings = false, canReadFileQuota = false, readOnlyPreview = false }: { canCreate: boolean; canUpdate: boolean; canDelete: boolean; canPreview?: boolean; canManagePluginPermissions?: boolean; authorities: string[]; canManageAuthenticationPolicy?: boolean; canReadAuthenticationPolicy?: boolean; canReadRegistrationSettings?: boolean; canReadFileQuota?: boolean; readOnlyPreview?: boolean }) {
  const previewReadOnly = readOnlyPreview || isRolePreviewReadOnly();
  const effectiveCanCreate = canCreate && !previewReadOnly;
  const effectiveCanUpdate = canUpdate && !previewReadOnly;
  const effectiveCanDelete = canDelete && !previewReadOnly;
  const effectiveCanPreview = canPreview && !previewReadOnly;
  const effectiveCanManageAuthenticationPolicy = canManageAuthenticationPolicy && !previewReadOnly;
  const effectiveCanReadAuthenticationPolicy = (canReadAuthenticationPolicy || canManageAuthenticationPolicy) && !previewReadOnly;
  const effectiveCanReadRegistrationSettings = canReadRegistrationSettings && !previewReadOnly;
  const { t, locale } = usePreferences();
  const isZh = locale.startsWith("zh");
  const confirm = useCenteredModalConfirm();
  const client = useQueryClient();
  const [request, setRequest] = useListRequest();
  const { selected, setSelected, pending, error, close, saved, run } = useCrudDrawer<string>({ errorKeys: roleErrorKeys, errorAliases: roleErrorAliases });
  const [authorityScopesDraft, setAuthorityScopesDraft] = useState<Record<string, DataScopeValue>>({});
  const [roleScopeDraft, setRoleScopeDraft] = useState<DataScopeValue>("SELF");
  const previousPreviewReadOnly = useRef(previewReadOnly);
  useEffect(() => {
    const enteringPreview = previewReadOnly && !previousPreviewReadOnly.current;
    previousPreviewReadOnly.current = previewReadOnly;
    if (enteringPreview && selected !== undefined) close();
  }, [previewReadOnly, selected, close]);
  const session = client.getQueryData<CurrentUser>(["session"]);
  const organizationsModuleActive = (session?.enabledModules ?? []).includes("organizations");
  const filesModuleActive = (session?.enabledModules ?? []).some(id => id === "personal-files" || id === "file-console");
  const query = useQuery({ queryKey: ["roles", request], queryFn: ({ signal }) => api<PageResult<Role>>(`/platform/roles?${listRequestParams(request)}`, { signal }) });
  const detail = useQuery({ queryKey: ["role", selected], enabled: typeof selected === "string", queryFn: ({ signal }) => api<Role>(`/platform/roles/${selected}`, { signal }), staleTime: 0 });
  const permissionCatalog = useQuery({ queryKey: ["permission-catalog"], enabled: selected !== undefined, queryFn: ({ signal }) => api<PermissionCatalogGroup[]>("/platform/permission-catalog", { signal }), staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000 });
  const usesCustomScope = roleScopeDraft === "CUSTOM" || Object.values(authorityScopesDraft).includes("CUSTOM");
  const orgsQuery = useQuery({
    queryKey: ["organizations", "custom-role-options"],
    enabled: selected !== undefined && organizationsModuleActive && usesCustomScope,
    queryFn: async ({ signal }) => {
      try {
        const res = await api<PageResult<OrgOption>>("/platform/organizations?page=1&pageSize=200", { signal });
        return res.items ?? [];
      } catch {
        return [];
      }
    },
  });
  useEffect(() => {
    if (selected === null) {
      setAuthorityScopesDraft({});
      setRoleScopeDraft("SELF");
    } else if (detail.data) {
      setAuthorityScopesDraft(detail.data.authorityScopes ?? {});
      setRoleScopeDraft(detail.data.dataScope ?? "SELF");
    }
  }, [selected, detail.data]);
  const registrationOnly = !!detail.data?.defaultRegistrationRole;
  const delegationLocked = !!detail.data && !!permissionCatalog.data && roleContainsUndelegableActiveGrant(permissionCatalog.data, detail.data.authorities);
  const editableRole = (!!selected ? effectiveCanUpdate : effectiveCanCreate) && !delegationLocked;

  const allScopeOptions: { value: DataScopeValue; label: string }[] = [
    { value: "SELF", label: t("scopeSelf") },
    { value: "ORGANIZATION", label: t("scopeOrganization") },
    { value: "SUBTREE", label: t("scopeSubtree") },
    { value: "CUSTOM", label: isZh ? "指定自定义分组" : "Custom groups" },
    { value: "ALL", label: t("scopeAll") },
  ];
  const scopeOptions = organizationsModuleActive
    ? allScopeOptions
    : allScopeOptions.filter(option => option.value === "SELF" || option.value === "ALL" || option.value === roleScopeDraft);

  return <>
    <ResourceTable<Role> result={query.data} loading={query.isFetching} error={query.error} request={request} onChange={setRequest} onRetry={() => void query.refetch()}
      actions={(effectiveCanPreview || effectiveCanReadRegistrationSettings || effectiveCanCreate) && <Space>
        {effectiveCanPreview && <Button href="/dashboard/account-role-preview">{t("rolePreview")}</Button>}
        {effectiveCanReadRegistrationSettings && <Button href="/dashboard/security#tab=registration">{t("registrationSettingsTitle")}</Button>}
        {effectiveCanCreate && <Button type="primary" onClick={() => setSelected(null)}>{t("createRole")}</Button>}
      </Space>}
      columns={[{ title: t("roleCode"), dataIndex: "code", search: true }, { title: t("name"), dataIndex: "name", search: true, render: (_, role) => <Space wrap><Typography.Text>{role.name}</Typography.Text>{role.defaultRegistrationRole && <Tag color="processing">{t("registrationDefaultRole")}</Tag>}</Space> }, ...(filesModuleActive ? [{ title: t("roleMemberStorageLimit"), dataIndex: "fileQuotaBytesLimit" as const, search: false as const, render: (_: unknown, r: Role) => formatQuotaLimitBytes(r.fileQuotaBytesLimit, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") }) }, { title: t("roleMemberFileCountLimit"), dataIndex: "fileQuotaFilesLimit" as const, search: false as const, render: (_: unknown, r: Role) => formatQuotaLimitCount(r.fileQuotaFilesLimit, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") }) }] : []), { title: t("status"), dataIndex: "enabled", search: true, valueEnum: { true: { text: t("enabled") }, false: { text: t("disabled") } }, render: (_, r) => <Tag color={r.enabled ? "success" : "default"}>{t(r.enabled ? "enabled" : "disabled")}</Tag> },
        { title: t("actions"), key: "actions", search: false, render: (_, r) => <TableActions><Button type="link" onClick={() => setSelected(r.id)}>{t(effectiveCanUpdate ? "edit" : "roleDetails")}</Button>{effectiveCanDelete && <DeleteAction confirmKey="roles.delete" name={r.name} onDelete={async () => {
          await mutate(`/platform/roles/${r.id}?version=${r.version}`, "DELETE", {});
          setRequest(pageAfterRemoval(request, query.data?.items.length));
          await client.invalidateQueries({ queryKey: ["roles"] }); client.removeQueries({ queryKey: ["role", r.id] });
        }} />}</TableActions> }]} />
    <FormDrawer open={selected !== undefined} title={t(selected ? (effectiveCanUpdate ? "edit" : "roleDetails") : "createRole")} pending={pending} size={800} submitDisabled={!editableRole || !permissionCatalog.data || (!!selected && (!detail.data || detail.isFetching))} formId="role-editor" onClose={close}>
      <FeedbackBubble id="role-editor-error" content={error ? t(error) : undefined} />
      {permissionCatalog.error || (selected && detail.error) ? <QueryFailure title={t("unavailable")} pending={permissionCatalog.isFetching || !!(selected && detail.isFetching)} onRetry={() => { void permissionCatalog.refetch(); void detail.refetch(); }} /> : permissionCatalog.isPending || (selected && (detail.isPending || detail.isFetching)) ? <Spin /> :
      <Form key={selected ?? "create"} clearOnDestroy name="role-editor" id="role-editor" layout="vertical" disabled={!editableRole || pending} initialValues={selected ? roleFormValues(detail.data) : { enabled: true, authorities: [], customOrganizationIds: [], dataScope: "SELF", fileQuotaStorageGiB: null, fileQuotaFilesLimit: null }} onValuesChange={(changed) => {
        if (changed.dataScope) setRoleScopeDraft(changed.dataScope as DataScopeValue);
      }} onFinish={values => run(async () => {
        const { fileQuotaStorageGiB, fileQuotaFilesLimit, ...roleValues } = values;
        const currentRole = detail.data;
        const fileQuotaBytesLimit = filesModuleActive
          ? (fileQuotaStorageGiB == null ? null : Math.round(fileQuotaStorageGiB * GIB))
          : (currentRole?.fileQuotaBytesLimit ?? null);
        const resolvedFilesLimit = filesModuleActive
          ? (fileQuotaFilesLimit ?? null)
          : (currentRole?.fileQuotaFilesLimit ?? null);
        const quotaPolicyChanged = filesModuleActive && !!selected && !!currentRole && (
          currentRole.fileQuotaBytesLimit !== fileQuotaBytesLimit
          || currentRole.fileQuotaFilesLimit !== resolvedFilesLimit
          || currentRole.enabled !== roleValues.enabled
        );
        if (quotaPolicyChanged && currentRole) {
          const changes = [
            currentRole.fileQuotaBytesLimit !== fileQuotaBytesLimit && `${t("roleMemberStorageLimit")}: ${formatQuotaLimitBytes(currentRole.fileQuotaBytesLimit, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") })} → ${formatQuotaLimitBytes(fileQuotaBytesLimit, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") })}`,
            currentRole.fileQuotaFilesLimit !== (fileQuotaFilesLimit ?? null) && `${t("roleMemberFileCountLimit")}: ${formatQuotaLimitCount(currentRole.fileQuotaFilesLimit, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") })} → ${formatQuotaLimitCount(fileQuotaFilesLimit ?? null, locale, { unlimited: t("roleQuotaUnlimited"), inherited: t("roleQuotaInherit") })}`,
            currentRole.enabled !== roleValues.enabled && `${t("status")}: ${t(currentRole.enabled ? "enabled" : "disabled")} → ${t(roleValues.enabled ? "enabled" : "disabled")}`,
          ].filter(Boolean);
          const confirmed = await new Promise<boolean>(resolve => confirm({
            title: t("fileQuotaAllocation"),
            content: <div className="flex flex-col gap-2"><Typography.Paragraph>{t("roleQuotaImpactHint")}</Typography.Paragraph>{changes.map((change, index) => <Typography.Paragraph key={index} className="mb-0">{change}</Typography.Paragraph>)}</div>,
            okText: t("confirm"), cancelText: t("cancel"),
            onOk: () => resolve(true), onCancel: () => resolve(false),
          }));
          if (!confirmed) return false;
        }
        const rawAuthorities = [...new Set<string>(roleValues.authorities ?? [])];
        const reenabled = !!currentRole && !currentRole.enabled && roleValues.enabled === true;
        const scopeWidened = !!currentRole
          && (DATA_SCOPE_RANK[roleValues.dataScope ?? currentRole.dataScope] ?? 0) > (DATA_SCOPE_RANK[currentRole.dataScope] ?? 0);
        const activeCodes = activePermissionCodes(permissionCatalog.data ?? []);
        const submittedAuthorities = (reenabled || scopeWidened)
          ? rawAuthorities.filter((code) => activeCodes.has(code))
          : rawAuthorities;
        const cleanedOverrides: Record<string, DataScopeValue> = {};
        for (const code of submittedAuthorities) {
          const ov = authorityScopesDraft[code];
          if (ov && ov !== (roleValues.dataScope ?? "SELF")) {
            cleanedOverrides[code] = ov;
          }
        }
        await saveRecord("/platform/roles", selected, {
          ...roleValues,
          authorities: submittedAuthorities,
          authorityScopes: cleanedOverrides,
          customOrganizationIds: roleValues.customOrganizationIds ?? [],
          fileQuotaBytesLimit,
          fileQuotaFilesLimit: resolvedFilesLimit,
          version: detail.data?.version,
        });
        saved(); await Promise.all([
          client.invalidateQueries({ queryKey: ["roles"] }),
          client.invalidateQueries({ queryKey: ["session"] }),
          client.invalidateQueries({ queryKey: ["user-file-quota-preview"] }),
          client.invalidateQueries({ queryKey: ["files", "usage"] }),
        ]);
      })}>
        {detail.data?.defaultRegistrationRole && <Alert className="mb-4" type="info" showIcon title={t("registrationDefaultRole")} description={t("registrationRoleInUse")} />}
        {delegationLocked && <Alert className="mb-4" type="warning" showIcon title={t("roleContainsUndelegablePermissions")} />}
        <Form.Item name="code" label={t("roleCode")} rules={[{ required: true, message: t("fieldRequired") }, { pattern: /^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,99}$/, message: t("invalidCodeFormat") }]}><Input disabled={!!selected || !editableRole} maxLength={100} /></Form.Item>
        <Form.Item name="name" label={t("name")} rules={[{ required: true, whitespace: true, message: t("nameRequired") }, { max: 200, message: t("nameTooLong") }]}><Input maxLength={200} /></Form.Item>
        <Form.Item name="enabled" label={t("status")} valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="dataScope" label={t("dataScope")} extra={!organizationsModuleActive && roleScopeDraft !== "SELF" && roleScopeDraft !== "ALL"
          ? (isZh ? "当前组织架构插件已停用，所有分组数据范围在运行时自动故障关闭收缩为“仅本人”；重新启用组织插件后自动恢复分组共享。" : "Organizations module is currently disabled; group scopes automatically contract to SELF until re-enabled.")
          : t("dataScopeHint")}>
          <Select options={scopeOptions} getPopupContainer={trigger => trigger.parentElement ?? document.body} />
        </Form.Item>
        {usesCustomScope && (
          <Form.Item
            name="customOrganizationIds"
            label={isZh ? "授权访问的自定义部门 / 虚拟项目组" : "Authorized custom departments / virtual teams"}
            extra={organizationsModuleActive
              ? (isZh ? "可绑定多个实体部门或跨部门虚拟项目组（如财富部、投研专项组）。" : "Bind one or more departments or cross-functional virtual teams.")
              : (isZh ? "启用组织架构模块后即可选择分组。" : "Enable the organizations module to pick groups.")}
          >
            <Select
              mode="multiple"
              allowClear
              disabled={!organizationsModuleActive || !editableRole}
              options={(orgsQuery.data ?? []).map(org => ({
                value: org.id,
                label: `${org.name} (${org.code})${org.kind === "TEAM" ? (isZh ? " · 虚拟项目组" : " · Team") : ""}`,
              }))}
            />
          </Form.Item>
        )}
        {filesModuleActive && <Card size="small" title={t("fileQuotaAllocation")} extra={canReadFileQuota && <Button type="link" size="small" href="/dashboard/files-all#tab=file-quota">{t("fileQuotaDefaultSettings")}</Button>} className="mb-4">
          <Form.Item name="fileQuotaStorageGiB" label={t("roleMemberStorageLimit")} extra={t("roleStorageQuotaHint")} rules={[{ type: "number", min: 0, max: MAX_SAFE_QUOTA / GIB, message: t("invalidFileQuota") }]}>
            <InputNumber min={0} max={MAX_SAFE_QUOTA / GIB} precision={3} step={0.25} suffix="GiB" style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="fileQuotaFilesLimit" label={t("roleMemberFileCountLimit")} extra={t("roleFileCountQuotaHint")} rules={[{ type: "integer", min: 0, max: MAX_SAFE_QUOTA, message: t("invalidFileQuota") }]}>
            <InputNumber min={0} max={MAX_SAFE_QUOTA} precision={0} style={{ width: "100%" }} />
          </Form.Item>
        </Card>}
        <Form.Item name="authorities" label={t("permissions")} extra={t("permissionPageTreeHint")}>
          <RolePermissionPicker
            groups={permissionCatalog.data ?? []}
            actorAuthorities={authorities}
            canEdit={editableRole}
            canManagePluginPermissions={canManagePluginPermissions}
            registrationOnly={registrationOnly}
            roleDataScope={roleScopeDraft}
            authorityScopes={authorityScopesDraft}
            onAuthorityScopesChange={setAuthorityScopesDraft}
            locale={locale}
            t={t}
          />
        </Form.Item>
      </Form>}
      {selected && detail.data && effectiveCanReadAuthenticationPolicy && <RoleAuthenticationEditor role={detail.data} canWrite={effectiveCanManageAuthenticationPolicy} />}
    </FormDrawer>
  </>;
}

function roleFormValues(role: Role | undefined) {
  return role
    ? {
        ...role,
        customOrganizationIds: role.customOrganizationIds ?? [],
        fileQuotaStorageGiB: role.fileQuotaBytesLimit === null ? null : role.fileQuotaBytesLimit / GIB,
        fileQuotaFilesLimit: role.fileQuotaFilesLimit,
      }
    : undefined;
}

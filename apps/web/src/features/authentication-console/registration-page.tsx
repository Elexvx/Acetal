/** 编辑注册策略及授权范围内的默认角色。
 * Edit registration policy and permitted default-role assignments. */
"use client";

import { useEffect, useRef, useState } from "react";
import { useSettingsDraft } from "@/platform/forms/use-settings-draft";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Checkbox, Select, Space, Spin, Switch, Tag, Typography } from "antd";
import { api, mutate } from "@/platform/api/client";
import { listRequestParams, type PageResult } from "@/platform/api/pagination";
import { AsyncButton } from "@/platform/components/async-button";
import { FeedbackBubble } from "@/platform/components/feedback-bubble";
import { QueryFailure } from "@/platform/components/query-failure";
import { PlatformForm as Form } from "@/platform/components/platform-form";
import { SettingsEnabledControls } from "@/platform/components/settings-enabled-controls";
import { useSubmitAction } from "@/platform/forms/use-submit-action";
import type { MessageKey } from "@/platform/i18n/messages";
import { usePreferences } from "@/platform/providers";
import "./authentication-settings-panels.css";
import "./registration-page.css";

type RegistrationReadiness = {
  emailAvailable: boolean;
  smsAvailable: boolean;
  phoneRecoverySupported: boolean;
  agreementsAvailable: boolean;
  defaultRoleEligible: boolean;
  maintenance: boolean;
  captchaAvailable: boolean;
};

type RegistrationChannel = "EMAIL" | "SMS";

type RegistrationSettings = {
  version: number;
  enabled: boolean;
  channels: RegistrationChannel[];
  installedChannels?: RegistrationChannel[];
  defaultRoleId: string | null;
  readiness: RegistrationReadiness;
};

type RegistrationRoleCandidate = {
  id: string;
  code: string;
  name: string;
  version: number;
  eligible: boolean;
  reason: string | null;
};

type RegistrationSettingsForm = {
  enabled: boolean;
  channels: RegistrationChannel[];
  defaultRoleId: string | null;
};

const settingsErrors = [
  "staleRecord", "invalidRegistrationPolicy", "registrationRoleIneligibleError",
  "phoneRecoveryUnavailable", "registrationChannelUnavailable", "forbidden", "unavailable",
] as const satisfies readonly MessageKey[];

const roleReasonKeys: Record<string, MessageKey> = {
  registrationRoleDisabled: "registrationRoleDisabled",
  registrationRoleAdministrator: "registrationRoleAdministrator",
  registrationRoleScopeNotAllowed: "registrationRoleScopeNotAllowed",
  registrationRolePermissionsNotAllowed: "registrationRolePermissionsNotAllowed",
};

export function RegistrationPage({
  canWrite,
  canReadRoles,
  canAssignDefaultRole = false,
}: {
  canWrite: boolean;
  canReadRoles: boolean;
  canAssignDefaultRole?: boolean;
}) {
  const { t } = usePreferences();
  const client = useQueryClient();
  const [form] = Form.useForm<RegistrationSettingsForm>();
  const [roleSearch, setRoleSearch] = useState("");
  const [saved, setSaved] = useState(false);
  const knownRolesRef = useRef<Map<string, RegistrationRoleCandidate>>(new Map());

  const query = useQuery({
    queryKey: ["settings", "registration"],
    queryFn: ({ signal }) => api<RegistrationSettings>("/platform/settings/registration", { signal }),
  });
  const roles = useInfiniteQuery({
    queryKey: ["settings", "registration", "roles", roleSearch],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => api<PageResult<RegistrationRoleCandidate>>(
      `/platform/settings/registration/roles?${listRequestParams({ page: pageParam, pageSize: 20, search: roleSearch })}`,
      { signal },
    ),
    getNextPageParam: page => (page.page * page.pageSize < page.total ? page.page + 1 : undefined),
    enabled: canReadRoles,
  });
  const action = useSubmitAction({
    errorKeys: settingsErrors,
    onError: async key => { if (key === "staleRecord") await query.refetch(); },
  });
  const enabled = Form.useWatch("enabled", form);
  const channels = Form.useWatch("channels", form) ?? [];
  const selectedRoleId = Form.useWatch("defaultRoleId", form);

  const { snapshot, revision, commit: setSnapshot, operationSignal } = useSettingsDraft(
    query.data,
    () => query.refetch({ throwOnError: true }),
    () => { form.resetFields(); setSaved(false); },
  );

  useEffect(() => {
    if (!snapshot) return;
    form.setFieldsValue({
      enabled: snapshot.enabled,
      channels: snapshot.channels,
      defaultRoleId: snapshot.defaultRoleId,
    });
  }, [form, snapshot, revision]);

  useEffect(() => {
    for (const candidate of roles.data?.pages.flatMap(page => page.items) ?? []) {
      knownRolesRef.current.set(candidate.id, candidate);
    }
  }, [roles.data]);

  async function save(values: RegistrationSettingsForm) {
    if (!canWrite || !snapshot) return;
    const signal = operationSignal();
    if (signal.aborted) return;
    await action.run(async () => {
      const result = await mutate<RegistrationSettings>("/platform/settings/registration", "PUT", {
        version: snapshot.version,
        enabled: values.enabled,
        channels: values.channels ?? [],
        defaultRoleId: canAssignDefaultRole ? (values.defaultRoleId || null) : snapshot.defaultRoleId,
      }, signal);
      if (signal.aborted) return;
      setSnapshot(result);
      client.setQueryData(["settings", "registration"], result);
      form.setFieldsValue({
        enabled: result.enabled,
        channels: result.channels,
        defaultRoleId: result.defaultRoleId,
      });
      if (signal.aborted) return;
      setSaved(true);
    });
  }

  if (query.isPending) return <Spin />;
  if (query.error) return <QueryFailure title={t("unavailable")} pending={query.isFetching} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;

  const renderCandidateOption = (candidate: RegistrationRoleCandidate) => ({
    value: candidate.id,
    disabled: !candidate.eligible,
    label: (
      <div className="registration-role-option">
        <span className="registration-role-option-name">{candidate.name} ({candidate.code})</span>
        {candidate.eligible
          ? <Tag color="success">{t("registrationRoleEligible")}</Tag>
          : <Tag color="error" title={candidate.reason ? t(roleReasonKeys[candidate.reason] ?? "registrationRoleIneligible") : undefined}>{t("registrationRoleIneligible")}</Tag>}
      </div>
    ),
  });

  const candidates = roles.data?.pages.flatMap(page => page.items) ?? [];
  const candidateMap = new Map<string, RegistrationRoleCandidate>();
  for (const item of candidates) {
    if (!candidateMap.has(item.id)) candidateMap.set(item.id, item);
  }
  const selectedCandidate = selectedRoleId
    ? (candidateMap.get(selectedRoleId) ?? knownRolesRef.current.get(selectedRoleId))
    : undefined;
  const roleOptions = [...candidateMap.values()].map(renderCandidateOption);
  if (selectedRoleId && !candidateMap.has(selectedRoleId)) {
    const cached = knownRolesRef.current.get(selectedRoleId);
    if (cached) {
      roleOptions.unshift(renderCandidateOption(cached));
    } else {
      roleOptions.unshift({
        value: selectedRoleId,
        disabled: true,
        label: <span className="registration-role-option-name">{t("registrationRoleCurrentId", { id: selectedRoleId })}</span>,
      });
    }
  }

  const installedChannels = query.data.installedChannels ?? [];
  const hasEmailChannel = installedChannels.includes("EMAIL");
  const hasSmsChannel = installedChannels.includes("SMS");
  const smsOptionDisabled = !query.data.readiness.phoneRecoverySupported && !channels.includes("SMS");

  return (
    <Form
      className="settings-form auth-config-form registration-settings-form"
      form={form}
      layout="vertical"
      disabled={!canWrite || action.pending}
      onValuesChange={() => setSaved(false)}
      onFinish={save}
    >
      <div className="auth-config-panels">
        <section className="auth-config-panel">
          <Form.Item
            className="auth-config-toggle"
            name="enabled"
            label={t("registrationEnabled")}
            valuePropName="checked"
            extra={t("registrationEnabledHint")}
          >
            <Switch aria-label={t("registrationEnabled")} />
          </Form.Item>

          <SettingsEnabledControls name="enabled">
            <div className="auth-config-fields">
              <Form.Item
                name="channels"
                label={t("registrationChannels")}
                extra={hasSmsChannel && !query.data.readiness.phoneRecoverySupported ? t("registrationPhoneRecoveryUnavailable") : undefined}
              >
                {installedChannels.length > 0 ? (
                  <Checkbox.Group>
                    <Space size={16} wrap>
                      {hasEmailChannel && <Checkbox value="EMAIL">{t("registrationChannelEmail")}</Checkbox>}
                      {hasSmsChannel && <Checkbox value="SMS" disabled={smsOptionDisabled}>{t("registrationChannelSms")}</Checkbox>}
                    </Space>
                  </Checkbox.Group>
                ) : (
                  <Typography.Text type="secondary">{t("registrationNoChannelsInstalled")}</Typography.Text>
                )}
              </Form.Item>

              {!canReadRoles ? (
                <Alert type="warning" showIcon title={t("registrationRolesReadUnavailable")} />
              ) : (
                <>
                  <Form.Item
                    name="defaultRoleId"
                    label={t("registrationDefaultRole")}
                    rules={enabled ? [{ required: true, message: t("registrationRoleIneligibleError") }] : []}
                  >
                    <Select
                      className="registration-role-select"
                      aria-label={t("registrationDefaultRole")}
                      allowClear
                      disabled={!canAssignDefaultRole}
                      showSearch={{
                        filterOption: false,
                        onSearch: value => setRoleSearch(value.trim()),
                      }}
                      onClear={() => setRoleSearch("")}
                      onOpenChange={open => { if (!open && roleSearch) setRoleSearch(""); }}
                      loading={roles.isFetching}
                      options={roleOptions}
                      placeholder={t("registrationRoleSearch")}
                      notFoundContent={roles.isError ? t("unavailable") : t("registrationRoleNotFound")}
                      popupRender={menu => (
                        <>
                          {menu}
                          {roles.hasNextPage && (
                            <div className="registration-role-load-more">
                              <AsyncButton
                                block
                                pending={roles.isFetchingNextPage}
                                onMouseDown={event => event.preventDefault()}
                                onClick={() => void roles.fetchNextPage()}
                                label={t("loadMore")}
                              />
                            </div>
                          )}
                        </>
                      )}
                    />
                  </Form.Item>
                  {roles.error && (
                    <QueryFailure
                      title={t(roles.error instanceof Error && "status" in roles.error && roles.error.status === 403 ? "forbidden" : "unavailable")}
                      pending={roles.isFetching}
                      onRetry={() => void roles.refetch()}
                    />
                  )}
                  {selectedCandidate && !selectedCandidate.eligible && (
                    <Alert
                      className="registration-selected-candidate-alert"
                      type="error"
                      showIcon
                      title={t(roleReasonKeys[selectedCandidate.reason ?? ""] ?? "registrationRoleIneligible")}
                    />
                  )}
                </>
              )}
            </div>
          </SettingsEnabledControls>
        </section>
      </div>

      <FeedbackBubble id="registration-settings-error" content={action.error ? t(action.error) : undefined} />
      <FeedbackBubble kind="success" id="registration-settings-saved" content={saved ? t("settingsSaved") : undefined} />
      <Space className="form-actions auth-config-actions registration-settings-actions" size={8} wrap>
        <AsyncButton htmlType="submit" type="primary" pending={action.pending} disabled={!canWrite} label={t("save")} />
      </Space>
    </Form>
  );
}

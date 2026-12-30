"use client";

import { useState } from "react";
import { ProCard } from "@ant-design/pro-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Modal, Space, Spin, Tag, Typography } from "antd";
import { PlatformForm as Form } from "@/platform/components/platform-form";
import { QueryFailure } from "@/platform/components/query-failure";
import { api, mutate, ApiError } from "@/platform/api/client";
import { usePreferences } from "@/platform/providers";
import "./system-update-page.css";

export type SystemUpdateStatus = {
  repository: string;
  branch: string;
  currentVersion: string;
  currentCommit: string | null;
  currentBranch: string | null;
  mode: "managed-command" | "git-local" | "manual-image";
  gitDirty: boolean;
  latestVersion: string | null;
  latestSource: "manifest" | "release" | "commit" | null;
  latestEndpoint: string | null;
  latestTitle: string | null;
  latestNotes: string | null;
  latestUrl: string | null;
  publishedAt: string | null;
  updateAvailable: boolean;
  lastCheckedAt: string | null;
  checkError: string | null;
  jobState: "idle" | "running" | "succeeded" | "failed";
  jobStartedAt: string | null;
  jobFinishedAt: string | null;
  jobMessage: string | null;
  jobActor: string | null;
  jobExitCode: number | null;
  logTail: string[];
  manualCommand: string;
  proxyConfigured: boolean;
  manifestConfigured: boolean;
  gitRemote: string;
};

function formatTime(iso: string | null, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale, {
    hour12: false,
  });
}

function isSafeExternalUrl(raw: string | null): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function SystemUpdatePage({ canUpdate }: { canUpdate: boolean }) {
  const { locale, t } = usePreferences();
  const { message } = App.useApp();
  const client = useQueryClient();

  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDirtyChecked, setConfirmDirtyChecked] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const query = useQuery({
    queryKey: ["system-update-status"],
    queryFn: ({ signal }) => api<SystemUpdateStatus>("/platform/modules/system-update/status", { signal }),
    staleTime: 10_000,
    refetchInterval: q => (q.state.data?.jobState === "running" ? 2_000 : false),
  });

  const status = query.data;
  const isRunning = status?.jobState === "running";
  const isDirtyGit = status?.mode === "git-local" && status.gitDirty;

  const modeLabel = (mode: SystemUpdateStatus["mode"]) => {
    if (mode === "managed-command") return t("systemUpdateModeManaged");
    if (mode === "git-local") return t("systemUpdateModeGitLocal");
    return t("systemUpdateModeManualImage");
  };

  const statusTag = () => {
    if (!status) return null;
    if (status.jobState === "running") return <Tag color="processing">{t("systemUpdateStateRunning")}</Tag>;
    if (status.jobState === "succeeded") return <Tag color="success">{t("systemUpdateStateSucceeded")}</Tag>;
    if (status.jobState === "failed") return <Tag color="error">{t("systemUpdateStateFailed")}</Tag>;
    if (status.checkError) return <Tag color="warning">{t("systemUpdateStateCheckFailed")}</Tag>;
    if (!status.lastCheckedAt) return <Tag>{t("systemUpdateStateNotChecked")}</Tag>;
    return status.updateAvailable
      ? <Tag color="orange">{t("systemUpdateStateAvailable")}</Tag>
      : <Tag color="success">{t("systemUpdateStateUpToDate")}</Tag>;
  };

  const handleCheck = async () => {
    if (!canUpdate || checking || isRunning) return;
    setChecking(true);
    try {
      const updated = await mutate<SystemUpdateStatus>("/platform/modules/system-update/check", "POST");
      client.setQueryData(["system-update-status"], updated);
      if (updated.checkError) {
        void message.warning(t("systemUpdateCheckFailedDetail", { detail: updated.checkError }));
      } else if (updated.updateAvailable) {
        void message.info(t("systemUpdateFoundNew", { version: updated.latestVersion ?? "" }));
      } else {
        void message.success(t("systemUpdateUpToDateToast"));
      }
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : undefined;
      void message.error(detail ? t("systemUpdateCheckFailedRequest", { detail }) : t("systemUpdateCheckFailedGeneric"));
    } finally {
      setChecking(false);
    }
  };

  const handleApply = async (confirmDirty = false) => {
    if (!canUpdate || !status || applying || isRunning) return;
    if (status.mode === "manual-image") {
      setManualOpen(true);
      return;
    }
    setApplying(true);
    try {
      const updated = await mutate<SystemUpdateStatus>(
        "/platform/modules/system-update/apply",
        "POST",
        { confirmDirty },
      );
      client.setQueryData(["system-update-status"], updated);
      setConfirmOpen(false);
      setConfirmDirtyChecked(false);
      void message.success(t("systemUpdateStarted"));
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : "";
      if (detail.includes("manualUpdateRequired")) {
        setConfirmOpen(false);
        setManualOpen(true);
      } else if (detail.includes("workingTreeDirty")) {
        void message.warning(t("workingTreeDirty"));
      } else if (detail.includes("systemUpdateRunning")) {
        void message.warning(t("systemUpdateRunning"));
      } else if (detail.includes("invalidSystemUpdateRequest")) {
        void message.error(t("invalidSystemUpdateRequest"));
      } else {
        void message.error(t("systemUpdateStartFailed"));
      }
    } finally {
      setApplying(false);
    }
  };

  const copyCommand = async () => {
    if (!status?.manualCommand || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(status.manualCommand);
      void message.success(t("systemUpdateCopied"));
    } catch {
      void message.warning(t("systemUpdateCopyFailed"));
    }
  };

  return (
    <>
      <ProCard variant="outlined" className="platform-settings-card">
        {!status && (query.error
          ? <QueryFailure
              title={query.error instanceof ApiError && query.error.status === 403 ? t("forbidden") : t("unavailable")}
              pending={query.isFetching}
              onRetry={() => void query.refetch()}
            />
          : <Spin />)}

        {status && (
          <>
            <Form className="settings-form system-update-form" layout="vertical">
              <Form.Item label={t("systemUpdateStatusLabel")}>
                <div className="system-update-field-value">
                  {statusTag()}
                  <Tag>{modeLabel(status.mode)}</Tag>
                  {status.proxyConfigured && <Tag>{t("systemUpdateProxyEnabled")}</Tag>}
                  {status.manifestConfigured && <Tag>{t("systemUpdateMirrorManifest")}</Tag>}
                </div>
              </Form.Item>

              <Form.Item label={t("systemUpdateCurrentVersion")}>
                <div className="system-update-field-value">
                  <span>{status.currentVersion}</span>
                  {status.currentBranch && <span className="system-update-muted">({status.currentBranch})</span>}
                </div>
              </Form.Item>

              {status.latestVersion && (
                <Form.Item label={t("systemUpdateLatestVersion")}>
                  <div className="system-update-field-value">
                    <span>{status.latestVersion}</span>
                    {status.latestSource === "commit" && <span className="system-update-muted">({status.branch})</span>}
                    {isSafeExternalUrl(status.latestUrl) && (
                      <a href={status.latestUrl} target="_blank" rel="noopener noreferrer">
                        {t("systemUpdateViewChanges")}
                      </a>
                    )}
                  </div>
                </Form.Item>
              )}

              {status.lastCheckedAt && (
                <Form.Item label={t("systemUpdateLastChecked")}>
                  <div className="system-update-field-value system-update-muted">
                    {formatTime(status.lastCheckedAt, locale)}
                  </div>
                </Form.Item>
              )}

              <div className="system-update-alerts">
                {isDirtyGit && (
                  <Alert
                    type="warning"
                    showIcon
                    title={t("systemUpdateDirtyWarning")}
                  />
                )}

                {status.checkError && (
                  <Alert
                    type="warning"
                    showIcon
                    title={status.checkError.includes("HTTP 403")
                      ? t("systemUpdateRateLimited")
                      : t("systemUpdateCheckFailedDetail", { detail: status.checkError })}
                  />
                )}

                {status.jobMessage && status.jobState !== "idle" && (
                  <Alert
                    type={status.jobState === "failed" ? "error" : status.jobState === "succeeded" ? "success" : "info"}
                    showIcon
                    title={status.jobMessage}
                  />
                )}
              </div>

              {status.logTail.length > 0 && (
                <Form.Item label={t("systemUpdateLogLabel")}>
                  <pre className="system-update-log" aria-label={t("systemUpdateLogLabel")}>
                    {status.logTail.join("\n")}
                  </pre>
                </Form.Item>
              )}
            </Form>

            {canUpdate && (
              <Space className="form-actions" size={8} wrap>
                <Button
                  type={status.updateAvailable ? "default" : "primary"}
                  loading={checking}
                  disabled={isRunning}
                  onClick={() => void handleCheck()}
                >
                  {t("systemUpdateCheckAction")}
                </Button>
                <Button
                  type={status.updateAvailable ? "primary" : "default"}
                  loading={applying || isRunning}
                  disabled={isRunning}
                  onClick={() => {
                    if (status.mode === "manual-image") {
                      setManualOpen(true);
                    } else {
                      setConfirmDirtyChecked(false);
                      setConfirmOpen(true);
                    }
                  }}
                >
                  {isRunning
                    ? t("systemUpdateUpdatingAction")
                    : status.mode === "manual-image"
                      ? t("systemUpdateManualCommandAction")
                      : t("systemUpdateApplyAction")}
                </Button>
              </Space>
            )}
          </>
        )}
      </ProCard>

      <Modal
        open={confirmOpen}
        title={t("systemUpdateConfirmTitle")}
        okText={t("systemUpdateConfirmOk")}
        cancelText={t("cancel")}
        confirmLoading={applying}
        okButtonProps={{ disabled: isDirtyGit && !confirmDirtyChecked }}
        onCancel={() => {
          setConfirmOpen(false);
          setConfirmDirtyChecked(false);
        }}
        onOk={() => void handleApply(isDirtyGit && confirmDirtyChecked)}
      >
        <Typography.Paragraph>
          {status?.mode === "managed-command"
            ? t("systemUpdateConfirmManagedBody")
            : t("systemUpdateConfirmGitBody", {
                remote: status?.gitRemote ?? "origin",
                branch: status?.branch ?? "main",
              })}
        </Typography.Paragraph>
        {isDirtyGit && (
          <Checkbox
            checked={confirmDirtyChecked}
            onChange={e => setConfirmDirtyChecked(e.target.checked)}
          >
            {t("systemUpdateConfirmDirtyCheckbox")}
          </Checkbox>
        )}
      </Modal>

      <Modal
        open={manualOpen}
        title={t("systemUpdateManualTitle")}
        okText={t("systemUpdateCopyCommand")}
        cancelText={t("close")}
        onCancel={() => setManualOpen(false)}
        onOk={() => void copyCommand()}
      >
        <Typography.Paragraph>
          {t("systemUpdateManualBody")}
        </Typography.Paragraph>
        <pre className="system-update-log">{status?.manualCommand}</pre>
      </Modal>
    </>
  );
}

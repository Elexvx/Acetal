"use client";

import { useState } from "react";
import { ProCard } from "@ant-design/pro-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Modal, Space, Spin, Tag, Typography } from "antd";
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
  return date.toLocaleString(locale.startsWith("zh") ? "zh-CN" : "en-US", {
    hour12: false,
  });
}

export function SystemUpdatePage({ canUpdate }: { canUpdate: boolean }) {
  const { locale, t } = usePreferences();
  const { message } = App.useApp();
  const client = useQueryClient();
  const isZh = locale.startsWith("zh");

  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const query = useQuery({
    queryKey: ["system-update-status"],
    queryFn: ({ signal }) => api<SystemUpdateStatus>("/platform/modules/system-update/status", { signal }),
    staleTime: 10_000,
    refetchInterval: q => (q.state.data?.jobState === "running" ? 2_000 : false),
  });

  const status = query.data;
  const isRunning = status?.jobState === "running";

  const modeLabel = (mode: SystemUpdateStatus["mode"]) => {
    if (mode === "managed-command") return isZh ? "受控命令" : "Managed command";
    if (mode === "git-local") return isZh ? "本地 Git" : "Local Git";
    return isZh ? "镜像手动升级" : "Manual image";
  };

  const statusTag = () => {
    if (!status) return null;
    if (status.jobState === "running") return <Tag color="processing">{isZh ? "更新中" : "Updating"}</Tag>;
    if (status.jobState === "succeeded") return <Tag color="success">{isZh ? "更新成功" : "Updated"}</Tag>;
    if (status.jobState === "failed") return <Tag color="error">{isZh ? "更新失败" : "Update failed"}</Tag>;
    if (status.checkError) return <Tag color="warning">{isZh ? "检查失败" : "Check failed"}</Tag>;
    if (!status.lastCheckedAt) return <Tag>{isZh ? "未检查" : "Not checked"}</Tag>;
    return status.updateAvailable
      ? <Tag color="orange">{isZh ? "有可用更新" : "Update available"}</Tag>
      : <Tag color="success">{isZh ? "已是最新" : "Up to date"}</Tag>;
  };

  const handleCheck = async () => {
    if (!canUpdate || checking || isRunning) return;
    setChecking(true);
    try {
      const updated = await mutate<SystemUpdateStatus>("/platform/modules/system-update/check", "POST");
      client.setQueryData(["system-update-status"], updated);
      if (updated.checkError) {
        void message.warning(isZh ? `检查更新失败：${updated.checkError}` : `Update check failed: ${updated.checkError}`);
      } else if (updated.updateAvailable) {
        void message.info(isZh ? `发现新版本：${updated.latestVersion ?? ""}` : `Update available: ${updated.latestVersion ?? ""}`);
      } else {
        void message.success(isZh ? "当前系统已是最新版本" : "System is up to date");
      }
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : undefined;
      void message.error(isZh ? `无法检查更新${detail ? `：${detail}` : ""}` : `Failed to check updates${detail ? `: ${detail}` : ""}`);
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
      void message.success(isZh ? "系统更新任务已启动" : "System update started");
    } catch (err) {
      const detail = err instanceof ApiError ? err.message : "";
      if (detail.includes("manualUpdateRequired")) {
        setConfirmOpen(false);
        setManualOpen(true);
      } else if (detail.includes("workingTreeDirty")) {
        void message.warning(isZh ? "工作区有未提交改动，请先提交或清理后再更新" : "Working tree has uncommitted changes");
      } else {
        void message.error(isZh ? "启动更新失败" : "Failed to start update");
      }
    } finally {
      setApplying(false);
    }
  };

  const copyCommand = async () => {
    if (!status?.manualCommand || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(status.manualCommand);
      void message.success(isZh ? "已复制升级命令" : "Upgrade command copied");
    } catch {
      void message.warning(isZh ? "复制失败，请手动复制" : "Copy failed, please copy manually");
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
              <Form.Item label={isZh ? "更新状态" : "Status"}>
                <div className="system-update-field-value">
                  {statusTag()}
                  <Tag>{modeLabel(status.mode)}</Tag>
                  {status.proxyConfigured && <Tag>{isZh ? "已启用代理" : "Proxy"}</Tag>}
                  {status.manifestConfigured && <Tag>{isZh ? "镜像清单" : "Mirror manifest"}</Tag>}
                </div>
              </Form.Item>

              <Form.Item label={isZh ? "当前版本" : "Current version"}>
                <div className="system-update-field-value">
                  <strong>{status.currentVersion}</strong>
                  {status.currentBranch && <span className="system-update-muted">({status.currentBranch})</span>}
                </div>
              </Form.Item>

              {status.latestVersion && (
                <Form.Item label={isZh ? "远端最新版本" : "Latest version"}>
                  <div className="system-update-field-value">
                    <strong>{status.latestVersion}</strong>
                    {status.latestSource === "commit" && <span className="system-update-muted">({status.branch})</span>}
                    {status.latestUrl && (
                      <a href={status.latestUrl} target="_blank" rel="noreferrer">
                        {isZh ? "查看变更" : "View changes"}
                      </a>
                    )}
                  </div>
                </Form.Item>
              )}

              {status.lastCheckedAt && (
                <Form.Item label={isZh ? "上次检查时间" : "Last checked"}>
                  <div className="system-update-field-value system-update-muted">
                    {formatTime(status.lastCheckedAt, locale)}
                  </div>
                </Form.Item>
              )}

              <div className="system-update-alerts">
                {status.mode === "git-local" && status.gitDirty && (
                  <Alert
                    type="warning"
                    showIcon
                    title={isZh ? "检测到本地工作区有未提交改动，已阻止自动拉取。" : "Uncommitted local changes detected; automatic pull is blocked."}
                  />
                )}

                {status.checkError && (
                  <Alert
                    type="warning"
                    showIcon
                    title={isZh ? `检查远端更新失败：${status.checkError}` : `Remote update check failed: ${status.checkError}`}
                    description={isZh
                      ? "国内网络若无法直连 GitHub，可在环境变量配置 ACETAL_UPDATE_MANIFEST_URL（国内镜像 JSON 清单）、ACETAL_UPDATE_API_BASES（逗号分隔镜像 API）、ACETAL_UPDATE_PROXY（HTTP 代理）、ACETAL_UPDATE_TOKEN（避免匿名 403 限流）或 ACETAL_UPDATE_GIT_REMOTES（镜像 Git 远端）。"
                      : "If GitHub is unreachable or rate-limited, configure ACETAL_UPDATE_MANIFEST_URL, ACETAL_UPDATE_API_BASES, ACETAL_UPDATE_PROXY, ACETAL_UPDATE_TOKEN, or ACETAL_UPDATE_GIT_REMOTES."}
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
                <Form.Item label={isZh ? "更新日志" : "Update log"}>
                  <pre className="system-update-log" aria-label={isZh ? "更新日志" : "Update log"}>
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
                  {isZh ? "检查更新" : "Check Updates"}
                </Button>
                <Button
                  type={status.updateAvailable ? "primary" : "default"}
                  loading={applying || isRunning}
                  disabled={isRunning || (status.mode === "git-local" && status.gitDirty)}
                  onClick={() => {
                    if (status.mode === "manual-image") {
                      setManualOpen(true);
                    } else {
                      setConfirmOpen(true);
                    }
                  }}
                >
                  {isRunning
                    ? (isZh ? "正在更新..." : "Updating...")
                    : status.mode === "manual-image"
                      ? (isZh ? "查看升级命令" : "Upgrade Command")
                      : (isZh ? "立即更新" : "Update Now")}
                </Button>
              </Space>
            )}
          </>
        )}
      </ProCard>

      <Modal
        open={confirmOpen}
        title={isZh ? "确认更新系统" : "Confirm System Update"}
        okText={isZh ? "确认更新" : "Confirm Update"}
        cancelText={isZh ? "取消" : "Cancel"}
        confirmLoading={applying}
        onCancel={() => setConfirmOpen(false)}
        onOk={() => void handleApply(false)}
      >
        <Typography.Paragraph>
          {status?.mode === "managed-command"
            ? (isZh
                ? "即将执行服务端配置的受控更新命令。更新完成后请按提示重启服务以加载新版本。"
                : "The configured server update command will be executed. Restart the service afterward to load the new version.")
            : (isZh
                ? `将从 ${status?.gitRemote ?? "origin"}/${status?.branch ?? "main"} 执行 fast-forward 拉取（失败时自动尝试备用远端）。完成后请重启后端服务以生效。`
                : `This runs a fast-forward pull from ${status?.gitRemote ?? "origin"}/${status?.branch ?? "main"} with fallback remotes. Restart the backend afterward to apply.`)}
        </Typography.Paragraph>
      </Modal>

      <Modal
        open={manualOpen}
        title={isZh ? "手动升级系统镜像" : "Manual System Image Upgrade"}
        okText={isZh ? "复制命令" : "Copy Command"}
        cancelText={isZh ? "关闭" : "Close"}
        onCancel={() => setManualOpen(false)}
        onOk={() => void copyCommand()}
      >
        <Typography.Paragraph>
          {isZh
            ? "当前实例运行在独立容器或未配置受控更新命令的环境中，请在宿主机执行以下命令完成升级："
            : "This instance runs without a managed updater command. Run the following command on your host to upgrade:"}
        </Typography.Paragraph>
        <pre className="system-update-log">{status?.manualCommand}</pre>
      </Modal>
    </>
  );
}

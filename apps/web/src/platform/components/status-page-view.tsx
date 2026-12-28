/**
 * 渲染无上下文依赖的 403、404、500 与离线缺省页视图，供工作台与全局错误边界复用。
 * Render a provider-free status page view for 403, 404, 500 and offline states shared by workspace and error boundary.
 */
"use client";

import { ArrowLeftOutlined, HomeOutlined, ReloadOutlined, WifiOutlined } from "@ant-design/icons";
import { history } from "@umijs/max";
import { Button, Space, Typography } from "antd";
import type { ReactNode } from "react";
import type { MessageKey } from "../i18n/messages";
import type { StatusPageKind } from "../shell/status-routes";

export interface StatusPageProps {
  status: StatusPageKind;
  title?: string;
  subTitle?: string;
  extra?: ReactNode;
  onRetry?: () => void;
  showBackHome?: boolean;
  children?: ReactNode;
}

export interface StatusPageViewProps extends StatusPageProps {
  t: (key: MessageKey) => string;
}

function StatusIllustration({ status }: { status: StatusPageKind }) {
  if (status === "403") {
    return (
      <svg className="status-page-illustration" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <circle cx="80" cy="60" r="46" className="status-art-backdrop" />
        <path
          d="M80 22L112 34V60C112 80.5 98.4 95.8 80 102C61.6 95.8 48 80.5 48 60V34L80 22Z"
          className="status-art-surface status-art-stroke"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect
          x="67"
          y="58"
          width="26"
          height="20"
          rx="4"
          className="status-art-accent-warning-fill status-art-accent-warning-stroke"
          strokeWidth="2"
        />
        <path
          d="M72 58V51C72 46.6 75.6 43 80 43C84.4 43 88 46.6 88 51V58"
          className="status-art-accent-warning-stroke"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="80" cy="68" r="2.5" className="status-art-accent-warning-dot" />
      </svg>
    );
  }
  if (status === "404") {
    return (
      <svg className="status-page-illustration" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <circle cx="80" cy="60" r="46" className="status-art-backdrop" />
        <rect
          x="36"
          y="30"
          width="88"
          height="62"
          rx="10"
          className="status-art-surface status-art-stroke"
          strokeWidth="2"
        />
        <line x1="36" y1="45" x2="124" y2="45" className="status-art-stroke" strokeWidth="1.5" />
        <circle cx="46" cy="37.5" r="2.2" className="status-art-muted-dot" />
        <circle cx="54" cy="37.5" r="2.2" className="status-art-muted-dot" />
        <circle cx="62" cy="37.5" r="2.2" className="status-art-muted-dot" />
        <circle
          cx="76"
          cy="68"
          r="14"
          className="status-art-accent-primary-fill status-art-accent-primary-stroke"
          strokeWidth="2"
        />
        <path d="M86 78L97 89" className="status-art-accent-primary-stroke" strokeWidth="2.5" strokeLinecap="round" />
        <path
          d="M72.5 64.5C72.5 62.5 74.1 61 76 61C77.9 61 79.5 62.5 79.5 64.3C79.5 65.8 78.6 66.6 77.2 67.4C76.3 67.9 76 68.5 76 69.6"
          className="status-art-accent-primary-stroke"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="76" cy="73.5" r="1.3" className="status-art-accent-primary-dot" />
      </svg>
    );
  }
  if (status === "500") {
    return (
      <svg className="status-page-illustration" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <circle cx="80" cy="60" r="46" className="status-art-backdrop" />
        <rect
          x="42"
          y="28"
          width="76"
          height="24"
          rx="6"
          className="status-art-surface status-art-stroke"
          strokeWidth="2"
        />
        <rect
          x="42"
          y="60"
          width="76"
          height="24"
          rx="6"
          className="status-art-surface status-art-stroke"
          strokeWidth="2"
        />
        <circle cx="54" cy="40" r="3" className="status-art-muted-dot" />
        <line x1="64" y1="40" x2="96" y2="40" className="status-art-stroke" strokeWidth="2" strokeLinecap="round" />
        <circle cx="54" cy="72" r="3" className="status-art-accent-error-dot" />
        <line x1="64" y1="72" x2="88" y2="72" className="status-art-stroke" strokeWidth="2" strokeLinecap="round" />
        <circle
          cx="109"
          cy="82"
          r="15"
          className="status-art-accent-error-fill status-art-accent-error-stroke"
          strokeWidth="2"
        />
        <path d="M109 75V83" className="status-art-accent-error-stroke" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="109" cy="88" r="1.4" className="status-art-accent-error-dot" />
      </svg>
    );
  }
  return (
    <svg className="status-page-illustration" viewBox="0 0 160 120" fill="none" aria-hidden="true">
      <circle cx="80" cy="60" r="46" className="status-art-backdrop" />
      <path
        d="M46 53C55.4 43.8 67.2 39 80 39C92.8 39 104.6 43.8 114 53"
        className="status-art-stroke"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M57 65C63.4 58.8 71.4 55.5 80 55.5C88.6 55.5 96.6 58.8 103 65"
        className="status-art-stroke"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M68.5 76.5C71.6 73.5 75.6 72 80 72C84.4 72 88.4 73.5 91.5 76.5"
        className="status-art-stroke"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="80" cy="87" r="4" className="status-art-accent-warning-dot" />
      <line
        x1="44"
        y1="30"
        x2="116"
        y2="92"
        className="status-art-accent-warning-stroke"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function StatusPageView({
  status,
  title,
  subTitle,
  extra,
  onRetry,
  showBackHome = true,
  children,
  t,
}: StatusPageViewProps) {
  const defaultCode = status === "offline" ? null : status;
  const defaultTitle = status === "403"
    ? t("status403Title")
    : status === "404"
      ? t("notFound")
      : status === "500"
        ? t("status500Title")
        : t("statusOfflineTitle");
  const defaultSubTitle = status === "403"
    ? t("status403Description")
    : status === "404"
      ? t("status404Description")
      : status === "500"
        ? t("status500Description")
        : t("statusOfflineDescription");

  const resolvedTitle = title ?? defaultTitle;
  const resolvedSubTitle = subTitle ?? defaultSubTitle;

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    window.location.reload();
  };

  const handleGoBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      history.back();
      return;
    }
    history.push("/dashboard/home");
  };

  const defaultActions = (
    <Space wrap size={12} className="status-page-actions">
      {(status === "500" || status === "offline") ? (
        <>
          <Button
            type="primary"
            icon={status === "offline" ? <WifiOutlined /> : <ReloadOutlined />}
            onClick={handleRetry}
          >
            {status === "offline" ? t("statusReconnect") : t("retry")}
          </Button>
          {showBackHome && (
            <Button icon={<HomeOutlined />} onClick={() => history.push("/dashboard/home")}>
              {t("backHome")}
            </Button>
          )}
        </>
      ) : (
        <>
          <Button icon={<ArrowLeftOutlined />} onClick={handleGoBack}>
            {t("statusGoBack")}
          </Button>
          {showBackHome && (
            <Button type="primary" icon={<HomeOutlined />} onClick={() => history.push("/dashboard/home")}>
              {t("backHome")}
            </Button>
          )}
        </>
      )}
    </Space>
  );

  return (
    <section className={`status-page status-page--${status}`} aria-label={resolvedTitle}>
      <div className="status-page-inner">
        <StatusIllustration status={status} />
        {defaultCode && (
          <div className="status-page-code">{defaultCode}</div>
        )}
        <Typography.Title level={3} className="status-page-title">
          {resolvedTitle}
        </Typography.Title>
        <Typography.Paragraph type="secondary" className="status-page-subtitle">
          {resolvedSubTitle}
        </Typography.Paragraph>
        <div className="status-page-extra">
          {extra ?? defaultActions}
        </div>
        {children && <div className="status-page-detail">{children}</div>}
      </div>
    </section>
  );
}

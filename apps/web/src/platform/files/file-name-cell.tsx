"use client";

import { Button, Space, Tooltip } from "antd";
import type { ReactNode } from "react";

export function FileNameCell({ name, previewable = false, onPreview, suffix }: {
  name: string;
  previewable?: boolean;
  onPreview?: () => void;
  suffix?: ReactNode;
}) {
  const content = (
    <Tooltip title={name} placement="topLeft">
      {previewable ? (
        <Button
          type="link"
          className="file-preview-link"
          style={{
            display: "inline-block",
            maxWidth: "100%",
            height: "auto",
            paddingInline: 0,
            textAlign: "left",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            verticalAlign: "bottom",
          }}
          onClick={onPreview}
        >
          {name}
        </Button>
      ) : (
        <span className="resource-table-ellipsis">{name}</span>
      )}
    </Tooltip>
  );
  return suffix
    ? <Space size={4} align="center" style={{ maxWidth: "100%", minWidth: 0 }}>{content}{suffix}</Space>
    : content;
}

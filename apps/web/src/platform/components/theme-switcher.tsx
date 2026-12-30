"use client";

import { DesktopOutlined, MoonOutlined, SunOutlined } from "@ant-design/icons";
import { Button, Dropdown, Tooltip } from "antd";
import { useState } from "react";
import type { ThemeMode } from "@/platform/preferences/model";
import { usePreferences } from "@/platform/providers";

export function ThemeSwitcher({ className }: { className?: string } = {}) {
  const { themeMode, setThemeMode, t } = usePreferences();
  const [open, setOpen] = useState(false);

  const icon = themeMode === "system"
    ? <DesktopOutlined />
    : themeMode === "dark"
      ? <MoonOutlined />
      : <SunOutlined />;

  const activeLabel = themeMode === "system"
    ? t("themeAuto")
    : themeMode === "dark"
      ? t("themeDark")
      : t("themeLight");

  return (
    <Dropdown
      open={open}
      onOpenChange={setOpen}
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        selectable: true,
        selectedKeys: [themeMode],
        items: [
          {
            key: "system",
            icon: <DesktopOutlined />,
            label: t("themeAuto"),
          },
          { type: "divider" },
          {
            key: "light",
            icon: <SunOutlined />,
            label: t("themeLight"),
          },
          {
            key: "dark",
            icon: <MoonOutlined />,
            label: t("themeDark"),
          },
        ],
        onClick: ({ key }) => {
          if (key === "system" || key === "light" || key === "dark") {
            setThemeMode(key as ThemeMode);
          }
        },
      }}
    >
      <Tooltip title={open ? "" : activeLabel}>
        <Button
          className={className}
          type="text"
          icon={icon}
          aria-label={t("themeMode")}
        />
      </Tooltip>
    </Dropdown>
  );
}

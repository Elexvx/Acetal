"use client";
import { useState } from "react";
import { App, Button, Dropdown, Tooltip } from "antd";
import { GlobalOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { usePreferences } from "../providers";
import { api } from "../api/client";
import { languages } from "./messages";
type RegisteredLocale = { locale: string; displayName: string };
export function LanguageSwitcher({ className }: { className?: string } = {}) {
  const { locale, setLocale, t } = usePreferences();
  const { message } = App.useApp();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const registry = useQuery({
    queryKey: ["public-localization-locales"],
    queryFn: ({ signal }) => api<RegisteredLocale[]>("/public/localization/locales", { signal }),
    staleTime: 60_000,
  });
  const options = registry.data?.length
    ? registry.data.map(({ locale: value, displayName }) => ({ value, label: displayName || value }))
    : languages;
  const visibleOptions = options.some((item) => item.value === locale)
    ? options
    : [...options, { value: locale, label: locale }];
  const activeLabel = visibleOptions.find((item) => item.value === locale)?.label ?? t("language");
  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      open={dropdownOpen}
      onOpenChange={setDropdownOpen}
      menu={{
        selectable: true,
        selectedKeys: [locale],
        items: visibleOptions.map(({ value, label }) => ({
          key: value,
          label: <span lang={value}>{label}</span>,
        })),
        onClick: ({ key }) => {
          setDropdownOpen(false);
          const selected = visibleOptions.find((item) => item.value === key);
          if (selected) void setLocale(selected.value).catch(() => message.error(t("accountLocaleSaveFailed")));
        },
      }}
    >
      <Tooltip title={activeLabel} open={dropdownOpen ? false : undefined}>
        <Button className={className} type="text" aria-label={t("language")} icon={<GlobalOutlined />} />
      </Tooltip>
    </Dropdown>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { App, Button, Input, Modal, Space, type InputRef } from "antd";
import { ApiError, mutate } from "@/platform/api/client";
import { AsyncButton } from "@/platform/components/async-button";
import { usePreferences } from "@/platform/providers";

export type RenameableFile = { id: string; originalName: string; version: number };

function splitFileName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    return { stem: name.slice(0, dot), extension: name.slice(dot) };
  }
  return { stem: name, extension: "" };
}

function hasInvalidChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || value[i] === "/" || value[i] === "\\") return true;
  }
  return false;
}

export function FileRenameAction({
  file,
  endpoint = "/account/files",
  onChanged,
  disabled = false,
}: {
  file: RenameableFile;
  endpoint?: string;
  onChanged: () => Promise<void>;
  disabled?: boolean;
}) {
  const { t } = usePreferences();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [stem, setStem] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<InputRef>(null);

  const { stem: originalStem, extension } = splitFileName(file.originalName);
  const trimmedStem = stem.trim();
  const nextFullName = `${trimmedStem}${extension}`;
  const isUnchanged = nextFullName === file.originalName;
  const isInvalid =
    trimmedStem.length === 0
    || trimmedStem === "."
    || trimmedStem === ".."
    || hasInvalidChars(trimmedStem)
    || nextFullName.length > 255;

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus({ cursor: "all" });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  function openModal() {
    if (disabled) return;
    setStem(originalStem);
    setOpen(true);
  }

  async function submit() {
    if (saving || isUnchanged) return;
    if (isInvalid) {
      void message.error(t("invalidFilename"));
      return;
    }
    setSaving(true);
    try {
      await mutate(`${endpoint}/${file.id}`, "PATCH", {
        originalName: nextFullName,
        version: file.version,
      });
      setOpen(false);
      void message.success(t("renameFileSuccess"));
      await onChanged();
    } catch (error) {
      const key =
        error instanceof ApiError && error.message === "fileStateConflict"
          ? "staleRecord"
          : error instanceof ApiError && error.message === "invalidFilename"
            ? "invalidFilename"
            : "unavailable";
      void message.error(t(key));
      if (key === "staleRecord") await onChanged();
    } finally {
      setSaving(false);
    }
  }

  return <>
    <Button type="link" disabled={disabled} onClick={openModal}>{t("renameFile")}</Button>
    <Modal
      open={open}
      title={t("renameFileTitle")}
      centered
      destroyOnHidden
      onCancel={() => { if (!saving) setOpen(false); }}
      footer={<Space>
        <Button disabled={saving} onClick={() => setOpen(false)}>{t("cancel")}</Button>
        <AsyncButton
          type="primary"
          pending={saving}
          disabled={isUnchanged || isInvalid}
          label={t("save")}
          onClick={() => void submit()}
        />
      </Space>}
    >
      <Input
        ref={inputRef}
        value={stem}
        disabled={saving}
        maxLength={Math.max(1, 255 - extension.length)}
        addonAfter={extension || undefined}
        placeholder={t("fileNamePlaceholder")}
        onChange={event => setStem(event.target.value)}
        onPressEnter={() => void submit()}
      />
    </Modal>
  </>;
}

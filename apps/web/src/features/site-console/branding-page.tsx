"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { App, ConfigProvider, Input, InputNumber, Switch } from "antd";
import { PlatformForm as Form } from "@/platform/components/platform-form";
import { SettingsSection } from "@/platform/components/settings-section";
import { ImageUploadBox, type AspectPreset } from "@/platform/components/media-upload";
import { isSettingUrl } from "@/platform/forms/validation-rules";
import { ApiError, upload } from "@/platform/api/client";
import { messageKeyFor } from "@/platform/api/errors";
import { usePreferences } from "@/platform/providers";
import type { MessageKey } from "@/platform/i18n/messages";

const textFields = [
  ["companyName", "companyName", 200, false],
  ["footerIcp", "footerIcp", 200, false],
  ["footerPoliceBeian", "footerPoliceBeian", 200, false],
  ["footerCopyright", "footerCopyright", 1000, false],
] as const satisfies readonly (readonly [string, MessageKey, number, boolean])[];

const imageFields = [
  ["websiteFaviconUrl", "websiteFavicon", "FAVICON"],
  ["websiteLogoUrl", "websiteLogo", "LOGO"],
  ["loginBackgroundUrl", "loginBackground", "LOGIN_BACKGROUND"],
] as const satisfies readonly (readonly [string, MessageKey, BrandingImageSlot])[];

type BrandingImageSlot = "FAVICON" | "LOGO" | "LOGIN_BACKGROUND";

const slotUploadConfig: Record<BrandingImageSlot, {
  aspect: number;
  aspectLabel: string;
  aspectPresets?: readonly AspectPreset[];
  boxVariant: "square" | "wide" | "banner";
  maxOutputWidth: number;
}> = {
  FAVICON: {
    aspect: 1,
    aspectLabel: "1:1",
    boxVariant: "square",
    maxOutputWidth: 512,
  },
  LOGO: {
    aspect: 1,
    aspectLabel: "1:1",
    aspectPresets: [
      { label: "1:1", value: 1 },
      { label: "3:1", value: 3 },
      { label: "16:9", value: 16 / 9 },
      { label: "原比例", value: null },
    ],
    boxVariant: "square",
    maxOutputWidth: 1024,
  },
  LOGIN_BACKGROUND: {
    aspect: 16 / 9,
    aspectLabel: "16:9",
    aspectPresets: [
      { label: "16:9", value: 16 / 9 },
      { label: "4:3", value: 4 / 3 },
      { label: "3:2", value: 3 / 2 },
      { label: "原比例", value: null },
    ],
    boxVariant: "banner",
    maxOutputWidth: 1920,
  },
};
type ImageControlProps = {
  value?: string;
  onChange?: (value: string) => void;
  field: string;
  label: string;
  slot: BrandingImageSlot;
  canWrite: boolean;
  onPendingChange: (field: string, pending: boolean) => void;
};
type BrandingAssetResponse = { url: string; sizeBytes: number };

const imageUploadErrors = [
  "imageUploadFailed",
  "uploadRateLimited",
  "forbidden",
  "fileQuotaExceeded",
] as const satisfies readonly MessageKey[];

function brandingUploadErrorKey(failure: unknown): MessageKey {
  if (failure instanceof ApiError) {
    if (failure.status === 413 || failure.message === "imageTooLarge" || failure.message === "fileTooLarge") {
      return "avatarTooLarge";
    }
    if (failure.message === "invalidImage" || failure.message === "unsupportedImage") {
      return "invalidAvatar";
    }
  }
  return messageKeyFor(failure, imageUploadErrors, "imageUploadFailed");
}

function BrandingLinkField({ enabledField, urlField, label }: { enabledField: "githubLinkEnabled" | "helpLinkEnabled"; urlField: "githubLinkUrl" | "helpLinkUrl"; label: string }) {
  const { t } = usePreferences();
  const form = Form.useFormInstance();
  const enabled = Form.useWatch(["data", enabledField], form) ?? form.getFieldValue(["data", enabledField]);
  const { componentDisabled } = ConfigProvider.useConfig();
  return <ConfigProvider componentDisabled={componentDisabled || enabled !== true}>
    <Form.Item
      name={["data", urlField]}
      label={label}
      dependencies={[["data", enabledField]]}
      rules={[
        {
          validator: async (_, raw: unknown) => {
            const value = typeof raw === "string" ? raw.trim() : "";
            if (enabled === true && !value) throw new Error(t("fieldRequired"));
            if (value && !isSettingUrl(value)) throw new Error(t("invalidUrlFormat"));
          },
        },
      ]}
    >
      <Input maxLength={2000} placeholder="https://" />
    </Form.Item>
  </ConfigProvider>;
}

function BrandingImageField({ value = "", onChange, field, label, slot, canWrite, onPendingChange }: ImageControlProps) {
  const { t } = usePreferences();
  const { message } = App.useApp();
  const { componentDisabled } = ConfigProvider.useConfig();
  const generation = useRef(0);
  const mounted = useRef(true);
  const objectUrl = useRef("");
  const requestPending = useRef(false);
  const pendingCallback = useRef(onPendingChange);
  const [uploading, setUploading] = useState(false);
  const [localPreview, setLocalPreview] = useState<{ assetUrl: string; objectUrl: string } | null>(null);

  useEffect(() => { pendingCallback.current = onPendingChange; }, [onPendingChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
      if (requestPending.current) {
        requestPending.current = false;
        pendingCallback.current(field, false);
      }
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  const preview = localPreview?.assetUrl === value ? localPreview.objectUrl : value;
  const disabled = !canWrite || componentDisabled || uploading;
  const config = slotUploadConfig[slot];

  async function choose(file: File) {
    if (disabled) return;
    if (file.size > 5 * 1024 * 1024) {
      void message.error(t("avatarTooLarge"));
      return;
    }
    const operation = ++generation.current;
    requestPending.current = true;
    setUploading(true);
    pendingCallback.current(field, true);
    try {
      const response = await upload<BrandingAssetResponse>(
        `/platform/settings/branding/assets?slot=${slot}`,
        file,
      );
      if (!mounted.current || generation.current !== operation) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const nextObjectUrl = URL.createObjectURL(file);
      objectUrl.current = nextObjectUrl;
      setLocalPreview({ assetUrl: response.url, objectUrl: nextObjectUrl });
      onChange?.(response.url);
    } catch (failure) {
      if (mounted.current && generation.current === operation)
        void message.error(t(brandingUploadErrorKey(failure)));
    } finally {
      if (mounted.current && generation.current === operation) {
        requestPending.current = false;
        setUploading(false);
        pendingCallback.current(field, false);
      }
    }
  }

  function remove() {
    if (disabled) return;
    generation.current += 1;
    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = "";
    }
    setLocalPreview(null);
    onChange?.("");
  }

  return <div data-testid={`branding-image-${field}`} className="branding-image-field">
    <ImageUploadBox
      value={preview}
      previewAlt={label}
      accept="image/png,image/jpeg"
      aspect={config.aspect}
      aspectLabel={config.aspectLabel}
      aspectPresets={config.aspectPresets}
      boxVariant={config.boxVariant}
      maxSizeBytes={5 * 1024 * 1024}
      maxOutputWidth={config.maxOutputWidth}
      disabled={disabled}
      uploading={uploading}
      removable={Boolean(value)}
      hint={t("brandingImageUploadHint")}
      onUpload={choose}
      onRemove={remove}
      onValidationError={(reason) => {
        void message.error(t(reason === "size" ? "avatarTooLarge" : "invalidAvatar"));
      }}
    />
  </div>;
}

export function BrandingPage({ canWrite }: { canWrite: boolean }) {
  const { t } = usePreferences();
  const [uploadingFields, setUploadingFields] = useState<Record<string, boolean>>({});
  const saveBlocked = Object.values(uploadingFields).some(Boolean);
  const onPendingChange = (field: string, pending: boolean) =>
    setUploadingFields(current => ({ ...current, [field]: pending }));

  return <SettingsSection section="branding" canWrite={canWrite} saveBlocked={saveBlocked} showSecondaryActions={false}>
    <Form.Item
      name={["data", "websiteName"]}
      label={t("websiteName")}
      rules={[{ required: true, whitespace: true, message: t("fieldRequired") }]}
    >
      <Input maxLength={200} />
    </Form.Item>
    <Form.Item name={["data", "githubLinkEnabled"]} label={t("githubLinkEnabled")} valuePropName="checked"><Switch /></Form.Item>
    <BrandingLinkField enabledField="githubLinkEnabled" urlField="githubLinkUrl" label={t("githubLink")} />
    <Form.Item name={["data", "helpLinkEnabled"]} label={t("helpLinkEnabled")} valuePropName="checked"><Switch /></Form.Item>
    <BrandingLinkField enabledField="helpLinkEnabled" urlField="helpLinkUrl" label={t("helpLink")} />
    {imageFields.map(([field, label, slot]) => <Form.Item key={field} name={["data", field]} label={t(label)}>
      <BrandingImageField
        field={field}
        label={t(label)}
        slot={slot}
        canWrite={canWrite}
        onPendingChange={onPendingChange}
      />
    </Form.Item>)}
    {textFields.map(([field, label, max, required]) => <Form.Item
      key={field}
      name={["data", field]}
      label={t(label)}
      rules={required ? [{ required: true, whitespace: true, message: t("fieldRequired") }] : []}
    >
      <Input maxLength={max} />
    </Form.Item>)}
    <Form.Item
      name={["data", "copyrightStartYear"]}
      label={t("copyrightStartYear")}
      rules={[
        { required: true, message: t("fieldRequired") },
        { type: "integer", min: 1900, max: 9999, message: t("invalidIntegerRange", { min: 1900, max: 9999 }) },
      ]}
    >
      <InputNumber min={1900} max={9999} precision={0} />
    </Form.Item>
  </SettingsSection>;
}

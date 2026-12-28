"use client";

import { createElement, useCallback, type ReactNode } from "react";
import { App } from "antd";
import { usePreferences } from "../providers";
import { ConfirmInputContent } from "./confirm-input-content";
import { isDeleteConfirmInputEnabled, type DeleteConfirmPolicyKey } from "./delete-confirm-policy";

export { DELETE_CONFIRM_INPUT_POLICY, isDeleteConfirmInputEnabled, type DeleteConfirmPolicyKey } from "./delete-confirm-policy";

export type ConfirmInputConfig = {
  /** Whether typed confirmation is enabled. Defaults to true when configured directly without a policy key. */
  enabled?: boolean;
  /** Exact text the user must enter to enable the confirm button. */
  expectedText: string;
  /** Custom prompt displayed above the input box. */
  prompt?: ReactNode;
  /** Custom placeholder for the input box. */
  placeholder?: string;
  /** Whether to trim surrounding whitespace before comparing. Defaults to true. */
  trim?: boolean;
  /** Whether comparison is case-sensitive. Defaults to true. */
  caseSensitive?: boolean;
};

export type ConfirmInputOption =
  | boolean
  | string
  | (Omit<ConfirmInputConfig, "expectedText"> & { expectedText?: string });

export function resolveConfirmInput(
  option: ConfirmInputOption | null | undefined,
  defaultExpectedText?: string,
  policyKey?: DeleteConfirmPolicyKey,
): ConfirmInputConfig | null {
  if (option === false) return null;
  if (option === undefined || option === null) {
    if (!isDeleteConfirmInputEnabled(policyKey)) return null;
    const expectedText = defaultExpectedText?.trim() ?? "";
    return expectedText ? { enabled: true, expectedText } : null;
  }
  if (option === true) {
    const expectedText = defaultExpectedText?.trim() ?? "";
    return expectedText ? { enabled: true, expectedText } : null;
  }
  if (typeof option === "string") {
    const expectedText = option.trim();
    return expectedText ? { enabled: true, expectedText } : null;
  }
  const enabled = option.enabled ?? (policyKey ? isDeleteConfirmInputEnabled(policyKey) : true);
  if (!enabled) return null;
  const expectedText = (option.expectedText ?? defaultExpectedText ?? "").trim();
  if (!expectedText) return null;
  return { ...option, enabled: true, expectedText };
}

type ModalConfirmConfig = Parameters<ReturnType<typeof App.useApp>["modal"]["confirm"]>[0];

export type CenteredModalConfirmConfig = ModalConfirmConfig & {
  /** Optional typed confirmation input; disabled unless explicitly configured. */
  confirmInput?: ConfirmInputConfig | false | null;
};

export function useCenteredModalConfirm() {
  const { modal } = App.useApp();
  const { t } = usePreferences();

  return useCallback(
    (config: CenteredModalConfirmConfig) => {
      const { confirmInput, content, okButtonProps, cancelButtonProps, onOk, afterClose, ...rest } = config;
      const activeInput =
        confirmInput && confirmInput.enabled !== false && confirmInput.expectedText.trim()
          ? confirmInput
          : null;

      if (!activeInput) {
        return modal.confirm({ ...rest, content, okButtonProps, cancelButtonProps, onOk, afterClose, centered: true });
      }

      const expectedText = activeInput.expectedText;
      const trim = activeInput.trim ?? true;
      const caseSensitive = activeInput.caseSensitive ?? true;
      const prompt = activeInput.prompt ?? t("deleteConfirmInputPrompt", { value: expectedText });
      const placeholder = activeInput.placeholder ?? t("deleteConfirmInputPlaceholder", { value: expectedText });
      const baseOkDisabled = Boolean(okButtonProps?.disabled);

      let matched = false;
      let submitting = false;
      let closed = false;
      let instance: ReturnType<typeof modal.confirm> | null = null;

      const handleAfterClose = () => {
        if (closed) return;
        closed = true;
        afterClose?.();
      };

      const runConfirmedOk = async () => {
        if (!matched || submitting) {
          throw new Error("confirm-input-mismatch");
        }
        submitting = true;
        try {
          await onOk?.();
        } finally {
          submitting = false;
        }
      };

      const submitFromEnter = () => {
        if (!matched || submitting || baseOkDisabled) return;
        submitting = true;
        instance?.update({
          okButtonProps: { ...okButtonProps, disabled: true, loading: true },
          cancelButtonProps: { ...cancelButtonProps, disabled: true },
        });
        Promise.resolve(onOk?.())
          .then(() => {
            submitting = false;
            instance?.destroy();
            handleAfterClose();
          })
          .catch(() => {
            submitting = false;
            instance?.update({
              okButtonProps: { ...okButtonProps, disabled: !matched || baseOkDisabled, loading: false },
              cancelButtonProps: { ...cancelButtonProps, disabled: Boolean(cancelButtonProps?.disabled) },
            });
          });
      };

      instance = modal.confirm({
        ...rest,
        centered: true,
        content: createElement(ConfirmInputContent, {
          content,
          expectedText,
          prompt,
          placeholder,
          trim,
          caseSensitive,
          onMatchChange: (nextMatched) => {
            matched = nextMatched;
            if (!submitting) {
              instance?.update({
                okButtonProps: { ...okButtonProps, disabled: !nextMatched || baseOkDisabled },
              });
            }
          },
          onSubmit: submitFromEnter,
        }),
        okButtonProps: { ...okButtonProps, disabled: true },
        cancelButtonProps,
        afterClose: handleAfterClose,
        onOk: runConfirmedOk,
      });

      return instance;
    },
    [modal, t],
  );
}

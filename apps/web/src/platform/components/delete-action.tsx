"use client";
import { useRef } from "react";
import { App, Button } from "antd";
import type { ButtonProps } from "antd";
import { ApiError } from "../api/client";
import { messageKeyFor } from "../api/errors";
import { usePreferences } from "../providers";
import type { MessageKey } from "../i18n/messages";
import { useSubmitAction } from "../forms/use-submit-action";
import { deleteErrorKeys } from "./delete-errors";
import { resolveConfirmInput, useCenteredModalConfirm, type ConfirmInputOption, type DeleteConfirmPolicyKey } from "./use-centered-modal-confirm";

/** Shared confirmation, pending state, and error feedback for versioned deletions. */
export function DeleteAction({name,onDelete,actionLabel,confirmation,confirmKey,confirmInput,disabled=false,conflictErrorKey="staleRecord",buttonType="link"}:{name:string;onDelete:()=>Promise<void>;actionLabel?:string;confirmation?:string;confirmKey?:DeleteConfirmPolicyKey;confirmInput?:ConfirmInputOption;disabled?:boolean;conflictErrorKey?:MessageKey;buttonType?:ButtonProps["type"]}) {
  const {t}=usePreferences();
  const {message}=App.useApp();
  const confirm=useCenteredModalConfirm();
  const openRef=useRef(false);
  const action=useSubmitAction({
    mapError:error=>{
      const code=error instanceof ApiError?(error.message==="fileStateConflict"?conflictErrorKey:error.message):"unavailable";
      return messageKeyFor(code,deleteErrorKeys);
    },
    onError:key=>{void message.error(t(key));},
  });
  const pending=action.pending;
  const label=actionLabel??t("deleteRecord");
  function requestDelete() {
    if(action.isPending()||disabled||openRef.current)return;
    openRef.current=true;
    confirm({
      title:confirmation??t("deleteConfirm",{name}),
      confirmInput:resolveConfirmInput(confirmInput,name,confirmKey),
      okText:label,
      cancelText:t("cancel"),
      okButtonProps:{danger:true,"aria-label":label},
      maskClosable:false,
      afterClose:()=>{openRef.current=false;},
      onOk:async()=>{
        if(action.isPending()||disabled)return;
        await action.run(onDelete);
      },
    });
  }
  return <Button type={buttonType} danger disabled={pending||disabled} onClick={requestDelete}>{label}</Button>;
}

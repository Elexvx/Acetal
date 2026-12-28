"use client";
import {accountSecurityActions} from "@/platform/auth/security-actions";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/platform/api/client";
import { ResourceTable } from "@/platform/components/resource-table";
import type { PageResult } from "@/platform/api/pagination";
import { usePreferences } from "@/platform/providers";
import { formatDateTime } from "@/platform/i18n/format";
import type { MessageKey } from "@/platform/i18n/messages";
import { useListRequest } from "@/platform/routing/use-list-request";
import { listRequestParams } from "@/platform/api/pagination";
import { EllipsisText } from "@/platform/components/ellipsis-text";
import { Button, Tooltip } from "antd";
import { useState } from "react";
import { TableActions } from "@/platform/components/table-actions";
import { EventTraceDrawer } from "@/platform/events/event-trace-drawer";
import type { EventTraceTarget } from "@/platform/events/event-trace-drawer";

type AuditEvent={id:string;actor:string;action:string;targetId:string;createdAt:string};
const events:Record<string,MessageKey>={
  ...accountSecurityActions,
  "draft.saved":"save","draft.deleted":"deleteRecord",
  "notification.broadcast":"eventTraceNotificationBroadcast",
  "feedback.created":"eventTraceFeedbackCreate","feedback.handled":"eventTraceFeedbackHandle",
  "plugin.imported":"importPlugin","plugin.installed":"installPlugin","plugin.uninstalled":"uninstallPlugin","plugin.dataDeleted":"pluginDataDeleted","plugin.installFailed":"pluginStartFailed","plugin.uninstallFailed":"unavailable",
  "module.enabled":"enableModule","module.disabled":"disableModule","module.cascadeEnabled":"enableModule","module.suspendedByDependency":"disableModule",
  "mail.PENDING":"mailLeaseExpired","mail.EXPIRED":"mailExpired","mail.FAILED":"mailFailed","mail.UNCERTAIN":"mailUncertain","mail.started":"mailStarted","mail.ACCEPTED":"mailAccepted","mail.AUTHENTICATION_FAILED":"mailAuthenticationFailed","mail.CONNECTION_FAILED":"mailConnectionFailed","mail.DELIVERY_UNCERTAIN":"mailUncertain","mail.configurationUnavailable":"mailConfigurationUnavailable",
  "sms.PENDING":"smsLeaseExpired","sms.EXPIRED":"smsExpired","sms.FAILED":"smsFailed","sms.UNCERTAIN":"smsUncertain","sms.started":"smsSending","sms.ACCEPTED":"smsAccepted","sms.AUTHENTICATION_FAILED":"smsAuthenticationFailed","sms.PROVIDER_REJECTED":"smsProviderRejected","sms.CONNECTION_FAILED":"smsConnectionFailed","sms.DELIVERY_UNCERTAIN":"smsDeliveryUncertain","sms.configurationUnavailable":"smsConfigurationUnavailable",
  "setting.update":"settingsSaved","setting.captchaUpdated":"captchaSettingsTitle","setting.smtpPasswordUpdated":"smtpReplace","setting.smtpPasswordCleared":"smtpClear","setting.smsSecretUpdated":"smsReplace","setting.smsSecretCleared":"smsClear","setting.wechatAppSecretUpdated":"replaceSecret","setting.wechatAppSecretCleared":"clearSecret",
  "account.avatarUpdated":"avatarUpdated","account.avatarRemoved":"avatarRemoved","account.forcedPasswordChanged":"passwordChanged",
  "file.orphanExpired":"fileOrphanExpired","file.uploadExpired":"fileUploadExpired","file.cleanup":"fileCleanup","file.upload":"uploadFile","file.rename":"renameFile","file.deleteRequested":"fileDeleteRequested","file.delete":"deleteRecord","file.trash":"moveToTrash","file.restore":"restoreFile","file.purgeRequested":"purgeFile","file.retentionExpired":"fileRetentionAutomatic",
  "dictionaryItem.create":"createDictionaryItem","dictionaryItem.update":"edit","dictionaryItem.delete":"deleteRecord",
  "dictionary.create":"createDictionary","dictionary.update":"edit","dictionary.delete":"deleteRecord","dictionary.import":"importDictionary",
  "profile.update":"profile","profile.values":"profile",
  "session.revoke":"logout","session.adminRevoke":"revokeOnlineSession","session.adminRevokeUser":"revokeOnlineSession",
  "user.create":"createUser","user.update":"edit","user.delete":"deleteRecord","user.profile":"profile","user.passwordReset":"resetPassword","user.fileQuota":"fileQuotaUpdated","user.roles":"assignRoles","user.organizations":"assignOrganizations","user.import.completed":"userImportTaskCompleted","user.import.failed":"userImportTaskFailed",
  "role.create":"createRole","role.update":"edit","role.delete":"deleteRecord",
  "role-preview.enter":"rolePreview","role-preview.exit":"rolePreviewExit","role-preview.blocked":"rolePreviewBlocked","role-preview.denied.readOnly":"rolePreviewBlocked","role-preview.denied.blocked":"rolePreviewBlocked","role-preview.bootstrap.grant":"rolePreview","role-preview.bootstrap.revoke":"rolePreview",
  "organization.create":"createOrganization","organization.update":"edit","organization.delete":"deleteRecord",
  "ai.provider.created":"aiProviderAdd","ai.provider.updated":"aiProviderEdit","ai.provider.deleted":"deleteRecord","ai.conversation.shared":"aiShareConversation","ai.conversation.share-updated":"aiConversationShared","ai.conversation.share-revoked":"aiShareRevoke","ai.judgment.executed":"aiResult",
  "authentication.policy.global":"authenticationSecurity","authentication.policy.role":"roleAuthenticationPolicy",
  "registration.challengeRequested":"captchaActionRegistrationSend","registration.challengeVerified":"captchaActionRegistrationVerify","registration.challengeFailed":"registrationChallengeInvalid","registration.policy.update":"registrationSaved",
  "event.replay.approved":"eventTraceReplayApproved",
  "localization.created":"createLocalizationEntry","localization.updated":"editLocalizationEntry","localization.deleted":"deleteRecord","localization.enabled":"enableLocalization","localization.disabled":"disableLocalization","localization.imported":"importLocalizationEntries","localization.bundle.imported":"importLocalizationEntries","localization.published":"publishLocalization","localization.translations.saved":"localizationSaveSelected","localization.translation.restored":"localizationRestoreDefault",
  "navigation.create":"createNavigation","navigation.update":"edit","navigation.delete":"deleteRecord","navigation.status":"status","navigation.reorder":"sortOrder",
  "payment.settings.update":"pluginPermissionPaymentCoreSettingsUpdate","payment.order.create":"initiatePayment","payment.order.query":"pluginPermissionPaymentCoreRead","payment.order.close":"close","payment.order.refund":"permissionRefund","payment.order.refund.query":"pluginPermissionPaymentCoreRefund",
  "sensitiveRolePolicy.updated":"pluginPermissionSensitiveWordsPolicyUpdate","sensitiveWord.created":"createSensitiveWord","sensitiveWord.updated":"editSensitiveWord","sensitiveWord.deleted":"deleteRecord","sensitiveWord.enabled":"enableSensitiveWord","sensitiveWord.disabled":"disableSensitiveWord","sensitiveWord.imported":"importSensitiveWords",
};

function auditCategoryKey(action: string): MessageKey {
  if (action.startsWith("draft.") || action.startsWith("account.")) return "account";
  if (action.startsWith("feedback.")) return "feedback";
  if (action.startsWith("notification.")) return "notificationCenter";
  if (action.startsWith("module.") || action.startsWith("plugin.")) return "modules";
  if (action.startsWith("mail.")) return "mailDeliveries";
  if (action.startsWith("sms.")) return "smsDeliveries";
  if (action.startsWith("setting.smtp")) return "smtpSettings";
  if (action.startsWith("setting.sms")) return "smsSettings";
  if (action.startsWith("setting.wechat")) return "wechatSettings";
  if (action.startsWith("setting.captcha")) return "captchaSettingsTitle";
  if (action.startsWith("setting.")) return "systemSettings";
  if (action.startsWith("file.")) return "myFiles";
  if (action.startsWith("dictionaryItem.")) return "dictionaryItems";
  if (action.startsWith("dictionary.")) return "dictionaries";
  if (action.startsWith("session.")) return "mySessions";
  if (action.startsWith("role-preview.")) return "rolePreview";
  if (action.startsWith("role.")) return "roles";
  if (action.startsWith("organization.")) return "organizations";
  if (action.startsWith("mfa.")) return "mfaTitle";
  if (action.startsWith("ai.")) return "aiManagement";
  if (action.startsWith("authentication.") || action.startsWith("login.")) return "authenticationSecurity";
  if (action.startsWith("registration.")) return "registrationSettingsTitle";
  if (action.startsWith("event.")) return "eventOutbox";
  if (action.startsWith("localization.")) return "localizationManagement";
  if (action.startsWith("navigation.")) return "navigationManagement";
  if (action.startsWith("payment.")) return "paymentManagement";
  if (action.startsWith("profile.")) return "profile";
  if (action.startsWith("sensitiveWord.") || action.startsWith("sensitiveRolePolicy.")) return "sensitiveWords";
  return "users";
}

function auditEventKey(action: string): MessageKey | null {
  if (events[action]) return events[action];
  if (action.startsWith("mail.localTest.") || action.startsWith("sms.localTest.")) return "permissionTestConnection";
  if (action.startsWith("role-preview.denied.")) return "rolePreviewBlocked";
  if (action.startsWith("role-preview.bootstrap.")) return "rolePreview";
  if (action.startsWith("role.pluginPermission.bootstrap:")) return "permissions";
  return null;
}

export function AuditPage({ canTraceEvents = false }: { canTraceEvents?: boolean }) {
  const {t,locale}=usePreferences();
  const [traceTarget,setTraceTarget]=useState<EventTraceTarget|null>(null);
  const [request,setRequest]=useListRequest();
  const query=useQuery({queryKey:["audit",request],staleTime:0,queryFn:({signal})=>api<PageResult<AuditEvent>>(`/platform/audit?${listRequestParams(request)}`,{signal})});
  const actionLabel=(event:AuditEvent)=>{
    const key=auditEventKey(event.action);
    return `${t(auditCategoryKey(event.action))} · ${key?t(key):event.action}`;
  };
  return <><div className="audit-page"><ResourceTable<AuditEvent> result={query.data} loading={query.isFetching} error={query.error} request={request} onChange={setRequest} onRetry={()=>void query.refetch()} columns={[
    {title:t("eventTime"),dataIndex:"createdAt",width:200,valueType:"dateTimeRange",ellipsis:{showTitle:false},render:(_,event)=><EllipsisText text={formatDateTime(event.createdAt,locale,{dateStyle:"medium",timeStyle:"medium"})}/>},
    {title:t("actor"),dataIndex:"actor",search:true,ellipsis:{showTitle:false},render:(_,event)=><EllipsisText text={event.actor}/>},
    {title:t("actions"),dataIndex:"action",search:true,ellipsis:{showTitle:false},render:(_,event)=><Tooltip title={event.action}><span><EllipsisText text={actionLabel(event)}/></span></Tooltip>},
    {title:t("targetId"),dataIndex:"targetId",search:true,ellipsis:{showTitle:false},render:(_,event)=><EllipsisText text={event.targetId}/>},
    ...(canTraceEvents ? [{title:t("eventTraceTitle"),key:"trace",valueType:"option" as const,search:false,render:(_:unknown,event:AuditEvent)=><TableActions><Button type="link" size="small" data-testid={`event-trace-audit-${event.id}`} onClick={()=>setTraceTarget({kind:"operation",auditId:event.id})}>{t("eventTraceOpen")}</Button></TableActions>}] : []),
  ]}/></div>{traceTarget && <EventTraceDrawer target={traceTarget} onClose={()=>setTraceTarget(null)}/>}</>;
}

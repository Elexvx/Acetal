"use client";
import {useEffect,useState} from "react";
import {App} from "antd";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {api,apiBlob,ApiError,getAuthorizationContext,mutate,upload} from "@/platform/api/client";
import {accountAvatarKey,useAccountAvatar,type AccountAvatarData} from "@/platform/components/account-avatar";
import {ImageUploadBox} from "@/platform/components/media-upload";
import {QueryFailure} from "@/platform/components/query-failure";
import {usePreferences} from "@/platform/providers";
import type {MessageKey} from "@/platform/i18n/messages";
import {localizeProfileFieldLabel} from "@/platform/profile-fields/localization";
import {FeedbackBubble} from "@/platform/components/feedback-bubble";
import {useSubmitAction} from "@/platform/forms/use-submit-action";

const avatarErrorKeys:Record<string,MessageKey>={avatarRequired:"avatarRequired",forbidden:"forbidden",invalidImage:"invalidAvatar",unsupportedImage:"invalidAvatar",imageTooLarge:"avatarTooLarge",imageDimensionsExceeded:"avatarDimensions",staleRecord:"staleRecord",fileQuotaExceeded:"fileQuotaExceeded",uploadRateLimited:"uploadRateLimited",uploadTimeout:"fileUploadExpired"};

function avatarError(error:unknown):MessageKey{
 const code=error instanceof ApiError?error.message:"";
 return avatarErrorKeys[code]??"unavailable";
}

export function AvatarEditor({size=64}:{size?:number}){
 const {t}=usePreferences(),{message}=App.useApp(),client=useQueryClient(),query=useAccountAvatar();
 const schema=useQuery({queryKey:["account-profile-fields"],queryFn:({signal})=>api<{data:{fields:{key:string;label:string;custom?:boolean;description:string;visible:boolean;required:boolean}[]}}>("/account/profile-fields",{signal}),staleTime:0,refetchOnWindowFocus:true});
 const rule=schema.data?.data.fields.find(field=>field.key==="avatarUrl");
 const [activeAction,setActiveAction]=useState<"upload"|"remove"|null>(null);
 const action=useSubmitAction({mapError:avatarError});

 const revision=getAuthorizationContext()?.revision??null;
 const hasAvatar=Boolean(query.data?.fileId||query.data?.generated);
 const contentQuery=useQuery({
  queryKey:[...accountAvatarKey,"content",query.data?.fileId??null,query.data?.version??null,revision],
  enabled:hasAvatar&&typeof query.data?.version==="number",
  queryFn:({signal})=>apiBlob(`/account/avatar/content?version=${query.data!.version}`,{signal}),
 });
 const [previewUrl,setPreviewUrl]=useState<string>("");
 useEffect(()=>{
  if(!hasAvatar||!contentQuery.data){setPreviewUrl("");return;}
  const url=URL.createObjectURL(contentQuery.data);
  setPreviewUrl(url);
  return()=>URL.revokeObjectURL(url);
 },[contentQuery.data,hasAvatar]);

 async function change(kind:"upload"|"remove",file?:File){
  const account=query.data;
  if(action.isPending()||!account||!schema.data||schema.error||rule?.visible===false||(kind==="remove"&&rule?.required))return;
  if(kind==="upload"&&!file)return;
  if(file&&file.size>5*1024*1024){action.setError("avatarTooLarge");return;}
  setActiveAction(kind);
  await action.run(async()=>{
   let failure:unknown;
   try{
    const path=`/account/avatar?version=${account.version}`;
    let next:AccountAvatarData;
    if(kind==="upload"){
     if(!file)return false;
     next=await upload<AccountAvatarData>(path,file);
    }else next=await mutate<AccountAvatarData>(path,"DELETE");
    client.setQueryData(accountAvatarKey,next);
    void message.success(t(kind==="upload"?"avatarUpdated":"avatarRemoved"));
   }catch(cause){failure=cause;}
   const refreshes=await Promise.allSettled([
    client.invalidateQueries({queryKey:accountAvatarKey}),
    client.invalidateQueries({queryKey:["files"]}),
    client.invalidateQueries({queryKey:["profile-completion"]}),
    client.invalidateQueries({queryKey:["account-profile-fields"]}),
   ]);
   if(failure)throw failure;
   const refreshFailure=refreshes.find(result=>result.status==="rejected");
   if(refreshFailure?.status==="rejected")throw refreshFailure.reason;
  });
  setActiveAction(null);
 }

 if(rule?.visible===false)return null;
 const profileLayout=size>=144;
 const label=rule?localizeProfileFieldLabel(rule,t):t("avatar");
 const disabled=action.pending||!query.data||!!query.error||!schema.data||!!schema.error;

 return <section aria-label={t("avatar")} className={profileLayout?"account-profile-avatar-editor":"mb-4"}>
  {rule&&<p>{label}{rule.required?" *":""}{rule.description?` — ${rule.description}`:""}</p>}
  <ImageUploadBox
   value={previewUrl}
   previewAlt={t("avatar")}
   accept="image/png,image/jpeg"
   aspect={1}
   aspectLabel="1:1"
   shape="round"
   boxVariant="square"
   maxSizeBytes={5*1024*1024}
   maxOutputWidth={512}
   disabled={disabled}
   uploading={activeAction==="upload"}
   removable={Boolean(query.data?.fileId)&&!rule?.required}
   hint={t("avatarHint")}
   onUpload={file=>change("upload",file)}
   onRemove={()=>change("remove")}
   onValidationError={reason=>{void message.error(t(reason==="size"?"avatarTooLarge":"invalidAvatar"));}}
  />
  {rule?.required&&<p>{t("avatarRequired")}</p>}
  {schema.error&&<QueryFailure title={t("unavailable")} pending={schema.isFetching} onRetry={()=>void schema.refetch()}/>}
  {query.error&&<QueryFailure title={t("unavailable")} pending={query.isFetching} onRetry={()=>void query.refetch()}/>}
  <FeedbackBubble id="account-avatar-error" content={action.errorMessage}/>
 </section>;
}

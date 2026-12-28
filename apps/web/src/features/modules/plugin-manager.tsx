import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Input, Modal, Radio, Space, Typography } from 'antd';
import { api, mutate, upload } from '@/platform/api/client';
import { usePreferences } from '@/platform/providers';
import { PlatformDrawer } from '@/platform/components/platform-drawer';
import { FileDropUpload } from '@/platform/components/media-upload';
import { resolveConfirmInput, useCenteredModalConfirm, type ConfirmInputOption } from '@/platform/components/use-centered-modal-confirm';
import type { PluginView } from '@/platform/modules/plugin-runtime';

export type PluginPlan={moduleId:string;kind:string;revision:string;install:string[];reuse:string[];enable:string[];remove:string[];blockers:string[];dataMode:'PRESERVE'|'DELETE';dataDeletionSupported:boolean;data:{label:string;count:number}[]};
export type MarketplaceItem={id:string;name:string;version:string;description:string;category:string;dependencies:string[];sha256:string;sizeBytes:number;core:boolean;downloaded:boolean;installed:boolean;enabled:boolean;localVersion:string|null;updateAvailable:boolean};
export type MarketplaceCatalog={configured:boolean;registryUrl:string;generatedAt:string|null;error:string|null;lifecycleChangesAllowed:boolean;lifecycleBlockReason:string|null;plugins:MarketplaceItem[]};
type MarketplaceDownloadResult={moduleId:string;downloaded:string[];plugins:PluginView[]};
type Operation={id:string;status:string;step:string;errorCode?:string};
type PluginManagerOptions={deleteDataConfirmInput?:ConfirmInputOption;uninstallConfirmInput?:ConfirmInputOption;marketplaceEnabled?:boolean};

export function usePluginManager(canInstall:boolean,canUninstall:boolean,options:PluginManagerOptions={}){
 const {t}=usePreferences();const {message}=App.useApp();const confirmModal=useCenteredModalConfirm();const client=useQueryClient();
 const [importOpen,setImportOpen]=useState(false);const [importFile,setImportFile]=useState<File|null>(null);
 const [confirmation,setConfirmation]=useState('');
 const [plan,setPlan]=useState<PluginPlan|null>(null);const [operation,setOperation]=useState<Operation|null>(null);const [pending,setPending]=useState(false);
 const [downloadingId,setDownloadingId]=useState<string|null>(null);
 const query=useQuery({queryKey:['plugins'],queryFn:({signal})=>api<PluginView[]>('/platform/modules/plugins',{signal})});
 const marketplaceQuery=useQuery({
  queryKey:['plugin-marketplace'],
  queryFn:({signal})=>api<MarketplaceCatalog>('/platform/modules/plugins/marketplace',{signal}),
  enabled:Boolean(options.marketplaceEnabled),
  staleTime:30_000,
 });
 const lifecycleChangesAllowed=query.isSuccess&&(query.data.length===0||query.data.every(plugin=>plugin.lifecycleChangesAllowed));
 const lifecycleBlockReason=query.data?.find(plugin=>!plugin.lifecycleChangesAllowed)?.lifecycleBlockReason??null;
 const refresh=async()=>{await Promise.all([client.invalidateQueries({queryKey:['plugins']}),client.invalidateQueries({queryKey:['plugin-marketplace']}),client.invalidateQueries({queryKey:['modules']}),client.invalidateQueries({queryKey:['session']}),client.invalidateQueries({queryKey:['navigation-runtime']}),client.invalidateQueries({queryKey:['plugin-frontend']}),client.invalidateQueries({queryKey:['permission-catalog']})]);window.dispatchEvent(new Event('acetal:modules-changed'));};
 const refreshMarketplace=async()=>{
  try{
   const fresh=await api<MarketplaceCatalog>('/platform/modules/plugins/marketplace?refresh=true');
   client.setQueryData(['plugin-marketplace'],fresh);
  }catch(e){
   void message.error(t(e instanceof Error?e.message:'marketplaceUnavailable'));
  }
 };
 const prepare=async(id:string,kind:'install'|'uninstall',dataMode:'PRESERVE'|'DELETE'='PRESERVE')=>{setPending(true);setOperation(null);setConfirmation('');try{setPlan(await mutate<PluginPlan>(`/platform/modules/plugins/${encodeURIComponent(id)}/${kind}-plan${kind==='uninstall'?`?dataMode=${dataMode}`:''}`,'POST'));}catch(e){void message.error(t(e instanceof Error?e.message:'unavailable'));}finally{setPending(false);}};
 const downloadAndInstall=async(id:string)=>{
  if(pending||downloadingId||!canInstall)return;
  setPending(true);setDownloadingId(id);setOperation(null);setConfirmation('');
  try{
   await mutate<MarketplaceDownloadResult>(`/platform/modules/plugins/marketplace/${encodeURIComponent(id)}/download`,'POST');
   await refresh();
   setPlan(await mutate<PluginPlan>(`/platform/modules/plugins/${encodeURIComponent(id)}/install-plan`,'POST'));
  }catch(e){
   void message.error(t(e instanceof Error?e.message:'marketplaceUnavailable'));
  }finally{
   setDownloadingId(null);setPending(false);
  }
 };
 const canExecutePlan=plan?.kind==='INSTALL'?canInstall:canUninstall;
 const execute=async()=>{if(!plan||pending||!canExecutePlan)return;setPending(true);try{
  let op=await mutate<Operation>(`/platform/modules/plugins/${encodeURIComponent(plan.moduleId)}/${plan.kind==='INSTALL'?'install':'uninstall'}`,'POST',{revision:plan.revision,dataMode:plan.dataMode,confirmation:plan.dataMode==='DELETE'?confirmation:undefined});setOperation(op);
  while(op.status==='QUEUED'||op.status==='RUNNING'){await new Promise(resolve=>setTimeout(resolve,700));op=await api<Operation>(`/platform/modules/plugins/operations/${op.id}`);setOperation(op);}
  await refresh();if(op.status==='SUCCEEDED'){void message.success(t('settingsSaved'));setPlan(null);}else void message.error(t(op.errorCode??'pluginStartFailed'));
 }catch(e){void message.error(t(e instanceof Error?e.message:'unavailable'));}finally{setPending(false);}};
 const requestExecute=()=>{if(!plan)return;if(plan.dataMode==='DELETE'){confirmModal({title:t('pluginDeleteDataConfirm'),content:t('pluginDeleteDataWarning'),confirmInput:resolveConfirmInput(options.deleteDataConfirmInput,plan.moduleId,'plugins.delete-data'),okText:t('pluginDeleteData'),okButtonProps:{danger:true},cancelText:t('cancel'),maskClosable:false,onOk:()=>execute()});return;}if(plan.kind==='UNINSTALL'){confirmModal({title:t('uninstallPlugin'),content:<Space orientation="vertical"><Typography.Text>{names([plan.moduleId])}</Typography.Text><Typography.Text>{t('pluginKeepData')}</Typography.Text><Typography.Text type="secondary">{t('pluginDataRetained')}</Typography.Text></Space>,confirmInput:resolveConfirmInput(options.uninstallConfirmInput,plan.moduleId,'plugins.uninstall'),okText:t('uninstallPlugin'),cancelText:t('cancel'),maskClosable:false,onOk:()=>execute()});return;}void execute();};
 const submitImport=async()=>{if(!importFile||pending)return;setPending(true);try{await upload('/platform/modules/plugins/import',importFile);await refresh();void message.success(t('pluginImported'));setImportOpen(false);setImportFile(null);}catch(e){void message.error(t(e instanceof Error?e.message:'unavailable'));}finally{setPending(false);}};
 const controls=<>{canInstall&&<Button loading={pending} disabled={!lifecycleChangesAllowed} onClick={()=>{setImportFile(null);setImportOpen(true);}}>{t('importPlugin')}</Button>}<Modal open={importOpen} title={t('importPlugin')} centered destroyOnHidden onCancel={()=>{if(!pending){setImportOpen(false);setImportFile(null);}}} footer={<Space><Button disabled={pending} onClick={()=>{setImportOpen(false);setImportFile(null);}}>{t('cancel')}</Button><Button type="primary" loading={pending} disabled={!importFile} onClick={()=>void submitImport()}>{t('confirm')}</Button></Space>}><FileDropUpload file={importFile} accept=".acetal-plugin.zip,.zip" disabled={pending} uploading={pending} ariaLabel={t('importPlugin')} hint=".acetal-plugin.zip / .zip" onSelect={picked=>setImportFile(picked)} onRemove={()=>setImportFile(null)}/></Modal></>;
 const names=(ids:string[])=>ids.map(id=>query.data?.find(p=>p.id===id)?.name??id).join('、')||'—';
 const drawer=<PlatformDrawer open={!!plan} title={t(plan?.kind==='INSTALL'?'installPlugin':'uninstallPlugin')} onClose={()=>{if(!pending)setPlan(null);}} footer={<Button type="primary" loading={pending} danger={plan?.dataMode==='DELETE'} disabled={pending||!canExecutePlan||!!plan?.blockers.length||plan?.dataMode==='DELETE'&&confirmation!==plan.moduleId} onClick={requestExecute}>{t('confirm')}</Button>}>
  {plan&&<Space orientation="vertical" className="w-full" size="middle">
   <Typography.Text strong>{names([plan.moduleId])}</Typography.Text>
   {plan.blockers.map(reason=><Alert key={reason} type="error" showIcon title={t(reason.split(':')[0])} description={reason.includes(':')?names(reason.split(':')[1].split(',')):undefined}/>)}
   <Space orientation="vertical">{(plan.kind==='INSTALL'?[['pluginWillInstall',plan.install],['pluginWillReuse',plan.reuse],['pluginWillEnable',plan.enable]]:[['pluginWillRemove',plan.remove]]).map(([label,ids])=><Typography.Text key={label as string}>{t(label as string)}：{names(ids as string[])}</Typography.Text>)}</Space>
   {plan.kind==='UNINSTALL'&&<>
    <Typography.Text strong>{t('pluginUninstallData')}</Typography.Text>
    <Radio.Group value={plan.dataMode} disabled={pending} onChange={event=>void prepare(plan.moduleId,'uninstall',event.target.value)}>
     <Space orientation="vertical"><Radio value="PRESERVE">{t('pluginKeepData')}</Radio><Radio value="DELETE" disabled={!plan.dataDeletionSupported}>{t('pluginDeleteData')}</Radio></Space>
    </Radio.Group>
    {!plan.dataDeletionSupported&&<Typography.Text type="secondary">{t('pluginDataDeletionUnsupported')}</Typography.Text>}
    {plan.dataMode==='PRESERVE'?<Typography.Text type="secondary">{t('pluginDataRetained')}</Typography.Text>:<>
     <Alert type="warning" showIcon title={t('pluginDeleteDataWarning')}/>
     {plan.data.map((item,index)=><Typography.Text key={index}>{t(item.label)}：{item.count}</Typography.Text>)}
     <Typography.Text>{t('pluginDeleteDataHint',{id:plan.moduleId})}</Typography.Text>
     <Input aria-label={t('pluginDeleteDataHint',{id:plan.moduleId})} value={confirmation} disabled={pending} onChange={event=>setConfirmation(event.target.value)} autoComplete="off"/>
    </>}
   </>}
   {operation&&<Alert type={operation.status==='FAILED'?'error':'info'} title={t(operation.status==='FAILED'?operation.errorCode??'pluginStartFailed':'pluginProcessing')} description={operation.status==='FAILED'?operation.step:names([plan.moduleId])}/>}
  </Space>}
 </PlatformDrawer>;
 return {query,marketplaceQuery,refreshMarketplace,downloadAndInstall,downloadingId,controls,drawer,prepare,pending,lifecycleChangesAllowed,lifecycleBlockReason};
}

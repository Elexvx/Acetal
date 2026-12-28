/** 在一次性 QA 用真实页面和接口验证草稿，不调用外部供应商。
 * Verify drafts through real pages and APIs in disposable QA, without external-provider calls. */
import assert from 'node:assert/strict';
import {expect as baseExpect} from '@playwright/test';
import {responseFor,confirmReload} from './ci-browser-extra-components.mjs';
const expect=baseExpect.configure({timeout:20000});

export async function verifyProfileDraft({page,admin,write,record}) {
  const path='/api/account/profile',valuesPath='/api/account/profile-values';
  const read=async()=>{const p=await write(admin,path,'GET'),v=await write(admin,valuesPath,'GET');assert.equal(p.status(),200);assert.equal(v.status(),200);return {p:await p.json(),v:await v.json()};};
  const original=await read();let changed=false;const errors=[];
  const payload=(p,v,name)=>({displayName:name,realName:p.realName,birthMonth:p.birthMonth,region:p.region,version:p.version,schemaVersion:p.schemaVersion,profileValuesSchemaVersion:v.schemaVersion,profileValues:v.values});
  try {
    await page.goto('/dashboard/account-security');
    const form=page.locator('#account-profile'),name=form.locator('input[id$="_displayName"]');
    await expect(name).toHaveCount(1);await name.fill('CI_LOCAL_PROFILE');
    const remote=await write(admin,path,'PUT',payload(original.p,original.v,'CI_REMOTE_PROFILE'));assert.equal(remote.status(),200);changed=true;
    const conflict=responseFor(page,path,'PUT'),fresh=responseFor(page,path,'GET'),freshValues=responseFor(page,valuesPath,'GET');
    await form.locator('button[type=submit]').click();const rejected=await conflict;assert.equal(rejected.status(),409);
    assert.equal(rejected.request().postDataJSON().version,original.p.version);
    assert.equal((await fresh).status(),200);assert.equal((await freshValues).status(),200);await expect(name).toHaveValue('CI_LOCAL_PROFILE');
    assert.equal((await read()).p.displayName,'CI_REMOTE_PROFILE');
    for(let i=0;i<2;i++) {
      await form.getByRole('button',{name:'重新载入配置',exact:true}).click();
      const reload=responseFor(page,path,'GET'),values=responseFor(page,valuesPath,'GET');await confirmReload(page);
      assert.equal((await reload).status(),200);assert.equal((await values).status(),200);await expect(name).toHaveValue('CI_REMOTE_PROFILE');
      if(i===0)await name.fill('CI_DISCARD_PROFILE');
    }
    await name.fill('CI_SAVED_PROFILE');
    const saved=responseFor(page,path,'PUT');await form.locator('button[type=submit]').click();assert.equal((await saved).status(),200);
    await expect(form.locator('button[type=submit]')).toBeEnabled();
    // 再保存验证成功后的快照版本已更新，不依靠整页刷新。
    // Save again to prove the post-save snapshot version advances without a full-page refresh.
    await name.fill('CI_SAVED_PROFILE_2');const again=responseFor(page,path,'PUT');await form.locator('button[type=submit]').click();assert.equal((await again).status(),200);
    await expect(form.locator('button[type=submit]')).toBeEnabled();await name.fill('CI_CANCEL_PROFILE');
    await page.goto('/dashboard/home');await page.goto('/dashboard/account-security');await expect(name).toHaveValue('CI_SAVED_PROFILE_2');
    await record('Real profile conflict refetch preserves draft; reload, repeated save and route cancellation isolate edits',page);
  }catch(error){errors.push(error);}finally{
    if(changed)try{const current=await read();assert.equal((await write(admin,path,'PUT',payload(current.p,current.v,original.p.displayName))).status(),200);}catch(error){errors.push(error);}
  }
  if(errors.length)throw new AggregateError(errors,'Profile draft verification or restoration failed');
}

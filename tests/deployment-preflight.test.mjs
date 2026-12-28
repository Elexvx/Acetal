// 用合成环境验证离线预检与脱敏失败，不访问部署或真实密钥。
// Verify offline preflight and redacted failures with synthetic environments only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const baseline = {
  ACETAL_DB_BOOTSTRAP_PASSWORD:'synthetic-bootstrap', ACETAL_DB_MIGRATION_PASSWORD:'synthetic-migration',
  ACETAL_DB_PASSWORD:'synthetic-runtime', ACETAL_BOOTSTRAP_PASSWORD:'synthetic-admin',
  ACETAL_OFFICE_WORKER_TOKEN:'test-only-worker-token-32-characters', ACETAL_COOKIE_SECURE:'true',
  ACETAL_SECRET_KEYS:`primary=${Buffer.alloc(32,7).toString('base64')}`,
};
function run(changes={}) {
  const result=spawnSync('python3',['scripts/deployment-preflight.py'],{encoding:'utf8',env:{PATH:process.env.PATH,...baseline,...changes}});
  assert.equal(result.error,undefined);const report=JSON.parse(result.stdout);
  for(const value of Object.values({...baseline,...changes}).filter(v=>v.length>12)) assert.equal((result.stdout+result.stderr).includes(value),false);
  return {code:result.status,report};
}
test('standard configuration is valid but retains explicit on-site gates',()=>{
  const {code,report}=run();assert.equal(code,0);assert.equal(report.status,'configuration-valid');assert.equal(report.requiresOnSiteVerification.length,6);
});
test('missing and shared credentials fail without leaking values',()=>{
  for(const change of [{ACETAL_DB_PASSWORD:''},{ACETAL_DB_PASSWORD:baseline.ACETAL_DB_MIGRATION_PASSWORD},{ACETAL_OFFICE_WORKER_TOKEN:'short'},{ACETAL_COOKIE_SECURE:'false'},{ACETAL_METRICS_TOKEN:'short'}])assert.equal(run(change).code,1);
});
test('keyring validation rejects malformed, duplicate, wrong-length and missing active keys',()=>{
  for(const keys of ['', 'primary=invalid!', `primary=${Buffer.alloc(31).toString('base64')}`, `${baseline.ACETAL_SECRET_KEYS},${baseline.ACETAL_SECRET_KEYS}`])assert.equal(run({ACETAL_SECRET_KEYS:keys}).code,1);
  assert.equal(run({ACETAL_SECRET_ACTIVE_KEY:'absent'}).code,1);
  assert.equal(run({ACETAL_SECRET_KEYS:Array.from({length:17},(_,i)=>`key${i}=${Buffer.alloc(32,7).toString('base64')}`).join(','),ACETAL_SECRET_ACTIVE_KEY:'key0'}).code,1);
  assert.equal(run({ACETAL_OFFICE_WORKER_TOKEN:'x'.repeat(257)}).code,1);
  assert.equal(run({ACETAL_SECRET_KEYS:`old=${Buffer.alloc(32,8).toString('base64')},${baseline.ACETAL_SECRET_KEYS}`}).code,0);
});
test('custom network must keep edge in subnet outside the allocation pool',()=>{
  for(const change of [{ACETAL_EDGE_ADDRESS:'172.30.78.1'},{ACETAL_EDGE_ADDRESS:'172.30.78.129'},{ACETAL_EDGE_ADDRESS:'172.30.79.2'},{ACETAL_PROXY_POOL:'192.168.1.0/24'},{ACETAL_EDGE_ADDRESS:'bad'}])assert.equal(run(change).code,1);
  assert.equal(run({ACETAL_PROXY_SUBNET:'10.45.0.0/24',ACETAL_PROXY_POOL:'10.45.0.128/25',ACETAL_EDGE_ADDRESS:'10.45.0.2'}).code,0);
});

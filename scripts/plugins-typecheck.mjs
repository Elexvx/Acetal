/**
 * 发现插件与 SDK 示例并用临时配置统一类型检查，复用宿主 Umi 类型和依赖以避免工作区解析差异造成漏检。
 * Discover plugins and SDK examples for unified type checking with a temporary configuration, reusing host Umi types and dependencies to avoid gaps caused by workspace resolution differences.
 */
import {mkdirSync,writeFileSync,existsSync,lstatSync,unlinkSync,symlinkSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const find=(dir)=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()&&e.name!=='dist'&&e.name!=='node_modules'?find(path.join(dir,e.name)):e.isFile()&&e.name==='plugin.json'?[dir]:[]);
const ensureSymlink=(from,to)=>{if(existsSync(to))return;try{lstatSync(to);unlinkSync(to);}catch{}symlinkSync(from,to,'dir');};
const preparation=spawnSync(process.execPath,[path.join(root,'scripts/web-typecheck.mjs')],{cwd:root,stdio:'inherit'});if(preparation.status!==0)process.exit(preparation.status??1);
const dirs=find(path.join(root,'plugins'));
for(const dir of dirs){ensureSymlink(path.join(root,'apps/web/node_modules'),path.join(dir,'frontend/node_modules'));}
const sharedFrontend=path.join(root,'plugins/sdk/frontend');
const sharedFrontendModules=path.join(sharedFrontend,'node_modules');
ensureSymlink(path.join(root,'apps/web/node_modules'),sharedFrontendModules);
const dir=path.join(root,'.runtime/plugin-work');mkdirSync(dir,{recursive:true});const config=path.join(dir,'plugins-tsconfig.json');
 writeFileSync(config,JSON.stringify({extends:path.join(root,'apps/web/tsconfig.json'),include:[path.join(root,'apps/web/src/.umi/**/*.ts'),path.join(root,'apps/web/src/**/*.d.ts'),path.join(sharedFrontend,'**/*'),...dirs.map(d=>path.join(d,'frontend/**/*'))],exclude:[path.join(sharedFrontend,'node_modules'),...dirs.flatMap(d=>[path.join(d,'dist'),path.join(d,'frontend/node_modules')])]},null,2));
const result=spawnSync(process.execPath,[path.join(root,'apps/web/node_modules/typescript/bin/tsc'),'--noEmit','-p',config],{cwd:root,stdio:'inherit'});process.exit(result.status??1);

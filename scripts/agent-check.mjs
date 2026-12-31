/* 面向 AI Coding Agent 的分级验证入口（L1 快检 / L2 单测与格式 / L3 构建与运行时）。
 * Tiered verification runner for AI Coding Agents (L1 fast gates, L2 unit tests & format, L3 build & runtime).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tier = (process.argv[2] ?? 'l1').toLowerCase();

const tiers = {
  l1: [
    ['check:quality', ['pnpm', 'check:quality']],
    ['test:module-boundaries', ['pnpm', 'test:module-boundaries']],
    ['typecheck', ['pnpm', 'typecheck']],
    ['plugins:typecheck', ['pnpm', 'plugins:typecheck']],
  ],
  l2: [
    ['test', ['pnpm', 'test']],
    ['typecheck', ['pnpm', 'typecheck']],
    ['plugins:typecheck', ['pnpm', 'plugins:typecheck']],
  ],
  l3: [
    ['status', ['pnpm', 'status']],
    ['db:schema-smoke', ['pnpm', 'db:schema-smoke']],
    ['test:module-packages', ['pnpm', 'test:module-packages']],
    ['build', ['pnpm', 'build']],
    ['verify:web-output', ['pnpm', 'verify:web-output']],
  ],
};

if (!Object.hasOwn(tiers, tier)) {
  console.error(`Unknown verification tier "${tier}". Use one of: l1, l2, l3.`);
  process.exit(2);
}

const summary = [];
const startedAll = Date.now();

for (const [label, [cmd, ...args]] of tiers[tier]) {
  const started = Date.now();
  process.stdout.write(`\n[agent:${tier}] ==> ${label}\n`);
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  const durationMs = Date.now() - started;
  const passed = result.status === 0;
  summary.push({ step: label, passed, exitCode: result.status ?? 1, durationMs });
  if (!passed) {
    console.error(`\n[agent:${tier}] FAILED at "${label}" (${durationMs}ms)`);
    console.log(JSON.stringify({ tier, passed: false, totalMs: Date.now() - startedAll, summary }, null, 2));
    process.exit(result.status ?? 1);
  }
}

console.log(
  `\n[agent:${tier}] ALL ${summary.length} CHECKS PASSED (${Date.now() - startedAll}ms)\n` +
    JSON.stringify({ tier, passed: true, totalMs: Date.now() - startedAll, summary }, null, 2),
);

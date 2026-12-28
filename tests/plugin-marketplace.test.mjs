import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writePluginRuntimeBundle } from '../scripts/plugin-runtime-lock.mjs';

function seedPlugin(root, id, version, payload, dependencies = []) {
  const dist = path.join(root, id, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(
    path.join(root, id, 'plugin.json'),
    JSON.stringify({
      id,
      name: id.toUpperCase(),
      version,
      description: `${id} plugin`,
      dependencies: dependencies.map(dep => ({ id: dep, version: '1.0.0' })),
    }),
  );
  const archive = path.join(dist, `${id}-${version}.acetal-plugin.zip`);
  writeFileSync(archive, payload);
  return createHash('sha256').update(payload).digest('hex');
}

test('writePluginRuntimeBundle with coreOnly excludes optional plugins from server bundle', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'acetal-core-bundle-'));
  try {
    const pluginsDir = path.join(temp, 'plugins');
    const outDir = path.join(temp, 'bundle');
    mkdirSync(pluginsDir, { recursive: true });
    writeFileSync(path.join(pluginsDir, 'bootstrap.json'), JSON.stringify(['directory']));
    const coreDigest = seedPlugin(pluginsDir, 'directory', '1.0.0', Buffer.from('core-dir'));
    seedPlugin(pluginsDir, 'feedback', '1.0.0', Buffer.from('optional-feedback'));

    const lock = writePluginRuntimeBundle(pluginsDir, outDir, { coreOnly: true });
    assert.deepEqual(lock.plugins, [{ id: 'directory', version: '1.0.0', digest: coreDigest }]);
    assert.equal(existsSync(path.join(outDir, 'directory', 'dist', 'directory-1.0.0.acetal-plugin.zip')), true);
    assert.equal(existsSync(path.join(outDir, 'feedback')), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

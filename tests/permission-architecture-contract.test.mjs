import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { languages, loadLocaleMessages } from '../apps/web/src/platform/i18n/messages.ts';

const ROOT = process.cwd();
const PLUGINS_DIR = path.join(ROOT, 'plugins');

function read(rel) {
  return readFileSync(path.join(ROOT, rel), 'utf8');
}

function listPluginManifests() {
  return readdirSync(PLUGINS_DIR)
    .filter(id => existsSync(path.join(PLUGINS_DIR, id, 'plugin.json')))
    .sort()
    .map(id => ({
      id,
      manifest: JSON.parse(readFileSync(path.join(PLUGINS_DIR, id, 'plugin.json'), 'utf8')),
    }));
}

function walkFiles(dir, extensions) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'target', '.umi', '.umi-production'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, extensions));
    else if (extensions.some(ext => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

test('RoleService PLATFORM_CORE_MODULES matches plugins/module-tiers.json platformCore 1-to-1', () => {
  const tiers = JSON.parse(read('plugins/module-tiers.json'));
  const roleService = read('plugins/directory/backend/src/main/java/com/acetal/plugins/directory/roles/RoleService.java');
  const block = roleService.match(/PLATFORM_CORE_MODULES\s*=\s*Set\.of\(([\s\S]*?)\);/);
  assert.ok(block, 'RoleService must declare PLATFORM_CORE_MODULES');
  const declaredCore = [...block[1].matchAll(/"([^"]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(
    declaredCore,
    [...tiers.platformCore].sort(),
    'RoleService PLATFORM_CORE_MODULES must stay 1-to-1 with plugins/module-tiers.json platformCore',
  );
});

test('every declared host and plugin permission is mapped to an owning dashboard route (zero orphan permissions)', () => {
  const catalogSource = read('plugins/directory/backend/src/main/java/com/acetal/plugins/directory/roles/PlatformPermissionCatalog.java');
  for (const hostPage of ['MODULES', 'AUDIT', 'DICTIONARIES']) {
    assert.match(
      catalogSource,
      new RegExp(`PlatformPageId\\.${hostPage}\\b`),
      `PlatformPermissionCatalog must register host page ${hostPage}`,
    );
  }

  for (const { id, manifest } of listPluginManifests()) {
    const declared = new Set(manifest.permissions ?? []);
    const mapped = new Set();
    for (const route of manifest.routes ?? []) {
      if (route.permission) mapped.add(route.permission);
      for (const code of Object.values(route.operations ?? {})) {
        mapped.add(code);
      }
    }
    const unmapped = [...declared].filter(code => !mapped.has(code));
    assert.deepEqual(
      unmapped,
      [],
      `Plugin "${id}" declares orphan permissions not mapped to any route: ${unmapped.join(', ')}`,
    );

    if (declared.size > 0) {
      assert.ok(
        Array.isArray(manifest.permissionGroups) && manifest.permissionGroups.length > 0,
        `Plugin "${id}" with permissions must explicitly declare permissionGroups with i18n keys`,
      );
    }
  }
});

test('every permission group title, permission label, and route label is translated across all 8 locales', async () => {
  const requiredKeys = new Set([
    'modules', 'audit', 'dictionaries', 'permissionPageAccess', 'permissionCreate',
    'permissionUpdate', 'permissionUpdateModule', 'permissionDelete', 'permissionImport',
    'permissionExport', 'installPlugin', 'uninstallPlugin', 'systemSettings',
  ]);

  for (const { manifest } of listPluginManifests()) {
    for (const route of manifest.routes ?? []) {
      if (route.label) requiredKeys.add(route.label);
    }
    for (const group of manifest.permissionGroups ?? []) {
      if (group.title) requiredKeys.add(group.title === 'settings' ? 'systemSettings' : group.title);
      for (const perm of group.permissions ?? []) {
        if (perm.label && perm.label !== 'update') requiredKeys.add(perm.label);
      }
    }
  }

  for (const { value: locale } of languages) {
    const messages = await loadLocaleMessages(locale);
    for (const key of requiredKeys) {
      assert.ok(
        typeof messages[key] === 'string' && messages[key].trim().length > 0,
        `Missing or empty i18n translation for permission/route key "${key}" in locale "${locale}"`,
      );
    }
  }
});

test('Tier-1 authenticatedOnly self-service API rules enforce non-global account isolation namespaces', () => {
  for (const { id, manifest } of listPluginManifests()) {
    for (const rule of manifest.apiRules ?? []) {
      if (!rule.authenticatedOnly) continue;
      assert.equal(rule.publicAccess, false, `${id} authenticatedOnly rule ${rule.path} cannot be publicAccess`);
      assert.equal(rule.global, false, `${id} authenticatedOnly rule ${rule.path} cannot require global scope`);
      assert.deepEqual(rule.authorities ?? [], [], `${id} authenticatedOnly rule ${rule.path} must not mix RBAC authorities`);
      assert.deepEqual(rule.allAuthorities ?? [], [], `${id} authenticatedOnly rule ${rule.path} must not mix RBAC allAuthorities`);
      assert.match(
        rule.path,
        /^\/api\/(?:account\/|mfa\/account|plugins\/[a-z0-9-]+\/account\/)/,
        `${id} authenticatedOnly rule ${rule.path} must live under an account-isolated namespace`,
      );
    }
  }
});

test('every declared frontend route operation is wired to button/query gates in frontend source', () => {
  const hostFrontendSources = walkFiles(path.join(ROOT, 'apps/web/src'), ['.ts', '.tsx'])
    .map(f => readFileSync(f, 'utf8'))
    .join('\n');

  for (const { id, manifest } of listPluginManifests()) {
    const pluginSources = [
      ...walkFiles(path.join(PLUGINS_DIR, id, 'frontend'), ['.ts', '.tsx']),
      ...walkFiles(path.join(PLUGINS_DIR, 'sdk/frontend'), ['.ts', '.tsx']),
    ]
      .map(f => readFileSync(f, 'utf8'))
      .join('\n');
    const combined = `${pluginSources}\n${hostFrontendSources}`;

    for (const route of manifest.routes ?? []) {
      for (const actionKey of Object.keys(route.operations ?? {})) {
        const escapedRoute = route.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const escapedAction = actionKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(
          `(?:hasOperation\\(\\s*['"\`]${escapedAction}['"\`]\\s*\\)|(?:hasRouteOperation|canOperateSection)\\(\\s*['"\`]${escapedRoute}['"\`]\\s*,\\s*['"\`]${escapedAction}['"\`])`,
        );
        assert.ok(
          pattern.test(combined),
          `Plugin "${id}" route "${route.id}" declares operation "${actionKey}" (${route.operations[actionKey]}), but no frontend component wires it via hasOperation/hasRouteOperation/canOperateSection`,
        );
      }
    }
  }
});

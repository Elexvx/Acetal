import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const PLUGINS_DIR = path.join(ROOT, 'plugins');

function listPluginIds() {
  return readdirSync(PLUGINS_DIR)
    .filter(id => existsSync(path.join(PLUGINS_DIR, id, 'plugin.json')))
    .sort();
}

function walkJava(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkJava(full));
    else if (entry.name.endsWith('.java')) results.push(full);
  }
  return results;
}

function normalizeRoute(base, sub) {
  const joined = `${base || ''}/${sub || ''}`.replace(/\/+/g, '/');
  return joined.length > 1 && joined.endsWith('/') ? joined.slice(0, -1) : joined;
}

function ruleMatchesPath(rulePath, routePath) {
  const normalizedRule = rulePath.replace(/\{[^}]+\}/g, '*');
  const concreteRoute = routePath.replace(/\{[^}]+\}/g, 'sample');
  if (normalizedRule === concreteRoute) return true;
  if (normalizedRule.endsWith('/**')) {
    const prefix = normalizedRule.slice(0, -3);
    return concreteRoute === prefix || concreteRoute.startsWith(`${prefix}/`);
  }
  const escaped = normalizedRule
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\\\*/g, '[^/]+');
  return new RegExp(`^${escaped}$`).test(concreteRoute);
}

function extractAnnotationPaths(rawArgs) {
  if (!rawArgs || !rawArgs.trim()) return [''];
  const cleaned = rawArgs.replace(/\b(?:produces|consumes|headers|params|name)\s*=\s*(?:\{[^}]*\}|["'][^"']*["'])/g, '');
  const paths = [...cleaned.matchAll(/["']([^"']+)["']/g)].map(m => m[1]);
  return paths.length > 0 ? paths : [''];
}

test('all plugins are uniquely classified in plugins/module-tiers.json and bootstrap.json matches platformCore exactly', () => {
  const tiers = JSON.parse(readFileSync(path.join(PLUGINS_DIR, 'module-tiers.json'), 'utf8'));
  const bootstrap = JSON.parse(readFileSync(path.join(PLUGINS_DIR, 'bootstrap.json'), 'utf8'));
  const core = tiers.platformCore;
  const optional = tiers.optionalExtensions;
  const combined = [...core, ...optional];

  assert.equal(new Set(combined).size, combined.length, 'module-tiers.json must not duplicate plugin IDs');
  const localIds = listPluginIds();
  assert.deepEqual(localIds, [...core].sort(), 'acetal plugins/ must contain only platformCore modules');
  assert.deepEqual([...bootstrap].sort(), [...core].sort(), 'plugins/bootstrap.json must boot only platformCore modules');

  const runtimeSource = readFileSync(path.join(ROOT, 'backend/src/main/java/com/acetal/platform/plugins/PluginRuntime.java'), 'utf8');
  assert.match(runtimeSource, /public List<View> list\(String actor\)[\s\S]*?!isCorePlugin\(view\.id\(\)\)/, 'PluginRuntime.list must exclude built-in core modules from plugin lists');
  assert.match(runtimeSource, /if\s*\(!allowCoreBootstrap\s*&&\s*CORE_PLUGIN_IDS\.contains\(a\.manifest\(\)\.id\(\)\)\)\s*throw new IllegalArgumentException\("pluginCoreConflict"\)/, 'PluginRuntime.importArchive must block external uploads from overwriting built-in core modules');

  const marketplaceSource = readFileSync(path.join(ROOT, 'backend/src/main/java/com/acetal/platform/plugins/PluginMarketplaceService.java'), 'utf8');
  assert.match(marketplaceSource, /!plugins\.isCoreModule\(entry\.id\(\)\)/, 'PluginMarketplaceService must exclude built-in core modules from marketplace listings');

  const modulesPageSource = readFileSync(path.join(ROOT, 'apps/web/src/features/modules/modules-page.tsx'), 'utf8');
  for (const id of core) {
    assert.match(modulesPageSource, new RegExp(`"${id}"`), `modules-page.tsx PLATFORM_CORE_MODULE_IDS must protect core module ${id}`);
  }
});

test('production manifests configure module graph policy and artifact persistence', () => {
  const kustomization = readFileSync(path.join(ROOT, 'deploy/kubernetes/kustomization.yaml'), 'utf8');
  assert.match(kustomization, /ACETAL_PLUGINS_FIXED_GRAPH\s*[:=]\s*"?true"?/, 'deploy/kubernetes/kustomization.yaml must pin ACETAL_PLUGINS_FIXED_GRAPH=true');

  const compose = readFileSync(path.join(ROOT, 'deploy/compose.yml'), 'utf8');
  assert.match(compose, /ACETAL_PLUGINS_FIXED_GRAPH:\s*\$\{ACETAL_PLUGINS_FIXED_GRAPH:-false\}/, 'deploy/compose.yml must default ACETAL_PLUGINS_FIXED_GRAPH to false so single-node admins can manage modules');
  assert.match(compose, /ACETAL_PLUGINS_ARTIFACTS_PATH:\s*\/data\/plugins-artifacts/, 'deploy/compose.yml must persist plugin artifacts outside tmpfs');
  assert.match(compose, /plugins_artifacts:\/data\/plugins-artifacts/, 'deploy/compose.yml must mount plugins_artifacts volume');

  const dockerfile = readFileSync(path.join(ROOT, 'deploy/server.Dockerfile'), 'utf8');
  assert.match(dockerfile, /ACETAL_PLUGINS_FIXED_GRAPH=false/, 'deploy/server.Dockerfile must default ACETAL_PLUGINS_FIXED_GRAPH to false');
  assert.match(dockerfile, /ACETAL_PLUGINS_ARTIFACTS_PATH=\/data\/plugins-artifacts/, 'deploy/server.Dockerfile must set ACETAL_PLUGINS_ARTIFACTS_PATH');
});

test('every plugin manifest uses a supported sdkVersion and declares well-formed apiRules', () => {
  for (const id of listPluginIds()) {
    const manifest = JSON.parse(readFileSync(path.join(PLUGINS_DIR, id, 'plugin.json'), 'utf8'));
    assert.ok(['1', '2'].includes(String(manifest.sdkVersion)), `${id} has unsupported sdkVersion: ${manifest.sdkVersion}`);
    for (const rule of manifest.apiRules || []) {
      assert.ok(typeof rule.method === 'string' && rule.method.length > 0, `${id} apiRule missing method`);
      assert.ok(typeof rule.path === 'string' && rule.path.startsWith('/api/'), `${id} apiRule invalid path: ${rule.path}`);
      assert.equal(typeof rule.publicAccess, 'boolean', `${id} apiRule ${rule.method} ${rule.path} must explicitly set boolean publicAccess`);
      const hasAuthorityList = Array.isArray(rule.authorities) || Array.isArray(rule.allAuthorities);
      assert.ok(hasAuthorityList, `${id} apiRule ${rule.method} ${rule.path} must declare authorities or allAuthorities array`);
      if (rule.publicAccess) {
        assert.match(
          rule.path,
          /^\/api\/(?:public\/|plugins\/[^/]+\/(?:callbacks?|webhooks?)\/|payments\/.*(?:notify|callback|webhook)|mfa\/|auth\/|branding|health)/,
          `${id} publicAccess=true route ${rule.path} must live under an approved public or callback prefix`,
        );
      }
    }
  }
});

test('every plugin @RestController endpoint is covered by plugin.json apiRules', () => {
  const methodAnnotations = [
    ['GET', /@GetMapping(?:\s*\(([^)]*)\))?/g],
    ['POST', /@PostMapping(?:\s*\(([^)]*)\))?/g],
    ['PUT', /@PutMapping(?:\s*\(([^)]*)\))?/g],
    ['DELETE', /@DeleteMapping(?:\s*\(([^)]*)\))?/g],
    ['PATCH', /@PatchMapping(?:\s*\(([^)]*)\))?/g],
  ];

  let checkedEndpoints = 0;
  for (const id of listPluginIds()) {
    const manifest = JSON.parse(readFileSync(path.join(PLUGINS_DIR, id, 'plugin.json'), 'utf8'));
    const rules = manifest.apiRules || [];
    const javaFiles = walkJava(path.join(PLUGINS_DIR, id, 'backend/src/main/java'));

    for (const file of javaFiles) {
      const source = readFileSync(file, 'utf8');
      if (!source.includes('@RestController')) continue;
      const classMapping = source.match(/@RequestMapping\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([^"']+)["']/)?.[1] || '';

      for (const [httpMethod, regex] of methodAnnotations) {
        for (const match of source.matchAll(regex)) {
          const routePaths = extractAnnotationPaths(match[1] || '');
          for (const subPath of routePaths) {
            const fullPath = normalizeRoute(classMapping, subPath);
            if (!fullPath.startsWith('/api/')) continue;
            checkedEndpoints++;
            const covered = rules.some(
              rule =>
                (rule.method === httpMethod || rule.method === '*') &&
                ruleMatchesPath(rule.path, fullPath),
            );
            assert.ok(
              covered,
              `Uncovered plugin endpoint ${httpMethod} ${fullPath} in ${path.relative(ROOT, file)} (add matching apiRules entry to plugins/${id}/plugin.json)`,
            );
          }
        }
      }
    }
  }
  assert.ok(checkedEndpoints >= 15, `expected >= 15 core plugin controller endpoints scanned, got ${checkedEndpoints}`);
});

test('kubernetes and compose deployments enforce non-root, network isolation, and backup schedules', () => {
  const webYaml = readFileSync(path.join(ROOT, 'deploy/kubernetes/web.yaml'), 'utf8');
  assert.match(webYaml, /runAsNonRoot:\s*true/);
  assert.match(webYaml, /readOnlyRootFilesystem:\s*true/);
  assert.match(webYaml, /drop:\s*\[ALL\]/);

  const netpol = readFileSync(path.join(ROOT, 'deploy/kubernetes/network-policy.yaml'), 'utf8');
  assert.match(netpol, /name:\s*acetal-server/);
  assert.match(netpol, /name:\s*acetal-web/);

  const backup = readFileSync(path.join(ROOT, 'deploy/kubernetes/backup-cronjob.yaml'), 'utf8');
  assert.match(backup, /kind:\s*CronJob/);
  assert.match(backup, /runAsNonRoot:\s*true/);

  const compose = readFileSync(path.join(ROOT, 'deploy/compose.yml'), 'utf8');
  const capDropMatches = compose.match(/cap_drop:/g) || [];
  assert.ok(capDropMatches.length >= 4, 'compose.yml must drop Linux capabilities on server, office-worker, web, and edge');
});

test("database baseline isolates optional plugin tables and strips empty pg_dump data sections", () => {
  const baseline = readFileSync(
    path.join(ROOT, "backend/src/main/resources/db/migration/main.sql"),
    "utf8",
  );
  const isolatedTables = [
    "platform_ai_provider",
    "platform_ai_conversation_share",
    "platform_ai_pending_action",
    "platform_localization_locale",
    "platform_localization_entry",
    "platform_localization_release",
    "platform_sensitive_word",
    "platform_sensitive_word_revision",
    "platform_sensitive_role_policy",
    "platform_content_policy_hit",
  ];
  for (const table of isolatedTables) {
    assert.equal(
      new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?public\\.${table}\\b`).test(baseline),
      false,
      `Host B52 baseline must not own optional plugin table ${table}`,
    );
  }
  const emptyDataSections = baseline.match(/-- Data for Name: [^\n]+\n\s*-- Data for Name:/g) || [];
  assert.equal(emptyDataSections.length, 0, "Host B52 baseline must not contain empty pg_dump TABLE DATA sections");

});

import test from 'node:test';
import assert from 'node:assert/strict';
import { routes, navigationGroups, availableNavigation, canAccessSection, canOperateSection, collapseTabbedNavigation, isSection, isDashboardSection, mergeRuntimeNavigation, runtimeBreadcrumbLabels, runtimeNavigationPageNode, runtimeNavigationTrail } from '../apps/web/src/platform/shell/routes.ts';
import { frontendModuleManifests, frontendRoutes, frontendTabGroups } from '../apps/web/src/platform/modules/catalog.ts';
import { createFrontendPageRegistry } from '../apps/web/src/platform/modules/contracts.ts';
import { safeReturnPath } from '../apps/web/src/platform/auth/return-path.ts';
import { languages, loadLocaleMessages } from '../apps/web/src/platform/i18n/messages.ts';

test('every registered route has exactly one navigation location and a safe return path', () => {
  const sections = navigationGroups.flatMap(group => group.sections);
  const visibleRoutes = frontendRoutes().filter(route => !route.hidden).map(route => route.id);
  assert.equal(new Set(sections).size, sections.length);
  assert.deepEqual([...sections].sort(), [...visibleRoutes].sort());
  for (const routeId of Object.keys(routes)) {
    const path = `/dashboard/${routeId}?page=2#selection`;
    assert.equal(safeReturnPath(path), path);
  }
  for (const section of ['home/extra', 'Home', '']) {
    assert.equal(isSection(section), false);
    assert.equal(safeReturnPath(`/dashboard/${section}`), '/dashboard/home');
  }
  assert.equal(isDashboardSection('custom-page'), true);
  assert.equal(safeReturnPath('/dashboard/custom-page'), '/dashboard/custom-page');
  assert.equal(isDashboardSection('constructor'), true);
});

test('retired account-draft page is not routable or present in navigation', () => {
  assert.equal(isSection('account-drafts'), false);
  assert.equal(Object.hasOwn(routes, 'account-drafts'), false);
  assert.equal(frontendRoutes().some(route => route.id === 'account-drafts'), false);
});

test('navigation groups own the core routes while hidden account pages stay out of menus', () => {
  assert.deepEqual(navigationGroups.map(group => group.id), [
    'overview', 'ai-management', 'user-management', 'content-management',
    'communication', 'payments', 'operations', 'administration',
  ]);
  assert.deepEqual(navigationGroups.map(group => [group.id, group.label]), [
    ['overview', 'overview'],
    ['ai-management', 'aiManagement'],
    ['user-management', 'userManagement'],
    ['content-management', 'contentManagement'],
    ['communication', 'communicationCenter'],
    ['payments', 'paymentManagement'],
    ['operations', 'operationsCenter'],
    ['administration', 'administration'],
  ]);
  const routesById = new Map(frontendRoutes().map(route => [route.id, route]));
  const expectedOwners = {
    home: 'overview',
    users: 'user-management',
    roles: 'user-management',
    'profile-fields': 'user-management',
    security: 'user-management',
    audit: 'operations',
    modules: 'administration',
    branding: 'administration',
    navigation: 'administration',
    dictionaries: 'administration',
  };
  for (const [routeId, group] of Object.entries(expectedOwners)) {
    assert.equal(routesById.get(routeId)?.group, group, `${routeId} belongs to ${group}`);
  }
  for (const routeId of ['account-profile', 'account-security', 'account-authentication-security', 'account-role-preview', 'account-wechat', 'account-password', 'account-sessions']) {
    const route = routesById.get(routeId);
    assert.equal(route?.hidden, true, `${routeId} stays hidden`);
    assert.equal(route?.group, 'user-management');
    assert.ok(!navigationGroups.some(group => group.sections.includes(routeId)), `${routeId} is not a menu item`);
  }
  assert.deepEqual(availableNavigation([]).find(group => group.id === 'overview').pages.map(page => page.id), ['home']);
});

test('static core manifest ordering matches the built-in L0 navigation order and excludes external optional plugins', () => {
  const expectedStaticSections = {
    overview: ['home'],
    'ai-management': [],
    'user-management': ['users', 'roles', 'profile-fields', 'security'],
    'content-management': [],
    communication: [],
    payments: [],
    operations: ['audit'],
    administration: ['modules', 'branding', 'navigation', 'dictionaries'],
  };
  for (const [groupId, expected] of Object.entries(expectedStaticSections)) {
    assert.deepEqual(navigationGroups.find(group => group.id === groupId).sections, expected, `${groupId} follows the built-in order`);
  }
  assert.deepEqual(frontendTabGroups, []);
});

test('dynamic runtime plugin pages register and unregister cleanly in FrontendPageRegistry', () => {
  for (const manifest of frontendModuleManifests) {
    for (const group of manifest.tabGroups ?? []) {
      const routeGroups = new Set(group.routes.map(routeId => manifest.routes.find(route => route.id === routeId)?.group));
      assert.equal(routeGroups.size, 1, `${manifest.id}:${group.id} tabs share a navigation group`);
    }
  }
  const authorities = ['platform:mfa:management-access'];
  const groups = availableNavigation([], [], []);
  const merged = mergeRuntimeNavigation(groups, [
    { id: 'users', menuCode: 'user-management', menuType: 'CATALOG', sectionKey: null, children: [
      { id: 'mfa-management', menuCode: 'mfa-management', menuType: 'PAGE', sectionKey: 'mfa-management', path: '/dashboard/mfa-management', routable: true, children: [] },
    ] },
  ]);
  const userManagement = merged.find(group => group.id === 'user-management');
  assert.ok(userManagement.pages.some(page => page.id === 'mfa-management'));

  const registry = createFrontendPageRegistry([]);
  const unregister = registry.registerPlugin({
    id: 'mfa',
    version: '1.0.0',
    routes: [
      { id: 'mfa-authenticator', group: 'user-management', label: 'mfaAuthenticator', permission: null, global: false, hidden: true, order: 10 },
      { id: 'mfa-management', group: 'user-management', label: 'mfaManagement', permission: 'platform:mfa:management-access', global: true, order: 20 },
    ],
    pages: {
      'mfa-authenticator': () => 'authenticator renderer',
      'mfa-management': () => 'management renderer',
    },
  });
  const context = { authorities, hasGlobal: permission => authorities.includes(permission) };
  assert.equal(registry.owner('mfa-authenticator'), 'mfa');
  assert.equal(registry.render('mfa-authenticator', context), 'authenticator renderer');
  unregister();
  assert.equal(registry.owner('mfa-authenticator'), null);
});

test('navigation group and anchor labels are translated across all supported locales', async () => {
  const keys = [
    'overview', 'aiManagement', 'userManagement', 'contentManagement',
    'communicationCenter', 'paymentManagement', 'operationsCenter', 'administration',
    'siteSettings', 'messageChannels', 'deliveryRecords', 'authenticationSecurity',
  ];
  for (const { value: locale } of languages) {
    const messages = await loadLocaleMessages(locale);
    for (const key of keys) {
      assert.ok(messages[key].trim(), `${locale}:${key} has a translation`);
      assert.notEqual(messages[key], key, `${locale}:${key} does not fall back to the key`);
    }
  }
  const simplifiedChinese = await loadLocaleMessages('zh-CN');
  assert.equal(simplifiedChinese.overview, '工作空间');
  assert.equal(simplifiedChinese.userManagement, '权限中心');
  assert.equal(simplifiedChinese.contentManagement, '资源中心');
  assert.equal(simplifiedChinese.communicationCenter, '通知中心');
  assert.equal(simplifiedChinese.paymentManagement, '支付管理');
  assert.equal(simplifiedChinese.operationsCenter, '系统运维');
  assert.equal(simplifiedChinese.administration, '平台配置');
});

test('server-owned custom pages join the matching navigation group safely', () => {
  const groups = availableNavigation(['platform:users:access'], ['directory'], []);
  const merged = mergeRuntimeNavigation(groups, [
    { id: 'root', menuCode: 'administration', menuType: 'CATALOG', sectionKey: null, children: [
      { id: 'custom', menuCode: 'qa-page', menuType: 'PAGE', sectionKey: 'custom-page', path: '/dashboard/custom-page', componentKey: 'platform:info', labelKey: 'qaPage', labelDefault: 'QA 页面', routable: true, children: [] },
    ] },
  ]);
  const administration = merged.find((group) => group.id === 'administration');
  assert.equal(administration.pages.at(-1).id, 'custom-page');
  assert.equal(administration.pages.at(-1).path, '/dashboard/custom-page');
  assert.equal(administration.pages.at(-1).componentKey, 'platform:info');
  assert.equal(administration.pages.at(-1).dynamic, true);
});

test('server-owned custom root catalogs become top-level navigation groups', () => {
  const groups = availableNavigation(['platform:users:access'], ['directory'], []);
  const merged = mergeRuntimeNavigation(groups, [
    { id: 'catalog', menuCode: 'qa-catalog', menuType: 'CATALOG', sectionKey: null, labelKey: 'qaCatalog', labelDefault: 'QA 分组', children: [
      { id: 'page', menuCode: 'qa-page', menuType: 'PAGE', sectionKey: 'qa-page', path: '/dashboard/qa-page', labelKey: 'qaPage', labelDefault: 'QA 页面', routable: true, children: [] },
    ] },
  ]);
  const catalog = merged.find((group) => group.id === 'qa-catalog');
  assert.equal(catalog.labelDefault, 'QA 分组');
  assert.deepEqual(catalog.pages.map((page) => page.id), ['qa-page']);
});

test('navigation removes empty groups and only exposes independently granted pages', () => {
  assert.deepEqual(availableNavigation([]).map(group => group.id), ['overview']);
  const groups = availableNavigation(['platform:users:access', 'platform:roles:update'], ['directory'], []);
  const userManagement = groups.find(group => group.id === 'user-management');
  assert.deepEqual(userManagement.pages.map(page => page.id), ['users']);
  assert.equal(groups.some(group => group.id === 'administration'), false);
});

test('breadcrumbs follow runtime ancestry and path-first tab deep links', () => {
  const tree = [
    { id: 'overview', menuCode: 'overview', menuType: 'CATALOG', sectionKey: null, labelDefault: '概览', children: [
      { id: 'home', menuCode: 'home', menuType: 'PAGE', sectionKey: 'home', path: '/dashboard/home', labelDefault: '工作台', routable: true, children: [] },
    ] },
    { id: 'users', menuCode: 'user-management', menuType: 'CATALOG', sectionKey: null, labelDefault: '用户管理', children: [
      { id: 'online-users', menuCode: 'online-users', menuType: 'PAGE', sectionKey: 'online-users', path: '/dashboard/online-users', labelDefault: '在线用户', routable: true, children: [] },
    ] },
  ];
  const homeTrail = runtimeNavigationTrail(tree, 'home', '/dashboard/home');
  const tabTrail = runtimeNavigationTrail(tree, 'online-users', '/dashboard/online-users');
  const label = node => node.labelDefault;

  assert.deepEqual(runtimeBreadcrumbLabels(homeTrail, '备用标题', label), ['概览', '工作台']);
  assert.deepEqual(runtimeBreadcrumbLabels(tabTrail, '备用标题', label), ['用户管理', '在线用户']);
  assert.equal(runtimeNavigationPageNode(tree, 'wrong-section', '/dashboard/online-users').sectionKey, 'online-users');
  assert.deepEqual(runtimeBreadcrumbLabels(null, '当前页面', label), ['当前页面']);
});

test('runtime breadcrumbs preserve same-named ancestors and titles', () => {
  const tree = [{ id: 'outer', menuType: 'CATALOG', sectionKey: null, labelDefault: '同名', children: [
    { id: 'inner', menuType: 'CATALOG', sectionKey: null, labelDefault: '同名', children: [
      { id: 'page', menuType: 'PAGE', sectionKey: 'custom-page', path: '/dashboard/custom-page', labelDefault: '同名', routable: true, children: [] },
    ] },
  ] }];
  const trail = runtimeNavigationTrail(tree, 'custom-page', '/dashboard/custom-page');
  assert.deepEqual(runtimeBreadcrumbLabels(trail, '备用标题', node => node.labelDefault), ['同名', '同名', '同名']);
});

test('denied PAGE parents remain ancestry only while permitted dynamic children remain visible', () => {
  const tree = [{ id: 'catalog', menuType: 'CATALOG', menuCode: 'qa-catalog', sectionKey: null, labelDefault: '自定义目录', children: [
    { id: 'denied-parent', menuType: 'PAGE', menuCode: 'hidden-parent', sectionKey: 'hidden-parent', path: '/dashboard/hidden-parent', labelDefault: '无权父页', routable: false, children: [
      { id: 'child', menuType: 'PAGE', menuCode: 'visible-child', sectionKey: 'visible-child', path: '/dashboard/visible-child', labelDefault: '可见子页', routable: true, children: [] },
    ] },
  ] }];
  const merged = mergeRuntimeNavigation([], tree);
  const catalog = merged.find(group => group.id === 'qa-catalog');
  const childTrail = runtimeNavigationTrail(tree, 'visible-child', '/dashboard/visible-child');

  assert.equal(runtimeNavigationTrail(tree, 'hidden-parent', '/dashboard/hidden-parent'), null);
  assert.deepEqual(catalog.pages.map(page => page.id), ['visible-child']);
  assert.deepEqual(runtimeBreadcrumbLabels(childTrail, '备用标题', node => node.labelDefault), ['自定义目录', '无权父页', '可见子页']);
});

test('denied root PAGE parents retain routable child pages in a structural sidebar group', () => {
  const tree = [{ id: 'root-parent', menuType: 'PAGE', menuCode: 'hidden-root', sectionKey: 'hidden-root', path: '/dashboard/hidden-root', labelDefault: '根父页', routable: false, children: [
    { id: 'root-child', menuType: 'PAGE', menuCode: 'root-child', sectionKey: 'root-child', path: '/dashboard/root-child', labelDefault: '根子页', routable: true, children: [] },
  ] }];
  const merged = mergeRuntimeNavigation([], tree);
  const structuralGroup = merged.find(group => group.id === 'root-ancestor:root-parent');

  assert.ok(structuralGroup);
  assert.equal(structuralGroup.standalone, undefined);
  assert.equal(structuralGroup.labelDefault, '根父页');
  assert.deepEqual(structuralGroup.pages.map(page => page.id), ['root-child']);
  assert.equal(runtimeNavigationTrail(tree, 'hidden-root', '/dashboard/hidden-root'), null);
});

test('runtime labels override static sidebar metadata without granting static access', () => {
  const tree = [{ id: 'user-management', menuCode: 'user-management', menuType: 'CATALOG', sectionKey: null, labelKey: 'userManagement', labelDefault: '运行时用户管理', children: [
    { id: 'users', menuCode: 'users', menuType: 'PAGE', sectionKey: 'users', path: '/dashboard/users', labelKey: 'runtimeUsers', labelDefault: '运行时用户页', routable: true, children: [] },
  ] }];
  const merged = mergeRuntimeNavigation(availableNavigation(['platform:users:access'], ['directory'], []), tree);
  const group = merged.find(item => item.id === 'user-management');

  assert.equal(group.labelDefault, '运行时用户管理');
  assert.equal(group.pages[0].labelDefault, '运行时用户页');
  const withoutPermission = mergeRuntimeNavigation(availableNavigation([], ['directory']), tree);
  assert.equal(withoutPermission.flatMap(item => item.pages).some(page => page.id === 'users'), false);
});

test('security sub-tabs live under security operations rather than standalone routes', () => {
  const settingsAccess = [
    'platform:security:access',
    'platform:profile-fields:access',
    'platform:security:authentication-access',
    'platform:security:passkey-access',
    'platform:security:wechat-access',
    'platform:security:captcha-access',
    'platform:security:registration-access',
  ];
  const groups = collapseTabbedNavigation(availableNavigation(settingsAccess, ["profile-console", "authentication-console"], settingsAccess));
  const userManagement = groups.find(group => group.id === 'user-management');
  const settingRoutes = userManagement.pages.map(page => page.id);

  assert.ok(settingRoutes.includes('security'));
  assert.ok(settingRoutes.includes('profile-fields'));
  for (const tab of ['authentication', 'passkey', 'wechat', 'captcha', 'registration']) {
    assert.ok(!settingRoutes.includes(tab), `${tab} should not be a standalone sidebar entry`);
    assert.equal(isSection(tab), false, `${tab} is an in-page tab, not a standalone route`);
  }
});

test('audit and dictionaries are core modules requiring only permission', () => {
  const pages = (grants, modules) => availableNavigation(grants, modules).flatMap(g => g.pages.map(p => p.id));
  assert.equal(pages(['platform:audit:access'], []).includes('audit'), true);
  assert.equal(pages([], []).includes('audit'), false);
  assert.equal(pages(['platform:dictionaries:access'], []).includes('dictionaries'), true);
  assert.equal(pages([], []).includes('dictionaries'), false);
});

test('directory core routes require directory plugin to be enabled', () => {
  for (const section of ['users', 'roles']) {
    const permission = `platform:${section}:access`;
    assert.equal(canAccessSection(section, [permission], [], [permission]), false);
    assert.equal(canAccessSection(section, [permission], ['directory'], [permission]), true);
    assert.equal(canAccessSection(section, [], ['directory'], []), false);
  }
  assert.equal(isSection('online-users'), false);
});

test('authentication administration withdraws with its plugin while account routes remain available', () => {
  const rights = ['platform:security:access', 'platform:security:authentication-access', 'platform:security:passkey-access', 'platform:security:wechat-access', 'platform:security:captcha-access', 'platform:security:registration-access'];
  assert.equal(canAccessSection('security', rights, [], rights), false);
  assert.equal(canAccessSection('security', rights, ['authentication-console'], rights), true);
  for (const op of ['authenticationAccess', 'registrationAccess']) {
    assert.equal(canOperateSection('security', op, rights, [], rights), false);
    assert.equal(canOperateSection('security', op, rights, ['authentication-console'], rights), true);
  }
  assert.equal(canAccessSection('account-authentication-security', [], [], []), true);
  assert.equal(canAccessSection('account-security', [], [], []), true);
});

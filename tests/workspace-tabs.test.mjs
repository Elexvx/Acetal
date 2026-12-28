import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOME_TAB_PATH,
  canonicalizeWorkspaceTabs,
  closeAllWorkspaceTabs,
  closeLeftWorkspaceTabs,
  closeOtherWorkspaceTabs,
  closeRightWorkspaceTabs,
  closeWorkspaceTab,
  createHomeTab,
  normalizeTabPath,
  reorderWorkspaceTabs,
  upsertWorkspaceTab,
} from '../apps/web/src/platform/shell/workspace-tabs.ts';

test('normalizeTabPath resolves dashboard root and strips trailing slash', () => {
  assert.equal(normalizeTabPath('/'), HOME_TAB_PATH);
  assert.equal(normalizeTabPath('/dashboard'), HOME_TAB_PATH);
  assert.equal(normalizeTabPath('/dashboard/'), HOME_TAB_PATH);
  assert.equal(normalizeTabPath('/dashboard/users/'), '/dashboard/users');
});

test('upsertWorkspaceTab keeps home pinned first, deduplicates paths, and updates titles', () => {
  let tabs = [createHomeTab('工作台')];
  tabs = upsertWorkspaceTab(tabs, { path: '/dashboard/users', section: 'users', title: '用户管理' }, '工作台');
  tabs = upsertWorkspaceTab(tabs, { path: '/dashboard/audit', section: 'audit', title: '审计查询' }, '工作台');
  assert.deepEqual(tabs.map(t => t.path), [HOME_TAB_PATH, '/dashboard/users', '/dashboard/audit']);
  assert.equal(tabs[0].pinned, true);

  tabs = upsertWorkspaceTab(tabs, { path: '/dashboard/users/', section: 'users', title: 'Users' }, 'Workbench');
  assert.equal(tabs.length, 3);
  assert.equal(tabs[0].title, 'Workbench');
  assert.equal(tabs[1].title, 'Users');
});

test('closeWorkspaceTab never closes pinned home and falls back to adjacent tab when closing active', () => {
  const tabs = [
    createHomeTab('工作台'),
    { path: '/dashboard/users', section: 'users', title: '用户管理' },
    { path: '/dashboard/roles', section: 'roles', title: '角色管理' },
    { path: '/dashboard/audit', section: 'audit', title: '审计查询' },
  ];

  const pinnedAttempt = closeWorkspaceTab(tabs, HOME_TAB_PATH, HOME_TAB_PATH);
  assert.equal(pinnedAttempt.tabs.length, 4);
  assert.equal(pinnedAttempt.nextActivePath, null);

  const closeActiveMiddle = closeWorkspaceTab(tabs, '/dashboard/roles', '/dashboard/roles');
  assert.deepEqual(closeActiveMiddle.tabs.map(t => t.path), [HOME_TAB_PATH, '/dashboard/users', '/dashboard/audit']);
  assert.equal(closeActiveMiddle.nextActivePath, '/dashboard/audit');

  const closeActiveLast = closeWorkspaceTab(closeActiveMiddle.tabs, '/dashboard/audit', '/dashboard/audit');
  assert.equal(closeActiveLast.nextActivePath, '/dashboard/users');

  const closeInactive = closeWorkspaceTab(tabs, '/dashboard/audit', '/dashboard/users');
  assert.equal(closeInactive.nextActivePath, null);
  assert.equal(closeInactive.tabs.length, 3);
});

test('bulk close helpers preserve pinned tabs and compute safe fallback routes', () => {
  const tabs = [
    createHomeTab('工作台'),
    { path: '/dashboard/users', section: 'users', title: '用户管理' },
    { path: '/dashboard/roles', section: 'roles', title: '角色管理' },
    { path: '/dashboard/audit', section: 'audit', title: '审计查询' },
  ];

  const left = closeLeftWorkspaceTabs(tabs, '/dashboard/roles', '/dashboard/users');
  assert.deepEqual(left.tabs.map(t => t.path), [HOME_TAB_PATH, '/dashboard/roles', '/dashboard/audit']);
  assert.equal(left.nextActivePath, '/dashboard/roles');

  const right = closeRightWorkspaceTabs(tabs, '/dashboard/roles', '/dashboard/audit');
  assert.deepEqual(right.tabs.map(t => t.path), [HOME_TAB_PATH, '/dashboard/users', '/dashboard/roles']);
  assert.equal(right.nextActivePath, '/dashboard/roles');

  const others = closeOtherWorkspaceTabs(tabs, '/dashboard/roles');
  assert.deepEqual(others.tabs.map(t => t.path), [HOME_TAB_PATH, '/dashboard/roles']);
  assert.equal(others.nextActivePath, '/dashboard/roles');

  const all = closeAllWorkspaceTabs(tabs, '工作台');
  assert.deepEqual(all.tabs.map(t => t.path), [HOME_TAB_PATH]);
  assert.equal(all.nextActivePath, HOME_TAB_PATH);
});

test('reorderWorkspaceTabs reorders within pinned and unpinned groups without crossing boundary', () => {
  const tabs = [
    createHomeTab('工作台', true),
    { path: '/dashboard/modules', section: 'modules', title: '平台模块', pinned: true },
    { path: '/dashboard/users', section: 'users', title: '用户列表' },
    { path: '/dashboard/files', section: 'files', title: '我的文件' },
    { path: '/dashboard/audit', section: 'audit', title: '操作审计' },
  ];

  const movedUnpinnedRight = reorderWorkspaceTabs(tabs, '/dashboard/users', '/dashboard/audit', 'after');
  assert.deepEqual(movedUnpinnedRight.map(t => t.path), [
    HOME_TAB_PATH,
    '/dashboard/modules',
    '/dashboard/files',
    '/dashboard/audit',
    '/dashboard/users',
  ]);

  const movedUnpinnedBeforePinned = reorderWorkspaceTabs(tabs, '/dashboard/audit', HOME_TAB_PATH, 'before');
  assert.deepEqual(movedUnpinnedBeforePinned.map(t => t.path), [
    HOME_TAB_PATH,
    '/dashboard/modules',
    '/dashboard/audit',
    '/dashboard/users',
    '/dashboard/files',
  ]);

  const movedPinnedWithinGroup = reorderWorkspaceTabs(tabs, '/dashboard/modules', HOME_TAB_PATH, 'before');
  assert.deepEqual(movedPinnedWithinGroup.map(t => t.path), [
    '/dashboard/modules',
    HOME_TAB_PATH,
    '/dashboard/users',
    '/dashboard/files',
    '/dashboard/audit',
  ]);

  const movedPinnedPastBoundary = reorderWorkspaceTabs(tabs, HOME_TAB_PATH, '/dashboard/audit', 'after');
  assert.deepEqual(movedPinnedPastBoundary.map(t => t.path), [
    '/dashboard/modules',
    HOME_TAB_PATH,
    '/dashboard/users',
    '/dashboard/files',
    '/dashboard/audit',
  ]);
});

test('canonicalizeWorkspaceTabs merges sub-tab routes into their canonical page tab and preserves pin', () => {
  const legacy = [
    createHomeTab('工作台', true),
    { path: '/dashboard/watermark', section: 'watermark', title: '水印设置', pinned: true },
    { path: '/dashboard/agreements', section: 'agreements', title: '协议设置' },
    { path: '/dashboard/branding', section: 'branding', title: '站点设置' },
    { path: '/dashboard/account-password', section: 'account-password', title: '修改密码' },
    { path: '/dashboard/account-sessions', section: 'account-sessions', title: '我的会话' },
  ];
  const merged = canonicalizeWorkspaceTabs(legacy, tab => {
    if (['watermark', 'agreements', 'branding'].includes(tab.section)) {
      return { path: '/dashboard/branding', section: 'branding', title: '站点设置' };
    }
    if (tab.section.startsWith('account-')) {
      return { path: '/dashboard/account-security', section: 'account-security', title: '个人资料' };
    }
    return tab;
  }, '工作台');
  assert.deepEqual(merged, [
    createHomeTab('工作台', true),
    { path: '/dashboard/branding', section: 'branding', title: '站点设置', pinned: true },
    { path: '/dashboard/account-security', section: 'account-security', title: '个人资料', pinned: false },
  ]);
});

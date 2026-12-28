import test from 'node:test';
import assert from 'node:assert/strict';
import { syncMenuState } from '../apps/web/src/platform/shell/menu-state.ts';
import { availableNavigation, collapseTabbedNavigation, isSection, navigationPageIdForRoute } from '../apps/web/src/platform/shell/routes.ts';

const groups = ['overview', 'user-management', 'administration'];

test('Tab/query changes preserve all manually opened groups and a manually closed active group', () => {
  const opened = { activeGroup: 'user-management', openGroups: [...groups] };
  assert.equal(syncMenuState(opened, groups, 'user-management'), opened);
  const closed = { activeGroup: 'user-management', openGroups: ['administration'] };
  assert.equal(syncMenuState(closed, groups, 'user-management'), closed);
});

test('navigating to another group reveals it without collapsing previous groups', () => {
  const state = syncMenuState({ activeGroup: 'user-management', openGroups: ['user-management'] }, groups, 'administration');
  assert.deepEqual(state.openGroups, ['user-management', 'administration']);
  assert.deepEqual(syncMenuState(state, groups, null).openGroups, state.openGroups);
});

test('permission/module changes prune unavailable groups without restoring forbidden groups', () => {
  const state = syncMenuState({ activeGroup: 'user-management', openGroups: [...groups] }, ['overview'], 'user-management');
  assert.deepEqual(state, { activeGroup: null, openGroups: ['overview'] });
});

test('every built-in core route in a navigation group preserves its expansion state', () => {
  const permissions = [
    'platform:branding:access',
    'platform:security:access',
    'platform:users:access',
    'platform:roles:access',
    'platform:navigation:access',
    'platform:dictionaries:access',
    'platform:audit:access',
    'platform:modules:access',
  ];
  const coreModules = ['directory', 'site-console', 'authentication-console', 'navigation-console', 'profile-console'];
  const navigation = collapseTabbedNavigation(availableNavigation(permissions, coreModules, permissions));
  const ids = navigation.map(group => group.id);
  for (const routes of [
    ['branding'],
    ['security'],
    ['users', 'roles'],
    ['navigation', 'dictionaries', 'modules'],
    ['audit'],
  ]) {
    const owners = routes.map(route => navigation.find(group => group.pages.some(page => page.id === navigationPageIdForRoute(route, navigation)))?.id);
    assert.ok(owners.every(Boolean), `navigation owner missing for ${routes}`);
    assert.equal(new Set(owners).size, 1);
    const state = { activeGroup: owners[0], openGroups: ids };
    for (const owner of owners) assert.equal(syncMenuState(state, ids, owner), state);
  }
});

test('external optional plugin routes are absent from static core catalog and sidebar until loaded at runtime', () => {
  assert.equal(isSection('file-retention'), false);
  const navigation = availableNavigation(['platform:file-retention:access'], [], ['platform:file-retention:access']);
  assert.equal(navigation.flatMap(group => group.pages).some(page => page.id === 'file-retention'), false);
});

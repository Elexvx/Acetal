import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isStatusSection,
  parseForbiddenReason,
  parseStatusSection,
  resolveStatusRedirectTarget,
} from '../apps/web/src/platform/shell/status-routes.ts';
import { workspaceRouteState } from '../apps/web/src/platform/shell/workspace-route-state.ts';

const unknown = {
  registeredSection: false,
  accountSettingsPage: false,
  removedDraftsRoute: false,
  runtimeLoading: false,
  runtimePageExists: false,
  previewUnavailable: false,
  activeRouteAccess: null,
};

test('unknown dashboard paths are not authorization failures, including during role preview', () => {
  assert.deepEqual(workspaceRouteState(unknown), { unknownSection: true, denied: false });
  assert.deepEqual(workspaceRouteState({ ...unknown, previewUnavailable: true }), { unknownSection: true, denied: false });
});

test('known routes retain access, disabled-module and preview restrictions', () => {
  const known = { ...unknown, registeredSection: true, activeRouteAccess: true };
  assert.deepEqual(workspaceRouteState(known), { unknownSection: false, denied: false });
  assert.deepEqual(workspaceRouteState({ ...known, activeRouteAccess: false }), { unknownSection: false, denied: true });
  assert.deepEqual(workspaceRouteState({ ...known, previewUnavailable: true }), { unknownSection: false, denied: true });
  assert.deepEqual(workspaceRouteState({ ...known, runtimePageRoutable: false }), { unknownSection: false, denied: true });
});

test('runtime routes wait for navigation and preserve non-routable protection', () => {
  assert.deepEqual(workspaceRouteState({ ...unknown, runtimeLoading: true }), { unknownSection: false, denied: false });
  assert.deepEqual(workspaceRouteState({ ...unknown, runtimePageExists: true }), { unknownSection: false, denied: false });
  assert.deepEqual(workspaceRouteState({ ...unknown, runtimePageExists: true, runtimePageRoutable: false }), { unknownSection: false, denied: true });
});

test('account pages and the explicitly retired drafts page are not misclassified as unknown', () => {
  assert.equal(workspaceRouteState({ ...unknown, accountSettingsPage: true }).unknownSection, false);
  assert.equal(workspaceRouteState({ ...unknown, removedDraftsRoute: true }).unknownSection, false);
});

test('status route helpers recognize 403, 404, 500 and offline sections and redirect targets', () => {
  assert.equal(parseStatusSection('403'), '403');
  assert.equal(parseStatusSection('404'), '404');
  assert.equal(parseStatusSection('500'), '500');
  assert.equal(parseStatusSection('offline'), 'offline');
  assert.equal(parseStatusSection('home'), null);
  assert.equal(isStatusSection('404'), true);
  assert.equal(isStatusSection('unknown'), false);

  assert.equal(parseForbiddenReason(''), 'forbidden');
  assert.equal(parseForbiddenReason('?reason=preview'), 'preview');
  assert.equal(parseForbiddenReason('?reason=module'), 'module');
  assert.equal(parseForbiddenReason('?reason=other'), 'forbidden');

  const base = {
    statusSection: null,
    runtimeLoading: false,
    removedDraftsRoute: false,
    unknownSection: false,
    denied: false,
    previewUnavailable: false,
    moduleDenied: false,
  };
  assert.equal(resolveStatusRedirectTarget({ ...base, unknownSection: true }), '/dashboard/404');
  assert.equal(resolveStatusRedirectTarget({ ...base, removedDraftsRoute: true }), '/dashboard/404');
  assert.equal(resolveStatusRedirectTarget({ ...base, denied: true }), '/dashboard/403');
  assert.equal(resolveStatusRedirectTarget({ ...base, denied: true, previewUnavailable: true }), '/dashboard/403?reason=preview');
  assert.equal(resolveStatusRedirectTarget({ ...base, denied: true, moduleDenied: true }), '/dashboard/403?reason=module');
  assert.equal(resolveStatusRedirectTarget({ ...base, unknownSection: true, runtimeLoading: true }), null);
  assert.equal(resolveStatusRedirectTarget({ ...base, statusSection: '404', unknownSection: true }), null);
});

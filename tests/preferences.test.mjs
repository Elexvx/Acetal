import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPreferences,
  parsePreferences,
  resolveEffectiveDark,
  serializePreferences,
} from '../apps/web/src/platform/preferences/model.ts';

test('untrusted preference cookies safely recover from malformed and unexpected values', () => {
  for (const raw of [undefined, '', '%', 'null', '[]', 'true', '"dark"']) {
    assert.deepEqual(parsePreferences(raw), defaultPreferences);
  }
  // Only locale syntax is validated here; registration is checked against the runtime registry.
  assert.deepEqual(
    parsePreferences(JSON.stringify({ dark: 'true', locale: 'not a locale!', navigation: 'external', labels: 0, pinned: null })),
    defaultPreferences,
  );
  assert.equal(parsePreferences(JSON.stringify({ locale: 'invalid' })).locale, 'invalid');
});

test('cookie roundtrip preserves themeMode, dark, and locale while supporting legacy dark-only cookies', () => {
  for (const locale of ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'fr', 'es', 'de']) {
    const autoValue = { themeMode: 'system', dark: false, locale };
    assert.deepEqual(parsePreferences(serializePreferences(autoValue)), autoValue);

    const darkValue = { themeMode: 'dark', dark: true, locale };
    assert.deepEqual(parsePreferences(serializePreferences(darkValue)), darkValue);

    const lightValue = { themeMode: 'light', dark: false, locale };
    assert.deepEqual(parsePreferences(serializePreferences(lightValue)), lightValue);

    // Legacy cookies without themeMode map boolean dark to manual light/dark while dropping retired fields.
    assert.deepEqual(
      parsePreferences(encodeURIComponent(JSON.stringify({ dark: true, locale, navigation: 'dual', labels: true, pinned: false }))),
      { themeMode: 'dark', dark: true, locale },
    );
    assert.deepEqual(
      parsePreferences(encodeURIComponent(JSON.stringify({ dark: false, locale, navigation: 'dual', labels: true, pinned: false }))),
      { themeMode: 'light', dark: false, locale },
    );
  }
});

test('resolveEffectiveDark follows system state in auto mode and overrides in manual modes', () => {
  assert.equal(resolveEffectiveDark('system', true), true);
  assert.equal(resolveEffectiveDark('system', false), false);
  assert.equal(resolveEffectiveDark('light', true), false);
  assert.equal(resolveEffectiveDark('light', false), false);
  assert.equal(resolveEffectiveDark('dark', true), true);
  assert.equal(resolveEffectiveDark('dark', false), true);
});

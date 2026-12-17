const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = readFileSync(resolve(__dirname, '../nfc/android-smoke/index.html'), 'utf8');
const textOf = tag => html.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'))[1];
const script = textOf('script');
const style = textOf('style');

test('launch-only page is self-contained with matching CSP and no check-in or storage code', () => {
  const signed = body => 'sha256-' + createHash('sha256').update(body).digest('base64');
  assert.ok(html.includes("default-src 'none'; script-src '" + signed(script) + "'; style-src '" + signed(style) + "'; img-src data:; base-uri 'none'; form-action 'none'"));
  assert.doesNotMatch(html, /https?:|<(?:a|iframe|form|object|embed|base|button|img|video|audio)\b|<meta[^>]*refresh|<script\s|@import|url\(/i);
  assert.doesNotMatch(script, /\b(fetch|XMLHttpRequest|NDEFReader|WebSocket|EventSource|sendBeacon|serviceWorker|localStorage|sessionStorage|indexedDB|caches|location|history|credentials|checkin)\b|\.innerHTML/i);
  assert.match(html, /ポイントは付きません/);
});

function loadPage({ mode = 'browser', referrer = '', isTop = true } = {}) {
  const fields = Object.fromEntries(['result', 'mode', 'marker'].map(key => [key, {textContent: ''}]));
  const window = {};
  window.self = window;
  window.top = isTop ? window : {};
  const matchMedia = query => ({ matches: query === '(display-mode: ' + mode + ')' });
  vm.runInNewContext(script, {window, matchMedia, document: {referrer, getElementById: id => fields[id]}});
  return Object.fromEntries(Object.entries(fields).map(([key, el]) => [key, el.textContent]));
}

test('normal browser is never presented as confirmed app launch', () => {
  assert.deepEqual(loadPage(), {result: 'かなたけアプリで開いたかは未確認', mode: 'ブラウザ相当', marker: '確認できず'});
});

test('standalone without a package marker is still ambiguous', () => {
  assert.match(loadPage({mode: 'standalone'}).result, /起動元は未確認/);
});

test('package marker and standalone together are reported as signals, not proof', () => {
  assert.deepEqual(loadPage({mode: 'standalone', referrer: 'android-app://com.kanatake.app/'}), {
    result: 'かなたけのアプリ内表示と見られます', mode: 'アプリ風（単独表示）', marker: 'かなたけを示す情報あり',
  });
});

test('Custom Tab-like display with package marker calls for a manual check', () => {
  assert.match(loadPage({referrer: 'android-app://com.kanatake.app'}).result, /表示先は要確認/);
});

test('wrong-package markers and embedded frames cannot claim app context', () => {
  assert.equal(loadPage({mode: 'fullscreen', referrer: 'android-app://com.kanatake.app.example/'}).marker, '確認できず');
  assert.equal(loadPage({isTop: false, referrer: 'android-app://com.kanatake.app'}).result, '単独で開いたときだけ判定できます');
});

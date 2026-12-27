import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kalender } from '../server/kalender.js';

test('kalendrifail kordub iga päev aasta lõpuni ja helistab lugemise ajal', () => {
  const x = kalender('0730', '20270101');
  assert.match(x, /\r\nDTSTART:20270101T073000\r\n/);
  assert.match(x, /\r\nRRULE:FREQ=DAILY;UNTIL=20271231T235959\r\n/);
  assert.match(x, /\r\nTRIGGER:PT0M\r\n/);
  assert.ok(x.endsWith('END:VCALENDAR\r\n'));
  assert.ok(x.split('\r\n').every((r) => new TextEncoder().encode(r).length <= 75));
  assert.ok(x.replace(/\r\n /g, '').includes('https://piibel.tagahoov.ee/#tana'));
});

test('vigane kellaaeg või kuupäev ei anna faili', () => {
  for (const [a, p] of [['2460', '20270101'], ['730', '20270101'], ['0730', '20270230'], ['0730', '20280101'], ['0730\r\nX:1', '20270101'], [null, null]]) assert.equal(kalender(a, p), null);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ilmaValedeta, kontrolliPaevi, peatykk, valedTsitaadid } from '../server/kontroll.js';
import { RAAMATUD } from '../server/viited.js';

test('peatykk annab iga raamatu iga peatüki samad salmid mis JSON.parse', () => {
  for (const [k, [fail, , ptk]] of Object.entries(RAAMATUD)) {
    const toores = readFileSync(new URL(`../site/${fail}`, import.meta.url), 'utf8');
    const koik = JSON.parse(toores);
    ptk.forEach((_, i) => assert.deepEqual(peatykk(toores, i + 1), koik[i + 1].verses, `${k} ${i + 1}`));
    assert.equal(peatykk(toores, ptk.length + 1), null);
  }
});

test('kontrolliPaevi jätab vigased ja korduvad viited välja', () => {
  const p = (book, chapter, from, to) => ({ book, chapter, from, to, title: 'Pealkiri' });
  const r = kontrolliPaevi([p('jh', 99, 1, 5), p('xx', 1, 1, 5), p('jh', 0, 1, 5), p('jh', 11, 58, 60), p('jh', 11, 50, 99), p('jh', 11, 50, 52), p('ps', 23, 1, 6), p('constructor', 1, 1, 2), p('jh', 3, 5, 2)], 7);
  assert.deepEqual(r.map((d) => [d.ch, d.from, d.to]), [['jh-11', 50, 57], ['ps-23', 1, 6]]);
});

test('tsitaadid', () => {
  const loik = 'Jeesus nuttis.\nJuudid ütlesid: „Vaata, kuidas ta teda armastas!“';
  assert.deepEqual(valedTsitaadid(['Ta ütles: „Jeesus nuttis“ ja „kõik saab korda“.'], loik), ['kõik saab korda']);
  assert.equal(ilmaValedeta('„Jeesus nuttis“ ja „kõik saab korda“.', loik), '„Jeesus nuttis“ ja kõik saab korda.');
});

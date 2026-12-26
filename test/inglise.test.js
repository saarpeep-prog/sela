import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

/* Inglise tekst (site/en, tools/bsb.py) peab olema salm-salmilt Sela numeratsioonis. */
const loe = f => JSON.parse(readFileSync(new URL('../site/' + f, import.meta.url), 'utf8'));
const failid = readdirSync(new URL('../site/en/', import.meta.url));

test('kõik 66 raamatut on olemas ja igal Sela salmil on inglise vaste', () => {
  assert.equal(failid.length, 66);
  for (const f of failid) {
    const et = loe(f), en = loe('en/' + f);
    assert.deepEqual(Object.keys(en), Object.keys(et), f);
    for (const c of Object.keys(et)) {
      assert.deepEqual(Object.keys(en[c].verses), Object.keys(et[c].verses), `${f} ${c}`);
      for (const [v, t] of Object.entries(en[c].verses)) assert.ok(t.trim() && !t.includes('\\'), `${f} ${c}:${v}`);
      for (const s of en[c].sections) assert.ok(en[c].verses[s.start], `${f} ${c}: pealkiri ${s.title}`);
    }
  }
});

test('erinev numeratsioon on märgitud', () => {
  assert.equal(loe('en/joel.json')[3].nr[1], '2:28');
  assert.match(loe('en/joel.json')[3].verses[1], /pour out My Spirit/);
  assert.equal(loe('en/psalmid.json')[51].nr[3], '1');
  assert.match(loe('en/psalmid.json')[51].verses[3], /^Have mercy on me/);
  assert.equal(loe('en/malakia.json')[3].nr[19], '4:1');
  assert.match(loe('en/johannes.json')[3].verses[16], /^For God so loved the world/);
});

test('kronoloogilise kava inglise versioonis on kõik 365 päeva', () => {
  const et = loe('kronoloogiline-kava.json'), en = loe('kronoloogiline-kava.en.json');
  assert.equal(en.length, et.length);
  en.forEach((d, i) => {
    for (const k of ['title', 'context', 'question', 'prayer', 'ref']) assert.ok(d[k] && !/[õäöüÕÄÖÜ]/.test(d[k]), `päev ${i + 1}: ${k}`);
  });
  assert.equal(en[274].ref, 'Malachi 1–4');
});

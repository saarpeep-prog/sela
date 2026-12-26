// Pastori leht ja koguduse vaade päris Workeri (wrangler dev) ning võltsitud Google'i ja AI vastu. Raha ei kulu.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 8794;
const VOLTS = 8795;
const SAIT = `http://localhost:${PORT}`;
const paringud = [];
let wrangler;
let volts;
let kaust;

const vastus = (x) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify(x) }], usage: { input_tokens: 1000, output_tokens: 1000 },
});
const lugemine = (chapter) => ({ book: 'ps', chapter, from: 1, to: 4, title: `Psalm ${chapter}`, mote: 'Mõte.', kysimus: 'Küsimus?' });
const konspekt = (n, grupp) => ({
  kysimus: 'Kust tuleb rõõm?', lugu: 'Millal sina rõõmu kaotasid?',
  punktid: [1, 2, 3].map((v) => ({ title: `Samm ${v}`, from: v, to: v, mote: 'Ta ütles „seda lauset siin ei ole“.', tsitaat: 'seda katket ei ole tekstis' })),
  kristus: 'Kristus on rõõm.', samm: 'Täna ühe inimese.', lugemised: Array.from({ length: n }, (_, i) => lugemine(i + 1)), ...(grupp ? { grupp: ['A?', 'B?', 'C?', 'D?'] } : {}),
});
const tava = (p) => {
  const t = p.messages[0].content;
  if (t.startsWith('Koosta')) return { name: 'Rõõm, mis jääb', idee: 'Otsime rõõmu.', days: [1, 2, 3, 4].slice(0, +/Koosta (\d)/.exec(t)[1]).map((c) => ({ book: 'fl', chapter: c, from: 1, to: 11, title: `Teema ${c}`, peamote: 'SALAJANE peamõte.' })) };
  if (t.startsWith('Kirjuta jutluse')) return konspekt(+/täpselt (\d) argipäeva/.exec(t)[1], t.includes('- grupp:'));
  return { kokkuvote: 'Alustab küsimusega.' };
};
let vasta = tava;

before(async () => {
  volts = createServer((req, res) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      if (req.url === '/google') {
        const p = Object.fromEntries(new URLSearchParams(s));
        const [sub, nonce] = p.code.split('|');
        const t = { iss: 'https://accounts.google.com', aud: p.client_id, sub, nonce, exp: Date.now() / 1000 + 600 };
        return res.end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(t)).toString('base64url')}.x` }));
      }
      const p = JSON.parse(s);
      paringud.push(p);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(vastus(vasta(p))));
    });
  }).listen(VOLTS);
  kaust = mkdtempSync(join(tmpdir(), 'sela-kogudus-'));
  const vars = {
    KONTO_VOTI: 'testi-voti', ANDMETE_KOHT: 'kohalik', GOOGLE_ID: 'g-id', GOOGLE_SALADUS: 'g-saladus', GOOGLE_VAHETUS_URL: `http://localhost:${VOLTS}/google`,
    HALDUS_KOOD: 'peebu-kood', ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `http://localhost:${VOLTS}`, KUUPIIR_USD: '2',
  };
  wrangler = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--inspector-port', '0', '--persist-to', kaust, ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])],
    { cwd: new URL('..', import.meta.url), detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let logi = '';
  wrangler.stdout.on('data', (d) => (logi += d));
  wrangler.stderr.on('data', (d) => (logi += d));
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${SAIT}/api/kogudus`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Worker ei käivitunud:\n${logi}`);
});
after(() => {
  try { process.kill(-wrangler.pid); } catch {}
  volts.close();
  rmSync(kaust, { recursive: true, force: true });
});

class Seade {
  c = {};
  async paring(tee, o = {}) {
    const r = await fetch(SAIT + tee, { redirect: 'manual', ...o, headers: { Cookie: Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '), Origin: SAIT, ...o.headers } });
    for (const x of r.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(x);
      if (v) this.c[k] = v; else delete this.c[k];
    }
    return r;
  }
  async sisse(sub) {
    const a = await this.paring('/api/konto/google/alusta?nous=1&kust=pastor');
    const u = new URL(a.headers.get('Location'));
    const r = await this.paring(`/api/konto/google/tagasi?code=${encodeURIComponent(`${sub}|${u.searchParams.get('nonce')}`)}&state=${u.searchParams.get('state')}`);
    return r.headers.get('Location');
  }
  async json(tee, keha, headers) {
    const r = await this.paring(`/api/${tee}`, { method: keha ? 'POST' : 'GET', body: keha && JSON.stringify(keha), headers });
    return { status: r.status, x: await r.json() };
  }
  pastor = (tee, keha, headers) => this.json(`pastor/${tee}`, keha, headers);
}
const avalik = async (tee = '') => {
  const r = await fetch(`${SAIT}/api/kogudus${tee}`);
  return { status: r.status, x: await r.json() };
};
const paevi = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
/** Pühapäev, mille lugemised on kindlasti avanenud: 2 kuni 8 päeva tagasi. */
const algus = [2, 3, 4, 5, 6, 7, 8].map((n) => paevi(-n)).find((s) => new Date(s).getUTCDay() === 0);
const TAOTLUS = { nimi: 'Risttee kogudus', koht: 'Tartu', pastor: 'Mari Maasikas', kontakt: 'SALAKONTAKT 555' };
const SOOV = { text: 'SALAJANE kirjeldus: Filipi kiri', n: 4, algus, stiil: 'keller', grupp: true };
const mari = new Seade();
const haldur = new Seade();
let kid;
let seeria;

test('taotlus: ainult sisselogitule, kinnitab haldur', async () => {
  assert.equal((await new Seade().pastor('taotle', TAOTLUS)).status, 401);
  assert.equal(await mari.sisse('mari'), '/pastor#konto-sees');
  assert.equal((await mari.pastor('taotle', TAOTLUS, { Origin: 'https://kuri.ee' })).status, 403);
  assert.equal((await mari.pastor('taotle', { ...TAOTLUS, nimi: '' })).status, 400);
  const { x } = await mari.pastor('taotle', TAOTLUS);
  kid = x.kogudus.id;
  assert.equal(x.kogudus.kinnitatud, false);
  assert.equal((await mari.pastor('seeria', SOOV)).status, 403, 'enne kinnitamist ei saa midagi koostada');
  assert.deepEqual((await avalik()).x.kogudused, []);
  assert.equal((await avalik(`/${kid}`)).status, 404);

  await haldur.sisse('peep');
  assert.equal((await haldur.pastor('otsus', { id: kid, otsus: 'kinnita' })).status, 403);
  assert.equal((await haldur.pastor('haldur', { kood: 'vale' })).status, 403);
  assert.equal((await haldur.pastor('haldur', { kood: 'peebu-kood' })).status, 200);
  const h = (await haldur.json('pastor')).x;
  assert.equal(h.haldur, true);
  assert.equal(h.taotlused[0].kontakt, TAOTLUS.kontakt);
  assert.equal((await mari.json('pastor')).x.taotlused, undefined);
  assert.equal((await haldur.pastor('otsus', { id: kid, otsus: 'kinnita' })).status, 200);
  const l = (await avalik()).x;
  assert.deepEqual(l.kogudused, [{ id: kid, nimi: 'Risttee kogudus', koht: 'Tartu' }]);
  assert.equal(l.proov, true);
});

test('seeria: sisendi kontroll ja vigase viite parandamine', async () => {
  for (const v of [{ n: 5 }, { algus: '2026-12-26' }, { stiil: 'keegi' }, { text: '' }]) assert.equal((await mari.pastor('seeria', { ...SOOV, ...v })).status, 400);
  assert.equal((await mari.pastor('seeria', { ...SOOV, stiil: 'minu' })).x.viga, 'stiil');
  let katse = 0;
  vasta = (p) => {
    const x = tava(p);
    if (!katse++) x.days[1].chapter = 99;
    return x;
  };
  const { x } = await mari.pastor('seeria', SOOV);
  vasta = tava;
  assert.equal(katse, 2);
  seeria = x.seeria;
  assert.equal(seeria.pyhapaevad.length, 4);
  assert.equal(seeria.pyhapaevad[1].kuup, new Date(Date.parse(algus) + 7 * 864e5).toISOString().slice(0, 10));
  assert.match(paringud.at(-1).messages[0].content, /Tim Kelleri/);
});

test('pühapäev: konspekt valmib, valed tsitaadid eemaldatakse', async () => {
  assert.equal((await mari.pastor('avalda', { id: seeria.id, sees: true })).status, 409, 'pooliku seeria avaldamine');
  for (let i = 0; i < 4; i++) {
    const r = await mari.pastor('pyhapaev', { id: seeria.id, i });
    assert.equal(r.x.viga, undefined);
    seeria = r.x.seeria;
  }
  const [d] = seeria.pyhapaevad;
  assert.equal(d.konspekt.punktid[0].tsitaat, '');
  assert.doesNotMatch(d.konspekt.punktid[0].mote, /„/);
  assert.equal(d.lugemised.length, 5);
  assert.equal(seeria.pyhapaevad[3].lugemised.length, 6);
  assert.match(paringud.at(-1).messages[0].content, /Tekst Sela tõlkes:\n1 /);
});

test('kogudus näeb ainult avaldatut, avanenut ja mitte konspekti', async () => {
  assert.equal((await avalik(`/${kid}`)).x.seeria, null);
  await mari.pastor('muuda', { id: seeria.id, i: 0, valjad: { lugu: 'SALAJANE lugu' } });
  assert.equal((await mari.pastor('avalda', { id: seeria.id, sees: true })).status, 200);
  const { x } = await avalik(`/${kid}`);
  assert.equal(x.seeria.nimi, 'Rõõm, mis jääb');
  assert.doesNotMatch(JSON.stringify(x), /SALA|Samm|konspekt|keller|Maasikas/);
  const [a, b] = x.seeria.pyhapaevad;
  assert.equal(a.lugemised.length, 6);
  assert.deepEqual([a.lugemised[5].ch, a.lugemised[5].from], [b.ch, b.from], 'laupäeval on järgmise pühapäeva kirjakoht');
  assert.equal(a.grupp.length, 4);
  assert.deepEqual(Object.keys(x.seeria.pyhapaevad[3]), ['kuup', 'title', 'ch', 'from', 'to']);
  await mari.pastor('muuda', { id: seeria.id, valjad: { kysimused: false } });
  assert.deepEqual((await avalik(`/${kid}`)).x.seeria.pyhapaevad[0].grupp, []);
});

test('muutmine: kirjakoht, konspekt ja võõras seeria', async () => {
  const m = (valjad, i = 0) => mari.pastor('muuda', { id: seeria.id, i, valjad });
  assert.equal((await m({ koht: 'Jh 3:16' })).status, 409, 'avaldatud seerias kirjakohta ei muudeta');
  await mari.pastor('avalda', { id: seeria.id, sees: false });
  assert.equal((await m({ koht: 'Jh 3:999' })).x.viga, 'viide');
  assert.equal((await m({ title: '' })).status, 400);
  const k = { ...seeria.pyhapaevad[0].konspekt, samm: 'Uus samm' };
  assert.equal((await m({ konspekt: k })).x.seeria.pyhapaevad[0].konspekt.samm, 'Uus samm');
  const d = (await m({ koht: 'Jh 3:1–16' })).x.seeria.pyhapaevad[0];
  assert.equal(d.ch, 'jh-3');
  assert.equal(d.konspekt, undefined);
  assert.equal(d.lugu, 'SALAJANE lugu');

  const jyri = new Seade();
  await jyri.sisse('jyri');
  await jyri.pastor('taotle', { ...TAOTLUS, nimi: 'Teine kogudus' });
  await haldur.pastor('otsus', { id: (await jyri.json('pastor')).x.kogudus.id, otsus: 'kinnita' });
  for (const [tee, keha] of [['muuda', { valjad: { nimi: 'Võõras' } }], ['avalda', { sees: true }], ['kustuta', {}], ['pyhapaev', { i: 0 }]]) assert.equal((await jyri.pastor(tee, { id: seeria.id, ...keha })).status, 404);
});

test('minu stiil: jutlusi ei salvestata, päevapiir kehtib', async () => {
  assert.equal((await mari.pastor('stiil', { text: 'lühike' })).status, 400);
  const text = 'JUTLUSETEKST '.repeat(200);
  assert.equal((await mari.pastor('stiil', { text })).x.stiil, 'Alustab küsimusega.');
  await mari.pastor('seeria', { ...SOOV, stiil: 'minu' });
  assert.match(paringud.at(-1).messages[0].content, /<stiil>Alustab küsimusega/);
  await mari.pastor('stiil', { text });
  await mari.pastor('stiil', { text });
  assert.equal((await mari.pastor('stiil', { text })).x.viga, 'paevapiir');
});

test('kettal on tundlik sisu krüpteeritud; peatamine ja konto kustutamine eemaldavad koguduse', async () => {
  const failid = readdirSync(kaust, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /sqlite/.test(f.name));
  const kettal = failid.map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('');
  assert.match(kettal, /Risttee/);
  assert.doesNotMatch(kettal, /SALA|JUTLUSETEKST/);

  await haldur.pastor('otsus', { id: kid, otsus: 'peata' });
  assert.equal((await avalik(`/${kid}`)).status, 404);
  assert.equal((await mari.pastor('seeria', SOOV)).status, 403);
  await haldur.pastor('otsus', { id: kid, otsus: 'kinnita' });
  assert.equal((await avalik(`/${kid}`)).status, 200);
  assert.equal((await mari.paring('/api/konto', { method: 'DELETE' })).status, 200);
  assert.equal((await avalik(`/${kid}`)).status, 404);
});

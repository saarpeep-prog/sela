// Sisselogimine ja sünkroonimine päris Workeri (wrangler dev) ning võltsitud Google'i ja Apple'i vastu.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 8792;
const VOLTS = 8793;
const SAIT = `http://localhost:${PORT}`;
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
let wrangler;
let volts;
let kaust;
const vahetused = [];
const tyhistused = [];
let muuda = (t) => t;

async function kaivita(lisa = {}) {
  wrangler = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--inspector-port', '0', '--persist-to', kaust, ...Object.entries({ ...vars, ...lisa }).flatMap(([k, v]) => ['--var', `${k}:${v}`])],
    { cwd: new URL('..', import.meta.url), detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let logi = '';
  wrangler.stdout.on('data', (d) => (logi += d));
  wrangler.stderr.on('data', (d) => (logi += d));
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${SAIT}/api/konto`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Worker ei käivitunud:\n${logi}`);
}
let vars;
before(async () => {
  volts = createServer((req, res) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      const p = Object.fromEntries(new URLSearchParams(s));
      if (req.url === '/tyhista') {
        tyhistused.push(p);
        return res.end();
      }
      vahetused.push(p);
      const [sub, nonce] = p.code.split('|');
      const apple = req.url === '/apple';
      const t = muuda({ iss: apple ? 'https://appleid.apple.com' : 'https://accounts.google.com', aud: p.client_id, sub, nonce, email: 'mari@example.com', exp: Date.now() / 1000 + 600 });
      res.end(JSON.stringify({ id_token: `x.${b64(t)}.x`, ...(apple ? { refresh_token: `luba-${sub}` } : {}) }));
    });
  }).listen(VOLTS);
  kaust = mkdtempSync(join(tmpdir(), 'sela-konto-'));
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n');
  vars = {
    KONTO_VOTI: 'testi-voti', KONTO_PROOV: '0', ANDMETE_KOHT: 'kohalik', GOOGLE_ID: 'g-id', GOOGLE_SALADUS: 'g-saladus', APPLE_ID: 'ee.sela.veeb', APPLE_TIIM: 'TIIM', APPLE_VOTI_ID: 'KID', APPLE_VOTI: pem,
    GOOGLE_VAHETUS_URL: `http://localhost:${VOLTS}/google`, APPLE_VAHETUS_URL: `http://localhost:${VOLTS}/apple`, APPLE_TYHISTUS_URL: `http://localhost:${VOLTS}/tyhista`,
  };
  await kaivita();
});
after(() => {
  try { process.kill(-wrangler.pid); } catch {}
  volts.close();
  rmSync(kaust, { recursive: true, force: true });
});

/** Väike brauser: hoiab küpsiseid. */
class Seade {
  c = {};
  async paring(tee, o = {}) {
    const r = await fetch(SAIT + tee, { redirect: 'manual', ...o, headers: { Cookie: Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join('; '), Origin: SAIT, ...o.headers } });
    for (const x of r.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(x);
      assert.match(x, /; HttpOnly; Secure; SameSite=Lax$/);
      if (v) this.c[k] = v; else delete this.c[k];
    }
    return r;
  }
  async sisse(sub, pakkuja = 'google', q = 'nous=1') {
    const a = await this.paring(`/api/konto/${pakkuja}/alusta?${q}`);
    const u = new URL(a.headers.get('Location'), SAIT);
    this.luba = u;
    const code = encodeURIComponent(`${sub}|${u.searchParams.get('nonce')}`);
    const r = await this.paring(`/api/konto/${pakkuja}/tagasi?code=${code}&state=${u.searchParams.get('state')}`);
    return r.headers.get('Location');
  }
  async json(tee, keha, method = keha ? 'POST' : 'GET', headers) {
    const r = await this.paring(tee, { method, body: keha && JSON.stringify(keha), headers });
    return { status: r.status, x: await r.json() };
  }
  synk = async (muutused = [], nahtud = 0, nr = 0) => (await this.json('/api/konto/synk', { alates: nahtud, nahtud, nr, muutused })).x;
}

test('sisselogimine: PKCE, nonce, state ja nõusolek', async () => {
  const s = new Seade();
  assert.deepEqual((await s.json('/api/konto')).x, { google: true, apple: true, sees: false });
  assert.equal((await s.paring('/api/konto/google/alusta')).headers.get('Location'), '/#konto', 'ilma nõusolekuta ei alustata');
  assert.equal(await s.sisse('mari'), '/#konto-sees');
  assert.equal(s.luba.origin, 'https://accounts.google.com');
  assert.equal(s.luba.searchParams.get('redirect_uri'), `${SAIT}/api/konto/google/tagasi`);
  const v = vahetused.at(-1);
  const rasi = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v.code_verifier))).toString('base64url');
  assert.equal(rasi, s.luba.searchParams.get('code_challenge'));
  const k = (await s.json('/api/konto')).x;
  assert.equal(k.sees, true);
  assert.equal(k.paevik, false, 'päevik on alguses väljas');
  assert.deepEqual(k.viisid, ['google']);

  const t = new Seade();
  await t.paring('/api/konto/google/alusta?nous=1');
  assert.equal((await t.paring('/api/konto/google/tagasi?code=mari%7Cx&state=vale')).headers.get('Location'), '/#konto-viga');
  assert.equal((await new Seade().paring('/api/konto/google/tagasi?code=mari%7Cx&state=x')).headers.get('Location'), '/#konto-viga', 'ilma vooküpsiseta');
  for (const m of [{ nonce: 'vale' }, { aud: 'keegi-teine' }, { iss: 'https://kuri.example' }, { exp: 1 }, { sub: '' }]) {
    muuda = (x) => ({ ...x, ...m });
    assert.equal(await t.sisse('mari'), '/#konto-viga', JSON.stringify(m));
  }
  muuda = (x) => x;
  assert.equal((await t.json('/api/konto')).x.sees, false);
});

test('Apple: allkirjastatud saladus', async () => {
  const s = new Seade();
  assert.equal(await s.sisse('juhan', 'apple'), '/#konto-sees');
  assert.equal(s.luba.searchParams.get('response_mode'), 'query');
  assert.equal(s.luba.searchParams.has('scope'), false, 'nime ja e-posti ei küsita');
  const [p, k, a] = vahetused.at(-1).client_secret.split('.');
  assert.ok(verify('sha256', Buffer.from(`${p}.${k}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(a, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(k, 'base64url')).sub, 'ee.sela.veeb');
});

test('kaks seadet: muudatused liiguvad, vastuolu ei kirjuta midagi üle', async () => {
  const a = new Seade();
  const b = new Seade();
  await a.sisse('kaks');
  await b.sisse('kaks');
  let r = await a.synk([['d/jh-1', '2026-12-24'], ['m/jh.3.16', '2026-12-24']]);
  assert.equal(r.rev, 1);
  assert.deepEqual(r.muutused, [], 'enda muudatust tagasi ei saadeta');
  r = await b.synk([['d/jh-1', '2026-12-25']]);
  assert.deepEqual(r.vastuolu, ['d/jh-1']);
  assert.deepEqual(r.muutused.sort(), [['d/jh-1', '2026-12-24'], ['m/jh.3.16', '2026-12-24']]);
  r = await b.synk([['m/jh.3.16', null]], 1);
  assert.equal(r.rev, 2);
  assert.deepEqual((await a.synk([], 1)).muutused, [['m/jh.3.16', null]], 'kustutamine jõuab teise seadmesse');
  const c = new Seade();
  await c.sisse('keegi-teine');
  assert.deepEqual((await c.synk()).muutused, [], 'teine konto ei näe midagi');
});

test('päevik on eraldi lubamisel, krüpteeritud ja kaob väljalülitamisel', async () => {
  const a = new Seade();
  await a.sisse('paevik');
  await a.synk([['a/jh-1', 'SALAJANE mõte']]);
  assert.deepEqual((await a.synk()).muutused, [], 'ilma loata päevikut ei hoita');
  assert.deepEqual((await a.json('/api/konto/paevik', { sees: true })).x, { paevik: true, nr: 1, aeg: false, anr: 0 });
  assert.equal((await a.synk([['a/jh-1', 'SALAJANE mõte']], 0, 0)).uuesti, true, 'vana seisuga seade küsib uuesti');
  await a.synk([['a/jh-1', 'SALAJANE mõte'], ['d/jh-1', '2026-12-24'], ['a/v-2026-12-30-mjsk3x1zabc', 'SALAJANE vaba mõte']], 0, 1);
  assert.equal((await a.synk([], 0, 1)).muutused.length, 3);

  const failid = readdirSync(kaust, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  assert.ok(failid.length > 0);
  for (const f of failid) {
    const sisu = readFileSync(join(f.parentPath, f.name), 'latin1');
    for (const x of ['SALAJANE', 'a/jh-1', 'mari@example.com', 'luba-juhan']) assert.ok(!sisu.includes(x), `${x} on failis ${f.name}`);
  }

  await a.json('/api/konto/paevik', { sees: false });
  assert.deepEqual((await a.synk([], 0, 2)).muutused, [['d/jh-1', '2026-12-24']]);
});

test('lugemisaeg: ainult loaga, seadmete kaupa, kaob väljalülitamisel', async () => {
  const [a, b] = [new Seade(), new Seade()];
  const paev = { l: 300, k: 60, r: { 'jh.3': [[1, 36]] } };
  const saada = async (s, k, anr, nahtud = 0) => (await s.json('/api/konto/synk', { alates: nahtud, nahtud, nr: 0, anr, muutused: k ? [[k, paev]] : [] })).x;
  await a.sisse('aeg', 'google', 'nous=1');
  assert.equal((await a.json('/api/konto')).x.aeg, false, 'varasem nõusolek aega ei luba');
  await saada(a, 'n/2027-01-04.aaaaaaaa', 0);
  assert.deepEqual((await saada(a, null, 0)).muutused, [], 'ilma loata ei hoita');
  await b.sisse('aeg', 'google', 'nous=2');
  const x = (await b.json('/api/konto')).x;
  assert.deepEqual([x.aeg, x.anr], [true, 1]);
  assert.equal((await saada(a, 'n/2027-01-04.aaaaaaaa', 0)).uuesti, true, 'vana seisuga seade küsib uuesti');
  await saada(a, 'n/2027-01-04.aaaaaaaa', 1);
  await saada(b, 'n/2027-01-04.bbbbbbbb', 1);
  assert.equal((await saada(a, null, 1)).muutused.length, 2);
  assert.equal((await b.json('/api/konto/aeg', { sees: false })).x.aeg, false);
  assert.deepEqual((await saada(a, null, 2)).muutused, [], 'kustub serverist');
  await a.sisse('aeg', 'google', 'nous=2');
  assert.equal((await a.json('/api/konto')).x.aeg, false, 'uus sisselogimine ei lülita tagasi sisse');
});

test('teise sisselogimisviisi lisamine', async () => {
  const a = new Seade();
  await a.sisse('seo-g');
  await a.synk([['d/1', '2026-12-24']]);
  assert.equal(await a.sisse('seo-a', 'apple', 'seo=1'), '/#konto-seotud');
  assert.deepEqual((await a.json('/api/konto')).x.viisid, ['apple', 'google']);
  const b = new Seade();
  await b.sisse('seo-a', 'apple');
  assert.equal((await b.synk()).muutused.length, 1, 'Apple avab sama konto');
  const c = new Seade();
  await c.sisse('seo-c');
  assert.equal(await c.sisse('seo-a', 'apple', 'seo=1'), '/#konto-teine');
  assert.equal(await new Seade().sisse('seo-x', 'apple', 'seo=1'), '/#konto-viga', 'sidumiseks peab olema sees');
});

test('väljalogimine ja konto kustutamine', async () => {
  const a = new Seade();
  const b = new Seade();
  await a.sisse('lahkuja', 'apple');
  await b.sisse('lahkuja', 'apple');
  await a.synk([['d/1', '2026-12-24']]);
  const vana = { ...b.c };
  await b.json('/api/konto/valju', {});
  b.c = vana;
  assert.equal((await b.json('/api/konto/synk', { alates: 0, nahtud: 0, nr: 0, muutused: [] })).status, 401, 'väljalogitud võti enam ei kehti');
  assert.equal((await a.json('/api/konto', null, 'DELETE', { Origin: 'https://kuri.example' })).status, 403);
  await b.sisse('lahkuja', 'apple');
  assert.equal((await a.json('/api/konto', null, 'DELETE')).status, 200);
  assert.equal(tyhistused.at(-1).token, 'luba-lahkuja');
  assert.equal((await b.json('/api/konto')).x.sees, false, 'kustutamine logib välja ka teise seadme');
  await a.sisse('lahkuja', 'apple');
  assert.deepEqual((await a.synk()).muutused, [], 'uus konto algab tühjalt');
});

test('adminleht: numbrid ainult lubatud kontole', async () => {
  const a = new Seade();
  assert.equal((await a.json('/api/admin')).status, 401);
  await a.sisse('omanik');
  const keeld = await a.json('/api/admin');
  assert.equal(keeld.status, 403);
  assert.match(keeld.x.viide, /^[0-9a-f]{16}$/);
  assert.deepEqual(Object.keys(keeld.x).sort(), ['viga', 'viide'], 'numbreid keeldumisel ei anta');
  assert.equal((await a.json('/api/konto')).x.admin, undefined);

  const lopp = new Promise((r) => wrangler.once('exit', r));
  process.kill(-wrangler.pid);
  await lopp;
  await kaivita({ ADMIN_VIITED: `aaaaaaaaaaaaaaaa, ${keeld.x.viide}` });
  assert.equal((await a.json('/api/konto')).x.admin, true);
  for (const loe of [60, 40]) await a.json('/api/aeg', { loe, paev: loe === 60, astmed: loe === 60 ? [1] : [] });
  const { status, x } = await a.json('/api/admin');
  assert.equal(status, 200);
  assert.deepEqual(x.paevad[x.tana], { 'sek-loe': 100, seade: 1, 'aeg-1': 1 });
  assert.ok(x.kontod >= 1);
  assert.equal(x.teavitused, 0);
  assert.deepEqual([x.teavTana.saadetud, x.teavTana.loetud, x.teavTana.nurjus], [0, 0, 0]);
  const b = new Seade();
  await b.sisse('uudishimulik');
  assert.equal((await b.json('/api/admin')).status, 403);
});

test('sisendi piirid', async () => {
  const a = new Seade();
  const tyhi = { alates: 0, nahtud: 0, nr: 0, muutused: [] };
  assert.equal((await a.json('/api/konto/synk', tyhi)).status, 401);
  await a.sisse('piirid');
  assert.equal((await a.json('/api/konto/synk', tyhi, 'POST', { Origin: 'https://kuri.example' })).status, 403);
  for (const m of [[['x/1', 1]], [['d/1']], [['d/<b>', 1]], [['a/1', 'x'.repeat(170_000)]], 'x']) assert.equal((await a.json('/api/konto/synk', { ...tyhi, muutused: m })).status, 400);
  assert.equal((await a.json('/api/konto/synk', { ...tyhi, alates: -1 })).status, 400);
  assert.equal((await a.json('/api/konto/synk', { ...tyhi, muutused: Array.from({ length: 1500 }, (_, i) => [`d/jh-${i}`, '2026-12-24']) })).x.rev, 1);
});

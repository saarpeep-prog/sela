// Teavitused: krüpteerimine RFC 8291 näite vastu, ajad ja päris Worker võltsitud teavitusteenusega.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { jargmine, kirjakoht, kohalik, paevaNr } from '../server/lugemisaeg.js';
import { aadressSobib, b64, krypteeri, lahti } from '../server/tuukur.js';

const NAIDE = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

test('krüpteering vastab RFC 8291 näitele', async () => {
  const avalik = lahti('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  const jwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64(avalik.slice(1, 33)), y: b64(avalik.slice(33)) };
  const paar = { publicKey: await crypto.subtle.importKey('raw', avalik, EC, true, []), privateKey: await crypto.subtle.importKey('jwk', jwk, EC, false, ['deriveBits']) };
  const x = await krypteeri('When I grow up, I want to be a watermelon', NAIDE.p256dh, NAIDE.auth, { salt: lahti('DGv6ra1nlYgDCS1FRnbzlw'), paar });
  assert.equal(b64(x), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('teavituse aeg järgib lugeja kella ka kellakeeramise päeval', () => {
  const T = 'Europe/Tallinn';
  const iso = (n, a, z = T) => new Date(jargmine(Date.parse(n), a, z)).toISOString();
  assert.equal(iso('2026-12-28T10:00:00Z', 450), '2027-01-01T05:30:00.000Z', 'enne aastat esimesel jaanuaril');
  assert.equal(iso('2027-01-05T05:29:00Z', 450), '2027-01-05T05:30:00.000Z');
  assert.equal(iso('2027-01-05T05:30:00Z', 450), '2027-01-06T05:30:00.000Z');
  assert.equal(iso('2027-03-27T12:00:00Z', 450), '2027-03-28T04:30:00.000Z', 'suveaeg algab');
  assert.equal(iso('2027-10-30T12:00:00Z', 450), '2027-10-31T05:30:00.000Z', 'suveaeg lõpeb');
  assert.equal(iso('2027-05-01T12:00:00Z', 1290, 'America/Toronto'), '2027-05-02T01:30:00.000Z');
  assert.equal(jargmine(Date.parse('2027-12-31T12:00:00Z'), 450, T), null, 'aasta on läbi');
  assert.equal(paevaNr('2027-01-01'), 1);
  assert.equal(paevaNr('2027-12-31'), 365);
  assert.deepEqual(kohalik(Date.parse('2027-06-01T22:30:00Z'), T), { kuupaev: '2027-06-02', min: 90 });
  assert.equal(kirjakoht([['1ms', 12, 15], ['ps', 90, 90], ['js', 1, 1, 3, 9]]), '1Ms 12–15; Ps 90; Js 1:3–9');
});

test('sõnum läheb ainult tuntud teavitusteenusele', () => {
  for (const a of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-am3p.notify.windows.com/w/?token=x']) assert.ok(aadressSobib(a), a);
  for (const a of ['http://fcm.googleapis.com/x', 'https://muu.ee/x', 'https://push.apple.com.muu.ee/x', 'https://xpush.apple.com/x', 'https://fcm.googleapis.com:8080/x', null]) assert.ok(!aadressSobib(a), String(a));
});

const PORT = 8796;
const URL_ = `http://localhost:${PORT}`;
const saadud = [];
let kood = 201;
let teenus;
let wrangler;
let kaust;
const post = async (tee, keha, origin = URL_) => {
  const r = await fetch(`${URL_}/api/teavitus${tee}`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(keha) });
  return { status: r.status, x: await r.json() };
};
const lugeja = (nimi, lisa = {}) => ({ aadress: `https://fcm.googleapis.com/fcm/send/${nimi}`, ...NAIDE, aeg: 450, voond: 'Europe/Tallinn', loetud: '', ...lisa });

before(async () => {
  teenus = createServer((req, res) => {
    const osad = [];
    req.on('data', (c) => osad.push(c));
    req.on('end', () => {
      saadud.push({ tee: req.url, pais: req.headers, maht: Buffer.concat(osad).length });
      res.writeHead(kood).end();
    });
  }).listen(8797);
  kaust = mkdtempSync(join(tmpdir(), 'sela-t-'));
  wrangler = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--inspector-port', '0', '--persist-to', kaust, '--var', 'ANDMETE_KOHT:kohalik', '--var', 'TEAVITUSE_PROOV:http://localhost:8797'],
    { cwd: new URL('..', import.meta.url), detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${URL_}/api/teavitus`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Worker ei käivitunud');
});

after(() => {
  try {
    process.kill(-wrangler.pid);
  } catch {}
  teenus.close();
  rmSync(kaust, { recursive: true, force: true });
});

test('tellimus, proovisõnum ja loobumine', async () => {
  const { voti } = await (await fetch(`${URL_}/api/teavitus`)).json();
  assert.equal(lahti(voti).length, 65);
  assert.equal((await (await fetch(`${URL_}/api/teavitus`)).json()).voti, voti, 'võti jääb samaks');
  assert.equal((await post('', lugeja('a'), 'https://muu.ee')).status, 403);
  assert.equal((await post('', lugeja('a', { aadress: 'https://muu.ee/x' }))).status, 400);
  assert.equal((await post('', lugeja('a', { voond: 'Mars/Phobos' }))).status, 400);
  assert.equal((await post('', lugeja('a', { aeg: 1440 }))).status, 400);
  assert.equal((await post('', lugeja('a'))).status, 200);
  assert.deepEqual((await post('/proov', { aadress: lugeja('a').aadress })).x, { kood: 201 });
  const s = saadud.at(-1);
  assert.equal(s.tee, '/fcm/send/a');
  assert.equal(s.pais['content-encoding'], 'aes128gcm');
  assert.ok(s.maht > 86);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(s.pais.authorization);
  assert.equal(k, voti);
  const [pea, sisu, allkiri] = t.split('.');
  assert.equal(JSON.parse(Buffer.from(sisu, 'base64url')).aud, 'https://fcm.googleapis.com');
  const avalik = await crypto.subtle.importKey('raw', lahti(voti), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, avalik, lahti(allkiri), new TextEncoder().encode(`${pea}.${sisu}`)));

  assert.equal((await post('/vaheta', { ...lugeja('b'), vana: lugeja('a').aadress })).status, 200);
  assert.deepEqual((await post('/proov', { aadress: lugeja('a').aadress })).x, { kood: 0 }, 'vana aadress on kadunud');
  kood = 410;
  assert.deepEqual((await post('/proov', { aadress: lugeja('b').aadress })).x, { kood: 410 });
  kood = 201;
  assert.deepEqual((await post('/proov', { aadress: lugeja('b').aadress })).x, { kood: 0 }, 'aegunud aadress kustub');
  await post('', lugeja('c'));
  await post('/loobu', { aadress: lugeja('c').aadress });
  assert.deepEqual((await post('/proov', { aadress: lugeja('c').aadress })).x, { kood: 0 });
});

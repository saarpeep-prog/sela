// Käivitab päris Workeri (wrangler dev) võltsitud AI vastu. Päris AI-d ega raha see ei kasuta.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { KAVAD } from '../server/kavad.js';

const PORT = 8790;
const AI = 8791;
const URL_ = `http://localhost:${PORT}`;
let wrangler;
let ai;
let kaust;
let vasta;
const paringud = [];

const vastus = (x, output = 1000, stop = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: stop, stop_sequence: null,
  content: [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x) }],
  usage: { input_tokens: 1000, output_tokens: output },
});
const loend = (n) => ({ name: 'Uus algus', raske: true, days: Array.from({ length: n }, (_, i) => ({ book: 'ps', chapter: i + 1, from: 1, to: 4, title: `Päev ${i + 1}` })) });
const paev = { context: 'Taust.', question: 'Küsimus?', prayer: 'Palve.' };
const onLoend = (p) => p.messages[0].content.includes('päevade loend');
const tava = (p) => vastus(onLoend(p) ? loend(+/Koosta (\d+)/.exec(p.messages[0].content)[1]) : paev);

let ip = 1;
const post = async (tee, keha, pais = {}) => {
  const r = await fetch(`${URL_}/api/${tee}`, { method: 'POST', headers: { Origin: URL_, 'CF-Connecting-IP': `10.0.0.${ip}`, ...pais }, body: JSON.stringify(keha) });
  return { status: r.status, x: await r.json() };
};
const looKava = async (text = 'Olen väsinud', days = 7) => ({ text, ...(await post('kava', { text, days, luba: true })).x });

before(async () => {
  ai = createServer((req, res) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', async () => {
      const p = JSON.parse(s);
      paringud.push({ p, beta: req.headers['anthropic-beta'] });
      const v = await vasta(p);
      res.writeHead(v.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(v.keha ?? v));
    });
  }).listen(AI);
  kaust = mkdtempSync(join(tmpdir(), 'sela-'));
  wrangler = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', kaust, '--var', 'ANTHROPIC_API_KEY:test', '--var', `ANTHROPIC_BASE_URL:http://localhost:${AI}`, '--var', 'KUUPIIR_USD:2'],
    { cwd: new URL('..', import.meta.url), detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let logi = '';
  wrangler.stdout.on('data', (d) => (logi += d));
  wrangler.stderr.on('data', (d) => (logi += d));
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${URL_}/api/olek`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Worker ei käivitunud:\n${logi}`);
});
after(() => {
  try { process.kill(-wrangler.pid); } catch {}
  ai.close();
  rmSync(kaust, { recursive: true, force: true });
});

test('staatiline sait töötab edasi', async () => {
  const r = await fetch(`${URL_}/`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<title>Sela<\/title>/);
  assert.equal((await fetch(`${URL_}/johannes.json`)).status, 200);
});

test('kava, päev, jagamine ja jagamise lõpetamine', async () => {
  ip++;
  let katse = 0;
  vasta = (p) => {
    if (!onLoend(p)) return vastus({ ...paev, context: 'Ta ütles „seda siin ei ole“.' });
    const l = loend(7);
    if (!katse++) l.days[0].chapter = 999;
    return vastus(l);
  };
  const k = await looKava('SALAJANE kirjeldus');
  assert.equal(k.days.length, 7);
  assert.equal(katse, 2, 'vigane viide parandatakse teise katsega');
  assert.equal(k.hind, 0.048, 'hind sisaldab mõlemat katset');
  const viimane = paringud.at(-1);
  assert.equal(viimane.p.model, 'claude-opus-5-6');
  assert.equal(viimane.beta, 'server-side-fallback-2026-07-01');

  const d = (await post('paev', { kava: k, i: 0 })).x;
  assert.equal(d.context, 'Ta ütles seda siin ei ole.', 'vale tsitaat jääb jutumärkideta');
  assert.match(paringud.at(-1).p.messages[0].content, /1 Õnnis on inimene, \/ kes ei käi/);

  assert.equal((await post('jaga', { kava: k })).status, 400, 'poolik kava ei lähe jagamisele');
  vasta = tava;
  for (let i = 0; i < 7; i++) Object.assign(k.days[i], i ? (await post('paev', { kava: k, i })).x : d);
  assert.equal((await post('jaga', { kava: { ...k, name: 'Muudetud' } })).status, 403);
  const muudetud = structuredClone(k);
  muudetud.days[3].prayer = 'Võõras tekst';
  assert.equal((await post('jaga', { kava: muudetud })).status, 403);
  const j = (await post('jaga', { kava: k })).x;
  const saadud = await (await fetch(`${URL_}/api/jaga/${j.id}`)).json();
  assert.equal(saadud.days.length, 7);
  assert.ok(!JSON.stringify(saadud).includes('SALAJANE') && !('text' in saadud) && !('sig' in saadud.days[0]));
  const kustuta = (v) => fetch(`${URL_}/api/jaga/${j.id}`, { method: 'DELETE', headers: { 'X-Kustutus': v } });
  assert.equal((await kustuta('vale')).status, 404);
  assert.equal((await kustuta(j.kustutus)).status, 200);
  assert.equal((await fetch(`${URL_}/api/jaga/${j.id}`)).status, 404);
});

test('sisendi piirid, luba ja päritolu', async () => {
  ip++;
  vasta = tava;
  const enne = paringud.length;
  assert.equal((await post('kava', { text: 'Tere', days: 7 })).x.viga, 'luba');
  assert.equal((await post('kava', { text: 'x', days: 7, luba: true })).x.viga, 'sisend');
  assert.equal((await post('kava', { text: 'Tere', days: 400, luba: true })).x.viga, 'sisend');
  assert.equal((await post('kava', { text: 'Tere', days: 7, luba: true }, { Origin: 'https://muu.ee' })).status, 403);
  assert.equal((await post('kava', null)).status, 400);
  const k = await looKava();
  assert.equal((await post('paev', { kava: { ...k, text: 'Muu tekst' }, i: 0 })).status, 403);
  assert.equal(paringud.length, enne + 1);
});

test('keeldumine ja vead annavad selge koodi, veaga vastus ei maksa', async () => {
  ip++;
  vasta = () => vastus('', 10, 'refusal');
  assert.equal((await post('kava', { text: 'Tere', days: 7, luba: true })).x.viga, 'keeldus');
  vasta = () => ({ status: 529, keha: { type: 'error', error: { type: 'overloaded_error', message: 'x' } } });
  assert.equal((await post('kava', { text: 'Tere', days: 7, luba: true })).x.viga, 'hoivatud');
  vasta = () => ({ status: 401, keha: { type: 'error', error: { type: 'authentication_error', message: 'x' } } });
  assert.equal((await post('kava', { text: 'Tere', days: 7, luba: true })).x.viga, 'seadistus');
  assert.equal((await post('kava', { text: 'Tere', days: 7, luba: true })).x.viga, 'paevapiir', 'neljas kava samal päeval');
});

test('mõtte järgi otsing annab ainult olemasolevad kohad', async () => {
  ip++;
  const koht = (book, chapter, from, to, miks = 'Sobib.') => ({ book, chapter, from, to, miks });
  vasta = () => vastus({ raske: false, kohad: [koht('1tm', 4, 8, 8), koht('1tm', 4, 8, 9), koht('mt', 99, 1, 1), koht('sk', 4, 60, 61), koht('ps', 147, 10, 90)] }, 300);
  const { x } = await post('otsi', { text: 'füüsiline jõud ja Jumala vägi' });
  assert.deepEqual(x.kohad.map((d) => [d.k, d.ch, d.from, d.to]), [['1tm', 4, 8, 8], ['ps', 147, 10, 19]]);
  assert.equal(x.hind, 0.01);
  const { p } = paringud.at(-1);
  assert.equal(p.output_config.effort, 'low');
  assert.match(p.system, /mäletab ainult umbes/);
  assert.match(p.messages[0].content, /<kirjeldus>füüsiline jõud ja Jumala vägi<\/kirjeldus>/);
  vasta = () => vastus({ raske: true, kohad: [] });
  assert.deepEqual((await post('otsi', { text: 'midagi muud' })).x, { kohad: [], raske: true, hind: 0.024 });
  assert.equal((await post('otsi', { text: 'x' })).status, 400);
  assert.equal((await post('otsi', { text: 'x'.repeat(301) })).status, 400);
  assert.equal((await post('otsi', { text: 'Tere' }, { Origin: 'https://muu.ee' })).status, 403);
  assert.equal((await (await fetch(`${URL_}/api/olek`)).json()).otsi, true);
  for (let i = 2; i < 20; i++) await post('otsi', { text: 'veel üks' });
  assert.equal((await post('otsi', { text: 'veel üks' })).x.viga, 'paevapiir');
});

test('kuupiirist ei lähe üle ka samaaegsete päringutega', async () => {
  // Piir on testis 2 dollarit. Iga vastus maksab 0,004 + 0,1 dollarit.
  const enne = paringud.length;
  vasta = async (p) => {
    await new Promise((r) => setTimeout(r, 50));
    return vastus(onLoend(p) ? loend(7) : paev, 5000);
  };
  const viis = async (nr) => {
    const r = await fetch(`${URL_}/api/kava`, { method: 'POST', headers: { Origin: URL_, 'CF-Connecting-IP': `10.1.0.${nr}` }, body: JSON.stringify({ text: 'Tere', days: 7, luba: true }) });
    return (await r.json()).viga ?? 'ok';
  };
  const tulemused = [];
  for (let voor = 0; voor < 6; voor++) tulemused.push(...(await Promise.all(Array.from({ length: 8 }, (_, i) => viis(voor * 8 + i)))));
  const ok = tulemused.filter((x) => x === 'ok').length;
  assert.deepEqual([...new Set(tulemused)].sort(), ['kuupiir', 'ok']);
  assert.equal(paringud.length - enne, ok);
  assert.ok(ok * 0.104 < 2 && ok > 5, `õnnestus ${ok}`);
  const olek = await (await fetch(`${URL_}/api/olek`)).json();
  assert.equal(olek.tais, true);
  assert.equal(olek.otsi, false);
  ip++;
  assert.equal((await post('otsi', { text: 'Tere' })).x.viga, 'kuupiir');
});

test('jõulutervituse statistika loeb ainult lubatud sündmusi', async () => {
  const saada = (k, origin = URL_) => fetch(`${URL_}/api/stat`, { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '10.0.9.1' }, body: k });
  assert.equal((await saada('ava-edasi')).status, 200);
  assert.equal((await saada('ava-edasi')).status, 200);
  assert.equal((await saada('saada-nimega')).status, 200);
  assert.equal((await saada('otsi-sona')).status, 200);
  assert.equal((await saada('otsi-motte')).status, 200);
  assert.equal((await saada('Mari')).status, 400);
  assert.equal((await saada('ava-peep', 'https://muu.example')).status, 403);
  const x = await (await fetch(`${URL_}/api/stat`)).json();
  const paev = Object.values(x).at(-1);
  assert.equal(paev['ava-edasi'], 2);
  assert.equal(paev['saada-nimega'], 1);
  assert.equal(paev['ava-peep'], undefined);
});

test('kasutusaeg: ainult lubatud arvud, avalikus statistikas seda ei ole', async () => {
  const x = { loe: 60, kuula: 5, muu: 3, uus: true, paev: true, nadal: true, kuu: true, astmed: [1], kavad: [['jh', 1, 1, 2, 0], ['oma', 1, 0, 0, 0]] };
  assert.equal((await post('aeg', x)).status, 200);
  assert.equal((await post('aeg', { loe: 10 })).status, 200);
  assert.equal((await post('aeg', x, { Origin: 'https://muu.ee' })).status, 403);
  for (const y of [null, { loe: -1 }, { loe: 1.5 }, { loe: 901 }, { loe: 500, kuula: 500 }, { paev: 5 }, { astmed: [2] }, { astmed: [1, 1] }, { astmed: 'x' }, { kavad: [['olematu', 1, 0, 0, 0]] }, { kavad: [['jh', 2, 0, 0, 0]] }, { kavad: [['jh', 1, 0, 0, 0], ['jh', 1, 0, 0, 0]] }, { kavad: [['jh', 1]] }, { kavad: 'jh' }]) assert.equal((await post('aeg', y)).status, 400, JSON.stringify(y));
  assert.equal((await fetch(`${URL_}/api/admin`)).status, 401);
  assert.doesNotMatch(await (await fetch(`${URL_}/api/stat`)).text(), /sek-|seade|aeg-|kava/);
});

test('serveri kavade nimed vastavad äpile', () => {
  const rida = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8').split('\n').find((l) => l.startsWith('const BOOKS='));
  const B = runInNewContext(rida.replace('const BOOKS=', '(').replace(/;$/, ')'));
  const { oma, ...nimed } = KAVAD;
  assert.deepEqual(nimed, Object.fromEntries(Object.keys(B).filter((k) => B[k].plan).map((k) => [k, B[k].name])));
  assert.ok(oma);
});

test('kalendrifail tuleb serverist õige tüübiga', async () => {
  const r = await fetch(`${URL_}/api/kalender?aeg=0730&algus=20270101`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Content-Type'), /^text\/calendar/);
  assert.match(r.headers.get('Content-Disposition'), /^attachment/); // muidu jääb brauserisse tühi leht
  assert.match(await r.text(), /DTSTART:20270101T073000/);
  assert.equal((await fetch(`${URL_}/api/kalender?aeg=0730&algus=20270101`, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(`${URL_}/api/kalender?aeg=2500&algus=20270101`)).status, 400);
});

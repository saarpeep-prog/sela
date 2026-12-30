import { kysi, Viga } from './ai.js';
import { LOENDI_SKEEM, OTSINGU_REEGLID, OTSINGU_SKEEM, PAEVA_SKEEM, loendiJuhis, otsinguJuhis, paevaJuhis } from './juhis.js';
import { kalender } from './kalender.js';
import { admin, ainultAdmin, loeAeg } from './kasutus.js';
import { konto } from './konto.js';
import { ilmaValedeta, kontrolliKohad, kontrolliPaevi, lyhike, peatykk, valedTsitaadid } from './kontroll.js';
import { kohalik } from './lugemisaeg.js';
import { teavitus } from './teavitused.js';
import { RAAMATUD } from './viited.js';

export { Konto } from './kontoladu.js';
export { Ladu } from './ladu.js';
export { Teavitused } from './teavitused.js';

/*
 * Sela serveriosa: kasutaja oma lugemiskavad, mõtte järgi otsing ja vabatahtlik konto (/api/konto…, vt konto.js).
 *   GET    /api/olek       kas kavu saab praegu koostada ja mõtte järgi otsida
 *   POST   /api/otsi       mõtte kirjeldus -> sobivad kirjakohad
 *   POST   /api/kava       kirjeldus ja pikkus -> kava nimi ja päevade kirjakohad
 *   POST   /api/paev       ühe päeva taust, küsimus ja palve
 *   POST   /api/jaga       valmis kava -> lühike link
 *   GET    /api/jaga/:id   jagatud kava
 *   GET    /api/kalender   igapäevase lugemise meeldetuletus kalendrifailina (vt kalender.js)
 *   /api/teavitus…         igapäevase lugemise teavitused (vt teavitused.js)
 *   POST   /api/aeg        nimedeta kasutusaeg, GET /api/admin kokkuvõte adminlehele (vt kasutus.js)
 *   DELETE /api/jaga/:id   jagamise lõpetamine (päis X-Kustutus)
 * Kava, päeva ja otsingu vastuses on ka „hind“: selle päringu tegelik AI kulu dollarites.
 * Kirjeldust ei salvestata ega logita. Server hoiab ainult neid kavu, mida kasutaja ise jagab.
 */

const PIKKUSED = [7, 14, 30];
const PAEVAPIIR = { kava: 3, paev: 90, jaga: 20, otsi: 20 };
// Mõtte järgi otsing peatub, kui see osa kuupiirist on täis, et kavade koostamiseks jääks samuti raha.
const OTSINGU_OSA = 0.7;
const MAX_KEHA = 200_000;
// Sündmused, mida loetakse (ainult arvud). Jõulutervitus: saatmine nimega/nimeta, avamine ja jõululoo juurde minek Peebu või edasisaadetud lingilt.
// Otsi leht: kumba otsingut kasutati (sõna või mõtte järgi), ilma otsingu tekstita.
// Piibel aastaga: kutse avamine ja edasisaatmine, kaasa lugema tulek ja kalendri nupu vajutus.
const STAT = ['saada-nimega', 'saada-nimeta', 'ava-peep', 'ava-edasi', 'loe-peep', 'loe-edasi', 'otsi-sona', 'otsi-motte', 'aasta-ava', 'aasta-saada', 'koos-liitu', 'koos-kalender'];
const tallinnaPaev = (t = Date.now()) => kohalik(t, 'Europe/Tallinn').kuupaev;

const json = (x, status = 200) =>
  new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const viga = (kood, status = 400) => json({ viga: kood }, status);

const juhuslik = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghjkmnpqrstuvwxyz234567890'[b & 31]).join('');

let voti;
async function allkirjaVoti(ladu) {
  voti ??= await crypto.subtle.importKey('raw', new TextEncoder().encode(await ladu.voti()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return voti;
}
async function allkirjasta(ladu, x) {
  const s = await crypto.subtle.sign('HMAC', await allkirjaVoti(ladu), new TextEncoder().encode(JSON.stringify(x)));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function kehtib(ladu, x, sig) {
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const baidid = Uint8Array.from(sig.match(/../g), (h) => parseInt(h, 16));
  return crypto.subtle.verify('HMAC', await allkirjaVoti(ladu), baidid, new TextEncoder().encode(JSON.stringify(x)));
}
/* Allkiri kinnitab, et teksti kirjutas Sela server. Nii ei saa jagamise kaudu suvalist teksti Sela nime all levitada. */
const loendiSisu = (k) => ['loend', k.id, k.name, k.raske, k.text, k.days.map((d) => [d.ch, d.from, d.to, d.title])];
const paevaSisu = (k, i, d) => ['paev', k.id, k.name, k.raske, k.days.length, i, d.ch, d.from, d.to, d.title, d.context, d.question, d.prayer];

/** Külastaja tunnus päevapiiri jaoks: IP-aadressist arvutatud räsi, mis kustub järgmisel päeval. */
async function kylastaja(req, ladu) {
  const ip = req.headers.get('CF-Connecting-IP') ?? '';
  const osa = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  return (await allkirjasta(ladu, ['ip', new Date().toISOString().slice(0, 10), osa])).slice(0, 24);
}

/** Pikk vastus: saadab ootamise ajal tühikuid, et telefon ühendust ei katkestaks. JSON.parse jätab need vahele. */
function pikk(ctx, too) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const kirjuta = (s) => w.write(new TextEncoder().encode(s)).catch(() => {});
  const t = setInterval(() => kirjuta(' '), 8000);
  ctx.waitUntil(
    (async () => {
      let x;
      try {
        x = await too();
      } catch (e) {
        if (!(e instanceof Viga)) console.error('Viga', e?.name);
        x = { viga: e instanceof Viga ? e.kood : 'muu' };
      }
      clearInterval(t);
      await kirjuta(JSON.stringify(x));
      await w.close().catch(() => {});
    })(),
  );
  kirjuta(' ');
  return new Response(readable, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function koostaKava(env, ladu, text, n) {
  const arve = { mikro: 0 };
  let parim = null;
  for (let katse = 0; katse < 2; katse++) {
    const lisa = katse ? '\nEelmises vastuses olid mõned viited valed, korduvad või puudu. Kontrolli, et iga peatükk ja salm on päriselt olemas.' : '';
    const r = await kysi(env, ladu, loendiJuhis(text, n, lisa), LOENDI_SKEEM, 9000, arve);
    const days = kontrolliPaevi(r?.days, n);
    if (r && days.length === n) {
      parim = { id: juhuslik(10), name: lyhike(r.name, 60) || 'Minu kava', raske: r.raske === true, days };
      break;
    }
  }
  if (!parim) throw new Viga('viited');
  return { ...parim, sig: await allkirjasta(ladu, loendiSisu({ ...parim, text })), hind: arve.mikro / 1e6 };
}

async function kirjutaPaev(env, ladu, kava, i) {
  const d = kava.days[i];
  const [k, c] = d.ch.split('-');
  const r = await env.ASSETS.fetch(`https://sela/${RAAMATUD[k][0]}`);
  const salmid = r.ok ? peatykk(await r.text(), +c) : null;
  if (!salmid) throw new Viga('muu');
  let loik = '';
  for (let v = d.from; v <= d.to; v++) if (salmid[v]) loik += `${v} ${salmid[v].replace(/\s*\n\s*/g, ' / ')}\n`;
  const ilmaNumbriteta = loik.replace(/^\d+ /gm, '');
  let lisa = '';
  let viimane = null;
  const arve = { mikro: 0 };
  for (let katse = 0; katse < 2; katse++) {
    const x = await kysi(env, ladu, paevaJuhis(kava, i, loik, lisa), PAEVA_SKEEM, 4000, arve);
    if (!x?.context?.trim() || !x.question?.trim() || !x.prayer?.trim()) continue;
    viimane = { context: lyhike(x.context, 2000), question: lyhike(x.question, 500), prayer: lyhike(x.prayer, 1000) };
    const valed = valedTsitaadid(Object.values(viimane), ilmaNumbriteta);
    if (!valed.length) break;
    lisa = `\nEelmises vastuses ei olnud need tsitaadid täpsed: ${valed.join(' | ')}. Paranda need või jäta jutumärgid ära.`;
  }
  if (!viimane) throw new Viga('muu');
  for (const f of Object.keys(viimane)) viimane[f] = ilmaValedeta(viimane[f], ilmaNumbriteta);
  return { ...viimane, sig: await allkirjasta(ladu, paevaSisu(kava, i, { ...d, ...viimane })), hind: arve.mikro / 1e6 };
}

async function otsiKohad(env, ladu, text) {
  const arve = { mikro: 0 };
  const r = await kysi(env, ladu, otsinguJuhis(text), OTSINGU_SKEEM, 3000, arve, { reeglid: OTSINGU_REEGLID, effort: 'low' });
  if (!r) throw new Viga('muu');
  return { kohad: kontrolliKohad(r.kohad), raske: r.raske === true, hind: arve.mikro / 1e6 };
}

const tekstSobib = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
const paevSobib = (d) => /^[a-z0-9]+-\d+$/.test(d?.ch) && Number.isInteger(d.from) && Number.isInteger(d.to) && tekstSobib(d.title, 80);
const kavaSobib = (k) =>
  tekstSobib(k?.id, 10) && tekstSobib(k.name, 60) && typeof k.raske === 'boolean' && Array.isArray(k.days) && PIKKUSED.includes(k.days.length) && k.days.every(paevSobib);

async function api(req, env, ctx, tee) {
  const ladu = env.LADU.getByName('sela');
  const piir = Number(env.KUUPIIR_USD) * 1e6;

  if (tee === 'konto' || tee.startsWith('konto/')) {
    const lubatud = async () => ladu.loenda(`konto:${await kylastaja(req, ladu)}`, 50);
    return konto(req, env, tee.slice(5), { json, viga, juhuslik, lubatud });
  }

  if (tee === 'teavitus' || tee.startsWith('teavitus/')) {
    const lubatud = async () => ladu.loenda(`teavitus:${await kylastaja(req, ladu)}`, 60);
    return teavitus(req, env, tee.slice(8), { json, viga, lubatud });
  }

  if (tee === 'olek' && req.method === 'GET') {
    if (!env.ANTHROPIC_API_KEY || !(piir > 0)) return json({ koosta: false, otsi: false });
    // Broneering on suurem kui tegelik kulu, seega on piir täis veidi enne kümmet dollarit.
    const { summa } = await ladu.kulunud();
    return json({ koosta: true, tais: summa > piir - 600_000, otsi: summa < piir * OTSINGU_OSA });
  }

  if (tee === 'kalender' && ['GET', 'HEAD'].includes(req.method)) {
    const q = new URL(req.url).searchParams;
    const fail = kalender(q.get('aeg'), q.get('algus'));
    if (!fail) return viga('sisend');
    return new Response(fail, {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="sela-lugemine.ics"', 'Cache-Control': 'no-store' },
    });
  }

  const m = /^jaga\/([a-z0-9]{12})$/.exec(tee);
  if (m && req.method === 'GET') {
    const kava = await ladu.loe(m[1]);
    return kava ? json(JSON.parse(kava)) : viga('puudub', 404);
  }
  if (m && req.method === 'DELETE') {
    return (await ladu.kustuta(m[1], req.headers.get('X-Kustutus') ?? '')) ? json({ ok: true }) : viga('puudub', 404);
  }

  if (tee === 'stat' && req.method === 'GET') {
    const rows = await ladu.statid(tallinnaPaev(Date.now() - 30 * 864e5));
    const out = {};
    // Inimeste arv ja aeg on ainult adminlehel.
    for (const { paev, voti, n } of rows) if (!ainultAdmin(voti)) (out[paev] ??= {})[voti] = n;
    return json(out);
  }
  if (tee === 'stat' && req.method === 'POST') {
    if (req.headers.get('Origin') !== new URL(req.url).origin) return viga('paritolu', 403);
    const k = (await req.text()).trim();
    if (!STAT.includes(k)) return viga('sisend');
    if (!(await ladu.loenda(`stat:${await kylastaja(req, ladu)}`, 100))) return viga('paevapiir', 429);
    await ladu.stat(tallinnaPaev(), k);
    return json({ ok: true });
  }

  if (tee === 'aeg' && req.method === 'POST') {
    if (req.headers.get('Origin') !== new URL(req.url).origin) return viga('paritolu', 403);
    const s = await req.text();
    let summad = null;
    try {
      summad = s.length <= 4000 ? loeAeg(JSON.parse(s)) : null;
    } catch {}
    if (!summad) return viga('sisend');
    // Mobiilivõrgus on ühe IP-aadressi taga palju lugejaid, seetõttu on piir kõrge.
    if (!(await ladu.loenda(`aeg:${await kylastaja(req, ladu)}`, 2000))) return viga('paevapiir', 429);
    await ladu.liida(tallinnaPaev(), summad);
    return json({ ok: true });
  }
  if (tee === 'admin' && req.method === 'GET') return admin(req, env, ladu, { json, viga, tana: tallinnaPaev() });

  if (req.method !== 'POST' || !['kava', 'paev', 'jaga', 'otsi'].includes(tee)) return viga('puudub', 404);
  if (req.headers.get('Origin') !== new URL(req.url).origin) return viga('paritolu', 403);
  const toores = await req.text();
  if (toores.length > MAX_KEHA) return viga('suur', 413);
  let b;
  try {
    b = JSON.parse(toores);
  } catch {
    return viga('sisend');
  }
  if (!b || typeof b !== 'object') return viga('sisend');
  if (tee !== 'jaga' && !env.ANTHROPIC_API_KEY) return viga('seadistus', 503);
  const kes = await kylastaja(req, ladu);

  if (tee === 'kava') {
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length < 3 || text.length > 600 || !PIKKUSED.includes(b.days)) return viga('sisend');
    if (b.luba !== true) return viga('luba');
    if (!(await ladu.loenda(`kava:${kes}`, PAEVAPIIR.kava))) return viga('paevapiir', 429);
    return pikk(ctx, () => koostaKava(env, ladu, text, b.days));
  }

  if (tee === 'otsi') {
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length < 3 || text.length > 300) return viga('sisend');
    if ((await ladu.kulunud()).summa >= piir * OTSINGU_OSA) return viga('kuupiir', 429);
    if (!(await ladu.loenda(`otsi:${kes}`, PAEVAPIIR.otsi))) return viga('paevapiir', 429);
    return pikk(ctx, () => otsiKohad(env, ladu, text));
  }

  if (!kavaSobib(b.kava)) return viga('sisend');

  if (tee === 'paev') {
    const { kava, i } = b;
    if (!Number.isInteger(i) || !kava.days[i] || !tekstSobib(kava.text, 600)) return viga('sisend');
    if (!(await kehtib(ladu, loendiSisu(kava), kava.sig))) return viga('allkiri', 403);
    if (!(await ladu.loenda(`paev:${kes}`, PAEVAPIIR.paev)) || !(await ladu.loenda(`paev:${kava.id}:${i}`, 3))) return viga('paevapiir', 429);
    return pikk(ctx, () => kirjutaPaev(env, ladu, kava, i));
  }

  const { kava } = b;
  for (const [i, d] of kava.days.entries()) {
    if (!tekstSobib(d.context, 2000) || !tekstSobib(d.question, 500) || !tekstSobib(d.prayer, 1000)) return viga('sisend');
    if (!(await kehtib(ladu, paevaSisu(kava, i, d), d.sig))) return viga('allkiri', 403);
  }
  if (!(await ladu.loenda(`jaga:${kes}`, PAEVAPIIR.jaga))) return viga('paevapiir', 429);
  const id = juhuslik(12);
  const kustutus = juhuslik(24);
  const days = kava.days.map(({ ch, from, to, title, context, question, prayer }) => ({ ch, from, to, title, context, question, prayer }));
  await ladu.salvesta(id, JSON.stringify({ name: kava.name, raske: kava.raske, days }), kustutus);
  return json({ id, kustutus });
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, ctx, pathname.slice(5));
    } catch (e) {
      console.error('Viga', e?.name);
      return viga('muu', 500);
    }
  },
};

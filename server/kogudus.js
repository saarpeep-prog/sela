import { kysi, Viga } from './ai.js';
import { koht, sess } from './konto.js';
import { ilmaValedeta, kontrolliPaevi, lyhike, onLoigus, peatykk, valedTsitaadid } from './kontroll.js';
import { JUTLUSE_REEGLID, SEERIA_SKEEM, STIILID, STIILI_SKEEM, pyhapaevaJuhis, pyhapaevaSkeem, seeriaJuhis, stiiliJuhis } from './jutlusejuhis.js';
import { RAAMATUD } from './viited.js';

/*
 * Pastori jutluseseeriad ja koguduse vaade.
 * Kõigile:
 *   GET  /api/kogudus               kinnitatud kogudused
 *   GET  /api/kogudus/:id           avaldatud seeria: teemad, avanenud nädalate lugemised ja kodugrupi küsimused
 * Sisse logitud pastorile (/api/pastor…, kõik peale esimese on POST):
 *   GET  ''        kogudus ja seeriad; haldurile ka taotlused
 *   taotle         koguduse taotlus, mille haldur kinnitab
 *   haldur         teeb konto halduriks (saladus HALDUS_KOOD)
 *   otsus          haldur kinnitab, peatab või kustutab koguduse
 *   stiil          pastori enda jutlustest stiili kokkuvõte; jutlusi ei salvestata
 *   seeria         uus seeria: nimi, teemad ja kirjakohad
 *   pyhapaev       ühe pühapäeva konspekt, nädala lugemised ja kodugrupi küsimused
 *   muuda, avalda, kustuta
 */

const PIKKUSED = [3, 4, 6, 8];
const PAEVAPIIR = { seeria: 4, pyhapaev: 24, stiil: 3 };
// Jutluste koostamine peatub, kui see osa AI kuupiirist on täis, et lugejate kavadele jääks samuti raha.
const PASTORI_OSA = 0.8;
// Nädala lugemised avanevad pühapäeval pärast jumalateenistust, Eesti aja järgi.
const AVANEB_KELL = '13';
const LAUPAEV = { mote: 'See on järgmise pühapäeva kirjakoht. Loe see rahulikult läbi.', kysimus: 'Mis sulle siin silma jääb?' };

const eestiAeg = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Tallinn' });
const lisaPaevi = (kuup, n) => new Date(Date.parse(`${kuup}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const onPyhapaev = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00Z`)) && new Date(`${s}T00:00Z`).getUTCDay() === 0;
const tekst = (s, min, max) => (typeof s === 'string' && s.trim().length >= min && s.trim().length <= max ? s.trim() : null);
const ladu = (env) => koht(env, env.KOGUDUSED).getByName('kogudused');

async function loik(env, d) {
  const [k, c] = d.ch.split('-');
  const r = await env.ASSETS.fetch(`https://sela/${RAAMATUD[k][0]}`);
  const salmid = r.ok ? peatykk(await r.text(), +c) : null;
  if (!salmid) throw new Viga('muu');
  let out = '';
  for (let v = d.from; v <= d.to; v++) if (salmid[v]) out += `${v} ${salmid[v].replace(/\s*\n\s*/g, ' / ')}\n`;
  return out;
}

/** „Fl 1:12–26“ -> kirjakoht, mis on Selas päriselt olemas, või null. */
export function loeViide(s) {
  const m = /^\s*([1-5]?)\.?\s*([a-zõäöüšž]+)\.?\s*(\d+)\s*[:,]\s*(\d+)(?:\s*[-–—]\s*(\d+))?\s*$/i.exec(String(s ?? ''));
  if (!m) return null;
  const nimi = (m[1] + m[2]).toLowerCase();
  const book = Object.keys(RAAMATUD).find((k) => k === nimi || RAAMATUD[k][1].toLowerCase().replace(/[\s.]/g, '') === nimi);
  const [d] = kontrolliPaevi([{ book, chapter: +m[3], from: +m[4], to: +(m[5] ?? m[4]), title: 'x' }], 1);
  return d && d.to === +(m[5] ?? m[4]) ? { ch: d.ch, from: d.from, to: d.to } : null;
}

async function koostaSeeria(env, ai, kogudused, kogudus, sisend, juhuslik) {
  const arve = { mikro: 0 };
  for (let katse = 0; katse < 2; katse++) {
    const lisa = katse ? '\nEelmises vastuses olid mõned viited valed, korduvad või puudu. Kontrolli, et iga peatükk ja salm on päriselt olemas.' : '';
    const r = await kysi(env, ai, seeriaJuhis({ ...sisend, minu: kogudus.stiil }, lisa), SEERIA_SKEEM, 8000, arve, { reeglid: JUTLUSE_REEGLID });
    const days = [];
    for (const d of r?.days ?? []) {
      const [x] = kontrolliPaevi([d], 1);
      const peamote = lyhike(d.peamote, 200);
      if (x && peamote && !days.some((y) => y.ch === x.ch && y.from === x.from)) days.push({ ...x, peamote });
    }
    if (days.length < sisend.n) continue;
    const { text, algus, stiil, grupp } = sisend;
    const s = {
      nimi: lyhike(r.name, 60) || 'Uus seeria', idee: lyhike(r.idee, 400), text, algus, stiil, grupp, kysimused: grupp,
      pyhapaevad: days.slice(0, sisend.n).map((d, i) => ({ ...d, kuup: lisaPaevi(algus, 7 * i) })),
    };
    const id = juhuslik(12);
    if (!(await kogudused.lisaSeeria(kogudus.id, id, s))) throw new Viga('palju');
    return { seeria: { id, avaldatud: false, ...s }, hind: arve.mikro / 1e6 };
  }
  throw new Viga('viited');
}

async function koostaPyhapaev(env, ai, kogudused, kogudus, s, i) {
  const d = s.pyhapaevad[i];
  const tekstNumbritega = await loik(env, d);
  const puhasTekst = tekstNumbritega.replace(/^\d+ /gm, '');
  // Laupäevane lugemine on järgmise pühapäeva kirjakoht; viimasel nädalal on kõik kuus uued.
  const vaja = i === s.pyhapaevad.length - 1 ? 6 : 5;
  const arve = { mikro: 0 };
  let lisa = '';
  let parim = null;
  for (let katse = 0; katse < 2; katse++) {
    const x = await kysi(env, ai, pyhapaevaJuhis(s, i, tekstNumbritega, kogudus.stiil, vaja, lisa), pyhapaevaSkeem(s.grupp), 10_000, arve, { reeglid: JUTLUSE_REEGLID });
    if (!x) continue;
    const lugemised = [];
    for (const l of x.lugemised) {
      const [y] = kontrolliPaevi([l], 1);
      if (y && !lugemised.some((z) => z.ch === y.ch && z.from === y.from)) lugemised.push({ ...y, mote: ilmaValedeta(lyhike(l.mote, 500), ''), kysimus: ilmaValedeta(lyhike(l.kysimus, 300), '') });
    }
    const konspekt = {
      kysimus: lyhike(x.kysimus, 400), lugu: lyhike(x.lugu, 400),
      punktid: x.punktid.slice(0, 3).map((p) => {
        const sees = p.from >= d.from && p.to <= d.to && p.from <= p.to;
        return { title: lyhike(p.title, 120), from: sees ? p.from : d.from, to: sees ? p.to : d.to, mote: lyhike(p.mote, 800), tsitaat: lyhike(p.tsitaat, 400).replace(/^[„“”"]+|[„“”"]+$/g, '') };
      }),
      kristus: lyhike(x.kristus, 800), samm: lyhike(x.samm, 500),
    };
    const grupp = s.grupp ? x.grupp.slice(0, 6).map((q) => lyhike(q, 300)).filter(Boolean) : [];
    if (konspekt.punktid.length < 3 || !konspekt.kysimus || !konspekt.kristus || !konspekt.samm || lugemised.length < vaja) {
      lisa = '\nEelmine vastus oli poolik või mõned viited olid valed. Kontrolli, et iga peatükk ja salm on päriselt olemas.';
      continue;
    }
    parim = { konspekt, lugemised: lugemised.slice(0, vaja), grupp };
    const tekstid = [konspekt.kysimus, ...konspekt.punktid.map((p) => p.mote), konspekt.kristus, konspekt.samm, ...grupp];
    const valed = [...valedTsitaadid(tekstid, puhasTekst), ...konspekt.punktid.map((p) => p.tsitaat).filter((t) => t && !onLoigus(t, puhasTekst))];
    if (!valed.length) break;
    lisa = `\nEelmises vastuses ei olnud need tsitaadid täpsed: ${valed.join(' | ')}. Paranda need.`;
  }
  if (!parim) throw new Viga('muu');
  const puhasta = (t) => ilmaValedeta(t, puhasTekst);
  const k = parim.konspekt;
  for (const p of k.punktid) {
    p.mote = puhasta(p.mote);
    if (!onLoigus(p.tsitaat, puhasTekst)) p.tsitaat = '';
  }
  for (const f of ['kysimus', 'kristus', 'samm']) k[f] = puhasta(k[f]);
  parim.grupp = parim.grupp.map(puhasta);
  const uus = await kogudused.muuda(kogudus.id, s.id, { i, pyhapaev: parim });
  if (!uus) throw new Viga('puudub');
  return { seeria: uus, hind: arve.mikro / 1e6 };
}

/** Kõik, mida kogudus näha tohib. Konspekt, peamõte, pastori lugu ja kirjeldus jäävad siit välja. */
function avalikSeeria(s, nyyd) {
  return {
    id: s.id, nimi: s.nimi, idee: s.idee,
    pyhapaevad: s.pyhapaevad.map(({ kuup, title, ch, from, to, lugemised = [], grupp = [] }, i) => {
      const x = { kuup, title, ch, from, to };
      if (nyyd < `${kuup} ${AVANEB_KELL}`) return x;
      const j = s.pyhapaevad[i + 1];
      return { ...x, lugemised: j ? [...lugemised.slice(0, 5), { ch: j.ch, from: j.from, to: j.to, title: j.title, ...LAUPAEV }] : lugemised, grupp: s.kysimused ? grupp : [] };
    }),
  };
}

/** Käimasolev seeria, selle puudumisel järgmine. Seeria viimane nädal lõpeb kuus päeva pärast viimast pühapäeva. */
const praegune = (seeriad, tana) => seeriad.filter((s) => lisaPaevi(s.pyhapaevad.at(-1).kuup, 6) >= tana).sort((a, b) => a.algus.localeCompare(b.algus))[0];

export async function kogudus(req, env, tee, { json, viga }) {
  if (req.method !== 'GET' || !env.KONTO_VOTI) return viga('puudub', 404);
  if (tee === '') return json({ kogudused: await ladu(env).avalikud(), ...(env.KOGUDUS_PROOV === '1' ? { proov: true } : {}) });
  const m = /^\/([a-z0-9]{12})$/.exec(tee);
  const k = m && (await ladu(env).avalik(m[1]));
  if (!k) return viga('puudub', 404);
  const nyyd = eestiAeg();
  const s = praegune(k.seeriad, nyyd.slice(0, 10));
  return json({ id: k.id, nimi: k.nimi, koht: k.koht, tana: nyyd.slice(0, 10), seeria: s ? avalikSeeria(s, nyyd) : null });
}

/** Pastori parandused. Tagastab muudatuse või null, kui sisend ei sobi. */
function muudatus(b, s) {
  const v = b.valjad;
  if (!v || typeof v !== 'object') return null;
  if (b.i === undefined) {
    const yld = {};
    if ('nimi' in v) yld.nimi = tekst(v.nimi, 1, 60);
    if ('idee' in v) yld.idee = tekst(v.idee, 0, 400);
    if ('kysimused' in v) yld.kysimused = typeof v.kysimused === 'boolean' ? v.kysimused : null;
    return Object.keys(yld).length && !Object.values(yld).includes(null) ? { yld } : null;
  }
  const d = Number.isInteger(b.i) && s.pyhapaevad[b.i];
  if (!d) return null;
  const p = {};
  if ('title' in v) p.title = tekst(v.title, 1, 80);
  if ('peamote' in v) p.peamote = tekst(v.peamote, 1, 200);
  if ('lugu' in v) p.lugu = tekst(v.lugu, 0, 3000);
  if ('grupp' in v) p.grupp = Array.isArray(v.grupp) && v.grupp.length <= 8 && v.grupp.every((q) => tekst(q, 1, 300)) ? v.grupp.map((q) => q.trim()) : null;
  if ('konspekt' in v) {
    const k = v.konspekt;
    const punktid = d.konspekt && Array.isArray(k?.punktid) && k.punktid.length === d.konspekt.punktid.length
      ? k.punktid.map((x, j) => ({ ...d.konspekt.punktid[j], title: tekst(x?.title, 1, 200), mote: tekst(x?.mote, 0, 3000) })) : null;
    const osad = punktid && { kysimus: tekst(k.kysimus, 0, 1000), kristus: tekst(k.kristus, 0, 3000), samm: tekst(k.samm, 0, 1000) };
    p.konspekt = osad && !Object.values(osad).includes(null) && punktid.every((x) => x.title !== null && x.mote !== null) ? { ...d.konspekt, ...osad, punktid } : null;
  }
  if ('koht' in v) {
    const uus = loeViide(v.koht);
    if (!uus) return { viga: 'viide' };
    // Uue kirjakoha jaoks tuleb konspekt uuesti koostada. Pastori enda lugu jääb alles.
    if (uus.ch !== d.ch || uus.from !== d.from || uus.to !== d.to) Object.assign(p, uus, { konspekt: undefined, lugemised: undefined, grupp: undefined });
  }
  return Object.values(p).includes(null) ? null : { i: b.i, pyhapaev: p };
}

async function samaKood(a, b) {
  const r = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([r(a), r(b)]);
  return crypto.subtle.timingSafeEqual(x, y);
}

export async function pastor(req, env, ctx, tee, { json, viga, juhuslik, pikk, ai }) {
  const sessioon = env.KONTO_VOTI ? sess(req, env) : null;
  const sees = !!sessioon && (await sessioon.ladu.kontrolli(sessioon.voti));
  if (tee === '' && req.method === 'GET') {
    const x = { google: !!(env.KONTO_VOTI && env.GOOGLE_ID && env.GOOGLE_SALADUS), sees };
    if (!sees) return json(x);
    const l = ladu(env);
    const [k, haldur] = await Promise.all([l.minu(sessioon.id), l.onHaldur(sessioon.id)]);
    return json({ ...x, haldur, kogudus: k, seeriad: k?.kinnitatud ? await l.seeriad(k.id) : [], ...(haldur ? { taotlused: await l.taotlused() } : {}) });
  }
  if (req.method !== 'POST') return viga('puudub', 404);
  if (req.headers.get('Origin') !== new URL(req.url).origin) return viga('paritolu', 403);
  if (!sees) return viga('sisse', 401);
  const toores = await req.text();
  if (toores.length > 200_000) return viga('suur', 413);
  let b;
  try {
    b = JSON.parse(toores);
  } catch {
    return viga('sisend');
  }
  if (!b || typeof b !== 'object') return viga('sisend');
  const l = ladu(env);

  if (tee === '/haldur') {
    if (!env.HALDUS_KOOD || !(await ai.loenda(`haldur:${sessioon.id}`, 5)) || !(await ai.loenda('haldur', 30))) return viga('paevapiir', 429);
    if (typeof b.kood !== 'string' || !(await samaKood(b.kood.trim(), env.HALDUS_KOOD))) return viga('kood', 403);
    await l.lisaHaldur(sessioon.id);
    return json({ ok: true });
  }
  if (tee === '/otsus') {
    if (!(await l.onHaldur(sessioon.id))) return viga('luba', 403);
    if (typeof b.id !== 'string' || !['kinnita', 'peata', 'kustuta'].includes(b.otsus)) return viga('sisend');
    const ok = b.otsus === 'kustuta' ? await l.kustutaKogudus(b.id) : await l.kinnita(b.id, b.otsus === 'kinnita');
    return ok ? json({ taotlused: await l.taotlused() }) : viga('puudub', 404);
  }
  if (tee === '/taotle') {
    const x = { nimi: tekst(b.nimi, 3, 80), koht: tekst(b.koht, 2, 60), pastor: tekst(b.pastor, 3, 80), kontakt: tekst(b.kontakt, 5, 120) };
    if (Object.values(x).includes(null)) return viga('sisend');
    if (!(await ai.loenda(`taotle:${sessioon.id}`, 10))) return viga('paevapiir', 429);
    await l.taotle(sessioon.id, juhuslik(12), x);
    return json({ kogudus: await l.minu(sessioon.id) });
  }

  const k = await l.minu(sessioon.id);
  if (!k?.kinnitatud) return viga('kinnitamata', 403);

  const aiTohib = async (mis) => {
    if (!env.ANTHROPIC_API_KEY) return viga('seadistus', 503);
    if ((await ai.kulunud()).summa >= Number(env.KUUPIIR_USD) * 1e6 * PASTORI_OSA) return viga('kuupiir', 429);
    return (await ai.loenda(`${mis}:${k.id}`, PAEVAPIIR[mis])) ? null : viga('paevapiir', 429);
  };

  if (tee === '/stiil') {
    const text = tekst(b.text, 1500, 60_000);
    if (!text) return viga('sisend');
    const ei = await aiTohib('stiil');
    if (ei) return ei;
    return pikk(ctx, async () => {
      const arve = { mikro: 0 };
      const r = await kysi(env, ai, stiiliJuhis(text), STIILI_SKEEM, 4000, arve, { reeglid: JUTLUSE_REEGLID });
      const stiil = lyhike(r?.kokkuvote, 2500);
      if (!stiil) throw new Viga('muu');
      await l.seaStiil(k.id, stiil);
      return { stiil, hind: arve.mikro / 1e6 };
    });
  }

  if (tee === '/seeria') {
    const text = tekst(b.text, 3, 600);
    const tana = eestiAeg().slice(0, 10);
    if (!text || !PIKKUSED.includes(b.n) || typeof b.grupp !== 'boolean' || !(b.stiil === 'minu' || Object.hasOwn(STIILID, b.stiil))) return viga('sisend');
    if (!onPyhapaev(b.algus) || b.algus < lisaPaevi(tana, -60) || b.algus > lisaPaevi(tana, 400)) return viga('sisend');
    if (b.stiil === 'minu' && !k.stiil) return viga('stiil');
    const ei = await aiTohib('seeria');
    if (ei) return ei;
    return pikk(ctx, () => koostaSeeria(env, ai, l, k, { text, n: b.n, algus: b.algus, stiil: b.stiil, grupp: b.grupp }, juhuslik));
  }

  const s = typeof b.id === 'string' ? await l.seeria(k.id, b.id) : null;
  if (!s) return viga('puudub', 404);

  if (tee === '/pyhapaev') {
    if (!Number.isInteger(b.i) || !s.pyhapaevad[b.i]) return viga('sisend');
    const ei = await aiTohib('pyhapaev');
    if (ei) return ei;
    return pikk(ctx, () => koostaPyhapaev(env, ai, l, k, s, b.i));
  }
  if (tee === '/muuda') {
    const m = muudatus(b, s);
    if (!m || m.viga) return viga(m?.viga ?? 'sisend');
    if (s.avaldatud && 'ch' in (m.pyhapaev ?? {})) return viga('avaldatud', 409);
    return json({ seeria: await l.muuda(k.id, s.id, m) });
  }
  if (tee === '/avalda') {
    if (typeof b.sees !== 'boolean') return viga('sisend');
    if (b.sees && !s.pyhapaevad.every((d) => d.konspekt)) return viga('poolik', 409);
    await l.avalda(k.id, s.id, b.sees);
    return json({ seeria: { ...s, avaldatud: b.sees } });
  }
  if (tee === '/kustuta') {
    await l.kustutaSeeria(k.id, s.id);
    return json({ ok: true });
  }
  return viga('puudub', 404);
}

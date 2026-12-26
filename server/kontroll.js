import { RAAMATUD } from './viited.js';

const lyhike = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export { lyhike };

/** Jätab alles ainult päevad, mille kirjakoht on Selas päriselt olemas. */
export function kontrolliPaevi(days, n) {
  const out = [];
  const olnud = new Set();
  for (const d of Array.isArray(days) ? days : []) {
    const r = Object.hasOwn(RAAMATUD, d?.book) ? RAAMATUD[d.book] : null;
    const viimane = r?.[2][d.chapter - 1];
    const title = lyhike(d?.title, 80);
    if (!viimane || !title || !(d.from >= 1) || d.from > viimane || !(d.to >= d.from)) continue;
    const to = Math.min(d.to, viimane, d.from + 39);
    const ch = `${d.book}-${d.chapter}`;
    if (olnud.has(`${ch}:${d.from}`)) continue;
    olnud.add(`${ch}:${d.from}`);
    out.push({ ch, from: d.from, to, title });
    if (out.length === n) break;
  }
  return out;
}

/** Mõtte järgi otsingu vasted: ainult Selas olemas olevad kohad, kõige rohkem kuus. */
export function kontrolliKohad(kohad) {
  const out = [];
  for (const d of Array.isArray(kohad) ? kohad : []) {
    const viimane = Object.hasOwn(RAAMATUD, d?.book) ? RAAMATUD[d.book][2][d.chapter - 1] : 0;
    if (!viimane || !(d.from >= 1) || d.from > viimane || !(d.to >= d.from)) continue;
    if (out.some((x) => x.k === d.book && x.ch === d.chapter && x.from === d.from)) continue;
    out.push({ k: d.book, ch: d.chapter, from: d.from, to: Math.min(d.to, viimane, d.from + 9), miks: lyhike(d.miks, 200) });
    if (out.length === 6) break;
  }
  return out;
}

/**
 * Võtab raamatu JSON-tekstist välja ühe peatüki. Suurt faili tervikuna ei parsita,
 * sest Workeri tasuta paketis on päringu kohta 10 ms protsessoriaega.
 */
export function peatykk(json, nr) {
  const algus = new RegExp(`"${nr}":\\s?(?=\\{"(?:sections|sup|verses)")`).exec(json);
  if (!algus) return null;
  const a = algus.index + algus[0].length;
  const jargmine = /,\s?"\d+":\s?\{"(?:sections|sup|verses)"/g;
  jargmine.lastIndex = a;
  const j = jargmine.exec(json);
  return JSON.parse(j ? json.slice(a, j.index) : json.slice(a, json.lastIndexOf('}'))).verses;
}

const norm = (s) => s.replace(/[„“”"‚‘’'«»]/g, '').replace(/[\s/]+/g, ' ').trim().replace(/[.,;:!?…]+$/, '').toLowerCase();
const TSITAAT = /[„“”"]([^„“”"]+)[“”"]/g;

/** Tsitaadid, mida lõigus sõna-sõnalt ei ole. */
export function valedTsitaadid(tekstid, loik) {
  const koik = norm(loik);
  return tekstid.flatMap((t) => [...t.matchAll(TSITAAT)].map((m) => m[1])).filter((t) => !koik.includes(norm(t)));
}

/** Kas katke on lõigus sõna-sõnalt olemas. */
export const onLoigus = (katke, loik) => norm(katke) !== '' && norm(loik).includes(norm(katke));

/** Võtab ebatäpselt tsitaadilt jutumärgid ära, et ümbersõnastus ei näeks välja nagu piiblitekst. */
export function ilmaValedeta(tekst, loik) {
  const koik = norm(loik);
  return tekst.replace(TSITAAT, (m, t) => (koik.includes(norm(t)) ? m : t));
}

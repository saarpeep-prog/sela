import { KAVAD } from './kavad.js';
import { kontodeArv, vaataja } from './konto.js';

/*
 * Kasutusnumbrid ja adminleht.
 *   POST /api/aeg     Sela äpp: mitu sekundit loeti, kuulati ja muidu vaadati, ning kas see seade on täna, sel nädalal või sel kuul esimest korda siin;
 *                     lisaks kavade kaupa: kas alustas, kas loeb sel nädalal esimest korda, mitu päeva luges läbi ja kas lõpetas kava
 *   GET  /api/admin   kokkuvõte adminlehele (site/admin.html); ainult kontole, mille tunnus on muutujas ADMIN_VIITED
 * Seadme tunnust ei saadeta ega salvestata: seade peab ise meeles, mille kohta ta on juba teatanud, ja server liidab ainult päeva summasid.
 */
const LUGU = 400;
const MAX_SEK = 900;
/* päevas veedetud aja astmed minutites: igast astmest teatab seade üks kord päevas */
const ASTMED = [1, 5, 15, 30];

const KAVA = ['kava', 'kavan', 'kavap', 'kaval'];

const SUMMAD = ['sek-loe', 'sek-kuula', 'sek-muu', 'seade', 'seade-uus', 'seade-nadal', 'seade-kuu', ...ASTMED.map((a) => `aeg-${a}`)];

/** Arvud, mida näeb ainult adminlehel. */
export const ainultAdmin = (voti) => SUMMAD.includes(voti) || KAVA.includes(voti.split('-')[0]);

const kavaSobib = (x) =>
  Array.isArray(x) && x.length === 5 && typeof x[0] === 'string' && Object.hasOwn(KAVAD, x[0]) && x.slice(1).every((n, i) => Number.isInteger(n) && n >= 0 && n <= (i === 2 ? 50 : 1));

const sek = (x) => Number.isInteger(x) && x >= 0 && x <= MAX_SEK;

/** Kontrollib äpi saadetut ja tagastab liidetavad paarid; null = vigane. */
export function loeAeg(b) {
  if (!b || typeof b !== 'object') return null;
  const { loe = 0, kuula = 0, muu = 0, uus = false, paev = false, nadal = false, kuu = false, astmed = [], kavad = [] } = b;
  if (![loe, kuula, muu].every(sek) || loe + kuula + muu > MAX_SEK) return null;
  if (![uus, paev, nadal, kuu].every((x) => typeof x === 'boolean')) return null;
  if (!Array.isArray(astmed) || new Set(astmed).size !== astmed.length || !astmed.every((a) => ASTMED.includes(a))) return null;
  if (!Array.isArray(kavad) || !kavad.every(kavaSobib) || new Set(kavad.map((x) => x[0])).size !== kavad.length) return null;
  return [
    ['sek-loe', loe], ['sek-kuula', kuula], ['sek-muu', muu],
    ['seade', +paev], ['seade-uus', +uus], ['seade-nadal', +nadal], ['seade-kuu', +kuu],
    ...astmed.map((a) => [`aeg-${a}`, 1]),
    ...kavad.flatMap(([k, ...n]) => KAVA.map((v, i) => [`${v}-${k}`, n[i]])),
  ].filter(([, n]) => n > 0);
}

export const onAdmin = (env, viide) => !!viide && (env.ADMIN_VIITED ?? '').split(/[\s,]+/).includes(viide);

export async function admin(req, env, ladu, { json, viga, tana }) {
  const viide = await vaataja(req, env);
  if (!viide) return viga('sisse', 401);
  // Oma konto tunnust näeb ainult konto omanik; selle järgi saab ta adminiks lisada.
  if (!onAdmin(env, viide)) return json({ viga: 'luba', viide }, 403);
  const alates = new Date(Date.parse(tana) - LUGU * 864e5).toISOString().slice(0, 10);
  const teav = env.ANDMETE_KOHT === 'kohalik' ? env.TEAVITUSED : env.TEAVITUSED.jurisdiction('eu');
  const [read, kontod, teavitused, teavTana, jagatud, { summa }] = await Promise.all([
    ladu.statid(alates), kontodeArv(env), teav.getByName('aasta').arv(), teav.getByName('aasta').kokkuvote(), ladu.jagatuid(), ladu.kulunud(),
  ]);
  const paevad = {};
  for (const { paev, voti, n } of read) (paevad[paev] ??= {})[voti] = n;
  return json({ tana, paevad, kavad: KAVAD, kontod, teavitused, teavTana, jagatud, ai: { kulu: summa / 1e6, piir: Number(env.KUUPIIR_USD) } });
}

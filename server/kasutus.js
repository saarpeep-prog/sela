import { kontodeArv, vaataja } from './konto.js';

/*
 * Kasutusnumbrid ja adminleht.
 *   POST /api/aeg     Sela äpp: mitu sekundit loeti, kuulati ja muidu vaadati, ning kas see seade on täna, sel nädalal või sel kuul esimest korda siin
 *   GET  /api/admin   kokkuvõte adminlehele (site/admin.html); ainult kontole, mille tunnus on muutujas ADMIN_VIITED
 * Seadme tunnust ei saadeta ega salvestata: seade peab ise meeles, mille kohta ta on juba teatanud, ja server liidab ainult päeva summasid.
 */
const LUGU = 400;
const MAX_SEK = 900;
/* päevas veedetud aja astmed minutites: igast astmest teatab seade üks kord päevas */
const ASTMED = [1, 5, 15, 30];

export const SUMMAD = ['sek-loe', 'sek-kuula', 'sek-muu', 'seade', 'seade-uus', 'seade-nadal', 'seade-kuu', ...ASTMED.map((a) => `aeg-${a}`)];

const sek = (x) => Number.isInteger(x) && x >= 0 && x <= MAX_SEK;

/** Kontrollib äpi saadetut ja tagastab liidetavad paarid; null = vigane. */
export function loeAeg(b) {
  if (!b || typeof b !== 'object') return null;
  const { loe = 0, kuula = 0, muu = 0, uus = false, paev = false, nadal = false, kuu = false, astmed = [] } = b;
  if (![loe, kuula, muu].every(sek) || loe + kuula + muu > MAX_SEK) return null;
  if (![uus, paev, nadal, kuu].every((x) => typeof x === 'boolean')) return null;
  if (!Array.isArray(astmed) || new Set(astmed).size !== astmed.length || !astmed.every((a) => ASTMED.includes(a))) return null;
  return [
    ['sek-loe', loe], ['sek-kuula', kuula], ['sek-muu', muu],
    ['seade', +paev], ['seade-uus', +uus], ['seade-nadal', +nadal], ['seade-kuu', +kuu],
    ...astmed.map((a) => [`aeg-${a}`, 1]),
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
  const [read, kontod, teavitused, jagatud, { summa }] = await Promise.all([
    ladu.statid(alates), kontodeArv(env), teav.getByName('aasta').arv(), ladu.jagatuid(), ladu.kulunud(),
  ]);
  const paevad = {};
  for (const { paev, voti, n } of read) (paevad[paev] ??= {})[voti] = n;
  return json({ tana, paevad, kontod, teavitused, jagatud, ai: { kulu: summa / 1e6, piir: Number(env.KUUPIIR_USD) } });
}

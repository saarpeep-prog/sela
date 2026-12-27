import { RAAMATUD } from './viited.js';

/* Ühise aastalugemise päev ja teavituse aeg. 1. jaanuar 2027 on 1. päev. */
export const AASTA = 2027;
const ALGUS = Date.UTC(AASTA, 0, 1);
export const paevaNr = (kuupaev) => Math.round((Date.parse(kuupaev + 'T00:00:00Z') - ALGUS) / 864e5) + 1;

export function voondSobib(tz) {
  try {
    return typeof tz === 'string' && tz.length <= 60 && !!new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    return false;
  }
}

/** Kuupäev ja kellaaeg (minutites) antud vööndis. */
export function kohalik(t, tz) {
  const o = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
  return { kuupaev: `${o.year}-${o.month}-${o.day}`, min: +o.hour * 60 + +o.minute };
}

/** Järgmine hetk (ms), mil antud vööndis on kell „aeg“ minutit üle kesköö; mitte enne aasta algust, null pärast aasta lõppu. */
export function jargmine(nyyd, aeg, tz) {
  let k = kohalik(nyyd, tz);
  let p = Math.max(paevaNr(k.kuupaev) + (k.min >= aeg ? 1 : 0), 1);
  if (p > 365) return null;
  const siht = ALGUS + (p - 1) * 864e5 + aeg * 6e4;
  // Vööndi nihe leitakse kahe sammuga, et kellakeeramise päeval oleks aeg õige.
  let t = siht;
  for (let i = 0; i < 2; i++) {
    k = kohalik(t, tz);
    t += siht - (Date.parse(k.kuupaev + 'T00:00:00Z') + k.min * 6e4);
  }
  return t;
}

/** Päeva kirjakoht lühenditega, nt „1Ms 12–15; Ps 90“. */
export const kirjakoht = (os) => os.map(([k, a, b, f, t]) => `${RAAMATUD[k][1]} ${a}${b > a ? `–${b}` : ''}${f ? `:${f}–${t}` : ''}`).join('; ');

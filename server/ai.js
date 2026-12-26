import Anthropic from '@anthropic-ai/sdk';
import { REEGLID } from './juhis.js';

const MUDEL = 'claude-opus-5-6';
/** Hind mikrodollarites ühe tokeni kohta: [sisend, väljund]. Tundmatu varumudeli puhul arvestame kallimalt. */
const HIND = { [MUDEL]: [4, 20], 'claude-opus-5-5': [4, 20], 'claude-opus-5': [5, 25], 'claude-opus-4-8': [5, 25] };
const KALLIM = [10, 50];

export class Viga extends Error {
  constructor(kood) {
    super(kood);
    this.kood = kood;
  }
}

export function hind(vastus) {
  const u = vastus.usage;
  const katsed = u.iterations?.length ? u.iterations : [u];
  return katsed.reduce((s, x) => {
    const [a, b] = HIND[x.model ?? vastus.model] ?? KALLIM;
    const sisse = (x.input_tokens ?? 0) + 2 * (x.cache_creation_input_tokens ?? 0) + (x.cache_read_input_tokens ?? 0);
    return s + sisse * a + (x.output_tokens ?? 0) * b;
  }, 0);
}

/**
 * Üks AI päring kuupiiri sees. Enne päringut broneeritakse suurim võimalik kulu
 * (koos varumudeli katsega), pärast asendatakse see tegelikuga. Tegelik kulu liidetakse arvele.
 * Vaikimisi kehtivad lugemiskava reeglid; mõtte järgi otsing annab enda omad.
 */
export async function kysi(env, ladu, juhis, skeem, maxTokens, arve, { reeglid = REEGLID, effort = 'medium' } = {}) {
  const suurim = 2 * (Math.ceil((reeglid.length + juhis.length + JSON.stringify(skeem).length) / 2 + 500) * 5 + maxTokens * 25);
  const bron = await ladu.broneeri(suurim, Number(env.KUUPIIR_USD) * 1e6);
  if (!bron) throw new Viga('kuupiir');
  const klient = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL, maxRetries: 0, timeout: 150_000 });
  let vastus;
  try {
    vastus = await klient.beta.messages.create({
      model: MUDEL,
      max_tokens: maxTokens,
      system: reeglid,
      messages: [{ role: 'user', content: juhis }],
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema: skeem } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  } catch (e) {
    // Veastaatusega vastuse eest raha ei võeta. Katkenud ühenduse puhul jääb broneering arvesse.
    if (e instanceof Anthropic.APIError && e.status) {
      await ladu.arvelda(bron, 0);
      console.error('AI viga', e.status, e.type ?? '');
      throw new Viga(e.status === 429 || e.status >= 500 ? 'hoivatud' : 'seadistus');
    }
    throw new Viga('hoivatud');
  }
  const kulu = hind(vastus);
  arve.mikro += kulu;
  await ladu.arvelda(bron, kulu);
  if (vastus.stop_reason === 'refusal') throw new Viga('keeldus');
  if (vastus.stop_reason !== 'end_turn') return null;
  try {
    return JSON.parse(vastus.content.findLast((b) => b.type === 'text').text);
  } catch {
    return null;
  }
}

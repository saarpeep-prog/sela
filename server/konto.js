import { onAdmin } from './kasutus.js';
import { SESSIOON_PAEVI, muutusSobib } from './kontoladu.js';

/*
 * Vabatahtlik konto: sisselogimine Google'i või Apple'iga ja seadmete sünkroonimine.
 *   GET    /api/konto                    mis on võimalik ja kas ollakse sees
 *   GET    /api/konto/:pakkuja/alusta    suunab Google'i või Apple'i juurde (?nous=1 või ?seo=1)
 *   GET    /api/konto/:pakkuja/tagasi    tuleb sealt tagasi
 *   POST   /api/konto/synk               üks sünkroonimise ring
 *   POST   /api/konto/paevik             päeviku ja oma kavade sünkroonimine sisse või välja
 *   POST   /api/konto/valju              logib selle seadme välja
 *   DELETE /api/konto                    kustutab konto ja kõik selle andmed
 * Nime ega e-posti ei salvestata. Google'i ja Apple'i kasutajatunnusest hoitakse ainult räsi.
 */

const SESS = '__Host-sela';
const VOOG = '__Host-sela-voog';
const MAX_MUUTUSI = 1500;

const te = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const lahti = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
const juhu = (n = 24) => b64(crypto.getRandomValues(new Uint8Array(n)));

const kypsis = (req, nimi) => {
  for (const x of (req.headers.get('Cookie') ?? '').split(';')) {
    const i = x.indexOf('=');
    if (x.slice(0, i).trim() === nimi) return x.slice(i + 1).trim();
  }
  return '';
};
const pane = (nimi, v, iga) => `${nimi}=${v}; Path=/; Max-Age=${iga}; HttpOnly; Secure; SameSite=Lax`;
const sessKypsis = (v) => pane(SESS, v, SESSIOON_PAEVI * 86400);

const PAKKUJAD = {
  google: {
    on: (e) => !!(e.KONTO_VOTI && e.GOOGLE_ID && e.GOOGLE_SALADUS),
    id: (e) => e.GOOGLE_ID,
    saladus: (e) => e.GOOGLE_SALADUS,
    luba: (e) => e.GOOGLE_LUBA_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth',
    vahetus: (e) => e.GOOGLE_VAHETUS_URL ?? 'https://oauth2.googleapis.com/token',
    kes: ['https://accounts.google.com', 'accounts.google.com'],
    // Google nõuab „openid“ kõrvale vähemalt e-posti; Sela seda ei kasuta ega salvesta.
    lisa: { scope: 'openid email', prompt: 'select_account' },
  },
  apple: {
    on: (e) => !!(e.KONTO_VOTI && e.APPLE_ID && e.APPLE_TIIM && e.APPLE_VOTI_ID && e.APPLE_VOTI),
    id: (e) => e.APPLE_ID,
    saladus: appleSaladus,
    luba: (e) => e.APPLE_LUBA_URL ?? 'https://appleid.apple.com/auth/authorize',
    vahetus: (e) => e.APPLE_VAHETUS_URL ?? 'https://appleid.apple.com/auth/token',
    kes: ['https://appleid.apple.com'],
    // Nime ega e-posti ei küsita, seetõttu lubab Apple vastuse aadressireal.
    lisa: { response_mode: 'query' },
  },
};

/** Apple'i „client secret“ on lühiajaline allkirjastatud tõend, mis tehakse iga kord uuesti. */
async function appleSaladus(e) {
  const pem = e.APPLE_VOTI.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '');
  const k = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const nyyd = Math.floor(Date.now() / 1000);
  const osa = (x) => b64(te.encode(JSON.stringify(x)));
  const sisu = `${osa({ alg: 'ES256', kid: e.APPLE_VOTI_ID })}.${osa({ iss: e.APPLE_TIIM, iat: nyyd, exp: nyyd + 300, aud: 'https://appleid.apple.com', sub: e.APPLE_ID })}`;
  return `${sisu}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, te.encode(sisu)))}`;
}

// Kontode andmed on Euroopa Liidus. Kohalik wrangler seda piirangut ei tunne, seetõttu on testides ANDMETE_KOHT „kohalik“.
const koht = (env, ns) => (env.ANDMETE_KOHT === 'kohalik' ? ns : ns.jurisdiction('eu'));
const euLadu = (env) => koht(env, env.LADU).getByName('kontod');
const kontoLadu = (env, id) => koht(env, env.KONTO).getByName(id);

/** Sessiooni küpsis on „konto tunnus.võti“. */
function sess(req, env) {
  const m = /^([a-z0-9]{24})\.([0-9a-f]{64})$/.exec(kypsis(req, SESS));
  return m && { id: m[1], voti: m[2], ladu: kontoLadu(env, m[1]) };
}

/** Sisselogitud konto avalik tunnus (viide) või null. */
export async function vaataja(req, env) {
  const s = env.KONTO_VOTI ? sess(req, env) : null;
  return (s && (await s.ladu.ulevaade(s.voti)))?.viide ?? null;
}

export const kontodeArv = (env) => euLadu(env).kontosid();

async function identiteet(env, pakkuja, sub) {
  const k = await crypto.subtle.importKey('raw', te.encode(env.KONTO_VOTI), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, te.encode(`${pakkuja}:${sub}`)));
}

const suuna = (kuhu, ...kypsised) => {
  const h = new Headers({ Location: kuhu, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const c of kypsised) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
};

async function alusta(req, env, url, nimi) {
  const p = PAKKUJAD[nimi];
  const seo = url.searchParams.get('seo') === '1';
  // nous=2: märkeruut, mis küsib luba ka lugemise aja kohta (1 = varasem tekst ilma ajata).
  const nous = url.searchParams.get('nous');
  if (!p.on(env) || !(seo || nous === '1' || nous === '2')) return suuna('/#konto');
  const voog = { p: nimi, s: juhu(), n: juhu(), v: juhu(32), seo, aeg: nous === '2' };
  const u = new URL(p.luba(env));
  const q = {
    client_id: p.id(env),
    redirect_uri: `${url.origin}/api/konto/${nimi}/tagasi`,
    response_type: 'code',
    state: voog.s,
    nonce: voog.n,
    code_challenge: b64(await crypto.subtle.digest('SHA-256', te.encode(voog.v))),
    code_challenge_method: 'S256',
    ...p.lisa,
  };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return suuna(u.href, pane(VOOG, b64(te.encode(JSON.stringify(voog))), 600));
}

async function tagasi(req, env, url, nimi, juhuslik, lubatud) {
  const p = PAKKUJAD[nimi];
  const lopp = (tulemus, ...k) => suuna(`/#konto-${tulemus}`, pane(VOOG, '', 0), ...k);
  let voog;
  try {
    voog = lahti(kypsis(req, VOOG));
  } catch {
    return lopp('viga');
  }
  if (!p.on(env) || voog.p !== nimi || !voog.s || voog.s !== url.searchParams.get('state')) return lopp('viga');
  if (url.searchParams.has('error')) return lopp('katkes');
  const code = url.searchParams.get('code');
  if (!code || !(await lubatud())) return lopp('viga');

  const r = await fetch(p.vahetus(env), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: voog.v,
      client_id: p.id(env), client_secret: await p.saladus(env), redirect_uri: `${url.origin}/api/konto/${nimi}/tagasi`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    console.error('Sisselogimine', nimi, r.status);
    return lopp('viga');
  }
  const vastus = await r.json();
  // Tõend tuleb otse pakkuja serverist üle HTTPS-i, seega piisab sisu kontrollist (OpenID Connect Core 3.1.3.7).
  const t = lahti(vastus.id_token.split('.')[1]);
  const sihtSobib = Array.isArray(t.aud) ? t.aud.length === 1 && t.aud[0] === p.id(env) : t.aud === p.id(env);
  if (!p.kes.includes(t.iss) || !sihtSobib || !(t.exp * 1000 > Date.now()) || t.nonce !== voog.n || typeof t.sub !== 'string' || !t.sub) return lopp('viga');

  const kes = await identiteet(env, nimi, t.sub);
  const appleVoti = nimi === 'apple' ? vastus.refresh_token : undefined;
  if (voog.seo) {
    const s = sess(req, env);
    if (!s || !(await s.ladu.kontrolli(s.voti))) return lopp('viga');
    if ((await euLadu(env).identiteet(kes, s.id)) !== s.id) return lopp('teine');
    await s.ladu.seo(s.voti, nimi, appleVoti);
    return lopp('seotud');
  }
  const id = await euLadu(env).identiteet(kes, juhuslik(24));
  const voti = await kontoLadu(env, id).sisene(nimi, appleVoti, voog.aeg === true);
  return lopp('sees', sessKypsis(`${id}.${voti}`));
}

async function kustuta(env, s) {
  const luba = await s.ladu.appleLuba(s.voti);
  if (luba && PAKKUJAD.apple.on(env)) {
    try {
      const r = await fetch(env.APPLE_TYHISTUS_URL ?? 'https://appleid.apple.com/auth/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.APPLE_ID, client_secret: await appleSaladus(env), token: luba, token_type_hint: 'refresh_token' }),
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) console.error('Apple tühistus', r.status);
    } catch (e) {
      // Kasutaja andmed kustuvad ka siis, kui Apple parajasti ei vasta.
      console.error('Apple tühistus', e?.name);
    }
  }
  await euLadu(env).unustaKonto(s.id);
  await s.ladu.kustuta();
}

export async function konto(req, env, tee, { json, viga, juhuslik, lubatud }) {
  const url = new URL(req.url);
  const m = /^\/(google|apple)\/(alusta|tagasi)$/.exec(tee);
  if (m && req.method === 'GET') {
    if (m[2] === 'alusta') return alusta(req, env, url, m[1]);
    try {
      return await tagasi(req, env, url, m[1], juhuslik, lubatud);
    } catch (e) {
      console.error('Sisselogimine', e?.name);
      return suuna('/#konto-viga', pane(VOOG, '', 0));
    }
  }

  const s = env.KONTO_VOTI ? sess(req, env) : null;
  const kypsisega = (r, c) => (r.headers.append('Set-Cookie', c), r);
  const valjas = () => kypsisega(viga('sisse', 401), pane(SESS, '', 0));

  if (tee === '' && req.method === 'GET') {
    const x = { google: PAKKUJAD.google.on(env), apple: PAKKUJAD.apple.on(env), sees: false, ...(env.KONTO_PROOV === '1' ? { proov: true } : {}) };
    const y = s && (await s.ladu.ulevaade(s.voti));
    if (!y) return json(x);
    const r = json({ ...x, sees: true, ...y, ...(onAdmin(env, y.viide) ? { admin: true } : {}) });
    return (await s.ladu.pikenda(s.voti)) ? kypsisega(r, sessKypsis(`${s.id}.${s.voti}`)) : r;
  }

  if (req.headers.get('Origin') !== url.origin) return viga('paritolu', 403);
  if (!s || !(await s.ladu.kontrolli(s.voti))) return valjas();

  if (tee === '' && req.method === 'DELETE') {
    await kustuta(env, s);
    return kypsisega(json({ ok: true }), pane(SESS, '', 0));
  }
  if (req.method !== 'POST') return viga('puudub', 404);
  if (tee === '/valju') {
    await s.ladu.valju(s.voti);
    return kypsisega(json({ ok: true }), pane(SESS, '', 0));
  }
  const toores = await req.text();
  if (toores.length > 2_000_000) return viga('suur', 413);
  let b;
  try {
    b = JSON.parse(toores);
  } catch {
    return viga('sisend');
  }
  if (tee === '/paevik' && typeof b?.sees === 'boolean') return json(await s.ladu.seaPaevik(s.voti, b.sees));
  if (tee === '/aeg' && typeof b?.sees === 'boolean') return json(await s.ladu.seaAeg(s.voti, b.sees));
  if (tee === '/synk') {
    const arv = (x) => Number.isInteger(x) && x >= 0;
    if (!arv(b?.alates) || !arv(b.nahtud) || !arv(b.nr) || !(b.anr === undefined || arv(b.anr)) || !Array.isArray(b.muutused) || b.muutused.length > MAX_MUUTUSI || !b.muutused.every(muutusSobib)) return viga('sisend');
    const r = await s.ladu.synk(s.voti, { alates: b.alates, nahtud: b.nahtud, nr: b.nr, anr: b.anr, muutused: b.muutused });
    if (r.viga) return r.viga === 'sisse' ? valjas() : viga(r.viga, r.viga === 'tais' ? 413 : 429);
    return json(r);
  }
  return viga('puudub', 404);
}

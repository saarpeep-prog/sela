/*
 * Veebiteavituse saatmine: sisu krüpteerimine (RFC 8291, aes128gcm) ja serveri allkiri (VAPID, RFC 8292).
 * Teavituse vahendajad (Apple, Google, Mozilla, Microsoft) näevad ainult aadressi ja aega, sisu lahti teha ei saa.
 */
const te = new TextEncoder();
export const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const lahti = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const kokku = (...osad) => new Uint8Array(osad.flatMap((o) => [...o]));
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const ES = { name: 'ECDSA', namedCurve: 'P-256' };

/** Server saadab ainult tuntud teavitusteenustele, mitte suvalisele aadressile. */
export function aadressSobib(s) {
  let u;
  try {
    u = new URL(s);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && !u.port && !u.username && s.length <= 1000
    && /(^|\.)(push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com)$|^fcm\.googleapis\.com$/.test(u.hostname);
}

async function hkdf(salt, sisend, info, pikkus) {
  const k = await crypto.subtle.importKey('raw', sisend, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, pikkus * 8));
}

/** Krüpteerib teksti ühe seadme jaoks. „proov“ annab testis kindla soola ja võtmepaari. */
export async function krypteeri(tekst, p256dh, auth, proov) {
  const seade = lahti(p256dh);
  const paar = proov?.paar ?? (await crypto.subtle.generateKey(EC, true, ['deriveBits']));
  const salt = proov?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const oma = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey));
  const nende = await crypto.subtle.importKey('raw', seade, EC, false, []);
  const yhine = await crypto.subtle.deriveBits({ name: 'ECDH', public: nende }, paar.privateKey, 256);
  const ikm = await hkdf(lahti(auth), yhine, kokku(te.encode('WebPush: info\0'), seade, oma), 32);
  const voti = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const sisu = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, voti, kokku(te.encode(tekst), [2]));
  return kokku(salt, [0, 0, 16, 0, oma.length], oma, new Uint8Array(sisu));
}

export async function uusVoti() {
  const p = await crypto.subtle.generateKey(ES, true, ['sign', 'verify']);
  return { avalik: b64(await crypto.subtle.exportKey('raw', p.publicKey)), salajane: await crypto.subtle.exportKey('jwk', p.privateKey) };
}

/** VAPID päis ühele teavitusteenusele; kehtib 12 tundi. */
export async function allkiri(voti, aadress, nyyd = Date.now()) {
  const osa = (x) => b64(te.encode(JSON.stringify(x)));
  const sisu = `${osa({ typ: 'JWT', alg: 'ES256' })}.${osa({ aud: new URL(aadress).origin, exp: Math.floor(nyyd / 1000) + 43200, sub: 'mailto:piibel@tagahoov.ee' })}`;
  const k = await crypto.subtle.importKey('jwk', voti.salajane, ES, false, ['sign']);
  return `vapid t=${sisu}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, te.encode(sisu)))}, k=${voti.avalik}`;
}

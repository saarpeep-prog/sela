import { DurableObject } from 'cloudflare:workers';
import { jargmine, kirjakoht, kohalik, paevaNr, voondSobib } from './lugemisaeg.js';
import { aadressSobib, allkiri, krypteeri, uusVoti } from './tuukur.js';

/*
 * Ühise aastalugemise teavitused: iga lugeja saab oma valitud ajal sõnumi päeva lugemisega.
 * Ühe lugeja kohta on alles teavitusaadress koos krüpteerimisvõtmetega, kellaaeg, ajavöönd ja viimase loetud päeva kuupäev.
 * Nime, kontot ega päevikut siin ei ole. Kui teavitusteenus ütleb, et aadress enam ei kehti, kustub rida.
 * Saatmise aega hoiab Durable Objecti äratus, eraldi ajastajat ei ole vaja.
 */
const KORRAGA = 40;
const MAX_LUGEJAID = 20_000;
const HILINEMINE = 3 * 3600e3;

export class Teavitused extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.paised = new Map();
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS seade (nimi TEXT PRIMARY KEY, vaartus TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lugeja (aadress TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, aeg INTEGER NOT NULL, voond TEXT NOT NULL, jargmine INTEGER NOT NULL, loetud TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS jrk ON lugeja (jargmine);`);
  }

  /** Serveri võti tekib esimesel korral. Seda ei tohi muuta: siis lakkaksid kõik teavitused töötamast. */
  async voti() {
    if (this.v) return this.v;
    const loe = () => this.sql.exec(`SELECT vaartus FROM seade WHERE nimi = 'voti'`).toArray()[0];
    if (!loe()) {
      const uus = JSON.stringify(await uusVoti());
      this.sql.exec(`INSERT INTO seade VALUES ('voti', ?) ON CONFLICT DO NOTHING`, uus);
    }
    return (this.v = JSON.parse(loe().vaartus));
  }

  async avalik() {
    return (await this.voti()).avalik;
  }

  async telli({ aadress, p256dh, auth, aeg, voond, loetud }) {
    const vana = this.sql.exec('SELECT 1 FROM lugeja WHERE aadress = ?', aadress).toArray().length;
    if (!vana && this.sql.exec('SELECT COUNT(*) AS n FROM lugeja').one().n >= MAX_LUGEJAID) return false;
    const t = jargmine(Date.now(), aeg, voond);
    if (t === null) return false;
    this.sql.exec(
      `INSERT INTO lugeja VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, aeg = excluded.aeg, voond = excluded.voond, jargmine = excluded.jargmine, loetud = MAX(loetud, excluded.loetud)`,
      aadress, p256dh, auth, aeg, voond, t, loetud,
    );
    await this.arata();
    return true;
  }

  /** Brauser vahetas aadressi: kellaaeg ja vöönd jäävad samaks. */
  async vaheta(vana, { aadress, p256dh, auth }) {
    const r = this.sql.exec('SELECT aeg, voond, loetud FROM lugeja WHERE aadress = ?', vana).toArray()[0];
    if (!r) return false;
    this.loobu(vana);
    return this.telli({ aadress, p256dh, auth, ...r });
  }

  arv() {
    return this.sql.exec('SELECT COUNT(*) AS n FROM lugeja').one().n;
  }

  loobu(aadress) {
    this.sql.exec('DELETE FROM lugeja WHERE aadress = ?', aadress);
  }

  loetud(aadress, kuupaev) {
    this.sql.exec('UPDATE lugeja SET loetud = MAX(loetud, ?) WHERE aadress = ?', kuupaev, aadress);
  }

  async proov(aadress) {
    const r = this.sql.exec('SELECT * FROM lugeja WHERE aadress = ?', aadress).toArray()[0];
    if (!r) return 0;
    const p = Math.min(Math.max(paevaNr(kohalik(Date.now(), r.voond).kuupaev), 1), 365);
    return this.saada(r, await this.sisu(p));
  }

  async arata() {
    const r = this.sql.exec('SELECT MIN(jargmine) AS t FROM lugeja').one();
    if (r.t) await this.ctx.storage.setAlarm(Math.max(r.t, Date.now() + 1000));
  }

  async sisu(paev) {
    if (!this.kava) {
      const r = await this.env.ASSETS.fetch('https://sela/kronoloogiline-kava.json');
      if (!r.ok) throw new Error('kava');
      this.kava = (await r.json()).map((d) => ({ title: `Täna: ${d.title}`, body: `${kirjakoht(d.os)} · umbes ${d.min + 3} min` }));
    }
    return { ...this.kava[paev - 1], paev };
  }

  async alarm() {
    const nyyd = Date.now();
    try {
      await this.sisu(1);
    } catch {
      // Cloudflare loobub nurjunud äratusest pärast kuut katset; uus äratus hoiab teavitused töös.
      await this.ctx.storage.setAlarm(nyyd + 5 * 60e3);
      return;
    }
    const read = this.sql.exec('SELECT * FROM lugeja WHERE jargmine <= ? ORDER BY jargmine LIMIT ?', nyyd, KORRAGA).toArray();
    // Järgmine aeg läheb kirja enne saatmist: kui äratus katkeb ja kordub, ei saa keegi sama sõnumit kaks korda.
    for (const r of read) {
      const t = jargmine(nyyd, r.aeg, r.voond);
      if (t === null) this.loobu(r.aadress);
      else this.sql.exec('UPDATE lugeja SET jargmine = ? WHERE aadress = ?', t, r.aadress);
    }
    await this.arata();
    await Promise.all(
      read.map(async (r) => {
        const { kuupaev } = kohalik(r.jargmine, r.voond);
        if (r.loetud >= kuupaev) return 'loetud';
        if (nyyd - r.jargmine > HILINEMINE) return 'nurjus';
        const kood = await this.saada(r, await this.sisu(paevaNr(kuupaev))).catch(() => 0);
        return kood >= 200 && kood < 300 ? 'saadetud' : 'nurjus';
      }),
    ).then((x) => this.kirja(x));
  }

  /** Tänane kokkuvõte adminlehele: mitu saadeti, mitu jäi ära (päev juba loetud), mitu nurjus. Ainult arvud. */
  kirja(tulemused) {
    const k = this.kokkuvote();
    for (const x of tulemused) k[x]++;
    this.sql.exec(`INSERT INTO seade VALUES ('tana', ?) ON CONFLICT DO UPDATE SET vaartus = excluded.vaartus`, JSON.stringify(k));
  }

  kokkuvote() {
    const { kuupaev } = kohalik(Date.now(), 'Europe/Tallinn');
    const r = this.sql.exec(`SELECT vaartus FROM seade WHERE nimi = 'tana'`).toArray()[0];
    const k = r && JSON.parse(r.vaartus);
    return k?.kuupaev === kuupaev ? k : { kuupaev, saadetud: 0, loetud: 0, nurjus: 0 };
  }

  async pais(aadress) {
    const o = new URL(aadress).origin;
    const x = this.paised.get(o);
    if (x && x.kuni > Date.now()) return x.pais;
    const pais = await allkiri(await this.voti(), aadress);
    this.paised.set(o, { pais, kuni: Date.now() + 10 * 3600e3 });
    return pais;
  }

  /** Tagastab teavitusteenuse vastuse koodi (201 = võeti vastu). */
  async saada(r, sisu) {
    const body = await krypteeri(JSON.stringify(sisu), r.p256dh, r.auth);
    // Testides läheb sõnum kohalikku võltsteenusesse.
    const siht = this.env.TEAVITUSE_PROOV ? `${this.env.TEAVITUSE_PROOV}${new URL(r.aadress).pathname}` : r.aadress;
    const v = await fetch(siht, {
      method: 'POST',
      headers: { Authorization: await this.pais(r.aadress), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '28800', Urgency: 'high', Topic: 'lugemine' },
      body,
    });
    await v.body?.cancel();
    if (v.status === 404 || v.status === 410) this.loobu(r.aadress);
    else if (!v.ok) console.error('Teavitus', new URL(r.aadress).hostname, v.status);
    return v.status;
  }
}

const KP = /^\d{4}-\d\d-\d\d$/;
const votiSobib = (s, n) => typeof s === 'string' && /^[A-Za-z0-9_-]+$/.test(s) && s.length === n;
const tellimus = (x) => aadressSobib(x?.aadress) && votiSobib(x.p256dh, 87) && votiSobib(x.auth, 22);

/*
 * GET  /api/teavitus          serveri avalik võti
 * POST /api/teavitus          tellimus või uus kellaaeg {aadress, p256dh, auth, aeg, voond, loetud}
 * POST /api/teavitus/loetud   {aadress, kuupaev}: sel päeval enam ei teavitata
 * POST /api/teavitus/vaheta   {vana, aadress, p256dh, auth}
 * POST /api/teavitus/proov    {aadress}: proovisõnum kohe
 * POST /api/teavitus/loobu    {aadress}
 * Aadress ise on salajane ja pikk, seega piisab muutmiseks selle teadmisest.
 */
export async function teavitus(req, env, tee, { json, viga, lubatud }) {
  const ns = env.TEAVITUSED;
  const ladu = (env.ANDMETE_KOHT === 'kohalik' ? ns : ns.jurisdiction('eu')).getByName('aasta');
  if (req.method === 'GET' && tee === '') return json({ voti: await ladu.avalik() });
  if (req.method !== 'POST') return viga('puudub', 404);
  if (req.headers.get('Origin') !== new URL(req.url).origin) return viga('paritolu', 403);
  const s = await req.text();
  let b = null;
  try {
    b = s.length <= 4000 ? JSON.parse(s) : null;
  } catch {}
  if (!aadressSobib(b?.aadress)) return viga('sisend');
  if (!(await lubatud())) return viga('paevapiir', 429);
  if (tee === '') {
    if (!tellimus(b) || !Number.isInteger(b.aeg) || b.aeg < 0 || b.aeg > 1439 || !voondSobib(b.voond) || !(b.loetud === '' || KP.test(b.loetud))) return viga('sisend');
    return (await ladu.telli(b)) ? json({ ok: true }) : viga('tais', 409);
  }
  if (tee === '/vaheta') return tellimus(b) && aadressSobib(b.vana) && (await ladu.vaheta(b.vana, b)) ? json({ ok: true }) : viga('puudub', 404);
  if (tee === '/loetud') {
    if (!KP.test(b.kuupaev)) return viga('sisend');
    await ladu.loetud(b.aadress, b.kuupaev);
    return json({ ok: true });
  }
  if (tee === '/loobu') {
    await ladu.loobu(b.aadress);
    return json({ ok: true });
  }
  if (tee === '/proov') return json({ kood: await ladu.proov(b.aadress) });
  return viga('puudub', 404);
}

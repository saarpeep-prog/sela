import { DurableObject } from 'cloudflare:workers';

/*
 * Koguduste ladu: üks Durable Object Euroopa Liidus.
 *   kogudus  pastori taotlus või kinnitatud kogudus; ühel kontol on üks kogudus
 *   seeria   jutluseseeriad koos konspektidega
 *   haldur   kontod, kes tohivad taotlusi kinnitada
 * Kontakt, konspektid ja pastori stiil on krüpteeritud võtmega, mis tuletatakse saladusest KONTO_VOTI.
 */

const te = new TextEncoder();
const MAX_SEERIAID = 40;

export class Kogudused extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kogudus (id TEXT PRIMARY KEY, konto TEXT NOT NULL UNIQUE, nimi TEXT NOT NULL, koht TEXT NOT NULL,
        isik BLOB NOT NULL, stiil BLOB, kinnitatud INTEGER NOT NULL, loodud TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS seeria (id TEXT PRIMARY KEY, kogudus TEXT NOT NULL, algus TEXT NOT NULL, sisu BLOB NOT NULL, avaldatud INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS seeria_kogudus ON seeria (kogudus);
      CREATE TABLE IF NOT EXISTS haldur (konto TEXT PRIMARY KEY);`);
  }

  async krypto() {
    if (!this.voti) {
      const juur = await crypto.subtle.importKey('raw', te.encode(this.env.KONTO_VOTI), 'HKDF', false, ['deriveKey']);
      this.voti = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('kogudused'), info: te.encode('sisu') }, juur, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }
    return this.voti;
  }

  async peida(x) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const s = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.krypto(), te.encode(JSON.stringify(x))));
    const out = new Uint8Array(12 + s.length);
    out.set(iv);
    out.set(s, 12);
    return out;
  }

  async ava(b) {
    const u = new Uint8Array(b);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, await this.krypto(), u.subarray(12))));
  }

  yks(paring, ...x) {
    return this.sql.exec(paring, ...x).toArray()[0] ?? null;
  }

  // --- haldur ---
  onHaldur(konto) {
    return !!this.yks('SELECT 1 FROM haldur WHERE konto = ?', konto);
  }

  lisaHaldur(konto) {
    this.sql.exec('INSERT INTO haldur VALUES (?) ON CONFLICT DO NOTHING', konto);
  }

  async taotlused() {
    const read = this.sql.exec('SELECT id, nimi, koht, isik, kinnitatud, loodud FROM kogudus ORDER BY kinnitatud, loodud DESC').toArray();
    return Promise.all(read.map(async ({ isik, kinnitatud, ...x }) => ({ ...x, ...(await this.ava(isik)), kinnitatud: !!kinnitatud })));
  }

  kinnita(id, sees) {
    return !!this.yks('UPDATE kogudus SET kinnitatud = ? WHERE id = ? RETURNING id', sees ? 1 : 0, id);
  }

  kustutaKogudus(id) {
    this.sql.exec('DELETE FROM seeria WHERE kogudus = ?', id);
    return !!this.yks('DELETE FROM kogudus WHERE id = ? RETURNING id', id);
  }

  /** Konto kustutamisel kaob ka selle kogudus koos seeriatega. */
  unustaKonto(konto) {
    const k = this.yks('SELECT id FROM kogudus WHERE konto = ?', konto);
    if (k) this.kustutaKogudus(k.id);
    this.sql.exec('DELETE FROM haldur WHERE konto = ?', konto);
  }

  // --- pastor ---
  /** Uus taotlus või veel kinnitamata taotluse parandamine. Kinnitatud koguduse nime siit muuta ei saa. */
  async taotle(konto, id, { nimi, koht, pastor, kontakt }) {
    const isik = await this.peida({ pastor, kontakt });
    this.sql.exec(
      `INSERT INTO kogudus VALUES (?, ?, ?, ?, ?, NULL, 0, ?) ON CONFLICT (konto) DO UPDATE SET nimi = excluded.nimi, koht = excluded.koht, isik = excluded.isik WHERE kinnitatud = 0`,
      id, konto, nimi, koht, isik, new Date().toISOString().slice(0, 10),
    );
  }

  async minu(konto) {
    const k = this.yks('SELECT id, nimi, koht, isik, stiil, kinnitatud FROM kogudus WHERE konto = ?', konto);
    if (!k) return null;
    const { pastor } = await this.ava(k.isik);
    return { id: k.id, nimi: k.nimi, koht: k.koht, pastor, stiil: k.stiil ? await this.ava(k.stiil) : null, kinnitatud: !!k.kinnitatud };
  }

  async seaStiil(kogudus, stiil) {
    const b = await this.peida(stiil);
    this.sql.exec('UPDATE kogudus SET stiil = ? WHERE id = ?', b, kogudus);
  }

  async seeriad(kogudus) {
    const read = this.sql.exec('SELECT id, sisu, avaldatud FROM seeria WHERE kogudus = ? ORDER BY algus DESC', kogudus).toArray();
    return Promise.all(read.map(async (x) => ({ id: x.id, avaldatud: !!x.avaldatud, ...(await this.ava(x.sisu)) })));
  }

  async seeria(kogudus, id) {
    const x = this.yks('SELECT sisu, avaldatud FROM seeria WHERE kogudus = ? AND id = ?', kogudus, id);
    return x && { id, avaldatud: !!x.avaldatud, ...(await this.ava(x.sisu)) };
  }

  async lisaSeeria(kogudus, id, sisu) {
    const b = await this.peida(sisu);
    if (this.yks('SELECT COUNT(*) AS n FROM seeria WHERE kogudus = ?', kogudus).n >= MAX_SEERIAID) return false;
    this.sql.exec('INSERT INTO seeria VALUES (?, ?, ?, ?, 0)', id, kogudus, sisu.algus, b);
    return true;
  }

  /**
   * Muudab seeria sisu: { nimi, idee, kysimused } ja ühe pühapäeva välju { i, pyhapaev }.
   * Lugemine ja kirjutamine on ühes lukus, et konspekti koostamine ja pastori parandus teineteist üle ei kirjutaks.
   */
  muuda(kogudus, id, { yld = {}, i, pyhapaev }) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const s = await this.seeria(kogudus, id);
      if (!s) return null;
      const { id: _, avaldatud, ...sisu } = s;
      Object.assign(sisu, yld);
      if (pyhapaev) Object.assign(sisu.pyhapaevad[i], pyhapaev);
      const b = await this.peida(sisu);
      this.sql.exec('UPDATE seeria SET sisu = ? WHERE id = ? AND kogudus = ?', b, id, kogudus);
      return { id, avaldatud, ...sisu };
    });
  }

  avalda(kogudus, id, sees) {
    return !!this.yks('UPDATE seeria SET avaldatud = ? WHERE id = ? AND kogudus = ? RETURNING id', sees ? 1 : 0, id, kogudus);
  }

  kustutaSeeria(kogudus, id) {
    return !!this.yks('DELETE FROM seeria WHERE id = ? AND kogudus = ? RETURNING id', id, kogudus);
  }

  // --- kogudus (avalik) ---
  avalikud() {
    return this.sql.exec('SELECT id, nimi, koht FROM kogudus WHERE kinnitatud = 1 ORDER BY nimi').toArray();
  }

  async avalik(id) {
    const k = this.yks('SELECT id, nimi, koht FROM kogudus WHERE id = ? AND kinnitatud = 1', id);
    if (!k) return null;
    return { ...k, seeriad: (await this.seeriad(id)).filter((s) => s.avaldatud) };
  }
}

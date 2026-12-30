import { DurableObject } from 'cloudflare:workers';

/**
 * Üks ladu kogu Sela jaoks: AI kulu arvestus, päevapiirid ja jagatud kavad.
 * Durable Object täidab päringud ükshaaval, nii et kuupiirist ei saa samaaegsete päringutega üle minna.
 * Kulu on mikrodollarites (1 dollar = 1 000 000).
 */
export class Ladu extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kulu (kuu TEXT PRIMARY KEY, summa INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS bron (id TEXT PRIMARY KEY, kuu TEXT NOT NULL, summa INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS loendur (paev TEXT NOT NULL, voti TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (paev, voti));
      CREATE TABLE IF NOT EXISTS jagatud (id TEXT PRIMARY KEY, kava TEXT NOT NULL, kustutus TEXT NOT NULL, loodud TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS seade (nimi TEXT PRIMARY KEY, vaartus TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS stat (paev TEXT NOT NULL, voti TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (paev, voti));
      CREATE TABLE IF NOT EXISTS identiteet (rasi TEXT PRIMARY KEY, konto TEXT NOT NULL);`);
  }

  /** Sisselogimise räsi -> konto tunnus. Tagastab olemasoleva konto või seob räsi antud tunnusega. */
  identiteet(rasi, konto) {
    this.sql.exec('INSERT INTO identiteet VALUES (?, ?) ON CONFLICT DO NOTHING', rasi, konto);
    return this.sql.exec('SELECT konto FROM identiteet WHERE rasi = ?', rasi).one().konto;
  }

  unustaKonto(konto) {
    this.sql.exec('DELETE FROM identiteet WHERE konto = ?', konto);
  }

  /** Serveri enda allkirjavõti, mis tekib esimesel korral. */
  voti() {
    const r = this.sql.exec(`SELECT vaartus FROM seade WHERE nimi = 'voti'`).toArray()[0];
    if (r) return r.vaartus;
    const v = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    this.sql.exec(`INSERT INTO seade VALUES ('voti', ?)`, v);
    return v;
  }

  kulunud() {
    const kuu = new Date().toISOString().slice(0, 7);
    return { kuu, summa: this.sql.exec('SELECT summa FROM kulu WHERE kuu = ?', kuu).toArray()[0]?.summa ?? 0 };
  }

  /** Loendab kasutust; tagastab false, kui päevapiir on täis. */
  loenda(voti, piir) {
    const paev = new Date().toISOString().slice(0, 10);
    this.sql.exec('DELETE FROM loendur WHERE paev < ?', paev);
    const n = this.sql.exec('SELECT n FROM loendur WHERE paev = ? AND voti = ?', paev, voti).toArray()[0]?.n ?? 0;
    if (n >= piir) return false;
    this.sql.exec('INSERT INTO loendur VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', paev, voti);
    return true;
  }

  /** Broneerib enne AI päringut suurima võimaliku kulu; tagastab null, kui kuupiir ei luba. */
  broneeri(summa, piir) {
    const { kuu, summa: seni } = this.kulunud();
    if (seni + summa > piir) return null;
    const id = crypto.randomUUID();
    this.sql.exec('INSERT INTO kulu VALUES (?, ?) ON CONFLICT DO UPDATE SET summa = summa + excluded.summa', kuu, summa);
    this.sql.exec('INSERT INTO bron VALUES (?, ?, ?)', id, kuu, summa);
    return id;
  }

  /** Asendab broneeringu tegeliku kuluga. Kui seda ei kutsuta, jääb arvesse suurim võimalik kulu. */
  arvelda(id, tegelik) {
    const b = this.sql.exec('SELECT kuu, summa FROM bron WHERE id = ?', id).toArray()[0];
    if (!b) return;
    this.sql.exec('UPDATE kulu SET summa = summa + ? WHERE kuu = ?', Math.ceil(tegelik) - b.summa, b.kuu);
    this.sql.exec('DELETE FROM bron WHERE id = ?', id);
  }

  salvesta(id, kava, kustutus) {
    this.sql.exec('INSERT INTO jagatud VALUES (?, ?, ?, ?)', id, kava, kustutus, new Date().toISOString().slice(0, 10));
  }

  loe(id) {
    return this.sql.exec('SELECT kava FROM jagatud WHERE id = ?', id).toArray()[0]?.kava ?? null;
  }

  kustuta(id, kustutus) {
    return this.sql.exec('DELETE FROM jagatud WHERE id = ? AND kustutus = ? RETURNING id', id, kustutus).toArray().length > 0;
  }

  /** Kasutusstatistika: ainult arvud päeva ja sündmuse kaupa, ei nimesid ega aadresse. */
  stat(paev, voti) {
    this.sql.exec('INSERT INTO stat VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', paev, voti);
  }

  /** Mitu arvu korraga: [[võti, n], …]. */
  liida(paev, summad) {
    for (const [voti, n] of summad) this.sql.exec('INSERT INTO stat VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET n = n + excluded.n', paev, voti, n);
  }

  jagatuid() {
    return this.sql.exec('SELECT COUNT(*) AS n FROM jagatud').one().n;
  }

  kontosid() {
    return this.sql.exec('SELECT COUNT(DISTINCT konto) AS n FROM identiteet').one().n;
  }

  statid(alates) {
    return this.sql.exec('SELECT paev, voti, n FROM stat WHERE paev >= ? ORDER BY paev, voti', alates).toArray();
  }
}

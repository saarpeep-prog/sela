import { DurableObject } from 'cloudflare:workers';

/*
 * Ühe konto andmed. Igal kontol on oma Durable Object (Euroopa Liidus), nimeks juhuslik tunnus.
 * Kirjed on krüpteeritud võtmega, mis tuletatakse saladusest KONTO_VOTI ja konto tunnusest,
 * nii et Cloudflare'i lehelt andmebaasi vaadates päevikut ega loetut ei näe.
 *
 * Kirje võti: d/… tehtud päev, p/… lugemise kuupäev, m/… märgitud salm, s/… pooleli koht,
 * a/… päeviku mõte, o/… oma kava. Kaks viimast on „isiklikud“ ja neid hoitakse ainult siis,
 * kui kasutaja on päeviku sünkroonimise eraldi sisse lülitanud. n/<kuupäev>.<seade> on ühe seadme
 * päeva lugemisaeg ja salmid kaardile „Sinu nädal“; neid hoitakse ainult siis, kui „aeg“ on lubatud.
 */

export const SESSIOON_PAEVI = 180;
const MAX_KIRJEID = 20_000;
const MAX_KOKKU = 8_000_000;
const MAX_VAARTUS = 160_000;
const MAX_SEADMEID = 20;
const MINUTIPIIR = 60;

const te = new TextEncoder();
const td = new TextDecoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rasi = async (s) => hex(await crypto.subtle.digest('SHA-256', te.encode(s)));

export const votiSobib = (k) => typeof k === 'string' && /^[dpmsaon]\/[a-z0-9.-]{1,60}$/.test(k);
export const isiklik = (k) => /^([ao]\/|d\/oma)/.test(k);
const onAeg = (k) => k.startsWith('n/');

export class Konto extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.minut = [0, 0];
  }

  // Tabelid tekivad alles sisselogimisel: võõra või kustutatud tunnusega päring ei jäta endast midagi maha.
  olemas() {
    return this.sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seade'`).toArray().length > 0;
  }

  loe(nimi) {
    return this.sql.exec('SELECT vaartus FROM seade WHERE nimi = ?', nimi).toArray()[0]?.vaartus ?? null;
  }

  pane(nimi, vaartus) {
    this.sql.exec('INSERT INTO seade VALUES (?, ?) ON CONFLICT DO UPDATE SET vaartus = excluded.vaartus', nimi, String(vaartus));
  }

  async votmed() {
    if (!this.krypto) {
      const juur = await crypto.subtle.importKey('raw', te.encode(this.env.KONTO_VOTI), 'HKDF', false, ['deriveKey']);
      const alg = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(this.ctx.id.toString()), info: te.encode(info) });
      this.krypto = {
        sisu: await crypto.subtle.deriveKey(alg('sisu'), juur, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
        nimi: await crypto.subtle.deriveKey(alg('nimi'), juur, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
      };
    }
    return this.krypto;
  }

  async peida(x) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const s = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, (await this.votmed()).sisu, te.encode(JSON.stringify(x))));
    const out = new Uint8Array(12 + s.length);
    out.set(iv);
    out.set(s, 12);
    return out;
  }

  async ava(b) {
    const u = new Uint8Array(b);
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, (await this.votmed()).sisu, u.subarray(12))));
  }

  /** Uus seade: loob vajadusel konto ja tagastab sessiooni võtme. Hoitakse ainult võtme räsi. */
  async sisene(pakkuja, appleVoti, aeg = false) {
    const voti = hex(crypto.getRandomValues(new Uint8Array(32)));
    const r = await rasi(voti);
    const peidetud = appleVoti ? hex(await this.peida(appleVoti)) : null;
    const paev = new Date().toISOString().slice(0, 10);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS seade (nimi TEXT PRIMARY KEY, vaartus TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessioon (rasi TEXT PRIMARY KEY, aegub INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS kirje (id TEXT PRIMARY KEY, sisu BLOB NOT NULL, rev INTEGER NOT NULL, kadunud INTEGER NOT NULL, isik INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS kirje_rev ON kirje (rev);`);
    // Nõusoleku aeg: ilma märkeruuduta server sisselogimist ei alusta.
    if (!this.loe('loodud')) {
      this.pane('loodud', paev);
      this.pane('nous', new Date().toISOString());
      this.pane('rev', 0);
      this.pane('paevik', 0);
    }
    // Lugemisaja luba tuleb sisselogimise märkeruudust; kui kasutaja on selle ise välja lülitanud, jääb see välja.
    if (aeg && this.loe('aeg') === null) this.pane('aeg', 1);
    this.lisaViis(pakkuja, peidetud);
    this.sql.exec('DELETE FROM sessioon WHERE aegub < ?', Date.now());
    this.sql.exec('DELETE FROM sessioon WHERE rasi IN (SELECT rasi FROM sessioon ORDER BY aegub DESC LIMIT -1 OFFSET ?)', MAX_SEADMEID - 1);
    this.sql.exec('INSERT INTO sessioon VALUES (?, ?)', r, Date.now() + SESSIOON_PAEVI * 864e5);
    return voti;
  }

  lisaViis(pakkuja, peidetud) {
    this.pane(`viis:${pakkuja}`, 1);
    if (peidetud) this.pane('apple', peidetud);
  }

  /** Teine sisselogimisviis samale kontole (nt telefonis Apple, arvutis Google). */
  async seo(voti, pakkuja, appleVoti) {
    if (!(await this.kontrolli(voti))) return false;
    const peidetud = appleVoti ? hex(await this.peida(appleVoti)) : null;
    if (!this.olemas()) return false;
    this.lisaViis(pakkuja, peidetud);
    return true;
  }

  async kontrolli(voti) {
    const r = await rasi(voti);
    if (!this.olemas()) return false;
    return this.sql.exec('SELECT 1 FROM sessioon WHERE rasi = ? AND aegub > ?', r, Date.now()).toArray().length > 0;
  }

  /** Pikendab sessiooni; true, kui ka küpsis tuleb uuendada. */
  async pikenda(voti) {
    const r = await rasi(voti);
    const uus = Date.now() + SESSIOON_PAEVI * 864e5;
    return this.sql.exec('UPDATE sessioon SET aegub = ? WHERE rasi = ? AND aegub < ? RETURNING 1', uus, r, uus - 7 * 864e5).toArray().length > 0;
  }

  seis() {
    const nr = Number(this.loe('paevik'));
    const anr = Number(this.loe('aeg'));
    return { paevik: nr % 2 === 1, nr, aeg: anr % 2 === 1, anr };
  }

  async ulevaade(voti) {
    if (!(await this.kontrolli(voti))) return null;
    const viisid = this.sql.exec(`SELECT nimi FROM seade WHERE nimi LIKE 'viis:%' ORDER BY nimi`).toArray().map((x) => x.nimi.slice(5));
    return { ...this.seis(), viisid, loodud: this.loe('loodud'), viide: (await rasi(this.ctx.id.toString())).slice(0, 16) };
  }

  async valju(voti) {
    const r = await rasi(voti);
    if (this.olemas()) this.sql.exec('DELETE FROM sessioon WHERE rasi = ?', r);
  }

  /** Paevik = paaritu number. Välja lülitamisel kustuvad isiklikud kirjed serverist kohe, seadmetesse jäävad need alles. */
  async seaPaevik(voti, sees) {
    if (!(await this.kontrolli(voti))) return null;
    const { paevik, nr } = this.seis();
    if (paevik !== sees) {
      this.pane('paevik', nr + 1);
      if (!sees) this.sql.exec('DELETE FROM kirje WHERE isik = 1');
    }
    return this.seis();
  }

  /** Seadmete lugemisaja liitmine, sama põhimõte: paaritu number = lubatud, välja lülitamisel kustub aeg serverist kohe. */
  async seaAeg(voti, sees) {
    if (!(await this.kontrolli(voti))) return null;
    const { aeg, anr } = this.seis();
    if (aeg !== sees) {
      this.pane('aeg', anr + 1);
      if (!sees) this.sql.exec('DELETE FROM kirje WHERE isik = 2');
    }
    return this.seis();
  }

  /**
   * Üks sünkroonimise ring.
   *   alates   mis järjenumbrist alates seade muudatusi tahab
   *   nahtud   mis järjenumbrini on seade teiste muudatusi näinud
   *   muutused [[võti, väärtus | null], …]; null = kustutatud
   * Kui kirjet on vahepeal mujal muudetud, jääb seadme muudatus tegemata ja seade saab mõlemad ise kokku panna.
   */
  async synk(voti, { alates, nahtud, nr, anr, muutused }) {
    if (!(await this.kontrolli(voti))) return { viga: 'sisse' };
    const m = Math.floor(Date.now() / 60_000);
    if (this.minut[0] !== m) this.minut = [m, 0];
    if (++this.minut[1] > MINUTIPIIR) return { viga: 'hoivatud' };

    const { nimi } = await this.votmed();
    const valmis = await Promise.all(
      muutused.map(async ([k, v]) => ({
        k,
        id: hex(await crypto.subtle.sign('HMAC', nimi, te.encode(k))).slice(0, 32),
        sisu: await this.peida(v === null ? [k] : [k, v]),
        kadunud: v === null ? 1 : 0,
      })),
    );
    // Siit kuni loendi lugemiseni ei ole ühtegi ootamist, seega teine seade vahele ei pääse.
    if (!this.olemas()) return { viga: 'sisse' };
    const seis = this.seis();
    if (seis.nr !== nr || (anr !== undefined && seis.anr !== anr)) return { ...seis, uuesti: true };
    const enne = Number(this.loe('rev'));
    const rev = enne + 1;
    const vastuolu = [];
    let muutus = false;
    const { n, kokku } = this.sql.exec('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(sisu)), 0) AS kokku FROM kirje').one();
    const lisa = valmis.reduce((a, x) => a + (x.kadunud ? 0 : x.sisu.length), 0);
    if (valmis.length && (n + valmis.length > MAX_KIRJEID || kokku + lisa > MAX_KOKKU)) return { viga: 'tais' };
    for (const x of valmis) {
      if ((isiklik(x.k) && !seis.paevik) || (onAeg(x.k) && !seis.aeg)) continue;
      const vana = this.sql.exec('SELECT rev FROM kirje WHERE id = ?', x.id).toArray()[0];
      if (vana && vana.rev > nahtud) {
        vastuolu.push(x.k);
        continue;
      }
      this.sql.exec(
        'INSERT INTO kirje VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET sisu = excluded.sisu, rev = excluded.rev, kadunud = excluded.kadunud',
        x.id, x.sisu, rev, x.kadunud, isiklik(x.k) ? 1 : onAeg(x.k) ? 2 : 0,
      );
      muutus = true;
    }
    if (muutus) this.pane('rev', rev);
    const read = this.sql.exec('SELECT sisu, kadunud FROM kirje WHERE rev > ? AND rev <= ?', Math.min(alates, nahtud), enne).toArray();
    const uued = await Promise.all(
      read.map(async (x) => {
        const [k, v] = await this.ava(x.sisu);
        return [k, x.kadunud ? null : v];
      }),
    );
    return { ...seis, rev: muutus ? rev : enne, muutused: uued, vastuolu };
  }

  /** Apple'i luba tuleb konto kustutamisel tühistada, selleks on vaja tema võtit. */
  async appleLuba(voti) {
    if (!(await this.kontrolli(voti))) return null;
    const x = this.loe('apple');
    return x ? this.ava(Uint8Array.from(x.match(/../g), (h) => parseInt(h, 16))) : null;
  }

  async kustuta() {
    await this.ctx.storage.deleteAll();
  }
}

export const muutusSobib = (m) => Array.isArray(m) && m.length === 2 && votiSobib(m[0]) && m[1] !== undefined && JSON.stringify(m[1]).length <= MAX_VAARTUS;

#!/usr/bin/env python3
"""Teeb Berean Standard Bible'i USFM-failidest Loe-lehe inglise teksti: site/en/<raamat>.json

Kasutus: python3 tools/bsb.py <kaust USFM-failidega>
Allikas: https://bereanbible.com/bsb_usfm.zip (vabalt kasutatav, https://berean.bible/terms.htm)

Väljund: {peatükk: {sections: [{start, title}], verses: {salm: tekst}, nr: {salm: ingliskeelne number}}}
Number „0“ tähendab psalmi pealkirja, millel ingliskeelses Piiblis numbrit pole.
Peatükid ja salmid on Sela omad (VT heebrea numeratsioon), et lingid ja märgid kehtiksid mõlemas keeles.
Erinevused ingliskeelsest numeratsioonist on failis tools/bsb-salmid.json: {raamat: {"Sela ptk:salm": ["inglise ptk:salm", ...]}}.
Psalmide pealkirjasalmid (heebrea numeratsioonis omaette salm) arvutatakse Sela salmide arvust.
"""
import json, re, sys
from pathlib import Path

JUUR = Path(__file__).resolve().parent.parent
KOOD = dict(x.split(':') for x in '''mt:MAT mk:MRK lk:LUK jh:JHN ap:ACT rm:ROM 1kr:1CO 2kr:2CO gl:GAL ef:EPH fl:PHP kl:COL 1ts:1TH 2ts:2TH
1tm:1TI 2tm:2TI tt:TIT fm:PHM hb:HEB jk:JAS 1pt:1PE 2pt:2PE 1jh:1JN 2jh:2JN 3jh:3JN jd:JUD il:REV
1ms:GEN 2ms:EXO 3ms:LEV 4ms:NUM 5ms:DEU jos:JOS km:JDG rt:RUT 1sm:1SA 2sm:2SA 1kn:1KI 2kn:2KI 1aj:1CH 2aj:2CH esr:EZR ne:NEH est:EST
ii:JOB ps:PSA op:PRO kg:ECC ul:SNG js:ISA jr:JER nl:LAM hs:EZK tn:DAN ho:HOS jl:JOL am:AMO ob:OBA jn:JON mi:MIC na:NAM ha:HAB sf:ZEP hg:HAG sk:ZEC ml:MAL'''.split())
VAHELE = r'\\(id|h|toc\d|mt\d|r|ms|qa|b|pc)\b'


def raamatud():
    """Raamatu võti -> andmefail, loetud index.html-i BOOKS-ist."""
    rida = next(r for r in (JUUR / 'site/index.html').read_text(encoding='utf-8').split('\n') if r.startswith('const BOOKS='))
    return {k: f for k, f in re.findall(r"'?(\w+)'?:\{name:'[^']*'(?:(?!\{name:).)*?data:'([^']+)'", rida) if k in KOOD}


def puhas(t):
    t = re.sub(r'\\f .*?\\f\*|\\x .*?\\x\*', '', t)
    t = re.sub(r'\\ref (.*?)\|.*?\\ref\*', r'\1', t)
    t = re.sub(r'\\\+?[a-z]+\d*\*?', '', t)
    t = re.sub(r'\s+', ' ', t).strip()
    return re.sub(r' ([,.;:?!”’])', r'\1', t)


def loe(tee):
    """USFM -> (salmid {(ptk, salm): tekst, värsiread reavahetusega}, pealkirjad {(ptk, salm): tekst}, psalmide pealkirjad {ptk: tekst})."""
    salmid, vahe, psalmi, c, v, ootel, luule = {}, {}, {}, 0, None, None, False
    tekst = re.sub(r'\\pc ', r'\\p ', tee.read_text(encoding='utf-8-sig'))
    for rida in tekst.split('\n'):
        rida = rida.strip()
        m = re.match(r'\\c (\d+)', rida)
        if m:
            c, v = int(m[1]), None
            continue
        if not rida or re.match(VAHELE, rida):
            continue
        m = re.match(r'\\s\d? (.*)', rida)
        if m:
            t = puhas(m[1])
            ootel = t if ootel is None else ootel + ': ' + t
            continue
        laul = re.match(r'\\(q\d|qr)\b', rida)
        d = rida.startswith('\\d ')
        for i, osa in enumerate(re.split(r'\\v (\d+)', re.sub(r'\\f .*?\\f\*', '', rida))):
            if i % 2:
                v = int(osa)
                salmid[c, v], luule = '', False
                if ootel is not None:
                    vahe[c, v], ootel = ootel, None
                continue
            t = puhas(osa)
            if not t:
                continue
            if d:
                if not re.match(r'Psalms \d', t):  # „Psalms 1–41“ on psalmiraamatu, mitte psalmi pealkiri
                    psalmi[c] = t
                continue
            if v is None:
                raise SystemExit(f'{tee.name} {c}: tekst enne esimest salmi: {t[:60]}')
            vana = salmid[c, v]
            # värsirida ja sellele järgnev proosa algavad uuelt realt, muu proosa jätkub samal real
            salmid[c, v] = vana + ('' if not vana else '\n' if laul or luule else ' ') + t
            luule = bool(laul)
    return salmid, vahe, psalmi


def sela(k, fail, tee, erinevus):
    S = json.loads((JUUR / 'site' / fail).read_text(encoding='utf-8'))
    B, vahe, psalmi = loe(tee)
    out, kasutatud = {}, set()
    for c, x in S.items():
        o = out[c] = {'sections': [], 'verses': {}, 'nr': {}}
        nihe = 0
        if k == 'ps':
            # Sela „sup“: „1“ = pealkiri on 1. salm, „1-2“ = kaks salmi, „1a“ = pealkiri on 1. salmi alguses
            sup = x.get('sup') or ''
            nihe = {'1': 1, '1-2': 2}.get(str(sup), 0)
            if bool(sup) != (int(c) in psalmi):
                print(f'ps {c}: sup={sup!r}, BSB pealkiri {psalmi.get(int(c))!r}')
        for sv in sorted(map(int, x['verses'])):
            if k == 'ps' and int(c) in psalmi and sv <= max(nihe, 1):
                t = psalmi[int(c)]
                if nihe == 2:  # pealkiri on heebrea tekstis kaks salmi; teine algab sündmusega
                    i = re.search(r' (When|After) ', t).start()
                    t = (t[:i] if sv == 1 else t[i:]).strip()
                if nihe:
                    o['verses'][str(sv)], o['nr'][str(sv)] = t, '0'
                    continue
                o['verses']['1'] = t + '\n' + B[int(c), 1]
                kasutatud.add((int(c), 1))
                if (int(c), 1) in vahe:
                    o['sections'].append({'start': 1, 'title': vahe[int(c), 1]})
                continue
            viited = erinevus.get(f'{c}:{sv}') or [f'{c}:{sv - nihe}']
            osad = []
            for r in viited:
                a, _, luik = r.partition('|')
                kc, kv = map(int, a.split(':'))
                t = B.get((kc, kv), '')
                if luik:  # „1:18|algus|lõpp“: ainult osa ingliskeelsest salmist
                    alg, lop = luik.split('|')
                    i = t.index(alg) if alg else 0
                    j = t.index(lop) if lop else len(t)
                    t = t[i:j].strip()
                osad.append(t)
                if (kc, kv) not in kasutatud and (kc, kv) in vahe:
                    o['sections'].append({'start': 1 if nihe and kv == 1 else sv, 'title': vahe[kc, kv]})
                kasutatud.add((kc, kv))
            t = ('\n' if any('\n' in x for x in osad) else ' ').join(osad).strip()
            if not t:
                print(f'{k} {c}:{sv}: BSB-s teksti pole')
                continue
            o['verses'][str(sv)] = t
            nrd = [r.split('|')[0] for r in viited]
            if nrd != [f'{c}:{sv}']:
                p, *y = [n.split(':') for n in nrd]
                nr = p[1] if p[0] == c else ':'.join(p)
                o['nr'][str(sv)] = nr + (('–' + y[-1][1]) if y else '')
        if not o['nr']:
            del o['nr']
    yle = [f'{a}:{b}' for (a, b), t in B.items() if t and (a, b) not in kasutatud]
    if yle:
        print(f'{k}: kasutamata inglise salmid {yle}')
    return out


def main():
    usfm = Path(sys.argv[1])
    erinevused = json.loads((JUUR / 'tools/bsb-salmid.json').read_text(encoding='utf-8'))
    (JUUR / 'site/en').mkdir(exist_ok=True)
    R = raamatud()
    assert len(R) == 66, len(R)
    n = 0
    for k, fail in R.items():
        out = sela(k, fail, usfm / f'{KOOD[k]}.usfm', erinevused.get(k, {}))
        n += sum(len(x['verses']) for x in out.values())
        (JUUR / 'site/en' / fail).write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(R)} raamatut, {n} salmi')


if __name__ == '__main__':
    main()

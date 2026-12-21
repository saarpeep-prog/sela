# Teeb site/vormid.txt: millised tekstis esinevad sõnavormid kuuluvad ühe algvormi alla.
# Otsing leiab selle järgi ka teised käänded ja pöörded (armastama -> armastan, armastas ...).
# Rida: "algvorm vorm1 vorm2 ...", kõik väiketähtedega, ainult site/otsing.txt-s esinevad vormid.
# Kasutus: pip install estnltk; python3 tools/sonavormid.py site   (pärast otsinguindeks.py-d)
import os,re,sys
from collections import Counter,defaultdict
from multiprocessing import Pool

WORD=re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
MIN=0.12   # vormi haruldasemad tõlgendused jäetakse välja

def analyse(verses):
    from estnltk.vabamorf.morf import Vabamorf
    vm=Vabamorf.instance();c=Counter()
    for t in verses:
        toks=re.findall(r"[^\W\d_]+(?:-[^\W\d_]+)*|[^\w\s]",t)
        if not toks: continue
        for w in vm.analyze(toks,disambiguate=True,guess=True,propername=True):
            f=w['text'].lower()
            if not WORD.fullmatch(f): continue
            ls={a['lemma'].lower() for a in w['analysis'] if a['lemma']}
            for l in ls: c[f,l]+=1/len(ls)
    return c

def main(site):
    vs=[l.split(' ',1)[1] for l in open(os.path.join(site,'otsing.txt'),encoding='utf-8').read().split('\n') if l and l[0] not in '#@']
    n=300
    with Pool() as p: tot=sum(p.imap_unordered(analyse,[vs[i:i+n] for i in range(0,len(vs),n)]),Counter())
    by=defaultdict(dict)
    for (f,l),x in tot.items(): by[f][l]=x
    out=defaultdict(set)
    for f,ls in by.items():
        s=sum(ls.values())
        for l,x in ls.items():
            if x/s>=MIN and WORD.fullmatch(l): out[l].add(f)
    rows=[' '.join([l]+sorted(fs-{l})) for l,fs in sorted(out.items()) if fs!={l}]
    open(os.path.join(site,'vormid.txt'),'w',encoding='utf-8').write('\n'.join(rows)+'\n')
    print(len(rows),'algvormi,',len(by),'vormi')

if __name__=='__main__': main(sys.argv[1])

# Teeb site/otsing.txt (kompaktne otsinguindeks) raamatute JSON-failidest.
# Kasutus: python3 tools/otsinguindeks.py site
import json,re,sys,os
site=sys.argv[1]
html=open(os.path.join(site,'index.html'),encoding='utf-8').read()
# BOOKS key -> data file, in BOOKS order
m=re.search(r'const BOOKS=(\{.*?\});\n',html,re.S).group(1)
pairs=re.findall(r"(?:'([0-9a-z]+)'|\b([a-z]+)):\{name:'[^']*'[^{}]*?data:'([^']+)'",m)
out=[]
for a,b,f in pairs:
    k=a or b
    d=json.load(open(os.path.join(site,f),encoding='utf-8'))
    out.append('#'+k)
    for ch in sorted(d,key=lambda x:int(x)):
        out.append('@'+ch)
        vs=d[ch]['verses']
        for v in sorted(vs,key=lambda x:int(x)):
            t=vs[v]
            if t is None: continue
            out.append(v+' '+re.sub(r'\s*\n\s*',' / ',t.strip()))
open(os.path.join(site,'otsing.txt'),'w',encoding='utf-8').write('\n'.join(out)+'\n')
print(len(pairs),'raamatut',sum(1 for l in out if l[0] not in '#@'),'salmi')

"""Koostab päeva salmide faili site/paevasalm.json failist tools/paevasalm.txt (viide | mõtisklus | palve).
Salmi tekst võetakse alati Sela raamatufailidest. Käivita uuesti, kui raamatute tekst või paevasalm.txt muutub:
python3 tools/paevasalmid.py
"""
import json
import pathlib
import re
import sys

SAIT = pathlib.Path(__file__).resolve().parent.parent / "site"
# BOOKS võtmest failini
html = (SAIT / "index.html").read_text(encoding="utf-8")
FAILID = dict(re.findall(r"[{,]'?(\w+)'?:\{name:'[^']*'[^{}]*?data:'([^']+)'", html[html.index("const BOOKS="):]))
raamatud = {}


def salm(viide):
    k, c, v = viide.split(".")
    if k not in FAILID:
        sys.exit(f"tundmatu raamat: {viide}; olemas: {' '.join(FAILID)}")
    if k not in raamatud:
        raamatud[k] = json.loads((SAIT / FAILID[k]).read_text(encoding="utf-8"))
    a, b = (v.split("-") + [v])[:2]
    ptk = raamatud[k][c]
    osad = []
    for i in range(int(a), int(b) + 1):
        t = ptk["verses"][str(i)]
        # psalmi pealkiri („Taaveti laul.“) jääb välja
        if i == 1 and ptk.get("sup") == "1a":
            t = t.split("\n", 1)[1]
        osad.append(t)
    t = re.sub(r"\s+", " ", " ".join(osad)).strip()
    # tsitaat, mis algab või lõpeb väljaspool seda salmi, jääb ilma üksiku jutumärgita
    if t.count("„") < t.count("“"):
        t = t.rstrip("“")
    elif t.count("„") > t.count("“"):
        t = t.replace("„", "", 1) if t.startswith("„") else t + "“"
    return [k, int(c), int(a), int(b), t[0].upper() + t[1:]]


if __name__ == "__main__":
    ring, kindlad = [], {}
    for rida in (pathlib.Path(__file__).parent / "paevasalm.txt").read_text(encoding="utf-8").splitlines():
        if not rida.strip() or rida.startswith("#"):
            continue
        viide, motisklus, palve = [x.strip() for x in rida.split("|")]
        paev = re.match(r"(\d\d-\d\d) ", viide)
        kirje = salm(viide.split()[-1]) + [motisklus, palve]
        if paev:
            kindlad[paev[1]] = kirje
        else:
            ring.append(kirje)
    (SAIT / "paevasalm.json").write_text(json.dumps({"ring": ring, "paev": kindlad}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(ring), "salmi ringis,", len(kindlad), "kindlal päeval")

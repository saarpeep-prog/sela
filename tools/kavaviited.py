"""Teeb faili server/viited.js: iga raamatu fail, lühend ja salmide arv peatükkide kaupa.

Server kontrollib selle järgi AI valitud kirjakohti ilma suuri raamatufaile avamata.
Kasutus (kui raamatute tekst või failinimed muutuvad): python3 tools/kavaviited.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
html = (ROOT / 'site' / 'index.html').read_text(encoding='utf-8')
line = next(x for x in html.split('\n') if x.startswith('const BOOKS='))
books = re.findall(r"[{,]'?(\w+)'?:\{name:'([^']*)',short:'[^']*',gen:'[^']*',ab:'([^']*)',n:(\d+),data:'([^']+)'", line)
assert len(books) == 66, len(books)

rows = []
for key, name, abbr, n, data in books:
    text = json.loads((ROOT / 'site' / data).read_text(encoding='utf-8'))
    assert sorted(map(int, text)) == list(range(1, int(n) + 1)), key
    verses = [max(map(int, text[str(c)]['verses'])) for c in range(1, int(n) + 1)]
    rows.append(f'  {json.dumps(key)}: {json.dumps([data, abbr, verses], ensure_ascii=False)},')

(ROOT / 'server' / 'viited.js').write_text(
    '// Tehtud tööriistaga tools/kavaviited.py. Ära muuda käsitsi.\n'
    '// võti: [fail, lühend, [salmide arv peatükkide kaupa]]\n'
    'export const RAAMATUD = {\n' + '\n'.join(rows) + '\n};\n', encoding='utf-8')
print(len(rows), 'raamatut')

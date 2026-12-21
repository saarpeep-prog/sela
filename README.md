# Sela

Eestikeelne Piibli lugemise äpp: 30 päeva lugemiskavad, kogu Uus Testament uues tõlkes, ettelugemine ja puulõike stiilis illustratsioonid.

Äpp on täiesti staatiline: kõik failid on kaustas `site/` (`index.html`, raamatute ja kavade JSON-id, `pildid.js`, helid kaustas `site/heli/`).

## Avaldamine: Cloudflare Pages

Pages-projekt on ühendatud selle repoga: build command tühi, build output directory `site`. Iga push `main`-harusse avaldab uue versiooni automaatselt aadressil https://piibel.tagahoov.ee

`site/robots.txt` keelab praegu otsingumootoritel lehte indekseerida (testimise ajaks), aga lubab lingi eelvaated (Facebook, X, LinkedIn). Kui äpp on valmis avalikuks, kustuta see fail.

Lingi eelvaate pilt on `site/jaga.png`, avakuva ikoonid `site/ikoon-*.png` ja `site/sela.webmanifest`.

## Otsing

Kui raamatute tekst muutub, tee otsingu failid uuesti: `python3 tools/otsinguindeks.py site` (`otsing.txt`) ja seejärel `python3 tools/sonavormid.py site` (`vormid.txt`, sõnavormid; vajab `pip install estnltk`).

## Litsents

Tõlge, märkused, kavad ja illustratsioonid on projekti oma töö. Ühtegi autoriõigusega kaitstud tõlget (nt 1997 EPS) siin ei ole.

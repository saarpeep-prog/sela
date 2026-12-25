# Sela

Eestikeelne Piibli lugemise äpp: 30 päeva lugemiskavad, kogu Uus Testament uues tõlkes, ettelugemine ja puulõike stiilis illustratsioonid.

Äpp ise on staatiline: kõik failid on kaustas `site/` (`index.html`, raamatute ja kavade JSON-id, `pildid.js`, helid kaustas `site/heli/`).

## Avaldamine: Cloudflare Workers

Cloudflare'i Workers-projekt `sela` on ühendatud selle repoga ja loeb seadeid failist `wrangler.jsonc`. Iga push `main`-harusse avaldab uue versiooni automaatselt aadressil https://piibel.tagahoov.ee

`site/robots.txt` keelab praegu otsingumootoritel lehte indekseerida (testimise ajaks), aga lubab lingi eelvaated (Facebook, X, LinkedIn). Kui äpp on valmis avalikuks, kustuta see fail.

Lingi eelvaate pilt on `site/jaga.png`, avakuva ikoonid `site/ikoon-*.png` ja `site/sela.webmanifest`.

## Otsing

Kui raamatute tekst muutub, tee otsingu failid uuesti: `python3 tools/otsinguindeks.py site` (`otsing.txt`) ja seejärel `python3 tools/sonavormid.py site` (`vormid.txt`, sõnavormid; vajab `pip install estnltk`).

Raamatute sissejuhatused („Enne lugemist“, Loe-vaates 1. peatüki ees) on failis `site/enne.json`. Kui muudad salmi, mida sissejuhatus tsiteerib (väli `q`), muuda see ka seal.

## Päeva salm

Avalehe päeva salmid, mõtisklused ja palved on failis `tools/paevasalm.txt`. Pärast selle või raamatute teksti muutmist tee `site/paevasalm.json` uuesti: `python3 tools/paevasalmid.py`.

## Oma kavad (serveriosa)

Kaustas `server/` on väike Worker, mis vastab ainult aadressidel `/api/*`. See koostab kasutaja kirjelduse järgi lugemiskava ja hoiab kavu, mille kasutaja ise lingiga jagab. Kirjeldust ei salvestata.

- AI võti on Cloudflare'i saladus `ANTHROPIC_API_KEY` (Workers → sela → Settings → Variables and Secrets). Seda ei kirjutata reposse. Kuni võtit pole, on „Loo oma kava“ äpis peidus.
- Kuu ülempiir dollarites on `KUUPIIR_USD` failis `wrangler.jsonc`. Iga päringu suurim võimalik kulu broneeritakse enne päringut, nii et piirist üle ei minda. Piiri täitumisel ootab koostamine järgmise kuuni (UTC).
- Ühe külastaja päevapiir on 3 kava.
- Kirjakohad ja tsitaadid kontrollitakse Sela teksti vastu. Kui raamatute failid muutuvad, tee viited uuesti: `python3 tools/kavaviited.py`.

Kohapeal: `npm install`, `npm test` (võltsitud AI, raha ei kulu), `npm run dev`.

## Litsents

Tõlge, märkused, kavad ja illustratsioonid on projekti oma töö. Ühtegi autoriõigusega kaitstud tõlget (nt 1997 EPS) siin ei ole.

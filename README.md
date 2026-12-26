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

Mõtte järgi otsing (link sõnaotsingu all) käib serveriosa kaudu: `POST /api/otsi` saadab lugeja kirjelduse AI-le, kes pakub kuni 6 kirjakohta. Server jätab alles ainult Selas olemas olevad kohad ja äpp näitab nende teksti failist `otsing.txt`. Päevapiir on 20 otsingut külastaja kohta. Otsing kasutab kuni 70% kuu ülempiirist (`OTSINGU_OSA` failis `server/index.js`), ülejäänu jääb kavade koostamiseks. Ilma AI võtmeta on link peidus. Kumba otsingut kasutatakse, näitab `GET /api/stat` (`otsi-sona`, `otsi-motte`): ainult arvud, ilma otsingu tekstita.

## Päeva salm

Avalehe päeva salmid, mõtisklused ja palved on failis `tools/paevasalm.txt`. Pärast selle või raamatute teksti muutmist tee `site/paevasalm.json` uuesti: `python3 tools/paevasalmid.py`.

## Oma kavad (serveriosa)

Kaustas `server/` on väike Worker, mis vastab ainult aadressidel `/api/*`. See koostab kasutaja kirjelduse järgi lugemiskava ja hoiab kavu, mille kasutaja ise lingiga jagab. Kirjeldust ei salvestata.

- AI võti on Cloudflare'i saladus `ANTHROPIC_API_KEY` (Workers → sela → Settings → Variables and Secrets). Seda ei kirjutata reposse. Kuni võtit pole, on „Loo oma kava“ äpis peidus.
- Kuu ülempiir dollarites on `KUUPIIR_USD` failis `wrangler.jsonc`. Iga päringu suurim võimalik kulu broneeritakse enne päringut, nii et piirist üle ei minda. Piiri täitumisel ootab koostamine järgmise kuuni (UTC).
- Ühe külastaja päevapiir on 3 kava.
- Kirjakohad ja tsitaadid kontrollitakse Sela teksti vastu. Kui raamatute failid muutuvad, tee viited uuesti: `python3 tools/kavaviited.py`.

Kohapeal: `npm install`, `npm test` (võltsitud AI, raha ei kulu), `npm run dev`.

## Konto (vabatahtlik sisselogimine)

`server/konto.js` ja `server/kontoladu.js`: sisselogimine Google'i või Apple'iga ning telefoni ja arvuti sünkroonimine. Äpis on see `site/index.html` osa „Konto“, andmekaitse kirjeldus on lehel `site/privaatsus.html` (kontakt seal on piibel@tagahoov.ee).

Kuni saladusi pole, on kõik kontoga seotu äpis peidus. Google ja Apple ilmuvad eraldi, kumbki siis, kui tema väärtused on olemas (Workers → sela → Settings → Variables and Secrets):

| Nimi | Mis see on |
| --- | --- |
| `KONTO_VOTI` | juhuslik võti (`openssl rand -hex 32`). **Seda ei tohi muuta ega kaotada**: ilma selleta ei saa kontode andmeid lahti ega kontosid üles leida |
| `GOOGLE_ID`, `GOOGLE_SALADUS` | Google Cloudi OAuth-klient (Web application), tagasisuunamine `https://piibel.tagahoov.ee/api/konto/google/tagasi` |
| `APPLE_ID` | Services ID, tagasisuunamine `https://piibel.tagahoov.ee/api/konto/apple/tagasi` |
| `APPLE_TIIM`, `APPLE_VOTI_ID`, `APPLE_VOTI` | Apple'i Team ID, võtme Key ID ja .p8 faili sisu. Apple'i lisamisel täienda ka privaatsuslehte (sisselogimine ja krüpteeritult hoitav Apple'i võti) |

- Kuni `wrangler.jsonc`-is on `KONTO_PROOV` „1“, on konto äpis peidus ja seda näeb ainult see, kes avab https://piibel.tagahoov.ee/#konto
- Nime ega e-posti ei salvestata. Google'i või Apple'i kasutajatunnusest hoitakse räsi, mis viitab juhuslikule konto tunnusele. Ühel kontol võib olla mõlemad.
- Iga konto on omaette Durable Object Euroopa Liidus, kirjed on krüpteeritud (AES-GCM, võti tuletatakse `KONTO_VOTI`-st). See ei ole otspunktkrüpteerimine.
- Päevik ja oma kavad lähevad serverisse ainult eraldi loal ja kustuvad sealt, kui luba tagasi võetakse. Konto kustutamine kustutab kõik ja tühistab Apple'i loa.
- Kui sama kirjet muudeti kahes seadmes, jäävad päeviku mõlemad tekstid alles.
- Kui kunagi tuleb koguduse profiil või annetused, viita juhuslikule konto tunnusele, aga hoia neid eraldi: annetuste raamatupidamisel on teised säilitusajad kui kustutataval kontol.

Testid (`npm test`) kasutavad võltsitud Google'it ja Apple'it. Kohalik wrangler ei tunne Euroopa piirangut, seetõttu käivita see lisandiga `--var ANDMETE_KOHT:kohalik`.

## Pastori leht ja „Minu kogudus“
Pastor koostab aadressil `/pastor` (`site/pastor.html`) jutluseseeria: teemad ja kirjakohad, iga pühapäeva konspekt, koguduse nädala lugemised ja kodugrupi küsimused. Sela koostab ainult konspekti, mitte valmis jutlust. Server on failides `server/kogudus.js`, `server/koguduseladu.js` ja `server/jutlusejuhis.js`.

- **Kinnitamine.** Pastor logib sisse Google'iga ja saadab koguduse taotluse. Haldur kinnitab selle aadressil `/pastor#haldus`. Halduriks saab konto, millega sisestatakse seal üks kord kood, mis on Cloudflare'i saladuses `HALDUS_KOOD`. Kuutasu Sela ise veel ei kogu: haldur kinnitab koguduse siis, kui pakett on kokku lepitud.
- **Kogudus** näeb ainult avaldatud seeriat (`GET /api/kogudus/:id`): nime, tutvustust, teemasid, kirjakohti ning pühapäeval kell 13 avanevaid lugemisi ja küsimusi. Konspekti, peamõtet, pastori lugu ega kirjeldust sealt ei tule.
- **Privaatsus.** Koguduse saab valida ilma kontota. Valik ja loetu on ainult seadmes (`ps-kogudus…`), server neid ei tea. Pastori tekstid ja kontakt on andmebaasis krüpteeritud võtmega, mis tuletatakse saladusest `KONTO_VOTI`.
- **AI maht.** Koguduse kohta päevas 4 seeriat, 24 konspekti ja 3 stiili kokkuvõtet. Pastorite koostamine peatub, kui 80% kuupiirist (`KUUPIIR_USD`) on täis, et lugejate kavadele jääks ka raha.
- Kuni `wrangler.jsonc`-is on `KOGUDUS_PROOV` „1“, on „Minu kogudus“ peidus kõigi eest, kes pole avanud aadressi `/#kogudus` või pastori jagatud linki. Pastori lehele ei vii praegu ühtegi linki.

## Litsents

Tõlge, märkused, kavad ja illustratsioonid on projekti oma töö. Ühtegi autoriõigusega kaitstud tõlget (nt 1997 EPS) siin ei ole.

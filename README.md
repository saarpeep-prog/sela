# Sela

Eestikeelne Piibli lugemise äpp: 30 päeva lugemiskavad, kogu Uus Testament uues tõlkes, ettelugemine ja puulõike stiilis illustratsioonid.

Äpp ise on staatiline: kõik failid on kaustas `site/` (`index.html`, raamatute ja kavade JSON-id, `pildid.js`, helid kaustas `site/heli/`).

## Avaldamine: Cloudflare Workers

Cloudflare'i Workers-projekt `sela` on ühendatud selle repoga ja loeb seadeid failist `wrangler.jsonc`. Iga push `main`-harusse avaldab uue versiooni automaatselt aadressil https://piibel.tagahoov.ee

`site/robots.txt` keelab praegu otsingumootoritel lehte indekseerida (testimise ajaks), aga lubab lingi eelvaated (Facebook, X, LinkedIn). Kui äpp on valmis avalikuks, kustuta see fail.

Lingi eelvaate pilt on `site/jaga.png`, avakuva ikoonid `site/ikoon-*.png` ja `site/sela.webmanifest`.

## Õigused

Õiguste omanik, jagamise tingimused ja võõrad allikad on lehel `site/oigused.html` (veebis `/oigused`). Omaniku nimi on ainult seal ühel real (`id="omanik"`). Tõlke jagamislitsents on valimata. Uue võõra allika lisamisel kirjuta see samale lehele.

## Otsing

Kui raamatute tekst muutub, tee otsingu failid uuesti: `python3 tools/otsinguindeks.py site` (`otsing.txt`) ja seejärel `python3 tools/sonavormid.py site` (`vormid.txt`, sõnavormid; vajab `pip install estnltk`).

Raamatute sissejuhatused („Enne lugemist“, Loe-vaates 1. peatüki ees) on failis `site/enne.json`. Kui muudad salmi, mida sissejuhatus tsiteerib (väli `q`), muuda see ka seal.

Mõtte järgi otsing (link sõnaotsingu all) käib serveriosa kaudu: `POST /api/otsi` saadab lugeja kirjelduse AI-le, kes pakub kuni 6 kirjakohta. Server jätab alles ainult Selas olemas olevad kohad ja äpp näitab nende teksti failist `otsing.txt`. Päevapiir on 20 otsingut külastaja kohta. Otsing kasutab kuni 70% kuu ülempiirist (`OTSINGU_OSA` failis `server/index.js`), ülejäänu jääb kavade koostamiseks. Ilma AI võtmeta on link peidus. Kumba otsingut kasutatakse, näitab `GET /api/stat` (`otsi-sona`, `otsi-motte`): ainult arvud, ilma otsingu tekstita.

## Inglise tekst

Loe-lehel saab valida „Eesti“, „English“ või „Kõrvuti“ (valik on seadmes, `ps-keel`). Inglise tekst on Berean Standard Bible, mis on antud vabaks kasutamiseks (https://berean.bible/terms.htm). Failid `site/en/*.json` tehakse nii: laadi alla ja paki lahti https://bereanbible.com/bsb_usfm.zip ning käivita `python3 tools/bsb.py <kaust>`.

Peatükid ja salmid on inglise failides Sela numeratsiooniga, et lingid ja märgid kehtiksid mõlemas keeles. Kui ingliskeelses Piiblis on salmil teine number (nt Jl 3:1 = Joel 2:28), on see väljal `nr`. Vastavused on failis `tools/bsb-salmid.json`. Kui Sela salmide jaotus muutub, tee inglise failid uuesti; `npm test` kontrollib, et igal salmil on vaste. Apokrüüfe BSB-s pole.

## Päeva salm

Avalehe päeva salmid, mõtisklused ja palved on failis `tools/paevasalm.txt`. Pärast selle või raamatute teksti muutmist tee `site/paevasalm.json` uuesti: `python3 tools/paevasalmid.py`.

## Kronoloogiline Piibel

`site/kronoloogiline-kava.json` on 365 päeva kava, milles iga Piibli salm on täpselt üks kord. Päeva väli `os` on lõikude loend `[raamat, 1. peatükk, viimane peatükk, algussalm?, lõpusalm?]` ja ei sõltu keelest. Inglise versioon on samade päevade kohta failis `site/kronoloogiline-kava.en.json`: `title`, `context`, `question`, `prayer`, `ref` (kirjakoht ingliskeelse Piibli numbritega) ja `cap` (pildi allkiri). Keele valik on ühine Loe-lehega (`ps-keel`), inglise keeles kuulata ei saa. Raamatud laetakse alles päeva avamisel (`jup` BOOKS-i kirjes). Heli pannakse kokku raamatukavade päevahelidest, eraldi salvestusi ei ole.

## Piibel aastaga (koos lugemine)

2027. aastal loetakse kronoloogilist kava koos: 1. jaanuar on 1. päev. Ühine päev arvutatakse seadmes kuupäevast. `site/aasta.html` (veebis `/aasta`) on kutse sõbrale, `#nimi=Mari` lisab kutsuja nime; selle nupp avab äpi aadressil `#koos-jah`. Äpis on see `site/index.html` osa „Piibel aastaga“ (seadmes `ps-koos`). „Jätka tänasest“ viib maha jäänud lugeja tänase päeva juurde, vahele jäänud päevi võlaks ei loeta.

Meeldetuletus on korduv sündmus lugeja enda kalendris: `GET /api/kalender` (`server/kalender.js`; iPhone'is `webcal://` kaudu, sest kalendrifail jättis seal Safaris tühja lehe) või Google'i kalendri link. Tellitud kalender tuletab iPhone'is meelde ainult siis, kui selle kalendri „Event Alerts“ on sees; seda näitab leht pärast nupuvajutust. Sündmuse link on `#tana`: see avab kohe ühise päeva lugemise, ka siis, kui varasemaid päevi on vahele jäänud. Pärast liitumist soovitab leht sisse logida, sest Safari võib saidi andmed kustutada, kui seitse päeva pole seda kasutatud; konto toob edenemise ja kaasalugemise tagasi. Kuni konto on peidus (`KONTO_PROOV`), soovitab leht iPhone'is avakuva. Järgmiseks aastaks muuda `KAASTA` (`index.html`), `LOPP` (`kalender.js`) ja aastaarv failis `aasta.html`.

### Teavitused

`server/teavitused.js` saadab kaasalugejale tema valitud ajal veebiteavituse päeva lugemisega. Lugeja kohta on alles teavitusaadress, kellaaeg, ajavöönd ja viimase loetud päeva kuupäev (Euroopa Liidus), nime ega kontot mitte. Serveri võti tekib ise esimesel korral. Saatmisel ootab Durable Objecti äratus järgmist aega, eraldi ajastajat pole vaja. `site/sw.js` ainult näitab teavitust, lehti see vahele ei salvesta. iPhone'is töötab see ainult avakuvale lisatud Selas.

Prooviajal on nupp peidus ja seda näeb see, kes avab https://piibel.tagahoov.ee/#teavitused või puudutab lehe „Piibel aastaga läbi“ pealkirja viis korda (nii saab proovida ka iPhone'i avakuva Selas). Kõigile avamiseks tee `TEAVPROOV` väärtuseks `false` (`site/index.html`).

`GET /api/stat` näitab `aasta-ava`, `aasta-saada`, `koos-liitu` ja `koos-kalender`.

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

- Konto on kõigile nähtav. Kui see on vaja ajutiselt peita, pane `wrangler.jsonc`-is `KONTO_PROOV` väärtuseks „1“ (ära rida kustuta, `keep_vars` hoiab vana väärtuse alles): siis näeb kontot ainult see, kes on sisse logitud või avab https://piibel.tagahoov.ee/#konto
- Nime ega e-posti ei salvestata. Google'i või Apple'i kasutajatunnusest hoitakse räsi, mis viitab juhuslikule konto tunnusele. Ühel kontol võib olla mõlemad.
- Iga konto on omaette Durable Object Euroopa Liidus, kirjed on krüpteeritud (AES-GCM, võti tuletatakse `KONTO_VOTI`-st). See ei ole otspunktkrüpteerimine.
- Päevik ja oma kavad lähevad serverisse ainult eraldi loal ja kustuvad sealt, kui luba tagasi võetakse. Konto kustutamine kustutab kõik ja tühistab Apple'i loa.
- Kui sama kirjet muudeti kahes seadmes, jäävad päeviku mõlemad tekstid alles.
- Kui kunagi tuleb koguduse profiil või annetused, viita juhuslikule konto tunnusele, aga hoia neid eraldi: annetuste raamatupidamisel on teised säilitusajad kui kustutataval kontol.

Testid (`npm test`) kasutavad võltsitud Google'it ja Apple'it. Kohalik wrangler ei tunne Euroopa piirangut, seetõttu käivita see lisandiga `--var ANDMETE_KOHT:kohalik`.

## Kasutajanumbrid (adminleht)

https://piibel.tagahoov.ee/admin (`site/admin.html`, `server/kasutus.js`) näitab inimeste arvu, lugemise ja kuulamise aega, tegevusi ning kontode ja teavituste arvu. Leht ise andmeid ei sisalda; `GET /api/admin` annab need ainult sisselogitud kontole, mille tunnus on `wrangler.jsonc` muutujas `ADMIN_VIITED` (mitu tunnust komaga). Oma tunnuse saab sisse logides ja `/admin` avades. Kui konto kustutada ja uuesti luua, muutub ka tunnus. Adminil on avalehe menüüs rida „Kasutajanumbrid“ ja tema enda kasutust ei loeta.

Äpp saadab `POST /api/aeg` ainult sekundid ja märked „täna/sel nädalal/sel kuul esimest korda“. Kavade kohta läheb kaasa, kas seade alustas kava, loeb seda sel nädalal esimest korda, mitu päeva luges läbi ja kas lõpetas; kavade nimed on failis `server/kavad.js`. Seadme ega konto tunnust kaasas ei ole, server liidab päeva summad. Üks inimene kahes seadmes on seega kaks ja alla viie sekundi kestnud avamisi ei loeta. Avalik `GET /api/stat` neid arve ei näita.

## Sinu nädal

Esmaspäevast kolmapäevani on avalehel kaart eelmise nädalaga: minutid, päevad, salmid, loetud kohad ja viimane märgitud salm (`site/index.html` osa „Sinu nädal“). Ilma kontota on andmed ainult seadmes (`ps-nadal`, 35 päeva). Kontoga liidetakse kõigi seadmete aeg, kui kasutaja on selle lubanud (sisselogimise märkeruut või konto leht, `POST /api/konto/aeg`): iga seade saadab oma päevad kirjena `n/<kuupäev>.<seade>`, teiste seadmete päevad on `ps-nadalm`. Enne 30.12.2026 tehtud kontodel on see väljas, kuni kasutaja selle ise lubab, sest varasem nõusolek aega ei maininud. Loa tagasivõtmine kustutab aja serverist. Varukoopiasse need andmed ei lähe. Aeg tuleb samast mõõtmisest mis kasutusaja loendur (`lisaAeg`). Kui mõõtmine algas alles pärast nädala esimest lugemist, jääb selle nädala kaart ära, sest arv oleks poolik.

## Litsents

Tõlge, märkused, kavad ja illustratsioonid on projekti oma töö. Ühtegi autoriõigusega kaitstud tõlget (nt 1997 EPS) siin ei ole. Inglise tekst on Berean Standard Bible (vaba kasutus, CC0).

## Kuulamine lukus ekraaniga

iPhone peatab lukus ekraaniga lehe varsti pärast heli pausi ja lukustuskuva „mängi“ ei jõua siis enam Selani. Seepärast mängib sama `<audio>` lukustuskuvalt pausile pannes vaikust (`hoia` failis `site/index.html`), kuni 15 minutit või kuni Sela avatakse. Nii on päeva ettelugemisel (`au`) kui Kuula-lehel (`kau`). Selles olekus ei ole `paused` enam „ei mängi“ tunnus: kasuta `A.on` ja `kOn()`.

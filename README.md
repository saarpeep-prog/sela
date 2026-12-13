# Sela

Eestikeelne Piibli lugemise äpp: 30 päeva lugemiskavad, kogu Uus Testament uues tõlkes, ettelugemine ja puulõike stiilis illustratsioonid.

Äpp on täiesti staatiline: kõik failid on kaustas `site/` (`index.html`, raamatute ja kavade JSON-id, `pildid.js`, helid kaustas `site/heli/`).

## Avaldamine

**GitHub Pages (praegu kasutusel, tasuta):** iga push `main`-harusse avaldab `site/` kausta automaatselt aadressil https://saarpeep-prog.github.io/sela/ (töövoog `.github/workflows/pages.yml`).

**Railway:** New Project → Deploy from GitHub repo → vali see repo. Railway leiab `Dockerfile`'i ise (Caddy serveerib kausta `site/`). Seejärel Settings → Networking → Generate Domain.

**Cloudflare Pages (tasuta alternatiiv):** Workers & Pages → Create → Pages → Connect to Git → vali see repo. Build command: tühi. Build output directory: `site`.

Iga push `main`-harusse avaldab uue versiooni automaatselt.

`site/robots.txt` keelab praegu otsingumootoritel lehte indekseerida (testimise ajaks). Kui äpp on valmis avalikuks, kustuta see fail.

## Litsents

Tõlge, märkused, kavad ja illustratsioonid on projekti oma töö. Ühtegi autoriõigusega kaitstud tõlget (nt 1997 EPS) siin ei ole.

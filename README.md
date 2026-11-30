# Saját Magazin (Reklámmentes PWA RSS-olvasó)

## Mappastruktúra
- `public/index.html` – A lapozgatható magazinos felület és a beépített reklámmentes olvasónézet
- `public/manifest.json` – iOS főképernyőre rakható PWA beállítások
- `functions/api/feed.js` – Cloudflare Pages Function az RSS-források lekéréséhez és összefésüléséhez
- `functions/api/reader.js` – Cloudflare Pages Function a cikkek tiszta szövegének kinyeréséhez

## Telepítés Cloudflare Pages-re
1. Töltsd fel a fájlokat egy új GitHub repository-ba.
2. Lépj be a **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** menübe.
3. Válaszd ki a repository-t, a **Build output directory** mezőbe írd be: `public`, majd kattints a **Save and Deploy** gombra.
4. Nyisd meg a kapott `*.pages.dev` címet iPhone-on a Safariban, és válaszd a **Megosztás → Főképernyőhöz adás** opciót.

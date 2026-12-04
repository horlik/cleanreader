# Saját Magazin (Reklámmentes PWA RSS-olvasó)

Személyes használatra készült, reklámmentes hírolvasó. Cloudflare Pages-en fut.

## Mappastruktúra
- `public/index.html` – oldalváz és stílusok
- `public/app.js` – a felület logikája (a CSP miatt külön fájl, nincs inline script)
- `public/sw.js` – service worker (az alkalmazáshéj hálózat-először, az ikonok cache-first)
- `public/_headers` – biztonsági fejlécek (CSP, no-referrer, nosniff)
- `public/manifest.json` – iOS főképernyőre rakható PWA beállítások
- `functions/api/feed.js` – RSS-források lekérése, összefésülése, hasonló hírek csoportosítása
- `functions/api/reader.js` – cikk tiszta szövegének és releváns képeinek kinyerése

## Telepítés Cloudflare Pages-re
1. Töltsd fel a fájlokat egy GitHub repository-ba.
2. **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
3. A **Build output directory** mezőbe: `public`, majd **Save and Deploy**.
4. Nyisd meg a kapott `*.pages.dev` címet iPhone-on Safariban, majd **Megosztás → Főképernyőhöz adás**.

## Hozzáférés védelme (ajánlott)
A `*.pages.dev` cím alapból bárki számára elérhető, és a `/api/reader` végpont a te kvótád terhére bármilyen
cikket lekérne. Zárd le Cloudflare Access-szel (ingyenes legfeljebb 50 felhasználóig):
**Zero Trust → Access → Applications → Add → Self-hosted**, domain: a Pages-címed, policy: csak a saját e-mail-címed.

## Hogyan választja ki a cikk képeit a reader?
- A cikktörzset a legtöbb tényleges bekezdést tartalmazó elem alapján találja meg, a menük, láblécek,
  oldalsávok, „related/ajánló/reklám/hirdetés" osztályú elemek nélkül.
- Csak a cikk szövege **között** lévő képek kerülnek be (a szöveg előtti és utáni képek nem).
- Kimarad: a főkép duplikátuma, linkbe csomagolt ajánló-kártya, logó/ikon/banner, kis méretű vagy szélsőséges
  képarányú kép, „Hirdetés"/„Kapcsolódó" környezetű kép, és minden, ami egy „Ez is érdekelhet" jellegű cím után jön.
- Ha az RSS-ben nem volt kép, az oldal `og:image`-e lesz a főkép.

## Magazin-elrendezés (asztali nézet, 820 px felett)
A kezdőlapon a legfrissebb hír **vezércikként** a teljes sort elfoglalja (nagy kép balra, nagy cím, kivonat és
az első két további forrás jobbra, „A nap híre" jelzéssel; a többi rovatban „Kiemelt hír"). Alatta egy sor
**kisebb kártya** (széles képernyőn 4, közepesen 3 darab, rövid címmel), utána a **hagyományos méretű** kártyák
(3, illetve 2 oszlopban). A keresési találatok egyenletes rácsban jelennek meg. Telefonon a teljes képernyős,
görgetésre pattanó kártyák maradtak. Az elrendezés tisztán CSS-ből áll (`.tier-hero`, `.tier-compact`).

## Lapozás az olvasóban
Megnyitott cikknél a rovat (vagy a keresési találatok) következő/előző cikkére lehet lépni:
- **Telefon:** balra húzás = következő, jobbra húzás = előző cikk (a cikk követi az ujjat, rövid húzásnál visszaugrik).
  A **képernyő bal szélétől (~28 px)** indított jobbra húzás bezárja az olvasót, mint az iOS „vissza" mozdulata.
- **Fejléc:** „‹ 3 / 12 ›" lapozó gombok; a „← Vissza" gomb mindig bezár.
- **Asztali gép:** `←` / `→` billentyű lapoz, `Esc` bezár.
A lista szélein a húzás csak „rugózik", nem lép tovább; bezáráskor a lista a utoljára olvasott kártyához görget.

## Keresés
A fejléc **Keresés** gombja (vagy a `/` billentyű) megnyit egy keresősávot. A keresés két forrásból dolgozik:
- **A saját forrásaid** friss tételei (mind a 4 rovat, 19 feed): ékezet- és kisbetű-független, a szótő is elég
  (`orban` megtalálja az „Orbánnak"-ot), minden szónak szerepelnie kell, és `"idézőjeles kifejezés"` is működik.
- **Google Hírek** keresés-találatai a szélesebb lefedettségért (ezek átirányító linkek, ezért az olvasónézet gyakran
  csak a kivonatot és az „eredeti cikkhez" linket mutatja).

A találatok csoportosítva jönnek (ugyanaz a hír több forrásból egy kártyán), a címben találók előre kerülnek.
Keresés közben az `R`/Frissítés a keresést frissíti, a rovatfülre kattintás vagy az `Esc`/Törlés kilép belőle.
Az első keresés után néhány másodpercig a találatok „részlegesek" lehetnek, amíg a rovatok háttérben betöltődnek.

## Beágyazott videók
A cikkben talált YouTube- és Vimeo-beágyazások előnézeti képként jelennek meg lejátszás-gombbal; a lejátszó
(YouTube esetén a `youtube-nocookie.com`) csak koppintásra töltődik be, és az olvasó bezárásakor leáll.
Más videószolgáltatók és a sima `<video>` fájlok nem támogatottak. A `_headers`-ben a `frame-src` csak erre a
két szolgáltatóra van engedélyezve.

## Hibakeresés: mit lát a reader egy cikkből?
Ha egy oldalon szemét kerül a cikk szövegébe, nyisd meg Safariban ezt (a cikk címét URL-kódolva):

    https://A-TE-OLDALAD.pages.dev/api/reader?debug=1&url=https%3A%2F%2Fwww.portfolio.hu%2F...

A válaszban minden blokknál ott a `path` (melyik elemből jött, osztálynevekkel), a `debug.container` pedig
megmutatja, melyik elemet választotta cikktörzsnek. Ebből egy sorral kizárható a hibás elem.

## Ismert korlátok
- Az előfizetéses (pl. Portfolio Signature / archív) cikkeket a forrás maga csonkolja, a reader csak a nyilvánosan
  látható részt tudja megmutatni.
- A Google News linkek (`news.google.com/rss/articles/...`) átirányítóra mutatnak, ezeknél gyakran csak a kivonat látszik.
- A Cloudflare ingyenes csomagjában függvényenként ~10 ms CPU-idő jut; nagyon nagy oldalaknál a reader üres
  eredményt adhat (Workers Paid csomaggal ez megszűnik).

const FEEDS = {
  top: [
    'https://news.google.com/rss?hl=hu&gl=HU&ceid=HU:hu',
    'https://telex.hu/rss',
    'https://24.hu/feed/',
    'https://444.hu/feed',
    'https://www.hirstart.hu/site/publicrss.php?pos=top&pid=8',
    'https://hungary.rferl.org/api/zppymql-vomx-tpe_jtmr',
    'https://hvg.hu/rss'
  ],
  tech: [
    'https://www.playdome.hu/rss/playdome.xml',
    'https://news.google.com/rss/search?q=mesters%C3%A9ges+intelligencia+OR+technol%C3%B3gia&hl=hu&gl=HU&ceid=HU:hu',
    'https://www.muszaki-magazin.hu/feed/',
    'https://itbusiness.hu/feed/',
    'https://hwsw.hu/xml/latest_news_rss.xml',
    'https://qubit.hu/feed',
    'https://www.techaddikt.hu/feed/',
    'https://news.google.com/rss/search?q=tech&hl=hu&gl=HU&ceid=HU:hu'
  ],
  economy: [
    'https://www.portfolio.hu/rss/all.xml',
    'https://eduline.hu/rss',
    'https://www.penzcentrum.hu/rss/all.xml',
    'https://mfor.hu/rss',
    'https://news.google.com/rss/search?q=gazdas%C3%A1g+OR+forint+OR+t%C5%91zsde&hl=hu&gl=HU&ceid=HU:hu'
  ],
  culture: [
    'https://hetediksor.hu/feed/',
    'https://kultura.hu/rss',
    'https://artportal.hu/hirek/feed/',
    'https://fidelio.hu/rss/cikkek',
    'https://www.sorozatjunkie.hu/feed/',
    'https://hvg.hu/rss/kultura',
    'https://news.google.com/rss/search?q=kult%C3%BAra+OR+sz%C3%ADnh%C3%A1z+OR+film+OR+irodalom&hl=hu&gl=HU&ceid=HU:hu'
  ]
};

const STOP_WORDS = new Set([
  'a', 'az', 'és', 'hogy', 'is', 'egy', 'meg', 'el', 'fel', 'be', 'ki', 'le',
  'mint', 'szerint', 'már', 'még', 'lesz', 'volt', 'van', 'vannak', 'nem',
  'mit', 'miért', 'hogyan', 'ki', 'kik', 'mi', 'mik', 'ezt', 'azt', 'erre',
  'arra', 'után', 'előtt', 'alatt', 'felett', 'között', 'miatt', 'ellen',
  'új', 'újabb', 'nagy', 'első', 'második', 'magyar', 'magyarország', 'budapest',
  'videó', 'fotó', 'galéria', 'frissítve', 'élő', 'mutatjuk', 'így', 'itt', 'most'
]);

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  bdquo: '„', laquo: '«', raquo: '»', bull: '•', middot: '·',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ouml: 'ö', uuml: 'ü',
  odblac: 'ő', udblac: 'ű',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ouml: 'Ö', Uuml: 'Ü',
  Odblac: 'Ő', Udblac: 'Ű'
};

// Egyetlen menetben dekódol (a "&amp;lt;" így "&lt;" marad, nem lesz belőle "<").
function decodeEntities(s = '') {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ' ';
      try {
        return String.fromCodePoint(code);
      } catch {
        return ' ';
      }
    }
    const v = NAMED_ENTITIES[e];
    return v !== undefined ? v : m;
  });
}

// RSS-mezőből sima szöveg: CDATA vagy escape-elt HTML -> tagek ki -> maradék entitás.
// A kimenet sima szöveg, a megjelenítésnél a frontend escape-eli.
function plainText(raw = '') {
  let s = String(raw || '');
  if (/<!\[CDATA\[/.test(s)) {
    s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  } else {
    s = decodeEntities(s);
  }
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  return s.replace(/\s+/g, ' ').trim();
}

// Csak http(s) URL mehet tovább (javascript:, data: stb. nem).
function cleanUrl(u = '') {
  try {
    const x = new URL(String(u).trim());
    return /^https?:$/.test(x.protocol) ? x.href : '';
  } catch {
    return '';
  }
}

function cleanExcerpt(text = '') {
  const cutPatterns = [
    /sajnáljuk.{0,30}bannolt/i,
    /bannoltuk\s+a\s+profil/i,
    /nem\s+erősítetted\s+meg.{0,25}mail/i,
    /erősítetted\s+meg\s+az\s+e-?mail/i,
    /gyűjts\s+össze.{0,20}pontot/i,
    /pontot\s+a\s+funkció\s+használatához/i,
    /megerősítő\s+e-?mail/i
  ];

  let cleaned = String(text || '');
  for (const pat of cutPatterns) {
    const idx = cleaned.search(pat);
    if (idx !== -1) {
      cleaned = cleaned.slice(0, idx);
    }
  }

  return cleaned
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function isXPostItem(title = '', link = '') {
  const hasXMarker = /(?:^|\s)[\[(]X[\])](\s|$)/i.test(title);
  const isXDomain = /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\//i.test(link);
  return hasXMarker || isXDomain;
}

function isJunkFeedImage(url = '') {
  if (!url) return true;
  if (url.includes('googleusercontent.com/proxy')) return true;
  if (/\/app\/uploads\/\d{4}\/\d{2}\/k_/i.test(url)) return true;
  if (/icon|logo|avatar|sprite|pixel|tracking|banner|promo|sponsor|placeholder|blank/i.test(url)) return true;
  return false;
}

function extractTag(block, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escaped}[^>]*>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function extractLink(block) {
  const rawLink = cleanUrl(plainText(extractTag(block, 'link')));
  if (rawLink) return rawLink;

  // Atom: több <link> lehet; az "alternate" (vagy rel nélküli) kell.
  const linkTags = block.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const href = tag.match(/\bhref=["']([^"']+)["']/i);
    if (!href) continue;
    const rel = (tag.match(/\brel=["']([^"']+)["']/i) || [])[1];
    if (rel && rel.toLowerCase() !== 'alternate') continue;
    const u = cleanUrl(decodeEntities(href[1]));
    if (u) return u;
  }

  return cleanUrl(plainText(extractTag(block, 'guid')));
}

function extractImage(block) {
  // 1) media:content / thumbnail / enclosure – az attribútumot egyenként dekódoljuk.
  const mediaMatches = [...block.matchAll(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/gi)];
  for (const m of mediaMatches) {
    const u = cleanUrl(decodeEntities(m[1]));
    if (u && !isJunkFeedImage(u)) return u;
  }

  // 2) <img> a leírás-mezőkben (escape-elt HTML-ben is: &lt;img ...).
  for (const tag of ['description', 'content:encoded', 'summary', 'content']) {
    const part = extractTag(block, tag);
    if (!part) continue;
    const hay = /&lt;img/i.test(part) ? decodeEntities(part) : part;
    for (const m of hay.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
      const u = cleanUrl(decodeEntities(m[1]));
      if (u && !isJunkFeedImage(u)) return u;
    }
  }

  return '';
}

function parseRss(xml) {
  const items = [];
  const itemRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    let rawTitle = plainText(extractTag(block, 'title'));
    let source = plainText(extractTag(block, 'source'));
    const link = extractLink(block);
    const pubDate = plainText(extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated'));
    const rawDesc =
      extractTag(block, 'description') ||
      extractTag(block, 'content:encoded') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const description = plainText(rawDesc);
    const image = extractImage(block);

    // A "Cím - Lapnév" forma csak a Google Hírekre jellemző; máshol a kötőjel a cím része.
    if (!source && link.startsWith('https://news.google.com/') && rawTitle.includes(' - ')) {
      const parts = rawTitle.split(' - ');
      source = parts.pop();
      rawTitle = parts.join(' - ');
    } else if (source && rawTitle.endsWith(` - ${source}`)) {
      rawTitle = rawTitle.slice(0, -(source.length + 3));
    }

    if (isXPostItem(rawTitle, link)) {
      continue;
    }

    if (rawTitle && link) {
      let fallbackSource = 'Hírek';
      try {
        fallbackSource = new URL(link).hostname.replace(/^www\./, '');
      } catch {}

      items.push({
        title: rawTitle,
        source: source || fallbackSource,
        link,
        pubDate,
        excerpt: cleanExcerpt(description),
        image
      });
    }
  }
  return items;
}

function extractTokens(title) {
  const words = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return new Set(words);
}

function areSimilarStories(tokensA, timeA, tokensB, timeB) {
  if (!tokensA.size || !tokensB.size) return false;

  if (timeA && timeB && Math.abs(timeA - timeB) > 48 * 3600 * 1000) {
    return false;
  }

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }

  if (overlap < 2) return false;
  const minSize = Math.min(tokensA.size, tokensB.size);
  const overlapRatio = overlap / minSize;

  return overlap >= 3 || (overlap >= 2 && overlapRatio >= 0.45);
}

function clusterStories(items) {
  const clusters = [];

  for (const item of items) {
    const tokens = extractTokens(item.title);
    const ts = item.pubDate ? new Date(item.pubDate).getTime() : 0;
    const normSource = (item.source || '').toLowerCase().trim();

    let matchedCluster = null;
    for (const c of clusters) {
      if (areSimilarStories(tokens, ts, c.tokens, c.latestTs)) {
        matchedCluster = c;
        break;
      }
    }

    if (!matchedCluster) {
      clusters.push({
        tokens,
        latestTs: ts,
        articles: [item]
      });
    } else {
      const alreadyHasSource = matchedCluster.articles.some(
        (a) => (a.source || '').toLowerCase().trim() === normSource
      );
      if (!alreadyHasSource) {
        matchedCluster.articles.push(item);
        if (ts > matchedCluster.latestTs) matchedCluster.latestTs = ts;
      }
    }
  }

  const grouped = clusters.map((c) => {
    const sorted = [...c.articles].sort((a, b) => {
      const timeDiff = new Date(b.pubDate || 0) - new Date(a.pubDate || 0);
      if (Math.abs(timeDiff) > 3600 * 1000) return timeDiff;
      return Number(Boolean(b.image)) - Number(Boolean(a.image));
    });

    const lead = sorted[0];
    const related = sorted.slice(1).map((r) => ({
      title: r.title,
      source: r.source,
      link: r.link,
      pubDate: r.pubDate,
      excerpt: r.excerpt,
      image: r.image
    }));

    return {
      ...lead,
      related,
      _sortTs: c.latestTs || new Date(lead.pubDate || 0).getTime()
    };
  });

  grouped.sort((a, b) => b._sortTs - a._sortTs);
  return grouped.map(({ _sortTs, ...rest }) => rest);
}

// Forrás-rotáció: a friss sorrendből mohón választunk, de büntetjük azt a lapot,
// amelyik az utolsó néhány helyen már szerepelt. A büntetés "helyekben" értendő.
const DIVERSITY_LOOKBACK = 5; // ennyi előző kártyát nézünk
const REPEAT_PENALTY = 4;     // minden korábbi előfordulásért
const ADJACENT_PENALTY = 8;   // ha közvetlenül az előző is ez a lap volt
const MAX_JUMP = 15;          // ennél hátrébbról nem hozunk előre (ne kerüljön fel régi hír)

function sourceKey(item) {
  return (item.source || '').toLowerCase().trim().replace(/^www\./, '').replace(/\.(hu|com)$/, '');
}

function diversifySources(items) {
  const pool = [...items];
  const out = [];
  while (pool.length) {
    const recent = out.slice(-DIVERSITY_LOOKBACK).map(sourceKey);
    let best = 0;
    let bestScore = Infinity;
    for (let i = 0; i < Math.min(pool.length, MAX_JUMP); i++) {
      const key = sourceKey(pool[i]);
      const score = i
        + REPEAT_PENALTY * recent.filter((s) => s === key).length
        + (recent[recent.length - 1] === key ? ADJACENT_PENALTY : 0);
      if (score < bestScore) {
        best = i;
        bestScore = score;
      }
    }
    out.push(pool.splice(best, 1)[0]);
  }
  return out;
}

// A Google Hírek a Cloudflare felől lassabban válaszol, ezért több időt kap.
function timeoutFor(feedUrl) {
  return feedUrl.startsWith('https://news.google.com/') ? 8000 : 4500;
}

async function fetchWithTimeout(feedUrl, timeoutMs = timeoutFor(feedUrl)) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(feedUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CleanReader/1.7)',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*'
      }
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseRss(text);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

const FRESH_MIN_AGE_MS = 30 * 1000;
const RAW_TTL_S = 600;
const MAX_RESULT_CLUSTERS = 40;

function jsonResponse(obj, headers = {}) {
  return new Response(JSON.stringify(obj), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

// Egy rovat összes feedjének lekérése, összefésülése, deduplikálása (időrendben, csoportosítás nélkül).
async function fetchCategoryRaw(cat) {
  const results = await Promise.allSettled(FEEDS[cat].map((feedUrl) => fetchWithTimeout(feedUrl)));

  const seenUrls = new Set();
  const seenTitles = new Set();
  const merged = [];
  merged.feedOf = new Map(); // link -> melyik feedből jött

  for (const [feed, r] of results.entries()) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const titleKey = item.title.toLowerCase().slice(0, 65);
      if (seenUrls.has(item.link) || seenTitles.has(titleKey)) continue;
      seenUrls.add(item.link);
      seenTitles.add(titleKey);
      merged.push(item);
      merged.feedOf.set(item.link, feed);
    }
  }

  merged.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  return merged;
}

function rawCacheKey(origin, cat) {
  return new Request(`${origin}/api/feed?cat=${encodeURIComponent(cat)}&raw=1&v=raw2`, { method: 'GET' });
}

// allowEmpty: sikertelen rovatot is eltárolunk rövid időre, hogy a keresés ne próbálkozzon vele újra és újra.
function storeRaw(context, cache, origin, cat, items, allowEmpty = false) {
  if (!items.length && !allowEmpty) return;
  const ttl = items.length ? RAW_TTL_S : 60;
  const resp = jsonResponse({ items: items.slice(0, 200) }, { 'Cache-Control': `public, max-age=${ttl}` });
  context.waitUntil(cache.put(rawCacheKey(origin, cat), resp));
}

/* ------------------------------------------------------------------ */
/* Keresés                                                            */
/* ------------------------------------------------------------------ */

// Kisbetű + ékezetmentesítés (ő/ű is): "Orbánnak" -> "orbannak".
function normSearch(str = '') {
  return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// "idézőjeles kifejezés" + sima szavak; minden szónak/kifejezésnek szerepelnie kell (ÉS).
function parseQuery(q) {
  const phrases = [];
  const rest = q.replace(/"([^"]{2,60})"/g, (m, ph) => {
    const n = normSearch(ph).replace(/\s+/g, ' ').trim();
    if (n) phrases.push(n);
    return ' ';
  });
  const tokens = normSearch(rest)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2)
    .slice(0, 6);
  return { tokens, phrases: phrases.slice(0, 3) };
}

// 2 = címtalálat, 1 = kivonat/forrás találat, 0 = nincs találat.
function matchScore(item, pq) {
  const title = normSearch(item.title);
  const ok = (h) => pq.tokens.every((t) => h.includes(t)) && pq.phrases.every((ph) => h.includes(ph));
  if (ok(title)) return 2;
  const hay = `${title} ${normSearch(item.excerpt)} ${normSearch(item.source)}`;
  return ok(hay) ? 1 : 0;
}

async function getWebResults(context, cache, origin, q, force) {
  const key = new Request(`${origin}/api/feed?q=${encodeURIComponent(q.toLowerCase())}&web=1&v=web1`, { method: 'GET' });
  const cached = await cache.match(key);
  if (cached) {
    const at = Number(cached.headers.get('X-Cached-At') || 0);
    if (!force || Date.now() - at < FRESH_MIN_AGE_MS) {
      try {
        return (await cached.json()).items || [];
      } catch {}
    }
  }

  const gUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=hu&gl=HU&ceid=HU:hu`;
  const items = (await fetchWithTimeout(gUrl, 4500)).slice(0, 40);
  if (items.length) {
    context.waitUntil(
      cache.put(key, jsonResponse({ items }, { 'Cache-Control': 'public, max-age=600', 'X-Cached-At': String(Date.now()) }))
    );
  }
  return items;
}

async function handleSearch(context, rawQuery, force) {
  const q = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 80);
  const pq = parseQuery(q);
  if (!pq.tokens.length && !pq.phrases.length) {
    return jsonResponse({ items: [], query: q, partial: false }, { 'Cache-Control': 'no-store' });
  }

  const origin = new URL(context.request.url).origin;
  const cache = caches.default;
  const cats = Object.keys(FEEDS);

  // 1) A rovatonként már gyorsítótárazott nyers tételek. Cache-hiányból legfeljebb EGY rovatot
  //    töltünk be kérésenként (CPU-/kérésszám-limit miatt); a többit a normál betöltés tölti fel.
  const rawLists = [];
  const missing = [];
  for (const cat of cats) {
    const hit = await cache.match(rawCacheKey(origin, cat));
    if (hit) {
      try {
        rawLists.push((await hit.json()).items || []);
        continue;
      } catch {}
    }
    missing.push(cat);
  }
  // 2) Google Hírek keresés (szélesebb lefedettség) – a hiányzó rovat betöltésével párhuzamosan.
  const webPromise = getWebResults(context, cache, origin, q, force);

  if (missing.length) {
    const cat = missing.shift();
    const items = await fetchCategoryRaw(cat);
    storeRaw(context, cache, origin, cat, items, true);
    rawLists.push(items);
  }

  const web = await webPromise;

  const seen = new Set();
  const merged = [];
  const scoreOf = new Map();
  const add = (item, score) => {
    const tk = item.title.toLowerCase().slice(0, 65);
    if (seen.has(item.link) || seen.has('t:' + tk)) return;
    seen.add(item.link);
    seen.add('t:' + tk);
    scoreOf.set(item.link, score);
    merged.push(item);
  };

  for (const list of rawLists) {
    for (const item of list) {
      const sc = matchScore(item, pq);
      if (sc) add(item, sc);
    }
  }
  for (const item of web) add(item, matchScore(item, pq));

  merged.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  const clusters = clusterStories(merged);

  const rank = (c) => {
    let best = scoreOf.get(c.link) || 0;
    for (const r of c.related || []) best = Math.max(best, scoreOf.get(r.link) || 0);
    return best;
  };
  const ranked = clusters
    .map((c, i) => ({ c, i, r: rank(c) }))
    .sort((a, b) => b.r - a.r || a.i - b.i)
    .slice(0, MAX_RESULT_CLUSTERS)
    .map((x) => x.c);

  return jsonResponse(
    { items: ranked, query: q, partial: missing.length > 0 },
    { 'Cache-Control': 'no-store' }
  );
}

/* ------------------------------------------------------------------ */

// Minden feednek fenntartunk néhány helyet, különben a sűrűn publikáló lapok mindent kiszorítanak.
const FINAL_COUNT = 35;
const MIN_PER_FEED = 3;
const RESERVED_MAX_AGE_MS = 48 * 3600 * 1000;

function pickFinal(clustered, feedOf) {
  const list = diversifySources(clustered);
  const top = list.slice(0, FINAL_COUNT);
  const rest = list.slice(FINAL_COUNT);
  const has = (c, feed) => [c, ...(c.related || [])].some((a) => feedOf.get(a.link) === feed);
  const reserved = [];

  for (const feed of new Set(feedOf.values())) {
    let missing = MIN_PER_FEED - [...top, ...reserved].filter((c) => has(c, feed)).length;
    for (let i = 0; i < rest.length && missing > 0; i++) {
      const age = Date.now() - new Date(rest[i].pubDate || 0).getTime();
      if (!has(rest[i], feed) || age > RESERVED_MAX_AGE_MS) continue;
      reserved.push(...rest.splice(i--, 1));
      missing--;
    }
  }

  // A fenntartott cikkek a lista elejétől elosztva kerülnek be, nem a végére.
  const out = top.slice(0, FINAL_COUNT - reserved.length);
  reserved.forEach((c, i) => out.splice(Math.min(3 + i * 4, out.length), 0, c));
  return out;
}

// Ideiglenes diagnosztika: /api/feed?debug=1&cat=top
async function debugFeeds(cat) {
  const results = await Promise.all(FEEDS[cat].map(async (url) => {
    const started = Date.now();
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutFor(url)),
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CleanReader/1.7)',
          'Accept': 'application/rss+xml, application/xml, text/xml, */*'
        }
      });
      const text = await res.text();
      return { url, status: res.status, type: res.headers.get('Content-Type'), ms: Date.now() - started, rawItem: (text.match(/<(?:item|entry)\b[\s\S]{0,900}/i) || [''])[0], start: text.slice(0, 120), items: res.ok ? parseRss(text) : [] };
    } catch (err) {
      return { url, error: String(err), ms: Date.now() - started, items: [] };
    }
  }));

  const merged = results.flatMap((r) => r.items)
    .sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  const feedOf = new Map(results.flatMap((r, feed) => r.items.map((i) => [i.link, feed])));
  const list = pickFinal(clusterStories(merged), feedOf);

  return results.map(({ items, ...info }) => {
    const links = new Set(items.map((i) => i.link));
    const positions = [];
    list.forEach((c, i) => {
      if ([c, ...(c.related || [])].some((a) => links.has(a.link))) positions.push(i + 1);
    });
    return {
      ...info,
      count: items.length,
      sample: items[0] && { title: items[0].title, source: items[0].source, pubDate: items[0].pubDate },
      inFirst35: positions.filter((p) => p <= 35).length,
      firstPosition: positions[0] || null
    };
  });
}

export async function onRequestGet(context) {
  // Csak a saját oldalunk hívhassa böngészőből.
  const site = context.request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return new Response('Tiltott', { status: 403 });
  }

  const url = new URL(context.request.url);
  const forceRefresh = url.searchParams.get('fresh') === '1';

  const query = (url.searchParams.get('q') || '').trim();
  if (query) return handleSearch(context, query, forceRefresh);

  const cat = Object.prototype.hasOwnProperty.call(FEEDS, url.searchParams.get('cat') || '')
    ? url.searchParams.get('cat')
    : 'top';

  if (url.searchParams.get('debug') === '1') {
    return jsonResponse({ cat, feeds: await debugFeeds(cat) }, { 'Cache-Control': 'no-store' });
  }

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/feed?cat=${encodeURIComponent(cat)}&v=cluster13`, { method: 'GET' });

  const cachedResponse = await cache.match(cacheKey);
  if (cachedResponse) {
    // A "fresh" kérés is csak 30 mp-nél régebbi cache-t kerülhet meg,
    // így nem lehet vele a külső feedeket pörgetni.
    const cachedAt = Number(cachedResponse.headers.get('X-Cached-At') || 0);
    if (!forceRefresh || Date.now() - cachedAt < FRESH_MIN_AGE_MS) {
      return cachedResponse;
    }
  }

  const rawMerged = await fetchCategoryRaw(cat);
  const clustered = clusterStories(rawMerged);
  const finalItems = pickFinal(clustered, rawMerged.feedOf);

  const response = jsonResponse(
    { items: finalItems },
    {
      'Cache-Control': finalItems.length > 0 ? 'public, max-age=300, s-maxage=300' : 'no-store',
      'X-Cached-At': String(Date.now())
    }
  );

  if (finalItems.length > 0) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
    storeRaw(context, cache, url.origin, cat, rawMerged);
  }
  return response;
}

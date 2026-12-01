const FEEDS = {
  top: [
    'https://news.google.com/rss?hl=hu&gl=HU&ceid=HU:hu',
    'https://telex.hu/rss',
    'https://24.hu/feed/',
    'https://444.hu/feed',
    'https://hvg.hu/rss'
  ],
  tech: [
    'https://www.playdome.hu/rss/playdome.xml',
    'https://news.google.com/rss/search?q=mesters%C3%A9ges+intelligencia+OR+technol%C3%B3gia&hl=hu&gl=HU&ceid=HU:hu',
    'https://hwsw.hu/xml/latest_news_rss.xml',
    'https://qubit.hu/feed',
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

    if (!source && rawTitle.includes(' - ')) {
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

async function fetchWithTimeout(feedUrl, timeoutMs = 4500) {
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

export async function onRequestGet(context) {
  // Csak a saját oldalunk hívhassa böngészőből.
  const site = context.request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return new Response('Tiltott', { status: 403 });
  }

  const url = new URL(context.request.url);
  const cat = Object.prototype.hasOwnProperty.call(FEEDS, url.searchParams.get('cat') || '')
    ? url.searchParams.get('cat')
    : 'top';
  const forceRefresh = url.searchParams.get('fresh') === '1';

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/feed?cat=${encodeURIComponent(cat)}&v=cluster6`, { method: 'GET' });

  const cachedResponse = await cache.match(cacheKey);
  if (cachedResponse) {
    // A "fresh" kérés is csak 30 mp-nél régebbi cache-t kerülhet meg,
    // így nem lehet vele a külső feedeket pörgetni.
    const cachedAt = Number(cachedResponse.headers.get('X-Cached-At') || 0);
    if (!forceRefresh || Date.now() - cachedAt < FRESH_MIN_AGE_MS) {
      return cachedResponse;
    }
  }

  const urls = FEEDS[cat];
  const results = await Promise.allSettled(
    urls.map((feedUrl) => fetchWithTimeout(feedUrl, 4500))
  );

  const seenUrls = new Set();
  const seenTitles = new Set();
  const rawMerged = [];

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const titleKey = item.title.toLowerCase().slice(0, 65);
      if (seenUrls.has(item.link) || seenTitles.has(titleKey)) continue;
      seenUrls.add(item.link);
      seenTitles.add(titleKey);
      rawMerged.push(item);
    }
  }

  rawMerged.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  const clustered = clusterStories(rawMerged);
  const finalItems = clustered.slice(0, 35);

  const response = new Response(JSON.stringify({ items: finalItems }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': finalItems.length > 0 ? 'public, max-age=300, s-maxage=300' : 'no-store',
      'X-Cached-At': String(Date.now())
    }
  });

  if (finalItems.length > 0) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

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

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
  const rawLink = decodeEntities(extractTag(block, 'link'));
  if (rawLink && /^https?:\/\//i.test(rawLink)) return rawLink;

  const attrLink = block.match(/<link[^>]+href=["']([^"']+)["']/i);
  if (attrLink && attrLink[1]) return decodeEntities(attrLink[1]);

  const guid = decodeEntities(extractTag(block, 'guid'));
  if (guid && /^https?:\/\//i.test(guid)) return guid;

  return '';
}

function extractImage(block) {
  const mediaMatches = [...block.matchAll(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/gi)];
  for (const m of mediaMatches) {
    const u = decodeEntities(m[1]);
    if (!isJunkFeedImage(u)) return u;
  }

  const imgMatches = [...block.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)];
  for (const m of imgMatches) {
    const u = decodeEntities(m[1]);
    if (!isJunkFeedImage(u)) return u;
  }

  return '';
}

function parseRss(xml) {
  const items = [];
  const itemRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    let rawTitle = decodeEntities(extractTag(block, 'title'));
    let source = decodeEntities(extractTag(block, 'source'));
    const link = extractLink(block);
    const pubDate = extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated');
    const rawDesc =
      extractTag(block, 'description') ||
      extractTag(block, 'content:encoded') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const description = decodeEntities(rawDesc);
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
        for (const t of tokens) matchedCluster.tokens.add(t);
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
        'User-Agent': 'Mozilla/5.0 (compatible; CleanReader/1.6)',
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

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const cat = url.searchParams.get('cat') || 'top';
  const forceRefresh = url.searchParams.get('fresh') === '1';

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/feed?cat=${encodeURIComponent(cat)}&v=cluster5`, { method: 'GET' });

  if (!forceRefresh) {
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      return cachedResponse;
    }
  }

  const urls = FEEDS[cat] || FEEDS.top;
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
      'Cache-Control': finalItems.length > 0 ? 'public, max-age=300, s-maxage=300' : 'no-store'
    }
  });

  if (finalItems.length > 0) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}
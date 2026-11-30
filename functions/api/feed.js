const FEEDS = {
  top: [
    'https://news.google.com/rss?hl=hu&gl=HU&ceid=HU:hu',
    'https://telex.hu/rss',
    'https://24.hu/feed/',
    'https://444.hu/feed',
    'https://telex.hu/rss/archivum?filters=%7B%22parentId%22%3A%5B%22null%22%5D%7D&perPage=10',
    'https://hvg.hu/rss'
  ],
  tech: [
    'https://www.playdome.hu/rss/playdome.xml',
    'https://telex.hu/rss/archivum?filters=%7B%22superTagSlugs%22%3A%5B%22techtud%22%5D%2C%22parentId%22%3A%5B%22null%22%5D%7D&perPage=10',
    'https://news.google.com/rss/search?q=mesterséges+intelligencia+OR+technológia&hl=hu&gl=HU&ceid=HU:hu',
    'https://hwsw.hu/xml/latest_news_rss.xml',
    'https://qubit.hu/feed',
    'https://news.google.com/rss/search?q=tech&hl=hu&gl=HU&ceid=HU:hu'
  ],
  economy: [
    'https://www.portfolio.hu/rss/all.xml',
    'https://eduline.hu/rss',
    'https://www.penzcentrum.hu/rss/all.xml',
    'https://mfor.hu/rss',
    'https://news.google.com/rss/search?q=site:penzcentrum.hu&hl=hu&gl=HU&ceid=HU:hu',
    'https://news.google.com/rss/search?q=site:mfor.hu&hl=hu&gl=HU&ceid=HU:hu',
    'https://news.google.com/rss/search?q=gazdaság+OR+forint+OR+tőzsde&hl=hu&gl=HU&ceid=HU:hu'
  ],
  culture: [
    'https://hetediksor.hu/feed/',
    'https://www.sorozatjunkie.hu/feed/',
    'https://news.google.com/rss/search?q=site:hetediksor.hu&hl=hu&gl=HU&ceid=HU:hu',
    'https://news.google.com/rss/search?q=kultúra+OR+színház+OR+film+OR+irodalom+OR+kiállítás&hl=hu&gl=HU&ceid=HU:hu',
    'https://telex.hu/rss/archivum?filters=%7B%22superTagSlugs%22%3A%5B%22eletmod%22%5D%2C%22parentId%22%3A%5B%22null%22%5D%7D&perPage=10',
    'https://hvg.hu/rss/kultura'
  ]
};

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

function extractTag(block, tag) {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function extractImage(block) {
  const mediaMatch = block.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/i);
  if (mediaMatch) return mediaMatch[1];

  const imgMatch = block.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch && !imgMatch[1].includes('googleusercontent.com/proxy')) return imgMatch[1];

  return '';
}

function parseRss(xml) {
  const items = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    let rawTitle = decodeEntities(extractTag(block, 'title'));
    let source = decodeEntities(extractTag(block, 'source'));
    const link = decodeEntities(extractTag(block, 'link'));
    const pubDate = extractTag(block, 'pubDate');
    const description = decodeEntities(extractTag(block, 'description'));
    const image = extractImage(block);

    if (!source && rawTitle.includes(' - ')) {
      const parts = rawTitle.split(' - ');
      source = parts.pop();
      rawTitle = parts.join(' - ');
    } else if (source && rawTitle.endsWith(` - ${source}`)) {
      rawTitle = rawTitle.slice(0, -(source.length + 3));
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
        excerpt: description.slice(0, 240),
        image
      });
    }
  }
  return items;
}

async function fetchWithTimeout(feedUrl, timeoutMs = 2800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(feedUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CleanReader/1.1)' }
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRss(xml);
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
  const cacheKey = new Request(`${url.origin}/api/feed?cat=${encodeURIComponent(cat)}`, { method: 'GET' });

  if (!forceRefresh) {
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      return cachedResponse;
    }
  }

  const urls = FEEDS[cat] || FEEDS.top;
  const results = await Promise.allSettled(
    urls.map((feedUrl) => fetchWithTimeout(feedUrl, 2800))
  );

  const seen = new Set();
  const merged = [];

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const key = item.title.toLowerCase().slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }

  merged.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));

  const response = new Response(JSON.stringify({ items: merged.slice(0, 40) }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300'
    }
  });

  context.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

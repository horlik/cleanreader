function cleanText(html) {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNoiseParagraph(text) {
  return /cookie|süti|adatvédelmi|feliratkozás|hírlevél|sajnáljuk,\s*de\s*bannoltuk|bannoltuk\s+a\s+profilodat|nem\s+erősítetted\s+meg\s+az\s+e-?mail|gyűjts\s+össze\s+\d+\s+pontot|pontot\s+a\s+funkció\s+használatához|megerősítő\s+e-?mail\s+újraküldése/i.test(
    text
  );
}

function resolveUrl(src, baseUrl) {
  try {
    return new URL(src, baseUrl).href;
  } catch {
    return '';
  }
}

function extractArticleImages(scopeHtml, baseUrl, heroUrl = '') {
  const imgRegex = /<img\b[^>]*>/gi;
  const images = [];
  const seen = new Set();

  const normalizedHero = heroUrl ? resolveUrl(heroUrl, baseUrl) : '';
  if (normalizedHero) seen.add(normalizedHero);

  let match;
  while ((match = imgRegex.exec(scopeHtml)) !== null) {
    const tag = match[0];

    // Gyakori lazy-load attribútumok támogatása
    const rawSrcMatch =
      tag.match(/\bdata-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
      tag.match(/\bsrc=["']([^"']+)["']/i);

    if (!rawSrcMatch) continue;
    const resolved = resolveUrl(rawSrcMatch[1].trim(), baseUrl);
    if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
    if (seen.has(resolved)) continue;

    // Kicsi vagy tipikusan nem cikkfotó képek kiszűrése
    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
    const w = widthMatch ? Number(widthMatch[1]) : 0;
    const h = heightMatch ? Number(heightMatch[1]) : 0;
    if ((w > 0 && w < 220) || (h > 0 && h < 140)) continue;

    if (
      /icon|logo|avatar|emoji|sprite|pixel|tracking|doubleclick|googlesyndication|adserver|banner|svg|1x1/i.test(
        resolved
      )
    ) {
      continue;
    }

    seen.add(resolved);
    images.push(resolved);

    if (images.length >= 6) break;
  }

  return images;
}

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const targetUrl = reqUrl.searchParams.get('url');
  const heroUrl = reqUrl.searchParams.get('hero') || '';

  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'Hiányzó URL' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const cache = caches.default;
  const cacheKey = new Request(
    `${reqUrl.origin}/api/reader?url=${encodeURIComponent(targetUrl)}&hero=${encodeURIComponent(heroUrl)}&v=img1`,
    { method: 'GET' }
  );
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'Accept-Language': 'hu-HU,hu;q=0.9,en;q=0.8'
      }
    });

    const finalUrl = res.url;
    let html = await res.text();

    html = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<nav[\s\S]*?<\/nav>/gi, '')
      .replace(/<header[\s\S]*?<\/header>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '')
      .replace(/<aside[\s\S]*?<\/aside>/gi, '');

    const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
    const scope = articleMatch ? articleMatch[1] : html;

    const images = extractArticleImages(scope, finalUrl, heroUrl);

    const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    const paragraphs = [];
    let m;

    while ((m = pRegex.exec(scope)) !== null) {
      const text = cleanText(m[1]);
      if (text.length >= 45 && !isNoiseParagraph(text)) {
        paragraphs.push(text);
      }
    }

    const response = new Response(JSON.stringify({ finalUrl, paragraphs, images }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800'
      }
    });

    if (paragraphs.length > 0 || images.length > 0) {
      context.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return response;
  } catch {
    return new Response(JSON.stringify({ finalUrl: targetUrl, paragraphs: [], images: [] }), {
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  } finally {
    clearTimeout(timer);
  }
}
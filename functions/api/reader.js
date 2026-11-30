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

function stripNoisyBlocks(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<template[\s\S]*?<\/template>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<header[\s\S]*?<\/header>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<aside[\s\S]*?<\/aside>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    // Gyakori kapcsolódó / ajánló blokkok eltávolítása class/id alapján
    .replace(/<(?:section|div|ul)\b[^>]*(?:class|id)=["'][^"']*(?:related|recommend|ajanlo|kapcsolodo|more-news|tovabbi-cikk|hirdetes|reklam|promo|sponsor|newsletter|hirlevel)[^"']*["'][\s\S]*?<\/(?:section|div|ul)>/gi, '');
}

function isHiddenTag(tag = '', beforeSnippet = '') {
  if (
    /\bhidden\b/i.test(tag) ||
    /\baria-hidden=["']true["']/i.test(tag) ||
    /style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)/i.test(tag)
  ) {
    return true;
  }

  const lastOpenTagMatch = beforeSnippet.match(/<([a-z0-9-]+)\b[^>]*>\s*$/i);
  if (lastOpenTagMatch) {
    const parentTag = lastOpenTagMatch[0];
    if (
      /\bhidden\b/i.test(parentTag) ||
      /\baria-hidden=["']true["']/i.test(parentTag) ||
      /style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)/i.test(parentTag)
    ) {
      return true;
    }
  }

  return false;
}

function getBaseImageKey(urlStr = '') {
  try {
    const u = new URL(urlStr);
    // WordPress / hírportál méret- és crop-utótagok egységesítése (pl. -1024x576, -scaled, -e179...)
    const cleanPath = u.pathname
      .replace(/\/app\/uploads\/(\d{4}\/\d{2}\/)k_/i, '/app/uploads/$1')
      .replace(/-(?:\d{2,4}x\d{2,4}|scaled|e\d{10,})(?=\.[a-z0-9]+$)/i, '');
    return `${u.hostname.replace(/^www\./, '')}${cleanPath}`;
  } catch {
    return urlStr;
  }
}

function extractArticleImages(scopeHtml, baseUrl, heroUrl = '') {
  const imgRegex = /<img\b[^>]*>/gi;
  const images = [];
  const seenExact = new Set();
  const seenBaseKeys = new Set();

  if (heroUrl) {
    const resolvedHero = resolveUrl(heroUrl, baseUrl);
    if (resolvedHero) {
      seenExact.add(resolvedHero);
      seenBaseKeys.add(getBaseImageKey(resolvedHero));
    }
  }

  const junkUrlRegex =
    /icon|logo|avatar|author|szerzo|emoji|sprite|pixel|tracking|doubleclick|googlesyndication|adserver|banner|promo|sponsor|partner|related|ajanlo|kapcsolodo|reklam|hirdetes|svg|1x1|placeholder|blank|default[-_]?img|no[-_]?image|\/app\/uploads\/\d{4}\/\d{2}\/k_/i;

  const junkContextRegex =
    /hirdetés|reklám|szponzorált|promóció|ajánló|kapcsolódó|ez is érdekelhet|további cikkek|legfrissebb|kövesd a telexet|hírlevél|cookie|süti/i;

  let match;
  while ((match = imgRegex.exec(scopeHtml)) !== null) {
    const tag = match[0];
    const pos = match.index;
    const rawBefore = scopeHtml.slice(Math.max(0, pos - 260), pos);

    if (isHiddenTag(tag, rawBefore)) continue;

    const rawSrcMatch =
      tag.match(/\bdata-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-original=["']([^"']+)["']/i) ||
      tag.match(/\bsrc=["']([^"']+)["']/i);

    if (!rawSrcMatch) continue;
    const resolved = resolveUrl(rawSrcMatch[1].trim(), baseUrl);
    if (!resolved || !/^https?:\/\//i.test(resolved)) continue;
    if (seenExact.has(resolved)) continue;
    if (junkUrlRegex.test(resolved)) continue;

    const baseKey = getBaseImageKey(resolved);
    if (seenBaseKeys.has(baseKey)) continue;

    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
    const w = widthMatch ? Number(widthMatch[1]) : 0;
    const h = heightMatch ? Number(heightMatch[1]) : 0;
    if ((w > 0 && w < 260) || (h > 0 && h < 150)) continue;
    if (w > 0 && h > 0) {
      const ratio = w / h;
      if (ratio > 2.8 || ratio < 0.45) continue;
    }

    const beforeSnippet = cleanText(rawBefore);
    const afterSnippet = cleanText(scopeHtml.slice(pos + tag.length, pos + tag.length + 220));
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    const altText = altMatch ? cleanText(altMatch[1]) : '';

    if (
      junkContextRegex.test(tag) ||
      junkContextRegex.test(altText) ||
      junkContextRegex.test(beforeSnippet.slice(-80)) ||
      junkContextRegex.test(afterSnippet.slice(0, 120))
    ) {
      continue;
    }

    seenExact.add(resolved);
    seenBaseKeys.add(baseKey);
    images.push(resolved);

    if (images.length >= 3) break;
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
    `${reqUrl.origin}/api/reader?url=${encodeURIComponent(targetUrl)}&hero=${encodeURIComponent(heroUrl)}&v=img4`,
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
    html = stripNoisyBlocks(html);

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

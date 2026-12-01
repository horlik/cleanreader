/* CleanReader – cikk-kinyerő (Cloudflare Pages Function)
 *
 * Kimenet: { finalUrl, ogImage, blocks }
 *   blocks: dokumentum-sorrendű lista
 *     { t: 'p' | 'h' | 'q' | 'li', text }
 *     { t: 'img', src, caption }
 * A szövegek sima szövegek (nem HTML) – a megjelenítésnél escape-elni kell.
 */

const MAX_HTML_BYTES = 900_000;
const MAX_BLOCKS = 160;
const MAX_IMAGES = 6;
const FETCH_TIMEOUT_MS = 6000;

/* ------------------------------------------------------------------ */
/* Entitások                                                          */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  bdquo: '„', laquo: '«', raquo: '»', bull: '•', middot: '·', copy: '©', reg: '®', deg: '°',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ouml: 'ö', uuml: 'ü',
  odblac: 'ő', udblac: 'ű',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ouml: 'Ö', Uuml: 'Ü',
  Odblac: 'Ő', Udblac: 'Ű'
};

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

/* ------------------------------------------------------------------ */
/* Minimális HTML-parser (fa)                                         */
/* ------------------------------------------------------------------ */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

const INLINE_TAGS = new Set([
  'a', 'span', 'strong', 'b', 'em', 'i', 'u', 'small', 'sup', 'sub', 'mark', 'abbr', 'time',
  'code', 's', 'cite', 'q', 'font', 'bdi', 'wbr'
]);

const MAX_DEPTH = 120;

function parseAttrs(s) {
  const attrs = Object.create(null);
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const k = m[1].toLowerCase();
    if (!(k in attrs)) attrs[k] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function parseHtml(html) {
  const root = { tag: '#root', attrs: Object.create(null), children: [], parent: null, depth: 0 };
  let cur = root;

  const tokenRe =
    /<!--[\s\S]*?-->|<![^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/g;
  let m;
  let guard = 0;

  while ((m = tokenRe.exec(html)) !== null) {
    if (++guard > 250000) break;

    if (m[4] !== undefined) {
      cur.children.push({ text: m[4] });
      continue;
    }
    if (m[2] === undefined) continue;

    const tag = m[2].toLowerCase();

    if (m[1] === '/') {
      let n = cur;
      while (n && n !== root && n.tag !== tag) n = n.parent;
      if (n && n !== root) cur = n.parent;
      continue;
    }

    if ((tag === 'p' && cur.tag === 'p') || (tag === 'li' && cur.tag === 'li')) {
      cur = cur.parent;
    }

    const node = {
      tag,
      attrs: parseAttrs(m[3]),
      children: [],
      parent: cur,
      depth: cur.depth + 1
    };
    cur.children.push(node);

    const selfClosing = /\/\s*$/.test(m[3]);
    if (VOID_TAGS.has(tag) || selfClosing) continue;
    if (node.depth > MAX_DEPTH) continue;
    cur = node;
  }

  return root;
}

function findFirst(node, tag) {
  if (node.tag === tag) return node;
  for (const c of node.children || []) {
    const f = findFirst(c, tag);
    if (f) return f;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Zajos elemek jelölése                                              */
/* ------------------------------------------------------------------ */

const NOISE_TAGS = new Set([
  'nav', 'footer', 'aside', 'form', 'button', 'select', 'dialog', 'menu',
  'audio', 'video', 'canvas', 'map', 'object', 'embed'
]);

const NOISE_ROLES = new Set(['navigation', 'banner', 'complementary', 'contentinfo', 'search', 'dialog']);

const NOISE_CLASS_PARTS = new Set([
  'related', 'recommended', 'recommendation', 'recommendations', 'ajanlo', 'ajanlok', 'ajanlat',
  'kapcsolodo', 'tovabbi', 'hirdetes', 'hirdetesek', 'reklam', 'advert', 'advertisement',
  'advertising', 'ad', 'ads', 'adslot', 'adunit', 'promo', 'promoted', 'promotion', 'sponsor',
  'sponsored', 'newsletter', 'hirlevel', 'comment', 'comments',
  'hozzaszolas', 'hozzaszolasok', 'respond', 'komment', 'kommentek', 'breadcrumb', 'breadcrumbs', 'cookie', 'cookies', 'consent',
  'popup', 'modal', 'banner', 'taboola', 'outbrain', 'trending', 'sidebar',
  'subscribe', 'feliratkozas'
]);

const NOISE_CLASS_COMPOUND =
  /(?:article|news|story|post|teaser|cikk|hir|item)s?-?list(?:a|ing)?s?|listing|cikklista|hirlista|latest-?(?:news|articles)|legfrissebb|read-?more|also-?read|most-?read|more-?news|top-?news|latest-?news|author-?box|next-?article|prev-?article|more-?stories|related|recommend|sponsor|advert|newsletter|hirdetes|reklam|ajanlo|kapcsolodo/i;

function isHiddenAttrs(a) {
  if ('hidden' in a) return true;
  if (a['aria-hidden'] === 'true') return true;
  if (a.type === 'hidden') return true;
  if (a.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style)) return true;
  return false;
}

function hasNoiseClass(a) {
  const tokens = `${a.class || ''} ${a.id || ''}`.toLowerCase().split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    if (NOISE_CLASS_COMPOUND.test(t)) return true;
    for (const p of t.split(/[-_]+/)) {
      if (NOISE_CLASS_PARTS.has(p)) return true;
    }
  }
  for (const k in a) {
    if (/^data-(?:ad|ads|advert|banner|sponsor)/.test(k)) return true;
  }
  return false;
}

function markTagNoise(node) {
  if (node.text !== undefined) return;
  const a = node.attrs;
  if (NOISE_TAGS.has(node.tag) || isHiddenAttrs(a) || (a.role && NOISE_ROLES.has(a.role))) {
    node.noise = true;
    return;
  }
  for (const c of node.children) markTagNoise(c);
}

// mode: 'strong' – minden zajos osztályú elem kiesik (a body/html/main kivételével)
//       'soft'   – csak az esik ki, aminek kevés a szövege az egészhez képest
function markClassNoise(node, totalScore, mode, flagged) {
  if (node.text !== undefined || node.noise) return;
  const protectedTag = node.tag === 'html' || node.tag === 'body' || node.tag === 'main';
  if (!protectedTag && hasNoiseClass(node.attrs)) {
    if (mode === 'strong' || (node.s || 0) < totalScore * 0.5) {
      node.noise = true;
      flagged.push(node);
      return;
    }
  }
  for (const c of node.children) markClassNoise(c, totalScore, mode, flagged);
}

/* ------------------------------------------------------------------ */
/* Szöveg                                                             */
/* ------------------------------------------------------------------ */

function collectText(node, acc, inLink) {
  if (node.text !== undefined) {
    const t = decodeEntities(node.text);
    acc.text += t;
    if (inLink) acc.link += t.length;
    return;
  }
  if (node.noise || node.tag === 'img') return;
  if (node.tag === 'br') {
    acc.text += ' ';
    return;
  }
  const isLink = inLink || node.tag === 'a';
  const block = !INLINE_TAGS.has(node.tag);
  if (block) acc.text += ' ';
  for (const c of node.children) collectText(c, acc, isLink);
  if (block) acc.text += ' ';
}

function textInfo(node) {
  const acc = { text: '', link: 0 };
  collectText(node, acc, false);
  const text = acc.text.replace(/\s+/g, ' ').trim();
  const linkRatio = text.length ? Math.min(1, acc.link / text.length) : 0;
  return { text, linkRatio };
}

const NOISE_PARAGRAPH_SPECIFIC =
  /kedves olvasónk|hírarchívumához tartozik|előfizetéses regisztrációhoz|már előfizetőnk vagy|előfizetői tartalom|sajnáljuk,?\s*de\s*bannoltuk|bannoltuk\s+a\s+profil|nem\s+erősítetted\s+meg\s+az\s+e-?mail|gyűjts\s+össze\s+\d+\s+pontot|pontot\s+a\s+funkció\s+használatához|megerősítő\s+e-?mail\s+újraküldése/i;
const NOISE_PARAGRAPH_GENERIC = /cookie|süti|adatvédelmi|feliratkozás|hírlevél|iratkozz fel|támogasd/i;
const CREDIT_LINE = /^(fotó|forrás|kép|címlapkép|illusztráció|via|szerző|írta)\s*[:/]/i;

function isNoiseText(text) {
  if (NOISE_PARAGRAPH_SPECIFIC.test(text)) return true;
  if (text.length < 220 && NOISE_PARAGRAPH_GENERIC.test(text)) return true;
  if (text.length < 120 && CREDIT_LINE.test(text)) return true;
  return false;
}

const STOP_MARKER =
  /^(kedves olvasónk|ide írd|írd meg|szólj hozzá|hagyj (üzenetet|kommentet)|írj (hozzászólást|kommentet)|kommentek?\b|hozzászólások?\b|kapcsol[óo]d[óo]|ez is (érdekelheti|érdekelhet)|további (cikkek|hírek|olvasnivaló)|olvasd (el )?(még|tovább|is)|ajánl(ó|juk)|hírlevél|hozzászólás|címkék|megosztás|legfrissebb|legolvasottabb|népszerű|több (hír|cikk)|támogasd|iratkozz fel)/i;

/* ------------------------------------------------------------------ */
/* Cikktörzs kiválasztása                                             */
/* ------------------------------------------------------------------ */

function computeScore(node) {
  if (node.text !== undefined) return 0;
  if (node.noise) {
    node.s = 0;
    return 0;
  }
  let s = 0;
  if (node.tag === 'p') {
    const { text, linkRatio } = textInfo(node);
    if (text.length >= 45 && linkRatio < 0.6) s = text.length;
    node.s = s;
    return s;
  }
  for (const c of node.children) s += computeScore(c);
  node.s = s;
  return s;
}

function findBody(root) {
  return findFirst(root, 'body') || root;
}

function pickContainer(body) {
  let best = body;
  for (let i = 0; i < 80; i++) {
    if (!best.s) break;
    let next = null;
    for (const c of best.children) {
      if (c.text === undefined && (c.s || 0) >= best.s * 0.75) {
        next = c;
        break;
      }
    }
    if (!next) break;
    best = next;
  }
  const par = best.parent;
  if (par && par.tag === 'article' && (par.s || 0) <= best.s * 1.5) best = par;
  return best;
}

/* ------------------------------------------------------------------ */
/* Képek                                                              */
/* ------------------------------------------------------------------ */

// Lista-elemekre jellemző időbélyeg: "2026. május 12. 14:30" vagy "2026. 05. 12. 14:30".
const DATE_STAMP = /\d{4}\.\s*(?:[a-zA-ZéáíóöőúüűÉÁÍÓÖŐÚÜŰ]+|\d{1,2}\.)\s*\d{1,2}\.?\s*\d{1,2}:\d{2}/;
const UPDATED_STAMP = /frissít|módosít|közzé|publikál/i;
const IMAGE_HREF = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i;

// Másik oldalra mutató link (nem horgony, nem kép, nem javascript:).
function isListLink(href) {
  if (!href || href === '#' || href[0] === '#') return false;
  if (/^\s*javascript:/i.test(href)) return false;
  return !IMAGE_HREF.test(href);
}

// YouTube / Vimeo beágyazás felismerése. Csak a (validált) azonosítót tartjuk meg.
function parseVideoSrc(raw) {
  if (!raw) return null;
  let u;
  try {
    u = new URL(String(raw).trim(), 'https://example.invalid/');
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const yt = /^[\w-]{6,20}$/;

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    let id = '';
    const m = u.pathname.match(/^\/(?:embed|v|shorts)\/([\w-]{6,20})/);
    if (m) id = m[1];
    else if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
    return yt.test(id) && id !== 'videoseries' ? { p: 'youtube', id } : null;
  }
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return yt.test(id) ? { p: 'youtube', id } : null;
  }
  if (host === 'player.vimeo.com' || host === 'vimeo.com') {
    const m = u.pathname.match(/\/(?:video\/)?(\d{5,12})(?:\/|$)/);
    return m ? { p: 'vimeo', id: m[1] } : null;
  }
  return null;
}

function videoPlaceholder(attrStr) {
  const a = parseAttrs(attrStr);
  const v = parseVideoSrc(a.src || a['data-src'] || a['data-lazy-src'] || a['data-lazy'] || '');
  return v ? `<x-video data-p="${v.p}" data-id="${v.id}"></x-video>` : '';
}

function firstLinkHref(node) {
  const a = findFirst(node, 'a');
  return a ? a.attrs.href || '' : '';
}

function pathOf(node) {
  const parts = [];
  for (let n = node; n && n.tag && n.tag !== '#root' && parts.length < 5; n = n.parent) {
    const cls = (n.attrs.class || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    const id = n.attrs.id ? '#' + n.attrs.id : '';
    parts.unshift(n.tag + id + (cls ? '.' + cls : ''));
  }
  return parts.join(' > ');
}

const JUNK_IMG_URL =
  /icon|logo|avatar|emoji|sprite|pixel|tracking|doubleclick|googlesyndication|adserver|banner|sponsor|promo|partner|badge|spacer|1x1|placeholder|blank|default[-_]?img|no[-_]?image|gravatar|facebook|twitter|\.svg(?:[?#]|$)|\/ads?\/|\/app\/uploads\/\d{4}\/\d{2}\/k_/i;

const JUNK_IMG_CLASS = /logo|avatar|icon|emoji|author|szerzo|sprite|lazy-?placeholder/i;

const JUNK_CONTEXT =
  /hirdetés|reklám|szponzor|promóció|ajánló|kapcsolódó|ez is érdekelhet|további cikkek|legfrissebb|hírlevél|feliratkoz|cookie|süti|támogat/i;

function resolveUrl(src, base) {
  try {
    const u = new URL(String(src).trim(), base);
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

function parseSrcset(s = '') {
  const out = [];
  for (const part of s.split(/,\s+/)) {
    const bits = part.trim().split(/\s+/);
    if (!bits[0]) continue;
    let weight = 0;
    const d = bits[1] || '';
    if (/^\d+w$/i.test(d)) weight = parseInt(d, 10);
    else if (/^[\d.]+x$/i.test(d)) weight = Math.round(parseFloat(d) * 1000);
    out.push({ url: bits[0], weight });
  }
  return out;
}

function bestSrcsetEntry(attrs) {
  const entries = [...parseSrcset(attrs['data-srcset'] || ''), ...parseSrcset(attrs.srcset || '')];
  if (!entries.length) return null;
  entries.sort((a, b) => b.weight - a.weight);
  return entries[0];
}

function pickImageUrl(attrs, pictureSrcset, base) {
  let maxWidth = 0;
  const fromSet = bestSrcsetEntry(attrs) || (pictureSrcset ? bestSrcsetEntry({ srcset: pictureSrcset }) : null);
  if (fromSet) maxWidth = fromSet.weight;

  const candidates = [
    fromSet && fromSet.url,
    attrs['data-src'],
    attrs['data-lazy-src'],
    attrs['data-original'],
    attrs['data-lazy'],
    attrs.src
  ];

  for (const c of candidates) {
    if (!c || /^data:/i.test(c)) continue;
    const abs = resolveUrl(c, base);
    if (abs) return { url: abs, maxWidth };
  }
  return null;
}

function imageBaseKey(urlStr) {
  try {
    const u = new URL(urlStr);
    const p = u.pathname
      .replace(/\/app\/uploads\/(\d{4}\/\d{2}\/)k_/i, '/app/uploads/$1')
      .replace(/[-_](?:\d{2,4}x\d{2,4}|scaled|e\d{10,})(?=\.[a-z0-9]+$)/i, '');
    return p.toLowerCase();
  } catch {
    return String(urlStr);
  }
}

function intAttr(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

/* ------------------------------------------------------------------ */
/* Blokkok kinyerése dokumentum-sorrendben                            */
/* ------------------------------------------------------------------ */

function extractBlocks(container, base, skipKeys, opts = {}) {
  const blocks = [];
  const seenText = new Set();
  const seenImgKeys = new Set(skipKeys);
  const state = { recent: '', stop: false, href: '', textCount: 0, videoCount: 0 };
  const seenVideos = new Set();

  function pushVideo(vnode) {
    const p = vnode.attrs['data-p'];
    const id = vnode.attrs['data-id'];
    if (!p || !id) return;
    const key = `${p}:${id}`;
    if (seenVideos.has(key) || state.videoCount >= 3) return;
    seenVideos.add(key);
    state.videoCount++;
    blocks.push({ t: 'video', p, id });
  }


  function pushText(t, text, node) {
    if (seenText.has(text)) return;
    seenText.add(text);
    if (t === 'p' || t === 'q' || t === 'li') state.textCount++;
    const b = { t, text };
    if (opts.debug && node) b.path = pathOf(node);
    blocks.push(b);
  }

  function considerImage(imgNode, opts = {}) {
    const a = imgNode.attrs;
    const picked = pickImageUrl(a, opts.pictureSrcset, base);
    if (!picked) return;
    const url = picked.url;

    if (JUNK_IMG_URL.test(url)) return;
    if (JUNK_IMG_CLASS.test(`${a.class || ''} ${a.id || ''}`)) return;

    const key = imageBaseKey(url);
    if (seenImgKeys.has(key)) return;

    const w = intAttr(a.width);
    const h = intAttr(a.height);
    if ((w > 0 && w < 260) || (h > 0 && h < 150)) return;
    if (w > 0 && h > 0) {
      const ratio = w / h;
      if (ratio > 2.8 || ratio < 0.45) return;
    }
    if (picked.maxWidth > 0 && picked.maxWidth < 300) return;

    const alt = decodeEntities(a.alt || '');
    const title = decodeEntities(a.title || '');
    const caption = (opts.caption || '').slice(0, 200);

    if (
      JUNK_CONTEXT.test(alt) ||
      JUNK_CONTEXT.test(title) ||
      JUNK_CONTEXT.test(caption) ||
      JUNK_CONTEXT.test(state.recent.slice(-60))
    ) {
      return;
    }

    // Link-be csomagolt, nem-figure kép általában ajánló-kártya.
    if (state.href && !opts.inFigure) {
      const looksLikeImageLink = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(state.href);
      if (!looksLikeImageLink && state.href !== '#') return;
    }

    seenImgKeys.add(key);
    blocks.push({ t: 'img', src: url, caption });
  }

  function walk(node) {
    if (state.stop) return;

    if (node.text !== undefined) {
      const t = node.text.replace(/\s+/g, ' ');
      // A cikk szövege után megjelenő újabb dátum+idő általában már egy cikklista eleme.
      if (state.textCount >= 2 && DATE_STAMP.test(t) && !UPDATED_STAMP.test(state.recent.slice(-40) + ' ' + t)) {
        state.stop = true;
        return;
      }
      const tt = t.trim();
      if (state.textCount >= 1 && tt.length > 0 && tt.length < 80 && STOP_MARKER.test(tt)) {
        state.stop = true;
        return;
      }
      state.recent = (state.recent + ' ' + t).slice(-160);
      return;
    }
    if (node.noise) return;

    const tag = node.tag;
    const wrapped = isListLink(state.href);

    if (tag === 'x-video') {
      pushVideo(node);
      return;
    }

    if (tag === 'p') {
      const vid = findFirst(node, 'x-video');
      if (vid) pushVideo(vid);
      const { text, linkRatio } = textInfo(node);
      if (!text) return;
      if (text.length < 80 && STOP_MARKER.test(text)) {
        state.stop = true;
        return;
      }
      // Linkbe csomagolt bekezdés = lista-elem leadje, nem cikkszöveg.
      if (wrapped) {
        state.recent = text.slice(-160);
        return;
      }
      if (text.length >= 45 && !isNoiseText(text) && !(linkRatio > 0.6 && text.length < 250)) {
        pushText('p', text, node);
      }
      state.recent = text.slice(-160);
      return;
    }

    if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const { text, linkRatio } = textInfo(node);
      if (!text) return;
      if (STOP_MARKER.test(text)) {
        state.stop = true;
        return;
      }
      // Teljesen linkelt cím = cikklista-elem. Ha már volt cikkszöveg, itt véget ér a cikk.
      if (wrapped || (linkRatio > 0.8 && isListLink(firstLinkHref(node)))) {
        if (state.textCount >= 2) state.stop = true;
        return;
      }
      if (text.length >= 4 && text.length <= 160 && !isNoiseText(text)) pushText('h', text, node);
      state.recent = text.slice(-160);
      return;
    }

    if (tag === 'blockquote') {
      const { text, linkRatio } = textInfo(node);
      if (!wrapped && text.length >= 30 && linkRatio < 0.5 && !isNoiseText(text)) pushText('q', text, node);
      state.recent = text.slice(-160);
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      for (const li of node.children) {
        if (li.text !== undefined || li.tag !== 'li' || li.noise) continue;
        const { text, linkRatio } = textInfo(li);
        if (!wrapped && text.length >= 30 && linkRatio < 0.4 && !isNoiseText(text)) pushText('li', text, li);
      }
      return;
    }

    if (tag === 'figure') {
      const vid = findFirst(node, 'x-video');
      if (vid && !findFirst(node, 'img')) {
        pushVideo(vid);
        return;
      }
      const imgNode = findFirst(node, 'img');
      const capNode = findFirst(node, 'figcaption');
      const caption = capNode ? textInfo(capNode).text : '';
      if (imgNode) {
        const pic = findFirst(node, 'picture');
        const srcNode = pic ? findFirst(pic, 'source') : null;
        considerImage(imgNode, {
          inFigure: true,
          caption,
          pictureSrcset: srcNode ? srcNode.attrs.srcset || srcNode.attrs['data-srcset'] : ''
        });
      }
      return;
    }

    if (tag === 'picture') {
      const imgNode = findFirst(node, 'img');
      const srcNode = findFirst(node, 'source');
      if (imgNode) {
        considerImage(imgNode, {
          pictureSrcset: srcNode ? srcNode.attrs.srcset || srcNode.attrs['data-srcset'] : ''
        });
      }
      return;
    }

    if (tag === 'img') {
      considerImage(node);
      return;
    }

    const prevHref = state.href;
    if (tag === 'a') state.href = node.attrs.href || '#';

    for (const c of node.children) walk(c);

    state.href = prevHref;
  }

  walk(container);
  return blocks;
}

function finalizeBlocks(blocks, allowLeadingImage) {
  const isText = (b) => b.t === 'p' || b.t === 'q' || b.t === 'li';
  let first = -1;
  let last = -1;
  blocks.forEach((b, i) => {
    if (isText(b)) {
      if (first === -1) first = i;
      last = i;
    }
  });
  if (first === -1) return [];

  const out = [];
  let leadingUsed = false;
  let imgCount = 0;

  blocks.forEach((b, i) => {
    if (b.t === 'img') {
      if (i > last) return;
      if (i < first) {
        if (!allowLeadingImage || leadingUsed) return;
        leadingUsed = true;
      }
      if (imgCount >= MAX_IMAGES) return;
      imgCount++;
    }
    out.push(b);
  });

  // Árva (utolsó) címsor törlése.
  while (out.length && out[out.length - 1].t === 'h') out.pop();

  return out.slice(0, MAX_BLOCKS);
}

/* ------------------------------------------------------------------ */
/* Meta                                                               */
/* ------------------------------------------------------------------ */

function extractOgImage(rawHtml, base) {
  const head = rawHtml.slice(0, 200000);
  const metas = head.match(/<meta\b[^>]*>/gi) || [];
  let fallback = '';
  for (const tag of metas) {
    const a = parseAttrs(tag.replace(/^<meta/i, '').replace(/\/?>$/, ''));
    const key = (a.property || a.name || '').toLowerCase();
    if (key === 'og:image' || key === 'og:image:url' || key === 'og:image:secure_url') {
      const u = resolveUrl(a.content || '', base);
      if (u) return u;
    }
    if (key === 'twitter:image' && !fallback) fallback = resolveUrl(a.content || '', base);
  }
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Fő extrakció                                                       */
/* ------------------------------------------------------------------ */

function runPass(body, mode, baseUrl, skipKeys, heroKnown, opts) {
  const flagged = [];
  const total = computeScore(body);
  if (total < 120) return { blocks: [], textBlocks: 0 };

  if (mode !== 'none') {
    markClassNoise(body, total, mode, flagged);
    computeScore(body);
  }

  const container = pickContainer(body);
  const raw = extractBlocks(container, baseUrl, skipKeys, opts);
  const blocks = finalizeBlocks(raw, !heroKnown);

  for (const n of flagged) n.noise = false;

  const textBlocks = blocks.filter((b) => b.t === 'p' || b.t === 'q').length;
  return { blocks, textBlocks, mode, container: opts.debug ? pathOf(container) : undefined };
}

export function extractArticle(rawHtml, baseUrl, heroUrl = '', opts = {}) {
  const ogImage = extractOgImage(rawHtml, baseUrl);

  // A nagy, haszontalan részeket natív regexszel dobjuk, mielőtt a parser látná
  // (kevesebb CPU-idő).
  const html = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<head\b[\s\S]*?<\/head\s*>/i, '')
    .replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe\s*>/gi, (m, attrs) => videoPlaceholder(attrs))
    .replace(/<lite-youtube\b([^>]*)>/gi, (m, attrs) => {
      const a = parseAttrs(attrs);
      return /^[\w-]{6,20}$/.test(a.videoid || '') ? `<x-video data-p="youtube" data-id="${a.videoid}"></x-video>` : '';
    })
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(nav|footer|aside|form|select|button|dialog)\b[\s\S]*?<\/\1\s*>/gi, '');

  const root = parseHtml(html);
  const body = findBody(root);
  markTagNoise(body);

  const skipKeys = new Set();
  const resolvedHero = heroUrl ? resolveUrl(heroUrl, baseUrl) : '';
  if (resolvedHero) skipKeys.add(imageBaseKey(resolvedHero));
  if (ogImage) skipKeys.add(imageBaseKey(ogImage));
  const heroKnown = Boolean(resolvedHero || ogImage);

  let best = { blocks: [], textBlocks: 0 };
  for (const mode of ['strong', 'soft', 'none']) {
    const r = runPass(body, mode, baseUrl, new Set(skipKeys), heroKnown, opts);
    if (r.textBlocks > best.textBlocks) best = r;
    if (r.textBlocks >= 2) break;
  }

  const out = { ogImage, blocks: best.blocks };
  if (opts.debug) {
    out.debug = { mode: best.mode, container: best.container };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Védelem                                                            */
/* ------------------------------------------------------------------ */

function parseSafeTarget(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '80' && url.port !== '443') return null;

  const h = url.hostname.toLowerCase();
  if (!h.includes('.') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
  if (h.includes(':') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return null;
  return url;
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra }
  });
}

async function readLimited(res, limit) {
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  try {
    await reader.cancel();
  } catch {}

  const bytes = new Uint8Array(Math.min(total, limit));
  let off = 0;
  for (const c of chunks) {
    const room = bytes.length - off;
    if (room <= 0) break;
    bytes.set(c.length > room ? c.subarray(0, room) : c, off);
    off += Math.min(c.length, room);
  }

  let charset = ((res.headers.get('content-type') || '').match(/charset=([\w-]+)/i) || [])[1];
  if (!charset) {
    const sniff = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    charset = (sniff.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  }
  let decoder;
  try {
    decoder = new TextDecoder(charset || 'utf-8');
  } catch {
    decoder = new TextDecoder('utf-8');
  }
  return decoder.decode(bytes);
}

export async function onRequestGet(context) {
  // Csak a saját oldalunk hívhassa böngészőből.
  const site = context.request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return json({ error: 'Tiltott' }, 403);
  }

  const reqUrl = new URL(context.request.url);
  const targetRaw = reqUrl.searchParams.get('url');
  const heroUrl = reqUrl.searchParams.get('hero') || '';
  const debug = reqUrl.searchParams.get('debug') === '1';

  if (!targetRaw) return json({ error: 'Hiányzó URL' }, 400);

  const target = parseSafeTarget(targetRaw);
  if (!target) return json({ error: 'Érvénytelen URL' }, 400);

  const cache = caches.default;
  const cacheKey = new Request(
    `${reqUrl.origin}/api/reader?url=${encodeURIComponent(target.href)}&hero=${encodeURIComponent(heroUrl)}&v=blocks3`,
    { method: 'GET' }
  );
  const cached = debug ? null : await cache.match(cacheKey);
  if (cached) return cached;

  const empty = { finalUrl: target.href, ogImage: '', blocks: [] };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(target.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'hu-HU,hu;q=0.9,en;q=0.8'
      }
    });

    const finalUrl = res.url || target.href;
    const ct = res.headers.get('content-type') || '';

    if (!res.ok || !/html|xml/i.test(ct) || !res.body) {
      return json({ ...empty, finalUrl });
    }

    const html = await readLimited(res, MAX_HTML_BYTES);
    const result = extractArticle(html, finalUrl, heroUrl, { debug });
    const { ogImage, blocks } = result;

    if (debug) {
      return json({ finalUrl, ogImage, debug: result.debug, blocks }, 200, { 'Cache-Control': 'no-store' });
    }

    const response = json({ finalUrl, ogImage, blocks }, 200, {
      'Cache-Control': 'public, max-age=1800, s-maxage=1800'
    });

    if (blocks.length > 0) {
      context.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return response;
  } catch {
    return json(empty);
  } finally {
    clearTimeout(timer);
  }
}

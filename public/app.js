
    const feedContainer = document.getElementById('feedContainer');
    const feedGrid = document.getElementById('feedGrid');
    const tabs = document.getElementById('tabs');
    const refreshBtn = document.getElementById('refreshBtn');
    const searchBtn = document.getElementById('searchBtn');
    const searchForm = document.getElementById('searchForm');
    const searchInput = document.getElementById('searchInput');
    const searchInfo = document.getElementById('searchInfo');
    const readerBackdrop = document.getElementById('readerBackdrop');
    const readerOverlay = document.getElementById('readerOverlay');
    const readerSources = document.getElementById('readerSources');
    const readerBody = document.getElementById('readerBody');
    const closeReader = document.getElementById('closeReader');
    const openSafari = document.getElementById('openSafari');
    const readerPager = document.getElementById('readerPager');
    const readerPrev = document.getElementById('readerPrev');
    const readerNext = document.getElementById('readerNext');
    const readerPos = document.getElementById('readerPos');


    // ---- Biztonsági segédek: minden külső adat escape-elve kerül a DOM-ba ----
    function esc(v) {
      return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function safeUrl(u) {
      try {
        const x = new URL(String(u || ''), location.origin);
        return /^https?:$/.test(x.protocol) ? x.href : '';
      } catch {
        return '';
      }
    }

    // Hibás kép: kártyán a borítót vesszük le, máshol az elemet.
    document.addEventListener('error', (e) => {
      const el = e.target;
      if (!(el instanceof HTMLImageElement)) return;
      if (el.dataset.onerr === 'card') {
        const card = el.closest('.card');
        if (card) card.classList.add('no-image');
        const cover = el.closest('.card-cover');
        if (cover) cover.remove();
      } else {
        el.remove();
      }
    }, true);

    const STORAGE_PREFIX = 'cleanreader_cluster_v5_';
    const CACHE_TTL_MS = 5 * 60 * 1000;

    let currentCategory = 'top';
    let articlesCache = {};
    let readerCache = {};
    let lastOpenedIndex = null;
    let readerList = []; // az a lista, amelyben az olvasó lapozni tud

    function isDesktopView() {
      return window.matchMedia('(min-width: 820px)').matches;
    }

    function getStoredFeed(category) {
      try {
        const raw = localStorage.getItem(STORAGE_PREFIX + category);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }

    function setStoredFeed(category, items) {
      try {
        localStorage.setItem(STORAGE_PREFIX + category, JSON.stringify({
          ts: Date.now(),
          items
        }));
      } catch {}
    }

    function formatTimeAgo(dateStr) {
      if (!dateStr) return '';
      const diffMins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
      if (isNaN(diffMins) || diffMins < 1) return 'Most';
      if (diffMins < 60) return `${diffMins} perce`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours} órája`;
      return `${Math.floor(diffHours / 24)} napja`;
    }

    async function fetchCategoryData(category, force = false) {
      const url = `/api/feed?cat=${encodeURIComponent(category)}${force ? '&fresh=1' : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('feed ' + res.status);
      const data = await res.json();
      const items = data.items || [];
      articlesCache[category] = items;
      setStoredFeed(category, items);
      return items;
    }

    async function loadFeed(category, force = false) {
      currentCategory = category;

      if (!force && articlesCache[category]) {
        renderCards(articlesCache[category]);
        return;
      }

      const stored = !force ? getStoredFeed(category) : null;
      if (stored && stored.items && stored.items.length) {
        articlesCache[category] = stored.items;
        renderCards(stored.items);
        if (Date.now() - stored.ts < CACHE_TTL_MS) return;
      } else if (!(force && articlesCache[category] && articlesCache[category].length)) {
        feedGrid.innerHTML = `<div class="status-box">CleanReader friss lapszám összeállítása...</div>`;
      }

      refreshBtn.classList.add('loading');
      try {
        const hadExisting = Boolean(stored && stored.items && stored.items.length);
        const items = await fetchCategoryData(category, force);
        if (currentCategory === category && (!hadExisting || force)) {
          renderCards(items);
        }
      } catch {
        if (!articlesCache[category] || !articlesCache[category].length) {
          feedGrid.innerHTML = `<div class="status-box">Nem sikerült betölteni a híreket. Kattints a Frissítés gombra!</div>`;
        }
      } finally {
        refreshBtn.classList.remove('loading');
      }
    }

    // ---- Keresés ----
    let searchMode = false;
    let currentQuery = '';

    function openSearchBar() {
      searchForm.hidden = false;
      searchBtn.classList.add('active');
      searchBtn.setAttribute('aria-expanded', 'true');
      searchInput.focus();
    }

    function leaveSearch({ reload = true } = {}) {
      const wasSearching = searchMode;
      searchMode = false;
      currentQuery = '';
      searchInput.value = '';
      searchForm.hidden = true;
      searchInfo.hidden = true;
      searchInfo.innerHTML = '';
      sourceBar.hidden = true;
      searchBtn.classList.remove('active');
      searchBtn.setAttribute('aria-expanded', 'false');

      if (wasSearching && reload) {
        tabs.querySelectorAll('.tab').forEach((t) => {
          t.classList.toggle('active', t.dataset.cat === currentCategory);
        });
        loadFeed(currentCategory);
      }
    }

    // ---- Portálszűrő a keresési találatok fölött ----
    const sourceBar = document.getElementById('searchSources');
    const sourceKey = (a) => (a.source || 'Hírek').toLowerCase().replace(/^www\./, '').replace(/\.(hu|com)$/, '');

    // A kiválasztott portál cikke kerül a kártyára, a többi forrás pirulaként marad.
    function onlySource(items, key) {
      return items.flatMap((item) => {
        const all = [item, ...(item.related || [])];
        const own = all.find((a) => sourceKey(a) === key);
        if (!own) return [];
        const related = all.filter((a) => a !== own).map(({ related: _, ...rest }) => rest);
        return [{ ...own, related }];
      });
    }

    function showSourceFilter(items) {
      const sources = new Map(); // kulcs -> { név, darab }
      items.forEach((item) => {
        const inItem = new Map([item, ...(item.related || [])].map((a) => [sourceKey(a), a.source || 'Hírek']));
        inItem.forEach((name, key) => {
          const entry = sources.get(key) || { name, count: 0 };
          entry.count++;
          sources.set(key, entry);
        });
      });

      const chips = [['', { name: 'Mind', count: items.length }], ...[...sources].sort((a, b) => b[1].count - a[1].count)];
      sourceBar.innerHTML = chips.map(([key, s], i) =>
        `<button type="button" class="refresh-btn${i ? '' : ' active'}" aria-pressed="${!i}" data-source="${esc(key)}">${esc(s.name)} (${s.count})</button>`
      ).join('');
      sourceBar.hidden = sources.size < 2;

      sourceBar.onclick = (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        sourceBar.querySelectorAll('button').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        const key = btn.dataset.source;
        renderCards(key ? onlySource(items, key) : items);
      };
    }

    function showSearchInfo(html) {
      searchInfo.hidden = false;
      searchInfo.innerHTML = `<span>${html}</span><button type="button" id="searchClear">Törlés ✕</button>`;
    }

    async function runSearch(rawQuery, force = false) {
      const q = String(rawQuery || '').replace(/\s+/g, ' ').trim();
      if (q.length < 2) return;

      searchMode = true;
      currentQuery = q;
      sourceBar.hidden = true;
      tabs.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      feedGrid.innerHTML = `<div class="status-box">Keresés: „${esc(q)}”…</div>`;
      showSearchInfo(`Keresés: „${esc(q)}”`);
      refreshBtn.classList.add('loading');

      try {
        const res = await fetch(`/api/feed?q=${encodeURIComponent(q)}${force ? '&fresh=1' : ''}`);
        if (!res.ok) throw new Error('search ' + res.status);
        const data = await res.json();
        if (!searchMode || currentQuery !== q) return; // közben másik keresés indult

        // Az új szerver visszaküldi a keresést ("query"). Ha nincs benne, a régi feed.js fut
        // (az nem ismeri a keresést, és a rovat tételeit adná vissza találatként).
        if (typeof data.query !== 'string') {
          feedGrid.innerHTML = `<div class="status-box">A keresés még nem érhető el: a szerveren a régi <b>functions/api/feed.js</b> fut.<br><small>Töltsd fel az újat, és várd meg a Cloudflare telepítését.</small></div>`;
          showSearchInfo('A szerver még nem támogatja a keresést');
          return;
        }

        const items = data.items || [];
        const partialNote = data.partial ? ' • részleges: egyes rovatok még töltődnek' : '';

        if (!items.length) {
          feedGrid.innerHTML = `<div class="status-box">Nincs találat erre: „${esc(q)}”.<br><small>Próbáld rövidebb szóval vagy a szótővel (pl. „orbán”).</small></div>`;
          showSearchInfo(`„${esc(q)}” – nincs találat${partialNote}`);
          return;
        }

        renderCards(items);
        showSourceFilter(items);
        main_scrollTop();
        showSearchInfo(`„${esc(q)}” – ${items.length} találat${partialNote}`);
      } catch {
        if (!searchMode || currentQuery !== q) return;
        feedGrid.innerHTML = `<div class="status-box">A keresés most nem sikerült. Próbáld újra!</div>`;
      } finally {
        refreshBtn.classList.remove('loading');
      }
    }

    function main_scrollTop() {
      const m = document.getElementById('feedContainer');
      if (m) m.scrollTop = 0;
    }

    // ---- Vissza a tetejére gomb ----
    (function setupToTop() {
      const main = document.getElementById('feedContainer');
      const btn = document.getElementById('toTop');
      if (!main || !btn) return;

      const SHOW_AFTER = 300; // px-nyi görgetés után jelenik meg
      let ticking = false;

      function update() {
        ticking = false;
        const show = main.scrollTop > SHOW_AFTER;
        btn.classList.toggle('visible', show);
        btn.tabIndex = show ? 0 : -1;
      }

      main.addEventListener('scroll', () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      }, { passive: true });

      btn.addEventListener('click', () => {
        try {
          main.scrollTo({ top: 0, behavior: 'smooth' });
        } catch {
          main.scrollTop = 0;
        }
      });

      update();
    })();

    // ---- Lehúzásra frissítés (pull-to-refresh) ----
    (function setupPullToRefresh() {
      const main = document.getElementById('feedContainer');
      const ptr = document.getElementById('ptr');
      if (!main || !ptr) return;

      const THRESHOLD = 64; // ennyi px-es behúzott magasságnál indul a frissítés
      const MAX = 96;
      let startX = 0;
      let startY = 0;
      let tracking = false;
      let pulling = false;
      let busy = false;

      function setHeight(h, animate) {
        ptr.style.transition = animate ? 'height 0.25s ease' : 'none';
        ptr.style.height = h + 'px';
      }

      main.addEventListener('touchstart', (e) => {
        // Csak a lista tetejéről induló, egyujjas húzás számít.
        if (busy || e.touches.length !== 1 || main.scrollTop > 0) {
          tracking = false;
          return;
        }
        tracking = true;
        pulling = false;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
      }, { passive: true });

      main.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        const dy = e.touches[0].clientY - startY;
        const dx = e.touches[0].clientX - startX;

        if (!pulling) {
          // Felfelé vagy oldalra görgetés: nem a mi dolgunk.
          if (dy < -6 || (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy))) {
            tracking = false;
            return;
          }
          if (dy < 10) return;
          if (main.scrollTop > 0) {
            tracking = false;
            return;
          }
          pulling = true;
        }

        e.preventDefault(); // ne "rugózzon" a lista, és ne induljon natív frissítés
        const h = Math.max(0, Math.min(MAX, dy * 0.5));
        setHeight(h, false);
        ptr.style.setProperty('--r', Math.round((h / THRESHOLD) * 180) + 'deg');
        ptr.classList.toggle('ready', h >= THRESHOLD);
      }, { passive: false });

      async function release() {
        const wasPulling = pulling;
        tracking = false;
        pulling = false;
        if (!wasPulling) return;

        const h = parseFloat(ptr.style.height) || 0;
        if (h < THRESHOLD || busy) {
          ptr.classList.remove('ready');
          setHeight(0, true);
          return;
        }

        busy = true;
        ptr.classList.remove('ready');
        ptr.classList.add('loading');
        setHeight(48, true);
        const t0 = Date.now();
        try {
          if (searchMode) await runSearch(currentQuery, true);
          else await loadFeed(currentCategory, true);
        } catch {}
        // Legalább 0,6 mp-ig látszódjon a pörgő jelző, hogy érezhető legyen a frissítés.
        await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
        ptr.classList.remove('loading');
        setHeight(0, true);
        busy = false;
      }

      main.addEventListener('touchend', release);
      main.addEventListener('touchcancel', release);
    })();

    function prefetchOtherCategories() {
      const cats = ['tech', 'economy', 'culture'];
      cats.forEach((cat, i) => {
        setTimeout(() => {
          const stored = getStoredFeed(cat);
          if (!articlesCache[cat] && (!stored || Date.now() - stored.ts >= CACHE_TTL_MS)) {
            fetchCategoryData(cat, false).catch(() => {});
          }
        }, (i + 1) * 900);
      });
    }

    // ---- Magazin-rétegek: 1 vezércikk, utána néhány kisebb kártya, a többi hagyományos ----
    const wideMQ = window.matchMedia ? window.matchMedia('(min-width: 1180px)') : { matches: false };

    function applyTiers() {
      // Széles képernyőn a kisebb sor 4, közepesen 3 kártyás, hogy kerek sorok legyenek.
      const compactCount = wideMQ.matches ? 4 : 3;
      const wrappers = Array.from(feedGrid.children).filter((el) => el.classList.contains('card-wrapper'));
      wrappers.forEach((el, i) => {
        el.classList.toggle('tier-hero', i === 0);
        el.classList.toggle('tier-compact', i >= 1 && i <= compactCount);
      });
    }

    if (wideMQ.addEventListener) wideMQ.addEventListener('change', applyTiers);
    else if (wideMQ.addListener) wideMQ.addListener(applyTiers);

    // Mobil ritmus a képes hírekre. A páros csak akkor jön, ha a következő hírnek is van képe.
    const RHYTHM = ['hero', 'side', 'side', 'pair', 'lead', 'side'];

    function layoutFor(items) {
      const out = [];
      let step = 0;
      for (let i = 0; i < items.length; i++) {
        if (!items[i].image) { out.push('v-side'); continue; }
        const kind = RHYTHM[step++ % RHYTHM.length];
        if (kind === 'pair' && items[i + 1] && items[i + 1].image) {
          out.push('v-half', 'v-half');
          i++;
        } else {
          out.push(kind === 'pair' ? 'v-side' : `v-${kind}`);
        }
      }
      return out;
    }

    function renderCards(items) {
      if (!items.length) {
        feedGrid.innerHTML = `<div class="status-box">Nincs megjeleníthető cikk ebben a rovatban.</div>`;
        return;
      }

      feedContainer.scrollTop = 0;
      // Magazin-elrendezés (asztali nézeten): csak a rovatoknál, a keresési találatoknál nem.
      feedGrid.classList.toggle('magazine', !searchMode);
      feedGrid.dataset.cat = currentCategory;
      const variants = layoutFor(items);
      feedGrid.innerHTML = items.map((item, idx) => {
        const hasImage = Boolean(item.image);
        const related = Array.isArray(item.related) ? item.related : [];
        const hasRelated = related.length > 0;
        const visibleRelated = related.slice(0, 3);
        const variant = variants[idx];

        return `
          <div class="card-wrapper ${variant === 'v-half' ? 'w-half' : ''}" data-idx="${idx}">
            <article class="card ${hasImage ? '' : 'no-image'} ${hasRelated ? 'has-related' : ''} ${variant}" data-idx="${idx}">
              ${hasImage ? `
                <div class="card-cover">
                  <img src="${esc(safeUrl(item.image))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-onerr="card">
                  <div class="card-badges">
                    <span class="card-badge">${esc(item.source || 'Hírek')}</span>
                    ${hasRelated ? `<span class="card-cluster-badge">+${related.length} forrás</span>` : ''}
                  </div>
                </div>
              ` : ''}
              <div class="card-body">
                <div>
                  <div class="card-top-meta">
                      <span class="card-source-inline">${esc(item.source || 'Hírek')}</span>
                      ${hasRelated ? `<span class="card-cluster-badge">+${related.length} forrás</span>` : ''}
                    </div>
                  <h2 class="card-title">${esc(item.title)}</h2>
                  <p class="card-excerpt">${esc(item.excerpt || '')}</p>
                </div>

                ${hasRelated ? `
                  <div class="related-box">
                    <div class="related-label">További források a témában</div>
                    ${visibleRelated.map((rel, rIdx) => `
                      <div class="related-item" data-rel-idx="${rIdx}">
                        <span class="related-src">${esc(rel.source || 'Forrás')}</span>
                        <span class="related-title">${esc(rel.title)}</span>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}

                ${hasRelated ? `
                  <div class="src-pills">
                    ${visibleRelated.map((rel, rIdx) => `<button type="button" class="src-pill" data-rel-idx="${rIdx}">${esc(rel.source || 'Forrás')}</button>`).join('')}
                    ${related.length > 3 ? `<span class="src-more">+${related.length - 3}</span>` : ''}
                  </div>
                ` : ''}

                <div class="card-footer">
                  <span>${formatTimeAgo(item.pubDate)}</span>
                  <span class="read-cta">Cikk megnyitása →</span>
                </div>
              </div>
            </article>
          </div>
        `;
      }).join('');

      applyTiers();

      feedGrid.querySelectorAll('.card').forEach(card => {
        card.addEventListener('click', (e) => {
          const idx = Number(card.dataset.idx);
          const groupItem = items[idx];
          const relEl = e.target.closest('[data-rel-idx]');
          const selectedRelIdx = relEl ? Number(relEl.dataset.relIdx) : -1;
          readerList = items;
          openStoryGroup(groupItem, idx, selectedRelIdx);
        });
      });
    }

    function scrollToCard(idx) {
      if (isDesktopView()) return;
      if (idx === null || idx === undefined) return;
      const targetWrapper = feedGrid.querySelector(`.card-wrapper[data-idx="${idx}"]`);
      if (!targetWrapper) return;

      const prevBehavior = feedContainer.style.scrollBehavior;
      feedContainer.style.scrollBehavior = 'auto';
      const box = feedContainer.getBoundingClientRect();
      const card = targetWrapper.getBoundingClientRect();
      // Csak akkor görgetünk, ha a kártya nincs teljesen a képernyőn.
      if (card.top < box.top || card.bottom > box.bottom) {
        feedContainer.scrollTop += card.top - box.top;
      }
      feedContainer.style.scrollBehavior = prevBehavior || 'smooth';
    }

    function hideReader({ returnToCard = true } = {}) {
      stopVideos();
      readerOverlay.classList.remove('dragging');
      readerOverlay.style.transform = '';
      readerOverlay.classList.remove('open');
      readerBackdrop.classList.remove('open');
      readerOverlay.setAttribute('aria-hidden', 'true');

      if (returnToCard && lastOpenedIndex !== null) {
        const idxToRestore = lastOpenedIndex;
        requestAnimationFrame(() => scrollToCard(idxToRestore));
      }
    }

    // ---- Beágyazott videó: csak koppintásra töltődik be a lejátszó ----
    function startVideo(box) {
      if (box.classList.contains('playing')) return;
      const p = box.dataset.p;
      const id = box.dataset.id || '';
      let src = '';
      if (p === 'youtube' && /^[\w-]{6,20}$/.test(id)) {
        src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
      } else if (p === 'vimeo' && /^\d{5,12}$/.test(id)) {
        src = `https://player.vimeo.com/video/${id}?autoplay=1&playsinline=1`;
      }
      if (!src) return;

      const frame = document.createElement('iframe');
      // A YouTube hivatkozó nélkül hibát ad, ezért itt (csak ennél az elemnél) engedjük az origin küldését.
      frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      frame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
      frame.setAttribute('allowfullscreen', '');
      frame.setAttribute('title', 'Beágyazott videó');
      frame.setAttribute('src', src);
      box.classList.add('playing');
      box.appendChild(frame);
    }

    function stopVideos() {
      readerBody.querySelectorAll('.reader-video.playing').forEach((box) => {
        box.querySelectorAll('iframe').forEach((f) => f.remove());
        box.classList.remove('playing');
      });
    }

    readerBody.addEventListener('click', (e) => {
      const box = e.target.closest ? e.target.closest('.reader-video') : null;
      if (box) startVideo(box);
    });

    function renderBlocks(blocks) {
      return blocks.map((b) => {
        switch (b.t) {
          case 'p':
            return `<p>${esc(b.text)}</p>`;
          case 'h':
            return `<h2 class="reader-h">${esc(b.text)}</h2>`;
          case 'q':
            return `<blockquote class="reader-quote">${esc(b.text)}</blockquote>`;
          case 'li':
            return `<p class="reader-li">• ${esc(b.text)}</p>`;
          case 'video': {
            if (b.p === 'youtube' && /^[\w-]{6,20}$/.test(b.id || '')) {
              return `<div class="reader-video" data-p="youtube" data-id="${esc(b.id)}">
                <img src="https://i.ytimg.com/vi/${esc(b.id)}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer">
                <button type="button" class="video-play" aria-label="Videó lejátszása"></button>
              </div>`;
            }
            if (b.p === 'vimeo' && /^\d{5,12}$/.test(b.id || '')) {
              return `<div class="reader-video no-poster" data-p="vimeo" data-id="${esc(b.id)}">
                <span class="video-label">Vimeo videó</span>
                <button type="button" class="video-play" aria-label="Videó lejátszása"></button>
              </div>`;
            }
            return '';
          }
          case 'img': {
            const src = safeUrl(b.src);
            if (!src) return '';
            return `<figure class="reader-fig"><img class="reader-inline-img" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">${
              b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''
            }</figure>`;
          }
          default:
            return '';
        }
      }).join('');
    }

    function renderReaderBody(article, data) {
      const finalUrl = safeUrl(data.finalUrl);
      if (finalUrl) openSafari.href = finalUrl;

      const container = readerBody.querySelector('.reader-content');
      if (!container) return;

      // Ha az RSS-ben nem volt kép, az oldal og:image-e lesz a főkép.
      const ogImage = safeUrl(data.ogImage);
      if (!article.image && ogImage && !readerBody.querySelector('.reader-hero')) {
        container.insertAdjacentHTML(
          'beforebegin',
          `<img class="reader-hero" src="${esc(ogImage)}" alt="" referrerpolicy="no-referrer">`
        );
      }

      const blocks = Array.isArray(data.blocks) ? data.blocks : [];
      const hasText = blocks.some((b) => b.t === 'p' || b.t === 'q' || b.t === 'li');
      const hasVideo = blocks.some((b) => b.t === 'video');

      // Csak videó van (szöveg nélkül): a kivonat + a videó jelenik meg.
      if (!hasText && hasVideo) {
        const lead = article.excerpt ? `<p>${esc(article.excerpt)}</p>` : '';
        container.innerHTML = lead + renderBlocks(blocks);
        return;
      }

      if (!hasText) {
        const link = finalUrl || safeUrl(article.link);
        container.innerHTML = `
          <p>${esc(article.excerpt || 'A teljes szöveg nem nyerhető ki automatikusan ebből a forrásból.')}</p>
          ${link ? `<p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:700;">Tovább az eredeti cikkhez →</a></p>` : ''}
        `;
        return;
      }

      container.innerHTML = renderBlocks(blocks);
    }

    let readerRequestId = 0;

    async function loadSingleArticleInReader(article) {
      const requestId = ++readerRequestId;
      openSafari.href = safeUrl(article.link) || '#';
      readerBody.scrollTop = 0;

      const heroSrc = safeUrl(article.image);
      readerBody.innerHTML = `
        <div class="reader-meta">${esc(article.source || 'Forrás')} • ${esc(formatTimeAgo(article.pubDate))}</div>
        <h1 class="reader-title">${esc(article.title)}</h1>
        ${heroSrc ? `<img class="reader-hero" src="${esc(heroSrc)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div class="reader-content"><p>Reklámmentes olvasónézet betöltése...</p></div>
      `;

      const cacheKey = `${article.link}__${article.image || ''}`;
      if (readerCache[cacheKey]) {
        renderReaderBody(article, readerCache[cacheKey]);
        return;
      }

      try {
        const heroParam = article.image ? `&hero=${encodeURIComponent(article.image)}` : '';
        const res = await fetch(`/api/reader?url=${encodeURIComponent(article.link)}${heroParam}`);
        if (!res.ok) throw new Error('reader ' + res.status);
        const data = await res.json();
        readerCache[cacheKey] = data;
        // Közben másik cikket nyitottak? Akkor ezt eldobjuk.
        if (requestId !== readerRequestId) return;
        renderReaderBody(article, data);
      } catch {
        if (requestId !== readerRequestId) return;
        const container = readerBody.querySelector('.reader-content');
        const link = safeUrl(article.link);
        if (container) {
          container.innerHTML = `
            <p>${esc(article.excerpt || '')}</p>
            ${link ? `<p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:700;">Megnyitás új lapon →</a></p>` : ''}
          `;
        }
      }
    }

    function openStoryGroup(groupItem, cardIdx = null, selectedRelIdx = -1) {
      lastOpenedIndex = cardIdx;
      const allVersions = [groupItem, ...(Array.isArray(groupItem.related) ? groupItem.related : [])];
      const activeVersionIndex = selectedRelIdx >= 0 && selectedRelIdx + 1 < allVersions.length
        ? selectedRelIdx + 1
        : 0;

      if (allVersions.length > 1) {
        readerSources.style.display = 'flex';
        readerSources.innerHTML = allVersions.map((v, i) => `
          <button class="reader-source-pill ${i === activeVersionIndex ? 'active' : ''}" data-vidx="${i}">
            ${esc(v.source || `Forrás ${i + 1}`)}
          </button>
        `).join('');

        readerSources.querySelectorAll('.reader-source-pill').forEach((pill) => {
          pill.addEventListener('click', () => {
            const vIdx = Number(pill.dataset.vidx);
            readerSources.querySelectorAll('.reader-source-pill').forEach((p) => p.classList.remove('active'));
            pill.classList.add('active');
            loadSingleArticleInReader(allVersions[vIdx]);
          });
        });
      } else {
        readerSources.style.display = 'none';
        readerSources.innerHTML = '';
      }

      readerOverlay.classList.remove('dragging');
      readerOverlay.style.transform = '';
      readerOverlay.classList.add('open');
      readerBackdrop.classList.add('open');
      readerOverlay.setAttribute('aria-hidden', 'false');

      updatePager();
      loadSingleArticleInReader(allVersions[activeVersionIndex]);
    }

    // ---- Lapozás a cikkek között ----
    function hasNeighbor(dir) {
      if (lastOpenedIndex === null) return false;
      const n = lastOpenedIndex + dir;
      return n >= 0 && n < readerList.length;
    }

    function updatePager() {
      const show = lastOpenedIndex !== null && readerList.length > 1;
      readerPager.hidden = !show;
      if (!show) return;
      readerPos.textContent = `${lastOpenedIndex + 1} / ${readerList.length}`;
      readerPrev.disabled = !hasNeighbor(-1);
      readerNext.disabled = !hasNeighbor(1);
    }

    function pageTo(dir) {
      if (!readerOverlay.classList.contains('open') || !hasNeighbor(dir)) return false;
      const n = lastOpenedIndex + dir;
      openStoryGroup(readerList[n], n);
      readerBody.classList.remove('slide-next', 'slide-prev');
      void readerBody.offsetWidth; // az animáció újraindításához
      readerBody.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
      return true;
    }

    readerPrev.addEventListener('click', () => pageTo(-1));
    readerNext.addEventListener('click', () => pageTo(1));

    // ---- Érintés: balra/jobbra húzás = lapozás; a bal szélről indított jobbra húzás = bezárás (mobil) ----
    const EDGE_PX = 28;
    let gTracking = false;
    let gMode = null; // 'close' | 'page'
    let gStartX = 0;
    let gStartY = 0;
    let gStartT = 0;
    let gDx = 0;
    let pagingBusy = false;

    readerOverlay.addEventListener('touchstart', (e) => {
      if (!readerOverlay.classList.contains('open') || e.touches.length !== 1 || pagingBusy) return;
      if (e.target.closest('.reader-sources') || e.target.closest('.reader-header')) return;
      gTracking = true;
      gMode = null;
      gDx = 0;
      gStartX = e.touches[0].clientX;
      gStartY = e.touches[0].clientY;
      gStartT = Date.now();
      readerOverlay.classList.remove('dragging');
    }, { passive: true });

    readerOverlay.addEventListener('touchmove', (e) => {
      if (!gTracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - gStartX;
      const dy = e.touches[0].clientY - gStartY;

      if (!gMode) {
        // Függőleges mozdulat: sima görgetés, nem nyúlunk hozzá.
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          gTracking = false;
          return;
        }
        if (!(Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3)) return;

        if (!isDesktopView() && gStartX <= EDGE_PX && dx > 0) {
          gMode = 'close';
          readerOverlay.classList.add('dragging');
        } else {
          gMode = 'page';
          readerBody.style.transition = 'none';
        }
      }

      if (e.cancelable) e.preventDefault();
      gDx = dx;

      if (gMode === 'close') {
        gDx = Math.max(0, dx);
        readerOverlay.style.transform = `translateX(${gDx}px)`;
      } else {
        // Ha nincs ilyen irányban szomszéd, csak "rugózik" (ellenállás).
        const can = hasNeighbor(dx < 0 ? 1 : -1);
        readerBody.style.transform = `translateX(${can ? dx : dx * 0.25}px)`;
      }
    }, { passive: false });

    function finishGesture() {
      const mode = gMode;
      gTracking = false;
      gMode = null;
      if (!mode) return;

      if (mode === 'close') {
        const threshold = Math.max(95, window.innerWidth * 0.28);
        readerOverlay.classList.remove('dragging');
        readerOverlay.style.transform = '';
        if (gDx >= threshold) hideReader({ returnToCard: true });
        return;
      }

      const dir = gDx < 0 ? 1 : -1;
      const dist = Math.abs(gDx);
      const speed = dist / Math.max(1, Date.now() - gStartT);
      const commit = hasNeighbor(dir) && (dist >= Math.max(80, window.innerWidth * 0.22) || (dist > 40 && speed > 0.5));

      if (!commit) {
        // Visszaugrik a helyére.
        readerBody.style.transition = 'transform 0.2s ease';
        readerBody.style.transform = '';
        setTimeout(() => { readerBody.style.transition = ''; }, 230);
        return;
      }

      // Az aktuális cikk kicsúszik, majd az új becsúszik.
      pagingBusy = true;
      readerBody.style.transition = 'transform 0.16s ease, opacity 0.16s ease';
      readerBody.style.transform = `translateX(${dir > 0 ? '-' : ''}${Math.round(window.innerWidth * 0.5)}px)`;
      readerBody.style.opacity = '0';
      setTimeout(() => {
        readerBody.style.transition = 'none';
        readerBody.style.transform = '';
        readerBody.style.opacity = '';
        pageTo(dir);
        pagingBusy = false;
        setTimeout(() => { readerBody.style.transition = ''; }, 30);
      }, 170);
    }

    readerOverlay.addEventListener('touchend', finishGesture, { passive: true });
    readerOverlay.addEventListener('touchcancel', finishGesture, { passive: true });

    closeReader.addEventListener('click', () => hideReader({ returnToCard: true }));
    readerBackdrop.addEventListener('click', () => hideReader({ returnToCard: false }));

    // Asztali billentyűparancsok (Escape: bezárás, R: frissítés, 1-4: rovatok)
    document.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

      if (e.key === 'Escape' && readerOverlay.classList.contains('open')) {
        hideReader({ returnToCard: false });
        return;
      }

      if (readerOverlay.classList.contains('open')) {
        if (e.key === 'ArrowRight' && pageTo(1)) e.preventDefault();
        else if (e.key === 'ArrowLeft' && pageTo(-1)) e.preventDefault();
      }

      if (!readerOverlay.classList.contains('open')) {
        if (e.key === '/' && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          openSearchBar();
        } else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey) {
          if (searchMode) runSearch(currentQuery, true);
          else loadFeed(currentCategory, true);
        } else if (['1', '2', '3', '4'].includes(e.key)) {
          const tabBtns = Array.from(tabs.querySelectorAll('.tab'));
          const targetTab = tabBtns[Number(e.key) - 1];
          if (targetTab) targetTab.click();
        }
      }
    });

    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      if (searchMode || !searchForm.hidden) leaveSearch({ reload: false });
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      loadFeed(btn.dataset.cat);
    });

    refreshBtn.addEventListener('click', () => {
      if (searchMode) runSearch(currentQuery, true);
      else loadFeed(currentCategory, true);
    });

    searchBtn.addEventListener('click', () => {
      if (searchForm.hidden) openSearchBar();
      else leaveSearch();
    });

    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      runSearch(searchInput.value);
      searchInput.blur(); // iPhone: a billentyűzet elbújik, látszanak a találatok
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') leaveSearch();
    });

    searchInfo.addEventListener('click', (e) => {
      if (e.target.closest('#searchClear')) leaveSearch();
    });

    loadFeed('top').then(() => prefetchOtherCategories());

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      });
    }
  
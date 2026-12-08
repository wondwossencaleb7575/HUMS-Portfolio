/* ==========================================================================
   Haramaya University Model School — public website script
   Reads public content from Supabase (REST, read-only) and renders each page.
   Content is cached in the browser so repeat visits appear instantly, then
   refreshed from the database in the background.
   ========================================================================== */
(() => {
  'use strict';

  const CFG = window.HUMS_CONFIG || {};
  const MEDIA = window.HUMS_MEDIA || {};
  const REST = CFG.supabaseUrl ? CFG.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/' : '';
  const PAGE = document.body.dataset.page || '';
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NUM = new Intl.NumberFormat('en-US');

  /* ── Small helpers ───────────────────────────────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** Allow relative paths and http(s) URLs only (blocks javascript:, data:, etc.). */
  function safeUrl(url) {
    const u = String(url ?? '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return '';
    return u.replace(/^\/+/, '');
  }

  function formatDate(dateStr, opts = { year: 'numeric', month: 'long', day: 'numeric' }) {
    if (!dateStr) return '';
    const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
    return isNaN(d) ? String(dateStr) : d.toLocaleDateString('en-US', opts);
  }

  /** Keep ranges such as "Grades 7–12" on one line (word joiners around the dash). */
  const nb = s => esc(s).replace(/(\d)\s*([–-])\s*(\d)/g, '$1\u2060$2\u2060$3');

  function excerpt(text, max = 180) {
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    return t.slice(0, t.lastIndexOf(' ', max)).replace(/[,;:.\s]+$/, '') + '…';
  }

  function splitSentences(text) {
    return String(text ?? '').replace(/\s+/g, ' ').trim()
      .split(/(?<=[.!?])\s+(?=[A-Z(“"])/).filter(Boolean);
  }

  function languagesOf(str) {
    return String(str ?? '').split(/\s*(?:&|,|\band\b|\/)\s*/i)
      .map(s => s.trim()).filter(s => s && !/^[—–-]+$/.test(s));
  }

  /* ── Responsive images ───────────────────────────────────────────────── */
  const MEDIA_LC = {};
  Object.keys(MEDIA).forEach(k => { MEDIA_LC[k.toLowerCase()] = MEDIA[k]; });

  /** Photos that were replaced by a better-framed version: old filename → new file. */
  const IMAGE_ALIASES = { 'seyoum.jpg': 'seyoum-shega.jpg' };

  /** Returns { src, srcset, w, h } using optimized WebP renditions when they exist. */
  function imageSources(url) {
    const raw = safeUrl(url);
    const src = IMAGE_ALIASES[raw.toLowerCase()] || raw;
    if (!src) return null;
    if (/^https?:/i.test(src)) return { src, srcset: '', fallback: src };
    const name = src.split('/').pop().split('?')[0];
    const m = MEDIA_LC[name.toLowerCase()];
    if (!m) return { src, srcset: '', fallback: src };
    const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    const srcset = m.w.map(w => `media/${stem}-${w}.webp ${w}w`).join(', ');
    const mid = m.w[Math.min(1, m.w.length - 1)];
    return { src: `media/${stem}-${mid}.webp`, srcset, fallback: src, w: 1280, h: Math.round(1280 / m.r) };
  }

  /** For round portraits: zoom in on the person's face using the focal point stored in media/manifest.js. */
  function faceCropStyle(url) {
    const u = safeUrl(url);
    if (!u || /^https?:/i.test(u)) return '';
    const m = MEDIA_LC[u.split('/').pop().toLowerCase()];
    if (!m || !m.f) return '';
    const [cx, cy, fh] = m.f; const r = m.r;
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    const side = Math.min(1, r, fh / 0.36);             // face fills ~36% of the circle
    const x = clamp(cx * r, side / 2, r - side / 2);
    const y = clamp(cy + 0.12 * side, side / 2, 1 - side / 2);  // eyes a little above centre
    const pct = n => (n * 100).toFixed(2) + '%';
    return `position:absolute;max-width:none;object-fit:fill;width:${pct(r / side)};height:${pct(1 / side)};left:${pct(-(x - side / 2) / side)};top:${pct(-(y - side / 2) / side)}`;
  }

  function imgTag(url, { alt = '', sizes = '100vw', eager = false, cls = '', style = '' } = {}) {
    const s = imageSources(url);
    if (!s) return '';
    return `<img src="${esc(s.src)}"${s.srcset ? ` srcset="${esc(s.srcset)}" sizes="${esc(sizes)}"` : ''}`
      + `${s.w ? ` width="${s.w}" height="${s.h}"` : ''} alt="${esc(alt)}"`
      + `${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"`
      + ` data-fallback="${esc(s.fallback)}"${cls ? ` class="${esc(cls)}"` : ''}${style ? ` style="${esc(style)}"` : ''}>`;
  }

  /** Point an existing <img> at a new image (keeps its sizes attribute). */
  function setImg(img, url, alt) {
    const s = imageSources(url);
    if (!img || !s) return;
    const current = img.dataset.fallback || img.getAttribute('src');
    if (current === s.fallback) { if (alt != null) img.alt = alt; return; }
    img.removeAttribute('srcset');
    if (s.srcset) img.srcset = s.srcset;
    img.src = s.src;
    img.dataset.fallback = s.fallback;
    delete img.dataset.triedFallback; delete img.dataset.caseRetry;
    if (alt != null) img.alt = alt;
  }

  // Image safety net: optimized copy missing → original file; wrong letter case → lowercase name.
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    const fb = img.dataset.fallback;
    if (fb && !img.dataset.triedFallback && img.getAttribute('src') !== fb) {
      img.dataset.triedFallback = '1';
      img.removeAttribute('srcset');
      img.src = fb;
      return;
    }
    const src = img.getAttribute('src') || '';
    if (!img.dataset.caseRetry && !/^(data|blob|https?):/i.test(src)) {
      const fixed = src.replace(/[^/]+$/, n => n.toLowerCase());
      if (fixed !== src) { img.dataset.caseRetry = '1'; img.src = fixed; return; }
    }
    img.classList.add('is-broken');
    const frame = img.closest('[data-initials]');
    if (frame && !frame.querySelector('.staff-initials')) {
      frame.insertAdjacentHTML('beforeend', `<span class="staff-initials" aria-hidden="true">${esc(frame.dataset.initials)}</span>`);
      img.style.visibility = 'hidden';
    }
  }, true);

  /* ── Data access (public, read-only) ─────────────────────────────────── */
  async function api(path, { method = 'GET', body, timeout = 15000 } = {}) {
    if (!REST) throw new Error('Database is not configured');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(REST + path, {
        method,
        headers: { apikey: CFG.supabaseKey, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      if (!res.ok) {
        const err = new Error((json && (json.message || json.error_description || json.error)) || `Request failed (${res.status})`);
        err.status = res.status; err.code = json && json.code;
        throw err;
      }
      return json;
    } catch (e) {
      if (e.name === 'AbortError') { const t = new Error('The request timed out'); t.status = 0; throw t; }
      if (e instanceof TypeError) { const n = new Error('Network error'); n.status = 0; throw n; }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  const CACHE_PREFIX = 'hums:v2:';
  function cacheGet(key) {
    try { const raw = localStorage.getItem(CACHE_PREFIX + key); return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
  }
  function cacheSet(key, value) {
    try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value)); } catch { /* storage full or blocked — fine */ }
  }

  const QUERIES = {
    content:   'site_content?select=key,value',
    news:      'news?select=id,date,title,description,image_url&order=date.desc,id.desc',
    staff:     'staff?select=*&order=sort_order.asc,id.asc',
    metrics:   'academic_metrics?select=*&order=sort_order.asc,id.asc',
    programs:  'program_lists?select=*&order=sort_order.asc,id.asc',
    galleries: 'galleries?select=*&order=sort_order.asc,id.asc',
  };
  const resources = {};

  /**
   * resource('news').use(render) — render(data) runs immediately with cached data
   * (if any) and again when fresh data differs. On failure without cache,
   * render(null, error) runs so the page can show an empty/error state.
   */
  function resource(key) {
    if (resources[key]) return resources[key];
    const subs = [];
    let value = cacheGet(key);
    const r = {
      use(fn) { subs.push(fn); if (value !== undefined) safeRun(fn, value); return r; },
      get value() { return value; },
    };
    const safeRun = (fn, v, err) => { try { fn(v, err); } catch (e) { console.error('[HUMS] render error', key, e); } };
    r.ready = api(QUERIES[key]).then((fresh) => {
      const changed = JSON.stringify(fresh) !== JSON.stringify(value);
      value = fresh || [];
      cacheSet(key, value);
      if (changed) subs.forEach(fn => safeRun(fn, value));
      return value;
    }).catch((err) => {
      console.error(`[HUMS] Could not load ${key}:`, err.message);
      if (value === undefined) subs.forEach(fn => safeRun(fn, null, err));
      return value ?? null;
    });
    resources[key] = r;
    return r;
  }

  function contentMap(rows) {
    const map = {};
    (rows || []).forEach(r => { if (r && r.key) map[r.key] = r.value ?? ''; });
    return map;
  }

  /* ── Reveal on scroll, counters, bars ────────────────────────────────── */
  let revealObserver = null;
  function scanReveals(root = document) {
    const els = $$('[data-reveal]:not(.is-in)', root).concat($$('[data-count]:not([data-counted]), .bar-fill[data-w]:not([data-done])', root));
    if (!('IntersectionObserver' in window) || REDUCED) {
      els.forEach(activate);
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) { activate(en.target); revealObserver.unobserve(en.target); }
        });
      }, { rootMargin: '0px 0px 6% 0px', threshold: 0.01 });
    }
    els.forEach(el => revealObserver.observe(el));
  }

  function activate(el) {
    if (el.hasAttribute('data-reveal')) el.classList.add('is-in');
    if (el.hasAttribute('data-count') && !el.dataset.counted) countUp(el);
    if (el.classList.contains('bar-fill') && !el.dataset.done) { el.dataset.done = '1'; el.style.width = el.dataset.w + '%'; }
  }

  function countUp(el) {
    el.dataset.counted = '1';
    const target = Number(el.dataset.count) || 0;
    if (REDUCED || target < 10) { el.textContent = NUM.format(target); return; }
    const dur = 1100; const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      el.textContent = NUM.format(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ── Header, menu, navigation ────────────────────────────────────────── */
  function initHeader() {
    const header = $('.site-header');
    if (!header) return;
    const solidStart = document.body.classList.contains('header-solid-start');
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      header.classList.toggle('is-solid', solidStart || y > 40);
      const hide = y > 480 && y > lastY + 4 && !document.body.classList.contains('menu-open');
      const show = y < lastY - 4 || y < 480;
      if (hide) { header.classList.add('is-hidden'); document.body.classList.add('header-hidden'); }
      else if (show) { header.classList.remove('is-hidden'); document.body.classList.remove('header-hidden'); }
      lastY = y;
    };
    onScroll();
    // At most one header update per frame
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; onScroll(); });
    }, { passive: true });

    // Mobile menu
    const toggle = $('.menu-toggle');
    const menu = $('#mobile-menu');
    if (toggle && menu) {
      const setOpen = (open) => {
        document.body.classList.toggle('menu-open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.querySelector('.label').textContent = open ? 'Close' : 'Menu';
        menu.inert = !open;
        if (open) { const first = menu.querySelector('a'); first && setTimeout(() => first.focus(), 60); }
      };
      menu.inert = true;
      toggle.addEventListener('click', () => setOpen(!document.body.classList.contains('menu-open')));
      menu.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setOpen(false); toggle.focus(); }
      });
      window.matchMedia('(min-width: 1040px)').addEventListener('change', (mq) => { if (mq.matches) setOpen(false); });
    }

    // Current page in navigation
    const file = (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';
    const current = file === 'article' ? 'news' : file;
    $$('.nav-list a, .mobile-menu a').forEach((a) => {
      const href = (a.getAttribute('href') || '').replace(/\.html$/, '').replace(/^\.\//, '');
      if (href === current || (current === 'index' && (href === '' || href === 'index'))) a.setAttribute('aria-current', 'page');
    });

    $$('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });
  }

  function initSubnav() {
    const links = $$('.subnav a[href^="#"]');
    if (!links.length || !('IntersectionObserver' in window)) return;
    const map = new Map();
    links.forEach((a) => { const t = document.getElementById(a.getAttribute('href').slice(1)); if (t) map.set(t, a); });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          links.forEach(l => l.classList.remove('is-active'));
          const a = map.get(en.target);
          if (a) {
            a.classList.add('is-active');
            // Scroll only the menu strip sideways, never the page itself
            const strip = a.closest('ul');
            if (strip && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: a.offsetLeft - (strip.clientWidth - a.offsetWidth) / 2, behavior: REDUCED ? 'auto' : 'smooth' });
          }
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    map.forEach((_, t) => io.observe(t));
  }

  /* ── Lightbox ─────────────────────────────────────────────────────────── */
  const lightbox = (() => {
    let box, imgEl, capEl, countEl, items = [], index = 0, opener = null;
    function build() {
      box = document.createElement('div');
      box.className = 'lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', 'Photo viewer');
      box.innerHTML = `
        <button class="lightbox-btn lightbox-close" type="button" aria-label="Close photo viewer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        <figure><img alt=""></figure>
        <div class="lightbox-bar">
          <div><div class="lightbox-count"></div><p class="lightbox-caption"></p></div>
          <div class="lightbox-nav">
            <button class="lightbox-btn" type="button" data-dir="-1" aria-label="Previous photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg></button>
            <button class="lightbox-btn" type="button" data-dir="1" aria-label="Next photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg></button>
          </div>
        </div>`;
      document.body.appendChild(box);
      imgEl = $('figure img', box); capEl = $('.lightbox-caption', box); countEl = $('.lightbox-count', box);
      $('.lightbox-close', box).addEventListener('click', close);
      $$('[data-dir]', box).forEach(b => b.addEventListener('click', () => go(Number(b.dataset.dir))));
      box.addEventListener('click', (e) => { if (e.target === box || e.target.tagName === 'FIGURE') close(); });
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowRight') go(1);
        else if (e.key === 'ArrowLeft') go(-1);
        else if (e.key === 'Tab') {
          const f = $$('button', box); const first = f[0]; const last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      });
      let sx = null;
      box.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
      box.addEventListener('touchend', (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); sx = null; });
    }
    function show() {
      const it = items[index];
      const s = imageSources(it.url);
      imgEl.removeAttribute('srcset');
      if (s.srcset) { imgEl.srcset = s.srcset; imgEl.sizes = '100vw'; }
      imgEl.src = s.src; imgEl.dataset.fallback = s.fallback; delete imgEl.dataset.triedFallback;
      imgEl.alt = it.caption || 'School photograph';
      capEl.textContent = it.caption || '';
      countEl.textContent = items.length > 1 ? `${index + 1} / ${items.length}` : '';
      $$('[data-dir]', box).forEach(b => { b.hidden = items.length < 2; });
    }
    function go(d) { index = (index + d + items.length) % items.length; show(); }
    function open(list, i, from) {
      if (!box) build();
      items = list; index = i; opener = from || null;
      show();
      box.classList.add('is-open');
      document.body.style.overflow = 'hidden';
      $('.lightbox-close', box).focus();
    }
    function close() {
      box.classList.remove('is-open');
      document.body.style.overflow = '';
      if (opener) opener.focus();
    }
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lb-group]');
      if (!btn) return;
      e.preventDefault();
      const group = $$(`[data-lb-group="${CSS.escape(btn.dataset.lbGroup)}"]`);
      open(group.map(b => ({ url: b.dataset.lbSrc, caption: b.dataset.lbCaption })), group.indexOf(btn), btn);
    });
    return { open };
  })();

  /* ── Shared content (logo, footer, contact details) ──────────────────── */
  function applyFields(c) {
    $$('[data-field]').forEach((el) => {
      const key = el.dataset.field;
      const v = c[key];
      if (v == null || String(v).trim() === '') return;
      if (key === 'contact_address') { el.textContent = String(v).includes('\n') ? v : String(v).replace(/,\s*/, ',\n'); return; }
      el.textContent = v;
    });
    if (c.contact_phone) {
      $$('[data-link="phone"]').forEach((a) => {
        a.href = 'tel:' + c.contact_phone.replace(/[^\d+]/g, '');
        if (a.dataset.keepText == null) a.textContent = c.contact_phone.trim().replace(/ /g, '\u00a0');
      });
    }
    if (c.contact_email && /^[^@\s]+@[^@\s]+$/.test(c.contact_email.trim())) {
      $$('[data-link="email"]').forEach((a) => {
        a.href = 'mailto:' + c.contact_email.trim();
        if (a.dataset.keepText == null) a.textContent = c.contact_email.trim();
      });
    }
    const logo = safeUrl(c.site_logo);
    if (logo && logo.toLowerCase() !== 'haramayalogo.jpg') {
      $$('img[data-logo]').forEach((img) => { img.src = logo; img.removeAttribute('srcset'); });
    }
  }

  function showConfigNotice() {
    const bar = document.createElement('div');
    bar.className = 'notice-bar';
    bar.textContent = 'This site is not yet connected to its database — set supabaseUrl and supabaseKey in config.js.';
    document.body.prepend(bar);
  }

  /* ── Metrics helpers ──────────────────────────────────────────────────── */
  function metricTotals(rows) {
    const list = rows || [];
    const sum = g => list.filter(m => m.metric_group === g).reduce((a, m) => a + (Number(m.count_value) || 0), 0);
    return { students: sum('students'), staff: sum('staff') };
  }

  function barList(rows, unitLabel) {
    const total = rows.reduce((a, m) => a + (Number(m.count_value) || 0), 0) || 1;
    const max = Math.max(...rows.map(m => Number(m.count_value) || 0), 1);
    return `<ul class="bar-list">${rows.map((m) => {
      const v = Number(m.count_value) || 0;
      const share = Math.round((v / total) * 100);
      return `<li class="bar-row">
        <span class="bar-label">${nb(m.category_name)}</span>
        <span class="bar-value">${NUM.format(v)}<small>${share}%</small></span>
        <span class="bar-track" role="img" aria-label="${esc(m.category_name)}: ${NUM.format(v)} ${esc(unitLabel)}, ${share}% of total"><span class="bar-fill" data-w="${((v / max) * 100).toFixed(1)}"></span></span>
      </li>`;
    }).join('')}</ul>`;
  }

  function renderDistribution(target, rows) {
    if (!target) return;
    const students = (rows || []).filter(m => m.metric_group === 'students');
    const staff = (rows || []).filter(m => m.metric_group === 'staff');
    const t = metricTotals(rows);
    if (!students.length && !staff.length) { target.innerHTML = '<p class="empty-state">Enrolment figures will appear here once published.</p>'; return; }
    target.innerHTML = `
      ${students.length ? `<div class="dist-panel"><h3>Students by program <span>${NUM.format(t.students)} total</span></h3>${barList(students, 'students')}</div>` : ''}
      ${staff.length ? `<div class="dist-panel"><h3>Staff by section <span>${NUM.format(t.staff)} total</span></h3>${barList(staff, 'staff')}</div>` : ''}`;
    scanReveals(target);
  }

  /* ── Program helpers ─────────────────────────────────────────────────── */
  const PROGRAM_IMAGE_FALLBACK = [
    [/day\s*-?care/i, 'kids1.jpg'], [/kinder|\bkg\b/i, 'kgstudents1.jpg'],
    [/grades?\s*1\b|primary/i, '4th.jpg'], [/grades?\s*(7|9)|secondary/i, '10th.jpg'],
  ];
  function programImage(p) {
    if (p.image_url) return p.image_url;
    const hit = PROGRAM_IMAGE_FALLBACK.find(([re]) => re.test(p.program_title || ''));
    return hit ? hit[1] : 'students.jpg';
  }
  function programAnchor(p) {
    const t = p.program_title || '';
    if (/day\s*-?care/i.test(t)) return 'academics.html#daycare';
    if (/kinder|\bkg\b/i.test(t)) return 'academics.html#kindergarten';
    return 'academics.html#grades';
  }

  function renderProgramCards(target, rows) {
    if (!target) return;
    if (!rows || !rows.length) { target.innerHTML = '<p class="empty-state">Program information is being updated.</p>'; return; }
    target.innerHTML = rows.map((p, i) => `
      <a class="program-card" href="${programAnchor(p)}" data-reveal style="--d:${(i * 0.08).toFixed(2)}s">
        <div class="frame">${imgTag(programImage(p), { alt: p.program_title, sizes: '(min-width:1100px) 25vw, (min-width:640px) 50vw, 100vw' })}</div>
        <div class="program-card-body">
          <span class="program-num">${String(i + 1).padStart(2, '0')}</span>
          <h3>${nb(p.program_title)}</h3>
          <p>${esc(p.description)}</p>
          ${languagesOf(p.languages).length ? `<div class="lang-tags">${languagesOf(p.languages).map(l => `<span class="lang-tag">${esc(l)}</span>`).join('')}</div>` : ''}
        </div>
      </a>`).join('');
    scanReveals(target);
  }

  /* ── Gallery helpers ─────────────────────────────────────────────────── */
  /** Tile classes that always fill complete rows of the 4-column mosaic (2 columns on phones). */
  function mosaicLayout(n) {
    const out = [];
    const full = Math.floor(n / 5);
    for (let c = 0; c < full; c++) out.push(c % 2 ? 'span-2x2 at-right' : 'span-2x2', '', '', '', '');
    const r = n % 5;
    out.push(...({ 0: [], 1: ['span-full'], 2: ['span-2', 'span-2'], 3: ['span-2', '', ''], 4: ['', '', '', ''] })[r]);
    return out;
  }
  function renderMosaic(target, items, group) {
    if (!target) return;
    if (!items || !items.length) { target.innerHTML = '<p class="empty-state" style="grid-column:1/-1">Photos coming soon.</p>'; return; }
    const layout = mosaicLayout(items.length);
    target.innerHTML = items.map((g, i) => `
      <button type="button" class="mosaic-item ${layout[i]}" data-reveal="fade" style="--d:${(i % 4 * 0.06).toFixed(2)}s"
        data-lb-group="${esc(group)}" data-lb-src="${esc(safeUrl(g.image_url))}" data-lb-caption="${esc(g.description)}" aria-label="View photo: ${esc(g.description || 'school photograph')}">
        ${imgTag(g.image_url, { alt: g.description || 'School photograph', sizes: '(min-width:760px) 50vw, 100vw' })}
        ${g.description ? `<span class="cap">${esc(excerpt(g.description, 110))}</span>` : ''}
      </button>`).join('');
    scanReveals(target);
  }

  function renderPhotoGrid(target, items, group) {
    if (!target) return;
    if (!items || !items.length) { target.innerHTML = '<p class="empty-state" style="grid-column:1/-1">Photos coming soon.</p>'; return; }
    target.innerHTML = items.map((g, i) => {
      const wide = /group photo/i.test(g.description || '');
      return `<button type="button" class="mosaic-item${wide ? ' is-wide' : ''}" data-reveal="fade" style="--d:${(i % 3 * 0.06).toFixed(2)}s"
        data-lb-group="${esc(group)}" data-lb-src="${esc(safeUrl(g.image_url))}" data-lb-caption="${esc(g.description)}" aria-label="View photo: ${esc(g.description || 'school photograph')}">
        ${imgTag(g.image_url, { alt: g.description || 'School photograph', sizes: wide ? '100vw' : '(min-width:900px) 33vw, 50vw' })}
        ${g.description ? `<span class="cap">${esc(g.description)}</span>` : ''}
      </button>`;
    }).join('');
    scanReveals(target);
  }

  /* ── News helpers ────────────────────────────────────────────────────── */
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const articleUrl = n => `article.html?id=${encodeURIComponent(n.id)}`;

  function newsCard(n, i = 0) {
    const hasImg = !!safeUrl(n.image_url);
    return `<a class="news-card${hasImg ? '' : ' news-card--text'}" href="${articleUrl(n)}" data-reveal style="--d:${(i % 3 * 0.07).toFixed(2)}s">
      ${hasImg ? `<div class="frame">${imgTag(n.image_url, { alt: '', sizes: '(min-width:1100px) 33vw, (min-width:700px) 50vw, 100vw' })}</div>` : ''}
      <div class="news-meta"><time datetime="${esc(n.date)}">${esc(formatDate(n.date))}</time></div>
      <h3>${esc(n.title)}</h3>
      <p class="clamp-3">${esc(excerpt(n.description, 220))}</p>
    </a>`;
  }

  /* ======================================================================
     PAGES
     ====================================================================== */

  function pageHome() {
    resource('content').use((rows) => {
      if (!rows) return;
      const c = contentMap(rows);
      // Hero
      const h = $('[data-hero-title]');
      if (h && c.hero_headline) {
        const words = c.hero_headline.trim().split(/\s+/);
        h.textContent = '';
        if (words.length > 1) {
          h.append(document.createTextNode(words.slice(0, -1).join(' ') + ' '));
          const em = document.createElement('span'); em.className = 'accent'; em.textContent = words[words.length - 1];
          h.append(em);
        } else h.textContent = words[0];
      }
      if (c.hero_bg_image) setImg($('[data-hero-img]'), c.hero_bg_image);
      const year = (String(c.history_text || '').match(/\b(1[89]\d{2}|20\d{2})\b/) || [])[1];
      if (year) $$('[data-founded]').forEach(el => { el.textContent = year; });

      // Introduction
      const sentences = splitSentences(String(c.history_text || '').split('\n')[0]);
      if (sentences.length) {
        const lead = $('[data-intro-lead]');
        if (lead) lead.textContent = sentences[0];
        const body = $('[data-intro-body]');
        if (body && sentences.length > 1) body.textContent = sentences.slice(1, 3).join(' ');
      }
      // Director
      if (c.director_photo) setImg($('[data-director-img]'), c.director_photo, c.director_name || 'School Director');
    });

    resource('metrics').use((rows) => {
      if (!rows) return;
      const t = metricTotals(rows);
      $$('[data-stat="students"]').forEach((el) => { el.dataset.count = t.students; delete el.dataset.counted; el.textContent = NUM.format(t.students); });
      $$('[data-stat="staff"]').forEach((el) => { el.dataset.count = t.staff; delete el.dataset.counted; el.textContent = NUM.format(t.staff); });
      $$('[data-stat-wrap]').forEach(el => { el.hidden = false; });
      renderDistribution($('[data-distribution]'), rows);
      scanReveals();
    });

    resource('programs').use((rows, err) => {
      renderProgramCards($('[data-programs="home"]'), rows);
      $$('[data-stat="programs"]').forEach((el) => { if (rows && rows.length) el.textContent = rows.length; });
      if (err) $('[data-programs="home"]').innerHTML = '<p class="empty-state">Program information could not be loaded right now.</p>';
    });

    resource('galleries').use((rows) => {
      renderMosaic($('[data-gallery="homepage_wide"]'), (rows || []).filter(g => g.section_key === 'homepage_wide'), 'home');
    });

    resource('news').use((rows, err) => {
      const wrap = $('[data-news="home"]');
      if (!wrap) return;
      if (!rows || !rows.length) { wrap.innerHTML = `<p class="empty-state">${err ? 'News could not be loaded right now.' : 'No news has been published yet.'}</p>`; return; }
      const featured = rows.find(n => safeUrl(n.image_url)) || rows[0];
      const rest = rows.filter(n => n !== featured).slice(0, 3);
      wrap.innerHTML = `
        <a class="news-feature" href="${articleUrl(featured)}" data-reveal>
          ${safeUrl(featured.image_url) ? `<div class="frame">${imgTag(featured.image_url, { alt: '', sizes: '(min-width:1000px) 58vw, 100vw' })}</div>` : ''}
          <div>
            <div class="news-meta"><span class="tag">Featured</span><time datetime="${esc(featured.date)}">${esc(formatDate(featured.date))}</time></div>
            <h3 style="margin-top:.8rem">${esc(featured.title)}</h3>
            <p class="clamp-3" style="margin-top:.8rem">${esc(excerpt(featured.description, 240))}</p>
          </div>
        </a>
        <div class="news-list">
          ${rest.map((n, i) => `
            <a class="news-item${safeUrl(n.image_url) ? '' : ' news-item--text'}" href="${articleUrl(n)}" data-reveal style="--d:${(0.1 + i * 0.08).toFixed(2)}s">
              <div>
                <div class="news-meta"><time datetime="${esc(n.date)}">${esc(formatDate(n.date))}</time></div>
                <h3>${esc(n.title)}</h3>
              </div>
              ${safeUrl(n.image_url) ? `<div class="frame">${imgTag(n.image_url, { alt: '', sizes: '112px' })}</div>` : ''}
            </a>`).join('')}
          <div style="padding-top:1.5rem"><a class="link-arrow" href="news.html">All news &amp; events ${ARROW}</a></div>
        </div>`;
      scanReveals(wrap);
    });
  }

  function pageAbout() {
    resource('content').use((rows) => {
      if (!rows) return;
      const c = contentMap(rows);
      if (c.history_image) setImg($('[data-history-img]'), c.history_image);

      // History → timeline (first paragraph) + remaining text and program list
      const text = String(c.history_text || '').trim();
      const tl = $('[data-timeline]');
      if (tl && text) {
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        const first = lines[0] || '';
        const sentences = splitSentences(first);
        let chapter = 0;
        tl.innerHTML = sentences.map((s, i) => {
          const year = (s.match(/\b(1[89]\d{2}|20\d{2})\b/) || [])[1];
          let label;
          if (year) label = `<span class="when">Founded</span><span class="when big">${esc(year)}</span>`;
          else if (/^currently|^today|^now\b/i.test(s)) label = '<span class="when">Today</span>';
          else if (/^initially|^at first|^originally/i.test(s)) label = '<span class="when">The early years</span>';
          else if (/^since its founding/i.test(s)) label = '<span class="when">A lasting commitment</span>';
          else label = `<span class="when">Chapter ${String(++chapter + 1).padStart(2, '0')}</span>`;
          return `<li class="${year ? 'is-key' : ''}" data-reveal style="--d:${(i * 0.08).toFixed(2)}s">${label}<p>${esc(s)}</p></li>`;
        }).join('');
        const more = $('[data-history-more]');
        if (more) {
          const rest = lines.slice(1);
          const bullets = rest.filter(l => /^[•\-*]/.test(l)).map(l => l.replace(/^[•\-*]\s*/, ''));
          const paras = rest.filter(l => !/^[•\-*]/.test(l));
          more.innerHTML = paras.map(p => `<p>${esc(p)}</p>`).join('') + (bullets.length ? `<ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
          more.hidden = !rest.length;
        }
        scanReveals(tl);
      }

      // Values
      const vl = $('[data-values]');
      if (vl && c.values_list) {
        const values = c.values_list.split(',').map(v => v.trim()).filter(Boolean);
        vl.innerHTML = values.map((v, i) => `<li data-reveal style="--d:${(i * 0.06).toFixed(2)}s"><span>${esc(v)}</span></li>`).join('');
        scanReveals(vl);
      }
    });
    resource('programs').use(rows => renderProgramCards($('[data-programs="about"]'), rows));
  }

  function pageAcademics() {
    resource('programs').use((rows) => {
      const idx = $('[data-program-index]');
      if (!idx || !rows) return;
      idx.innerHTML = rows.map((p, i) => `
        <a href="${programAnchor(p).replace('academics.html', '')}" data-reveal style="--d:${(i * 0.06).toFixed(2)}s">
          <span class="n">${String(i + 1).padStart(2, '0')}</span>
          <h3>${nb(p.program_title)}</h3>
          ${languagesOf(p.languages).length ? `<div class="lang-tags">${languagesOf(p.languages).map(l => `<span class="lang-tag">${esc(l)}</span>`).join('')}</div>` : '<span></span>'}
          <p>${esc(p.description)}</p>
        </a>`).join('');
      scanReveals(idx);
    });

    resource('galleries').use((rows) => {
      const by = k => (rows || []).filter(g => g.section_key === k);
      renderPhotoGrid($('[data-gallery="daycare_gallery"]'), by('daycare_gallery'), 'daycare');
      renderPhotoGrid($('[data-gallery="kg_gallery"]'), by('kg_gallery'), 'kg');
      renderPhotoGrid($('[data-gallery="primary_secondary_gallery"]'), by('primary_secondary_gallery'), 'grades');
    });

    resource('metrics').use((rows) => {
      if (!rows) return;
      const fill = (sel, studentRe, staffRe) => {
        const el = $(sel);
        if (!el) return;
        const st = rows.filter(m => m.metric_group === 'students' && studentRe.test(m.category_name));
        const sf = rows.filter(m => m.metric_group === 'staff' && staffRe.test(m.category_name));
        const items = st.concat(sf).map(m => `<div><dt>${esc(m.category_name)}</dt><dd>${NUM.format(m.count_value)} ${m.metric_group === 'staff' ? 'staff' : 'students'}</dd></div>`);
        el.innerHTML = items.join('');
        el.hidden = !items.length;
      };
      fill('[data-meta="daycare"]', /day\s*-?care/i, /day\s*-?care/i);
      fill('[data-meta="kg"]', /kinder|\bkg\b/i, /kinder|\bkg\b/i);
      fill('[data-meta="grades"]', /grade|1\s*[–-]\s*8|9\s*[–-]\s*12/i, /primary|secondary|1\s*[–-]\s*8|9\s*[–-]\s*12/i);
      const t = metricTotals(rows);
      $$('[data-stat="students"]').forEach((el) => { el.dataset.count = t.students; delete el.dataset.counted; el.textContent = NUM.format(t.students); });
      $$('[data-stat="staff"]').forEach((el) => { el.dataset.count = t.staff; delete el.dataset.counted; el.textContent = NUM.format(t.staff); });
      renderDistribution($('[data-distribution]'), rows);
      scanReveals();
    });
  }

  function pageStaff() {
    const LEGACY_HIDDEN = ['Yared', 'Tamru'];            // used only until website_upgrade_migration.sql adds is_visible
    const LEGACY_IMAGES = { 'unkown.jpg': 'bontu.jpg' };  // old filename typo, fixed by the migration
    const initials = n => String(n || '?').replace(/^(mr|mrs|ms|dr|w\/ro|ato)\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

    const card = (p, i, round = false) => `
      <li class="staff-card" data-reveal style="--d:${(i % 4 * 0.06).toFixed(2)}s" data-search="${esc((p.name + ' ' + p.role).toLowerCase())}">
        <div class="frame" data-initials="${esc(initials(p.name))}">${imgTag(LEGACY_IMAGES[p.image_url] || p.image_url, round
          ? { alt: `Portrait of ${p.name}`, sizes: '640px', style: faceCropStyle(LEGACY_IMAGES[p.image_url] || p.image_url) }
          : { alt: `Portrait of ${p.name}`, sizes: '(min-width:1100px) 22vw, (min-width:700px) 30vw, 46vw' }) || `<span class="staff-initials" aria-hidden="true">${esc(initials(p.name))}</span>`}</div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.role)}</p>
      </li>`;

    let all = [];
    const input = $('#staff-search');
    const note = $('[data-staff-results]');
    resource('staff').use((rows, err) => {
      const root = $('[data-staff-root]');
      if (!root) return;
      if (!rows) { root.innerHTML = `<p class="empty-state">${err ? 'The staff directory could not be loaded right now. Please try again later.' : ''}</p>`; return; }
      const hasFlag = rows.some(p => Object.prototype.hasOwnProperty.call(p, 'is_visible'));
      all = rows.filter(p => hasFlag ? p.is_visible !== false : !LEGACY_HIDDEN.some(x => String(p.name).startsWith(x)));

      const directorates = all.filter(p => p.category === 'Directorates');
      const groups = [
        { id: 'directorates', title: 'Directorates', text: 'The executive leadership team guiding HUMS toward academic excellence.', people: directorates, five: true },
        { id: 'unit-leaders', round: true, title: 'Unit Leaders', text: 'The unit leaders who coordinate day-to-day academic and administrative operations.', people: all.filter(p => p.category === 'School Management' && /^unit leader$/i.test(String(p.role).trim())) },
        { id: 'department-heads', round: true, title: 'Department Heads', text: 'Subject specialists leading curriculum delivery and academic excellence across all departments.', people: all.filter(p => p.category === 'School Management' && !/^unit leader$/i.test(String(p.role).trim())) },
      ];

      root.innerHTML = groups.filter(g => g.people.length).map(g => `
        <section class="staff-group" id="${g.id}" aria-labelledby="${g.id}-h">
          <div class="staff-group-head">
            <h2 id="${g.id}-h">${esc(g.title)} <span class="count-pill">${g.people.length}</span></h2>
            <p>${esc(g.text)}</p>
          </div>
          <ul class="staff-grid${g.round ? ' staff-grid--round' : ''}${g.five ? ' staff-grid--five' : ''}">${g.people.map((p, i) => card(p, i, g.round)).join('')}</ul>
        </section>`).join('') || '<p class="empty-state">No staff have been published yet.</p>';
      scanReveals(document);
      applyFilter();
    });

    function applyFilter() {
      if (!input) return;
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      $$('.staff-card').forEach((c) => { const ok = !q || c.dataset.search.includes(q); c.hidden = !ok; if (ok) { shown++; c.classList.add('is-in'); } });
      $$('.staff-group').forEach((g) => { g.hidden = !$$('.staff-card', g).some(c => !c.hidden); });
      if (note) note.textContent = q ? (shown ? `${shown} ${shown === 1 ? 'person matches' : 'people match'} “${input.value.trim()}”.` : `No one matches “${input.value.trim()}”.`) : '';
    }
    input && input.addEventListener('input', applyFilter);
  }

  function pageNews() {
    const params = new URLSearchParams(location.search);
    const input = $('#news-search');
    const chips = $('[data-years]');
    const grid = $('[data-news-grid]');
    const leadEl = $('[data-news-lead]');
    const note = $('[data-news-results]');
    let rows = [];
    let year = params.get('year') || 'all';
    if (input) input.value = params.get('q') || '';

    function render() {
      if (!grid) return;
      const q = (input ? input.value : '').trim().toLowerCase();
      const filtered = rows.filter(n =>
        (year === 'all' || String(n.date).startsWith(year)) &&
        (!q || (n.title + ' ' + n.description).toLowerCase().includes(q)));
      const filtering = q || year !== 'all';
      let list = filtered;
      if (leadEl) {
        const lead = !filtering ? (rows.find(n => safeUrl(n.image_url)) || rows[0]) : null;
        leadEl.hidden = !lead;
        if (lead) {
          list = filtered.filter(n => n !== lead);
          leadEl.href = articleUrl(lead);
          leadEl.innerHTML = `
            ${safeUrl(lead.image_url) ? `<div class="frame" data-reveal="clip">${imgTag(lead.image_url, { alt: '', sizes: '(min-width:960px) 56vw, 100vw', eager: true })}</div>` : ''}
            <div data-reveal>
              <div class="news-meta"><span class="tag">Latest</span><time datetime="${esc(lead.date)}">${esc(formatDate(lead.date))}</time></div>
              <h2>${esc(lead.title)}</h2>
              <p class="clamp-3">${esc(excerpt(lead.description, 280))}</p>
              <p class="mt-2"><span class="link-arrow">Read the story ${ARROW}</span></p>
            </div>`;
        }
      }
      grid.innerHTML = list.map(newsCard).join('');
      if (note) {
        note.textContent = filtering
          ? (filtered.length ? `Showing ${filtered.length} of ${rows.length} stories.` : 'No stories match your search. Try a different word or year.')
          : '';
      }
      scanReveals(document);
      const p = new URLSearchParams();
      if (q) p.set('q', input.value.trim());
      if (year !== 'all') p.set('year', year);
      history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
    }

    resource('news').use((data, err) => {
      if (!data) {
        if (grid) grid.innerHTML = `<p class="empty-state" style="grid-column:1/-1">${err ? 'News could not be loaded right now. Please try again later.' : ''}</p>`;
        if (leadEl) leadEl.hidden = true;
        return;
      }
      rows = data;
      if (!rows.length) { if (grid) grid.innerHTML = '<p class="empty-state" style="grid-column:1/-1">No news has been published yet.</p>'; if (leadEl) leadEl.hidden = true; return; }
      const years = Array.from(new Set(rows.map(n => String(n.date).slice(0, 4)).filter(y => /^\d{4}$/.test(y)))).sort().reverse();
      if (chips) {
        if (!['all', ...years].includes(year)) year = 'all';
        chips.innerHTML = ['all', ...years].map(y => `<button type="button" class="chip" data-year="${y}" aria-pressed="${y === year}">${y === 'all' ? 'All years' : y}</button>`).join('');
      }
      render();
    });

    chips && chips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-year]');
      if (!b) return;
      year = b.dataset.year;
      $$('[data-year]', chips).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      render();
    });
    let t;
    input && input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 160); });
  }

  function pageArticle() {
    const id = new URLSearchParams(location.search).get('id');
    const root = $('[data-article]');
    resource('news').use((rows, err) => {
      if (!root) return;
      if (!rows) { root.innerHTML = `<div class="container container--narrow article-head"><h1>${err ? 'This story could not be loaded' : ''}</h1><p class="lead mt-1">Please check your connection and try again.</p><p class="mt-2"><a class="btn btn--ghost" href="news.html">Back to all news</a></p></div>`; return; }
      const i = rows.findIndex(n => String(n.id) === String(id));
      const n = rows[i];
      if (!n) {
        document.title = 'Story not found — Haramaya University Model School';
        root.innerHTML = `<div class="container container--narrow article-head"><a class="article-back" href="news.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>All news</a><h1>We couldn’t find that story</h1><p class="lead mt-1">It may have been moved or removed. Browse the latest news from HUMS instead.</p><p class="mt-2"><a class="btn" href="news.html">View all news ${ARROW}</a></p></div>`;
        return;
      }
      document.title = `${n.title} — Haramaya University Model School`;
      const desc = excerpt(n.description, 155);
      const setMeta = (sel, attr, val) => { const m = $(sel); if (m) m.setAttribute(attr, val); };
      setMeta('meta[name="description"]', 'content', desc);
      setMeta('meta[property="og:title"]', 'content', n.title);
      setMeta('meta[property="og:description"]', 'content', desc);
      const pageUrl = `https://hu-model-school.buildwitheagle.com.et/article.html?id=${encodeURIComponent(n.id)}`;
      let canon = $('link[rel="canonical"]');
      if (!canon) { canon = document.createElement('link'); canon.rel = 'canonical'; document.head.append(canon); }
      canon.href = pageUrl;
      setMeta('meta[property="og:url"]', 'content', pageUrl);
      const newer = rows[i - 1]; const older = rows[i + 1];
      const paras = String(n.description || '').split(/\n{1,}/).map(p => p.trim()).filter(Boolean);
      root.innerHTML = `
        <header class="container container--narrow article-head">
          <a class="article-back" href="news.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>All news</a>
          <div class="news-meta mt-2"><span class="tag">HUMS News</span><time datetime="${esc(n.date)}">${esc(formatDate(n.date))}</time></div>
          <h1>${esc(n.title)}</h1>
        </header>
        ${safeUrl(n.image_url) ? `<div class="container article-figure"><button type="button" class="frame" style="display:block;width:100%;padding:0;border:0" data-lb-group="article" data-lb-src="${esc(safeUrl(n.image_url))}" data-lb-caption="${esc(n.title)}" aria-label="Enlarge photo">${imgTag(n.image_url, { alt: n.title, sizes: '(min-width:1280px) 1200px, 100vw', eager: true })}</button></div>` : ''}
        <div class="container container--narrow">
          <div class="article-body">${paras.map(p => `<p>${esc(p)}</p>`).join('') || '<p></p>'}</div>
          <nav class="article-foot" aria-label="More stories">
            ${older ? `<a class="link-arrow" href="${articleUrl(older)}">← ${esc(excerpt(older.title, 60))}</a>` : '<span></span>'}
            ${newer ? `<a class="link-arrow" href="${articleUrl(newer)}">${esc(excerpt(newer.title, 60))} →</a>` : `<a class="link-arrow" href="news.html">All news ${ARROW}</a>`}
          </nav>
        </div>`;
      // Structured data for search engines
      $$('script[data-article-ld]').forEach(s => s.remove());
      const ld = document.createElement('script');
      ld.type = 'application/ld+json'; ld.dataset.articleLd = '';
      ld.textContent = JSON.stringify({
        '@context': 'https://schema.org', '@type': 'NewsArticle', headline: n.title, datePublished: n.date,
        description: desc, publisher: { '@type': 'EducationalOrganization', name: 'Haramaya University Model School' },
        ...(safeUrl(n.image_url) ? { image: [new URL(safeUrl(n.image_url), location.href).href] } : {}),
      });
      document.head.appendChild(ld);
    });
  }

  function pageContact() {
    resource('content').use((rows) => {
      if (!rows) return;
      const c = contentMap(rows);
      if (c.contact_hours) $$('[data-field="contact_hours"]').forEach(el => { el.textContent = c.contact_hours; });
    });

    // Map loads only when asked (faster page, no third-party request until needed)
    const mapBtn = $('[data-map-load]');
    mapBtn && mapBtn.addEventListener('click', () => {
      const wrap = mapBtn.closest('.map-frame');
      const f = document.createElement('iframe');
      f.title = 'Map showing Haramaya University Model School';
      f.src = mapBtn.dataset.mapSrc;
      f.loading = 'lazy';
      f.referrerPolicy = 'no-referrer-when-downgrade';
      f.allowFullscreen = true;
      wrap.innerHTML = '';
      wrap.appendChild(f);
    });

    const form = $('#contact-form');
    if (!form) return;
    const status = $('[data-form-status]');
    const btn = $('button[type="submit"]', form);
    const started = Date.now();
    const msg = form.elements.message;
    const counter = $('[data-char-count]');
    const updateCount = () => { if (counter) counter.textContent = `${msg.value.trim().length} / 5000`; };
    msg && msg.addEventListener('input', updateCount); updateCount();

    const rules = {
      name: v => (v.length >= 2 && v.length <= 120) || 'Please enter your full name.',
      email: v => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v) || 'Please enter a valid email address, e.g. name@example.com.',
      subject: v => (v.length >= 2 && v.length <= 200) || 'Please add a short subject.',
      message: v => (v.length >= 10 && v.length <= 5000) || 'Please write a message of at least 10 characters.',
    };
    function validateField(name) {
      const el = form.elements[name];
      const fieldWrap = el.closest('.field');
      const errEl = $('.field-error', fieldWrap);
      const res = rules[name](el.value.trim());
      const ok = res === true;
      fieldWrap.toggleAttribute('data-invalid', !ok);
      el.setAttribute('aria-invalid', String(!ok));
      errEl.textContent = ok ? '' : res;
      return ok;
    }
    Object.keys(rules).forEach((name) => {
      const el = form.elements[name];
      el.addEventListener('blur', () => { if (el.value.trim()) validateField(name); });
      el.addEventListener('input', () => { if (el.closest('.field').hasAttribute('data-invalid')) validateField(name); });
    });

    const ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/></svg>';
    const ICON_ERR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>';
    function setStatus(type, html) {
      status.className = `form-status form-status--${type} is-visible`;
      status.innerHTML = (type === 'ok' ? ICON_OK : ICON_ERR) + `<div>${html}</div>`;
      status.focus();
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      status.className = 'form-status';
      const results = Object.keys(rules).map(validateField);
      if (results.includes(false)) {
        const firstBad = $('.field[data-invalid] input, .field[data-invalid] textarea', form);
        firstBad && firstBad.focus();
        return;
      }
      if (Date.now() - started < 2500) {
        setStatus('err', 'That was quick! Please check your message, then press <strong>Send message</strong> again.');
        return;
      }
      const label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Sending…';
      try {
        await api('rpc/submit_contact_message', {
          method: 'POST',
          body: {
            p_name: form.elements.name.value.trim(),
            p_email: form.elements.email.value.trim(),
            p_subject: form.elements.subject.value.trim(),
            p_message: form.elements.message.value.trim(),
            p_website: form.elements.website.value,
          },
        });
        const first = form.elements.name.value.trim().split(/\s+/)[0];
        form.reset(); updateCount();
        setStatus('ok', `<strong>Thank you, ${esc(first)}.</strong> Your message has been delivered to the school office. We will reply to you by email as soon as possible.`);
      } catch (err) {
        const contactLine = (() => {
          const email = $('[data-link="email"]'); const phone = $('[data-link="phone"]');
          const parts = [];
          if (email && email.getAttribute('href')) parts.push(`<a href="${esc(email.getAttribute('href'))}">${esc(email.textContent)}</a>`);
          if (phone && phone.getAttribute('href')) parts.push(`<a href="${esc(phone.getAttribute('href'))}">${esc(phone.textContent)}</a>`);
          return parts.length ? ` You can also reach us at ${parts.join(' or ')}.` : '';
        })();
        let text;
        if (err.status === 0) text = 'We couldn’t reach the server. Please check your internet connection and try again.';
        else if (err.status === 404 || err.code === 'PGRST202') text = 'The online form is not available at the moment.';
        else if (err.status === 400 || err.code === '22023' || err.code === '53400' || err.code === 'P0001') text = esc(err.message);
        else text = 'Something went wrong while sending your message. Please try again in a few minutes.';
        setStatus('err', text + contactLine);
      } finally {
        btn.disabled = false;
        btn.innerHTML = label;
      }
    });
  }

  /* ── Boot ────────────────────────────────────────────────────────────── */
  function boot() {
    initHeader();
    initSubnav();
    scanReveals();
    if (!REST || !CFG.supabaseKey) { showConfigNotice(); return; }
    resource('content').use((rows) => { if (rows) applyFields(contentMap(rows)); });
    ({ home: pageHome, about: pageAbout, academics: pageAcademics, staff: pageStaff,
       news: pageNews, article: pageArticle, contact: pageContact }[PAGE] || (() => {}))();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

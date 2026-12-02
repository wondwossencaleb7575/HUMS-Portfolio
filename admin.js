/* ==========================================================================
   HUMS — Content dashboard
   • Sign-in: Supabase email + password. Only logins listed in the `admins`
     table get in; everyone else is signed straight back out. The database's
     Row Level Security rules enforce the same thing on every request, so the
     dashboard can never do more than the signed-in administrator is allowed to.
   • Uses ONLY the public (publishable/anon) key from config.js. No secret keys
     or passwords live in this file.
   ========================================================================== */
(() => {
  'use strict';

  const CFG = window.HUMS_CONFIG || {};
  const BUCKET = CFG.mediaBucket || 'site-media';
  const MEDIA = window.HUMS_MEDIA || {};
  const IDLE_MINUTES = 60;

  const sb = (window.supabase && CFG.supabaseUrl && CFG.supabaseKey)
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, storage: window.sessionStorage, storageKey: 'hums-admin-auth' },
      })
    : null;

  /* ── Helpers ─────────────────────────────────────────────────────────── */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const NUM = new Intl.NumberFormat('en-US');
  const ROLE_LABEL = { admin: 'Administrator', super_admin: 'Super administrator' };

  function safeUrl(url) {
    const u = String(url ?? '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return '';
    return u.replace(/^\/+/, '');
  }
  const MEDIA_LC = {};
  Object.keys(MEDIA).forEach(k => { MEDIA_LC[k.toLowerCase()] = k; });
  /** Small preview URL: optimized local rendition when available. */
  const IMAGE_ALIASES = { 'seyoum.jpg': 'seyoum-shega.jpg' };   // same as script.js
  function thumbUrl(url) {
    const raw = safeUrl(url);
    const u = IMAGE_ALIASES[raw.toLowerCase()] || raw;
    if (!u || /^https?:/i.test(u)) return u;
    const key = MEDIA_LC[u.toLowerCase()];
    return key ? `media/${key.replace(/\.[^.]+$/, '').toLowerCase()}-640.webp` : u;
  }
  const thumb = (url, cls = 'thumb', alt = '') => safeUrl(url)
    ? `<img class="${cls}" src="${esc(thumbUrl(url))}" alt="${esc(alt)}" loading="lazy" data-fallback="${esc(safeUrl(url))}">`
    : `<span class="${cls} thumb-empty">No photo</span>`;
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    if (img.dataset.fallback && !img.dataset.tried && img.getAttribute('src') !== img.dataset.fallback) { img.dataset.tried = '1'; img.src = img.dataset.fallback; return; }
    if (img.classList.contains('thumb')) {
      const ph = document.createElement('span');
      ph.className = img.className + ' thumb-empty'; ph.textContent = 'Photo missing'; ph.title = 'The image file could not be found: ' + (img.dataset.fallback || '');
      img.replaceWith(ph);
    }
  }, true);

  function fmtDate(d, withTime = false) {
    if (!d) return '';
    const date = new Date(String(d).length <= 10 ? d + 'T00:00:00' : d);
    if (isNaN(date)) return String(d);
    return date.toLocaleDateString('en-US', withTime ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function timeAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (!isFinite(s)) return '';
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
    return fmtDate(iso);
  }
  const initials = n => String(n || '?').replace(/^(mr|mrs|ms|dr)\.?\s+/i, '').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const isMissingTable = err => !!err && (['PGRST205', '42P01', 'PGRST202'].includes(err.code) || /does not exist|schema cache/i.test(err.message || ''));
  const isMissingColumn = err => !!err && (err.code === '42703' || err.code === 'PGRST204' || /column .* does not exist|Could not find the '.*' column/i.test(err.message || ''));
  const errText = err => (err && (err.message || err.error_description)) || 'Unknown error';

  const ICONS = {
    overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
    messages: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="m22 6-10 7L2 6"/>',
    branding: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
    academics: '<path d="M2 9 12 4l10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
    galleries: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    news: '<path d="M4 4h13v16H6a2 2 0 0 1-2-2z"/><path d="M17 8h3v10a2 2 0 0 1-2 2"/><path d="M8 8h5M8 12h5M8 16h3"/>',
    staff: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c-.4-2-1.4-3.5-2.9-4.5"/>',
    admins: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.5V14M12 17h.01"/>',
    up: '<path d="m18 15-6-6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  };
  const icon = (n, cls = '') => `<svg ${cls ? `class="${cls}" ` : ''}viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  /* ── Toasts, dialogs, busy buttons ───────────────────────────────────── */
  function toast(message, type = 'ok') {
    const box = $('#toasts');
    const t = document.createElement('div');
    t.className = 'toast' + (type === 'error' ? ' toast-err' : '');
    t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span><button type="button" aria-label="Dismiss">×</button>`;
    $('button', t).addEventListener('click', () => t.remove());
    box.appendChild(t);
    setTimeout(() => t.remove(), type === 'error' ? 10000 : 4500);
  }

  function busy(btn, label = 'Saving…') {
    if (!btn) return () => {};
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${esc(label)}`;
    return () => { btn.disabled = false; btn.innerHTML = html; };
  }

  /** Opens a modal <dialog>. Returns { el, close }. Buttons with [data-close] close it. */
  function openDialog({ title, body, foot = '', size = '', onClose } = {}) {
    const d = document.createElement('dialog');
    if (size) d.className = 'dlg-' + size;
    d.setAttribute('aria-labelledby', 'dlg-title');
    d.innerHTML = `<div class="dlg-head"><h2 id="dlg-title">${esc(title)}</h2><button type="button" class="btn btn-ghost btn-icon" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="dlg-body">${body}</div>${foot ? `<div class="dlg-foot">${foot}</div>` : ''}`;
    document.body.appendChild(d);
    const opener = document.activeElement;
    const close = () => { if (d.open) d.close(); };
    d.addEventListener('close', () => { d.remove(); if (onClose) onClose(); if (opener && opener.focus) opener.focus(); });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    d.showModal();
    return { el: d, close };
  }

  function confirmDialog({ title = 'Are you sure?', message = '', confirm = 'Confirm', danger = false } = {}) {
    return new Promise((resolve) => {
      let answered = false;
      const { el, close } = openDialog({
        title, size: 'sm',
        body: `<p style="color:var(--muted)">${message}</p>`,
        foot: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-ok>${esc(confirm)}</button>`,
        onClose: () => { if (!answered) resolve(false); },
      });
      $('[data-ok]', el).addEventListener('click', () => { answered = true; resolve(true); close(); });
      setTimeout(() => $('[data-ok]', el).focus(), 30);
    });
  }

  /* ── Image upload pipeline ───────────────────────────────────────────── */
  const MAX_UPLOAD = 5 * 1024 * 1024;
  async function loadBitmap(file) {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('This image could not be read. Please try a different file.'));
      img.src = URL.createObjectURL(file);
    });
  }
  const toBlob = (canvas, type, q) => new Promise(r => canvas.toBlob(r, type, q));

  /** Resizes large photos (max 2000px) and compresses them so pages load fast on slow connections. */
  async function prepareImage(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error(`"${file.name}" is not a supported image. Please use JPG, PNG, WebP or GIF.`);
    if (file.size > 30 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 30 MB. Please choose a smaller photo.`);
    if (file.type === 'image/gif') {
      if (file.size > MAX_UPLOAD) throw new Error(`"${file.name}" is a GIF larger than 5 MB.`);
      return { blob: file, ext: 'gif', type: 'image/gif' };
    }
    const bmp = await loadBitmap(file);
    let maxSide = 2000;
    for (let attempt = 0; attempt < 4; attempt++) {
      const w0 = bmp.width, h0 = bmp.height;
      const scale = Math.min(1, maxSide / Math.max(w0, h0));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w0 * scale); canvas.height = Math.round(h0 * scale);
      const ctx = canvas.getContext('2d');
      if (file.type !== 'image/png') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      let blob = await toBlob(canvas, 'image/webp', 0.84);
      let type = 'image/webp', ext = 'webp';
      if (!blob || blob.type !== 'image/webp') { blob = await toBlob(canvas, 'image/jpeg', 0.84); type = 'image/jpeg'; ext = 'jpg'; }
      if (blob && blob.size <= MAX_UPLOAD) return { blob, ext, type };
      maxSide = Math.round(maxSide * 0.75);
    }
    throw new Error(`"${file.name}" could not be compressed below 5 MB.`);
  }

  function storageErrorText(error) {
    const m = errText(error);
    if (/bucket not found/i.test(m)) return 'Image uploads are not set up yet. Please ask whoever manages the database to run website_upgrade_migration.sql.';
    if (/row-level security|unauthori[sz]ed|403/i.test(m)) return 'Your account is not allowed to upload images.';
    if (/mime|type/i.test(m)) return 'This file type is not allowed. Please use JPG, PNG, WebP or GIF.';
    if (/exceeded|too large|413/i.test(m)) return 'This image is too large (5 MB maximum).';
    return 'Upload failed: ' + m;
  }

  async function uploadImage(file) {
    const { blob, ext, type } = await prepareImage(file);
    const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
    const d = new Date();
    const path = `uploads/${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-${base}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, cacheControl: '31536000', upsert: false });
    if (error) throw new Error(storageErrorText(error));
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  function pickFiles({ multiple = false } = {}) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp,image/gif'; input.multiple = multiple;
      input.addEventListener('change', () => resolve(Array.from(input.files || [])));
      input.click();
    });
  }

  /* ── Media library ───────────────────────────────────────────────────── */
  async function listUploads() {
    const { data, error } = await sb.storage.from(BUCKET).list('uploads', { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
    if (error) return { items: [], error };
    return { items: (data || []).filter(f => f.name && !f.name.startsWith('.')).map(f => ({ url: sb.storage.from(BUCKET).getPublicUrl('uploads/' + f.name).data.publicUrl, name: f.name })) };
  }

  /** Lets the administrator pick an existing school photo or an uploaded image. Resolves with a URL/filename or null. */
  function mediaLibrary({ multiple = false } = {}) {
    return new Promise((resolve) => {
      let result = null;
      const chosen = new Set();
      const school = Object.keys(MEDIA).sort().map(k => ({ url: k, name: k }));
      const { el, close } = openDialog({
        title: multiple ? 'Choose photos' : 'Choose a photo', size: 'wide',
        body: `<div class="tabs" role="tablist">
            <button type="button" class="tab" role="tab" aria-selected="true" data-lib-tab="school">School photos</button>
            <button type="button" class="tab" role="tab" aria-selected="false" data-lib-tab="uploads">Uploaded images</button>
          </div><div data-lib-body></div>`,
        foot: `<button type="button" class="btn btn-ghost left" data-lib-upload>${icon('upload')} Upload new…</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-lib-use disabled>Use ${multiple ? 'selected photos' : 'this photo'}</button>`,
        onClose: () => resolve(result),
      });
      const body = $('[data-lib-body]', el);
      const useBtn = $('[data-lib-use]', el);
      const grid = list => list.length ? `<div class="lib-grid">${list.map(it => `<button type="button" class="lib-item" data-url="${esc(it.url)}" aria-pressed="${chosen.has(it.url)}" title="${esc(it.name)}"><img src="${esc(thumbUrl(it.url))}" alt="" loading="lazy" data-fallback="${esc(it.url)}"><span>${esc(it.name)}</span></button>`).join('')}</div>` : '<p class="empty">No uploaded images yet. Use “Upload new…” to add one.</p>';
      async function show(tab) {
        $$('[data-lib-tab]', el).forEach(t => t.setAttribute('aria-selected', String(t.dataset.libTab === tab)));
        if (tab === 'school') { body.innerHTML = `<p class="panel-intro" style="margin-bottom:1rem">Original photographs that are part of the website.</p>${grid(school)}`; return; }
        body.innerHTML = '<div class="skel"></div><div class="skel"></div>';
        const { items, error } = await listUploads();
        body.innerHTML = error ? `<div class="notice notice-warn">${icon('alert')}<span>${esc(storageErrorText(error))}</span></div>` : grid(items);
      }
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-lib-tab]');
        if (t) return show(t.dataset.libTab);
        const it = e.target.closest('.lib-item');
        if (it) {
          const u = it.dataset.url;
          if (!multiple) { chosen.clear(); $$('.lib-item', el).forEach(x => x.setAttribute('aria-pressed', 'false')); }
          if (chosen.has(u)) chosen.delete(u); else chosen.add(u);
          it.setAttribute('aria-pressed', String(chosen.has(u)));
          useBtn.disabled = !chosen.size;
          return;
        }
        if (e.target.closest('[data-lib-use]')) { result = multiple ? Array.from(chosen) : Array.from(chosen)[0]; close(); return; }
        if (e.target.closest('[data-lib-upload]')) {
          const files = await pickFiles({ multiple });
          if (!files.length) return;
          const btn = e.target.closest('[data-lib-upload]'); const done = busy(btn, 'Uploading…');
          try {
            const urls = [];
            for (const f of files) urls.push(await uploadImage(f));
            toast(urls.length > 1 ? `${urls.length} images uploaded.` : 'Image uploaded.');
            result = multiple ? urls : urls[0]; close();
          } catch (err) { toast(err.message, 'error'); } finally { done(); }
        }
      });
      show('school');
    });
  }

  /* ── Image field (preview + filename/URL + upload + library) ─────────── */
  function imageField({ name, label, value = '', help = '', round = false }) {
    const id = 'f-' + name;
    return `<div class="field" data-imgfield="${esc(name)}">
      <label for="${id}">${esc(label)}</label>
      <div class="imgfield">
        <div class="imgfield-preview${round ? ' is-round' : ''}" data-preview>${safeUrl(value) ? `<img src="${esc(thumbUrl(value))}" alt="" data-fallback="${esc(safeUrl(value))}">` : 'No image'}</div>
        <div>
          <input type="text" id="${id}" name="${esc(name)}" value="${esc(value)}" placeholder="e.g. excellence.jpg or an uploaded image address" spellcheck="false">
          <div class="row">
            <button type="button" class="btn btn-ghost btn-sm" data-img-upload>${icon('upload')} Upload</button>
            <button type="button" class="btn btn-ghost btn-sm" data-img-library>Choose from library</button>
          </div>
          <div class="upload-progress" data-progress hidden><i></i></div>
          ${help ? `<p class="hint" style="margin-top:.4rem">${help}</p>` : ''}
        </div>
      </div>
    </div>`;
  }
  function setImageFieldValue(wrap, value) {
    const input = $('input', wrap);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.addEventListener('input', (e) => {
    const wrap = e.target.closest('[data-imgfield]');
    if (!wrap || e.target.tagName !== 'INPUT') return;
    const v = safeUrl(e.target.value);
    $('[data-preview]', wrap).innerHTML = v ? `<img src="${esc(thumbUrl(v))}" alt="" data-fallback="${esc(v)}">` : 'No image';
  });
  document.addEventListener('click', async (e) => {
    const wrap = e.target.closest('[data-imgfield]');
    if (!wrap) return;
    if (e.target.closest('[data-img-library]')) {
      const url = await mediaLibrary();
      if (url) setImageFieldValue(wrap, url);
    } else if (e.target.closest('[data-img-upload]')) {
      const [file] = await pickFiles();
      if (!file) return;
      const bar = $('[data-progress]', wrap); bar.hidden = false;
      const done = busy(e.target.closest('[data-img-upload]'), 'Uploading…');
      try { setImageFieldValue(wrap, await uploadImage(file)); toast('Image uploaded. Remember to save.'); }
      catch (err) { toast(err.message, 'error'); }
      finally { bar.hidden = true; done(); }
    }
  });

  /* ── Generic field markup ────────────────────────────────────────────── */
  function field(f, value = '') {
    const id = 'f-' + f.key;
    if (f.type === 'image') return imageField({ name: f.key, label: f.label, value, help: f.help, round: f.round });
    const common = `id="${id}" name="${esc(f.key)}"${f.max ? ` maxlength="${f.max}"` : ''}${f.required ? ' required' : ''}`;
    const control = f.type === 'textarea'
      ? `<textarea ${common}${f.tall ? ' class="tall"' : ''}${f.rows ? ` rows="${f.rows}" style="min-height:auto"` : ''}>${esc(value)}</textarea>`
      : `<input type="${f.type || 'text'}" ${common} value="${esc(value)}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>`;
    return `<div class="field${f.full ? ' full' : ''}" data-key="${esc(f.key)}"><label for="${id}">${esc(f.label)}${f.required ? ' <span aria-hidden="true" style="color:var(--ember)">*</span>' : ''}</label>${control}${f.help ? `<p class="hint">${f.help}</p>` : ''}<p class="err" hidden></p></div>`;
  }

  /* ── State & capabilities ────────────────────────────────────────────── */
  const state = { me: null, content: {}, caps: { messages: true, audit: true, staffVisible: true, programImage: true }, dirty: false, newMessages: 0 };

  function setDirty(on) {
    state.dirty = on;
    $$('[data-dirty-note]').forEach((n) => { n.classList.toggle('is-dirty', on); n.textContent = on ? 'You have unsaved changes' : 'All changes saved'; });
  }
  window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function loadContent() {
    const { data, error } = await sb.from('site_content').select('key, value');
    if (error) { toast('Could not load website text: ' + errText(error), 'error'); return; }
    state.content = {};
    (data || []).forEach(r => { state.content[r.key] = r.value ?? ''; });
  }

  /* ── Panels ──────────────────────────────────────────────────────────── */
  const PANELS = [
    { id: 'overview', label: 'Overview', group: 'Dashboard', render: renderOverview },
    { id: 'messages', label: 'Messages', group: 'Dashboard', render: renderMessages },
    { id: 'branding', label: 'Branding & contact', group: 'Website content', render: () => renderContentPanel('branding') },
    { id: 'home', label: 'Home page', group: 'Website content', render: () => renderContentPanel('home') },
    { id: 'about', label: 'About page', group: 'Website content', render: () => renderContentPanel('about') },
    { id: 'academics', label: 'Academics', group: 'Website content', render: renderAcademics },
    { id: 'galleries', label: 'Photo galleries', group: 'Website content', render: renderGalleries },
    { id: 'news', label: 'News', group: 'Website content', render: renderNews },
    { id: 'staff', label: 'Staff directory', group: 'Website content', render: renderStaff },
    { id: 'admins', label: 'Administrators', group: 'Settings', render: renderAdmins },
    { id: 'help', label: 'Help guide', group: 'Settings', render: renderHelp },
  ];

  function buildNav() {
    let html = '', group = '';
    PANELS.forEach((p) => {
      if (p.group !== group) { group = p.group; html += `<p class="side-label">${esc(group)}</p>`; }
      html += `<a href="#${p.id}" data-nav="${p.id}">${icon(p.id)}<span>${esc(p.label)}</span>${p.id === 'messages' ? '<span class="badge" data-msg-badge hidden>0</span>' : ''}</a>`;
    });
    $('#side-nav').innerHTML = html;
  }
  function updateMsgBadge() {
    $$('[data-msg-badge]').forEach((b) => { b.textContent = state.newMessages; b.hidden = !state.newMessages; });
  }

  let currentPanel = null;
  async function route() {
    const id = (location.hash.slice(1) || 'overview').split('?')[0];
    const panel = PANELS.find(p => p.id === id) || PANELS[0];
    if (currentPanel && currentPanel !== panel.id && state.dirty) {
      const leave = await confirmDialog({ title: 'Leave without saving?', message: 'You have unsaved changes on this page. If you leave now, they will be lost.', confirm: 'Leave page', danger: true });
      if (!leave) { history.replaceState(null, '', '#' + currentPanel); return; }
    }
    setDirty(false);
    currentPanel = panel.id;
    $$('[data-nav]').forEach(a => (a.dataset.nav === panel.id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    $('#panel-title').textContent = panel.label;
    document.title = `${panel.label} — HUMS Content Dashboard`;
    closeSidebar();
    // Fresh container per page, so event listeners from the previous page never pile up
    const old = $('#content');
    const content = old.cloneNode(false);
    old.replaceWith(content);
    content.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
    try { await panel.render(content); }
    catch (err) { console.error(err); content.innerHTML = `<div class="notice notice-err">${icon('alert')}<span>Something went wrong while loading this page: ${esc(errText(err))}</span></div>`; }
    content.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  /* ── Overview ────────────────────────────────────────────────────────── */
  const TABLE_LABEL = { contact_messages: 'Message', site_content: 'Website text', news: 'News', staff: 'Staff', academic_metrics: 'Enrolment figures', program_lists: 'Programs', galleries: 'Gallery' };
  const ACTION_LABEL = { INSERT: 'added', UPDATE: 'updated', DELETE: 'removed' };

  async function renderOverview(root) {
    const [news, staff, gal, metrics, msgs, audit] = await Promise.all([
      sb.from('news').select('id, title, date').order('date', { ascending: false }),
      sb.from('staff').select('*'),
      sb.from('galleries').select('id, section_key'),
      sb.from('academic_metrics').select('count_value, metric_group'),
      state.caps.messages ? sb.from('contact_messages').select('id, name, subject, created_at, status').order('created_at', { ascending: false }) : Promise.resolve({ data: null, error: { code: 'PGRST205' } }),
      state.caps.audit ? sb.from('audit_log').select('*').order('at', { ascending: false }).limit(12) : Promise.resolve({ data: null, error: { code: 'PGRST205' } }),
    ]);
    if (isMissingTable(msgs.error)) state.caps.messages = false;
    if (isMissingTable(audit.error)) state.caps.audit = false;
    const sum = g => (metrics.data || []).filter(m => m.metric_group === g).reduce((a, m) => a + (Number(m.count_value) || 0), 0);
    const staffRows = staff.data || [];
    const hidden = staffRows.filter(p => p.is_visible === false).length;
    const newMsgs = (msgs.data || []).filter(m => m.status === 'new');
    state.newMessages = newMsgs.length; updateMsgBadge();
    const name = state.me.full_name || state.me.email;
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const needsMigration = !state.caps.messages || !state.caps.audit || !state.caps.staffVisible;

    root.innerHTML = `
      <div class="welcome"><div><h2>${greet}, ${esc(name.split(/[\s@]/)[0])}.</h2><p>Here is what is on the website right now.</p></div>
        <a class="btn btn-ghost" href="index.html" target="_blank" rel="noopener">${icon('ext')} Open the website</a></div>
      ${needsMigration ? `<div class="notice notice-warn">${icon('alert')}<span>Some new features (contact inbox, activity log, image uploads, staff visibility) need a one-time database update. Ask whoever manages Supabase to run <code>website_upgrade_migration.sql</code>.</span></div>` : ''}
      <div class="kpis">
        <a class="kpi" href="#news"><span>News stories</span><b>${NUM.format((news.data || []).length)}</b><small>${news.data && news.data[0] ? 'Latest: ' + esc(fmtDate(news.data[0].date)) : 'None published yet'}</small></a>
        <a class="kpi" href="#staff"><span>Staff profiles</span><b>${NUM.format(staffRows.length - hidden)}</b><small>${hidden ? `${hidden} hidden from the website` : 'All shown on the website'}</small></a>
        <a class="kpi" href="#galleries"><span>Gallery photos</span><b>${NUM.format((gal.data || []).length)}</b><small>Across ${new Set((gal.data || []).map(g => g.section_key)).size} galleries</small></a>
        ${state.caps.messages
          ? `<a class="kpi" href="#messages"><span>New messages</span><b>${NUM.format(newMsgs.length)}</b><small>${NUM.format((msgs.data || []).length)} in the inbox</small></a>`
          : `<a class="kpi" href="#academics"><span>Enrolment</span><b>${NUM.format(sum('students'))}</b><small>students · ${NUM.format(sum('staff'))} staff</small></a>`}
      </div>
      <div class="ov-grid">
        <div>
          <section class="card"><div class="card-head"><h2>Recent changes</h2></div>
            ${!state.caps.audit ? '<p class="empty">The activity log starts recording after the database update (website_upgrade_migration.sql) has been run.</p>'
              : (audit.data && audit.data.length) ? `<ul class="activity">${audit.data.map(a => `<li><span class="dot dot-${esc(a.action)}" aria-hidden="true"></span><div class="what"><strong>${esc(TABLE_LABEL[a.table_name] || a.table_name)} ${esc(ACTION_LABEL[a.action] || a.action.toLowerCase())}</strong><span>${esc(a.summary)}${a.actor_email ? ' · by ' + esc(a.actor_email) : ''}</span></div><time datetime="${esc(a.at)}" title="${esc(fmtDate(a.at, true))}">${esc(timeAgo(a.at))}</time></li>`).join('')}</ul>`
              : '<p class="empty">No changes have been recorded yet. Edits made from this dashboard will appear here.</p>'}
          </section>
        </div>
        <div>
          <section class="card"><div class="card-head"><h2>Quick actions</h2></div>
            <div class="quick">
              <a href="#news" data-quick="new-news">${icon('plus')} Post news</a>
              <a href="#staff" data-quick="new-staff">${icon('plus')} Add staff</a>
              <a href="#galleries">${icon('upload')} Add photos</a>
              <a href="#home">${icon('home')} Home page</a>
              <a href="#academics">${icon('academics')} Enrolment</a>
              <a href="#branding">${icon('branding')} Contact info</a>
            </div>
          </section>
          <section class="card"><div class="card-head"><h2>Enrolment snapshot</h2></div>
            <div class="grid-2"><div class="kpi" style="box-shadow:none;padding:0"><span>Students</span><b>${NUM.format(sum('students'))}</b></div><div class="kpi" style="box-shadow:none;padding:0"><span>Staff</span><b>${NUM.format(sum('staff'))}</b></div></div>
          </section>
          ${state.caps.messages && newMsgs.length ? `<section class="card"><div class="card-head"><h2>Unread messages</h2><a class="btn btn-ghost btn-sm" href="#messages">Open inbox</a></div>
            <div class="list">${newMsgs.slice(0, 3).map(m => `<div class="item" style="grid-template-columns:auto 1fr"><span class="avatar">${esc(initials(m.name))}</span><div class="item-main"><strong>${esc(m.subject)}</strong><div class="sub">${esc(m.name)} · ${esc(timeAgo(m.created_at))}</div></div></div>`).join('')}</div></section>` : ''}
        </div>
      </div>`;
    $$('[data-quick]', root).forEach(a => a.addEventListener('click', () => { pendingAction = a.dataset.quick; }));
  }
  let pendingAction = null;

  /* ── Website text panels (site_content) ──────────────────────────────── */
  const CONTENT_PANELS = {
    branding: {
      intro: 'The logo, footer text and contact details shown on every page of the website.',
      sections: [
        { title: 'School logo', fields: [{ key: 'site_logo', label: 'Logo', type: 'image', round: true, help: 'A square image works best. Leave as <code>haramayalogo.jpg</code> to keep the official Haramaya University emblem.' }] },
        { title: 'Footer description', fields: [{ key: 'footer_history', label: 'Short description of HUMS', type: 'textarea', max: 600, help: 'Shown in the footer of every page and in the introduction on the home page.' }] },
        { title: 'Contact details', grid: true, fields: [
          { key: 'contact_phone', label: 'Phone number', type: 'tel', max: 40, placeholder: '+251 …' },
          { key: 'contact_email', label: 'Email address', type: 'email', max: 200 },
          { key: 'contact_address', label: 'Address', type: 'textarea', rows: 3, max: 300, help: 'Shown on the Contact page and in the footer.' },
          { key: 'contact_hours', label: 'Office hours', type: 'textarea', rows: 3, max: 300, help: 'Each line is shown on its own row.' },
        ] },
      ],
    },
    home: {
      intro: 'The large opening banner and the Director’s welcome on the home page. The school-life photos are managed under Photo galleries → Home page.',
      sections: [
        { title: 'Hero banner', fields: [
          { key: 'hero_headline', label: 'Headline', max: 80, required: true, help: 'Keep it short. The last word is shown in gold italics.' },
          { key: 'hero_subtitle', label: 'Supporting statement', type: 'textarea', rows: 3, max: 300 },
          { key: 'hero_bg_image', label: 'Background photo', type: 'image', help: 'Use a wide, landscape photo (at least 1600 pixels wide).' },
        ] },
        { title: 'Director’s welcome', grid: true, fields: [
          { key: 'director_name', label: 'Director’s name', max: 120 },
          { key: 'director_title', label: 'Title', max: 160 },
          { key: 'director_photo', label: 'Director’s photo', type: 'image', help: 'A portrait (taller than wide) works best.' },
          { key: 'director_welcome_text', label: 'Welcome message', type: 'textarea', tall: true, max: 3000 },
        ] },
      ],
    },
    about: {
      intro: 'The history, vision, mission, strategic goals and values shown on the About page.',
      sections: [
        { title: 'Our history', fields: [
          { key: 'history_text', label: 'History', type: 'textarea', tall: true, max: 6000, help: 'The sentences of the <strong>first paragraph</strong> become the timeline (a sentence containing a year, such as 1955, becomes the founding milestone). Start a line with “•” to add a bullet point.' },
          { key: 'history_image', label: 'History photo', type: 'image' },
        ] },
        { title: 'Vision & mission', grid: true, fields: [
          { key: 'vision_text', label: 'Vision', type: 'textarea', max: 1000 },
          { key: 'mission_text', label: 'Mission', type: 'textarea', max: 1000 },
        ] },
        { title: 'Focus areas, goals & outcome', grid: true, fields: [
          { key: 'focus_area_1', label: 'Focus area 1 — Teaching & learning', type: 'textarea', max: 600 },
          { key: 'focus_area_2', label: 'Focus area 2 — Governance & management', type: 'textarea', max: 600 },
          { key: 'goals_text', label: 'Our goals', type: 'textarea', max: 1000 },
          { key: 'focused_goal_1', label: 'Focused goal', type: 'textarea', max: 600 },
          { key: 'expected_outcome', label: 'Expected outcome', type: 'textarea', max: 600 },
        ] },
        { title: 'Values', fields: [{ key: 'values_list', label: 'Values (separate with commas)', max: 500, help: 'Example: Integrity, Creativity, Transparency', preview: 'values' }] },
      ],
    },
  };

  function contentSectionsHtml(sections) {
    return sections.map(s => `<section class="card"><div class="card-head"><h2>${esc(s.title)}</h2></div>
      <div class="${s.grid ? 'grid-2' : 'stack'}">${s.fields.map(f => field(f, state.content[f.key] ?? '') + (f.preview === 'values' ? '<div class="row" data-values-preview></div>' : '')).join('')}</div></section>`).join('');
  }

  function validateContentForm(form, keys) {
    let firstBad = null;
    keys.forEach((k) => {
      const el = form.elements[k];
      if (!el) return;
      const wrap = el.closest('.field');
      const errEl = wrap && $('.err', wrap);
      let msg = '';
      const v = el.value.trim();
      if (el.required && !v) msg = 'This field is required.';
      else if (el.type === 'email' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v)) msg = 'Please enter a valid email address.';
      else if (el.closest('[data-imgfield]') && v && !safeUrl(v)) msg = 'Please enter a file name or a web address starting with https://';
      if (errEl) { errEl.textContent = msg; errEl.hidden = !msg; }
      if (wrap) wrap.classList.toggle('is-invalid', !!msg);
      if (msg && !firstBad) firstBad = el;
    });
    if (firstBad) { firstBad.focus(); toast('Please fix the highlighted field.', 'error'); }
    return !firstBad;
  }

  async function saveContentKeys(form, keys, btn) {
    if (!validateContentForm(form, keys)) return false;
    const rows = keys.filter(k => form.elements[k]).map(k => ({ key: k, value: form.elements[k].value.trim() }))
      .filter(r => r.value !== (state.content[r.key] ?? ''));
    if (!rows.length) { toast('No changes to save.'); setDirty(false); return true; }
    const done = busy(btn);
    const { data, error } = await sb.from('site_content').upsert(rows, { onConflict: 'key' }).select();
    done();
    if (error) { toast('Save failed: ' + errText(error), 'error'); return false; }
    if (!data || data.length !== rows.length) { toast('Some changes were not saved — your account may not have permission.', 'error'); return false; }
    rows.forEach((r) => { state.content[r.key] = r.value; });
    setDirty(false);
    toast(`Saved. ${rows.length} ${rows.length === 1 ? 'change is' : 'changes are'} now live on the website.`);
    return true;
  }

  async function renderContentPanel(id) {
    await loadContent();
    const cfg = CONTENT_PANELS[id];
    const keys = cfg.sections.flatMap(s => s.fields.map(f => f.key));
    const root = $('#content');
    root.innerHTML = `<p class="panel-intro">${cfg.intro}</p>
      <form id="content-form" novalidate>${contentSectionsHtml(cfg.sections)}
        <div class="savebar"><span class="dirty-note" data-dirty-note>All changes saved</span>
          <a class="btn btn-ghost" href="${id === 'about' ? 'about.html' : 'index.html'}" target="_blank" rel="noopener">${icon('ext')} Preview page</a>
          <button type="submit" class="btn btn-gold">${icon('check')} Save changes</button></div>
      </form>`;
    const form = $('#content-form');
    const valuesPreview = () => {
      const box = $('[data-values-preview]', form);
      if (box) box.innerHTML = form.elements.values_list.value.split(',').map(v => v.trim()).filter(Boolean).map(v => `<span class="tag tag-navy">${esc(v)}</span>`).join('');
    };
    valuesPreview();
    form.addEventListener('input', (e) => { setDirty(true); if (e.target.name === 'values_list') valuesPreview(); });
    form.addEventListener('submit', (e) => { e.preventDefault(); saveContentKeys(form, keys, $('button[type="submit"]', form)); });
  }

  /* ── Academics: section texts, programs, metrics ─────────────────────── */
  async function renderAcademics(root) {
    await loadContent();
    const [progRes, metRes] = await Promise.all([
      sb.from('program_lists').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
      sb.from('academic_metrics').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
    ]);
    if (progRes.error) throw progRes.error;
    if (metRes.error) throw metRes.error;
    let programs = progRes.data || [];
    let metrics = metRes.data || [];
    state.caps.programImage = !programs.length || Object.prototype.hasOwnProperty.call(programs[0], 'image_url');
    const textFields = [
      { key: 'academics_daycare_text', label: 'Daycare program', type: 'textarea', max: 1500 },
      { key: 'academics_kg_text', label: 'Kindergarten program', type: 'textarea', max: 1500 },
      { key: 'academics_grades_text', label: 'Grades 1–12', type: 'textarea', max: 1500 },
    ];

    function programsHtml() {
      if (!programs.length) return '<p class="empty">No programs yet.</p>';
      return programs.map((p, i) => `<div class="card" style="background:var(--sunk);box-shadow:0 0 0 1px var(--line)" data-program="${p.id}">
        <div class="card-head"><h2>${String(i + 1).padStart(2, '0')} · ${esc(p.program_title)}</h2>
          <div class="item-actions">
            <button type="button" class="btn btn-ghost btn-sm btn-icon" data-prog-move="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
            <button type="button" class="btn btn-ghost btn-sm btn-icon" data-prog-move="1" aria-label="Move down" ${i === programs.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
            <button type="button" class="btn btn-danger btn-sm" data-prog-del>Delete</button>
          </div></div>
        <div class="grid-2">
          <div class="field"><label>Program title</label><input type="text" data-pf="program_title" value="${esc(p.program_title)}" maxlength="120"></div>
          <div class="field"><label>Languages of instruction</label><input type="text" data-pf="languages" value="${esc(p.languages)}" maxlength="120"><p class="hint">Separate with “&amp;”, e.g. Amharic &amp; Afan Oromo. Use “—” for none.</p></div>
          <div class="field" style="grid-column:1/-1"><label>Description</label><textarea data-pf="description" maxlength="1500">${esc(p.description)}</textarea></div>
          ${state.caps.programImage ? `<div style="grid-column:1/-1">${imageField({ name: 'program_image_' + p.id, label: 'Program photo', value: p.image_url || '' })}</div>` : ''}
        </div></div>`).join('');
    }
    function metricsHtml(group) {
      const rows = metrics.filter(m => m.metric_group === group);
      const total = rows.reduce((a, m) => a + (Number(m.count_value) || 0), 0);
      return `${rows.map((m, i) => `<div class="metric-row" data-metric="${m.id}">
          <input class="input" type="text" data-mf="category_name" value="${esc(m.category_name)}" aria-label="Category name" maxlength="120">
          <input class="input" type="number" min="0" step="1" data-mf="count_value" value="${Number(m.count_value) || 0}" aria-label="Number for ${esc(m.category_name)}">
          <div class="item-actions">
            <button type="button" class="btn btn-ghost btn-sm btn-icon" data-met-move="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
            <button type="button" class="btn btn-ghost btn-sm btn-icon" data-met-move="1" aria-label="Move down" ${i === rows.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
            <button type="button" class="btn btn-danger btn-sm btn-icon" data-met-del aria-label="Delete ${esc(m.category_name)}">${icon('x')}</button>
          </div></div>`).join('') || '<p class="empty">No figures yet.</p>'}
        <div class="metric-total"><span>Total</span><span data-total="${group}">${NUM.format(total)}</span></div>
        <button type="button" class="btn btn-ghost btn-sm mt" style="margin-top:.75rem" data-met-add="${group}">${icon('plus')} Add a row</button>`;
    }
    function render() {
      root.innerHTML = `<p class="panel-intro">Program descriptions, the text of each section on the Academics page, and the enrolment figures shown on the Home and Academics pages.</p>
        <form id="acad-form" novalidate>
          <section class="card"><div class="card-head"><h2>Enrolment figures</h2><p>Only real, current numbers. Totals are calculated automatically.</p></div>
            <div class="grid-2">
              <div><h3 class="field-label" style="margin-bottom:.5rem">Students</h3>${metricsHtml('students')}</div>
              <div><h3 class="field-label" style="margin-bottom:.5rem">Staff</h3>${metricsHtml('staff')}</div>
            </div></section>
          <section class="card"><div class="card-head"><h2>Academic section texts</h2></div><div class="stack">${textFields.map(f => field(f, state.content[f.key] ?? '')).join('')}</div></section>
          <section class="card"><div class="card-head"><h2>Programs</h2><button type="button" class="btn btn-ghost btn-sm" data-prog-add>${icon('plus')} Add program</button><p>Shown on the Home, About and Academics pages, in this order.</p></div>
            <div data-programs>${programsHtml()}</div></section>
          <div class="savebar"><span class="dirty-note" data-dirty-note>All changes saved</span>
            <a class="btn btn-ghost" href="academics.html" target="_blank" rel="noopener">${icon('ext')} Preview page</a>
            <button type="submit" class="btn btn-gold">${icon('check')} Save changes</button></div>
        </form>`;
      setDirty(state.dirty);
    }
    // Collect edits from the DOM into the arrays (so re-rendering keeps unsaved edits)
    function collect() {
      $$('[data-program]', root).forEach((card) => {
        const p = programs.find(x => String(x.id) === card.dataset.program);
        if (!p) return;
        $$('[data-pf]', card).forEach((inp) => { p['_' + inp.dataset.pf] = inp.value; });
        const img = $(`[name="program_image_${p.id}"]`, card);
        if (img) p._image_url = img.value;
      });
      $$('[data-metric]', root).forEach((row) => {
        const m = metrics.find(x => String(x.id) === row.dataset.metric);
        if (!m) return;
        m._category_name = $('[data-mf="category_name"]', row).value;
        m._count_value = $('[data-mf="count_value"]', row).value;
      });
    }
    const val = (o, k) => (('_' + k) in o ? o['_' + k] : o[k]);
    function reRenderKeep() {
      collect();
      programs.forEach((p) => { ['program_title', 'languages', 'description', 'image_url'].forEach((k) => { if (('_' + k) in p) p[k] = p['_' + k]; }); });
      metrics.forEach((m) => { ['category_name', 'count_value'].forEach((k) => { if (('_' + k) in m) m[k] = m['_' + k]; }); });
      const texts = {}; textFields.forEach((f) => { const el = $(`[name="${f.key}"]`, root); if (el) texts[f.key] = el.value; });
      render();
      textFields.forEach((f) => { const el = $(`[name="${f.key}"]`, root); if (el) el.value = texts[f.key]; });
    }
    render();
    // Remember original values to compute what changed
    const orig = { programs: JSON.parse(JSON.stringify(programs)), metrics: JSON.parse(JSON.stringify(metrics)) };

    root.addEventListener('input', (e) => {
      setDirty(true);
      if (e.target.dataset.mf === 'count_value') {
        collect();
        ['students', 'staff'].forEach((g) => {
          const t = metrics.filter(m => m.metric_group === g).reduce((a, m) => a + (parseInt(val(m, 'count_value'), 10) || 0), 0);
          const el = $(`[data-total="${g}"]`, root); if (el) el.textContent = NUM.format(t);
        });
      }
    });
    root.addEventListener('click', async (e) => {
      const card = e.target.closest('[data-program]');
      const mrow = e.target.closest('[data-metric]');
      if (e.target.closest('[data-prog-move]') && card) {
        const i = programs.findIndex(p => String(p.id) === card.dataset.program);
        const j = i + Number(e.target.closest('[data-prog-move]').dataset.progMove);
        if (j < 0 || j >= programs.length) return;
        [programs[i], programs[j]] = [programs[j], programs[i]]; setDirty(true); reRenderKeep(); return;
      }
      if (e.target.closest('[data-met-move]') && mrow) {
        const m = metrics.find(x => String(x.id) === mrow.dataset.metric);
        const group = metrics.filter(x => x.metric_group === m.metric_group);
        const i = group.indexOf(m); const j = i + Number(e.target.closest('[data-met-move]').dataset.metMove);
        if (j < 0 || j >= group.length) return;
        const a = metrics.indexOf(group[i]); const b = metrics.indexOf(group[j]);
        [metrics[a], metrics[b]] = [metrics[b], metrics[a]]; setDirty(true); reRenderKeep(); return;
      }
      if (e.target.closest('[data-prog-del]') && card) {
        const p = programs.find(x => String(x.id) === card.dataset.program);
        if (!(await confirmDialog({ title: 'Delete program?', message: `“${esc(p.program_title)}” will be removed from the website. This cannot be undone.`, confirm: 'Delete program', danger: true }))) return;
        const { data, error } = await sb.from('program_lists').delete().eq('id', p.id).select();
        if (error || !data || !data.length) { toast('Could not delete: ' + (error ? errText(error) : 'permission denied'), 'error'); return; }
        programs = programs.filter(x => x !== p); orig.programs = orig.programs.filter(x => x.id !== p.id);
        toast('Program deleted.'); reRenderKeep(); return;
      }
      if (e.target.closest('[data-met-del]') && mrow) {
        const m = metrics.find(x => String(x.id) === mrow.dataset.metric);
        if (!(await confirmDialog({ title: 'Delete this row?', message: `“${esc(m.category_name)}” will be removed from the enrolment figures.`, confirm: 'Delete row', danger: true }))) return;
        const { data, error } = await sb.from('academic_metrics').delete().eq('id', m.id).select();
        if (error || !data || !data.length) { toast('Could not delete: ' + (error ? errText(error) : 'permission denied'), 'error'); return; }
        metrics = metrics.filter(x => x !== m); orig.metrics = orig.metrics.filter(x => x.id !== m.id);
        toast('Row deleted.'); reRenderKeep(); return;
      }
      if (e.target.closest('[data-prog-add]')) {
        const name = await promptDialog({ title: 'Add a program', label: 'Program title', placeholder: 'e.g. Grades 9–12 (Secondary)' });
        if (!name) return;
        const sort_order = Math.max(0, ...programs.map(p => p.sort_order || 0)) + 1;
        const { data, error } = await sb.from('program_lists').insert({ program_title: name, languages: '', description: '', sort_order }).select().single();
        if (error) { toast('Could not add: ' + errText(error), 'error'); return; }
        programs.push(data); orig.programs.push(JSON.parse(JSON.stringify(data)));
        toast('Program added. Fill in its details, then save.'); reRenderKeep(); return;
      }
      const addBtn = e.target.closest('[data-met-add]');
      if (addBtn) {
        const group = addBtn.dataset.metAdd;
        const name = await promptDialog({ title: group === 'students' ? 'Add a student category' : 'Add a staff category', label: 'Category name', placeholder: group === 'students' ? 'e.g. Grades 1–8 Regular' : 'e.g. KG Staff' });
        if (!name) return;
        const sort_order = Math.max(0, ...metrics.filter(m => m.metric_group === group).map(m => m.sort_order || 0)) + 1;
        const { data, error } = await sb.from('academic_metrics').insert({ category_name: name, count_value: 0, metric_group: group, sort_order }).select().single();
        if (error) { toast('Could not add: ' + errText(error), 'error'); return; }
        metrics.push(data); orig.metrics.push(JSON.parse(JSON.stringify(data)));
        toast('Row added. Enter its number, then save.'); reRenderKeep();
      }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      collect();
      // validate
      for (const m of metrics) {
        const n = String(val(m, 'count_value')).trim();
        if (!/^\d+$/.test(n)) { toast(`“${val(m, 'category_name')}”: please enter a whole number (0 or more).`, 'error'); return; }
        if (!String(val(m, 'category_name')).trim()) { toast('Every enrolment row needs a category name.', 'error'); return; }
      }
      for (const p of programs) if (!String(val(p, 'program_title')).trim()) { toast('Every program needs a title.', 'error'); return; }
      const btn = $('button[type="submit"]', form);
      const done = busy(btn);
      const ops = [];
      programs.forEach((p, i) => {
        const o = orig.programs.find(x => x.id === p.id) || {};
        const patch = {};
        ['program_title', 'languages', 'description'].concat(state.caps.programImage ? ['image_url'] : []).forEach((k) => {
          const v = String(val(p, k) ?? '').trim(); if (v !== String(o[k] ?? '')) patch[k] = v;
        });
        if ((o.sort_order ?? null) !== i + 1) patch.sort_order = i + 1;
        if (Object.keys(patch).length) ops.push(sb.from('program_lists').update(patch).eq('id', p.id).select());
      });
      ['students', 'staff'].forEach((g) => metrics.filter(m => m.metric_group === g).forEach((m, i) => {
        const o = orig.metrics.find(x => x.id === m.id) || {};
        const patch = {};
        const name = String(val(m, 'category_name')).trim(); const count = parseInt(val(m, 'count_value'), 10);
        if (name !== o.category_name) patch.category_name = name;
        if (count !== Number(o.count_value)) patch.count_value = count;
        if ((o.sort_order ?? null) !== i + 1) patch.sort_order = i + 1;
        if (Object.keys(patch).length) ops.push(sb.from('academic_metrics').update(patch).eq('id', m.id).select());
      }));
      const textRows = textFields.map(f => ({ key: f.key, value: form.elements[f.key].value.trim() })).filter(r => r.value !== (state.content[r.key] ?? ''));
      if (textRows.length) ops.push(sb.from('site_content').upsert(textRows, { onConflict: 'key' }).select());
      if (!ops.length) { done(); setDirty(false); toast('No changes to save.'); return; }
      const results = await Promise.all(ops);
      done();
      const failed = results.find(r => r.error || !r.data || !r.data.length);
      if (failed) { toast('Some changes were not saved: ' + (failed.error ? errText(failed.error) : 'permission denied'), 'error'); return; }
      textRows.forEach((r) => { state.content[r.key] = r.value; });
      programs.forEach((p, i) => { ['program_title', 'languages', 'description', 'image_url'].forEach((k) => { if (('_' + k) in p) { p[k] = String(p['_' + k]).trim(); delete p['_' + k]; } }); p.sort_order = i + 1; });
      ['students', 'staff'].forEach(g => metrics.filter(m => m.metric_group === g).forEach((m, i) => { m.category_name = String(val(m, 'category_name')).trim(); m.count_value = parseInt(val(m, 'count_value'), 10); delete m._category_name; delete m._count_value; m.sort_order = i + 1; }));
      orig.programs = JSON.parse(JSON.stringify(programs)); orig.metrics = JSON.parse(JSON.stringify(metrics));
      setDirty(false);
      toast(`Saved. ${ops.length} ${ops.length === 1 ? 'update is' : 'updates are'} now live on the website.`);
      reRenderKeep();
    });
  }

  function promptDialog({ title, label, placeholder = '', value = '' }) {
    return new Promise((resolve) => {
      let result = null;
      const { el, close } = openDialog({
        title, size: 'sm',
        body: `<form data-prompt novalidate><div class="field"><label for="prompt-in">${esc(label)}</label><input id="prompt-in" type="text" maxlength="160" value="${esc(value)}" placeholder="${esc(placeholder)}" required><p class="err" hidden></p></div></form>`,
        foot: '<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Add</button>',
        onClose: () => resolve(result),
      });
      const input = $('#prompt-in', el);
      const submit = () => { const v = input.value.trim(); if (!v) { const er = $('.err', el); er.textContent = 'Please enter a name.'; er.hidden = false; input.focus(); return; } result = v; close(); };
      $('[data-ok]', el).addEventListener('click', submit);
      $('[data-prompt]', el).addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      setTimeout(() => input.focus(), 30);
    });
  }

  /* ── Galleries ───────────────────────────────────────────────────────── */
  const GALLERY_SECTIONS = [
    { key: 'homepage_wide', label: 'Home page', where: 'School life section on the home page' },
    { key: 'daycare_gallery', label: 'Daycare', where: 'Daycare section of the Academics page' },
    { key: 'kg_gallery', label: 'Kindergarten', where: 'Kindergarten section of the Academics page' },
    { key: 'primary_secondary_gallery', label: 'Grades 1–12', where: 'Grades 1–12 section of the Academics page' },
  ];
  let galleryTab = 'homepage_wide';

  async function renderGalleries(root) {
    const { data, error } = await sb.from('galleries').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (error) throw error;
    let rows = data || [];
    const sec = () => GALLERY_SECTIONS.find(s => s.key === galleryTab);

    function render() {
      const items = rows.filter(r => r.section_key === galleryTab);
      root.innerHTML = `<p class="panel-intro">Upload, caption, reorder and remove photos. Changes appear on the website straight away. Tip: include the words “Group Photo” in a caption to show that photo full-width.</p>
        <div class="tabs" role="tablist" aria-label="Galleries">${GALLERY_SECTIONS.map(s => `<button type="button" class="tab" role="tab" data-gtab="${s.key}" aria-selected="${s.key === galleryTab}">${esc(s.label)}<span class="badge">${rows.filter(r => r.section_key === s.key).length}</span></button>`).join('')}</div>
        <section class="card">
          <div class="card-head"><h2>${esc(sec().label)} gallery</h2>
            <div class="row"><button type="button" class="btn btn-ghost btn-sm" data-g-library>Add from library</button><button type="button" class="btn btn-primary btn-sm" data-g-upload>${icon('upload')} Upload photos</button></div>
            <p>Shown in: ${esc(sec().where)}.</p></div>
          <div class="dropzone" data-dropzone><strong>Drag and drop photos here</strong><br>or use “Upload photos”. Large photos are resized automatically.</div>
          ${items.length ? `<div class="g-grid">${items.map((g, i) => `
            <article class="g-card" data-g="${g.id}">
              <div class="g-img">${thumb(g.image_url, '', g.description)}<span class="g-pos">${i + 1}</span></div>
              <div class="g-body">
                <label class="visually-hidden" for="gd-${g.id}">Caption</label>
                <textarea class="input" id="gd-${g.id}" data-g-desc placeholder="Describe the photo (used as caption and for screen readers)" maxlength="400">${esc(g.description)}</textarea>
                <div class="g-actions">
                  <button type="button" class="btn btn-ghost btn-sm btn-icon" data-g-move="-1" aria-label="Move earlier" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
                  <button type="button" class="btn btn-ghost btn-sm btn-icon" data-g-move="1" aria-label="Move later" ${i === items.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
                  <button type="button" class="btn btn-primary btn-sm" data-g-save hidden>Save</button>
                  <span class="spacer"></span>
                  <button type="button" class="btn btn-danger btn-sm" data-g-del>Remove</button>
                </div>
                <label class="hint">Move to <select data-g-section aria-label="Move to another gallery">${GALLERY_SECTIONS.map(s => `<option value="${s.key}" ${s.key === g.section_key ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
              </div>
            </article>`).join('')}</div>` : '<p class="empty">This gallery has no photos yet.</p>'}
        </section>`;
    }
    async function normalize(sectionKey) {
      const items = rows.filter(r => r.section_key === sectionKey);
      const ops = [];
      items.forEach((g, i) => { if (g.sort_order !== i + 1) { g.sort_order = i + 1; ops.push(sb.from('galleries').update({ sort_order: i + 1 }).eq('id', g.id).select()); } });
      const res = await Promise.all(ops);
      const bad = res.find(r => r.error || !r.data || !r.data.length);
      if (bad) toast('Could not save the new order: ' + (bad.error ? errText(bad.error) : 'permission denied'), 'error');
      return !bad;
    }
    async function addImages(urls) {
      let order = Math.max(0, ...rows.filter(r => r.section_key === galleryTab).map(r => r.sort_order || 0));
      const inserts = urls.map(u => ({ section_key: galleryTab, image_url: u, description: '', sort_order: ++order }));
      const { data: added, error: e2 } = await sb.from('galleries').insert(inserts).select();
      if (e2) { toast('Could not add photos: ' + errText(e2), 'error'); return; }
      rows = rows.concat(added || []);
      toast(`${inserts.length} ${inserts.length === 1 ? 'photo' : 'photos'} added. Add a caption to each one.`);
      render();
    }
    async function uploadMany(files, btn) {
      if (!files.length) return;
      const done = busy(btn, `Uploading ${files.length}…`);
      const urls = [];
      for (const f of files) { try { urls.push(await uploadImage(f)); } catch (err) { toast(err.message, 'error'); } }
      done();
      if (urls.length) await addImages(urls);
    }
    render();

    root.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-gtab]');
      if (tab) { galleryTab = tab.dataset.gtab; render(); return; }
      if (e.target.closest('[data-g-upload]')) { await uploadMany(await pickFiles({ multiple: true }), e.target.closest('[data-g-upload]')); return; }
      if (e.target.closest('[data-g-library]')) { const urls = await mediaLibrary({ multiple: true }); if (urls && urls.length) await addImages(urls); return; }
      const card = e.target.closest('[data-g]');
      if (!card) return;
      const g = rows.find(r => String(r.id) === card.dataset.g);
      if (e.target.closest('[data-g-move]')) {
        const items = rows.filter(r => r.section_key === galleryTab);
        const i = items.indexOf(g); const j = i + Number(e.target.closest('[data-g-move]').dataset.gMove);
        if (j < 0 || j >= items.length) return;
        const a = rows.indexOf(items[i]); const b = rows.indexOf(items[j]);
        [rows[a], rows[b]] = [rows[b], rows[a]];
        render();
        if (await normalize(galleryTab)) toast('Order updated.');
        return;
      }
      if (e.target.closest('[data-g-save]')) {
        const btn = e.target.closest('[data-g-save]');
        const description = $('[data-g-desc]', card).value.trim();
        const done = busy(btn, 'Saving…');
        const { data: upd, error: err } = await sb.from('galleries').update({ description }).eq('id', g.id).select();
        done();
        if (err || !upd || !upd.length) { toast('Could not save caption: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
        g.description = description; btn.hidden = true; toast('Caption saved.');
        return;
      }
      if (e.target.closest('[data-g-del]')) {
        if (!(await confirmDialog({ title: 'Remove this photo?', message: 'The photo will be removed from this gallery. The image file itself is kept, so you can add it again later from the library.', confirm: 'Remove photo', danger: true }))) return;
        const { data: del, error: err } = await sb.from('galleries').delete().eq('id', g.id).select();
        if (err || !del || !del.length) { toast('Could not remove: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
        rows = rows.filter(r => r !== g); render(); await normalize(galleryTab); toast('Photo removed.');
      }
    });
    root.addEventListener('input', (e) => {
      if (e.target.matches('[data-g-desc]')) { const c = e.target.closest('[data-g]'); const g = rows.find(r => String(r.id) === c.dataset.g); $('[data-g-save]', c).hidden = e.target.value.trim() === (g.description || ''); }
    });
    root.addEventListener('change', async (e) => {
      if (!e.target.matches('[data-g-section]')) return;
      const c = e.target.closest('[data-g]'); const g = rows.find(r => String(r.id) === c.dataset.g);
      const to = e.target.value; const from = g.section_key;
      const sort_order = Math.max(0, ...rows.filter(r => r.section_key === to).map(r => r.sort_order || 0)) + 1;
      const { data: upd, error: err } = await sb.from('galleries').update({ section_key: to, sort_order }).eq('id', g.id).select();
      if (err || !upd || !upd.length) { toast('Could not move photo: ' + (err ? errText(err) : 'permission denied'), 'error'); e.target.value = from; return; }
      g.section_key = to; g.sort_order = sort_order;
      rows = rows.filter(r => r !== g).concat(g);
      render(); await normalize(from);
      toast(`Photo moved to ${GALLERY_SECTIONS.find(s => s.key === to).label}.`);
    });
    root.addEventListener('dragover', (e) => { const dz = e.target.closest('[data-dropzone]'); if (dz) { e.preventDefault(); dz.classList.add('is-over'); } });
    root.addEventListener('dragleave', (e) => { const dz = e.target.closest('[data-dropzone]'); if (dz) dz.classList.remove('is-over'); });
    root.addEventListener('drop', async (e) => {
      const dz = e.target.closest('[data-dropzone]'); if (!dz) return;
      e.preventDefault(); dz.classList.remove('is-over');
      await uploadMany(Array.from(e.dataTransfer.files || []).filter(f => f.type.startsWith('image/')), $('[data-g-upload]', root));
    });
  }

  /* ── News ────────────────────────────────────────────────────────────── */
  async function renderNews(root) {
    const { data, error } = await sb.from('news').select('*').order('date', { ascending: false }).order('id', { ascending: false });
    if (error) throw error;
    let rows = data || [];
    let q = '';
    function list() {
      const f = rows.filter(n => !q || (n.title + ' ' + n.description).toLowerCase().includes(q));
      return f.length ? f.map(n => `<div class="item" data-n="${n.id}">
          ${thumb(n.image_url, 'thumb thumb-lg')}
          <div class="item-main"><strong>${esc(n.title)}</strong><div class="sub"><span>${esc(fmtDate(n.date))}</span>${n.image_url ? '' : '<span class="tag">Text only</span>'}${n.date > new Date().toISOString().slice(0, 10) ? '<span class="tag tag-gold">Future date</span>' : ''}</div></div>
          <div class="item-actions">
            <a class="btn btn-ghost btn-sm" href="article.html?id=${encodeURIComponent(n.id)}" target="_blank" rel="noopener">View</a>
            <button type="button" class="btn btn-ghost btn-sm" data-n-edit>Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-n-del>Delete</button>
          </div></div>`).join('') : `<p class="empty">${q ? 'No stories match your search.' : 'No news has been published yet.'}</p>`;
    }
    root.innerHTML = `<p class="panel-intro">Stories appear on the News page and the latest four on the home page, newest date first.</p>
      <section class="card"><div class="toolbar">
          <div class="field"><label class="visually-hidden" for="news-q">Search news</label><input type="search" id="news-q" placeholder="Search stories"></div>
          <span class="spacer"></span>
          <button type="button" class="btn btn-gold" data-n-new>${icon('plus')} New story</button></div>
        <div class="list" data-list>${list()}</div></section>`;
    const refresh = () => { $('[data-list]', root).innerHTML = list(); };
    $('#news-q', root).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); refresh(); });

    function editor(n = null) {
      const today = new Date().toISOString().slice(0, 10);
      const { el, close } = openDialog({
        title: n ? 'Edit story' : 'New story', size: 'wide',
        body: `<form class="stack" data-news-form novalidate>
            <div class="grid-2">
              ${field({ key: 'title', label: 'Headline', required: true, max: 200 }, n ? n.title : '')}
              ${field({ key: 'date', label: 'Publication date', type: 'date', required: true, help: 'Stories are ordered by this date.' }, n ? n.date : today)}
            </div>
            ${field({ key: 'description', label: 'Story', type: 'textarea', tall: true, max: 10000, help: 'Leave an empty line between paragraphs. The first sentences are used as the summary.' }, n ? n.description : '')}
            ${imageField({ name: 'image_url', label: 'Photo (optional)', value: n ? n.image_url || '' : '', help: 'Stories without a photo are shown as text cards.' })}
          </form>`,
        foot: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-gold" data-n-save>${icon('check')} ${n ? 'Save changes' : 'Publish story'}</button>`,
      });
      const form = $('[data-news-form]', el);
      setTimeout(() => form.elements.title.focus(), 40);
      $('[data-n-save]', el).addEventListener('click', async (ev) => {
        if (!validateContentForm(form, ['title', 'date', 'image_url'])) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(form.elements.date.value)) { toast('Please choose a valid date.', 'error'); return; }
        const payload = { title: form.elements.title.value.trim(), date: form.elements.date.value, description: form.elements.description.value.trim(), image_url: form.elements.image_url.value.trim() };
        const done = busy(ev.currentTarget, n ? 'Saving…' : 'Publishing…');
        const res = n ? await sb.from('news').update(payload).eq('id', n.id).select() : await sb.from('news').insert(payload).select();
        done();
        if (res.error || !res.data || !res.data.length) { toast('Could not save: ' + (res.error ? errText(res.error) : 'permission denied'), 'error'); return; }
        const saved = res.data[0];
        rows = n ? rows.map(r => (r.id === n.id ? saved : r)) : [saved].concat(rows);
        rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
        refresh(); close();
        toast(n ? 'Story updated.' : 'Story published on the website.');
      });
    }
    root.addEventListener('click', async (e) => {
      if (e.target.closest('[data-n-new]')) return editor();
      const item = e.target.closest('[data-n]'); if (!item) return;
      const n = rows.find(r => String(r.id) === item.dataset.n);
      if (e.target.closest('[data-n-edit]')) return editor(n);
      if (e.target.closest('[data-n-del]')) {
        if (!(await confirmDialog({ title: 'Delete this story?', message: `“${esc(n.title)}” will be permanently removed from the website. This cannot be undone.`, confirm: 'Delete story', danger: true }))) return;
        const { data: del, error: err } = await sb.from('news').delete().eq('id', n.id).select();
        if (err || !del || !del.length) { toast('Could not delete: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
        rows = rows.filter(r => r !== n); refresh(); toast('Story deleted.');
      }
    });
    if (pendingAction === 'new-news') { pendingAction = null; editor(); }
  }

  /* ── Staff ───────────────────────────────────────────────────────────── */
  let staffTab = 'Directorates';
  async function renderStaff(root) {
    const { data, error } = await sb.from('staff').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (error) throw error;
    let rows = data || [];
    state.caps.staffVisible = !rows.length || Object.prototype.hasOwnProperty.call(rows[0], 'is_visible');
    let q = '';
    function render() {
      const items = rows.filter(p => p.category === staffTab && (!q || (p.name + ' ' + p.role).toLowerCase().includes(q)));
      root.innerHTML = `<p class="panel-intro">Staff are shown on the Staff page in this order. In School Management, people whose position is exactly “Unit Leader” appear under Unit Leaders; everyone else appears under Department Heads. The person whose position is “School Director” is featured at the top.</p>
        ${state.caps.staffVisible ? '' : `<div class="notice notice-info">${icon('info')}<span>Showing or hiding individual staff becomes available after the database update (website_upgrade_migration.sql).</span></div>`}
        <div class="tabs" role="tablist" aria-label="Staff categories">${['Directorates', 'School Management'].map(c => `<button type="button" class="tab" role="tab" data-stab="${c}" aria-selected="${c === staffTab}">${c}<span class="badge">${rows.filter(p => p.category === c).length}</span></button>`).join('')}</div>
        <section class="card"><div class="toolbar">
            <div class="field"><label class="visually-hidden" for="staff-q">Search staff</label><input type="search" id="staff-q" placeholder="Search by name or position" value="${esc(q)}"></div>
            <span class="spacer"></span><button type="button" class="btn btn-gold" data-s-new>${icon('plus')} Add staff member</button></div>
          <div class="list">${items.map((p, i) => `<div class="item${p.is_visible === false ? ' is-muted' : ''}" data-s="${p.id}">
              ${thumb(p.image_url, 'thumb', p.name)}
              <div class="item-main"><strong>${esc(p.name)}</strong><div class="sub"><span>${esc(p.role || '—')}</span>${p.is_visible === false ? '<span class="tag tag-red">Hidden from website</span>' : ''}</div></div>
              <div class="item-actions">
                ${q ? '' : `<button type="button" class="btn btn-ghost btn-sm btn-icon" data-s-move="-1" aria-label="Move ${esc(p.name)} up" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
                <button type="button" class="btn btn-ghost btn-sm btn-icon" data-s-move="1" aria-label="Move ${esc(p.name)} down" ${i === items.length - 1 ? 'disabled' : ''}>${icon('down')}</button>`}
                ${state.caps.staffVisible ? `<button type="button" class="btn btn-ghost btn-sm" data-s-vis>${p.is_visible === false ? 'Show' : 'Hide'}</button>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-s-edit>Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-s-del>Delete</button>
              </div></div>`).join('') || `<p class="empty">${q ? 'No one matches your search.' : 'No staff in this category yet.'}</p>`}</div></section>`;
      const input = $('#staff-q', root);
      input.addEventListener('input', () => { q = input.value.trim().toLowerCase(); const pos = input.selectionStart; render(); const ni = $('#staff-q', root); ni.focus(); ni.setSelectionRange(pos, pos); });
    }
    async function normalize(category) {
      const items = rows.filter(p => p.category === category);
      const ops = [];
      items.forEach((p, i) => { if (p.sort_order !== i + 1) { p.sort_order = i + 1; ops.push(sb.from('staff').update({ sort_order: i + 1 }).eq('id', p.id).select()); } });
      const res = await Promise.all(ops);
      const bad = res.find(r => r.error || !r.data || !r.data.length);
      if (bad) toast('Could not save the new order: ' + (bad.error ? errText(bad.error) : 'permission denied'), 'error');
      return !bad;
    }
    function editor(p = null) {
      const { el, close } = openDialog({
        title: p ? 'Edit staff member' : 'Add staff member',
        body: `<form class="stack" data-staff-form novalidate>
            ${field({ key: 'name', label: 'Full name', required: true, max: 120, placeholder: 'e.g. Sichale Idosa' }, p ? p.name : '')}
            ${field({ key: 'role', label: 'Position', max: 160, placeholder: 'e.g. Afan Oromo Dept. Head', help: 'Use exactly “Unit Leader” for unit leaders, and “School Director” for the director.' }, p ? p.role : '')}
            <div class="field"><label for="f-category">Category</label><select id="f-category" name="category">${['Directorates', 'School Management'].map(c => `<option ${c === (p ? p.category : staffTab) ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
            ${imageField({ name: 'image_url', label: 'Photograph', value: p ? p.image_url || '' : '', help: 'A portrait (taller than wide) with the face near the top works best.' })}
            ${state.caps.staffVisible ? `<label class="check"><input type="checkbox" name="is_visible" ${!p || p.is_visible !== false ? 'checked' : ''}> Show on the website</label>` : ''}
          </form>`,
        foot: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-gold" data-s-save>${icon('check')} ${p ? 'Save changes' : 'Add to directory'}</button>`,
      });
      const form = $('[data-staff-form]', el);
      setTimeout(() => form.elements.name.focus(), 40);
      $('[data-s-save]', el).addEventListener('click', async (ev) => {
        if (!validateContentForm(form, ['name', 'image_url'])) return;
        const payload = { name: form.elements.name.value.trim(), role: form.elements.role.value.trim(), category: form.elements.category.value, image_url: form.elements.image_url.value.trim() };
        if (state.caps.staffVisible) payload.is_visible = form.elements.is_visible.checked;
        if (!p || p.category !== payload.category) payload.sort_order = Math.max(0, ...rows.filter(r => r.category === payload.category).map(r => r.sort_order || 0)) + 1;
        const done = busy(ev.currentTarget);
        const res = p ? await sb.from('staff').update(payload).eq('id', p.id).select() : await sb.from('staff').insert(payload).select();
        done();
        if (res.error || !res.data || !res.data.length) { toast('Could not save: ' + (res.error ? errText(res.error) : 'permission denied'), 'error'); return; }
        const saved = res.data[0];
        const fromCat = p && p.category;
        rows = p ? rows.filter(r => r.id !== p.id).concat(saved) : rows.concat(saved);
        rows.sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));
        staffTab = saved.category;
        close(); render();
        if (fromCat && fromCat !== saved.category) await normalize(fromCat);
        toast(p ? 'Staff member updated.' : 'Staff member added.');
      });
    }
    render();
    root.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-stab]');
      if (tab) { staffTab = tab.dataset.stab; render(); return; }
      if (e.target.closest('[data-s-new]')) return editor();
      const item = e.target.closest('[data-s]'); if (!item) return;
      const p = rows.find(r => String(r.id) === item.dataset.s);
      if (e.target.closest('[data-s-edit]')) return editor(p);
      if (e.target.closest('[data-s-move]')) {
        const items = rows.filter(r => r.category === staffTab);
        const i = items.indexOf(p); const j = i + Number(e.target.closest('[data-s-move]').dataset.sMove);
        if (j < 0 || j >= items.length) return;
        const a = rows.indexOf(items[i]); const b = rows.indexOf(items[j]);
        [rows[a], rows[b]] = [rows[b], rows[a]];
        render(); if (await normalize(staffTab)) toast('Order updated.');
        return;
      }
      if (e.target.closest('[data-s-vis]')) {
        const is_visible = p.is_visible === false;
        const { data: upd, error: err } = await sb.from('staff').update({ is_visible }).eq('id', p.id).select();
        if (err || !upd || !upd.length) { toast('Could not update: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
        p.is_visible = is_visible; render(); toast(is_visible ? `${p.name} is now shown on the website.` : `${p.name} is now hidden from the website.`);
        return;
      }
      if (e.target.closest('[data-s-del]')) {
        if (!(await confirmDialog({ title: 'Delete staff member?', message: `“${esc(p.name)}” will be permanently removed from the directory.${state.caps.staffVisible ? ' If they may return, consider using “Hide” instead.' : ''}`, confirm: 'Delete', danger: true }))) return;
        const { data: del, error: err } = await sb.from('staff').delete().eq('id', p.id).select();
        if (err || !del || !del.length) { toast('Could not delete: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
        rows = rows.filter(r => r !== p); render(); await normalize(p.category); toast('Staff member deleted.');
      }
    });
    if (pendingAction === 'new-staff') { pendingAction = null; editor(); }
  }

  /* ── Messages (contact form inbox) ───────────────────────────────────── */
  let msgTab = 'new';
  async function renderMessages(root) {
    const { data, error } = await sb.from('contact_messages').select('*').order('created_at', { ascending: false });
    if (isMissingTable(error)) {
      state.caps.messages = false;
      root.innerHTML = `<div class="notice notice-warn">${icon('alert')}<span>The contact-form inbox is not set up yet. Ask whoever manages Supabase to run <code>website_upgrade_migration.sql</code>. Until then, visitors who use the form are asked to contact the school by phone or email instead.</span></div>`;
      return;
    }
    if (error) throw error;
    let rows = data || [];
    const counts = () => ({ new: rows.filter(m => m.status === 'new').length, read: rows.filter(m => m.status === 'read').length, archived: rows.filter(m => m.status === 'archived').length, all: rows.length });
    function render() {
      const c = counts(); state.newMessages = c.new; updateMsgBadge();
      const items = rows.filter(m => msgTab === 'all' || m.status === msgTab);
      root.innerHTML = `<p class="panel-intro">Messages sent through the Contact page. Only administrators can see them. Reply by email using the visitor’s address.</p>
        <div class="tabs" role="tablist">${[['new', 'New'], ['read', 'Read'], ['archived', 'Archived'], ['all', 'All']].map(([k, l]) => `<button type="button" class="tab" role="tab" data-mtab="${k}" aria-selected="${k === msgTab}">${l}<span class="badge">${c[k]}</span></button>`).join('')}</div>
        <section class="card">${items.length ? items.map(m => `<div class="msg${m.status === 'new' ? ' is-new' : ''}" data-m="${m.id}" role="button" tabindex="0" aria-label="Open message from ${esc(m.name)}: ${esc(m.subject)}">
            <span class="avatar">${esc(initials(m.name))}</span>
            <div style="min-width:0"><span class="msg-subject">${esc(m.subject)}</span><div class="msg-from">${esc(m.name)} · ${esc(m.email)}</div><div class="msg-preview">${esc(m.message)}</div></div>
            <time datetime="${esc(m.created_at)}" title="${esc(fmtDate(m.created_at, true))}">${esc(timeAgo(m.created_at))}</time></div>`).join('')
          : `<p class="empty">${msgTab === 'new' ? 'No new messages. 🎉' : 'Nothing here.'}</p>`}</section>`;
    }
    async function setStatus(m, status) {
      const { data: upd, error: err } = await sb.from('contact_messages').update({ status }).eq('id', m.id).select();
      if (err || !upd || !upd.length) { toast('Could not update message: ' + (err ? errText(err) : 'permission denied'), 'error'); return false; }
      m.status = status; return true;
    }
    async function open(m) {
      if (m.status === 'new') await setStatus(m, 'read');
      render();
      const subject = 'Re: ' + m.subject;
      const { el, close } = openDialog({
        title: m.subject,
        body: `<dl class="msg-meta"><dt>From</dt><dd>${esc(m.name)}</dd><dt>Email</dt><dd><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></dd><dt>Received</dt><dd>${esc(fmtDate(m.created_at, true))}</dd></dl><div class="msg-body">${esc(m.message)}</div>`,
        foot: `<button type="button" class="btn btn-danger left" data-m-del>Delete</button>
          <button type="button" class="btn btn-ghost" data-m-status="${m.status === 'archived' ? 'read' : 'archived'}">${m.status === 'archived' ? 'Move to inbox' : 'Archive'}</button>
          <button type="button" class="btn btn-ghost" data-m-status="new">Mark as unread</button>
          <a class="btn btn-primary" href="mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(subject)}">Reply by email</a>`,
      });
      el.addEventListener('click', async (e) => {
        const st = e.target.closest('[data-m-status]');
        if (st) { if (await setStatus(m, st.dataset.mStatus)) { toast(st.dataset.mStatus === 'archived' ? 'Message archived.' : st.dataset.mStatus === 'new' ? 'Marked as unread.' : 'Moved to inbox.'); close(); render(); } return; }
        if (e.target.closest('[data-m-del]')) {
          if (!(await confirmDialog({ title: 'Delete message?', message: 'This message will be permanently deleted.', confirm: 'Delete message', danger: true }))) return;
          const { data: del, error: err } = await sb.from('contact_messages').delete().eq('id', m.id).select();
          if (err || !del || !del.length) { toast('Could not delete: ' + (err ? errText(err) : 'permission denied'), 'error'); return; }
          rows = rows.filter(r => r !== m); close(); render(); toast('Message deleted.');
        }
      });
    }
    render();
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-mtab]'); if (t) { msgTab = t.dataset.mtab; render(); return; }
      const m = e.target.closest('[data-m]'); if (m) open(rows.find(r => String(r.id) === m.dataset.m));
    });
    root.addEventListener('keydown', (e) => {
      const m = e.target.closest('[data-m]');
      if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(rows.find(r => String(r.id) === m.dataset.m)); }
    });
  }

  /* ── Administrators ──────────────────────────────────────────────────── */
  const isSuper = () => state.me && state.me.role === 'super_admin';
  function lastSignIn(iso) { return iso ? 'last sign-in ' + fmtDate(iso) : 'has not signed in yet'; }

  async function renderAdmins(root) {
    root.innerHTML = `<p class="panel-intro">Who can sign in to this dashboard. Administrators can edit all website content; super administrators can also add and remove administrators.</p>
      <section class="card"><div class="card-head"><h2>My account</h2></div>
        <p style="color:var(--muted);margin-bottom:1rem">Signed in as <strong>${esc(state.me.full_name || state.me.email)}</strong> (${esc(state.me.email)}) — ${esc(ROLE_LABEL[state.me.role] || state.me.role)}.</p>
        <form class="grid-2" data-pw-form novalidate>
          <div class="field"><label for="new-password">New password</label><input type="password" id="new-password" autocomplete="new-password" minlength="10"><p class="hint">At least 10 characters. A short sentence is easy to remember and hard to guess.</p></div>
          <div class="field"><label for="confirm-password">Repeat new password</label><input type="password" id="confirm-password" autocomplete="new-password"></div>
          <div><button type="submit" class="btn btn-primary">Change my password</button></div>
        </form></section>
      ${isSuper() ? `<section class="card"><div class="card-head"><h2>Add an administrator</h2><p>First create their login in Supabase (Authentication → Users → Add user, tick “Auto Confirm User”). Then add the same email here.</p></div>
        <form class="grid-3" data-add-form novalidate>
          <div class="field"><label for="admin-add-email">Login email</label><input type="email" id="admin-add-email" autocomplete="off" required></div>
          <div class="field"><label for="admin-add-name">Full name</label><input type="text" id="admin-add-name" autocomplete="off" maxlength="120"></div>
          <div class="field"><label for="admin-add-role">Role</label><select id="admin-add-role"><option value="admin">Administrator</option><option value="super_admin">Super administrator</option></select></div>
          <div><button type="submit" class="btn btn-gold">${icon('plus')} Add administrator</button></div>
        </form></section>` : ''}
      <section class="card"><div class="card-head"><h2>Current administrators</h2></div><div class="list" data-admins><div class="skel"></div></div></section>`;

    async function loadList() {
      const box = $('[data-admins]', root);
      const { data, error } = await sb.rpc('list_admins');
      if (error) { box.innerHTML = `<p class="empty">Could not load: ${esc(errText(error))}</p>`; return; }
      box.innerHTML = (data || []).map((a) => {
        const me = a.user_id === state.me.user_id;
        const display = a.full_name || a.email;
        const controls = isSuper() && !me ? `<select class="input" style="min-height:34px;width:auto" data-role="${esc(a.user_id)}" aria-label="Role for ${esc(display)}">
            <option value="admin" ${a.role === 'admin' ? 'selected' : ''}>Administrator</option><option value="super_admin" ${a.role === 'super_admin' ? 'selected' : ''}>Super administrator</option></select>
          <button type="button" class="btn btn-danger btn-sm" data-remove="${esc(a.user_id)}" data-name="${esc(display)}">Remove</button>` : '';
        return `<div class="item"><span class="avatar">${esc(initials(display))}</span>
          <div class="item-main"><strong>${esc(display)}${me ? ' <span class="tag tag-navy">You</span>' : ''}</strong><div class="sub"><span>${esc(a.email)}</span><span class="tag ${a.role === 'super_admin' ? 'tag-gold' : ''}">${esc(ROLE_LABEL[a.role] || a.role)}</span><span>${esc(lastSignIn(a.last_sign_in_at))}</span></div></div>
          <div class="item-actions">${controls}</div></div>`;
      }).join('') || '<p class="empty">No administrators found.</p>';
    }
    loadList();

    $('[data-pw-form]', root).addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = $('#new-password', root).value; const pw2 = $('#confirm-password', root).value;
      if (pw.length < 10) { toast('Your new password must be at least 10 characters.', 'error'); return; }
      if (pw !== pw2) { toast('The two passwords do not match.', 'error'); return; }
      const done = busy($('button[type="submit"]', e.target));
      const { error } = await sb.auth.updateUser({ password: pw });
      done();
      if (error) { toast('Could not change password: ' + errText(error), 'error'); return; }
      e.target.reset(); toast('Password changed.');
    });
    const addForm = $('[data-add-form]', root);
    addForm && addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#admin-add-email', root).value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { toast('Please enter a valid login email.', 'error'); return; }
      const done = busy($('button[type="submit"]', addForm), 'Adding…');
      const { error } = await sb.rpc('add_admin_by_email', { p_email: email, p_full_name: $('#admin-add-name', root).value.trim(), p_role: $('#admin-add-role', root).value });
      done();
      if (error) { toast(errText(error), 'error'); return; }
      addForm.reset(); toast('Administrator added.'); loadList();
    });
    root.addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-role]'); if (!sel) return;
      const ok = await confirmDialog({ title: 'Change role?', message: sel.value === 'super_admin' ? 'Super administrators can add and remove other administrators.' : 'This person will no longer be able to manage administrators.', confirm: 'Change role' });
      if (!ok) { loadList(); return; }
      const { data, error } = await sb.from('admins').update({ role: sel.value }).eq('user_id', sel.dataset.role).select();
      if (error) toast('Could not change role: ' + errText(error), 'error');
      else if (!data || !data.length) toast('Could not change role — only super administrators can do this.', 'error');
      else toast('Role updated.');
      loadList();
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-remove]'); if (!b) return;
      if (!(await confirmDialog({ title: 'Remove administrator?', message: `${esc(b.dataset.name)} will lose access to this dashboard immediately. Their Supabase login still exists — delete it in Supabase too if they have left.`, confirm: 'Remove', danger: true }))) return;
      const { data, error } = await sb.from('admins').delete().eq('user_id', b.dataset.remove).select();
      if (error) toast('Could not remove: ' + errText(error), 'error');
      else if (!data || !data.length) toast('Could not remove — only super administrators can do this.', 'error');
      else toast('Administrator removed.');
      loadList();
    });
  }

  /* ── Help ────────────────────────────────────────────────────────────── */
  function renderHelp(root) {
    const block = (title, steps) => `<section class="card help"><h3>${title}</h3><ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol></section>`;
    root.innerHTML = `<p class="panel-intro">A plain-language guide for administrators — no technical knowledge needed. You cannot break the website: everything can be edited again later.</p>
      <div class="grid-2">
        ${block('Editing text (welcome message, mission, contact details…)', ['Open the right page in the menu: <strong>Home page</strong>, <strong>About page</strong>, <strong>Academics</strong> or <strong>Branding &amp; contact</strong>.', 'Click into a box and type, just like in a word processor.', 'Press the gold <strong>Save changes</strong> button at the bottom. The website updates within seconds.'])}
        ${block('Changing a photo', ['Next to any photo, press <strong>Upload</strong> to send a new photo from your computer or phone, or <strong>Choose from library</strong> to reuse one.', 'Large photos are resized automatically, so you can upload them straight from a camera or phone.', 'Press <strong>Save</strong>.'])}
        ${block('Posting news', ['Open <strong>News</strong> and press <strong>New story</strong>.', 'Enter a headline, the date, the story, and optionally a photo. Leave an empty line between paragraphs.', 'Press <strong>Publish story</strong>. It appears at the top of the News page and on the home page.'])}
        ${block('Updating enrolment numbers', ['Open <strong>Academics</strong>.', 'Type the new numbers in the Enrolment figures section. Totals update automatically.', 'Press <strong>Save changes</strong>. Please use only real, current figures.'])}
        ${block('Managing staff', ['Open <strong>Staff directory</strong> and choose Directorates or School Management.', 'Use <strong>Add staff member</strong>, <strong>Edit</strong>, the arrows to change the order, or <strong>Hide</strong> to take someone off the website without deleting them.', 'For unit leaders, the position must be exactly “Unit Leader”.'])}
        ${block('Photo galleries', ['Open <strong>Photo galleries</strong> and pick a gallery.', 'Drag photos into the box or press <strong>Upload photos</strong>, then write a short caption for each and press <strong>Save</strong>.', 'Use the arrows to reorder, or “Move to” to place a photo in another gallery.'])}
        ${block('Contact form messages', ['Open <strong>Messages</strong>. New messages are highlighted, and a gold number in the menu shows how many are unread.', 'Click a message to read it, then press <strong>Reply by email</strong>.', 'Archive messages you have dealt with to keep the inbox tidy.'])}
        ${block('Administrators &amp; passwords', ['Super administrators add people in two steps: create the login in Supabase (Authentication → Users → Add user, tick “Auto Confirm User”), then add the same email under <strong>Administrators</strong>.', 'Change your own password under <strong>Administrators → My account</strong>.', 'For security you are signed out when you close the browser tab, or after ' + IDLE_MINUTES + ' minutes without activity.'])}
      </div>`;
  }

  /* ── Authentication ──────────────────────────────────────────────────── */
  let activeUserId = null;
  function showLogin(message) {
    $('#app').hidden = true;
    $('#login-view').hidden = false;
    $('#login-password').value = '';
    const box = $('#login-error');
    if (message) { box.textContent = message; box.hidden = false; } else box.hidden = true;
    document.title = 'Sign in — HUMS Content Dashboard';
  }
  async function showApp(session, row) {
    state.me = { user_id: session.user.id, email: session.user.email, full_name: row.full_name || '', role: row.role };
    $('#login-view').hidden = true;
    $('#app').hidden = false;
    $('#me-name').textContent = state.me.full_name || state.me.email;
    $('#me-role').textContent = ROLE_LABEL[state.me.role] || state.me.role;
    $('#me-avatar').textContent = initials(state.me.full_name || state.me.email);
    buildNav();
    // Probe for the optional tables so the menu badge works from the start
    const probe = await sb.from('contact_messages').select('id, status');
    if (isMissingTable(probe.error)) state.caps.messages = false;
    else if (!probe.error) { state.newMessages = (probe.data || []).filter(m => m.status === 'new').length; updateMsgBadge(); }
    currentPanel = null;
    route();
  }
  async function handleSession(session) {
    if (!session) { activeUserId = null; state.me = null; showLogin(); return; }
    if (activeUserId === session.user.id) return;
    activeUserId = session.user.id;
    const { data: row, error } = await sb.from('admins').select('role, full_name').eq('user_id', session.user.id).maybeSingle();
    if (activeUserId !== session.user.id) return;
    if (error || !row) {
      activeUserId = null;
      showLogin(error
        ? 'Could not verify administrator access (' + errText(error) + '). If the site was just updated, make sure multi_admin_migration.sql has been run in Supabase.'
        : 'This account is not an authorised administrator. Please ask a super administrator to add you.');
      await sb.auth.signOut();
      return;
    }
    showApp(session, row);
  }

  // Sign out after a period without activity (shared school computers)
  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    if (!state.me) return;
    idleTimer = setTimeout(async () => {
      state.dirty = false;
      await sb.auth.signOut();
      showLogin(`You were signed out after ${IDLE_MINUTES} minutes without activity.`);
    }, IDLE_MINUTES * 60 * 1000);
  }
  ['click', 'keydown', 'pointermove', 'scroll'].forEach(ev => document.addEventListener(ev, resetIdle, { passive: true }));

  /* ── Sidebar (mobile) ────────────────────────────────────────────────── */
  function openSidebar() { $('#sidebar').classList.add('is-open'); $('#scrim').hidden = false; $('#menu-btn').setAttribute('aria-expanded', 'true'); const a = $('#side-nav a'); a && a.focus(); }
  function closeSidebar() { $('#sidebar').classList.remove('is-open'); $('#scrim').hidden = true; $('#menu-btn').setAttribute('aria-expanded', 'false'); }

  /* ── Boot ────────────────────────────────────────────────────────────── */
  function boot() {
    if (!sb) {
      showLogin('This dashboard is not connected to Supabase. Set supabaseUrl and supabaseKey in config.js (public values from Supabase → Project Settings → API).');
      $('#login-btn').disabled = true;
      return;
    }
    $('#pw-toggle').addEventListener('click', (e) => {
      const input = $('#login-password'); const show = input.type === 'password';
      input.type = show ? 'text' : 'password'; e.currentTarget.textContent = show ? 'Hide' : 'Show'; e.currentTarget.setAttribute('aria-pressed', String(show));
    });
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#login-email').value.trim(); const password = $('#login-password').value;
      const box = $('#login-error'); box.hidden = true;
      if (!email || !password) { box.textContent = 'Please enter your email and password.'; box.hidden = false; return; }
      const done = busy($('#login-btn'), 'Signing in…');
      const { error } = await sb.auth.signInWithPassword({ email, password });
      done();
      if (error) { box.textContent = /invalid/i.test(errText(error)) ? 'Incorrect email or password. Please try again.' : errText(error); box.hidden = false; $('#login-password').select(); }
    });
    $('#logout-btn').addEventListener('click', async () => {
      if (state.dirty && !(await confirmDialog({ title: 'Sign out without saving?', message: 'You have unsaved changes that will be lost.', confirm: 'Sign out', danger: true }))) return;
      state.dirty = false;
      await sb.auth.signOut();
    });
    $('#menu-btn').addEventListener('click', openSidebar);
    $('#scrim').addEventListener('click', closeSidebar);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#sidebar').classList.contains('is-open')) { closeSidebar(); $('#menu-btn').focus(); } });
    window.addEventListener('hashchange', () => { if (state.me) route(); });

    sb.auth.getSession().then(({ data }) => handleSession(data.session));
    sb.auth.onAuthStateChange((_event, session) => {
      // Deferred on purpose: calling Supabase directly inside this callback can deadlock.
      setTimeout(() => { handleSession(session); resetIdle(); }, 0);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

'use strict';
/* متجر البحر — store logic (v2)
   Data files (shapes unchanged — installed apps read version.json):
     apps/index.json          list of app ids
     apps/<id>/app.json       name, description, category, section, developer, developerId,
                              icon, downloads, license, source, website, screenshots[], features[]
     apps/<id>/version.json   current version (read by the apps themselves)
     apps/<id>/releases.json  version history
   Sections: "bahr" = Adel's own apps, "picks" = curated open-source apps. */

const DEFAULT_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="16" fill="#0b4a3a"/>' +
  '<circle cx="32" cy="23" r="6" fill="none" stroke="#e8c25a" stroke-width="3.2"/>' +
  '<path d="M8 40c6 0 6-4 12-4s6 4 12 4 6-4 12-4 6 4 12 4" fill="none" stroke="#e8c25a" stroke-width="3.4" stroke-linecap="round"/>' +
  '</svg>');

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function normalize(value) {
  return String(value == null ? '' : value)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '—';
  if (n < 1024) return n + ' بايت';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0).replace(/\.0$/, '') + ' كيلوبايت';
  const mb = n / (1024 * 1024);
  return (mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)).replace(/\.0$/, '') + ' ميجابايت';
}
function formatCount(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 1000000) return (v / 1000).toFixed(v < 10000 ? 1 : 0).replace(/\.0$/, '') + ' ألف';
  return (v / 1000000).toFixed(1).replace(/\.0$/, '') + ' مليون';
}
function formatDate(iso, short) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const opts = short
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'long', year: 'numeric' };
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', opts).format(d); }
  catch (e) { return d.toISOString().slice(0, 10); }
}
async function getJSON(path) {
  const sep = path.indexOf('?') === -1 ? '?' : '&';
  const res = await fetch(path + sep + 'v=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(path + ' -> ' + res.status);
  return res.json();
}
async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  const runners = [];
  const size = Math.max(1, Math.min(limit, items.length));
  for (let r = 0; r < size; r++) {
    runners.push((async function () {
      while (next < items.length) {
        const idx = next++;
        try { out[idx] = await worker(items[idx], idx); } catch (e) { out[idx] = null; }
      }
    })());
  }
  await Promise.all(runners);
  return out;
}

async function loadIndex() {
  try {
    const data = await getJSON('apps/index.json');
    const ids = Array.isArray(data) ? data : (data && data.apps) || [];
    return ids.filter(function (x) { return typeof x === 'string' && x; });
  } catch (e) { return []; }
}
function loadMeta(id) { return getJSON('apps/' + encodeURIComponent(id) + '/app.json').catch(function () { return null; }); }
function loadVersion(id) { return getJSON('apps/' + encodeURIComponent(id) + '/version.json').catch(function () { return null; }); }
async function loadReleases(id) {
  try {
    const data = await getJSON('apps/' + encodeURIComponent(id) + '/releases.json');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.releases)) return data.releases;
    return [];
  } catch (e) { return []; }
}

function sectionOf(meta) { return meta && meta.section === 'picks' ? 'picks' : 'bahr'; }
function isPublished(version) { return !!(version && !version.placeholder && Number(version.versionCode) > 0); }
function iconOf(meta, id) {
  const file = (meta && meta.icon) || 'icon.png';
  return 'apps/' + encodeURIComponent(id) + '/' + String(file).replace(/^\/+/, '');
}
function apkHref(id, version) {
  if (version && version.apkUrl) return version.apkUrl;
  return 'apps/' + encodeURIComponent(id) + '/' + encodeURIComponent(id) + '.apk';
}
function devSlug(meta) {
  if (!meta) return '';
  if (meta.developerId) return meta.developerId;
  if (!meta.developer) return '';
  return normalize(meta.developer).replace(/\s+/g, '-');
}
function shortLicense(lic) { return String(lic || '').trim().replace(/-or-later$/, '').replace(/-only$/, ''); }
function hostOf(url) { try { return new URL(url).host.replace(/^www\./, ''); } catch (e) { return String(url || ''); } }
function arr(value) { return Array.isArray(value) ? value.filter(function (x) { return x; }) : []; }

/* ---------- theme ---------- */
function systemDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}
function currentTheme() {
  const set = document.documentElement.getAttribute('data-theme');
  if (set === 'dark' || set === 'light') return set;
  return systemDark() ? 'dark' : 'light';
}
function applyTheme(theme, persist) {
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) { try { localStorage.setItem('bahr-theme', theme); } catch (e) {} }
  const btn = document.getElementById('theme');
  if (btn) {
    btn.setAttribute('aria-pressed', String(theme === 'dark'));
    btn.title = theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
    const label = btn.querySelector('.theme-label');
    if (label) label.textContent = theme === 'dark' ? 'نهاري' : 'ليلي';
  }
}
function initTheme() {
  let stored = null;
  try { stored = localStorage.getItem('bahr-theme'); } catch (e) {}
  let url = null;
  try { url = new URLSearchParams(location.search).get('theme'); } catch (e) {}
  if (url === 'dark' || url === 'light') applyTheme(url, false);
  else if (stored === 'dark' || stored === 'light') applyTheme(stored, false);
  else applyTheme(systemDark() ? 'dark' : 'light', false);
  const btn = document.getElementById('theme');
  if (btn) btn.addEventListener('click', function () {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', true);
  });
}

/* ---------- cards ---------- */
function cardHtml(app) {
  const v = app.version;
  const published = isPublished(v);
  const isBahr = app.section === 'bahr';
  const lic = !isBahr && app.license ? shortLicense(app.license) : '';
  const dl = Number(app.downloads) > 0 ? formatCount(app.downloads) + ' تحميل' : '';
  const versionText = published ? (v.versionName || String(v.versionCode)) : (v ? 'قريباً' : '—');
  const sizeText = published ? formatBytes(v.apkSizeBytes) : '—';
  const dateText = published ? formatDate(v.publishedAt, true) : '—';
  return '' +
    '<a class="card' + (isBahr ? ' bahr' : '') + '" href="app.html?id=' + encodeURIComponent(app.id) + '">' +
      '<div class="card-top">' +
        '<img class="card-icon" src="' + escapeHtml(app.icon) + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=DEFAULT_ICON">' +
        '<div class="card-body">' +
          '<div class="card-tags">' +
            '<span class="cat">' + escapeHtml(app.category) + '</span>' +
            (isBahr ? '<span class="tag tag-bahr">من البحر</span>' : '<span class="tag tag-os">مفتوح المصدر</span>') +
          '</div>' +
          '<h3>' + escapeHtml(app.name) + '</h3>' +
          '<p class="card-desc">' + escapeHtml(app.description) + '</p>' +
        '</div>' +
      '</div>' +
      '<dl class="card-meta">' +
        '<div><dt>الإصدار</dt><dd><bdi>' + escapeHtml(versionText) + '</bdi></dd></div>' +
        '<div><dt>الحجم</dt><dd>' + escapeHtml(sizeText) + '</dd></div>' +
        '<div><dt>آخر تحديث</dt><dd>' + escapeHtml(dateText) + '</dd></div>' +
      '</dl>' +
      (lic || dl ? '<div class="card-foot">' +
        (lic ? '<span class="lic">' + escapeHtml(lic) + '</span>' : '<span></span>') +
        (dl ? '<span class="card-dl">' + escapeHtml(dl) + '</span>' : '') +
      '</div>' : '') +
    '</a>';
}

/* ---------- home ---------- */
async function initHome() {
  const grid = document.getElementById('grid');
  const emptyEl = document.getElementById('empty');
  const chipsEl = document.getElementById('cats');
  const sortEl = document.getElementById('sort');
  const sectionsEl = document.getElementById('sections');
  const q = document.getElementById('q');
  const statsEl = document.getElementById('stats');
  const countEl = document.getElementById('count');

  grid.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';

  const ids = await loadIndex();
  let items = [];
  let activeSection = 'all';
  let activeCat = '*';
  let query = '';
  let sort = 'newest';

  function emptyCopy() {
    if (activeSection === 'bahr') return {
      title: 'لسه مفيش برامج من البحر',
      text: 'تسبيحانة وأول تطبيق من صنعنا هينزل هنا قريب إن شاء الله. لحد ساعتها، بص على برامج هتفيدك.',
      cta: '<button class="btn btn-ghost btn-sm" data-goto="picks">شوف برامج هتفيدك</button>'
    };
    if (activeSection === 'picks') return {
      title: 'قايمة برامج هتفيدك بتتجهز',
      text: 'بنختار تطبيقات مفتوحة المصدر مفيدة، وكل واحد بيظهر هنا برخصته ومطوره الأصلي.',
      cta: ''
    };
    return {
      title: 'المتجر لسه فاضي',
      text: 'أول تطبيق هينزل هنا قريب إن شاء الله. كل تطبيق بيوصلك بملف إصدار ورابط تحميل ثابت.',
      cta: ''
    };
  }

  function render() {
    const qn = normalize(query);
    let shown = items.filter(function (it) {
      if (it.hidden) return false;
      if (activeSection !== 'all' && it.section !== activeSection) return false;
      if (activeCat !== '*' && it.category !== activeCat) return false;
      if (!qn) return true;
      return normalize(it.name + ' ' + it.description + ' ' + it.category + ' ' + (it.developer || '')).indexOf(qn) !== -1;
    });

    shown = shown.slice().sort(function (a, b) {
      if (activeSection === 'all') {
        const s = (a.section === 'bahr' ? 0 : 1) - (b.section === 'bahr' ? 0 : 1);
        if (s) return s;
      }
      if (sort === 'downloads') {
        const d = (Number(b.downloads) || 0) - (Number(a.downloads) || 0);
        if (d) return d;
      }
      if (sort === 'alpha') return String(a.name).localeCompare(String(b.name), 'ar');
      const da = (a.version && a.version.publishedAt) || '';
      const db = (b.version && b.version.publishedAt) || '';
      if (da !== db) return db.localeCompare(da);
      return String(a.name).localeCompare(String(b.name), 'ar');
    });

    if (countEl) countEl.textContent = shown.length ? shown.length + ' ' + (shown.length === 1 ? 'تطبيق' : 'تطبيقات') : '';

    if (!shown.length) {
      grid.innerHTML = '';
      const c = emptyCopy();
      emptyEl.hidden = false;
      emptyEl.innerHTML = '<div class="em-mark">' + waveIcon() + '</div><h3>' + escapeHtml(c.title) + '</h3><p>' + escapeHtml(c.text) + '</p>' +
        (c.cta ? '<p style="margin-top:1.1rem">' + c.cta + '</p>' : '');
      return;
    }
    emptyEl.hidden = true;
    grid.innerHTML = shown.map(cardHtml).join('');
  }

  function renderChips() {
    const cats = [];
    items.forEach(function (it) {
      if (it.hidden) return;
      if (activeSection !== 'all' && it.section !== activeSection) return;
      if (it.category && cats.indexOf(it.category) === -1) cats.push(it.category);
    });
    if (cats.length < 2) { chipsEl.innerHTML = ''; return; }
    chipsEl.innerHTML = '<button class="chip" data-cat="*" aria-pressed="' + (activeCat === '*' ? 'true' : 'false') + '">الكل</button>' +
      cats.map(function (c) {
        return '<button class="chip" data-cat="' + escapeHtml(c) + '" aria-pressed="' + (activeCat === c ? 'true' : 'false') + '">' + escapeHtml(c) + '</button>';
      }).join('');
  }

  function setSection(sec) {
    activeSection = sec;
    activeCat = '*';
    if (sectionsEl) {
      Array.prototype.forEach.call(sectionsEl.querySelectorAll('.seg'), function (b) {
        b.setAttribute('aria-selected', String(b.getAttribute('data-section') === sec));
      });
    }
    renderChips();
    render();
  }

  const metas = await pool(ids, 8, loadMeta);
  items = ids.map(function (id, i) {
    const m = metas[i] || {};
    return {
      id: id,
      name: m.name || id,
      description: m.description || '',
      category: m.category || 'تطبيقات',
      developer: m.developer || '',
      license: m.license || '',
      section: sectionOf(m),
      downloads: Number(m.downloads) || 0,
      hidden: !!m.hidden,
      icon: iconOf(m, id),
      version: null
    };
  });

  if (statsEl) {
    const n = items.filter(function (i) { return !i.hidden; }).length;
    statsEl.innerHTML = n
      ? '<span><b>' + n + '</b> ' + (n === 1 ? 'تطبيق' : 'تطبيقات') + '</span><span>تحميل مباشر <b>APK</b></span><span>بدون <b>حساب</b></span>'
      : '<span>تحميل مباشر <b>APK</b></span><span>بدون <b>حساب</b></span><span>بدون <b>متجر جوجل</b></span>';
  }

  renderChips();
  render();

  const versions = await pool(items.map(function (i) { return i.id; }), 8, loadVersion);
  items.forEach(function (it, i) { it.version = versions[i]; });
  render();

  if (sectionsEl) {
    sectionsEl.addEventListener('click', function (ev) {
      const btn = ev.target.closest('.seg');
      if (btn) setSection(btn.getAttribute('data-section'));
    });
  }
  if (emptyEl) {
    emptyEl.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-goto]');
      if (b) setSection(b.getAttribute('data-goto'));
    });
  }
  chipsEl.addEventListener('click', function (ev) {
    const btn = ev.target.closest('.chip');
    if (!btn) return;
    activeCat = btn.getAttribute('data-cat');
    Array.prototype.forEach.call(chipsEl.querySelectorAll('.chip'), function (b) {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    render();
  });
  if (sortEl) {
    sortEl.addEventListener('click', function (ev) {
      const btn = ev.target.closest('.chip');
      if (!btn) return;
      sort = btn.getAttribute('data-sort');
      Array.prototype.forEach.call(sortEl.querySelectorAll('.chip'), function (b) {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      render();
    });
  }
  if (q) {
    q.addEventListener('input', function () { query = q.value; render(); });
    q.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { q.value = ''; query = ''; render(); }
    });
  }
}

/* ---------- app page ---------- */
async function loadAppBundle(id) {
  const out = await pool(['meta', 'version'], 2, function (what) {
    return what === 'meta' ? loadMeta(id) : loadVersion(id);
  });
  return { id: id, meta: out[0], version: out[1] };
}

function shotsPanel(id, meta) {
  const shots = arr(meta.screenshots);
  if (!shots.length) return '';
  return '<section class="panel" style="margin-top:1rem">' +
    '<h2>صور من التطبيق</h2>' +
    '<div class="shots">' + shots.map(function (s) {
      const file = typeof s === 'string' ? s : (s && s.src) || '';
      const cap = (s && s.caption) || '';
      if (!file) return '';
      const src = /^https?:/i.test(file) ? file : 'apps/' + encodeURIComponent(id) + '/' + String(file).replace(/^\/+/, '');
      return '<figure class="shot" style="margin:0">' +
        '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(cap || 'صورة من التطبيق') + '" loading="lazy">' +
        (cap ? '<figcaption class="shot-cap">' + escapeHtml(cap) + '</figcaption>' : '') +
        '</figure>';
    }).join('') + '</div></section>';
}

function featuresPanel(meta) {
  const features = arr(meta.features);
  if (!features.length) return '';
  return '<section class="panel" style="margin-top:1rem">' +
    '<h2>المميزات</h2><ul class="features">' +
    features.map(function (f) {
      return '<li>' + checkIcon() + '<span>' + escapeHtml(f) + '</span></li>';
    }).join('') + '</ul></section>';
}

async function initApp() {
  const root = document.getElementById('app');
  const id = new URLSearchParams(location.search).get('id') || '';
  if (!id) { renderMissing(root, 'مفيش تطبيق محدد', 'اختار تطبيق من المتجر الأول.'); return; }

  root.innerHTML = '<div class="skeleton" style="height:180px"></div>';
  const b = await loadAppBundle(id);
  if (!b.meta && !b.version) { renderMissing(root, 'التطبيق مش موجود', 'يمكن الرابط قديم أو التطبيق اتشال من المتجر.'); return; }

  const meta = b.meta || {};
  const version = b.version;
  const isBahr = sectionOf(meta) === 'bahr';
  const name = meta.name || (version && version.displayName) || id;
  const description = meta.description || (version && version.description) || '';
  const category = meta.category || 'تطبيقات';
  const developer = meta.developer || '';
  const license = meta.license || (version && version.license) || '';
  const downloads = Number(meta.downloads) || 0;
  const published = isPublished(version);
  const href = apkHref(id, version);
  const pkg = meta.packageName || (version && version.packageName) || '';

  document.title = name + ' — متجر البحر';

  const dl = published
    ? '<a class="btn btn-gold" href="' + escapeHtml(href) + '" download>' + downloadIcon() + 'تحميل التطبيق</a>'
    : '<a class="btn btn-gold" aria-disabled="true">' + downloadIcon() + 'التحميل قريباً</a>';

  const badge = isBahr
    ? '<span class="hero-badge tag-bahr">من برامج البحر</span>'
    : '<span class="hero-badge tag-os">مفتوح المصدر</span>';

  const banner = isBahr
    ? '<div class="bahr-banner">' + waveIcon() + '<span>تطبيق من صنع فريق البحر.</span></div>'
    : '<div class="os-banner"><span class="tag tag-os">مفتوح المصدر</span>' +
        (license ? '<span>الرخصة: <b>' + escapeHtml(license) + '</b></span>' : '') +
        (developer ? '<span>المطور الأصلي: <b>' + escapeHtml(developer) + '</b></span>' : '') +
      '</div>';

  const rows = [];
  if (developer) rows.push('<dt>المطور</dt><dd>' +
    (isBahr ? escapeHtml(developer) : '<a href="developer.html?id=' + encodeURIComponent(devSlug(meta)) + '">' + escapeHtml(developer) + '</a>') +
    '</dd>');
  rows.push('<dt>الترخيص</dt><dd><bdi>' + escapeHtml(license || 'غير مذكور') + '</bdi></dd>');
  const site = meta.website || meta.fdroid || '';
  if (site) rows.push('<dt>الصفحة الرسمية</dt><dd><a href="' + escapeHtml(site) + '" target="_blank" rel="noopener">' + escapeHtml(hostOf(site)) + '</a></dd>');
  if (meta.source) rows.push('<dt>الكود المصدري</dt><dd><a href="' + escapeHtml(meta.source) + '" target="_blank" rel="noopener">' + escapeHtml(hostOf(meta.source)) + '</a></dd>');
  if (meta.fdroid) rows.push('<dt>على F-Droid</dt><dd><a href="' + escapeHtml(meta.fdroid) + '" target="_blank" rel="noopener">f-droid.org</a></dd>');
  if (pkg) rows.push('<dt>اسم الحزمة</dt><dd><bdi>' + escapeHtml(pkg) + '</bdi></dd>');
  rows.push('<dt>كود الإصدار</dt><dd><bdi>' + escapeHtml(published ? version.versionCode : '—') + '</bdi></dd>');
  if (published && version.sha256) rows.push('<dt>بصمة SHA-256</dt><dd><bdi style="font-size:.78rem">' + escapeHtml(version.sha256) + '</bdi></dd>');
  rows.push('<dt>ملف الإصدار</dt><dd><a href="apps/' + encodeURIComponent(id) + '/version.json">version.json</a></dd>');

  root.innerHTML = '' +
    '<nav class="crumbs"><a href="./">متجر البحر</a> <span aria-hidden="true">›</span> ' + escapeHtml(name) + '</nav>' +
    '<section class="app-hero">' +
      '<img class="icon" src="' + escapeHtml(iconOf(meta, id)) + '" alt="" onerror="this.onerror=null;this.src=DEFAULT_ICON">' +
      '<div>' +
        '<div class="card-tags"><span class="cat">' + escapeHtml(category) + '</span>' + badge + '</div>' +
        '<h1>' + escapeHtml(name) + '</h1>' +
        '<p class="desc">' + escapeHtml(description) + '</p>' +
      '</div>' +
      '<div class="actions">' + dl +
        '<a class="btn btn-ghost" href="install.html">إزاي تثبّته</a>' +
      '</div>' +
    '</section>' +
    '<dl class="meta">' +
      metaCell('الإصدار الحالي', published ? (version.versionName || String(version.versionCode)) : '—') +
      metaCell('حجم الملف', published ? formatBytes(version.apkSizeBytes) : '—') +
      metaCell('آخر تحديث', published ? formatDate(version.publishedAt) : '—') +
      metaCell('التحميلات', downloads ? formatCount(downloads) : '—') +
    '</dl>' +
    shotsPanel(id, meta) +
    featuresPanel(meta) +
    '<div class="panels">' +
      '<section class="panel">' +
        '<h2>ملاحظات الإصدار</h2>' +
        '<p class="notes">' + escapeHtml((version && version.releaseNotes) || 'مفيش ملاحظات مكتوبة للإصدار ده.') + '</p>' +
        '<p style="margin:.7rem 0 0"><a class="btn btn-ghost btn-sm" href="releases.html?id=' + encodeURIComponent(id) + '">كل الإصدارات</a></p>' +
        '<div class="tip">' + infoIcon() +
          '<div>لو التحميل اتمنع، فعّل «تثبيت من مصادر غير معروفة» في إعدادات الأندرويد للتطبيق اللي هتفتح بيه الملف. <a href="install.html">الخطوات بالتفصيل</a>.</div>' +
        '</div>' +
      '</section>' +
      '<section class="panel">' +
        '<h2>عن التطبيق</h2>' +
        banner +
        '<dl class="kv">' + rows.join('') + '</dl>' +
      '</section>' +
    '</div>';
}

function metaCell(label, value) {
  return '<div><dt>' + escapeHtml(label) + '</dt><dd><bdi>' + escapeHtml(value) + '</bdi></dd></div>';
}
function renderMissing(root, title, text) {
  root.innerHTML = '<div class="empty"><div class="em-mark">' + waveIcon() + '</div>' +
    '<h3>' + escapeHtml(title) + '</h3><p>' + escapeHtml(text) + '</p>' +
    '<p style="margin-top:1rem"><a class="btn btn-ghost" href="./">رجوع للمتجر</a></p></div>';
}

/* ---------- releases ---------- */
async function initReleases() {
  const root = document.getElementById('app');
  const id = new URLSearchParams(location.search).get('id') || '';
  if (!id) { renderMissing(root, 'مفيش تطبيق محدد', 'اختار تطبيق من المتجر الأول.'); return; }

  root.innerHTML = '<div class="skeleton" style="height:180px"></div>';
  const b = await loadAppBundle(id);
  const releases = await loadReleases(id);
  if (!b.meta && !b.version) { renderMissing(root, 'التطبيق مش موجود', 'يمكن الرابط قديم أو التطبيق اتشال من المتجر.'); return; }

  const meta = b.meta || {};
  const version = b.version;
  const name = meta.name || (version && version.displayName) || id;
  document.title = 'سجل إصدارات ' + name + ' — متجر البحر';

  const list = releases.length ? releases.slice() : (version ? [version] : []);
  list.sort(function (a, b2) {
    const dc = (Number(b2.versionCode) || 0) - (Number(a.versionCode) || 0);
    if (dc) return dc;
    return String(b2.publishedAt || '').localeCompare(String(a.publishedAt || ''));
  });
  const currentCode = version ? Number(version.versionCode) || 0 : 0;

  root.innerHTML = '' +
    '<nav class="crumbs"><a href="./">متجر البحر</a> <span aria-hidden="true">›</span> ' +
      '<a href="app.html?id=' + encodeURIComponent(id) + '">' + escapeHtml(name) + '</a> <span aria-hidden="true">›</span> سجل الإصدارات</nav>' +
    '<section class="app-hero" style="grid-template-columns:auto 1fr">' +
      '<img class="icon" src="' + escapeHtml(iconOf(meta, id)) + '" alt="" style="width:72px;height:72px;border-radius:18px" onerror="this.onerror=null;this.src=DEFAULT_ICON">' +
      '<div><span class="cat">سجل الإصدارات</span><h1>' + escapeHtml(name) + '</h1>' +
        '<p class="desc">كل الإصدارات المنشورة على متجر البحر، الأحدث الأول.</p></div>' +
    '</section>' +
    '<ul class="timeline" style="margin-top:1.2rem">' +
      (list.length ? list.map(function (r) {
        const code = Number(r.versionCode) || 0;
        const isCurrent = code === currentCode && isPublished(version);
        const size = formatBytes(r.apkSizeBytes);
        const notes = r.releaseNotes ? escapeHtml(r.releaseNotes) : 'مفيش ملاحظات مكتوبة.';
        return '<li class="release">' +
          '<div class="release-head">' +
            '<h3>الإصدار <bdi>' + escapeHtml(r.versionName || String(code)) + '</bdi></h3>' +
            (isCurrent ? '<span class="current-pill">الحالي</span>' : '') +
            '<span class="release-meta">' + escapeHtml(formatDate(r.publishedAt)) + (size !== '—' ? ' · ' + escapeHtml(size) : '') + '</span>' +
          '</div>' +
          '<p class="notes">' + notes + '</p>' +
          (r.apkUrl ? '<div class="dl"><a href="' + escapeHtml(r.apkUrl) + '">تحميل الملف</a></div>' : '') +
        '</li>';
      }).join('') : '<li class="release"><p class="notes">لسه مفيش إصدارات منشورة.</p></li>') +
    '</ul>';
}

/* ---------- developer ---------- */
async function initDeveloper() {
  const root = document.getElementById('app');
  const wanted = new URLSearchParams(location.search).get('id') || '';
  if (!wanted) { renderMissing(root, 'مفيش مطور محدد', 'اختار تطبيق من المتجر وشوف صفحة مطوره.'); return; }

  root.innerHTML = '<div class="skeleton" style="height:180px"></div>';
  const ids = await loadIndex();
  const metas = await pool(ids, 8, loadMeta);
  const versions = await pool(ids, 8, loadVersion);

  const apps = [];
  ids.forEach(function (id, i) {
    const m = metas[i] || {};
    if (m.hidden) return;
    if (devSlug(m) !== wanted) return;
    apps.push({
      id: id, name: m.name || id, description: m.description || '',
      category: m.category || 'تطبيقات', developer: m.developer || '',
      license: m.license || '', section: sectionOf(m),
      downloads: Number(m.downloads) || 0, icon: iconOf(m, id), version: versions[i]
    });
  });

  const name = apps.length && apps[0].developer ? apps[0].developer : decodeURIComponent(wanted);
  document.title = name + ' — متجر البحر';

  root.innerHTML = '' +
    '<nav class="crumbs"><a href="./">متجر البحر</a> <span aria-hidden="true">›</span> ' + escapeHtml(name) + '</nav>' +
    '<section class="app-hero" style="grid-template-columns:auto 1fr">' +
      '<div class="dev-badge">' + escapeHtml(name.trim().charAt(0) || '؟') + '</div>' +
      '<div><span class="cat">مطور</span><h1>' + escapeHtml(name) + '</h1>' +
        '<p class="desc">' + (apps.length ? apps.length + ' ' + (apps.length === 1 ? 'تطبيق' : 'تطبيقات') + ' على متجر البحر.' : 'مفيش تطبيقات منشورة للمطور ده لحد الآن.') + '</p></div>' +
    '</section>' +
    '<div class="section-head" style="margin-top:1.4rem"><h2>تطبيقات المطور</h2></div>' +
    '<div class="grid">' + (apps.length ? apps.map(cardHtml).join('') : '<div class="empty" style="grid-column:1/-1"><h3>مفيش تطبيقات</h3><p>لسه مفيش تطبيق منشور للمطور ده.</p></div>') + '</div>';
}

/* ---------- icons ---------- */
function downloadIcon() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/></svg>';
}
function infoIcon() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>';
}
function checkIcon() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>';
}
function waveIcon() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="#0b4a3a" stroke-width="2" stroke-linecap="round" style="width:22px;height:22px;flex:0 0 auto"><path d="M3 9c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M3 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/></svg>';
}

document.addEventListener('DOMContentLoaded', function () {
  initTheme();
  const page = document.body.getAttribute('data-page');
  if (page === 'home') initHome();
  if (page === 'app') initApp();
  if (page === 'releases') initReleases();
  if (page === 'developer') initDeveloper();
});

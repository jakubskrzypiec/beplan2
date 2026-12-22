// Admin panel of beplan360.com. Content is edited here, then the pages are built in this window
// by the same tools/build-seo.js the developer uses, and sent to api.php.
(() => {
  const app = document.getElementById('app');
  const LANGS = ['en', 'pl', 'es'];
  const LANG_NAMES = { en: 'English', pl: 'Polski', es: 'Español' };
  const SECTORS = { offices: ['Offices', 'Biura'], residential: ['Residential', 'Mieszkania i domy'], retail: ['Retail & commercial', 'Handel i usługi'] };
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* only for this visit */ } } };
  let ui = store.get('beplan-panel-lang') || (navigator.language?.startsWith('pl') ? 'pl' : 'en');
  const L = (en, pl) => (ui === 'pl' ? pl : en);

  let user = null;
  let csrf = null;
  let view = 'enquiries';
  let src = null; // files from the server: { version, files, build }
  let data = null; // what is being edited: { projects, details, site }
  let dirty = false;
  let enquiries = [];
  let open = null; // enquiry id or project slug

  /* ---------- small helpers ---------- */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (['value', 'checked', 'disabled', 'draggable', 'hidden'].includes(k)) el[k] = v;
      else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
    }
    el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }
  const btn = (text, onclick, cls, extra) => h('button', { type: 'button', onclick, cls, ...extra }, text);
  const icon = (sign, label, onclick, disabled) => h('button', { type: 'button', cls: 'icon', 'aria-label': label, title: label, onclick, disabled }, sign);
  const field = (label, input) => h('label', {}, h('span', {}, label), input);
  const day = (iso) => new Date(iso).toLocaleString(ui === 'pl' ? 'pl-PL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const copyOf = (x) => JSON.parse(JSON.stringify(x));
  const url = (p) => `../${p}`;
  let toastTimer;
  function toast(text, bad) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.className = `on${bad ? ' bad' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, bad ? 9000 : 4500);
  }
  const ERRORS = {
    login: () => L('Wrong email or password.', 'Zły e-mail lub hasło.'),
    limit: () => L('Too many attempts. Try again in 15 minutes.', 'Za dużo prób. Spróbuj za 15 minut.'),
    code: () => L('Wrong setup code.', 'Zły kod startowy.'),
    invite: () => L('This link has expired or was already used.', 'Ten link wygasł albo został już użyty.'),
    password: () => L('The password needs at least 10 characters.', 'Hasło musi mieć co najmniej 10 znaków.'),
    email: () => L('Check the email address.', 'Sprawdź adres e-mail.'),
    photo: () => L('This photo could not be read. Use JPG, PNG or WebP, at least 200 pixels wide.', 'Nie udało się odczytać zdjęcia. Użyj JPG, PNG lub WebP, minimum 200 pikseli szerokości.'),
    changed: () => L('Someone else has published in the meantime. Reload the page to get their changes; yours will need to be entered again.', 'Ktoś inny w międzyczasie opublikował zmiany. Odśwież stronę, żeby je pobrać; swoje trzeba będzie wpisać ponownie.'),
    'signed-out': () => L('You have been signed out. Sign in again in a new tab, then come back and publish.', 'Wylogowano. Zaloguj się w nowej karcie, wróć tu i opublikuj.'),
  };
  const message = (e) => (ERRORS[e.message] ? ERRORS[e.message]() : L('Something went wrong. Please try again.', 'Coś poszło nie tak. Spróbuj ponownie.'));

  async function api(action, payload, query = '') {
    const options = { headers: {}, cache: 'no-store', credentials: 'same-origin' };
    if (payload !== undefined) {
      options.method = 'POST';
      options.headers['X-CSRF'] = csrf || '';
      if (payload instanceof FormData) options.body = payload;
      else { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(payload); }
    }
    const response = await fetch(`api.php?a=${action}${query}`, options);
    const out = await response.json().catch(() => ({ ok: false, error: 'server' }));
    if (!out.ok) {
      // Signed in again in another tab: take the new key and repeat once.
      if (out.error === 'csrf') {
        const me = await fetch('api.php?a=me', { cache: 'no-store' }).then((r) => r.json());
        if (me.csrf && me.csrf !== csrf) { csrf = me.csrf; return api(action, payload, query); }
      }
      throw new Error(out.error);
    }
    return out;
  }
  async function guarded(button, work) {
    button.disabled = true;
    try { await work(); } catch (e) { console.error(e); toast(message(e), true); }
    button.disabled = false;
  }

  /* ---------- content: reading, building, publishing ---------- */
  const run = (code, ctx = {}) => new Function(...Object.keys(ctx), '__code', 'return eval(__code)')(...Object.values(ctx), code);
  const win = (code) => { const window = {}; run(code, { window }); return window; };
  const part = (code, re) => run(`(${code.match(re)[1]})`);
  const keepHead = (file) => src.files[file].slice(0, src.files[file].indexOf('\n'));

  function readContent(files) {
    return { projects: win(files['projects-data.js']).BEPLAN_PROJECTS, details: win(files['project-details.js']).BEPLAN_DETAILS, site: win(files['content.js']).BEPLAN_SITE };
  }
  function contentFiles() {
    return {
      'projects-data.js': `${keepHead('projects-data.js')}\nwindow.BEPLAN_PROJECTS = ${JSON.stringify(data.projects, null, 1)};\n`,
      'project-details.js': `${keepHead('project-details.js')}\nwindow.BEPLAN_DETAILS = ${JSON.stringify(data.details, null, 1)};\n`,
      'content.js': `${keepHead('content.js')}\nwindow.BEPLAN_SITE = ${JSON.stringify(data.site, null, 1)};\n`,
    };
  }
  // Runs the site builder on files kept in memory.
  function build(changed) {
    const files = { ...src.files, ...changed };
    const out = { ...changed, 'photo-ratios.js': files['photo-ratios.js'] };
    const clean = (f) => f.replace(/^\/+/, '');
    const modules = {
      fs: {
        readFileSync: (f) => { if (!(clean(f) in files)) throw new Error(`missing ${f}`); return files[clean(f)]; },
        existsSync: (f) => clean(f) in files,
        writeFileSync: (f, s) => { files[clean(f)] = s; out[clean(f)] = s; },
        mkdirSync() {},
      },
      path: { resolve: () => '', join: (...a) => a.filter(Boolean).join('/'), dirname: () => '' },
      vm: { runInNewContext: (code, ctx) => run(code, ctx) },
    };
    new Function('require', 'process', '__dirname', src.build)((name) => modules[name], { env: {} }, '');
    return out;
  }
  async function loadContent() {
    src = await api('source');
    data = readContent(src.files);
    dirty = false;
  }
  function touch() {
    dirty = true;
    const bar = document.querySelector('.publish');
    if (bar) bar.hidden = false;
  }
  function problems() {
    const list = [];
    for (const p of data.projects) {
      const name = p.name || L('(no name)', '(bez nazwy)');
      if (!p.name) list.push(L('A project has no name.', 'Jeden z projektów nie ma nazwy.'));
      if (!p.place) list.push(L(`${name}: add the location.`, `${name}: uzupełnij lokalizację.`));
      if (!p.image) list.push(L(`${name}: add the main photo.`, `${name}: dodaj zdjęcie główne.`));
      if (data.details[p.slug].blocks.some((b) => !b.text)) list.push(L(`${name}: a paragraph has no English text.`, `${name}: jeden z akapitów nie ma tekstu angielskiego.`));
    }
    return list;
  }
  async function publish() {
    const wrong = problems();
    if (wrong.length) { toast(wrong[0], true); return; }
    const files = build(contentFiles());
    const done = await api('publish', { version: src.version, files });
    Object.assign(src.files, files);
    src.version = done.version;
    data = readContent(src.files);
    dirty = false;
    render();
    toast(L('Published. The website is updated.', 'Opublikowano. Strona jest zaktualizowana.'));
  }

  /* ---------- text as people type it <-> HTML ---------- */
  const area = document.createElement('textarea');
  const decode = (s) => { area.innerHTML = s.replace(/</g, '&lt;'); return area.value; };
  const toEdit = (html) => decode(String(html ?? '').replace(/\s+/g, ' ').trim().replace(/\s*<br\s*\/?>\s*/g, '\n'));
  const toHtml = (text) => text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/&lt;(\/?(?:b|i|em|strong))&gt;/g, '<$1>').replace(/\n/g, '<br>');
  const name = (s) => s.replace(/[<>"]/g, '').replace(/\s+/g, ' ');

  /* ---------- order: arrows and drag ---------- */
  function moveIn(list, from, to) { list.splice(to, 0, list.splice(from, 1)[0]); }
  let dragged = null;
  function draggable(el, group, index, move) {
    el.draggable = true;
    el.addEventListener('dragstart', (e) => { dragged = { group, index }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
    el.addEventListener('dragend', () => { dragged = null; });
    el.addEventListener('dragover', (e) => { if (dragged?.group === group) { e.preventDefault(); el.classList.add('over'); } });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => { if (dragged?.group !== group) return; e.preventDefault(); if (dragged.index !== index) move(dragged.index, index); });
    return el;
  }

  /* ---------- signing in ---------- */
  function gate(kind, token) {
    const error = h('p', { cls: 'error', role: 'alert' });
    const input = (label, props) => field(label, h('input', { required: true, ...props }));
    const titles = { login: L('Sign in', 'Zaloguj się'), setup: L('Create the first account', 'Utwórz pierwsze konto'), accept: L('Set your password', 'Ustaw swoje hasło') };
    const fields = {
      login: () => [input('E-mail', { name: 'email', type: 'email', autocomplete: 'username' }), input(L('Password', 'Hasło'), { name: 'password', type: 'password', autocomplete: 'current-password' })],
      setup: () => [input(L('Setup code', 'Kod startowy'), { name: 'code', autocomplete: 'off' }), input(L('Your name', 'Imię i nazwisko'), { name: 'name', autocomplete: 'name' }), input('E-mail', { name: 'email', type: 'email', autocomplete: 'username' }), input(L('New password (at least 10 characters)', 'Nowe hasło (minimum 10 znaków)'), { name: 'password', type: 'password', minlength: 10, autocomplete: 'new-password' })],
      accept: () => [input(L('Your name', 'Imię i nazwisko'), { name: 'name', autocomplete: 'name' }), input(L('New password (at least 10 characters)', 'Nowe hasło (minimum 10 znaków)'), { name: 'password', type: 'password', minlength: 10, autocomplete: 'new-password' })],
    };
    const submit = h('button', { cls: 'main', type: 'submit' }, kind === 'login' ? titles.login : L('Save and sign in', 'Zapisz i zaloguj'));
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        const out = await api(kind, { ...Object.fromEntries(new FormData(form)), token });
        user = out.user;
        csrf = out.csrf;
        history.replaceState(null, '', location.pathname);
        await start();
      } catch (x) { error.textContent = message(x); submit.disabled = false; }
    } }, h('img', { src: '../assets/logo-beplan360-en.png', alt: 'BEPLAN360' }), h('h1', {}, titles[kind]), fields[kind](), error, submit, langButton());
    app.replaceChildren(h('div', { cls: 'gate' }, form));
  }
  const langButton = () => btn(ui === 'pl' ? 'English' : 'Polski', () => { ui = ui === 'pl' ? 'en' : 'pl'; store.set('beplan-panel-lang', ui); boot.last(); }, 'plain');

  /* ---------- frame ---------- */
  function render() {
    boot.last = render;
    document.documentElement.lang = ui;
    const fresh = enquiries.filter((e) => e.status === 'new').length;
    const tab = (id, label, count) => h('button', { type: 'button', 'aria-current': view === id ? 'page' : null, onclick: () => { view = id; open = null; render(); scrollTo(0, 0); } }, label, count ? h('span', { cls: 'badge' }, String(count)) : null);
    const views = { enquiries: enquiriesView, projects: () => (open ? projectView(open) : projectsView()), texts: textsView, history: historyView, settings: settingsView };
    const publishButton = btn(L('Publish', 'Opublikuj'), () => guarded(publishButton, publish), 'main');
    app.replaceChildren(
      h('header', { cls: 'top' }, h('a', { href: '../', target: '_blank', rel: 'noopener' }, h('img', { src: '../assets/logo-beplan360-en.png', alt: L('Open the website', 'Otwórz stronę') })),
        h('nav', { 'aria-label': 'Panel' }, tab('enquiries', L('Enquiries', 'Zapytania'), fresh), tab('projects', L('Projects', 'Projekty')), tab('texts', L('Texts', 'Teksty')), tab('history', L('History', 'Historia')), tab('settings', L('Settings', 'Ustawienia'))),
        h('div', { cls: 'end' }, langButton(), btn(L('Sign out', 'Wyloguj'), async () => { if (!dirty || confirm(L('Unpublished changes will be lost. Sign out?', 'Nieopublikowane zmiany przepadną. Wylogować?'))) { dirty = false; await api('logout', {}); location.reload(); } }, 'plain'))),
      h('main', {}, views[view]()),
      h('div', { cls: 'publish', hidden: !dirty }, h('span', {}, L('You have changes that are not on the website yet.', 'Masz zmiany, których nie ma jeszcze na stronie.')),
        h('div', { cls: 'row' }, btn(L('Discard', 'Odrzuć'), () => { if (confirm(L('Discard all unpublished changes?', 'Odrzucić wszystkie nieopublikowane zmiany?'))) { data = readContent(src.files); dirty = false; open = null; render(); } }, 'plain'), publishButton)),
    );
  }

  /* ---------- enquiries ---------- */
  let folder = 'inbox';
  function enquiriesView() {
    const list = enquiries.filter((e) => (e.status === 'archived') === (folder === 'archived'));
    const item = list.find((e) => e.id === open);
    const setStatus = async (e, status) => { await api('enquiry', { id: e.id, status }); if (status === 'delete') enquiries = enquiries.filter((x) => x !== e); else e.status = status; };
    const act = (label, e, status, cls) => { const b = btn(label, () => guarded(b, async () => { await setStatus(e, status); if (status !== 'read') open = null; render(); }), cls); return b; };
    const rows = (e) => [[L('Email', 'E-mail'), h('a', { href: `mailto:${e.email}` }, e.email)], [L('Phone', 'Telefon'), e.phone && h('a', { href: `tel:${e.phone.replace(/[^+\d]/g, '')}` }, e.phone)], [L('Project type', 'Rodzaj projektu'), e.type], [L('Location', 'Lokalizacja'), e.location], [L('Floor area', 'Powierzchnia'), e.area], [L('Planned start', 'Planowany start'), e.start], [L('Language', 'Język strony'), LANG_NAMES[e.language]], [L('Received', 'Otrzymano'), day(e.created)]].filter((r) => r[1]);
    return [
      h('div', { cls: 'head' }, h('h1', {}, L('Enquiries', 'Zapytania')), h('div', { cls: 'row' },
        btn(folder === 'inbox' ? L('Show archive', 'Pokaż archiwum') : L('Back to inbox', 'Wróć do skrzynki'), () => { folder = folder === 'inbox' ? 'archived' : 'inbox'; open = null; render(); }),
        btn(L('Download as CSV', 'Pobierz CSV'), downloadCsv, null, { disabled: !enquiries.length }))),
      !list.length ? h('p', { cls: 'muted' }, folder === 'inbox' ? L('No enquiries yet. Messages from the contact form will appear here.', 'Nie ma jeszcze zapytań. Tu pojawią się wiadomości z formularza.') : L('The archive is empty.', 'Archiwum jest puste.'))
        : h('div', { cls: 'inbox' },
          h('div', { cls: 'list' }, list.map((e) => h('button', { type: 'button', cls: `mail ${e.status}`, 'aria-current': e.id === open ? 'true' : null, onclick: () => {
            open = e.id;
            if (e.status === 'new') { e.status = 'read'; api('enquiry', { id: e.id, status: 'read' }).catch((x) => toast(message(x), true)); }
            render();
          } }, h('b', {}, h('span', {}, e.name), h('span', {}, new Date(e.created).toLocaleDateString(ui === 'pl' ? 'pl-PL' : 'en-GB'))), h('i', {}, e.message)))),
          item ? h('article', { cls: 'card' }, h('h2', {}, item.name), h('div', { cls: 'letter' }, item.message), h('dl', {}, rows(item).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
            h('div', { cls: 'row' }, h('a', { href: `mailto:${item.email}?subject=${encodeURIComponent('BEPLAN360')}` }, L('Reply by email', 'Odpowiedz e-mailem')), item.status === 'archived' ? act(L('Move to inbox', 'Przenieś do skrzynki'), item, 'read') : act(L('Archive', 'Archiwizuj'), item, 'archived'),
              item.status === 'read' ? act(L('Mark as new', 'Oznacz jako nowe'), item, 'new', 'plain') : null,
              btn(L('Delete', 'Usuń'), async () => { if (confirm(L('Delete this enquiry for good?', 'Usunąć to zapytanie na stałe?'))) { try { await setStatus(item, 'delete'); open = null; render(); } catch (x) { toast(message(x), true); } } }, 'plain danger')))
            : h('p', { cls: 'muted' }, L('Choose an enquiry to read it.', 'Wybierz zapytanie, żeby je przeczytać.'))),
    ];
  }
  function downloadCsv() {
    const cols = ['created', 'status', 'name', 'email', 'phone', 'type', 'location', 'area', 'start', 'message', 'language'];
    // A leading apostrophe stops spreadsheets from running a cell as a formula.
    const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""')}"`;
    const blob = new Blob([`\ufeff${[cols, ...enquiries.map((e) => cols.map((c) => e[c]))].map((r) => r.map(cell).join(';')).join('\r\n')}`], { type: 'text/csv' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'beplan-enquiries.csv' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- projects ---------- */
  function projectsView() {
    const section = (key) => {
      const list = data.projects.filter((p) => p.sector === key);
      const move = (from, to) => {
        moveIn(list, from, to);
        let i = 0;
        data.projects = data.projects.map((p) => (p.sector === key ? list[i++] : p));
        touch(); render();
      };
      return h('section', { cls: 'card' }, h('h2', {}, `${L(...SECTORS[key])} (${list.length})`), h('div', { cls: 'list' }, list.map((p, i) => draggable(h('div', { cls: 'item' },
        h('img', { src: p.thumb ? url(p.thumb) : p.image ? url(`assets/work/thumbs/${p.slug}.webp?v=2`) : '', alt: '', loading: 'lazy' }),
        h('div', { cls: 'grow' }, h('b', {}, p.name || L('(new project)', '(nowy projekt)')), h('span', { cls: 'muted small' }, [p.place, p.area && `${p.area} m²`].filter(Boolean).join(', ')), data.site.featured.includes(p.slug) ? h('div', { cls: 'tag' }, L('On the home page', 'Na stronie głównej')) : null),
        icon('↑', L('Move up', 'Wyżej'), () => move(i, i - 1), i === 0), icon('↓', L('Move down', 'Niżej'), () => move(i, i + 1), i === list.length - 1),
        btn(L('Edit', 'Edytuj'), () => { open = p.slug; render(); scrollTo(0, 0); })), key, i, move))));
    };
    const featured = data.site.featured;
    const moveFeatured = (from, to) => { moveIn(featured, from, to); touch(); render(); };
    return [
      h('div', { cls: 'head' }, h('h1', {}, L('Projects', 'Projekty')), btn(L('Add a project', 'Dodaj projekt'), addProject, 'main')),
      h('p', { cls: 'muted' }, L('Drag a project or use the arrows to change the order on the website.', 'Przeciągnij projekt albo użyj strzałek, żeby zmienić kolejność na stronie.')),
      h('section', { cls: 'card' }, h('h2', {}, `${L('Home page selection', 'Wybrane na stronie głównej')} (${featured.length})`),
        featured.length % 3 ? h('p', { cls: 'muted small' }, L('The home page shows projects in rows of three, so 6, 9 or 12 look best.', 'Strona główna pokazuje projekty po trzy w rzędzie, więc najlepiej wygląda 6, 9 lub 12.')) : null,
        h('div', { cls: 'list' }, featured.map((slug, i) => { const p = data.projects.find((x) => x.slug === slug); return p && draggable(h('div', { cls: 'item' }, h('div', { cls: 'grow' }, h('b', {}, p.name)), icon('↑', L('Move up', 'Wyżej'), () => moveFeatured(i, i - 1), i === 0), icon('↓', L('Move down', 'Niżej'), () => moveFeatured(i, i + 1), i === featured.length - 1), icon('×', L('Remove from the home page', 'Usuń ze strony głównej'), () => { featured.splice(i, 1); touch(); render(); })), 'featured', i, moveFeatured); }))),
      Object.keys(SECTORS).map(section),
    ];
  }
  function addProject() {
    const slug = `p-${Date.now().toString(36)}`;
    data.projects.unshift({ slug, sector: 'offices', name: '', place: '', area: '', image: '' });
    data.details[slug] = { blocks: [{ type: 'p', text: '', pl: '', es: '' }], photos: 0, gallery: [] };
    open = slug;
    touch(); render(); scrollTo(0, 0);
  }
  function galleryOf(p) {
    const d = data.details[p.slug];
    if (d.gallery) return d.gallery;
    const ratios = win(src.files['photo-ratios.js']).BEPLAN_RATIOS[p.slug] || [];
    return Array.from({ length: d.photos }, (_, i) => [`assets/work/${p.slug}/${i + 1}.webp${d.photosVersion ? `?v=${d.photosVersion}` : ''}`, ratios[i] || 1.5]);
  }
  // Photos are made smaller here, so even files straight from a camera upload quickly.
  async function shrink(file) {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('photo'); });
    const scale = Math.min(1, 2400 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.92));
  }
  async function upload(file, slug, kind) {
    const form = new FormData();
    form.append('slug', slug);
    form.append('kind', kind);
    form.append('file', await shrink(file), 'photo.jpg');
    return api('photo', form);
  }
  function filePicker(label, multiple, work) {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple, hidden: true, onchange: () => { const files = [...input.files]; input.value = ''; if (files.length) guarded(button, () => work(files, (t) => { button.textContent = t; })).then(() => { button.textContent = label; }); } });
    const button = btn(label, () => input.click());
    return [button, input];
  }
  function projectView(slug) {
    const p = data.projects.find((x) => x.slug === slug);
    const d = data.details[slug];
    const line = (key, props) => h('input', { value: String(p[key] ?? ''), oninput: (e) => { p[key] = name(e.target.value); touch(); }, onchange: (e) => { p[key] = p[key].trim(); e.target.value = p[key]; }, ...props });
    const gallery = galleryOf(p);
    const setGallery = (list) => { d.gallery = list; d.photos = list.length; touch(); render(); };
    const block = (b, i) => {
      const move = (to) => { moveIn(d.blocks, i, to); touch(); render(); };
      const text = (lang) => {
        const key = lang === 'en' ? 'text' : lang;
        const box = h('textarea', { rows: 6, value: toEdit(b[key]), lang, oninput: () => { b[key] = toHtml(box.value); touch(); } });
        const bold = btn('B', () => {
          const [s, e] = [box.selectionStart, box.selectionEnd];
          if (s === e) { toast(L('Select the words to make bold first.', 'Najpierw zaznacz słowa do pogrubienia.')); return; }
          box.setRangeText(`<b>${box.value.slice(s, e)}</b>`, s, e, 'select');
          b[key] = toHtml(box.value); touch();
        }, 'plain', { 'aria-label': L('Bold', 'Pogrubienie') });
        return h('div', {}, field(LANG_NAMES[lang], box), bold);
      };
      return h('div', { cls: 'block' }, h('div', { cls: 'bar' },
        h('select', { 'aria-label': L('Kind of text', 'Rodzaj tekstu'), onchange: (e) => { b.type = e.target.value; touch(); } }, [['p', L('Paragraph', 'Akapit')], ['h', L('Heading', 'Nagłówek')], ['li', L('List item', 'Punkt listy')]].map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = b.type === v; return o; })),
        h('div', { cls: 'end' }, icon('↑', L('Move up', 'Wyżej'), () => move(i - 1), i === 0), icon('↓', L('Move down', 'Niżej'), () => move(i + 1), i === d.blocks.length - 1), icon('×', L('Remove', 'Usuń'), () => { if (!b.text || confirm(L('Remove this text in all languages?', 'Usunąć ten tekst we wszystkich językach?'))) { d.blocks.splice(i, 1); touch(); render(); } }))),
      h('div', { cls: 'grid3' }, LANGS.map(text)));
    };
    const movePhoto = (from, to) => { const list = [...gallery]; moveIn(list, from, to); setGallery(list); };
    const sector = h('select', { onchange: (e) => { p.sector = e.target.value; touch(); } }, Object.keys(SECTORS).map((k) => { const o = h('option', { value: k }, L(...SECTORS[k])); o.selected = p.sector === k; return o; }));
    return [
      h('div', { cls: 'head' }, h('div', {}, btn(L('← All projects', '← Wszystkie projekty'), () => { open = null; render(); }, 'plain'), h('h1', {}, p.name || L('New project', 'Nowy projekt'))),
        p.page ? h('a', { href: url(`projects/${p.page}.html`), target: '_blank', rel: 'noopener' }, L('View on the website', 'Zobacz na stronie')) : null),
      h('section', { cls: 'card' }, h('div', { cls: 'grid2' }, field(L('Name', 'Nazwa'), line('name', { maxlength: 120 })), field(L('Sector', 'Kategoria'), sector),
        field(L('Location in English, e.g. Atlas Tower, Warsaw', 'Lokalizacja po angielsku, np. Atlas Tower, Warsaw'), line('place', { maxlength: 120 })), field(L('Floor area in m² (optional)', 'Powierzchnia w m² (opcjonalnie)'), line('area', { maxlength: 20, inputmode: 'numeric' }))),
      h('label', { cls: 'check' }, h('input', { type: 'checkbox', checked: data.site.featured.includes(slug), onchange: (e) => { data.site.featured = data.site.featured.filter((s) => s !== slug); if (e.target.checked) data.site.featured.push(slug); touch(); } }), L('Show on the home page', 'Pokaż na stronie głównej'))),
      h('section', { cls: 'card' }, h('h2', {}, L('Main photo', 'Zdjęcie główne')), p.image ? h('img', { cls: 'cover', src: url(p.image), alt: '' }) : null, h('p', { cls: 'muted small' }, L('Horizontal photo. The middle is shown in 2:1 format.', 'Zdjęcie poziome. Widoczny jest środek w formacie 2:1.')),
        filePicker(p.image ? L('Change photo', 'Zmień zdjęcie') : L('Add photo', 'Dodaj zdjęcie'), false, async ([file]) => { const out = await upload(file, slug, 'cover'); p.image = out.image; p.thumb = out.thumb; touch(); render(); })),
      h('section', { cls: 'card' }, h('h2', {}, L('Description', 'Opis')), h('p', { cls: 'muted small' }, L('If Polish or Spanish is left empty, the English text is shown.', 'Jeśli polski lub hiszpański zostanie pusty, strona pokaże tekst angielski.')), d.blocks.map(block), btn(L('Add text', 'Dodaj tekst'), () => { d.blocks.push({ type: 'p', text: '', pl: '', es: '' }); touch(); render(); })),
      h('section', { cls: 'card' }, h('h2', {}, `${L('Gallery', 'Galeria')} (${gallery.length})`), h('div', { cls: 'photos' }, gallery.map(([file], i) => draggable(h('div', { cls: 'photo' }, h('img', { src: url(file), alt: `${L('Photo', 'Zdjęcie')} ${i + 1}`, loading: 'lazy' }), h('div', {}, icon('←', L('Earlier', 'Wcześniej'), () => movePhoto(i, i - 1), i === 0), icon('×', L('Remove photo', 'Usuń zdjęcie'), () => setGallery(gallery.filter((_, n) => n !== i))), icon('→', L('Later', 'Później'), () => movePhoto(i, i + 1), i === gallery.length - 1))), 'photos', i, movePhoto))),
        h('p', {}), filePicker(L('Add photos', 'Dodaj zdjęcia'), true, async (files, say) => {
          const added = [];
          let failed = 0;
          for (const [i, file] of files.entries()) {
            say(`${L('Uploading', 'Wysyłanie')} ${i + 1}/${files.length}`);
            try { const out = await upload(file, slug, 'photo'); added.push([out.src, out.ratio]); } catch (e) { if (e.message !== 'photo') { if (added.length) setGallery([...gallery, ...added]); throw e; } failed += 1; }
          }
          if (added.length) setGallery([...gallery, ...added]);
          if (failed) toast(`${ERRORS.photo()} (${failed})`, true);
        })),
      btn(L('Delete project', 'Usuń projekt'), () => {
        if (!confirm(L(`Delete “${p.name}”? It disappears from the website after publishing.`, `Usunąć „${p.name}”? Zniknie ze strony po opublikowaniu.`))) return;
        data.projects = data.projects.filter((x) => x !== p);
        delete data.details[slug];
        data.site.featured = data.site.featured.filter((s) => s !== slug);
        open = null; touch(); render();
      }, 'danger'),
    ];
  }

  /* ---------- texts ---------- */
  const PAGES = { 'index.html': ['Home page', 'Strona główna'], 'offer.html': ['Services', 'Oferta'], 'projects.html': ['Projects', 'Realizacje'], 'contact.html': ['Contact', 'Kontakt'] };
  let textPage = 'index.html';
  let search = '';
  let texts = null;
  function collectTexts() {
    if (texts?.version === src.version) return texts.groups;
    const dict = (n) => part(src.files['main.js'], new RegExp(`const ${n} = (\\{[\\s\\S]*?\\n\\});`));
    const more = win(src.files['offer.js'].replace(/\n(?!window)[\s\S]*?(?=window\.BEPLAN_COPY)/, '\n').match(/window\.BEPLAN_COPY = \{[\s\S]*?\n\};/)[0]).BEPLAN_COPY;
    const original = win(src.files['content.js']).BEPLAN_SITE.texts.base;
    const base = { pl: { ...dict('polish'), ...more.pl }, es: { ...dict('spanish'), ...more.es } };
    const sectors = part(src.files['work.js'], /const sectors = (\{[\s\S]*?\n {2}\});/);
    const seen = new Set();
    const groups = {};
    const simple = (s) => !/<(?!\/?(?:b|i|em|strong|br)\b\s*\/?>)/.test(s ?? '');
    for (const file of Object.keys(PAGES)) {
      const page = new DOMParser().parseFromString(src.files[file].replace(/\sstyle="[^"]*"/g, ''), 'text/html');
      groups[file] = [];
      const add = (key, en) => {
        if (seen.has(key) || /^(city|area)\./.test(key) || !simple(en) || !simple(base.pl[key]) || !simple(base.es[key])) return;
        seen.add(key);
        groups[file].push({ key, base: { en: original[key] ?? en, pl: base.pl[key] ?? '', es: base.es[key] ?? '' } });
      };
      for (const el of page.querySelectorAll('[data-i18n], [data-i18n-placeholder]')) {
        if (el.dataset.i18n) add(el.dataset.i18n, el.innerHTML);
        if (el.dataset.i18nPlaceholder) add(el.dataset.i18nPlaceholder, el.getAttribute('placeholder'));
      }
      if (file === 'projects.html') for (const k of Object.keys(sectors)) for (const x of ['title', 'text']) add(`sector.${k}.${x}`, sectors[k][x]);
    }
    texts = { version: src.version, groups };
    return groups;
  }
  function textsView() {
    const groups = collectTexts();
    const T = data.site.texts;
    const now = (item, lang) => T[lang][item.key] ?? item.base[lang];
    const box = (item) => {
      const wrap = h('div', { cls: 'block' }, h('div', { cls: 'grid3' }, LANGS.map((lang) => {
        const input = h('textarea', { rows: 3, lang, value: toEdit(now(item, lang)), oninput: () => {
          const value = toHtml(input.value);
          if (value === '' || toEdit(value) === toEdit(item.base[lang])) delete T[lang][item.key]; else T[lang][item.key] = value;
          if (lang === 'en') T.base[item.key] = item.base.en;
          touch();
        }, onchange: () => { if (!input.value.trim()) input.value = toEdit(item.base[lang]); } });
        return field(LANG_NAMES[lang], input);
      })));
      return wrap;
    };
    const list = h('div', {});
    const fill = () => {
      const find = search.trim().toLowerCase();
      const items = find ? Object.values(groups).flat().filter((i) => LANGS.some((l) => toEdit(now(i, l)).toLowerCase().includes(find))) : groups[textPage];
      list.replaceChildren(...items.map(box), ...(items.length ? [] : [h('p', { cls: 'muted' }, L('No text found.', 'Nie znaleziono tekstu.'))]));
    };
    fill();
    return [
      h('div', { cls: 'head' }, h('h1', {}, L('Texts', 'Teksty')), h('input', { type: 'search', style: null, value: search, placeholder: L('Find a text on any page', 'Szukaj tekstu na wszystkich stronach'), 'aria-label': L('Search', 'Szukaj'), oninput: (e) => { search = e.target.value; fill(); } })),
      h('div', { cls: 'row' }, Object.keys(PAGES).map((f) => btn(L(...PAGES[f]), () => { textPage = f; search = ''; render(); }, f === textPage && !search ? 'main' : null))),
      h('p', {}), h('p', { cls: 'muted small' }, L('A new line in the box is a new line on the page. The menu and footer are under Home page. Project descriptions are in Projects.', 'Nowa linia w polu to nowa linia na stronie. Menu i stopka są w „Strona główna”. Opisy projektów są w „Projekty”.')),
      h('section', { cls: 'card' }, list),
    ];
  }

  /* ---------- history and settings ---------- */
  function later(work) {
    const slot = h('div', {}, h('p', { cls: 'muted' }, L('Loading…', 'Wczytywanie…')));
    work().then((nodes) => slot.replaceChildren(...[nodes].flat(9).filter(Boolean)), (e) => slot.replaceChildren(h('p', { cls: 'error' }, message(e))));
    return slot;
  }
  function historyView() {
    return [h('div', { cls: 'head' }, h('h1', {}, L('History', 'Historia'))), h('p', { cls: 'muted' }, L('A copy of the content is kept before every publication (the last 60). Restoring loads that copy here; the website changes only after you publish.', 'Przed każdą publikacją zapisuje się kopia treści (ostatnie 60). Przywrócenie wczytuje ją do panelu; strona zmieni się dopiero po opublikowaniu.')),
      later(async () => {
        const { items } = await api('history');
        if (!items.length) return h('p', { cls: 'muted' }, L('Nothing has been published from the panel yet.', 'Nic jeszcze nie opublikowano z panelu.'));
        return h('div', { cls: 'list' }, items.map((b) => {
          const button = btn(L('Restore', 'Przywróć'), () => { if (!dirty || confirm(L('This replaces your unpublished changes. Continue?', 'To zastąpi Twoje nieopublikowane zmiany. Kontynuować?'))) guarded(button, async () => { const out = await api('backup', undefined, `&id=${encodeURIComponent(b.id)}`); const originals = data.site.texts.base; data = readContent(out.files); data.site.texts.base = { ...originals, ...data.site.texts.base }; view = 'projects'; open = null; dirty = true; render(); toast(L('Copy loaded. Publish to put it on the website.', 'Kopia wczytana. Opublikuj, żeby trafiła na stronę.')); }); });
          return h('div', { cls: 'item' }, h('div', { cls: 'grow' }, h('b', {}, day(b.at)), h('span', { cls: 'muted small' }, `${L('Content before the publication by', 'Treść sprzed publikacji, którą zrobił(a)')} ${b.by}`)), button);
        }));
      })];
  }
  function settingsView() {
    return [h('div', { cls: 'head' }, h('h1', {}, L('Settings', 'Ustawienia'))), later(async () => {
      const team = await api('team');
      const notify = h('input', { type: 'email', value: team.notify, placeholder: 'name@company.com' });
      const save = btn(L('Save', 'Zapisz'), () => guarded(save, async () => { await api('settings', { notify: notify.value.trim() }); toast(L('Saved.', 'Zapisano.')); }));
      const email = h('input', { type: 'email' });
      const link = h('div', {});
      const makeLink = (address) => async () => {
        const { token } = await api('invite', { email: address });
        const box = h('input', { readonly: true, value: `${location.origin}${location.pathname}#invite=${token}`, 'aria-label': L('Link', 'Link') });
        link.replaceChildren(h('p', {}), h('p', { cls: 'small' }, L(`Send this link to ${address}. It works once, for 7 days.`, `Wyślij ten link do ${address}. Działa raz, przez 7 dni.`)), h('div', { cls: 'row' }, box, btn(L('Copy', 'Kopiuj'), async () => { box.select(); await navigator.clipboard.writeText(box.value).catch(() => document.execCommand('copy')); toast(L('Copied.', 'Skopiowano.')); })));
      };
      const inviteButton = btn(L('Create link', 'Utwórz link'), () => guarded(inviteButton, makeLink(email.value.trim())));
      const current = h('input', { type: 'password', autocomplete: 'current-password' });
      const next = h('input', { type: 'password', autocomplete: 'new-password' });
      const change = btn(L('Change password', 'Zmień hasło'), () => guarded(change, async () => { csrf = (await api('password', { current: current.value, password: next.value })).csrf; current.value = ''; next.value = ''; toast(L('Password changed.', 'Hasło zmienione.')); }));
      return [
        h('section', { cls: 'card' }, h('h2', {}, L('Email about new enquiries', 'E-mail o nowych zapytaniach')), h('p', { cls: 'muted small' }, L('Every enquiry is saved here. Enter an address to also get it by email, or leave it empty.', 'Każde zapytanie zapisuje się tutaj. Wpisz adres, żeby dostawać je też e-mailem, albo zostaw puste.')), h('div', { cls: 'grid2' }, notify, h('div', {}, save))),
        h('section', { cls: 'card' }, h('h2', {}, L('People with access', 'Osoby z dostępem')), h('div', { cls: 'list' }, team.users.map((u) => { const reset = btn(L('New password link', 'Link do nowego hasła'), () => guarded(reset, makeLink(u.email)), 'plain'); return h('div', { cls: 'item' }, h('div', { cls: 'grow' }, h('b', {}, u.name), h('span', { cls: 'muted small' }, u.email)), u.id === user.id ? h('span', { cls: 'muted small' }, L('You', 'Ty')) : [reset, btn(L('Remove', 'Usuń'), async () => { if (confirm(L(`Remove access for ${u.name}?`, `Odebrać dostęp: ${u.name}?`))) { try { await api('remove-user', { id: u.id }); render(); } catch (e) { toast(message(e), true); } } }, 'plain danger')]); }),
          team.invites.map((i) => h('div', { cls: 'item' }, h('div', { cls: 'grow' }, i.email), h('span', { cls: 'muted small' }, L('Link created, not used yet', 'Link utworzony, jeszcze nieużyty'))))),
        h('p', {}), h('div', { cls: 'grid2' }, field(L('Add a person: email', 'Dodaj osobę: e-mail'), email), h('div', { cls: 'row' }, inviteButton)), link),
        h('section', { cls: 'card' }, h('h2', {}, L('Your password', 'Twoje hasło')), h('div', { cls: 'grid2' }, field(L('Current password', 'Obecne hasło'), current), field(L('New password (at least 10 characters)', 'Nowe hasło (minimum 10 znaków)'), next)), h('p', {}), change),
      ];
    })];
  }

  /* ---------- start ---------- */
  async function start() {
    const [, list] = await Promise.all([loadContent(), api('enquiries')]);
    enquiries = list.items;
    render();
  }
  async function boot() {
    const token = location.hash.match(/^#invite=([0-9a-f]{48})$/)?.[1];
    const me = await api('me');
    if (token) { boot.last = () => gate('accept', token); return boot.last(); }
    if (!me.user) { boot.last = () => gate(me.setup ? 'setup' : 'login'); return boot.last(); }
    user = me.user;
    csrf = me.csrf;
    return start();
  }
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
  boot().catch((e) => { console.error(e); app.replaceChildren(h('div', { cls: 'gate' }, h('p', {}, message(e)))); });
})();

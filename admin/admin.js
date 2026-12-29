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
    'google-tag': () => L('The Measurement ID looks like G-XXXXXXXXXX.', 'Identyfikator pomiaru wygląda tak: G-XXXXXXXXXX.'),
    'google-property': () => L('The Property ID has numbers only. You will find it in Analytics under Admin, Property details.', 'Identyfikator usługi to same cyfry. Znajdziesz go w Analytics: Administracja, Szczegóły usługi.'),
    'google-key': () => L('This key file is not valid. Choose the JSON file of a Google service account.', 'Ten plik klucza jest nieprawidłowy. Wybierz plik JSON konta usługi Google.'),
    'google-access': () => L('Google refuses access. Give the service account the Viewer role in Analytics and switch on the Google Analytics Data API.', 'Google odmawia dostępu. Nadaj kontu usługi rolę „Wyświetlający” w Analytics i włącz Google Analytics Data API.'),
    'google-client': () => L('The Client ID looks like 1234567890-abc.apps.googleusercontent.com.', 'Identyfikator klienta wygląda tak: 1234567890-abc.apps.googleusercontent.com.'),
    'search-none': () => L('This Google account has no websites in Search Console. Sign in with the account that was used for the old website.', 'To konto Google nie ma żadnej strony w Search Console. Zaloguj się kontem, którego używano przy starej stronie.'),
    'search-refused': () => L('Google did not give access. Try again and tick the box that allows reading Search Console data.', 'Google nie dał dostępu. Spróbuj ponownie i zaznacz zgodę na odczyt danych z Search Console.'),
    'search-closed': () => L('The Google window was closed or blocked. Allow pop-up windows for this page and try again.', 'Okno Google zostało zamknięte albo zablokowane. Zezwól tej stronie na wyskakujące okna i spróbuj ponownie.'),
    'search-api': () => L('Google Search Console is not answering. Check that the Search Console API is switched on in Google Cloud, then try again.', 'Google Search Console nie odpowiada. Sprawdź, czy w Google Cloud włączono Search Console API, i spróbuj ponownie.'),
    film: () => L('This film could not be saved. Try again, or save it as MP4 (H.264) first.', 'Nie udało się zapisać filmu. Spróbuj ponownie albo zapisz go najpierw jako MP4 (H.264).'),
    'film-read': () => L('This browser cannot read this film. Open the panel in current Chrome or Edge, or save the film as MP4 (H.264).', 'Ta przeglądarka nie potrafi odczytać tego filmu. Otwórz panel w aktualnym Chrome lub Edge albo zapisz film jako MP4 (H.264).'),
    'logo-white': () => L('This logo is white, so it would be invisible on the white strip. Use a colour or dark version.', 'To logo jest białe, więc na białym pasku byłoby niewidoczne. Użyj wersji kolorowej lub ciemnej.'),
    google: () => L('Google Analytics is not answering. Try again in a moment.', 'Google Analytics nie odpowiada. Spróbuj za chwilę.'),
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
    // Text fields and the film player inside a card keep their own dragging.
    el.addEventListener('pointerdown', (e) => { el.draggable = !e.target.closest('input, video'); });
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
    } }, h('h1', {}, titles[kind]), fields[kind](), error, submit, langButton());
    app.replaceChildren(h('div', { cls: 'gate' }, h('img', { src: '../assets/logo-beplan360-en.png', alt: 'BEPLAN360' }), form));
  }
  const langButton = () => btn(ui === 'pl' ? 'English' : 'Polski', () => { ui = ui === 'pl' ? 'en' : 'pl'; store.set('beplan-panel-lang', ui); boot.last(); }, 'plain');

  /* ---------- frame ---------- */
  const SVG = 'http://www.w3.org/2000/svg';
  function s(tag, props, ...children) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(props || {})) el.setAttribute(k, v);
    el.append(...children.filter((c) => c !== null && c !== undefined));
    return el;
  }
  const ICONS = {
    enquiries: 'M3 6h18v12H3zM3 7l9 7 9-7',
    home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
    projects: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    traffic: 'M4 20V11M10 20V4M16 20v-7M21 20H3',
    history: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2',
    settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    site: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    out: 'M10 4H4v16h6M9 12h11M16 8l4 4-4 4',
  };
  const pic = (id) => s('svg', { viewBox: '0 0 24 24', class: 'pic', 'aria-hidden': 'true' }, s('path', { d: ICONS[id] }));
  // A row of buttons where one is chosen.
  const choice = (label, options, now, pick) => h('div', { cls: 'choice', role: 'group', 'aria-label': label }, options.map(([id, text, count]) => h('button', { type: 'button', 'aria-pressed': String(id === now), onclick: () => pick(id) }, text, count === undefined ? null : h('span', { cls: 'count' }, String(count)))));
  // The same switch with its name written next to it.
  const named = (label, ...rest) => h('div', { cls: 'named' }, h('span', { 'aria-hidden': 'true' }, label), choice(label, ...rest));
  const head = (title, sub, ...side) => h('div', { cls: 'head' }, h('div', {}, h('h1', {}, title), sub ? h('p', { cls: 'muted' }, sub) : null), h('div', { cls: 'row' }, side));

  function render() {
    boot.last = render;
    document.documentElement.lang = ui;
    const fresh = enquiries.filter((e) => e.status === 'new').length;
    const tab = (id, label, count) => h('button', { type: 'button', 'aria-current': view === id ? 'page' : null, onclick: () => { view = id; open = null; render(); scrollTo(0, 0); } }, pic(id), h('span', {}, label), count ? h('span', { cls: 'badge' }, String(count)) : null);
    const views = { enquiries: enquiriesView, home: homeView, projects: () => (open ? projectView(open) : projectsView()), traffic: trafficView, history: historyView, settings: settingsView };
    const publishButton = btn(L('Publish on the website', 'Opublikuj na stronie'), () => guarded(publishButton, publish), 'main');
    const signOut = async () => { if (!dirty || confirm(L('Unpublished changes will be lost. Sign out?', 'Nieopublikowane zmiany przepadną. Wylogować?'))) { dirty = false; await api('logout', {}); location.reload(); } };
    app.replaceChildren(h('div', { cls: 'shell' },
      h('aside', { cls: 'side' },
        h('img', { cls: 'logo', src: '../assets/logo-beplan360-en.png', alt: 'BEPLAN360' }),
        h('nav', { 'aria-label': 'Panel' }, tab('enquiries', L('Enquiries', 'Zapytania'), fresh), tab('home', L('Home page', 'Strona główna')), tab('projects', L('Projects', 'Projekty')), tab('traffic', L('Website traffic', 'Ruch na stronie')), tab('history', L('History', 'Historia')), tab('settings', L('Settings', 'Ustawienia'))),
        h('div', { cls: 'end' }, h('a', { href: '../', target: '_blank', rel: 'noopener' }, pic('site'), h('span', {}, L('Open the website', 'Otwórz stronę'))),
          h('button', { type: 'button', onclick: signOut }, pic('out'), h('span', {}, L('Sign out', 'Wyloguj'))),
          h('div', { cls: 'who' }, h('span', {}, user?.name || ''), langButton()))),
      h('main', { cls: `v-${view}` }, views[view]()),
      h('div', { cls: 'publish', hidden: !dirty }, h('span', {}, L('You have changes that are not on the website yet.', 'Masz zmiany, których nie ma jeszcze na stronie.')),
        h('div', { cls: 'row' }, btn(L('Discard', 'Odrzuć'), () => { if (confirm(L('Discard all unpublished changes?', 'Odrzucić wszystkie nieopublikowane zmiany?'))) { data = readContent(src.files); dirty = false; open = null; render(); } }, 'plain'), publishButton))));
  }

  /* ---------- enquiries ---------- */
  let folder = 'all';
  let mailSearch = '';
  const initials = (n) => n.split(/\s+/).map((x) => [...x][0]).slice(0, 2).join('').toUpperCase();
  const shortDay = (iso) => {
    const d = new Date(iso);
    const locale = ui === 'pl' ? 'pl-PL' : 'en-GB';
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(locale, { timeStyle: 'short' }) : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  };
  function enquiriesView() {
    const inFolder = { new: (e) => e.status === 'new' || e.id === open, all: (e) => e.status !== 'archived', archived: (e) => e.status === 'archived' };
    const count = (f) => enquiries.filter(f).length;
    const item = enquiries.find((e) => e.id === open);
    const setStatus = async (e, status) => { await api('enquiry', { id: e.id, status }); if (status === 'delete') enquiries = enquiries.filter((x) => x !== e); else e.status = status; };
    const act = (label, e, status, cls) => { const b = btn(label, () => guarded(b, async () => { await setStatus(e, status); open = null; render(); }), cls); return b; };
    const show = (e) => {
      open = e.id;
      if (e.status === 'new') { e.status = 'read'; api('enquiry', { id: e.id, status: 'read' }).catch((x) => toast(message(x), true)); }
      render();
    };
    const list = h('div', { cls: 'mails' });
    const fill = () => {
      const find = mailSearch.trim().toLowerCase();
      const items = enquiries.filter((e) => (find ? [e.name, e.email, e.phone, e.message, e.location, e.type].some((v) => v?.toLowerCase().includes(find)) : inFolder[folder](e)));
      list.replaceChildren(...items.map((e) => h('button', { type: 'button', cls: `mail ${e.status}`, 'aria-current': e.id === open ? 'true' : null, onclick: () => show(e) },
        h('span', { cls: 'face', 'aria-hidden': 'true' }, initials(e.name)),
        h('span', { cls: 'grow' }, h('span', { cls: 'line' }, h('b', {}, e.name), h('time', {}, shortDay(e.created))), h('span', { cls: 'sub' }, [e.type, e.location].filter(Boolean).join(' · ') || e.email), h('span', { cls: 'bit' }, e.message)),
        e.status === 'new' ? h('span', { cls: 'badge' }, L('New', 'Nowe')) : null)));
      if (!items.length) list.append(h('p', { cls: 'empty' }, find ? L('Nothing found.', 'Nic nie znaleziono.') : { new: L('No new enquiries.', 'Brak nowych zapytań.'), all: L('No enquiries yet. Messages from the contact form will appear here.', 'Nie ma jeszcze zapytań. Tu pojawią się wiadomości z formularza.'), archived: L('The archive is empty.', 'Archiwum jest puste.') }[folder]));
    };
    fill();
    const fact = (label, value) => (value ? h('div', {}, h('dt', {}, label), h('dd', {}, value)) : null);
    const subject = { en: 'Your enquiry to BEPLAN360', pl: 'Zapytanie do BEPLAN360', es: 'Tu consulta a BEPLAN360' };
    const letter = (e) => h('article', { cls: 'card letter' },
      btn(L('← Back to the list', '← Wróć do listy'), () => { open = null; render(); }, 'plain back'),
      h('header', {}, h('span', { cls: 'face big', 'aria-hidden': 'true' }, initials(e.name)), h('div', { cls: 'grow' }, h('h2', {}, e.name), h('p', { cls: 'muted' }, day(e.created)))),
      h('div', { cls: 'row' }, h('a', { cls: 'button main', href: `mailto:${e.email}?subject=${encodeURIComponent(subject[e.language] || subject.en)}` }, L('Reply by email', 'Odpowiedz e-mailem')),
        e.phone ? h('a', { cls: 'button', href: `tel:${e.phone.replace(/[^+\d]/g, '')}` }, L('Call', 'Zadzwoń')) : null,
        e.status === 'archived' ? act(L('Move to inbox', 'Przenieś do skrzynki'), e, 'read') : act(L('Archive', 'Archiwizuj'), e, 'archived')),
      h('section', {}, h('h3', {}, L('Message', 'Wiadomość')), h('p', { cls: 'words' }, e.message)),
      h('section', {}, h('h3', {}, L('Contact', 'Kontakt')), h('dl', {}, fact('E-mail', e.email), fact(L('Phone', 'Telefon'), e.phone), fact(L('Website language', 'Język strony'), LANG_NAMES[e.language]))),
      e.type || e.location || e.area || e.start ? h('section', {}, h('h3', {}, L('Project', 'Projekt')), h('dl', {}, fact(L('Type', 'Rodzaj'), e.type), fact(L('Location', 'Lokalizacja'), e.location), fact(L('Floor area', 'Powierzchnia'), e.area), fact(L('Planned start', 'Planowany start'), e.start))) : null,
      h('footer', { cls: 'row' }, e.status === 'read' ? act(L('Mark as new', 'Oznacz jako nowe'), e, 'new', 'plain') : null,
        btn(L('Delete', 'Usuń'), async () => { if (confirm(L('Delete this enquiry for good?', 'Usunąć to zapytanie na stałe?'))) { try { await setStatus(e, 'delete'); open = null; render(); } catch (x) { toast(message(x), true); } } }, 'plain danger')));
    return [
      head(L('Enquiries', 'Zapytania'), L('Messages from the contact form.', 'Wiadomości z formularza kontaktowego.'), btn(L('Download as CSV', 'Pobierz CSV'), downloadCsv, null, { disabled: !enquiries.length })),
      h('div', { cls: `inbox${item ? ' reading' : ''}` },
        h('div', { cls: 'card box' }, h('div', { cls: 'tools' },
          choice(L('Folder', 'Folder'), [['all', L('Inbox', 'Skrzynka'), count(inFolder.all)], ['new', L('New', 'Nowe'), count((e) => e.status === 'new')], ['archived', L('Archive', 'Archiwum'), count(inFolder.archived)]], folder, (id) => { folder = id; mailSearch = ''; open = null; render(); }),
          h('input', { type: 'search', value: mailSearch, placeholder: L('Search enquiries', 'Szukaj w zapytaniach'), 'aria-label': L('Search enquiries', 'Szukaj w zapytaniach'), oninput: (e) => { mailSearch = e.target.value; fill(); } })), list),
        item ? letter(item) : h('div', { cls: 'card blank' }, pic('enquiries'), h('p', {}, L('Choose an enquiry to read it.', 'Wybierz zapytanie, żeby je przeczytać.')))),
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
  let shelf = 'offices';
  let projectSearch = '';
  const thumbOf = (p) => (p.thumb ? url(p.thumb) : p.image ? url(`assets/work/thumbs/${p.slug}.webp?v=2`) : null);
  function projectsView() {
    const featured = data.site.featured;
    const inShelf = (key) => (key === 'home' ? featured.map((slug) => data.projects.find((p) => p.slug === slug)).filter(Boolean) : data.projects.filter((p) => p.sector === key));
    const move = (from, to) => {
      if (shelf === 'home') moveIn(featured, from, to);
      else {
        const list = inShelf(shelf);
        moveIn(list, from, to);
        let i = 0;
        data.projects = data.projects.map((p) => (p.sector === shelf ? list[i++] : p));
      }
      touch(); render();
    };
    const tile = (p, i, all, sortable) => {
      const thumb = thumbOf(p);
      const el = h('div', { cls: 'tile' },
        h('button', { type: 'button', cls: 'face-of', onclick: () => { open = p.slug; render(); scrollTo(0, 0); } },
          thumb ? h('img', { src: thumb, alt: '', loading: 'lazy', draggable: false }) : h('span', { cls: 'nophoto' }, L('No photo', 'Brak zdjęcia')),
          h('b', {}, p.name || L('(new project)', '(nowy projekt)')), h('span', { cls: 'muted small' }, [p.place, p.area && `${p.area} m²`].filter(Boolean).join(' · ') || ' ')),
        h('div', { cls: 'foot' }, sortable ? h('span', { cls: 'nr' }, String(i + 1)) : null, featured.includes(p.slug) && shelf !== 'home' ? h('span', { cls: 'tag' }, L('Home page', 'Strona główna')) : null,
          h('span', { cls: 'grow' }), sortable ? [icon('←', L('Move earlier', 'Przesuń wcześniej'), () => move(i, i - 1), i === 0), icon('→', L('Move later', 'Przesuń dalej'), () => move(i, i + 1), i === all.length - 1)] : null,
          shelf === 'home' && sortable ? icon('×', L('Remove from the home page', 'Usuń ze strony głównej'), () => { data.site.featured = featured.filter((x) => x !== p.slug); touch(); render(); }) : null));
      return sortable ? draggable(el, 'shelf', i, move) : el;
    };
    const grid = h('div', { cls: 'tiles' });
    const note = h('p', { cls: 'muted small' });
    const fill = () => {
      const find = projectSearch.trim().toLowerCase();
      const items = find ? data.projects.filter((p) => `${p.name} ${p.place}`.toLowerCase().includes(find)) : inShelf(shelf);
      note.textContent = find ? L('Results from all categories.', 'Wyniki ze wszystkich kategorii.')
        : shelf === 'home' && featured.length % 3 ? L('The home page shows projects in rows of three, so 6, 9 or 12 look best.', 'Strona główna pokazuje projekty po trzy w rzędzie, więc najlepiej wygląda 6, 9 lub 12.')
          : L('Click a project to edit it. Drag it or use the arrows to change the order on the website.', 'Kliknij projekt, żeby go edytować. Przeciągnij albo użyj strzałek, żeby zmienić kolejność na stronie.');
      grid.replaceChildren(...items.map((p, i) => tile(p, i, items, !find)), ...(items.length ? [] : [h('p', { cls: 'empty' }, L('No projects here.', 'Brak projektów.'))]));
    };
    fill();
    return [
      head(L('Projects', 'Projekty'), `${data.projects.length} ${L('on the website', 'na stronie')}`, btn(L('+ Add a project', '+ Dodaj projekt'), addProject, 'main')),
      h('div', { cls: 'tools wide' }, choice(L('Category', 'Kategoria'), [...Object.keys(SECTORS).map((k) => [k, L(...SECTORS[k]), inShelf(k).length]), ['home', L('Home page', 'Strona główna'), inShelf('home').length]], shelf, (id) => { shelf = id; projectSearch = ''; render(); }),
        h('input', { type: 'search', value: projectSearch, placeholder: L('Search by name or place', 'Szukaj po nazwie lub miejscu'), 'aria-label': L('Search projects', 'Szukaj projektów'), oninput: (e) => { projectSearch = e.target.value; fill(); } })),
      note, grid,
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
  let editLang = 'en';
  function projectView(slug) {
    const p = data.projects.find((x) => x.slug === slug);
    const d = data.details[slug];
    const line = (key, props) => h('input', { value: String(p[key] ?? ''), oninput: (e) => { p[key] = name(e.target.value); touch(); }, onchange: (e) => { p[key] = p[key].trim(); e.target.value = p[key]; }, ...props });
    const gallery = galleryOf(p);
    const setGallery = (list) => { d.gallery = list; d.photos = list.length; touch(); render(); };
    const missing = (lang) => (lang === 'en' ? d.blocks.some((b) => !b.text) : d.blocks.some((b) => b.text && !b[lang]));
    const block = (b, i) => {
      const move = (to) => { moveIn(d.blocks, i, to); touch(); render(); };
      const key = editLang === 'en' ? 'text' : editLang;
      const box = h('textarea', { rows: Math.min(14, Math.max(b.type === 'p' ? 4 : 1, Math.ceil(toEdit(b[key]).length / 85))), value: toEdit(b[key]), lang: editLang, 'aria-label': `${LANG_NAMES[editLang]} ${i + 1}`, oninput: () => { b[key] = toHtml(box.value); touch(); } });
      const bold = btn('B', () => {
        const [from, to] = [box.selectionStart, box.selectionEnd];
        if (from === to) { toast(L('Select the words to make bold first.', 'Najpierw zaznacz słowa do pogrubienia.')); return; }
        box.setRangeText(`<b>${box.value.slice(from, to)}</b>`, from, to, 'select');
        b[key] = toHtml(box.value); touch();
      }, 'icon bold', { 'aria-label': L('Bold', 'Pogrubienie'), title: L('Bold', 'Pogrubienie') });
      return h('div', { cls: `block is-${b.type}` }, h('div', { cls: 'bar' },
        h('select', { 'aria-label': L('Kind of text', 'Rodzaj tekstu'), onchange: (e) => { b.type = e.target.value; touch(); render(); } }, [['p', L('Paragraph', 'Akapit')], ['h', L('Heading', 'Nagłówek')], ['li', L('List item', 'Punkt listy')]].map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = b.type === v; return o; })), bold,
        h('div', { cls: 'end' }, icon('↑', L('Move up', 'Wyżej'), () => move(i - 1), i === 0), icon('↓', L('Move down', 'Niżej'), () => move(i + 1), i === d.blocks.length - 1), icon('×', L('Remove', 'Usuń'), () => { if (!b.text || confirm(L('Remove this text in all languages?', 'Usunąć ten tekst we wszystkich językach?'))) { d.blocks.splice(i, 1); touch(); render(); } }))),
      box, editLang !== 'en' && b.text ? h('p', { cls: 'source' }, h('b', {}, 'EN '), toEdit(b.text).replace(/<\/?(?:b|i|em|strong)>/g, '')) : null);
    };
    const movePhoto = (from, to) => { const list = [...gallery]; moveIn(list, from, to); setGallery(list); };
    const sector = h('select', { onchange: (e) => { p.sector = e.target.value; touch(); } }, Object.keys(SECTORS).map((k) => { const o = h('option', { value: k }, L(...SECTORS[k])); o.selected = p.sector === k; return o; }));
    const languages = h('div', { cls: 'choice', role: 'group', 'aria-label': L('Language of the description', 'Język opisu') }, LANGS.map((lang) => h('button', { type: 'button', 'aria-pressed': String(lang === editLang), onclick: () => { editLang = lang; render(); } }, LANG_NAMES[lang], missing(lang) ? h('span', { cls: 'count warn' }, L('incomplete', 'niepełny')) : null)));
    return [
      btn(L('← All projects', '← Wszystkie projekty'), () => { open = null; render(); }, 'plain up'),
      head(p.name || L('New project', 'Nowy projekt'), [p.place, p.area && `${p.area} m²`].filter(Boolean).join(' · '), p.page ? h('a', { cls: 'button', href: url(`projects/${p.page}.html`), target: '_blank', rel: 'noopener' }, L('View on the website', 'Zobacz na stronie')) : null),
      h('div', { cls: 'editor' },
        h('div', {},
          h('section', { cls: 'card' }, h('h2', {}, L('Basics', 'Podstawowe dane')), h('div', { cls: 'grid2' }, field(L('Name', 'Nazwa'), line('name', { maxlength: 120 })), field(L('Category', 'Kategoria'), sector),
            field(L('Location in English, e.g. Atlas Tower, Warsaw', 'Lokalizacja po angielsku, np. Atlas Tower, Warsaw'), line('place', { maxlength: 120 })), field(L('Floor area in m² (optional)', 'Powierzchnia w m² (opcjonalnie)'), line('area', { maxlength: 20, inputmode: 'numeric' })))),
          h('section', { cls: 'card' }, h('div', { cls: 'cardhead' }, h('h2', {}, L('Description', 'Opis')), languages),
            editLang === 'en' ? null : h('p', { cls: 'muted small' }, L('If a field is left empty, the website shows the English text.', 'Jeśli pole zostanie puste, strona pokaże tekst angielski.')), d.blocks.map(block),
            btn(L('+ Add text', '+ Dodaj tekst'), () => { d.blocks.push({ type: 'p', text: '', pl: '', es: '' }); touch(); render(); }))),
        h('div', { cls: 'aside' },
          h('section', { cls: 'card' }, h('h2', {}, L('Main photo', 'Zdjęcie główne')), p.image ? h('img', { cls: 'cover', src: url(p.image), alt: '' }) : h('div', { cls: 'cover nophoto' }, L('No photo', 'Brak zdjęcia')), h('p', { cls: 'muted small' }, L('Horizontal photo. The middle is shown in 2:1 format.', 'Zdjęcie poziome. Widoczny jest środek w formacie 2:1.')),
            filePicker(p.image ? L('Change photo', 'Zmień zdjęcie') : L('Add photo', 'Dodaj zdjęcie'), false, async ([file]) => { const out = await upload(file, slug, 'cover'); p.image = out.image; p.thumb = out.thumb; touch(); render(); })),
          h('section', { cls: 'card' }, h('h2', {}, L('Visibility', 'Widoczność')), h('label', { cls: 'check' }, h('input', { type: 'checkbox', checked: data.site.featured.includes(slug), onchange: (e) => { data.site.featured = data.site.featured.filter((x) => x !== slug); if (e.target.checked) data.site.featured.push(slug); touch(); } }), L('Show on the home page', 'Pokaż na stronie głównej')),
            btn(L('Delete project', 'Usuń projekt'), () => {
              if (!confirm(L(`Delete “${p.name}”? It disappears from the website after publishing.`, `Usunąć „${p.name}”? Zniknie ze strony po opublikowaniu.`))) return;
              data.projects = data.projects.filter((x) => x !== p);
              delete data.details[slug];
              data.site.featured = data.site.featured.filter((x) => x !== slug);
              open = null; touch(); render();
            }, 'plain danger')))),
      h('section', { cls: 'card' }, h('div', { cls: 'cardhead' }, h('h2', {}, `${L('Gallery', 'Galeria')} (${gallery.length})`), h('div', {}, filePicker(L('+ Add photos', '+ Dodaj zdjęcia'), true, async (files, say) => {
        const added = [];
        let failed = 0;
        for (const [i, file] of files.entries()) {
          say(`${L('Uploading', 'Wysyłanie')} ${i + 1}/${files.length}`);
          try { const out = await upload(file, slug, 'photo'); added.push([out.src, out.ratio]); } catch (e) { if (e.message !== 'photo') { if (added.length) setGallery([...gallery, ...added]); throw e; } failed += 1; }
        }
        if (added.length) setGallery([...gallery, ...added]);
        if (failed) toast(`${ERRORS.photo()} (${failed})`, true);
      }))),
      gallery.length ? h('p', { cls: 'muted small' }, L('Drag a photo or use the arrows to change the order.', 'Przeciągnij zdjęcie albo użyj strzałek, żeby zmienić kolejność.')) : h('p', { cls: 'empty' }, L('No photos yet.', 'Nie ma jeszcze zdjęć.')),
      h('div', { cls: 'photos' }, gallery.map(([file], i) => draggable(h('div', { cls: 'photo' }, h('img', { src: url(file), alt: `${L('Photo', 'Zdjęcie')} ${i + 1}`, loading: 'lazy' }), h('div', {}, h('span', { cls: 'nr' }, String(i + 1)), h('span', { cls: 'grow' }), icon('←', L('Earlier', 'Wcześniej'), () => movePhoto(i, i - 1), i === 0), icon('→', L('Later', 'Później'), () => movePhoto(i, i + 1), i === gallery.length - 1), icon('×', L('Remove photo', 'Usuń zdjęcie'), () => setGallery(gallery.filter((_, n) => n !== i))))), 'photos', i, movePhoto)))),
    ];
  }

  /* ---------- home page: opening films and client logos ---------- */
  const uploadPicture = async (blob, kind) => { const form = new FormData(); form.append('kind', kind); form.append('file', blob, 'picture'); return api('picture', form); };
  const toBlob = (canvas, type, quality) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), type, quality));
  async function uploadFilm(blob, say) {
    const PIECE = 1500000;
    const up = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    for (let at = 0; at < blob.size; at += PIECE) {
      say(at / blob.size);
      const form = new FormData();
      form.append('up', up);
      form.append('at', at);
      if (at + PIECE >= blob.size) form.append('last', '1');
      form.append('file', blob.slice(at, at + PIECE), 'film');
      const out = await api('film', form);
      if (out.src) return out.src;
    }
    throw new Error('film');
  }
  const FILM_SECONDS = 30;
  // The film is made ready here, in the browser: 1920x1080 for computers, a smaller upright cut for phones, no sound.
  async function prepareFilm(file, say) {
    const mb = await import('./vendor/mediabunny.js');
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) throw new Error('film-read');
    const [w, h] = [track.displayWidth, track.displayHeight];
    const length = await input.computeDuration();
    const fast = (await track.computePacketStats(120)).averagePacketRate > 31;
    const sink = new mb.CanvasSink(track, { width: 1920, height: 1080, fit: 'cover' });
    const first = await track.getFirstTimestamp();
    const still = (await sink.getCanvas(first + Math.min(0.1, length / 2))) || (await sink.getCanvas(first));
    if (!still) throw new Error('film-read');
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    canvas.getContext('2d').drawImage(still.canvas, 0, 0);
    const picture = await toBlob(canvas, 'image/jpeg', 0.92);
    const even = (v) => Math.round(v / 2) * 2;
    const big = Math.min(1920, even(Math.min(w, (h * 16) / 9)));
    const make = async (width, height, bitrate, from, to) => {
      if (!(await mb.canEncodeVideo('avc', { width, height, bitrate }))) throw new Error('film-read');
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
      const conversion = await mb.Conversion.init({ input, output, copy: false, tags: {}, showWarnings: false, tracks: 'primary', audio: { discard: true },
        video: { width, height, fit: 'cover', codec: 'avc', bitrate, keyFrameInterval: 2, allowTransformationMetadata: false, ...(fast ? { frameRate: 30 } : {}) },
        ...(length > FILM_SECONDS ? { trim: { start: first, end: first + FILM_SECONDS } } : {}) });
      if (!conversion.isValid) throw new Error('film-read');
      conversion.onProgress = (p) => say(from + p * (to - from));
      await conversion.execute();
      return new Blob([output.target.buffer], { type: 'video/mp4' });
    };
    return { desktop: await make(big, even((big * 9) / 16), 6200000, 0, 0.75), phone: await make(608, 720, 1400000, 0.75, 1), picture, cut: length > FILM_SECONDS };
  }
  async function addFilm(file, say) {
    const percent = (v) => `${Math.min(99, Math.round(v * 100))}%`;
    say(L('Reading the film…', 'Odczytywanie filmu…'));
    const film = await prepareFilm(file, (v) => say(`${L('Preparing', 'Przygotowanie')} ${percent(v)}`)).catch((e) => { console.error(e); throw ERRORS[e.message] ? e : new Error('film-read'); });
    const all = film.desktop.size + film.phone.size;
    const send = (part) => say(`${L('Uploading', 'Wysyłanie')} ${percent(part / all)}`);
    const src = await uploadFilm(film.desktop, (v) => send(v * film.desktop.size));
    const mobile = await uploadFilm(film.phone, (v) => send(film.desktop.size + v * film.phone.size));
    const { poster, posterMobile } = await uploadPicture(film.picture, 'still');
    if (film.cut) toast(L(`Only the first ${FILM_SECONDS} seconds are used, so the website opens quickly.`, `Użyto pierwszych ${FILM_SECONDS} sekund, żeby strona otwierała się szybko.`));
    return { name: name(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')).trim().slice(0, 40), src, mobile, poster, posterMobile };
  }
  // Empty edges are cut off, so every logo gets the same visual size on the strip.
  async function readLogo(file) {
    const address = URL.createObjectURL(file);
    try {
      const picture = new Image();
      picture.src = address;
      await picture.decode().catch(() => { throw new Error('photo'); });
      const [w, h] = [picture.naturalWidth || 300, picture.naturalHeight || 150];
      const scale = file.type === 'image/svg+xml' ? 1200 / Math.max(w, h) : Math.min(1, 1600 / Math.max(w, h));
      const full = document.createElement('canvas');
      full.width = Math.max(1, Math.round(w * scale)); full.height = Math.max(1, Math.round(h * scale));
      const ctx = full.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(picture, 0, 0, full.width, full.height);
      const px = ctx.getImageData(0, 0, full.width, full.height).data;
      let [l, t, r, b] = [full.width, full.height, -1, -1];
      for (let y = 0, i = 0; y < full.height; y++) for (let x = 0; x < full.width; x++, i += 4) {
        if (px[i + 3] < 16 || Math.min(px[i], px[i + 1], px[i + 2]) > 244) continue;
        if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
      }
      if (r < 0) throw new Error('logo-white');
      const cut = document.createElement('canvas');
      cut.width = r - l + 1; cut.height = b - t + 1;
      if (cut.width < 40 || cut.height < 12) throw new Error('photo');
      cut.getContext('2d').drawImage(full, l, t, cut.width, cut.height, 0, 0, cut.width, cut.height);
      return await toBlob(cut, 'image/png');
    } finally { URL.revokeObjectURL(address); }
  }
  async function addLogo(file) {
    const out = await uploadPicture(await readLogo(file), 'logo');
    const s = Math.round(Math.min(1.6, Math.max(0.7, 1.5 * (out.w / out.h) ** -0.4)) * 100) / 100;
    return { name: name(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')).trim().slice(0, 60), src: out.src, w: out.w, h: out.h, s };
  }
  const mediaPicker = (label, accept, multiple, work) => { const [button, input] = filePicker(label, multiple, work); input.accept = accept; button.classList.add('main'); return [button, input]; };
  function homeView() {
    const { films, logos } = data.site;
    const nameBox = (item, label, max) => h('input', { value: item.name, maxlength: max, 'aria-label': label, placeholder: label, oninput: (e) => { item.name = name(e.target.value); touch(); }, onchange: (e) => { item.name = item.name.trim(); e.target.value = item.name; } });
    const order = (list, i, move, remove) => [h('span', { cls: 'nr' }, String(i + 1)), h('span', { cls: 'grow' }), icon('←', L('Move earlier', 'Przesuń wcześniej'), () => move(i, i - 1), i === 0), icon('→', L('Move later', 'Przesuń dalej'), () => move(i, i + 1), i === list.length - 1), remove];
    const mover = (list) => (from, to) => { moveIn(list, from, to); touch(); render(); };
    const moveFilm = mover(films);
    const moveLogo = mover(logos);
    const film = (f, i) => draggable(h('div', { cls: 'photo film' }, h('video', { src: url(f.src), poster: f.poster ? url(f.poster) : null, controls: true, muted: true, playsinline: true, preload: 'none' }),
      nameBox(f, L('Name shown on the website', 'Nazwa widoczna na stronie'), 40),
      h('div', {}, order(films, i, moveFilm, icon('×', L('Remove film', 'Usuń film'), () => { if (confirm(L(`Remove the film “${f.name}”?`, `Usunąć film „${f.name}”?`))) { films.splice(i, 1); touch(); render(); } }, films.length === 1)))), 'films', i, moveFilm);
    const logo = (l, i) => {
      const img = h('img', { src: url(l.src), alt: l.name, draggable: false });
      const size = () => { img.style.height = `${42 * l.s}px`; };
      const resize = (by) => () => { l.s = Math.round(Math.min(2.2, Math.max(0.4, l.s * by)) * 100) / 100; size(); touch(); };
      size();
      return draggable(h('div', { cls: 'photo logo' }, h('span', { cls: 'plate' }, img), nameBox(l, L('Company name', 'Nazwa firmy'), 60),
        h('div', {}, icon('−', L('Smaller', 'Mniejsze'), resize(1 / 1.1)), icon('+', L('Bigger', 'Większe'), resize(1.1)), order(logos, i, moveLogo, icon('×', L('Remove logo', 'Usuń logo'), () => { if (confirm(L(`Remove the logo “${l.name}”?`, `Usunąć logo „${l.name}”?`))) { logos.splice(i, 1); touch(); render(); } })))), 'logos', i, moveLogo);
    };
    return [
      head(L('Home page', 'Strona główna'), L('Opening films and the white strip with client logos.', 'Filmy na początku strony i biały pasek z logotypami klientów.')),
      h('section', { cls: 'card' }, h('div', { cls: 'cardhead' }, h('h2', {}, `${L('Opening films', 'Filmy na początku strony')} (${films.length})`), h('div', {}, mediaPicker(L('+ Add a film', '+ Dodaj film'), 'video/*,.mp4,.mov,.m4v,.webm', false, async ([file], say) => { const added = await addFilm(file, say); films.push(added); touch(); render(); }))),
        h('p', { cls: 'muted small' }, L(`They play one after another, without sound. Horizontal films of 10 to 15 seconds look best (at most ${FILM_SECONDS}). The panel makes a light version for computers and phones; keep this page open until it is done.`, `Odtwarzają się po kolei, bez dźwięku. Najlepiej wyglądają filmy poziome, 10–15 sekund (najwyżej ${FILM_SECONDS}). Panel sam robi lekką wersję na komputer i telefon; nie zamykaj tej strony, dopóki nie skończy.`)),
        h('div', { cls: 'photos films' }, films.map(film))),
      h('section', { cls: 'card' }, h('div', { cls: 'cardhead' }, h('h2', {}, `${L('Client logos', 'Loga klientów')} (${logos.length})`), h('div', {}, mediaPicker(L('+ Add logos', '+ Dodaj loga'), 'image/svg+xml,image/png,image/webp,image/jpeg', true, async (files, say) => {
        const wrong = [];
        let added = 0;
        for (const [i, file] of files.entries()) {
          say(`${L('Uploading', 'Wysyłanie')} ${i + 1}/${files.length}`);
          try { logos.push(await addLogo(file)); added += 1; } catch (e) { if (!['photo', 'logo-white'].includes(e.message)) { if (added) { touch(); render(); } throw e; } wrong.push(`${file.name}: ${e.message === 'photo' ? L('this file could not be read', 'nie udało się odczytać pliku') : message(e)}`); }
        }
        if (added) { touch(); render(); }
        if (wrong.length) toast(wrong.join('\n'), true);
      }))),
        h('p', { cls: 'muted small' }, L('SVG or PNG with a transparent background is best. Empty edges are cut off automatically; − and + change the size on the strip.', 'Najlepszy jest SVG albo PNG z przezroczystym tłem. Puste brzegi przycinają się same; − i + zmieniają wielkość na pasku.')),
        logos.length ? null : h('p', { cls: 'empty' }, L('No logos, so the strip is hidden on the website.', 'Brak logotypów, więc pasek jest ukryty na stronie.')),
        h('div', { cls: 'photos' }, logos.map(logo))),
    ];
  }

  /* ---------- traffic (Google Analytics 4) ---------- */
  let trafficFrom = 'analytics';
  let period = 28;
  let via = '';
  let connecting = false;
  const num = (v) => Math.round(v).toLocaleString(ui === 'pl' ? 'pl-PL' : 'en-GB');
  const isoDay = (d) => new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T12:00:00`).toLocaleDateString(ui === 'pl' ? 'pl-PL' : 'en-GB', { day: 'numeric', month: 'short' });
  function lineChart(days, words = {}) {
    const label = words.day || isoDay;
    const top = Math.max(4, ...days.map((d) => d.users));
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 50000].find((x) => top / x <= 4) || Math.ceil(top / 4);
    const max = Math.ceil(top / step) * step;
    const tip = h('div', { cls: 'tip', hidden: true });
    const wrap = h('div', { cls: 'chart', role: 'img', tabindex: 0, 'aria-label': words.title || L('Visitors per day. The numbers are in the table below.', 'Odwiedzający dziennie. Liczby są w tabeli poniżej.') }, tip);
    const H = 240;
    let at = null;
    const draw = () => {
      const W = wrap.clientWidth;
      if (!W) return;
      const [l, r, t, b] = [44, 14, 12, 28];
      const x = (i) => l + (days.length < 2 ? 0 : (i / (days.length - 1)) * (W - l - r));
      const y = (v) => t + (1 - v / max) * (H - t - b);
      const path = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.users).toFixed(1)}`).join('');
      const every = Math.ceil(days.length / Math.max(2, Math.floor((W - l - r) / 80)));
      const grid = [];
      for (let v = 0; v <= max; v += step) grid.push(s('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), class: 'grid' }), s('text', { x: l - 10, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
      const cross = s('g', { class: 'cross', visibility: 'hidden' }, s('line', { y1: t, y2: H - b }), s('circle', { r: 5 }));
      const svg = s('svg', { width: W, height: H, 'aria-hidden': 'true' }, ...grid, ...days.map((d, i) => (i % every ? null : s('text', { x: x(i), y: H - 6, 'text-anchor': !i ? 'start' : i === days.length - 1 ? 'end' : 'middle' }, label(d.date)))),
        s('path', { d: `${path}L${x(days.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`, class: 'fill' }), s('path', { d: path, class: 'stroke' }), cross);
      const show = (i) => {
        at = i;
        cross.setAttribute('visibility', 'visible');
        cross.firstChild.setAttribute('x1', x(i)); cross.firstChild.setAttribute('x2', x(i));
        cross.lastChild.setAttribute('cx', x(i)); cross.lastChild.setAttribute('cy', y(days[i].users));
        tip.replaceChildren(h('b', {}, num(days[i].users)), ` ${words.first || L('visitors', 'odwiedzających')}`, h('span', {}, `${label(days[i].date)} · ${num(days[i].views)} ${words.second || L('page views', 'odsłon')}`));
        tip.hidden = false;
        tip.style.left = `${Math.min(W - tip.offsetWidth - 4, Math.max(4, x(i) + 12 + tip.offsetWidth > W ? x(i) - tip.offsetWidth - 12 : x(i) + 12))}px`;
      };
      const hide = () => { at = null; tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
      wrap.onpointermove = (e) => show(Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - wrap.getBoundingClientRect().left - l) / (W - l - r)) * (days.length - 1)))));
      wrap.onpointerleave = hide;
      wrap.onblur = hide;
      wrap.onkeydown = (e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); show(Math.max(0, Math.min(days.length - 1, (at ?? (by > 0 ? -1 : days.length)) + by))); } };
      wrap.querySelector('svg')?.remove();
      wrap.prepend(svg);
    };
    new ResizeObserver(draw).observe(wrap);
    return wrap;
  }
  function trafficView() {
    const top = (sub, ...side) => head(L('Website traffic', 'Ruch na stronie'), sub, ...side);
    const from = named(L('Source', 'Źródło'), [['analytics', L('Visits', 'Wizyty')], ['search', L('Google Search, older data', 'Wyszukiwarka Google, starsze dane')]], trafficFrom, (id) => { trafficFrom = id; render(); });
    if (!connecting && trafficFrom === 'search') return [top(L('Data from Google Search Console.', 'Dane z Google Search Console.'), from, btn(L('Connection', 'Połączenie'), () => { connecting = true; render(); })), later(searchView)];
    if (connecting) return [top(L('Connection with Google Analytics 4', 'Połączenie z Google Analytics 4')), later(connectForm)];
    return [top(L('Data from Google Analytics 4.', 'Dane z Google Analytics 4.'), from, named(L('Period', 'Okres'), [[7, L('7 days', '7 dni')], [28, L('28 days', '28 dni')], [90, L('90 days', '90 dni')]], period, (id) => { period = id; render(); }), btn(L('Connection', 'Połączenie'), () => { connecting = true; render(); })),
      h('div', { cls: 'tools wide' }, named(L('Address', 'Adres'), [['', L('Both addresses', 'Oba adresy')], ['pl', 'beplan.pl'], ['com', 'beplan360.com']], via, (id) => { via = id; render(); })),
      later(async () => {
        const out = await api('traffic', undefined, `&days=${period}${via && `&via=${via}`}`);
        if (!out.connected) return h('div', { cls: 'card blank' }, pic('traffic'), h('h2', {}, L('Google Analytics is not connected yet', 'Google Analytics nie jest jeszcze połączone')), h('p', {}, L('Once connected, you will see visitors, page views, the most visited projects and where people come from.', 'Po połączeniu zobaczysz tu odwiedzających, odsłony, najczęściej oglądane projekty i skąd przychodzą ludzie.')), btn(L('Connect', 'Połącz'), () => { connecting = true; render(); }, 'main'));
        const { now, before } = out;
        const change = (key) => {
          if (!before[key]) return h('small', {}, L('no earlier data', 'brak wcześniejszych danych'));
          const diff = Math.round((now[key] / before[key] - 1) * 100);
          return h('small', {}, `${diff > 0 ? '▲ +' : diff < 0 ? '▼ −' : ''}${Math.abs(diff)}% ${L(`vs previous ${period} days`, `wobec poprzednich ${period} dni`)}`);
        };
        const time = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
        const stat = (label, key, value) => h('div', { cls: 'card stat' }, h('span', {}, label), h('strong', {}, value ?? num(now[key])), change(key));
        const pages = { '/': L('Home page', 'Strona główna'), '/offer.html': L('Services', 'Oferta'), '/projects.html': L('Projects', 'Projekty'), '/contact.html': L('Contact', 'Kontakt'), '/privacy.html': L('Privacy policy', 'Polityka prywatności') };
        for (const k of Object.keys(SECTORS)) pages[`/projects/${k}.html`] = L(...SECTORS[k]);
        for (const p of data.projects) if (p.page) pages[`/projects/${p.page}.html`] = p.name;
        const region = (() => { try { return new Intl.DisplayNames([ui], { type: 'region' }); } catch { return null; } })();
        const names = {
          pages: (v) => pages[v] || v,
          sources: (v) => ({ '(direct)': L('Direct (address typed in)', 'Bezpośrednio (wpisany adres)'), '(not set)': L('Unknown', 'Nieznane'), google: 'Google', bing: 'Bing' }[v] || v),
          countries: (v) => { try { return /^[A-Z]{2}$/.test(v) ? region?.of(v) || v : L('Unknown', 'Nieznane'); } catch { return v; } },
          languages: (v) => LANG_NAMES[v] || L('Unknown', 'Nieznane'),
          devices: (v) => ({ mobile: L('Phone', 'Telefon'), desktop: L('Computer', 'Komputer'), tablet: 'Tablet' }[v] || v),
        };
        const bars = (title, key, unit) => {
          const sums = new Map();
          for (const [raw, v] of out[key]) { const label = names[key](raw === '/index.html' ? '/' : raw); sums.set(label, (sums.get(label) || 0) + v); }
          const rows = [...sums].sort((a, b) => b[1] - a[1]).slice(0, 8);
          const most = Math.max(1, ...rows.map((r) => r[1]));
          return h('section', { cls: 'card' }, h('div', { cls: 'cardhead' }, h('h2', {}, title), h('span', { cls: 'muted small' }, unit)), rows.length ? h('ul', { cls: 'bars' }, rows.map(([label, v]) => { const bar = h('i', {}); bar.style.width = `${(v / most) * 100}%`; return h('li', {}, h('span', { cls: 'line' }, h('span', {}, label), h('b', {}, num(v))), bar); })) : h('p', { cls: 'empty' }, L('No data yet.', 'Brak danych.')));
        };
        const [users, visits, views] = [L('visitors', 'odwiedzający'), L('visits', 'wizyty'), L('page views', 'odsłony')];
        return [
          out.active === null ? null : h('p', { cls: 'live' }, h('b', {}, num(out.active)), ` ${L('people on the website in the last 30 minutes', 'osób na stronie w ostatnich 30 minutach')}`),
          h('div', { cls: 'stats' }, stat(L('Visitors', 'Odwiedzający'), 'users'), stat(L('Visits', 'Wizyty'), 'sessions'), stat(L('Page views', 'Odsłony'), 'views'), stat(L('Average visit time', 'Średni czas wizyty'), 'time', time(now.time)), via ? null : stat(L('Enquiries from the form', 'Zapytania z formularza'), 'enquiries')),
          h('section', { cls: 'card' }, h('h2', {}, L('Visitors per day', 'Odwiedzający dziennie')), lineChart(out.daily),
            h('details', {}, h('summary', {}, L('Show as a table', 'Pokaż jako tabelę')), h('table', {}, h('thead', {}, h('tr', {}, [L('Day', 'Dzień'), users, views].map((x) => h('th', {}, x)))), h('tbody', {}, [...out.daily].reverse().map((d) => h('tr', {}, h('td', {}, isoDay(d.date)), h('td', {}, num(d.users)), h('td', {}, num(d.views)))))))),
          h('div', { cls: 'grid2 top' }, bars(L('Most visited pages', 'Najczęściej oglądane strony'), 'pages', views), via === 'pl' ? null : bars(L('Where visits come from', 'Skąd są wizyty'), 'sources', visits)),
          h('div', { cls: 'grid3 top' }, bars(L('Countries', 'Kraje'), 'countries', users), bars(L('Website language', 'Język strony'), 'languages', views), bars(L('Devices', 'Urządzenia'), 'devices', users)),
          via ? h('p', { cls: 'muted small' }, via === 'pl' ? L('People who typed beplan.pl or clicked an old beplan.pl link and were sent on to the new website.', 'Osoby, które wpisały beplan.pl albo kliknęły stary link do beplan.pl i zostały przeniesione na nową stronę.') : L('Everyone who came straight to beplan360.com, without passing through beplan.pl.', 'Wszyscy, którzy weszli prosto na beplan360.com, bez przejścia przez beplan.pl.')) : null,
          h('p', { cls: 'muted small' }, L('Only visitors who accepted analytics cookies are counted, so the real numbers are higher. Google may show today’s data with a delay.', 'Liczone są tylko osoby, które zgodziły się na cookies analityczne, więc prawdziwe liczby są wyższe. Google może pokazywać dzisiejsze dane z opóźnieniem.')),
        ];
      })];
  }
  /* ---------- Google Search Console: sign in with a Google account, read the older statistics, keep a copy ---------- */
  let searchSite = null;
  const GOOGLE = { sign: 'https://accounts.google.com/o/oauth2/v2/auth', api: 'https://www.googleapis.com/webmasters/v3/', scope: 'https://www.googleapis.com/auth/webmasters.readonly' };
  // Opens the Google window. Google sends the short-lived key to admin/google.html, which hands it over to this page.
  function googleSignIn(client) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const back = new URL('google.html', location.href);
    const ask = new URLSearchParams({ client_id: client, redirect_uri: back.origin + back.pathname, response_type: 'token', scope: GOOGLE.scope, state, prompt: 'select_account' });
    const popup = open_(`${GOOGLE.sign}?${ask}`);
    return new Promise((ok, no) => {
      const channel = new BroadcastChannel('beplan-google');
      const end = (work) => { clearTimeout(limit); channel.close(); work(); };
      const limit = setTimeout(() => end(() => no(new Error('search-closed'))), 300000);
      if (!popup) { end(() => no(new Error('search-closed'))); return; }
      channel.onmessage = ({ data: got }) => {
        if (got.state !== state) return;
        end(() => (got.token && got.scope.split(' ').includes(GOOGLE.scope) ? ok(got.token) : no(new Error('search-refused'))));
      };
    });
  }
  const open_ = (address) => window.open(address, 'beplan-google', 'width=520,height=680');
  async function readSearch(token, say) {
    const ask = async (path, payload) => {
      const r = await fetch(GOOGLE.api + path, { method: payload ? 'POST' : 'GET', referrerPolicy: 'no-referrer', headers: { Authorization: `Bearer ${token}`, ...(payload ? { 'Content-Type': 'application/json' } : {}) }, body: payload && JSON.stringify(payload) }).catch(() => null);
      if (!r?.ok) { console.error('Search Console', r?.status, await r?.text()); throw new Error('search-api'); }
      return r.json();
    };
    const mine = ((await ask('sites')).siteEntry || []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser').map((s) => s.siteUrl);
    const ours = mine.filter((s) => /beplan/i.test(s));
    if (!ours.length) throw new Error('search-none');
    const iso = (d) => d.toISOString().slice(0, 10);
    const start = new Date(); start.setUTCMonth(start.getUTCMonth() - 16);
    for (const [i, site] of ours.entries()) {
      say(`${L('Reading', 'Pobieranie')} ${i + 1}/${ours.length}`);
      const report = async (dimensions, rowLimit) => ((await ask(`sites/${encodeURIComponent(site)}/searchAnalytics/query`, { startDate: iso(start), endDate: iso(new Date()), dimensions, rowLimit })).rows || []);
      const list = (rows) => rows.map((r) => [r.keys[0], r.clicks, r.impressions, r.position]);
      const [days, queries, pages, countries, devices, all] = await Promise.all([report(['date'], 600), report(['query'], 100), report(['page'], 100), report(['country'], 50), report(['device'], 5), report([], 1)]);
      await api('search-save', { site, days: list(days), queries: list(queries), pages: list(pages), countries: list(countries), devices: list(devices), position: all[0]?.position || 0 });
    }
  }
  const siteName = (s) => s.replace(/^sc-domain:|^https?:\/\//, '').replace(/\/$/, '');
  async function searchView() {
    const { client, sites } = await api('search');
    const sign = btn(sites.length ? L('Refresh with a Google account', 'Odśwież kontem Google') : L('Sign in with Google', 'Zaloguj się kontem Google'), () => guarded(sign, async () => {
      const label = sign.textContent;
      try { await readSearch(await googleSignIn(client), (t) => { sign.textContent = t; }); } finally { sign.textContent = label; }
      render();
      toast(L('The statistics are saved in the panel.', 'Statystyki są zapisane w panelu.'));
    }), sites.length ? null : 'main');
    if (!client && !sites.length) return h('div', { cls: 'card blank' }, pic('traffic'), h('h2', {}, L('One more step before signing in', 'Przed logowaniem został jeszcze jeden krok')), h('p', {}, L('Google has to know this panel first. Enter the Google Client ID under “Connection”.', 'Google musi najpierw poznać ten panel. Wpisz identyfikator klienta Google w „Połączenie”.')), btn(L('Connection', 'Połączenie'), () => { connecting = true; render(); }, 'main'));
    if (!sites.length) return h('div', { cls: 'card blank' }, pic('traffic'), h('h2', {}, L('Older statistics from Google', 'Starsze statystyki z Google')), h('p', {}, L('Sign in with the Google account that has beplan.pl in Search Console. The panel reads up to 16 months back and keeps a copy. It can only read, never change anything.', 'Zaloguj się kontem Google, które ma beplan.pl w Search Console. Panel odczyta dane do 16 miesięcy wstecz i zachowa kopię. Może tylko czytać, niczego nie zmieni.')), sign);
    sites.sort((a, b) => b.days.reduce((n, d) => n + d[2], 0) - a.days.reduce((n, d) => n + d[2], 0));
    const now = sites.find((x) => x.site === searchSite) || sites[0];
    const months = new Map();
    for (const [date, clicks, shown] of now.days) { const m = months.get(date.slice(0, 7)) || [0, 0]; months.set(date.slice(0, 7), [m[0] + clicks, m[1] + shown]); }
    const monthly = [...months].map(([date, [users, views]]) => ({ date, users, views }));
    const month = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString(ui === 'pl' ? 'pl-PL' : 'en-GB', { month: 'short', year: 'numeric' });
    const sum = (i) => now.days.reduce((n, d) => n + d[i], 0);
    const [clicks, shown] = [sum(1), sum(2)];
    const local = (v, digits) => v.toLocaleString(ui === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: digits });
    const stat = (label, value, note) => h('div', { cls: 'card stat' }, h('span', {}, label), h('strong', {}, value), h('small', {}, note));
    const words = [L('clicks', 'kliknięcia'), L('times shown', 'wyświetlenia')];
    const table = (title, rows, first, show = (v) => v) => h('section', { cls: 'card' }, h('h2', {}, title), rows.length ? h('table', { cls: 'wide' }, h('thead', {}, h('tr', {}, [first, L('Clicks', 'Kliknięcia'), L('Shown', 'Wyświetlenia'), L('Position', 'Pozycja')].map((x) => h('th', {}, x)))), h('tbody', {}, rows.slice(0, 15).map((r) => h('tr', {}, h('td', {}, show(r[0])), h('td', {}, num(r[1])), h('td', {}, num(r[2])), h('td', {}, local(r[3], 1)))))) : h('p', { cls: 'empty' }, L('No data.', 'Brak danych.')));
    const path = (v) => { try { const u = new URL(v); return decodeURI(u.pathname + u.search); } catch { return v; } };
    const device = (v) => ({ MOBILE: L('Phone', 'Telefon'), DESKTOP: L('Computer', 'Komputer'), TABLET: 'Tablet' }[v] || v);
    return [
      h('div', { cls: 'tools wide' }, sites.length > 1 ? named(L('Website', 'Strona'), sites.map((x) => [x.site, siteName(x.site)]), now.site, (id) => { searchSite = id; render(); }) : h('b', {}, siteName(now.site)), client ? sign : null),
      sites.some((x) => /(^|\.)beplan\.pl$/.test(siteName(x.site))) ? null : h('p', { cls: 'card muted' }, L('The statistics of beplan.pl are not here yet, because the Google account used so far does not have beplan.pl in Search Console. Refresh with the account that was used for the old website.', 'Nie ma tu jeszcze statystyk beplan.pl, bo użyte konto Google nie ma tej strony w Search Console. Odśwież kontem, którego używano przy starej stronie.')),
      now.days.length ? [
        h('div', { cls: 'stats' }, stat(L('Clicks from Google', 'Kliknięcia z Google'), num(clicks), L('visits from the search results', 'wejścia z wyszukiwarki')), stat(L('Times shown in Google', 'Wyświetlenia w Google'), num(shown), L('in the search results', 'w wynikach wyszukiwania')), stat(L('Clicked after being shown', 'Klikalność'), `${local(shown ? (clicks / shown) * 100 : 0, 1)}%`, L('clicks out of times shown', 'kliknięcia z wyświetleń')), stat(L('Average position', 'Średnia pozycja'), local(now.position, 1), L('1 is the top of Google', '1 to sama góra Google'))),
        h('section', { cls: 'card' }, h('h2', {}, L('Clicks from Google per month', 'Kliknięcia z Google miesięcznie')), lineChart(monthly, { day: month, first: words[0], second: words[1], title: L('Clicks per month. The numbers are in the table below.', 'Kliknięcia miesięcznie. Liczby są w tabeli poniżej.') }),
          h('details', {}, h('summary', {}, L('Show as a table', 'Pokaż jako tabelę')), h('table', {}, h('thead', {}, h('tr', {}, [L('Month', 'Miesiąc'), ...words].map((x) => h('th', {}, x)))), h('tbody', {}, [...monthly].reverse().map((m) => h('tr', {}, h('td', {}, month(m.date)), h('td', {}, num(m.users)), h('td', {}, num(m.views)))))))),
        h('div', { cls: 'grid2 top' }, table(L('What people typed in Google', 'Co ludzie wpisywali w Google'), now.queries, L('Words', 'Hasło')), table(L('Pages found in Google', 'Podstrony znajdowane w Google'), now.pages, L('Page', 'Podstrona'), path)),
        h('div', { cls: 'grid2 top' }, table(L('Countries', 'Kraje'), now.countries, L('Country', 'Kraj'), (v) => COUNTRY(v)), table(L('Devices', 'Urządzenia'), now.devices, L('Device', 'Urządzenie'), device)),
      ] : h('p', { cls: 'card empty' }, L('Google has no search statistics for this address yet.', 'Google nie ma jeszcze statystyk wyszukiwania dla tego adresu.')),
      h('p', { cls: 'muted small' }, L(`Read on ${day(now.at)} by ${now.by}. These are visits from Google Search only, not all visits, and the first and last month may be incomplete.`, `Pobrano ${day(now.at)}, ${now.by}. To tylko wejścia z wyszukiwarki Google, nie cały ruch, a pierwszy i ostatni miesiąc mogą być niepełne.`)),
      btn(L('Remove these statistics from the panel', 'Usuń te statystyki z panelu'), async () => { if (confirm(L('Remove the saved copy? Google keeps its own data.', 'Usunąć zapisaną kopię? Dane w Google zostają.'))) { try { await api('search-remove', { site: now.site }); render(); } catch (e) { toast(message(e), true); } } }, 'plain danger'),
    ];
  }
  // Search Console uses three-letter country codes; the names come from the browser where it knows them.
  const THREE = { pol: 'PL', esp: 'ES', deu: 'DE', gbr: 'GB', usa: 'US', fra: 'FR', ita: 'IT', prt: 'PT', nld: 'NL', bel: 'BE', che: 'CH', aut: 'AT', cze: 'CZ', svk: 'SK', ukr: 'UA', ltu: 'LT', lva: 'LV', est: 'EE', dnk: 'DK', swe: 'SE', nor: 'NO', fin: 'FI', irl: 'IE', hun: 'HU', rou: 'RO', bgr: 'BG', grc: 'GR', hrv: 'HR', svn: 'SI', srb: 'RS', tur: 'TR', are: 'AE', sau: 'SA', isr: 'IL', egy: 'EG', mar: 'MA', zaf: 'ZA', ind: 'IN', chn: 'CN', jpn: 'JP', kor: 'KR', sgp: 'SG', idn: 'ID', vnm: 'VN', phl: 'PH', aus: 'AU', can: 'CA', mex: 'MX', bra: 'BR', arg: 'AR', col: 'CO', chl: 'CL', per: 'PE', rus: 'RU', blr: 'BY', pak: 'PK', bgd: 'BD', hkg: 'HK', tha: 'TH', mys: 'MY' };
  const COUNTRY = (v) => { try { return (THREE[v] && new Intl.DisplayNames([ui], { type: 'region' }).of(THREE[v])) || v.toUpperCase(); } catch { return v.toUpperCase(); } };
  async function connectForm() {
    const [now, search] = await Promise.all([api('google'), api('search')]);
    const client = h('input', { value: search.client, placeholder: '1234567890-abc.apps.googleusercontent.com', autocomplete: 'off' });
    const tag = h('input', { value: data.site.analytics || '', placeholder: 'G-XXXXXXXXXX', autocomplete: 'off' });
    const property = h('input', { value: now.property, placeholder: '123456789', inputmode: 'numeric', autocomplete: 'off' });
    const key = h('input', { type: 'file', accept: '.json,application/json' });
    const save = btn(L('Save the connection', 'Zapisz połączenie'), () => guarded(save, async () => {
      const id = tag.value.trim().toUpperCase();
      if (id && !/^G-[A-Z0-9]{4,20}$/.test(id)) throw new Error('google-tag');
      if (client.value.trim() !== search.client) await api('search-client', { client: client.value.trim() });
      if (property.value.trim() || key.files[0]) await api('google-save', { property: property.value.trim(), key: key.files[0] ? await key.files[0].text() : '' });
      if (id !== (data.site.analytics || '')) { data.site.analytics = id; touch(); toast(L('Saved. Click “Publish on the website” to switch the tag on.', 'Zapisano. Kliknij „Opublikuj na stronie”, żeby włączyć pomiar.')); } else toast(L('Saved.', 'Zapisano.'));
      connecting = false;
      render();
    }), 'main');
    return h('div', { cls: 'narrow' },
      h('section', { cls: 'card' }, h('h2', {}, L('1. Measuring visits', '1. Pomiar wizyt')), h('p', { cls: 'muted' }, L('With this ID the website starts counting visits of people who accept analytics cookies.', 'Z tym identyfikatorem strona zacznie liczyć wizyty osób, które zgodzą się na cookies analityczne.')), field(L('Measurement ID', 'Identyfikator pomiaru'), tag)),
      h('section', { cls: 'card' }, h('h2', {}, L('2. Numbers in this panel', '2. Liczby w tym panelu')), h('p', { cls: 'muted' }, L('The panel reads the reports with a read-only Google service account. Its address needs the Viewer role in the Analytics property.', 'Panel czyta raporty przez konto usługi Google z dostępem tylko do odczytu. Jego adres musi mieć w usłudze Analytics rolę „Wyświetlający”.')),
        field(L('Property ID (numbers only)', 'Identyfikator usługi (same cyfry)'), property), field(now.account ? L('Replace the key file (JSON)', 'Podmień plik klucza (JSON)') : L('Key file (JSON)', 'Plik klucza (JSON)'), key),
        now.account ? h('p', { cls: 'small' }, `${L('Connected account:', 'Połączone konto:')} ${now.account}`) : null),
      h('section', { cls: 'card' }, h('h2', {}, L('3. Older statistics (Google Search Console)', '3. Starsze statystyki (Google Search Console)')), h('p', { cls: 'muted' }, L('With this ID people can sign in with their own Google account under “Google Search, older data”. It is not a password and may be public.', 'Dzięki temu identyfikatorowi można zalogować się własnym kontem Google w „Wyszukiwarka Google, starsze dane”. To nie jest hasło i może być jawny.')), field(L('Google Client ID', 'Identyfikator klienta Google'), client)),
      h('div', { cls: 'row' }, save, btn(L('Back', 'Wróć'), () => { connecting = false; render(); }, 'plain'), now.account ? btn(L('Disconnect', 'Odłącz'), async () => { if (confirm(L('Remove the key from this panel?', 'Usunąć klucz z panelu?'))) { try { await api('google-remove', {}); render(); } catch (e) { toast(message(e), true); } } }, 'plain danger') : null));
  }

  /* ---------- history and settings ---------- */
  function later(work) {
    const slot = h('div', {}, h('p', { cls: 'muted' }, L('Loading…', 'Wczytywanie…')));
    work().then((nodes) => slot.replaceChildren(...[nodes].flat(9).filter(Boolean)), (e) => slot.replaceChildren(h('p', { cls: 'error' }, message(e))));
    return slot;
  }
  function historyView() {
    return [head(L('History', 'Historia'), L('A copy of the content is kept before every publication (the last 60). Restoring loads that copy here; the website changes only after you publish.', 'Przed każdą publikacją zapisuje się kopia treści (ostatnie 60). Przywrócenie wczytuje ją do panelu; strona zmieni się dopiero po opublikowaniu.')),
      later(async () => {
        const { items } = await api('history');
        if (!items.length) return h('p', { cls: 'muted' }, L('Nothing has been published from the panel yet.', 'Nic jeszcze nie opublikowano z panelu.'));
        return h('div', { cls: 'card list' }, items.map((b) => {
          const button = btn(L('Restore', 'Przywróć'), () => { if (!dirty || confirm(L('This replaces your unpublished changes. Continue?', 'To zastąpi Twoje nieopublikowane zmiany. Kontynuować?'))) guarded(button, async () => { const out = await api('backup', undefined, `&id=${encodeURIComponent(b.id)}`); const originals = data.site.texts.base; const { analytics, films, logos } = data.site; data = readContent(out.files); if (analytics) data.site.analytics = analytics; data.site.films ??= films; data.site.logos ??= logos; data.site.texts.base = { ...originals, ...data.site.texts.base }; view = 'projects'; open = null; dirty = true; render(); toast(L('Copy loaded. Publish to put it on the website.', 'Kopia wczytana. Opublikuj, żeby trafiła na stronę.')); }); });
          return h('div', { cls: 'item' }, h('div', { cls: 'grow' }, h('b', {}, day(b.at)), h('span', { cls: 'muted small' }, `${L('Content before the publication by', 'Treść sprzed publikacji, którą zrobił(a)')} ${b.by}`)), button);
        }));
      })];
  }
  function settingsView() {
    return [head(L('Settings', 'Ustawienia')), later(async () => {
      const team = await api('team');
      const notify = h('input', { type: 'email', multiple: true, value: team.notify, placeholder: 'name@company.com' });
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
        h('section', { cls: 'card' }, h('h2', {}, L('Email about new enquiries', 'E-mail o nowych zapytaniach')), h('p', { cls: 'muted small' }, L('Every enquiry is saved here. Enter an address to also get it by email (up to three, separated by commas), or leave it empty.', 'Każde zapytanie zapisuje się tutaj. Wpisz adres, żeby dostawać je też e-mailem (najwyżej trzy, po przecinku), albo zostaw puste.')), h('div', { cls: 'grid2' }, notify, h('div', {}, save))),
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

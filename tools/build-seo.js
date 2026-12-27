// SEO build: run `node tools/build-seo.js` from the site folder after changing projects or copy.
// - gives every project a readable page name (stored as `page` in projects-data.js, never changed once set)
// - writes a static, crawlable page for every project and sector into projects/
//   (the text is in the HTML, so search engines and AI crawlers read it without running JavaScript)
// - writes titles, descriptions (EN/PL/ES), canonical + hreflang, Open Graph and JSON-LD into every page
// - writes sitemap.xml, robots.txt and llms.txt
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.ROOT_DIR || path.join(__dirname, '..'));
// Another domain: SITE_URL=https://beplan.pl/ BASE_LANG=pl ROOT_DIR=<copy of the site> node tools/build-seo.js
const SITE = process.env.SITE_URL || 'https://www.beplan360.com/';
const BASE_LANG = process.env.BASE_LANG || 'en'; // language of the address without ?lang=
const BRAND = 'BEPLAN360';
const LANGS = ['en', 'pl', 'es'];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// Content files get a version from their own text, so browsers and the CDN fetch them again after a change.
const CONTENT = ['projects-data.js', 'project-details.js', 'photo-ratios.js', 'content.js'];
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
let versions = null;
const stamp = (s) => {
  versions ??= Object.fromEntries(CONTENT.map((f) => [f, hash(read(f))]));
  return s.replace(/((?:projects-data|project-details|photo-ratios|content)\.js)\?v=[a-z0-9]+/g, (_, f) => `${f}?v=${versions[f]}`);
};
const write = (f, s) => { if (f.endsWith('.html')) s = stamp(s); fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), s); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n = 155) => { s = plain(s); if (s.length <= n) return s; const cut = s.slice(0, n - 1); return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.–-]+$/, '')}…`; };
const slugify = (t) => t.replace(/[łŁ]/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- data ---------- */
function loadWindow(file) { const ctx = { window: {} }; vm.runInNewContext(read(file), ctx); return ctx.window; }
const PROJECTS_SRC = read('projects-data.js');
const projects = loadWindow('projects-data.js').BEPLAN_PROJECTS;
const details = loadWindow('project-details.js').BEPLAN_DETAILS;
const ratios = loadWindow('photo-ratios.js').BEPLAN_RATIOS || {};
const mainSrc = read('main.js');
const dict = (name) => vm.runInNewContext(`(${mainSrc.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\});`))[1]})`);
const copy = { pl: dict('polish'), es: dict('spanish') };
const workSrc = read('work.js');
const sectors = vm.runInNewContext(`(${workSrc.match(/const sectors = (\{[\s\S]*?\n {2}\});/)[1]})`);
const places = vm.runInNewContext(`(${workSrc.match(/const places = (\{[\s\S]*?\n {2}\});/)[1]})`);
// texts changed in the admin panel win over the ones in the code
const site = loadWindow('content.js').BEPLAN_SITE;
const texts = site.texts || {};
for (const l of ['pl', 'es']) Object.assign(copy[l], texts[l]);
// English lives in the pages themselves: `base` keeps the original of every changed text, so a change can be undone.
const english = { ...texts.base, ...texts.en };
for (const k of Object.keys(sectors)) for (const part of ['title', 'text']) sectors[k][part] = english[`sector.${k}.${part}`] ?? sectors[k][part];
function applyTexts(html) {
  for (const [key, value] of Object.entries(english)) {
    const k = key.replace(/[.]/g, '\\.');
    html = html.replace(new RegExp(`(<([a-z0-9]+)\\b[^>]*\\bdata-i18n="${k}"[^>]*>)[\\s\\S]*?(</\\2>)`, 'g'), (_, open, tag, close) => open + value + close)
      .replace(new RegExp(`<[^>]*\\bdata-i18n-placeholder="${k}"[^>]*>`, 'g'), (tag) => tag.replace(/\splaceholder="[^"]*"/, () => ` placeholder="${esc(value)}"`));
  }
  return html;
}
const localPlace = (place, lang) => (places[lang] ? place.split(/(,\s*)/).map((x) => places[lang][x] ?? x).join('') : place);
const localArea = (area, lang) => {
  if (!area) return '';
  if (typeof area === 'string' && Number.isNaN(Number(area))) return `${area} m²`;
  area = Number(area);
  const locale = { pl: 'pl-PL', es: 'es-ES' }[lang] || 'en-GB';
  return `${area.toLocaleString(locale, { useGrouping: area >= 1000 }).replace(/ /g, ' ')} m²`;
};
const sectorTitle = (k, lang) => plain(lang === 'en' ? sectors[k].title : copy[lang][`sector.${k}.title`]);

// readable page names, fixed once given
let dataChanged = false;
const used = new Set(projects.map((p) => p.page).filter(Boolean));
for (const p of projects) {
  if (p.page) continue;
  const city = slugify(p.place.split(',')[0]);
  let name = slugify(p.name);
  if (!name.includes(city.split('-')[0])) name += `-${city}`;
  while (used.has(name) || sectors[name]) name += '-2';
  used.add(name);
  p.page = name;
  dataChanged = true;
}
if (dataChanged) {
  const head = PROJECTS_SRC.slice(0, PROJECTS_SRC.indexOf('\n'));
  write('projects-data.js', `${head}\nwindow.BEPLAN_PROJECTS = ${JSON.stringify(projects, null, 1)};\n`);
}
const pageOf = Object.fromEntries(projects.map((p) => [p.slug, p.page]));

/* ---------- copy for titles and descriptions ---------- */
const NOUN = {
  offices: { en: 'Office Design & Fit-Out', pl: 'projekt i fit-out biura', es: 'diseño y reforma de oficinas' },
  residential: { en: 'Residential Interior Design', pl: 'projekt wnętrz', es: 'interiorismo residencial' },
  retail: { en: 'Retail & Hospitality Fit-Out', pl: 'projekt i wykończenie lokalu', es: 'diseño de local comercial' },
};
const SECTOR_SEO = {
  offices: {
    title: { en: 'Office Design & Fit-Out Projects', pl: 'Projektowanie i fit-out biur – realizacje', es: 'Diseño y reforma de oficinas – proyectos' },
  },
  residential: {
    title: { en: 'Residential Architecture & Interior Design', pl: 'Projektowanie wnętrz apartamentów i domów', es: 'Arquitectura residencial e interiorismo' },
  },
  retail: {
    title: { en: 'Retail, Restaurant & Showroom Fit-Out', pl: 'Wykończenie lokali handlowych i restauracji', es: 'Diseño de locales comerciales y restaurantes' },
  },
};
const STATIC = {
  'index.html': {
    url: '', image: 'assets/hero.webp', type: 'home',
    title: {
      en: `Office Design & Build, Fit-Out and Interior Architecture | ${BRAND}`,
      pl: `Projektowanie i wykończenie biur pod klucz, Design & Build | ${BRAND}`,
      es: `Diseño y reforma de oficinas llave en mano, Design & Build | ${BRAND}`,
    },
    description: {
      en: 'BEPLAN360 Design + Build: architecture, office interior design, turnkey fit-out and general contracting. Offices in Warsaw and Valencia, projects across EMEA.',
      pl: 'BEPLAN360 Design + Build: architektura, projektowanie wnętrz biurowych, fit-out biur pod klucz i generalne wykonawstwo. Biura w Warszawie i Walencji.',
      es: 'BEPLAN360: arquitectura, diseño de oficinas, interiorismo corporativo y reformas integrales llave en mano. Oficinas en Valencia y Varsovia, proyectos en EMEA.',
    },
  },
  'offer.html': {
    url: 'offer.html', image: 'assets/hero.webp', type: 'services',
    title: {
      en: `Services: Interior Design, Design & Build, General Contracting | ${BRAND}`,
      pl: `Usługi: projektowanie wnętrz, Design & Build, generalne wykonawstwo | ${BRAND}`,
      es: `Servicios: interiorismo, diseño y construcción, ejecución de obras | ${BRAND}`,
    },
    description: {
      en: 'Architecture and interior design, Design & Build, general contracting and construction project management for offices, residences and retail spaces.',
      pl: 'Architektura i projektowanie wnętrz, Design & Build, generalne wykonawstwo i zarządzanie projektami budowlanymi dla biur, mieszkań i lokali handlowych.',
      es: 'Arquitectura e interiorismo, diseño y construcción llave en mano, ejecución de obras y gestión de proyectos para oficinas, viviendas y locales comerciales.',
    },
  },
  'projects.html': {
    url: 'projects.html', image: 'assets/work/glovo-headquarters-warsaw.webp', type: 'hub',
    title: {
      en: `Projects: Offices, Residential and Retail Interiors | ${BRAND}`,
      pl: `Realizacje: biura, mieszkania i lokale handlowe | ${BRAND}`,
      es: `Proyectos: oficinas, viviendas y locales comerciales | ${BRAND}`,
    },
    description: {
      en: `${projects.length} BEPLAN360 projects: office fit-outs and headquarters, residential interiors, restaurants, showrooms and retail spaces in Europe, the Middle East and Africa.`,
      pl: `${projects.length} realizacji BEPLAN360: fit-out biur i siedzib firm, wnętrza mieszkalne, restauracje, showroomy i lokale handlowe w Europie, na Bliskim Wschodzie i w Afryce.`,
      es: `${projects.length} proyectos de BEPLAN360: oficinas y sedes corporativas, interiorismo residencial, restaurantes, showrooms y locales comerciales en Europa, Oriente Medio y África.`,
    },
  },
  'contact.html': {
    url: 'contact.html', image: 'assets/hero.webp', type: 'contact',
    title: { en: `Contact – ${BRAND} Warsaw and Valencia`, pl: `Kontakt – ${BRAND} Warszawa i Walencja`, es: `Contacto – ${BRAND} Valencia y Varsovia` },
    description: {
      en: 'Contact BEPLAN360 Design + Build in Warsaw and Valencia about your office fit-out, interior design, refurbishment or Design & Build project.',
      pl: 'Skontaktuj się z BEPLAN360 Design + Build w Warszawie lub Walencji w sprawie fit-outu biura, projektu wnętrz, remontu lub realizacji Design & Build.',
      es: 'Contacta con BEPLAN360 Design + Build en Valencia o Varsovia para tu proyecto de diseño de oficinas, interiorismo, reforma o llave en mano.',
    },
  },
  'privacy.html': {
    url: 'privacy.html', image: 'assets/hero.webp', type: 'legal',
    title: { en: `Privacy policy | ${BRAND}`, pl: `Polityka prywatności | ${BRAND}`, es: `Política de privacidad | ${BRAND}` },
    description: {
      en: 'How BEPLAN360 Design + Build handles personal data sent through this website.',
      pl: 'Jak BEPLAN360 Design + Build przetwarza dane osobowe przesłane przez tę stronę.',
      es: 'Cómo trata BEPLAN360 Design + Build los datos personales enviados a través de esta web.',
    },
  },
};

/* ---------- structured data ---------- */
const ORG_ID = `${SITE}#organization`;
const organization = {
  '@type': ['Organization', 'GeneralContractor'],
  '@id': ORG_ID,
  name: 'BEPLAN360 Design + Build',
  alternateName: ['BEPLAN360', 'BEPLAN Design + Build'],
  url: SITE,
  logo: `${SITE}assets/favicon-512.png`,
  image: `${SITE}assets/hero.webp`,
  description: 'Design & Build company: architecture, interior design, turnkey office fit-out, general contracting and project management for offices, residential and retail spaces in Europe, the Middle East and Africa.',
  email: 'i.molnar@beplan360.com',
  telephone: '+34 618 567 136',
  address: { '@type': 'PostalAddress', streetAddress: 'Av. Francia 47', addressLocality: 'Valencia', addressCountry: 'ES' },
  areaServed: ['Spain', 'Poland', 'Europe', 'Middle East', 'Africa'],
  knowsAbout: ['Office fit-out', 'Design and build', 'Interior design', 'Architecture', 'General contracting', 'Construction project management', 'Office refurbishment', 'Retail fit-out', 'Residential interior design'],
  department: [
    {
      '@type': 'GeneralContractor', name: 'BEPLAN360 Design + Build – Warsaw', telephone: '+48 666 244 516', email: 'i.molnar@beplan.pl',
      address: { '@type': 'PostalAddress', streetAddress: 'ul. Wschodnia 5', postalCode: '05-090', addressLocality: 'Raszyn', addressRegion: 'Mazowieckie', addressCountry: 'PL' },
    },
    {
      '@type': 'GeneralContractor', name: 'BEPLAN360 Design + Build – Valencia', telephone: '+34 618 567 136', email: 'i.molnar@beplan360.com',
      address: { '@type': 'PostalAddress', streetAddress: 'Av. Francia 47', addressLocality: 'Valencia', addressCountry: 'ES' },
    },
  ],
};
const orgRef = { '@id': ORG_ID };
const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + url })),
});
const SERVICES = [
  ['Architecture & Interior Design', 'Office interior design, workplace architecture and space planning.'],
  ['Design & Build', 'Turnkey office fit-out: design and construction delivered by one team.'],
  ['General Contracting', 'Fit-out and commercial refurbishment delivered as general contractor.'],
  ['Project Management', 'Construction project management, coordination and site supervision.'],
];
function jsonLd(page) {
  const graph = [];
  if (page.type === 'home') graph.push(organization, { '@type': 'WebSite', '@id': `${SITE}#website`, url: SITE, name: BRAND, inLanguage: LANGS, publisher: orgRef });
  if (page.type === 'contact') graph.push(organization, { '@type': 'ContactPage', url: SITE + page.url, about: orgRef });
  if (page.type === 'services') {
    graph.push(...SERVICES.map(([name, description]) => ({ '@type': 'Service', name, description, serviceType: name, provider: orgRef, areaServed: ['Spain', 'Poland', 'EMEA'] })));
    graph.push(crumbs([['Home', ''], ['Services', page.url]]));
  }
  if (page.type === 'hub') graph.push({ '@type': 'CollectionPage', url: SITE + page.url, name: 'Projects', publisher: orgRef }, crumbs([['Home', ''], ['Projects', page.url]]));
  if (page.type === 'sector') {
    graph.push({
      '@type': 'CollectionPage', url: SITE + page.url, name: page.title.en, publisher: orgRef,
      mainEntity: { '@type': 'ItemList', itemListElement: page.items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}projects/${p.page}.html`, name: p.name })) },
    }, crumbs([['Home', ''], ['Projects', 'projects.html'], [sectorTitle(page.sector, 'en'), page.url]]));
  }
  if (page.type === 'project') {
    const p = page.project;
    graph.push({
      '@type': 'CreativeWork', '@id': `${SITE + page.url}#project`, url: SITE + page.url, name: p.name,
      headline: `${p.name}, ${p.place}`, description: page.description.en, image: SITE + p.image.split('?')[0],
      genre: NOUN[p.sector].en, creator: orgRef, publisher: orgRef, inLanguage: LANGS,
      locationCreated: { '@type': 'Place', name: p.place, address: p.place },
      ...(p.area ? { size: localArea(p.area, 'en') } : {}),
    }, crumbs([['Home', ''], ['Projects', 'projects.html'], [sectorTitle(p.sector, 'en'), `projects/${p.sector}.html`], [p.name, page.url]]));
  }
  if (!graph.length) return '';
  return `\n  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
}

/* ---------- <head> block ---------- */
function headBlock(page, { robots } = {}) {
  const url = SITE + page.url;
  const alt = (l) => (l === BASE_LANG ? url : `${url}?lang=${l}`);
  const data = (o) => LANGS.map((l) => `data-${l}="${esc(o[l])}"`).join(' ');
  const image = SITE + page.image.split('?')[0];
  return `<!-- seo:start (written by tools/build-seo.js) -->
  <title ${data(page.title)}>${esc(page.title.en)}</title>
  <meta name="description" content="${esc(page.description.en)}" ${data(page.description)}>${robots ? `\n  <meta name="robots" content="${robots}">` : ''}
  <link rel="canonical" href="${url}">
${LANGS.map((l) => `  <link rel="alternate" hreflang="${l}" href="${alt(l)}">`).join('\n')}
  <link rel="alternate" hreflang="x-default" href="${url}">
  <link rel="icon" type="image/png" sizes="48x48" href="assets/favicon-48.png">
  <link rel="icon" type="image/png" sizes="512x512" href="assets/favicon-512.png">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <meta property="og:type" content="${page.type === 'project' ? 'article' : 'website'}">
  <meta property="og:site_name" content="BEPLAN360 Design + Build">
  <meta property="og:title" content="${esc(page.title.en)}">
  <meta property="og:description" content="${esc(page.description.en)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${image}">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="pl_PL">
  <meta property="og:locale:alternate" content="es_ES">
  <meta name="twitter:card" content="summary_large_image">${robots && robots.startsWith('noindex') ? '' : jsonLd(page)}
  <!-- seo:end -->`;
}
function setHead(html, block) {
  if (html.includes('<!-- seo:start')) return html.replace(/<!-- seo:start[\s\S]*?<!-- seo:end -->/, block);
  html = html.replace(/\s*<meta name="description"[^>]*>/, '').replace(/\s*<title>[\s\S]*?<\/title>/, '');
  return html.replace(/(<meta name="theme-color"[^>]*>)/, `$1\n  ${block}`);
}

/* ---------- links: old query URLs → static pages ---------- */
function relink(html) {
  return html
    .replace(/project\.html\?p=([a-z0-9-]+)/g, (_, s) => `projects/${pageOf[s] || s}.html`)
    .replace(/sector\.html\?s=(offices|residential|retail)/g, 'projects/$1.html');
}

/* ---------- project + sector pages ---------- */
const pad = (n) => String(n).padStart(2, '0');
const placeTag = (p) => `<span data-place="${esc(p.place)}">${esc(p.place)}</span>`;
const areaTag = (p) => (p.area ? `<span data-area="${p.area}">${localArea(p.area, 'en')}</span>` : '');
const fill = (html, id, inner) => {
  const re = new RegExp(`(<([a-z0-9]+)\\b[^>]*\\bid="${id}"[^>]*>)([\\s\\S]*?)(</\\2>)`);
  if (!re.test(html)) throw new Error(`no #${id}`);
  return html.replace(re, (_, open, tag, old, close) => `${open}${inner}${close}`);
};
const setAttr = (html, id, attr, value) => html.replace(new RegExp(`(<[^>]*\\bid="${id}"[^>]*?)\\s${attr}="[^"]*"`), `$1 ${attr}="${esc(value)}"`);
function asSubpage(html, file, bodyAttrs) {
  return html
    .replace(/(<meta charset="utf-8">)/, '$1\n  <base href="../">')
    .replace(/href="#(main|top)"/g, `href="${file}#$1"`)
    .replace(/<body class="work-page">/, `<body class="work-page" data-prebuilt ${bodyAttrs}>`);
}

function projectDescription(p, lang) {
  const blocks = details[p.slug]?.blocks || [];
  const first = blocks.find((b) => b.type === 'p');
  const text = first ? ((lang !== 'en' && first[lang]) || first.text) : '';
  return clip(text || `${p.name}, ${localPlace(p.place, lang)}. ${NOUN[p.sector][lang]}.`);
}

const projectTpl = applyTexts(read('project.html'));
const sectorTpl = applyTexts(read('sector.html'));
const thumb = (p) => p.thumb || `assets/work/thumbs/${p.slug}.webp?v=2`;
const written = [];

for (const p of projects) {
  const d = details[p.slug] || { blocks: [], photos: 0 };
  const file = `projects/${p.page}.html`;
  const sk = p.sector;
  const title = Object.fromEntries(LANGS.map((l) => [l, `${p.name}, ${localPlace(p.place, l).split(',')[0]} – ${l === 'en' ? NOUN[sk].en : NOUN[sk][l][0].toUpperCase() + NOUN[sk][l].slice(1)} | ${BRAND}`]));
  const page = { url: file, image: p.image, type: 'project', project: p, title, description: Object.fromEntries(LANGS.map((l) => [l, projectDescription(p, l)])) };

  let h = asSubpage(projectTpl, file, `data-slug="${p.slug}"`);
  h = setHead(h, headBlock(page));
  h = setAttr(h, 'pj-cover', 'src', p.image);
  h = setAttr(h, 'pj-cover', 'alt', `${p.name}, ${p.place}`);
  h = setAttr(h, 'pj-back', 'href', `projects/${sk}.html`);
  h = h.replace('<span id="pj-sector"></span>', `<span id="pj-sector" data-i18n="sector.${sk}.title">${sectors[sk].title}</span>`);
  h = fill(h, 'pj-name', esc(p.name));
  h = fill(h, 'pj-tags', placeTag(p) + areaTag(p));
  h = fill(h, 'pj-facts', `
      <div><dt data-i18n="work.sector">Sector</dt><dd><a href="projects/${sk}.html" data-i18n="sector.${sk}.title">${sectors[sk].title}</a></dd></div>
      <div><dt data-i18n="work.location">Location</dt><dd>${placeTag(p)}</dd></div>
      ${p.area ? `<div><dt data-i18n="work.area">Area</dt><dd>${areaTag(p)}</dd></div>` : ''}`);
  let body = '';
  let inList = false;
  d.blocks.forEach((b, i) => {
    const tx = `data-tx="${p.slug}|${i}"`;
    if (b.type === 'li') { if (!inList) { body += '<ul>'; inList = true; } body += `<li ${tx}>${b.text}</li>`; return; }
    if (inList) { body += '</ul>'; inList = false; }
    body += b.type === 'h' ? `<h3 ${tx}>${b.text}</h3>` : `<p ${tx}>${b.text}</p>`;
  });
  if (inList) body += '</ul>';
  h = fill(h, 'pj-body', body).replace('id="pj-body"', 'id="pj-body" lang="en"');
  const r = ratios[p.slug] || [];
  // photos arranged in the admin panel are listed one by one, the others are numbered files
  const photos = d.gallery ? d.gallery.map(([src, ar], i) => ({ src, ar, n: i + 1 })) : Array.from({ length: d.photos }, (_, i) => ({ src: `assets/work/${p.slug}/${i + 1}.webp${d.photosVersion ? `?v=${d.photosVersion}` : ''}`, ar: r[i] || 1.5, n: i + 1 }));
  let g = '';
  for (let i = 0, row = 0; i < photos.length; row++) {
    const target = row % 2 === 0 ? 1.4 : 2.6;
    const group = [];
    let sum = 0;
    while (i < photos.length && group.length < 3 && (sum < target || group.length === 0)) { group.push(photos[i]); sum += photos[i].ar; i += 1; }
    g += `<div class="pj-row pj-jrow" style="--sum:${sum.toFixed(3)}">${group.map((ph) => `<figure class="pj-photo" data-reveal style="flex:${ph.ar} 1 0;aspect-ratio:${ph.ar}"><img src="${ph.src}" alt="${esc(`${p.name}, ${p.place} – photo ${ph.n}`)}" loading="lazy" decoding="async"></figure>`).join('')}</div>`;
  }
  h = fill(h, 'pj-gallery', g);
  const same = projects.filter((x) => x.sector === sk);
  const at = same.findIndex((x) => x.slug === p.slug);
  const prev = same[(at - 1 + same.length) % same.length];
  const next = same[(at + 1) % same.length];
  const navItem = (x, cls, label, text) => `<a class="pj-nav-item ${cls}" href="projects/${x.page}.html">
        <img src="${thumb(x)}" alt="" loading="lazy" decoding="async">
        <span class="pj-nav-label" data-i18n="${label}">${text}</span>
        <span class="pj-nav-name">${esc(x.name)}</span>
      </a>`;
  h = fill(h, 'pj-nav', navItem(prev, 'is-prev', 'work.prev', 'Previous project') + navItem(next, 'is-next', 'work.next', 'Next project'));
  write(file, relink(h));
  written.push(page);
}

for (const sk of Object.keys(sectors)) {
  const list = projects.filter((p) => p.sector === sk);
  const file = `projects/${sk}.html`;
  const title = Object.fromEntries(LANGS.map((l) => [l, `${SECTOR_SEO[sk].title[l]} | ${BRAND}`]));
  const description = Object.fromEntries(LANGS.map((l) => [l, clip(l === 'en' ? sectors[sk].text : copy[l][`sector.${sk}.text`])]));
  const page = { url: file, image: `assets/sectors/${sk}.webp`, type: 'sector', sector: sk, items: list, title, description };
  let h = asSubpage(sectorTpl, file, `data-sector="${sk}"`);
  h = setHead(h, headBlock(page));
  h = h.replace('<h1 class="statement" id="sector-title"></h1>', `<h1 class="statement" id="sector-title" data-i18n="sector.${sk}.title">${sectors[sk].title}</h1>`)
    .replace('<p class="section-description" id="sector-text"></p>', `<p class="section-description" id="sector-text" data-i18n="sector.${sk}.text">${sectors[sk].text}</p>`)
    .replace('<b id="sector-count"></b>', `<b id="sector-count">${list.length}</b>`);
  h = h.replace('<div class="frames" id="frames"></div>', `<div class="wk-grid" id="frames">${list.map((p, i) => `
      <a class="wk" href="projects/${p.page}.html">
        <img class="wk-photo" src="${p.image}" alt="${esc(`${p.name}, ${p.place}`)}" ${i < 6 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">
        <span class="wk-no">${pad(i + 1)}</span>
        <span class="wk-meta">${placeTag(p)}${areaTag(p)}</span>
        <span class="wk-name">${esc(p.name)}</span>
        <span class="wk-arrow" aria-hidden="true"></span>
      </a>`).join('')}</div>`);
  h = fill(h, 'more-links', Object.keys(sectors).filter((k) => k !== sk).map((k) => `<a class="more-link" href="projects/${k}.html"><span data-i18n="sector.${k}.title">${sectors[k].title}</span><b>${projects.filter((p) => p.sector === k).length}</b><span class="more-arrow" aria-hidden="true"></span></a>`).join(''));
  write(file, relink(h));
  written.push(page);
}

/* ---------- static pages ---------- */
const known = new Set([...projects.map((p) => p.page), ...Object.keys(sectors)]);
const cityOf = (place) => { const parts = place.split(/,\s*/); return parts.find((x) => places.pl[x] || places.es[x]) || parts[parts.length - 1]; };
const l10n = (f) => `<span data-l10n ${LANGS.map((l) => `data-${l}="${esc(f(l))}"`).join(' ')}>${esc(f('en'))}</span>`;
function homeTiles() {
  const list = site.featured.map((s) => projects.find((p) => p.slug === s)).filter(Boolean);
  const tile = (p) => `        <a class="project" href="projects/${p.page}.html">
          <img class="project-photo" src="${p.image}" alt="" width="960" height="640" loading="lazy" decoding="async">
          <span class="project-meta">${l10n((l) => localPlace(cityOf(p.place), l))}${p.area ? l10n((l) => localArea(p.area, l)) : ''}</span>
          ${site.brands[p.slug] || `<span class="project-brand"><span>${esc(p.name)}</span></span>`}
          <span class="project-arrow" aria-hidden="true"></span>
          <span class="project-frame" aria-hidden="true"></span>
        </a>`;
  let out = '';
  for (let i = 0; i < list.length; i += 3) out += `\n        <div class="project-band">\n${list.slice(i, i + 3).map(tile).join('\n')}\n        </div>`;
  return out;
}
// Films of the opening banner and the client logos (admin panel, tab "Home page")
const mediaFile = (f) => (/^assets\/[\w./-]+(\?v=\w+)?$/.test(f) ? f : '');
function homeFilms(h) {
  const films = site.films.filter((f) => mediaFile(f.src));
  if (!films.length) return h;
  const buttons = films.map((f, i) => `          <button type="button" data-src="${f.src}" data-mobile-src="${mediaFile(f.mobile) || f.src}" aria-label="${esc(f.name)}"><span class="reel-no">${pad(i + 1)}</span><span class="reel-name">${esc(f.name)}</span><i></i></button>`);
  h = h.replace(/(<nav class="hero-reel"[^>]*>)[\s\S]*?(\n        <\/nav>)/, (_, a, z) => `${a}\n${buttons.join('\n')}${z}`);
  const still = mediaFile(films[0].poster);
  if (!still) return h;
  return h.replace(/(<source media="\(max-width: 760px\)" srcset=")[^"]*/, (_, a) => a + (mediaFile(films[0].posterMobile) || still))
    .replace(/(<\/?source[^>]*>\s*<img src=")[^"]*/, (_, a) => a + still)
    .replace(/(<video class="hero-loop"[^>]*poster=")[^"]*/, (_, a) => a + still);
}
function homeLogos(h) {
  const items = site.logos.filter((l) => mediaFile(l.src));
  const list = items.map((l) => `          <li><img src="${l.src}" alt="${esc(l.name)}" width="${Number(l.w)}" height="${Number(l.h)}" style="--s:${Number(l.s)}" loading="lazy" decoding="async"></li>`);
  return h.replace(/<section class="clients"[^>]*>/, `<section class="clients" aria-labelledby="clients-title"${items.length ? '' : ' hidden'}>`)
    .replace(/<ul class="marquee-track"[^>]*>[\s\S]*?(\n\s*<\/ul>)/, (_, z) => `<ul class="marquee-track" style="--n:${Math.max(1, items.length)}">\n${list.join('\n')}${z}`);
}
function staticPage(file) {
  let h = applyTexts(read(file));
  if (file === 'index.html' && site.films) h = homeFilms(h);
  if (file === 'index.html' && site.logos) h = homeLogos(h);
  if (file === 'index.html') h = h.replace(/(<div class="project-grid project-mosaic">)[\s\S]*?(\n      <\/div>\n      <div class="hero-actions projects-cta">)/, (_, a, z) => a + homeTiles() + z);
  // number of projects per sector: always listed as offices, residential, retail
  let n = 0;
  h = h.replace(/(-count"><b>)\d+(<\/b>)/g, (_, a, z) => { const k = Object.keys(sectors)[n++ % 3]; return a + projects.filter((p) => p.sector === k).length + z; });
  // a link to a project that no longer exists goes to the list of projects
  return h.replace(/href="projects\/([a-z0-9-]+)\.html"/g, (m, p) => (known.has(p) ? m : 'href="projects.html"'));
}
for (const [file, page] of Object.entries(STATIC)) {
  write(file, relink(setHead(staticPage(file), headBlock(page))));
  written.unshift(page);
}
// the old query-string pages only forward to the static ones
for (const [file, page] of [['project.html', { url: 'project.html' }], ['sector.html', { url: 'sector.html' }]]) {
  const t = { en: `Projects | ${BRAND}`, pl: `Realizacje | ${BRAND}`, es: `Proyectos | ${BRAND}` };
  write(file, setHead(read(file), headBlock({ ...page, image: 'assets/hero.webp', type: 'legacy', title: t, description: STATIC['projects.html'].description }, { robots: 'noindex, follow' })));
}
for (const f of ['main.js', 'offer.js', 'globe.js']) if (fs.existsSync(path.join(ROOT, f))) { const s = read(f); const n = relink(s); if (n !== s) write(f, n); }

/* ---------- sitemap, robots, llms ---------- */
const today = new Date().toISOString().slice(0, 10);
const order = ['', 'offer.html', 'projects.html', 'contact.html'];
const sitemapPages = written.filter((p) => p.type !== 'legal').sort((a, b) => (order.indexOf(a.url) + 1 || 99) - (order.indexOf(b.url) + 1 || 99));
const alts = (u) => LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${esc(l === BASE_LANG ? u : `${u}?lang=${l}`)}"/>`).join('\n') + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${esc(u)}"/>`;
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${sitemapPages.flatMap((p) => LANGS.map((l) => {
    const u = SITE + p.url;
    return `  <url>\n    <loc>${esc(l === BASE_LANG ? u : `${u}?lang=${l}`)}</loc>\n    <lastmod>${today}</lastmod>\n${alts(u)}\n  </url>`;
  })).join('\n')}
</urlset>
`);

write('robots.txt', `# BEPLAN360 Design + Build
User-agent: *
Allow: /

# Search and AI assistants are welcome to read and cite this site.
User-agent: Googlebot
User-agent: Bingbot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: GPTBot
User-agent: PerplexityBot
User-agent: ClaudeBot
User-agent: Claude-SearchBot
User-agent: Google-Extended
Allow: /

Sitemap: ${SITE}sitemap.xml
`);

const line = (p) => `- [${p.name}](${SITE}projects/${p.page}.html): ${sectorTitle(p.sector, 'en')}, ${p.place}${p.area ? `, ${localArea(p.area, 'en')}` : ''}`;
write('llms.txt', `# BEPLAN360 Design + Build

> BEPLAN360 Design + Build is a Design & Build company with offices in Warsaw (Poland) and Valencia (Spain). It provides architecture and interior design, turnkey office fit-out (Design & Build), general contracting and construction project management for offices and workplaces, residential projects, and retail, restaurant and commercial spaces. It has delivered ${projects.length} projects for clients such as ZEISS, Glovo, Groupon, ByteDance, PZU, Lilly, Bacardi, Transporeon and Mercedes-Benz in Europe, the Middle East and Africa.

The website is available in ${LANGS.map((l) => ({ en: 'English', pl: 'Polish', es: 'Spanish' })[l] + (l === BASE_LANG ? '' : ` (?lang=${l})`)).join(', ')}.

## Services

- Architecture & Interior Design: office interior design, workplace architecture, space planning.
- Design & Build: one team designs and builds; turnkey office fit-out ("biura pod klucz", "oficinas llave en mano").
- General Contracting: fit-out and commercial refurbishment as general contractor ("generalne wykonawstwo", "ejecución de obras").
- Project Management: construction project management, coordination and site supervision.

## Contact

- Warsaw: ul. Wschodnia 5, 05-090 Raszyn, Poland. +48 666 244 516, i.molnar@beplan.pl
- Valencia: Av. Francia 47, Valencia, Spain. +34 618 567 136, i.molnar@beplan360.com

## Pages

- [Home](${SITE})
- [Services](${SITE}offer.html)
- [All projects](${SITE}projects.html)
- [Contact](${SITE}contact.html)

${Object.keys(sectors).map((k) => `## ${sectorTitle(k, 'en')} projects\n\n- [All ${sectorTitle(k, 'en').toLowerCase()} projects](${SITE}projects/${k}.html)\n${projects.filter((p) => p.sector === k).map(line).join('\n')}`).join('\n\n')}
`);

console.log(`built ${written.length} pages, sitemap with ${sitemapPages.length * LANGS.length} URLs`);

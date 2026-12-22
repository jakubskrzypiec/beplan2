// Old WordPress addresses of beplan.pl -> new pages. Writes the block between the "old addresses" markers
// in both beplan.pl .htaccess files. Run: node tools/deploy/build-old-urls.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');

// new page: old /projects/<slug>/ names
const MAP = {
  'projects/amundi-offices-business-garden': ['amundi'],
  'projects/balmes-business-center-barcelona': ['bbc'],
  'projects/bd-promotors-barcelona': ['bd-promotors-offices-barcelona'],
  'projects/bloober-offices-warsaw': ['bloober-offices'],
  'projects/bouygues-immobilier-main-offices-ibc': ['bouygues-immobilier-main-offices'],
  'projects/bytedance-offices-grzybowska-60': ['tik-tok-bytedance-offices'],
  'projects/zeiss-meditec-s-a-s-paris': ['carl-zeiss-headquarters', 'carl-zeiss-offices'],
  'projects/zeiss-vision-offices-lisbon': ['carl-zeiss-headquarters-lisbon'],
  'projects/zeiss-offices-and-quality-excellence-center-warsaw': ['carl-zeiss-warsaw'],
  'projects/zeiss-shared-services-poznan': ['carl-zeiss'],
  'projects/chep-polska-headquarters-mokotow-business-center': ['chep-polska-main-headquarters'],
  'projects/eiffage-poland-warsaw': ['eiffage-polska-main-headquarters'],
  'projects/lilly-laboratories-business-garden': ['elli-lilly-main-offices'],
  'projects/ey-reception-area-rondo-1': ['ernst-young'],
  'projects/groupon-offices-atlas-tower': ['groupon-headquarters-6th-floor', 'groupon-headquarters-7th-floor', 'groupon-headquarters-8th-floor'],
  'projects/hogl-shoes-designer-outlet': ['hoegl-shoe-fashion'],
  'projects/residence-konstancin': ['house-n'],
  'projects/idg-offices-business-garden': ['idg-poland-sa-main-offices'],
  'projects/iradier-house-barcelona': ['iradier-house'],
  'projects/iwg-coworking-valencia': ['iwg-coworking'],
  'projects/residential-development-gorzow-wielkopolski': ['kolorowe-osiedle'],
  'projects/mbank-light-branch-lodz': ['mbank-lb'],
  'projects/mbank-mco-park-business-teofilow': ['mbank-mco'],
  'projects/mbank-senatorska-warsaw': ['mbank-senatorska'],
  'projects/mercedes-benz-flagship-store-barcelona': ['mercedes-benz'],
  'projects/nespresso-headquarters-ubc': ['nespresso-main-offices'],
  'projects/nestle-retail-learning-center-ubc': ['nestle-retail-learning-center'],
  'projects/penthouse-paseo-de-gracia-barcelona': ['penthouse-passeig-de-gracia'],
  'projects/pzu-offices-quattro-forum': ['pzu'],
  'projects/residence-of-the-ambassador-of-indonesia-warsaw': ['residence-of-the-ambassador-of-the-republic-of-indonesia'],
  'projects/restaurant-museu-olimpic-barcelona': ['restaurant-museu-olympic'],
  'projects/restaurant-romeo-and-juliet-barcelona': ['restaurant-romeo-juliet'],
  'projects/sttas-headquarters-business-garden': ['sttas-europe-main-offices'],
  'projects/t-mobile-offices-warsaw': ['t-mobile'],
  'projects/transporeon-headquarters-porto-office': ['transporeon-poland'],
  'projects/trinity-park-reception-area-warsaw': ['trinity-park-main-reception-area'],
  'projects/restaurant-tuset-barcelona': ['tuset'],
  'projects/unicredit-offices-business-garden': ['unicredit-main-headquarters'],
  'projects/restaurant-vinyarroel-barcelona': ['vinyarroel'],
  'projects/wework-bacardi-warsaw': ['wework-bacardi'],
  'projects/zlota-44-floor-46-warsaw': ['zlota-44-level-46'],
  'projects/zlota-44-floor-42-warsaw': ['zlota-44-residential-building'],
  // no page of their own on the new site: the matching sector
  'projects/offices': ['lawyers-office', 'olly-offices', 'pbt'],
  'projects/residential': ['apartment-1', 'apartment-2', 'house-c', 'residential-apartments'],
  'projects/retail': ['embassy-coffee', 'restaurant-in-madrid'],
};
// slugs that stayed the same only gained .html
for (const f of fs.readdirSync(path.join(root, 'projects'))) {
  const s = f.replace(/\.html$/, ''), key = 'projects/' + s;
  if (f.endsWith('.html')) (MAP[key] = MAP[key] || []).push(s);
}

function block(base, pl, en) {
  const out = [];
  const add = (from, to) => {
    out.push(`RewriteRule ^pl/${from}/?$ ${base}${to}?${pl} [R=301,L,NE]`);
    out.push(`RewriteRule ^${from}/?$ ${base}${to}?${en} [R=301,L,NE]`);
  };
  // old language switch: /projects/x/?lang=pl
  out.push('RewriteCond %{QUERY_STRING} (^|&)lang=pl(&|$)', `RewriteRule ^((projects/[^./]+|privacy-policy)/?)$ https://beplan.pl/pl/$1? [R=301,L]`);
  out.push('RewriteCond %{QUERY_STRING} (^|&)lang=en(&|$)', `RewriteRule ^pl/((projects/[^./]+|privacy-policy)/?)$ https://beplan.pl/$1? [R=301,L]`);
  for (const [to, from] of Object.entries(MAP)) {
    if (!fs.existsSync(path.join(root, to + '.html'))) throw new Error('no page ' + to);
    add(`projects/(?:${from.join('|')})`, to + '.html');
  }
  add('projects/[^./]+', 'projects.html');
  add('projects', 'projects.html');
  add('privacy-policy', 'privacy.html');
  out.push(`RewriteRule ^pl(/.*)?$ ${base}?${pl} [R=301,L,NE]`);
  return out.join('\n');
}

const write = (file, text) => {
  const p = path.join(__dirname, file), s = fs.readFileSync(p, 'utf8');
  const re = /(# >>> old addresses[^\n]*\n)[\s\S]*?(# <<< old addresses)/;
  if (!re.test(s)) throw new Error('markers missing in ' + file);
  fs.writeFileSync(p, s.replace(re, (m, a, b) => a + text + '\n' + b));
};
write('beplan-pl.htaccess', block('https://beplan.pl/', '', 'lang=en'));
const utm = '&utm_source=beplan.pl&utm_medium=redirect';
write('beplan-pl-redirect.htaccess', block('https://www.beplan360.com/', 'lang=pl' + utm, 'lang=en' + utm));
console.log('ok', Object.values(MAP).flat().length, 'old project addresses');

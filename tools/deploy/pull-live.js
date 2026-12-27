// Run before changing or deploying anything: node tools/deploy/pull-live.js
// Takes over what was edited in the admin panel (texts, projects, photos) so a deploy never overwrites it.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../..');
const LIVE = process.env.LIVE_URL || 'https://www.beplan360.com/';
const get = async (f) => {
  const r = await fetch(`${LIVE + f}${f.includes('?') ? '&' : '?'}pull=${Date.now()}`);
  if (!r.ok) throw new Error(`${r.status} ${f}`);
  return Buffer.from(await r.arrayBuffer());
};
(async () => {
  const files = await Promise.all(['projects-data.js', 'project-details.js', 'photo-ratios.js', 'content.js'].map(async (f) => [f, await get(f)]));
  for (const [f, data] of files) { if (!data.toString().includes('window.BEPLAN_')) throw new Error(`unexpected content in ${f}`); }
  for (const [f, data] of files) fs.writeFileSync(path.join(ROOT, f), data);
  const photos = [...new Set(files.flatMap(([, data]) => data.toString().match(/assets\/(?:work|films|logos)\/[\w./-]+\.(?:webp|mp4)/g) || []))].filter((f) => !fs.existsSync(path.join(ROOT, f)));
  for (const f of photos) { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), await get(f)); }
  console.log(`content taken from ${LIVE}, ${photos.length} new photos`);
  execFileSync(process.execPath, [path.join(ROOT, 'tools/build-seo.js')], { stdio: 'inherit' });
})();

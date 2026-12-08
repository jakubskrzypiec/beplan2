// Home: a pinned world globe. As the list on the right moves through the kinds of spaces BEPLAN builds,
// the globe turns to the city of each project and marks it.
import { feature, geoDistance, geoOrthographic, geoPath, mesh, world } from './assets/globe-geometry.js';

const section = document.querySelector('.world');
const canvas = section?.querySelector('.world-canvas');
const context = canvas?.getContext('2d');
if (section && context) run();

function run() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const countries = world.objects.countries;
  const projectCountries = new Set(['616', '724', '250', '620', '705', '784', '710', '792', '688']);
  const highlighted = {
    type: 'FeatureCollection',
    features: feature(world, countries).features.filter((country) => projectCountries.has(String(country.id))),
  };
  const land = feature(world, world.objects.land);
  const borders = mesh(world, countries, (a, b) => a !== b);
  const graticule = { type: 'MultiLineString', coordinates: [] };
  for (let lon = -180; lon < 180; lon += 15) graticule.coordinates.push(Array.from({ length: 61 }, (_, k) => [lon, -90 + k * 3]));
  for (let lat = -75; lat <= 75; lat += 15) graticule.coordinates.push(Array.from({ length: 121 }, (_, k) => [-180 + k * 3, lat]));
  const projection = geoOrthographic().precision(0.5);
  const path = geoPath(projection, context);

  const items = [...section.querySelectorAll('.world-item')];
  const track = section.querySelector('.world-track');
  const counter = section.querySelector('.world-now');
  const places = items.map((item) => ({
    at: item.dataset.at.split(',').map(Number),
    label: item.querySelector('.world-city'),
  }));

  let width = 0;
  let height = 0;
  let frame = null;
  let last = null;
  let active = -1;
  const rot = [-places[0].at[0], -places[0].at[1] + 8];
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  function progress() {
    const travel = section.offsetHeight - window.innerHeight;
    return travel > 0 ? clamp(-section.getBoundingClientRect().top / travel) : 0;
  }

  function layout() {
    const compact = width < 900;
    const radius = compact ? Math.min(width * 0.46, height * 0.3) : Math.min(width * 0.5, height * 0.95);
    const cx = compact ? width * 0.5 : width * 0.24;
    const cy = compact ? height * 0.36 : height * 0.8;
    return { radius, cx, cy };
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const scale = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    setActive(true);
    draw(performance.now());
  }

  function setActive(force) {
    const k = Math.min(items.length - 1, Math.floor(progress() * items.length));
    if (k === active && !force) return;
    active = k;
    items.forEach((item, i) => {
      item.classList.toggle('is-on', i === k);
      item.classList.toggle('is-near', Math.abs(i - k) === 1);
    });
    const row = items[0].offsetHeight || 1;
    track.style.transform = `translateY(${-(k + 0.5) * row}px)`;
    if (counter) counter.textContent = String(k + 1).padStart(2, '0');
  }

  function draw(now) {
    if (!width || !height) return;
    const { radius, cx, cy } = layout();
    const target = places[active] || places[0];
    // Turn towards the active city (shortest way round), leave it a little above the centre.
    const goalLon = -target.at[0] - mouse.x * 10;
    const goalLat = -target.at[1] + 10 + mouse.y * 6;
    let dLon = goalLon - rot[0];
    dLon = ((dLon + 540) % 360) - 180;
    const ease = reduced.matches ? 1 : 0.06;
    rot[0] += dLon * ease;
    rot[1] += (goalLat - rot[1]) * ease;
    projection.scale(radius).translate([cx, cy]).rotate([rot[0], rot[1]]);

    context.clearRect(0, 0, width, height);

    // Halo and body
    const halo = context.createRadialGradient(cx, cy, radius * 0.95, cx, cy, radius * 1.28);
    halo.addColorStop(0, 'rgba(127,176,227,.10)');
    halo.addColorStop(1, 'rgba(127,176,227,0)');
    context.fillStyle = halo;
    context.beginPath();
    context.arc(cx, cy, radius * 1.28, 0, Math.PI * 2);
    context.fill();
    const body = context.createRadialGradient(cx - radius * 0.3, cy - radius * 0.45, radius * 0.1, cx, cy, radius);
    body.addColorStop(0, '#2c2d30');
    body.addColorStop(1, '#111112');
    context.fillStyle = body;
    context.beginPath();
    path({ type: 'Sphere' });
    context.fill();

    context.lineWidth = 0.6;
    context.beginPath(); path(graticule); context.strokeStyle = 'rgba(255,255,255,.05)'; context.stroke();
    context.beginPath(); path(land); context.fillStyle = 'rgba(255,255,255,.07)'; context.fill();
    context.lineWidth = 0.5;
    context.beginPath(); path(borders); context.strokeStyle = 'rgba(255,255,255,.13)'; context.stroke();
    context.beginPath(); path(land); context.strokeStyle = 'rgba(255,255,255,.18)'; context.stroke();
    context.beginPath(); path(highlighted); context.fillStyle = 'rgba(255,255,255,.16)'; context.fill();
    context.lineWidth = 0.8;
    context.strokeStyle = 'rgba(127,176,227,.45)'; context.stroke();
    context.lineWidth = 1;
    context.beginPath(); path({ type: 'Sphere' }); context.strokeStyle = 'rgba(255,255,255,.2)'; context.stroke();

    // Project cities: small dots; the active one pulses in blue with its name.
    const centre = [-rot[0], -rot[1]];
    context.font = '500 11px "Montserrat", Arial, sans-serif';
    context.textBaseline = 'middle';
    places.forEach((place, i) => {
      if (geoDistance(place.at, centre) > 1.5) return;
      const [x, y] = projection(place.at);
      if (i === active) {
        const pulse = (now / 1600) % 1;
        context.beginPath();
        context.arc(x, y, 4 + pulse * 22, 0, Math.PI * 2);
        context.strokeStyle = `rgba(127,176,227,${(1 - pulse) * 0.7})`;
        context.lineWidth = 1;
        context.stroke();
        context.beginPath();
        context.arc(x, y, 4, 0, Math.PI * 2);
        context.fillStyle = '#7fb0e3';
        context.shadowBlur = 14;
        context.shadowColor = '#4785c5';
        context.fill();
        context.shadowBlur = 0;
        const name = (place.label?.textContent || '').trim().toUpperCase().split('').join(String.fromCharCode(8202));
        context.beginPath();
        context.moveTo(x + 8, y);
        context.lineTo(x + 30, y);
        context.strokeStyle = 'rgba(127,176,227,.7)';
        context.stroke();
        context.fillStyle = '#fff';
        context.fillText(name, x + 36, y);
      } else {
        context.beginPath();
        context.arc(x, y, 2.2, 0, Math.PI * 2);
        context.fillStyle = 'rgba(255,255,255,.75)';
        context.fill();
      }
    });
  }

  function onScreen() {
    const rect = section.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  }
  function tick(now) {
    if (!onScreen()) { frame = null; last = null; return; }
    mouse.x += (mouse.tx - mouse.x) * 0.05;
    mouse.y += (mouse.ty - mouse.y) * 0.05;
    setActive(false);
    draw(now);
    last = now;
    frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame === null && onScreen()) frame = requestAnimationFrame(tick);
  }
  window.addEventListener('scroll', wake, { passive: true, capture: true });
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    mouse.tx = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.ty = (event.clientY / window.innerHeight) * 2 - 1;
    wake();
  }, { passive: true });
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('beplan:language', () => { setActive(true); draw(performance.now()); });
  document.fonts?.ready.then(() => draw(performance.now()));
  resize();
  wake();
}

// Offer finale: a spinning globe that the scroll flies into, then pulls far away from into the stars.
import { feature, geoDistance, geoOrthographic, geoPath, mesh, world } from './assets/globe-geometry.js';

const section = document.querySelector('.offer-space');
const canvas = section?.querySelector('.space-canvas');
const context = canvas?.getContext('2d');
if (section && context) run();

function run() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const countries = world.objects.countries;
  const projectCountries = new Set(['616', '724', '250', '620', '705', '784', '710']);
  const highlighted = {
    type: 'FeatureCollection',
    features: feature(world, countries).features.filter((country) => projectCountries.has(String(country.id))),
  };
  const land = feature(world, world.objects.land);
  const borders = mesh(world, countries, (a, b) => a !== b);
  const projection = geoOrthographic().precision(0.6);
  const path = geoPath(projection, context);
  const cityItems = [...section.querySelectorAll('.space-cities li')];
  const cities = cityItems.map((item) => ({ item, name: item.textContent.trim(), at: item.dataset.at.split(',').map(Number), side: item.dataset.side }));

  // A fixed star field, positions relative to the centre of the screen.
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stars = Array.from({ length: 340 }, () => ({
    x: random() * 2.4 - 1.2,
    y: random() * 2.4 - 1.2,
    size: 0.35 + random() * random() * 1.5,
    phase: random() * Math.PI * 2,
    base: 0.25 + random() * 0.75,
  }));
  // A faint galactic band that shows up once we are far out.
  const band = Array.from({ length: 900 }, () => {
    const along = random() * 2.6 - 1.3;
    const spread = (random() + random() + random() - 1.5) * 0.16;
    return { along, spread, size: 0.3 + random() * 0.9, base: 0.2 + random() * 0.6 };
  });
  let lastP = 0;
  let globeFade = 1;
  let speed = 0;

  let width = 0;
  let height = 0;
  let visible = false;
  let frame = null;
  let spin = 0;
  let last = null;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const span = (p, a, b) => clamp((p - a) / (b - a));
  const mix = (a, b, t) => a + (b - a) * t;
  const logMix = (a, b, t) => Math.exp(mix(Math.log(a), Math.log(b), t));
  const smooth = (t) => 0.5 - Math.cos(Math.PI * t) / 2;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    pointer.tx = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (event.clientY / window.innerHeight) * 2 - 1;
    wake();
  }, { passive: true });

  function progress() {
    if (reduced.matches) return 0;
    const travel = section.offsetHeight - window.innerHeight;
    return travel > 0 ? clamp(-section.getBoundingClientRect().top / travel) : 0;
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    draw(0);
  }

  function draw(step) {
    if (!width || !height) return;
    const p = progress();
    if (!reduced.matches) spin += step * 0.02 * smooth(span(progress(), 0.06, 0.74));

    // Start: half a globe rising from the bottom edge, turned to Europe and following the mouse.
    // Scrolling pulls it away into space at a calm pace.
    const pullOut = smooth(span(p, 0.06, 0.74));
    const compact = width < 760;
    const rStart = compact ? width * 0.62 : Math.min(width * 0.44, height * 0.62);
    const radius = logMix(rStart, 2.5, pullOut);
    const cx = width / 2;
    const cy = mix(height + rStart * 0.14, height / 2, smooth(span(p, 0.06, 0.5)));

    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    const hold = 1 - pullOut;
    const lon = 15 + pointer.x * 16 * hold + spin;
    const lat = 12 + pointer.y * 8 * hold;
    projection.scale(radius).translate([cx, cy]).rotate([-lon, -lat]);

    // Background: the site's own black with a soft graphite light around the globe, no hard space-black.
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#0b0b0b';
    context.fillRect(0, 0, width, height);
    const lightR = Math.max(width, height) * 0.75;
    const light = context.createRadialGradient(cx, Math.min(cy, height * 0.75), 0, cx, Math.min(cy, height * 0.75), lightR);
    light.addColorStop(0, '#141a24');
    light.addColorStop(1, '#0b0b0b');
    context.fillStyle = light;
    context.fillRect(0, 0, width, height);

    // A few quiet stars, a little clearer as we pull away.
    const time = performance.now() / 1000;
    const mid = height / 2;
    const starLight = mix(0.22, 0.62, pullOut);
    const converge = 1 - pullOut * 0.25;
    context.fillStyle = '#fff';
    for (const [i, star] of stars.entries()) {
      if (i % 3 === 2) continue;
      const x = cx + star.x * width * 0.5 * converge;
      const y = mid + star.y * height * 0.5 * converge;
      if (x < -2 || x > width + 2 || y < -2 || y > height + 2) continue;
      const twinkle = 0.75 + 0.25 * Math.sin(time * 1.1 + star.phase);
      context.globalAlpha = star.base * twinkle * starLight;
      context.fillRect(x, y, Math.min(star.size, 1.4), Math.min(star.size, 1.4));
    }
    context.globalAlpha = 1;

    // The globe fades away before the closing heading arrives, so nothing lingers behind it.
    globeFade = 1 - smooth(span(p, 0.5, 0.66));
    if (radius > 1.5 && globeFade > 0) {
      context.globalAlpha = globeFade;
      // A soft blue atmosphere, much quieter than before
      const glow = context.createRadialGradient(cx, cy, radius * 0.94, cx, cy, radius * 1.14);
      glow.addColorStop(0, '#4785c522');
      glow.addColorStop(1, '#4785c500');
      context.fillStyle = glow;
      context.beginPath();
      context.arc(cx, cy, radius * 1.14, 0, Math.PI * 2);
      context.fill();

      const shade = context.createRadialGradient(cx - radius * 0.25, cy - radius * 0.35, 0, cx, cy, radius);
      shade.addColorStop(0, '#282c31');
      shade.addColorStop(1, '#0d0e10');
      context.beginPath();
      context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.fillStyle = shade;
      context.fill();
      context.strokeStyle = '#7fb0e340';
      context.globalAlpha = globeFade;
      context.lineWidth = 1;
      context.stroke();

      if (radius > 12) {
        context.lineWidth = 0.75;
        context.beginPath(); path(land); context.fillStyle = '#a4a4a414'; context.fill();
        context.beginPath(); path(highlighted); context.fillStyle = '#bababa33'; context.fill();
        context.beginPath(); path(land); context.strokeStyle = '#b1b1b170'; context.stroke();
        context.beginPath(); path(borders); context.strokeStyle = '#b1b1b155'; context.stroke();
        drawCities(radius, lon, lat, compact);
      }
    }

    context.globalAlpha = 1;
    // Edges melt into the page black so the band meets the sections around it without a seam.
    const edge = context.createLinearGradient(0, 0, 0, height);
    edge.addColorStop(0, '#0b0b0b');
    edge.addColorStop(0.14, '#0b0b0b00');
    edge.addColorStop(0.8, '#0b0b0b00');
    edge.addColorStop(1, '#0b0b0b');
    context.fillStyle = edge;
    context.fillRect(0, 0, width, height);

    // Overlay copy follows the same timeline.
    section.style.setProperty('--intro', (1 - span(p, 0.04, 0.2)).toFixed(3));
    section.style.setProperty('--end', span(p, 0.66, 0.8).toFixed(3));
    section.classList.toggle('is-intro', p < 0.12);
    section.classList.toggle('is-end', p > 0.72);
  }

  function drawCities(radius, lon, lat, compact) {
    const labelled = radius > 140;
    const size = clamp(radius / 30, compact ? 11 : 12, compact ? 16 : 20);
    context.font = `500 ${size}px "Rethink Sans", Arial, sans-serif`;
    context.textBaseline = 'middle';
    const fade = clamp((radius - 20) / 60) * globeFade;
    for (const [index, city] of cities.entries()) {
      if (geoDistance(city.at, [lon, lat]) > Math.PI * 0.48) continue;
      const [x, y] = projection(city.at);
      if (x < -40 || x > width + 40 || y < -40 || y > height + 40) continue;
      context.globalAlpha = fade;
      context.beginPath();
      context.arc(x, y, index < 2 ? 3.4 : 2.6, 0, Math.PI * 2);
      context.shadowBlur = 14;
      context.shadowColor = '#4785c5';
      context.fillStyle = '#7fb0e3';
      context.fill();
      context.shadowBlur = 0;
      if (!labelled || (compact && index > 5) || (radius < 300 && index > 2)) continue;
      if (city.side === '-') continue;
      const side = city.side === 'l' ? -1 : 1;
      const reach = size * 2.4;
      const textWidth = context.measureText(city.name).width;
      const end = x + side * reach;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(end, y);
      context.strokeStyle = '#7fb0e38c';
      context.stroke();
      context.fillStyle = '#ededed';
      context.fillText(city.name, side === 1 ? end + 6 : end - 6 - textWidth, y);
    }
    context.globalAlpha = 1;
  }

  function onScreen() {
    const rect = section.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  }

  function tick(now) {
    visible = onScreen();
    if (!visible) { frame = null; last = null; return; }
    const step = last === null ? 0 : Math.min(now - last, 64);
    last = now;
    draw(step);
    frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (frame === null && onScreen()) frame = requestAnimationFrame(tick);
  }
  // Capture catches the page scroll whichever element does the scrolling.
  window.addEventListener('scroll', wake, { passive: true, capture: true });
  window.addEventListener('resize', wake);
  wake();
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('beplan:language', () => {
    for (const city of cities) city.name = city.item.textContent.trim();
  });
  if (reduced.matches) section.classList.add('is-still');
  resize();
}

// Home: a dot-matrix globe on a drawing-board grid that the scroll pulls away from, ending on the contact call.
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

  // Land as a grid of dots (sampled once from a flat map), project countries marked.
  const dots = (() => {
    const off = document.createElement('canvas');
    off.width = 720;
    off.height = 360;
    const flat = off.getContext('2d', { willReadFrequently: true });
    flat.setTransform(2, 0, 0, -2, 360, 180);
    // Country by country (Antarctica left out). Rings are unwrapped across the date line and drawn
    // at three offsets, so shapes like Russia land where they belong on the flat map.
    for (const country of feature(world, countries).features) {
      if (String(country.id) === '010' || !country.geometry) continue;
      const polygons = country.geometry.type === 'Polygon' ? [country.geometry.coordinates] : country.geometry.coordinates;
      flat.fillStyle = projectCountries.has(String(country.id)) ? '#ff0' : '#f00';
      for (const polygon of polygons) {
        for (const shift of [-360, 0, 360]) {
          flat.beginPath();
          for (const ring of polygon) {
            let prev = ring[0][0];
            let offset = 0;
            ring.forEach(([x, y], k) => {
              if (k && x - prev > 180) offset -= 360;
              else if (k && prev - x > 180) offset += 360;
              prev = x;
              if (k) flat.lineTo(x + offset + shift, y);
              else flat.moveTo(x + shift, y);
            });
            flat.closePath();
          }
          flat.fill('evenodd');
        }
      }
    }
    const data = flat.getImageData(0, 0, 720, 360).data;
    const list = [];
    const step = 1.5;
    for (let lat = -56; lat <= 78; lat += step) {
      const lonStep = step / Math.max(Math.cos(lat * Math.PI / 180), 0.4);
      for (let lon = -180; lon < 180; lon += lonStep) {
        const px = Math.min(719, Math.round((lon + 180) * 2));
        const py = Math.min(359, Math.round((90 - lat) * 2));
        const i = (py * 720 + px) * 4;
        if (data[i] > 128) list.push([lon, lat, data[i + 1] > 128]);
      }
    }
    return list;
  })();
  const graticule = { type: 'MultiLineString', coordinates: [] };
  for (let lon = -180; lon < 180; lon += 20) graticule.coordinates.push(Array.from({ length: 91 }, (_, k) => [lon, -90 + k * 2]));
  for (let lat = -60; lat <= 60; lat += 20) graticule.coordinates.push(Array.from({ length: 181 }, (_, k) => [-180 + k * 2, lat]));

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

    // Background: page black with a faint drawing-board grid that fades out from the centre.
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#0b0b0b';
    context.fillRect(0, 0, width, height);
    const time = performance.now() / 1000;
    const cell = compact ? 48 : 72;
    context.strokeStyle = '#ffffff0a';
    context.lineWidth = 1;
    context.beginPath();
    for (let x = (width / 2) % cell; x < width; x += cell) { context.moveTo(Math.round(x) + 0.5, 0); context.lineTo(Math.round(x) + 0.5, height); }
    for (let y = (height / 2) % cell; y < height; y += cell) { context.moveTo(0, Math.round(y) + 0.5); context.lineTo(width, Math.round(y) + 0.5); }
    context.stroke();
    const vignette = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.2, width / 2, height / 2, Math.max(width, height) * 0.7);
    vignette.addColorStop(0, '#0b0b0b00');
    vignette.addColorStop(1, '#0b0b0b');
    context.fillStyle = vignette;
    context.fillRect(0, 0, width, height);

    if (radius > 1.5) {
      // Orbits: two thin ellipses around the globe, a short blue stroke travelling on one of them.
      if (radius > 18) {
        context.save();
        context.translate(cx, cy);
        context.lineWidth = 1;
        for (const [tilt, rx, ry] of [[-0.18, 1.42, 0.44], [0.32, 1.7, 0.34]]) {
          context.save();
          context.rotate(tilt);
          context.beginPath();
          context.ellipse(0, 0, radius * rx, radius * ry, 0, 0, Math.PI * 2);
          context.strokeStyle = '#ffffff17';
          context.stroke();
          context.restore();
        }
        context.rotate(-0.18);
        const t0 = (time * 0.35) % (Math.PI * 2);
        context.beginPath();
        context.ellipse(0, 0, radius * 1.42, radius * 0.44, 0, t0, t0 + 0.7);
        context.strokeStyle = '#4785c5';
        context.globalAlpha = 0.9;
        context.stroke();
        context.globalAlpha = 1;
        context.restore();
      }

      // Globe body: a quiet disc, a hairline rim and a faint graticule.
      context.beginPath();
      context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.fillStyle = '#101215';
      context.fill();
      context.strokeStyle = '#ffffff29';
      context.lineWidth = 1;
      context.stroke();

      if (radius > 12) {
        context.lineWidth = 0.6;
        context.beginPath(); path(graticule); context.strokeStyle = '#ffffff0f'; context.stroke();

        // Dot-matrix land; brighter towards the centre of the disc, project countries in light blue.
        const size = clamp(radius / 300, 0.6, 2.1);
        const centre = [lon, lat];
        for (const pass of [false, true]) {
          context.fillStyle = pass ? '#9cc2ea' : '#d6d6d6';
          for (const [dlon, dlat, marked] of dots) {
            if (marked !== pass) continue;
            const d = geoDistance([dlon, dlat], centre);
            if (d > 1.4) continue;
            const [x, y] = projection([dlon, dlat]);
            if (x < -4 || x > width + 4 || y < -4 || y > height + 4) continue;
            context.globalAlpha = (pass ? 0.95 : 0.45) * Math.pow(Math.cos(d), 1.6);
            context.fillRect(x - size, y - size, size * 2, size * 2);
          }
        }
        context.globalAlpha = 1;
        drawCities(radius, lon, lat, compact);
      }
    }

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
    const fade = clamp((radius - 20) / 60);
    for (const [index, city] of cities.entries()) {
      if (geoDistance(city.at, [lon, lat]) > Math.PI * 0.48) continue;
      const [x, y] = projection(city.at);
      if (x < -40 || x > width + 40 || y < -40 || y > height + 40) continue;
      context.globalAlpha = fade;
      context.beginPath();
      const pulse = ((performance.now() / 1000 + index * 0.37) % 2.4) / 2.4;
      context.strokeStyle = `rgba(127,176,227,${(0.5 * (1 - pulse) * fade).toFixed(3)})`;
      context.lineWidth = 1;
      context.arc(x, y, 3 + pulse * 14, 0, Math.PI * 2);
      context.stroke();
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

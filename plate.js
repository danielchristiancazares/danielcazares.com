/*
 * The plate: a thin accretion disk around a Schwarzschild black hole, drawn as dots.
 *
 * Each dot is one photon path followed backwards from the viewer. In units where
 * G = c = M = 1, with u = 1/r, a photon path obeys u'' = 3u² - u. The disk runs from
 * 3 to 20 Schwarzschild radii with r⁻² emission and g³ beaming, as in NullPath's
 * render.cu. Brightness sets how many dots land in an area, never their color.
 */
(() => {
  const canvas = document.getElementById('plate');
  const context = canvas?.getContext('2d');
  if (!context) return;

  const page = document.documentElement;
  const mark = document.getElementById('plate-mark');
  const tilt = document.getElementById('tilt');
  const tiltValue = document.getElementById('tilt-value');
  const reading = document.getElementById('reading');
  const pathLine = document.getElementById('ray');
  const sourceDot = document.getElementById('ray-source');
  const diskLines = document.getElementById('ray-disk');
  const view = pathLine.ownerSVGElement;
  const eye = document.getElementById('ray-eye');
  const diskLabel = document.getElementById('ray-disk-label');

  const HORIZON = 2;
  const DISK_IN = 6;
  const DISK_OUT = 40;
  const MAX_TURN = 3 * Math.PI;

  /* ---- Photon paths ---------------------------------------------------- */

  // One fourth-order Runge-Kutta step of u'' = 3u² - u.
  function step(u, v, h) {
    const a = (3 * u - 1) * u;
    const u2 = u + 0.5 * h * v, v2 = v + 0.5 * h * a, a2 = (3 * u2 - 1) * u2;
    const u3 = u + 0.5 * h * v2, v3 = v + 0.5 * h * a2, a3 = (3 * u3 - 1) * u3;
    const u4 = u + h * v3, v4 = v + h * a3, a4 = (3 * u4 - 1) * u4;
    return [u + (h / 6) * (v + 2 * v2 + 2 * v3 + v4), v + (h / 6) * (a + 2 * a2 + 2 * a3 + a4)];
  }

  // u for every impact parameter b and turning angle, so a frame only has to look paths up.
  const B_STEP = 0.05, B_COUNT = 900;
  const TURN_COUNT = 540, TURN_STEP = MAX_TURN / TURN_COUNT;
  const table = new Float32Array(B_COUNT * (TURN_COUNT + 1)).fill(-1);
  for (let i = 0; i < B_COUNT; i++) {
    let u = 0, v = 1 / Math.max(i * B_STEP, 0.01);
    for (let j = 0; j <= TURN_COUNT && u >= 0 && u < 1 / HORIZON; j++) {
      table[i * (TURN_COUNT + 1) + j] = u;
      [u, v] = step(u, v, TURN_STEP);
    }
  }

  function radiusAt(b, turn) {
    const x = b / B_STEP, y = turn / TURN_STEP;
    const i = x | 0, j = y | 0;
    if (i >= B_COUNT - 1 || j >= TURN_COUNT) return 0;
    const at = i * (TURN_COUNT + 1) + j, below = at + TURN_COUNT + 1;
    const p = table[at], q = table[at + 1], r = table[below], s = table[below + 1];
    if (p < 0 || q < 0 || r < 0 || s < 0) return 0;
    const fx = x - i, fy = y - j;
    const u = (p + (q - p) * fy) * (1 - fx) + (r + (s - r) * fy) * fx;
    return u > 0 ? 1 / u : 0;
  }

  // Observed over emitted frequency for gas on a circular orbit, near side moving right.
  function shift(b, cos, r, sinTilt) {
    return Math.sqrt(1 - 3 / r) / (1 + (b * cos * sinTilt) / (r * Math.sqrt(r)));
  }

  /* ---- Dots ------------------------------------------------------------ */

  // A tile of dots in an order that stays evenly spread however many are shown.
  const TILE_DOTS = 16384;
  function makeTile() {
    let seed = 1979;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const side = 64;
    const cells = Array.from({ length: side * side }, () => []);
    const xy = new Float32Array(TILE_DOTS * 2);
    let gap = 0.7;
    for (let n = 0, misses = 0; n < TILE_DOTS;) {
      const x = random(), y = random();
      const cx = (x * side) | 0, cy = (y * side) | 0, reach = Math.min(side >> 1, Math.ceil(gap * side));
      let free = true;
      search: for (let j = -reach; j <= reach; j++) {
        for (let i = -reach; i <= reach; i++) {
          for (const k of cells[((cy + j + side) % side) * side + ((cx + i + side) % side)]) {
            let dx = Math.abs(xy[2 * k] - x), dy = Math.abs(xy[2 * k + 1] - y);
            if (dx > 0.5) dx = 1 - dx;
            if (dy > 0.5) dy = 1 - dy;
            if (dx * dx + dy * dy < gap * gap) { free = false; break search; }
          }
        }
      }
      if (free) {
        xy[2 * n] = x; xy[2 * n + 1] = y;
        cells[cy * side + cx].push(n++);
        misses = 0;
      } else if (++misses > 60) { gap *= 0.985; misses = 0; }
    }
    return xy;
  }
  const tile = makeTile();

  let width, height, density, scale, centerX, centerY;
  let count, dotX, dotY, dotB, dotSin, dotCos, dotNeed;
  let image, pixels, stamps, stampSize;

  const SUB = 4;
  function makeStamps(radius) {
    stampSize = Math.ceil(radius * 2) + 2;
    stamps = [];
    for (let sy = 0; sy < SUB; sy++) for (let sx = 0; sx < SUB; sx++) {
      const stamp = new Uint8Array(stampSize * stampSize);
      const cx = stampSize / 2 - 0.5 + (sx + 0.5) / SUB, cy = stampSize / 2 - 0.5 + (sy + 0.5) / SUB;
      for (let y = 0; y < stampSize; y++) for (let x = 0; x < stampSize; x++) {
        let hits = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
          if (Math.hypot(x + (i + 0.5) / 4 - cx, y + (j + 0.5) / 4 - cy) <= radius) hits++;
        }
        stamp[y * stampSize + x] = Math.round((hits / 16) * 255);
      }
      stamps.push(stamp);
    }
  }

  function layout() {
    const box = canvas.getBoundingClientRect();
    density = Math.min(window.devicePixelRatio || 1, 3);
    width = box.width; height = box.height;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    image = context.createImageData(canvas.width, canvas.height);
    pixels = new Uint32Array(image.data.buffer);
    scale = height / 30.5;                 // pixels per unit of M
    centerX = width / 2;
    centerY = height * 0.55;

    // Sharper screens hold finer dots. The span is one tile's width in CSS pixels.
    const fine = density >= 1.5;
    const span = fine ? 172 : 196;
    makeStamps((fine ? 0.62 : 0.72) * density);
    const columns = Math.ceil(width / span), rows = Math.ceil(height / span);
    const most = columns * rows * TILE_DOTS;
    dotX = new Float32Array(most); dotY = new Float32Array(most);
    dotB = new Float32Array(most); dotSin = new Float32Array(most); dotCos = new Float32Array(most);
    dotNeed = new Float32Array(most);
    count = 0;
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      for (let n = 0; n < TILE_DOTS; n++) {
        const x = (column + tile[2 * n]) * span, y = (row + tile[2 * n + 1]) * span;
        if (x >= width || y >= height) continue;
        const dx = (x - centerX) / scale, dy = (centerY - y) / scale, b = Math.hypot(dx, dy) || 1e-6;
        if (b > DISK_OUT + 4) continue;
        dotX[count] = x * density; dotY[count] = y * density;
        dotB[count] = b; dotSin[count] = dy / b; dotCos[count] = dx / b;
        dotNeed[count] = lightNeeded((n + 0.5) / TILE_DOTS);
        count++;
      }
    }
  }

  // The light a dot needs before it shows, from its place in the tile's order.
  // Inverts tone = 1.15 * (light / (1 + light))^0.88.
  function lightNeeded(rank) {
    const level = (rank / 1.15) ** (1 / 0.88);
    return level < 1 ? level / (1 - level) : Infinity;
  }

  const TURNS = 2048;
  const turns = new Float32Array(TURNS + 1);

  function draw(exposure) {
    const angle = (+tilt.value * Math.PI) / 180;
    const sinTilt = Math.sin(angle), cosTilt = Math.cos(angle);
    // The angle at which a path first meets the disk's plane depends only on its bearing.
    for (let k = 0; k <= TURNS; k++) turns[k] = Math.atan2(cosTilt, -sinTilt * ((2 * k) / TURNS - 1));
    // A disk facing you is taller than the plate, so let it fade toward the edges.
    const facing = Math.min(1, Math.max(0, (76 - tilt.value) / 40));
    const ramp = (length, from, band) => Float32Array.from({ length: length + 1 }, (_, at) => {
      const t = Math.min(1, Math.max(0, (Math.min(at, length - at) - from) / band));
      return t * t * (3 - 2 * t);
    });
    const fadeY = ramp(canvas.height, 0, (40 + facing * (height / 2 - 40)) * density);
    const side = Math.max(0, centerX - DISK_OUT * scale) * density;
    const fadeX = facing ? ramp(canvas.width, side * facing, facing * canvas.width * 0.32) : null;
    const [r, g, b] = getComputedStyle(canvas).color.match(/[\d.]+/g).map(Number);
    const ink = ((b << 16) | (g << 8) | r) >>> 0;
    const w = canvas.width, h = canvas.height, half = stampSize / 2;
    pixels.fill(ink);

    for (let n = 0; n < count; n++) {
      const impact = dotB[n], cos = dotCos[n];
      const place = (dotSin[n] + 1) * 0.5 * TURNS, k = Math.min(place | 0, TURNS - 1);
      let turn = turns[k] + (turns[k + 1] - turns[k]) * (place - k), radius = 0;
      for (let order = 0; order < 3; order++, turn += Math.PI) {
        const at = radiusAt(impact, turn);
        if (at >= DISK_IN && at <= DISK_OUT) { radius = at; break; }
      }
      if (!radius) continue;

      const s = shift(impact, cos, radius, sinTilt);
      const fall = DISK_IN / radius;
      const fade = fadeY[dotY[n] | 0] * (fadeX ? fadeX[dotX[n] | 0] : 1);
      if (exposure * fade * 3 * s * s * s * fall * fall < dotNeed[n]) continue;

      const x = dotX[n] - half, y = dotY[n] - half;
      const left = Math.floor(x), top = Math.floor(y);
      const stamp = stamps[(((y - top) * SUB) | 0) * SUB + (((x - left) * SUB) | 0)];
      for (let j = 0; j < stampSize; j++) {
        const py = top + j;
        if (py < 0 || py >= h) continue;
        for (let i = 0; i < stampSize; i++) {
          const cover = stamp[j * stampSize + i], px = left + i;
          if (!cover || px < 0 || px >= w) continue;
          const to = py * w + px, sum = (pixels[to] >>> 24) + cover;
          pixels[to] = ((sum > 255 ? 255 : sum) << 24 | ink) >>> 0;
        }
      }
    }
    context.putImageData(image, 0, 0);
  }

  let queued = false;
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(1); trace(); });
  }

  /* ---- One ray --------------------------------------------------------- */

  let aim = { x: -7.6, y: 6 };
  let invited = false;

  // Follow a single path exactly, recording it in its own plane with the viewer to the right.
  function follow(x, y) {
    const angle = (+tilt.value * Math.PI) / 180;
    const sinTilt = Math.sin(angle), cosTilt = Math.cos(angle);
    const b = Math.max(Math.hypot(x, y), 0.05), sin = y / b, cos = x / b;
    const first = Math.atan2(cosTilt, -sinTilt * sin);
    const flip = y < 0 ? -1 : 1;
    const h = Math.PI / 720;
    const points = [];
    let u = 0, v = 1 / b, turn = 0, crossing = first, order = 0;
    let end = 'sky', radius = 0;
    for (;;) {
      const [nextU, nextV] = step(u, v, h);
      const nextTurn = turn + h;
      if (nextTurn >= crossing) {
        const at = u + ((nextU - u) * (crossing - turn)) / h, r = 1 / at;
        if (at > 0 && r >= DISK_IN && r <= DISK_OUT) {
          points.push([r * Math.cos(crossing), flip * r * Math.sin(crossing)]);
          end = 'disk'; radius = r;
          break;
        }
        crossing += Math.PI; order++;
      }
      u = nextU; v = nextV; turn = nextTurn;
      if (u <= 0) break;
      if (u >= 1 / HORIZON) { end = 'hole'; points.push([HORIZON * Math.cos(turn), flip * HORIZON * Math.sin(turn)]); break; }
      if (u > 1 / 240) points.push([Math.cos(turn) / u, (flip * Math.sin(turn)) / u]);
      if (turn > 12) { end = 'hole'; break; }
    }
    const [p, q] = points.slice(-2);
    let bend = 0;
    for (let n = 2; n < points.length; n++) {
      const ax = points[n - 1][0] - points[n - 2][0], ay = points[n - 1][1] - points[n - 2][1];
      const bx = points[n][0] - points[n - 1][0], by = points[n][1] - points[n - 1][1];
      bend += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    }
    return {
      points, end, radius, order, above: y >= 0, last: q ?? p,
      bend: Math.round(Math.abs(bend) * (180 / Math.PI)),
      shift: end === 'disk' ? shift(b, cos, radius, sinTilt) : 1,
      plane: [Math.cos(first), flip * Math.sin(first)],
    };
  }

  function describe(ray) {
    if (ray.end === 'hole') return 'No light reaches you from here. Your line of sight falls into the hole.';
    if (ray.end === 'sky') return `Nothing shines here. Your line of sight bends ${ray.bend}° around the hole and misses the disk.`;
    const origin = ray.order > 0
      ? `the underside of the disk. It curved around the hole, bending ${ray.bend}° on its way to you.`
      : ray.above
        ? `the far side of the disk, behind the hole. It came over the top, bending ${ray.bend}° on its way to you.`
        : `the near side of the disk, in front of the hole. It bent ${ray.bend}° on its way to you.`;
    const bright = ray.shift ** 3;
    const change = bright >= 1.05
      ? `The disk’s gas is moving toward you there, which lifts it to ${bright.toFixed(1)} times its true brightness.`
      : bright > 0.95
        ? 'The disk’s motion brightens it about as much as the hole’s gravity dims it.'
        : `Together, the disk’s motion and the hole’s gravity dim it to ${Math.max(1, Math.round(bright * 100))}% of its true brightness.`;
    return `This light left ${origin} ${change}`;
  }

  const point = ([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`;
  function trace() {
    const ray = follow(aim.x, aim.y);
    const color = ray.end !== 'disk' ? 'var(--ink)' : ray.shift >= 1 ? 'var(--toward)' : 'var(--away)';
    pathLine.setAttribute('d', 'M' + ray.points.map(point).join('L'));
    pathLine.style.stroke = color;
    sourceDot.style.fill = color;
    sourceDot.style.display = ray.end === 'disk' ? '' : 'none';
    if (ray.last) { sourceDot.setAttribute('cx', ray.last[0]); sourceDot.setAttribute('cy', -ray.last[1]); }
    const [dx, dy] = ray.plane;
    diskLines.setAttribute('d', [1, -1].map(side =>
      `M${point([side * DISK_IN * dx, side * DISK_IN * dy])}L${point([side * DISK_OUT * dx, side * DISK_OUT * dy])}`).join(''));
    mark.style.transform = `translate(${centerX + aim.x * scale}px, ${centerY - aim.y * scale}px)`;
    mark.style.borderColor = color;
    mark.hidden = false;
    // Step back when the ray passes far from the hole, and keep the labels one size.
    const above = aim.y >= 0 ? 1 : -1, offset = Math.hypot(aim.x, aim.y);
    const zoom = Math.max(1, offset / 11);
    view.setAttribute('viewBox', [-38, -14, 78, 28].map(n => n * zoom).join(' '));
    view.style.setProperty('--zoom', zoom);
    sourceDot.setAttribute('r', 0.75 * zoom);
    // Labels sit on the open side of each line.
    eye.setAttribute('x', 39.5 * zoom);
    eye.setAttribute('y', above > 0 ? -offset - zoom : offset + 2.8 * zoom);
    const lit = ray.end === 'disk' ? Math.sign(ray.last[0] * dx + ray.last[1] * dy) : -Math.sign(dx);
    const reach = Math.min(32, (11 * zoom) / Math.max(Math.abs(dy), 0.01)), steep = Math.abs(dy) > 0.45;
    diskLabel.setAttribute('x', -lit * dx * reach + (steep ? 6 * zoom : 0));
    diskLabel.setAttribute('y', lit * dy * reach + zoom * (steep ? 0.7 : above > 0 ? 4.6 : -2));
    const invitation = `${matchMedia('(pointer: coarse)').matches ? 'Touch' : 'Point at'} any part of the picture to trace its light. `;
    reading.textContent = (invited ? '' : invitation) + describe(ray);
  }

  function aimAt(event) {
    invited = true;
    reading.setAttribute('aria-live', 'off');
    const box = canvas.getBoundingClientRect();
    aim = { x: (event.clientX - box.left - centerX) / scale, y: (centerY - event.clientY + box.top) / scale };
    trace();
  }
  canvas.addEventListener('pointermove', aimAt);
  canvas.addEventListener('pointerdown', aimAt);
  canvas.addEventListener('keydown', event => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!move) return;
    event.preventDefault();
    invited = true;
    reading.setAttribute('aria-live', 'polite');
    const size = event.shiftKey ? 2 : 0.5;
    const farX = width / 2 / scale, top = centerY / scale, bottom = (height - centerY) / scale;
    aim.x = Math.max(-farX, Math.min(farX, aim.x + move[0] * size));
    aim.y = Math.max(-bottom, Math.min(top, aim.y + move[1] * size));
    trace();
  });

  tilt.addEventListener('input', () => { tiltValue.textContent = `${tilt.value}° from face-on`; redraw(); });
  new MutationObserver(redraw).observe(page, { attributes: true, attributeFilter: ['data-theme'] });

  let lastWidth = 0, lastHeight = 0;
  new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    if (box.width === lastWidth && box.height === lastHeight) return;
    const first = !lastWidth;
    lastWidth = box.width; lastHeight = box.height;
    layout();
    trace();
    if (!first || matchMedia('(prefers-reduced-motion: reduce)').matches) { draw(1); return; }
    // Plot the dots once, faint to full, the way the original was inked.
    const begin = performance.now();
    (function plot(now) {
      const t = Math.min(1, Math.max(0, now - begin) / 1300);
      draw(1 - (1 - t) ** 3);
      if (t < 1) requestAnimationFrame(plot);
    })(begin);
  }).observe(canvas);
})();

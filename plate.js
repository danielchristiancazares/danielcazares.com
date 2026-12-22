/*
 * A thin disk around a nonrotating black hole. Keep the disk and camera fixed
 * while varying the mass from zero to ten solar masses. One drawing unit
 * is GM/c² at the top of the scale. The zero-mass limit is an ellipse.
 */
(() => {
  const canvas = document.getElementById("plate");
  const scale = document.getElementById("scale");
  const pen = canvas.getContext("2d");
  if (!pen) {
    canvas.parentElement.classList.add("still");
    scale.hidden = true;
    return;
  }

  const farSide = document.getElementById("far-side").points.getItem(2);
  const nearSide = document.getElementById("near-side").points.getItem(2);
  const mass = document.getElementById("mass");
  const maximumMass = Number(mass.max);
  const reading = document.getElementById("reading");
  const light = document.getElementById("light");
  const bent = light.textContent;
  const { PI, sin, cos, sqrt } = Math;
  const width = 1440, height = 560;
  const centerX = width / 2, centerY = 313;
  const zoom = 20;
  const roll = -8 * PI / 180;
  const tilt = 82 * PI / 180;
  const inner = 6, outer = 24;

  // In Schwarzschild coordinates u = M/r, with initial slope M/b for
  // impact parameter b. Integrate u'' = 3u² - u from the viewer using RK4.
  // Scaling by mass lets all positions on the slider use the same rays.
  const angularSteps = 768;
  const step = 2 * PI / angularSteps;
  const columns = 601;
  const rays = new Float32Array((angularSteps + 1) * columns);

  function slope(column) {
    // Resolve the shadow at 1/√27 finely. Steep rays hit the near rim.
    return column <= 400 ? column / 1600 : 0.25 * Math.exp((column - 400) / 65);
  }

  function integrate() {
    const acceleration = u => (3 * u - 1) * u;
    for (let i = 1; i < columns; i++) {
      let u = 0, v = slope(i);
      for (let j = 1; j <= angularSteps; j++) {
        const a1 = acceleration(u);
        const a2 = acceleration(u + v * step / 2), v2 = v + a1 * step / 2;
        const a3 = acceleration(u + v2 * step / 2), v3 = v + a2 * step / 2;
        const a4 = acceleration(u + v3 * step), v4 = v + a3 * step;
        u += step / 6 * (v + 2 * v2 + 2 * v3 + v4);
        v += step / 6 * (a1 + 2 * a2 + 2 * a3 + a4);

        if (u < 0) break; // Escaped to infinity.
        if (u >= 0.5) {
          for (; j <= angularSteps; j++) rays[j * columns + i] = 0.5;
          break;
        }
        rays[j * columns + i] = u;
      }
    }
  }
  integrate();

  // The bearing on the page fixes the angle at which a ray crosses the
  // disk. The next crossing, half a turn later, shows its underside.
  const segments = 360;
  const half = segments / 2;
  const bearings = Array.from({ length: half + 1 }, (_, i) => {
    const angle = i / half * PI;
    const across = sin(angle) * sqrt(cos(tilt));
    const along = cos(angle);
    const up = along * cos(tilt);
    const distance = Math.hypot(across, up);
    const turn = Math.atan2(distance, -along * sin(tilt)) / step;
    return {
      x: across / distance,
      y: -up / distance,
      flat: distance / Math.hypot(across, along),
      row: Math.floor(turn) * columns,
      fraction: turn % 1,
    };
  });

  // Find the ray whose intersection lies at the desired disk radius.
  function impact(bearing, radius, massFraction, order) {
    if (massFraction === 0) return radius * bearing.flat;
    const target = massFraction / radius;
    const row = bearing.row + order * angularSteps / 2 * columns;
    let left = 0, right = columns - 1;
    let low = 0, high = 0.5;
    while (right - left > 1) {
      const mid = (left + right) >> 1;
      const index = row + mid;
      const u = rays[index] + (rays[index + columns] - rays[index]) * bearing.fraction;
      if (u < target) {
        left = mid;
        low = u;
      } else {
        right = mid;
        high = u;
      }
    }
    return massFraction / slope(left + (target - low) / (high - low));
  }

  function contour(radius, massFraction, order = 0) {
    // Each ray on the right has a mirror image on the left.
    const points = new Float32Array(2 * (segments + 1));
    for (let i = 0; i <= half; i++) {
      const bearing = bearings[i];
      const offset = impact(bearing, radius, massFraction, order);
      const right = (segments / 4 + i) * 2;
      const left = ((segments / 4 - i + segments) % segments) * 2;
      points[right] = bearing.x * offset;
      points[left] = -points[right];
      points[right + 1] = points[left + 1] = bearing.y * offset;
    }
    points[segments * 2] = points[0];
    points[segments * 2 + 1] = points[1];
    return points;
  }

  function line(points, start = 0, end = segments) {
    const path = new Path2D();
    path.moveTo(points[2 * start], points[2 * start + 1]);
    for (let i = start + 1; i <= end; i++) path.lineTo(points[2 * i], points[2 * i + 1]);
    return path;
  }

  // Attach each label to the projected rim as the light paths change.
  function markRim(tip, edge, index) {
    const x = edge[2 * index], y = edge[2 * index + 1];
    tip.x = centerX + zoom * (x * cos(roll) - y * sin(roll));
    tip.y = centerY + zoom * (x * sin(roll) + y * cos(roll));
  }

  // Reuse the same strokes as the light paths change.
  function sequence(seed) {
    return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  function stipple(color, size) {
    const random = sequence(1979);
    const tile = document.createElement("canvas");
    tile.width = tile.height = 512;
    const brush = tile.getContext("2d");
    brush.fillStyle = color;
    for (let i = 0; i < 6500; i++) {
      const side = size * (random() + 0.15);
      brush.globalAlpha = 0.45 + 0.55 * random();
      brush.fillRect(512 * random(), 512 * random(), side, side);
    }
    const pattern = pen.createPattern(tile, "repeat");
    pattern.setTransform(new DOMMatrix().scale(0.5 / zoom));
    return pattern;
  }

  function palette() {
    const style = getComputedStyle(canvas);
    const ink = style.getPropertyValue("--ink").trim();
    const paper = style.getPropertyValue("--paper").trim();
    const accent = style.getPropertyValue("--accent").trim();
    const shadow = style.getPropertyValue("--shadow").trim();
    const rim = style.getPropertyValue("--rim").trim();
    return { ink, paper, accent, shadow, rim, dust: stipple(ink, 2.6), grain: stipple(paper, 2.2) };
  }
  let colors = palette();

  function circle(radius) {
    const path = new Path2D();
    path.arc(0, 0, radius, 0, 2 * PI);
    return path;
  }

  function stroke(path, weight, color, opacity = 1) {
    pen.strokeStyle = color;
    pen.lineWidth = weight / zoom;
    pen.globalAlpha = opacity;
    pen.stroke(path);
  }

  function fill(path, color, opacity = 1) {
    pen.fillStyle = color;
    pen.globalAlpha = opacity;
    pen.fill(path, "evenodd");
  }

  function band(inside, outside) {
    const path = line(outside);
    path.addPath(line(inside));
    return path;
  }

  function draw(massFraction) {
    const { ink, paper, accent, dust, grain } = colors;
    pen.resetTransform();
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.scale(canvas.width / width, canvas.height / height);
    pen.translate(centerX, centerY);
    pen.scale(zoom, zoom);
    pen.rotate(roll);
    pen.lineCap = "round";

    if (massFraction > 0) {
      const shadowRadius = sqrt(27) * massFraction;
      fill(circle(shadowRadius), colors.shadow);
      stroke(circle(shadowRadius * 1.02), 1.5, ink);
      stroke(circle(shadowRadius * 0.98), 0.8, colors.rim);
      const random = sequence(73);
      for (let i = 0; i < 32; i++) {
        const t = i / 32;
        const radius = inner + (outer - inner) * t ** 1.13;
        stroke(line(contour(radius, massFraction, 1)), 0.5 + random() * 0.64, ink, 1 - t * 0.97);
      }
      fill(band(contour(inner, massFraction, 1), contour(outer, massFraction, 1)), dust);
    }

    // The first intersection hides the parts of the underside behind it.
    const front = contour(inner, massFraction);
    const edge = contour(outer, massFraction);
    const surface = band(front, edge);
    fill(surface, paper);
    const random = sequence(105);
    for (let i = 0; i < 62; i++) {
      const t = (i + random() * 0.48) / 62;
      const radius = inner + (outer - inner) * t ** 1.28;
      const ring = contour(radius, massFraction);
      const weight = 0.45 + 1.28 * random();
      stroke(line(ring, 0, half), weight * (0.26 + (1 - t ** 1.27) ** 1.5 * 1.65), ink, 0.63 + random() * 0.35);
      stroke(line(ring, half), weight * 0.61, ink, 0.42 + random() * 0.5);
      const start = Math.floor(random() * 60) + (random() > 0.2 ? 0 : 90);
      stroke(line(ring, start, start + Math.floor(18 + random() * 36)), weight * (1.4 - t), ink);
    }
    fill(surface, grain, 0.8);
    fill(surface, dust);

    // Fine strokes extend beyond the disk at either end.
    for (let i = 0; i < 19; i++) {
      const ring = contour(outer + (i + random()) * 0.48, massFraction);
      const end = Math.floor(6 + random() * 17);
      const opacity = (0.35 + random() * 0.61) * (1 - i / 25);
      if (i % 4 === 0) pen.setLineDash([0.2 / zoom, (1.2 + random() * 3) / zoom]);
      stroke(line(ring, 0, end), 0.72, ink, opacity);
      stroke(line(ring, half - end), 0.72, ink, opacity);
      pen.setLineDash([]);
    }
    stroke(line(edge), 1.7, accent);
    markRim(farSide, edge, 70);
    markRim(nearSide, edge, 220);
  }

  function render(pixels) {
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = Math.round(pixels * height / width);
    }
    const suns = mass.valueAsNumber;
    const label = suns + (suns === 1 ? " solar mass" : " solar masses");
    reading.textContent = label;
    mass.setAttribute("aria-valuetext", label);
    const explanation = suns === 0 ? "Without gravity, the disk appears as a flat ellipse." : bent;
    if (light.textContent !== explanation) light.textContent = explanation;
    draw(suns / maximumMass);
  }

  // Supersample the fine lines at rest and use a smaller canvas while dragging.
  function pixelWidth() {
    return Math.min(2880, Math.ceil(canvas.clientWidth * Math.max(1.5, devicePixelRatio)));
  }

  canvas.parentElement.classList.add("interactive");

  let frame = 0;
  function schedule(pixels) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => render(pixels));
  }
  const preview = () => schedule(Math.min(1360, pixelWidth()));
  const redraw = () => schedule(pixelWidth());
  mass.addEventListener("input", preview);
  mass.addEventListener("change", redraw);

  // Horizontal dragging on the illustration operates the same native slider.
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    const initial = mass.valueAsNumber;
    const distance = Math.min(mass.clientWidth, window.innerWidth * 0.42);
    function scrub(move) {
      if (move.pointerId !== event.pointerId) return;
      mass.valueAsNumber = initial + (move.clientX - event.clientX) / distance * maximumMass;
      preview();
    }

    // A fast horizontal swipe can start inertial scrolling and absorb the
    // next tap. Leave vertical scrolling and pinch zoom to the browser.
    function preventHorizontalScroll(move) {
      if (!move.cancelable || move.touches.length !== 1) return;
      const finger = move.touches[0];
      if (Math.abs(finger.clientX - event.clientX) > Math.abs(finger.clientY - event.clientY)) {
        move.preventDefault();
      }
    }

    canvas.setPointerCapture(event.pointerId);
    canvas.addEventListener("pointermove", scrub);
    if (event.pointerType === "touch") {
      canvas.addEventListener("touchmove", preventHorizontalScroll, { passive: false });
    }
    canvas.addEventListener("lostpointercapture", () => {
      canvas.removeEventListener("pointermove", scrub);
      canvas.removeEventListener("touchmove", preventHorizontalScroll);
      redraw();
    }, { once: true });
  });

  new ResizeObserver(() => render(pixelWidth())).observe(canvas);
  new MutationObserver(() => {
    colors = palette();
    redraw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  window.addEventListener("pageshow", event => {
    if (event.persisted) redraw();
  });
})();

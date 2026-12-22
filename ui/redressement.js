// Redresser la photo d'une feuille : bords et plis trouvés tout seuls, perspective corrigée,
// ombres effacées. Repris de Pocket Scanner (github.com/hichamAbd/Scanner).
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const MAX_OUT = 3300, RATIOS = { a4: Math.SQRT2, letter: 11 / 8.5 };
const state = { src: null, srcData: null, ratio: 'auto' };

/* ---------- Automatic page detection ----------
   Three independent rough guesses at a small size:
   A) edges: find edges (Canny), flood the background in from the photo's border;
      the page is a big region the flood can't reach.
   B) brightness: paper is usually brighter and less colorful than what it lies on.
   C) background color: learn the surface's colors from the photo's border; the page
      is whatever doesn't match them (keeps colored bands and logos on the page).
   Each region becomes a convex hull, then the biggest 4-corner shape inside it.
   Each shape's sides are then snapped onto the real edges in the sharper image,
   and the outermost shape that is well backed by edges wins.
   Finally each side is checked for bends: matching bends on opposite sides mean
   the page was folded, and each flat panel is then straightened on its own. */
function detectDocument(canvas) {
  const S = 640;
  const k = Math.min(1, S / Math.max(canvas.width, canvas.height));
  const w = Math.max(16, Math.round(canvas.width * k)), h = Math.max(16, Math.round(canvas.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.drawImage(canvas, 0, 0, w, h);
  const px = cx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { R[i] = px[j]; G[i] = px[j + 1]; B[i] = px[j + 2]; }
  for (const a of [R, G, B]) gaussian5(a, w, h);

  const masks = [];
  // A) Edge-enclosed regions
  const edges = canny(R, G, B, w, h);
  const thick = dilate(edges, w, h, 2);
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) open[i] = thick[i] ? 0 : 1;
  const outside = floodFromBorder(open, w, h);
  const inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) inside[i] = open[i] && !outside[i] ? 1 : 0;
  for (const m of biggestComponents(inside, w, h, 3)) masks.push(dilate(m, w, h, 3));

  // B) Bright, low-color regions (Otsu threshold)
  const score = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const mx = Math.max(R[i], G[i], B[i]), mn = Math.min(R[i], G[i], B[i]);
    score[i] = clamp((R[i] + G[i] + B[i]) / 3 - 0.8 * (mx - mn), 0, 255);
  }
  const t = otsu(score);
  let bright = new Uint8Array(n);
  for (let i = 0; i < n; i++) bright[i] = score[i] > t ? 1 : 0;
  bright = dilate(erode(bright, w, h, 3), w, h, 3); // drop specks and thin lines
  masks.push(...biggestComponents(bright, w, h, 3));

  // C) Everything that doesn't look like the surface around the page.
  const bgLike = backgroundLike(R, G, B, w, h);
  const bg = floodFromBorder(bgLike, w, h);
  let fg = new Uint8Array(n);
  for (let i = 0; i < n; i++) fg[i] = bg[i] ? 0 : 1;
  fg = dilate(erode(fg, w, h, 3), w, h, 3); // cut thin bridges to nearby objects
  masks.push(...biggestComponents(fg, w, h, 3));

  // Rough 4-corner shapes, in the coordinates of `canvas`.
  const quads = [], cdiag = Math.hypot(canvas.width, canvas.height);
  for (const m of masks) {
    const r = evaluateRegion(m, w, h);
    if (!r) continue;
    const q = orderCorners(r.quad.map(([x, y]) => [x / k, y / k]));
    if (!quads.some((o) => o.every((p, i) => dist(p, q[i]) < 0.01 * cdiag))) quads.push(q);
  }
  if (!quads.length) return null;

  // Snap each side onto the real page edge, then keep the outermost outline
  // that is well backed by edges (the page itself, not a band inside it).
  const fine = finePixels(canvas);
  const refined = quads.map((q) => refineQuad(q, fine)).filter(Boolean);
  if (!refined.length) return null;
  const top = Math.max(...refined.map((r) => r.support));
  const good = refined.filter((r) => r.support >= Math.max(0.45, top * 0.8)).sort((a, b) => b.area - a.area);
  if (!good.length) return null;
  // Look for folds on the winner only (it's the slow part).
  const chosen = refineQuad(good[0].rough, fine, true) || good[0];
  detectDocument.last = { quads, refined, chosen }; // for debugging
  return { quad: chosen.quad, folds: chosen.folds };
}

// Pixels whose color matches one of the main colors found along the photo's border.
function backgroundLike(R, G, B, w, h) {
  const n = w * h, band = Math.max(2, Math.round(0.04 * Math.min(w, h)));
  const samples = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (x < band || y < band || x >= w - band || y >= h - band) { const i = y * w + x; samples.push([R[i], G[i], B[i]]); }
  }
  // k-means with deterministic farthest-point seeding
  const K = 6, d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centers = [samples[0].slice()];
  while (centers.length < K) {
    let bi = 0, bd = -1;
    for (let s = 0; s < samples.length; s += 3) {
      let d = Infinity; for (const c of centers) d = Math.min(d, d2(c, samples[s]));
      if (d > bd) { bd = d; bi = s; }
    }
    centers.push(samples[bi].slice());
  }
  const assign = new Int32Array(samples.length);
  for (let it = 0; it < 10; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    samples.forEach((s, j) => {
      let bc = 0, bd = Infinity;
      centers.forEach((c, ci) => { const d = d2(c, s); if (d < bd) { bd = d; bc = ci; } });
      assign[j] = bc; const t = sum[bc]; t[0] += s[0]; t[1] += s[1]; t[2] += s[2]; t[3]++;
    });
    sum.forEach((t, ci) => { if (t[3]) centers[ci] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; });
  }
  // Each meaningful cluster gets a tolerance from its own spread.
  const spread = centers.map(() => [0, 0]);
  samples.forEach((s, j) => { const sp = spread[assign[j]]; sp[0] += Math.sqrt(d2(s, centers[assign[j]])); sp[1]++; });
  const model = centers
    .map((c, ci) => ({ c, n: spread[ci][1], tol: spread[ci][1] ? clamp(2.5 * spread[ci][0] / spread[ci][1], 16, 40) : 0 }))
    .filter((m) => m.n > samples.length * 0.04);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = R[i], g = G[i], b = B[i];
    for (const m of model) {
      if ((r - m.c[0]) ** 2 + (g - m.c[1]) ** 2 + (b - m.c[2]) ** 2 < m.tol * m.tol) { out[i] = 1; break; }
    }
  }
  return out;
}

// Blurred color planes of the editor-size image, for precise edge fitting.
function finePixels(canvas) {
  const w = canvas.width, h = canvas.height, n = w * h;
  const d = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { R[i] = d[j]; G[i] = d[j + 1]; B[i] = d[j + 2]; }
  for (const a of [R, G, B]) gaussian5(a, w, h);
  return { R, G, B, w, h };
}

// Moves each side of a rough quad onto the strongest nearby edge (a straight line
// fitted through many edge points), then uses where the lines cross as corners.
function refineQuad(q, img, withFolds) {
  const { R, G, B, w, h } = img, diag = Math.hypot(w, h);
  const sample = (a, x, y) => {
    x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001);
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    const t = a[i] + (a[i + 1] - a[i]) * fx, b = a[i + w] + (a[i + w + 1] - a[i + w]) * fx;
    return t + (b - t) * fy;
  };
  // Color step across an edge at offset o along the normal: average of several samples
  // on each side, so fine textures (striped fabric, wood grain) cancel out while the
  // step from paper to background stays strong.
  const response = (px, py, nx, ny, o) => {
    let r = 0, g = 0, b = 0;
    for (const k of [1.5, 3.5, 5.5]) {
      const xi = px + nx * (o - k), yi = py + ny * (o - k), xo = px + nx * (o + k), yo = py + ny * (o + k);
      r += sample(R, xo, yo) - sample(R, xi, yi); g += sample(G, xo, yo) - sample(G, xi, yi); b += sample(B, xo, yo) - sample(B, xi, yi);
    }
    return Math.hypot(r, g, b) / 3;
  };
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const D = Math.max(6, 0.012 * diag), tol = Math.max(1.5, 0.0015 * diag);
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // RANSAC line through points (ignores text, stripes, clutter), then least squares.
  const ransac = (pts, span, dir, minIn) => {
    if (pts.length < minIn) return null;
    let bestIn = null;
    for (let it = 0; it < 80; it++) {
      const p1 = pts[(random() * pts.length) | 0], p2 = pts[(random() * pts.length) | 0];
      const L = dist(p1, p2); if (L < span * 0.25) continue;
      const ux = (p2[0] - p1[0]) / L, uy = (p2[1] - p1[1]) / L;
      if (Math.abs(ux * dir[0] + uy * dir[1]) < 0.985) continue; // must run roughly along the side
      const inl = pts.filter((p) => Math.abs((p[0] - p1[0]) * uy - (p[1] - p1[1]) * ux) < tol);
      if (!bestIn || inl.length > bestIn.length) bestIn = inl;
    }
    if (!bestIn || bestIn.length < minIn) return null;
    const line = fitLine(bestIn);
    return Math.abs(line.d[0] * dir[0] + line.d[1] * dir[1]) > 0.985 ? { line, n: bestIn.length } : null;
  };
  // Folded or curled pages have bent sides, so each corner is placed using the
  // stretch of edge next to it: every side gets a line near each of its two ends.
  const starts = [], ends = [], supports = [], bends = [], edgePts = [];
  for (let s = 0; s < 4; s++) {
    const a = q[s], b = q[(s + 1) % 4], len = dist(a, b);
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
    let nx = -dy, ny = dx;
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; } // outward
    const N = clamp(Math.round(len / 5), 20, 160), pts = [];
    for (let k = 0; k < N; k++) {
      const t = 0.06 + 0.88 * k / (N - 1), px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      let best = 0, bo = 0;
      const resp = [];
      for (let o = -D; o <= D; o += 1) {
        const v = response(px, py, nx, ny, o);
        resp.push(v);
        if (v > best) { best = v; bo = o; }
      }
      if (best < 22) continue;
      const j = resp.indexOf(best);
      if (j > 0 && j < resp.length - 1) { // sub-pixel peak
        const l = resp[j - 1], r = resp[j + 1], den = l - 2 * best + r;
        if (den < 0) bo += 0.5 * (l - r) / den;
      }
      pts.push([px + nx * bo, py + ny * bo, t, bo]); // position, place along the side, offset from it
    }
    const dir = [dx, dy], rough = { p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: dir };
    const whole = ransac(pts, len, dir, Math.max(8, N * 0.3));
    const fallback = whole ? whole.line : rough;
    const piece = (lo, hi, span) => ransac(pts.filter((p) => p[2] >= lo && p[2] <= hi), len * span, dir, Math.max(5, N * 0.1));
    const sb = withFolds && pts.length >= 16 ? findBends(pts, a, [dx, dy], [nx, ny], len, tol) : [];
    if (sb.length) {
      // Folded side: straight pieces between the bends; corners use the end pieces.
      const cuts = [0, ...sb.map((p) => p[2]), 1], lines = [];
      let n = 0;
      for (let i = 0; i + 1 < cuts.length; i++) {
        const r = piece(cuts[i], cuts[i + 1], (cuts[i + 1] - cuts[i]) * 0.5);
        lines.push(r ? r.line : fallback); n += r ? r.n : 0;
      }
      starts.push(lines[0]); ends.push(lines[lines.length - 1]);
      supports.push(Math.max(whole ? whole.n : 0, n) / N);
    } else {
      // Straight or gently curled side: a line near each end.
      const s0 = piece(0, 0.45, 0.4), s1 = piece(0.55, 1, 0.4);
      starts.push(s0 ? s0.line : fallback); ends.push(s1 ? s1.line : fallback);
      supports.push(Math.max(whole ? whole.n : 0, (s0 ? s0.n : 0) + (s1 ? s1.n : 0)) / N);
    }
    bends.push(sb); edgePts.push(pts);
  }
  const quad = [];
  for (let s = 0; s < 4; s++) {
    const p = intersect(ends[(s + 3) % 4], starts[s]);
    if (!p || dist(p, q[s]) > 0.05 * diag) return null;
    quad.push(p);
  }
  if (!isConvex(quad)) return null;
  return { quad, rough: q, folds: pairFolds(bends), edgePts, bends, sides: supports.map((v) => +v.toFixed(2)), support: supports.reduce((x, y) => x + y, 0) / 4, area: polyArea(quad) };
}

// Models one side's edge as a continuous line that may bend at 1 or 2 places (a page
// folded in half or in three) and keeps the simplest model that explains the edge;
// each bend has to earn its place. Fitting the bent line as one continuous piece
// pins down where it bends far better than crossing two separately fitted lines.
// Returns the bend points [x, y, t] in order along the side (t = 0..1).
function findBends(pts, a, dir, nrm, len, tol) {
  const n = pts.length, c2 = (2 * tol) ** 2;
  const U = pts.map((p) => p[2] * len), V = pts.map((p) => p[3]); // along the side, offset from it
  // Least squares for v = c0 + c1*u + sum_j cj*max(0, u - k_j), ignoring far-off points (clutter).
  const f = new Float64Array(4), use = new Uint8Array(n);
  const solve = (knots) => {
    const K = knots.length, m = 2 + K, w = m + 1;
    const basis = (u) => { f[0] = 1; f[1] = u; for (let j = 0; j < K; j++) f[2 + j] = u > knots[j] ? u - knots[j] : 0; };
    const at = (u) => { basis(u); let v = 0; for (let r = 0; r < m; r++) v += f[r] * coef[r]; return v; };
    let coef = null;
    use.fill(1);
    for (let pass = 0; pass < 3; pass++) {
      const A = new Float64Array(m * w);
      let cnt = 0;
      for (let i = 0; i < n; i++) {
        if (!use[i]) continue;
        basis(U[i]); cnt++;
        for (let r = 0; r < m; r++) { const fr = f[r]; for (let c = 0; c < m; c++) A[r * w + c] += fr * f[c]; A[r * w + m] += fr * V[i]; }
      }
      if (cnt < m + 2 || !(coef = gauss(A, m))) return null;
      for (let i = 0; i < n; i++) use[i] = (V[i] - at(U[i])) ** 2 < c2 ? 1 : 0;
    }
    let cost = 0;
    for (let i = 0; i < n; i++) cost += Math.min((V[i] - at(U[i])) ** 2, c2);
    const c = Array.from(coef);
    return { coef: c, cost, at: (u) => { let v = c[0] + c[1] * u; for (let j = 0; j < K; j++) if (u > knots[j]) v += c[2 + j] * (u - knots[j]); return v; } };
  };
  const u0 = U[0], u1 = U[n - 1], span = u1 - u0, gap = span * 0.12, steps = 40;
  const grid = []; for (let i = 0; i <= steps; i++) { const k = u0 + span * (0.1 + 0.8 * i / steps); grid.push(k); }
  const penalty = n * (0.3 * tol) ** 2;
  let best = { cost: (solve([]) || { cost: Infinity }).cost, knots: [] };
  for (const k of grid) { const r = solve([k]); if (r && r.cost + penalty < best.cost) best = { cost: r.cost + penalty, knots: [k] }; }
  for (const k1 of grid) for (const k2 of grid) {
    if (k2 - k1 < gap) continue;
    const r = solve([k1, k2]); if (r && r.cost + 2 * penalty < best.cost) best = { cost: r.cost + 2 * penalty, knots: [k1, k2] };
  }
  if (!best.knots.length) return [];
  // Fine-tune each bend position, one pixel at a time.
  const knots = best.knots.slice();
  for (let round = 0; round < 2; round++) {
    for (let j = 0; j < knots.length; j++) {
      let bk = knots[j], bc = Infinity;
      for (let k = knots[j] - span / steps; k <= knots[j] + span / steps; k += 1) {
        const ks = knots.slice(); ks[j] = k;
        const r = solve(ks); if (r && r.cost < bc) { bc = r.cost; bk = k; }
      }
      knots[j] = bk;
    }
  }
  const fit = solve(knots);
  if (!fit) return [];
  const out = [];
  for (let j = 0; j < knots.length; j++) {
    const ang = Math.atan(Math.abs(fit.coef[2 + j])) * 180 / Math.PI; // change of direction at this bend
    if (ang < 0.3 || ang > 20) return [];
    const k = knots[j], v = fit.at(k);
    out.push([a[0] + dir[0] * k + nrm[0] * v, a[1] + dir[1] * k + nrm[1] * v, k / len]);
  }
  return out.filter((p) => p[2] > 0.08 && p[2] < 0.92);
}
function gauss(A, m) { // solves an m x (m+1) augmented system stored row by row; null if singular
  const w = m + 1;
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r * w + c]) > Math.abs(A[p * w + c])) p = r;
    if (Math.abs(A[p * w + c]) < 1e-9) return null;
    if (p !== c) for (let k = 0; k < w; k++) { const t = A[c * w + k]; A[c * w + k] = A[p * w + k]; A[p * w + k] = t; }
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const fct = A[r * w + c] / A[c * w + c];
      for (let k = c; k < w; k++) A[r * w + k] -= fct * A[c * w + k];
    }
  }
  const x = new Float64Array(m);
  for (let i = 0; i < m; i++) x[i] = A[i * w + m] / A[i * w + i];
  return x;
}

// A fold shows as bends at matching heights on the left and right sides (a
// horizontal fold) or on the top and bottom sides (a vertical fold).
// Returns { axis: "h" | "v", lines: [[p, q], ...] } in reading order, or null.
function pairFolds(bends) {
  const flip = (list) => list.map((p) => [p[0], p[1], 1 - p[2]]).reverse();
  const pair = (A, B) => {
    const lines = [];
    for (const a of A) {
      let best = null;
      for (const b of B) if (Math.abs(a[2] - b[2]) < 0.2 && (!best || Math.abs(a[2] - b[2]) < Math.abs(a[2] - best[2]))) best = b;
      if (best && !lines.some((l) => l[1] === best)) lines.push([a, best]);
    }
    return lines.map(([a, b]) => [[a[0], a[1]], [b[0], b[1]]]);
  };
  const h = pair(flip(bends[3]), bends[1]); // left side runs bottom-up, right side top-down
  if (h.length) return { axis: "h", lines: h };
  const v = pair(bends[0], flip(bends[2]));
  return v.length ? { axis: "v", lines: v } : null;
}
function fitLine(pts) { // total least squares
  let mx = 0, my = 0;
  for (const p of pts) { mx += p[0]; my += p[1]; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) { const x = p[0] - mx, y = p[1] - my; sxx += x * x; sxy += x * y; syy += y * y; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: [mx, my], d: [Math.cos(ang), Math.sin(ang)] };
}
function intersect(l1, l2) {
  const den = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((l2.p[0] - l1.p[0]) * l2.d[1] - (l2.p[1] - l1.p[1]) * l2.d[0]) / den;
  return [l1.p[0] + l1.d[0] * t, l1.p[1] + l1.d[1] * t];
}

function gaussian5(a, w, h) { // separable [1 4 6 4 1] / 16, in place
  const t = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 2), x1 = Math.max(0, x - 1), x3 = Math.min(w - 1, x + 1), x4 = Math.min(w - 1, x + 2);
      t[r + x] = (a[r + x0] + 4 * a[r + x1] + 6 * a[r + x] + 4 * a[r + x3] + a[r + x4]) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 2) * w, y1 = Math.max(0, y - 1) * w, y3 = Math.min(h - 1, y + 1) * w, y4 = Math.min(h - 1, y + 2) * w, r = y * w;
    for (let x = 0; x < w; x++) a[r + x] = (t[y0 + x] + 4 * t[y1 + x] + 6 * t[r + x] + 4 * t[y3 + x] + t[y4 + x]) / 16;
  }
}

function canny(R, G, B, w, h) {
  const n = w * h, mag = new Float32Array(n), GX = new Float32Array(n), GY = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    let bm = -1, bx = 0, by = 0;
    for (const a of [R, G, B]) { // strongest gradient over the color channels
      const gx = a[i - w + 1] + 2 * a[i + 1] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - 1] - a[i + w - 1];
      const gy = a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1];
      const m = gx * gx + gy * gy;
      if (m > bm) { bm = m; bx = gx; by = gy; }
    }
    mag[i] = Math.sqrt(bm); GX[i] = bx; GY[i] = by;
  }
  // Non-maximum suppression: keep only the ridge of each edge.
  const nms = new Float32Array(n);
  let count = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = mag[i];
    if (m < 8) continue;
    const ax = Math.abs(GX[i]), ay = Math.abs(GY[i]);
    let a, b;
    if (ay <= ax * 0.4142) { a = mag[i - 1]; b = mag[i + 1]; }
    else if (ax <= ay * 0.4142) { a = mag[i - w]; b = mag[i + w]; }
    else if (GX[i] * GY[i] > 0) { a = mag[i - w - 1]; b = mag[i + w + 1]; }
    else { a = mag[i - w + 1]; b = mag[i + w - 1]; }
    if (m >= a && m >= b) { nms[i] = m; count++; }
  }
  if (!count) return new Uint8Array(n);
  const vals = new Float32Array(count);
  for (let i = 0, j = 0; i < n; i++) if (nms[i]) vals[j++] = nms[i];
  vals.sort();
  const high = Math.max(40, vals[Math.floor(count * 0.7)]), low = Math.max(20, high * 0.45);
  // Hysteresis: strong edges, plus weak ones connected to them.
  const out = new Uint8Array(n), stack = new Int32Array(n);
  let sp = 0;
  for (let i = 0; i < n; i++) if (nms[i] >= high) { out[i] = 1; stack[sp++] = i; }
  const nb = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  while (sp) {
    const i = stack[--sp];
    for (const d of nb) {
      const j = i + d;
      if (j >= 0 && j < n && !out[j] && nms[j] >= low) { out[j] = 1; stack[sp++] = j; }
    }
  }
  return out;
}

function morph(mask, w, h, r, isMax) { // square kernel, separable
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  const hit = isMax ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 1 - hit;
    for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) if (mask[y * w + k] === hit) { v = hit; break; }
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 1 - hit;
    for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) if (tmp[k * w + x] === hit) { v = hit; break; }
    out[y * w + x] = v;
  }
  return out;
}
const dilate = (m, w, h, r) => morph(m, w, h, r, true);
const erode = (m, w, h, r) => morph(m, w, h, r, false);

function floodFromBorder(pass, w, h) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n);
  let sp = 0;
  const seed = (i) => { if (pass[i] && !seen[i]) { seen[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (sp) {
    const i = stack[--sp], x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < n - w) seed(i + w);
  }
  return seen;
}

function biggestComponents(mask, w, h, count) {
  const n = w * h, lab = new Int32Array(n), stack = new Int32Array(n), sizes = [0];
  let cur = 0;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || lab[s]) continue;
    cur++; let sp = 0, size = 0;
    lab[s] = cur; stack[sp++] = s;
    while (sp) {
      const i = stack[--sp], x = i % w; size++;
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = cur; stack[sp++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = cur; stack[sp++] = i + 1; }
      if (i >= w && mask[i - w] && !lab[i - w]) { lab[i - w] = cur; stack[sp++] = i - w; }
      if (i < n - w && mask[i + w] && !lab[i + w]) { lab[i + w] = cur; stack[sp++] = i + w; }
    }
    sizes.push(size);
  }
  const ids = sizes.map((s, i) => [s, i]).slice(1).filter(([s]) => s > n * 0.04).sort((a, b) => b[0] - a[0]).slice(0, count);
  return ids.map(([, id]) => { const m = new Uint8Array(n); for (let i = 0; i < n; i++) if (lab[i] === id) m[i] = 1; return m; });
}

function otsu(v) {
  const hist = new Float64Array(256);
  for (let i = 0; i < v.length; i++) hist[v[i]]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sumB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = v.length - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

// Is this region shaped like a page? Returns { quad, score } or null.
function evaluateRegion(mask, w, h) {
  const n = w * h;
  // Fill holes (text, pictures on the page) so they don't count against it.
  const inv = new Uint8Array(n);
  for (let i = 0; i < n; i++) inv[i] = mask[i] ? 0 : 1;
  const out = floodFromBorder(inv, w, h);
  let area = 0, onBorder = 0;
  const pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (out[i]) continue;
    area++;
    const border = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (border || out[i - 1] || out[i + 1] || out[i - w] || out[i + w]) { pts.push([x + 0.5, y + 0.5]); if (border) onBorder++; }
  }
  if (area < n * 0.08 || pts.length < 4) return null;
  if (onBorder > pts.length * 0.3) return null;        // mostly the photo's own edge, not a page outline
  let hull = convexHull(pts);
  if (hull.length < 4) return null;
  hull = simplifyPolygon(hull, 16);
  const quad = maxAreaQuad(hull);
  if (!quad) return null;
  const qa = polyArea(quad);
  if (qa > n * 0.97 || qa < n * 0.08) return null;     // the whole photo, or too small
  const fit = Math.min(area, qa) / Math.max(area, qa);
  if (fit < 0.85) return null;                         // not a 4-sided shape
  for (let i = 0; i < 4; i++) {                        // angles must look like a photographed rectangle
    const a = quad[(i + 3) % 4], b = quad[i], c = quad[(i + 1) % 4];
    const cos = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (dist(a, b) * dist(c, b));
    const ang = Math.acos(clamp(cos, -1, 1)) * 180 / Math.PI;
    if (ang < 35 || ang > 145) return null;
  }
  return { quad, score: qa * fit ** 4 };
}

function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
const triArea = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
function polyArea(p) { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
function simplifyPolygon(p, max) { // drop the least important vertex until small enough
  p = p.slice();
  while (p.length > max) {
    let bi = 0, ba = Infinity;
    for (let i = 0; i < p.length; i++) {
      const a = triArea(p[(i - 1 + p.length) % p.length], p[i], p[(i + 1) % p.length]);
      if (a < ba) { ba = a; bi = i; }
    }
    p.splice(bi, 1);
  }
  return p;
}
function maxAreaQuad(p) {
  const m = p.length;
  if (m < 4) return null;
  let best = null, ba = -1;
  for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) for (let c = b + 1; c < m; c++) for (let d = c + 1; d < m; d++) {
    const q = [p[a], p[b], p[c], p[d]], ar = polyArea(q);
    if (ar > ba) { ba = ar; best = q; }
  }
  return best;
}

/* ---------- 2. Corner editor ---------- */
/* ---------- Geometry: straighten ---------- */

// Put the 4 points in order: top-left, top-right, bottom-right, bottom-left.
function orderCorners(pts) {
  const cx = pts.reduce((a, p) => a + p[0], 0) / 4, cy = pts.reduce((a, p) => a + p[1], 0) / 4;
  const sorted = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  sorted.forEach((p, i) => { if (p[0] + p[1] < sorted[start][0] + sorted[start][1]) start = i; });
  return sorted.slice(start).concat(sorted.slice(0, start)).map((p) => [p[0], p[1]]);
}

function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return false;
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

// Projective map from the unit square to quad q (Heckbert's closed form).
function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const h = (dx1 * dy3 - dx3 * dy1) / det;
  return {
    a: x1 - x0 + g * x1, b: x3 - x0 + h * x3, c: x0,
    d: y1 - y0 + g * y1, e: y3 - y0 + h * y3, f: y0, g, h,
  };
}

// True width/height of the photographed rectangle, undoing perspective with a pinhole
// camera model (Zhang & He, "Whiteboard scanning and image enhancement"). The focal
// length is estimated from the quad itself; when the photo is taken nearly straight-on
// that estimate is unstable and a typical phone value is used instead.
function perspectiveTerms(q, w, h) {
  const u0 = w / 2, v0 = h / 2;
  const m1 = [q[0][0], q[0][1], 1], m2 = [q[1][0], q[1][1], 1], m3 = [q[3][0], q[3][1], 1], m4 = [q[2][0], q[2][1], 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  return { u0, v0, n2: m2.map((v, i) => k2 * v - m1[i]), n3: m3.map((v, i) => k3 * v - m1[i]) };
}
// Camera focal length (pixels) implied by a photographed rectangle, or null if unreliable.
function focalLength(q, w, h) {
  const { u0, v0, n2: [a1, a2, a3], n3: [b1, b2, b3] } = perspectiveTerms(q, w, h), diag = Math.hypot(w, h);
  const f2 = -((a1 * b1 - (a1 * b3 + a3 * b1) * u0 + a3 * b3 * u0 * u0) + (a2 * b2 - (a2 * b3 + a3 * b2) * v0 + a3 * b3 * v0 * v0)) / (a3 * b3);
  const f = f2 > 0 ? Math.sqrt(f2) : NaN;
  return f > 0.25 * diag && f < 4 * diag ? f : null;
}
// True width / height of a photographed rectangle seen through a camera of focal length f.
function perspectiveRatio(q, w, h, f) {
  const { u0, v0, n2, n3 } = perspectiveTerms(q, w, h);
  const len2 = (v) => { const x = (v[0] - u0 * v[2]) / f, y = (v[1] - v0 * v[2]) / f; return x * x + y * y + v[2] * v[2]; };
  const r = Math.sqrt(len2(n2) / len2(n3));
  return isFinite(r) && r > 0.05 && r < 20 ? r : null;
}

// Splits the page into flat panels at its folds (one panel if it isn't folded).
function makePanels(q, folds) {
  const [tl, tr, br, bl] = q;
  if (!folds) return [q];
  const a = folds.lines.map((l) => l[0]), b = folds.lines.map((l) => l[1]);
  const panels = [];
  if (folds.axis === "h") { // stacked top to bottom
    const L = [tl, ...a, bl], R = [tr, ...b, br];
    for (let i = 0; i + 1 < L.length; i++) panels.push([L[i], R[i], R[i + 1], L[i + 1]]);
  } else { // side by side, left to right
    const T = [tl, ...a, tr], B = [bl, ...b, br];
    for (let i = 0; i + 1 < T.length; i++) panels.push([T[i], T[i + 1], B[i + 1], B[i]]);
  }
  return panels.every(isConvex) ? panels : [q];
}

// Size of the straightened page and where each panel goes in it.
function outputLayout(q, folds) {
  const sw = state.src.width, sh = state.src.height, diag = Math.hypot(sw, sh);
  const panels = makePanels(q, folds), vertical = panels.length > 1 && folds.axis === "v";
  // One camera took the photo: estimate its focal length from every flat panel.
  const fs = [q, ...panels].map((p) => focalLength(p, sw, sh)).filter(Boolean).sort((x, y) => x - y);
  const f = fs.length ? fs[fs.length >> 1] : 0.65 * diag;
  // Each panel's true shape; panels share the page width (or height for vertical folds).
  const shapes = panels.map((p) => perspectiveRatio(p, sw, sh, f) || Math.max(dist(p[0], p[1]), dist(p[3], p[2])) / Math.max(dist(p[0], p[3]), dist(p[1], p[2])));
  const across = vertical
    ? Math.max(...panels.map((p) => Math.max(dist(p[0], p[3]), dist(p[1], p[2]))))
    : Math.max(...panels.map((p) => Math.max(dist(p[0], p[1]), dist(p[3], p[2]))));
  let parts = shapes.map((r) => (vertical ? across * r : across / r)); // panel widths or heights
  const along = parts.reduce((x, y) => x + y, 0);
  let W = vertical ? along : across, H = vertical ? across : along;
  // Whole-page shape: a chosen paper size, or snap to A4 / US Letter when within a few percent.
  let r = W / H;
  const fixed = RATIOS[state.ratio];
  if (fixed) r = W > H ? fixed : 1 / fixed;
  else for (const std of [RATIOS.a4, RATIOS.letter]) for (const s of [std, 1 / std]) if (Math.abs(r / s - 1) < 0.035) r = s;
  const k0 = vertical ? (H * r) / W : W / r / H; // stretch along the folds' direction to reach r
  parts = parts.map((v) => v * k0);
  if (vertical) W *= k0; else H *= k0;
  // Keep at least the photo's resolution along the longest measured side, within MAX_OUT.
  const measured = Math.max(...q.map((p, i) => dist(p, q[(i + 1) % 4])));
  const k = Math.min(Math.max(1, measured / Math.max(W, H)), MAX_OUT / Math.max(W, H));
  W = Math.max(1, Math.round(W * k)); H = Math.max(1, Math.round(H * k));
  const rects = [];
  let acc = 0;
  parts.forEach((v, i) => {
    const start = Math.round(acc * k), end = i === parts.length - 1 ? (vertical ? W : H) : Math.round((acc + v) * k);
    rects.push(vertical ? [start, 0, end - start, H] : [0, start, W, end - start]);
    acc += v;
  });
  return { W, H, panels: panels.map((p, i) => ({ quad: p, rect: rects[i] })) };
}

function warp(layoutOut) {
  if (!state.srcData) state.srcData = state.src.getContext("2d").getImageData(0, 0, state.src.width, state.src.height);
  const { W, H, panels } = layoutOut;
  const out = new ImageData(W, H);
  for (const p of panels) warpPanel(out, p.quad, p.rect);
  return out;
}
function warpPanel(out, q, [rx, ry, rw, rh]) {
  const sw = state.src.width, sh = state.src.height, sd = state.srcData.data;
  const od = out.data, W = out.width;
  const { a, b, c, d, e, f, g, h } = squareToQuad(q);
  const maxX = sw - 1, maxY = sh - 1;
  for (let y = ry; y < ry + rh; y++) {
    const v = (y - ry + 0.5) / rh;
    let o = (y * W + rx) * 4;
    for (let x = rx; x < rx + rw; x++, o += 4) {
      const u = (x - rx + 0.5) / rw;
      const den = g * u + h * v + 1;
      let sx = (a * u + b * v + c) / den - 0.5;
      let sy = (d * u + e * v + f) / den - 0.5;
      if (sx < 0) sx = 0; else if (sx > maxX) sx = maxX;
      if (sy < 0) sy = 0; else if (sy > maxY) sy = maxY;
      const x0 = sx | 0, y0 = sy | 0;
      const fx = sx - x0, fy = sy - y0;
      const x1 = x0 < maxX ? x0 + 1 : x0, y1 = y0 < maxY ? y0 + 1 : y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      for (let k = 0; k < 3; k++) {
        const t = sd[i00 + k] + (sd[i10 + k] - sd[i00 + k]) * fx;
        const btm = sd[i01 + k] + (sd[i11 + k] - sd[i01 + k]) * fx;
        od[o + k] = t + (btm - t) * fy;
      }
      od[o + 3] = 255;
    }
  }
}

/* ---------- Looks (filters) ---------- */

// Estimates the color of the bare paper everywhere on the page, so shadows, uneven
// light and color casts can be removed. Works on blocks: each block's paper color is
// the average of its brightest pixels. Blocks that are not bare paper (colored bands,
// gray boxes, photos) are filled in from the paper around them.
function paperModel(img) {
  const { width: w, height: h, data: d } = img;
  const S = Math.max(8, Math.round(Math.max(w, h) / 48)); // block size
  const gw = Math.ceil(w / S), gh = Math.ceil(h / S), g = gw * gh;
  const PR = new Float32Array(g), PG = new Float32Array(g), PB = new Float32Array(g), PL = new Float32Array(g);
  const hist = new Uint32Array(256);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    const x0 = bx * S, y0 = by * S, x1 = Math.min(w, x0 + S), y1 = Math.min(h, y0 + S);
    hist.fill(0);
    let cnt = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const j = (y * w + x) * 4;
      hist[(77 * d[j] + 150 * d[j + 1] + 29 * d[j + 2]) >> 8]++; cnt++;
    }
    // Average of the pixels between the 50th and 92nd brightness percentile: skips the
    // ink, and isn't fooled by the brightest specks of camera noise.
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < cnt * 0.5) lo = v + 1; if (acc < cnt * 0.92) hi = v + 1; }
    let r = 0, gg = 0, b = 0, m = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const j = (y * w + x) * 4, l = (77 * d[j] + 150 * d[j + 1] + 29 * d[j + 2]) >> 8;
      if (l >= lo && l <= hi) { r += d[j]; gg += d[j + 1]; b += d[j + 2]; m++; }
    }
    const i = by * gw + bx;
    PR[i] = r / m; PG[i] = gg / m; PB[i] = b / m; PL[i] = 0.299 * PR[i] + 0.587 * PG[i] + 0.114 * PB[i];
  }
  // Which blocks show bare paper? Fit a smooth lighting surface (cubic in x and y)
  // to the block brightness, ignoring blocks well below it; shadows follow the
  // surface, while gray boxes, colored bands and photos fall below it or are colored.
  const sorted = Float32Array.from(PL).sort(), Lg = sorted[Math.floor(g * 0.9)];
  const ok = new Uint8Array(g), colored = new Uint8Array(g), basis = new Float64Array(10);
  // Overall paper color (under warm light, paper looks orange): judge color relative to it.
  let wr = 0, wg = 0, wb = 0, wn = 0;
  for (let i = 0; i < g; i++) if (PL[i] >= 0.85 * Lg) { wr += PR[i]; wg += PG[i]; wb += PB[i]; wn++; }
  wr /= wn; wg /= wn; wb /= wn;
  for (let i = 0; i < g; i++) {
    const r = PR[i] / wr, gg = PG[i] / wg, b = PB[i] / wb, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    colored[i] = (mx - mn) / Math.max(mx, 0.01) >= 0.12 || PL[i] < 0.35 * Lg ? 1 : 0;
    ok[i] = colored[i] ? 0 : 1;
  }
  const fillBasis = (bx, by) => {
    const X = (bx + 0.5) / gw * 2 - 1, Y = (by + 0.5) / gh * 2 - 1;
    basis.set([1, X, Y, X * X, X * Y, Y * Y, X * X * X, X * X * Y, X * Y * Y, Y * Y * Y]);
  };
  for (let it = 0; it < 4; it++) {
    const A = new Float64Array(10 * 11);
    let cnt = 0;
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      const i = by * gw + bx; if (!ok[i]) continue;
      fillBasis(bx, by); cnt++;
      for (let r = 0; r < 10; r++) { for (let c = 0; c < 10; c++) A[r * 11 + c] += basis[r] * basis[c]; A[r * 11 + 10] += basis[r] * PL[i]; }
    }
    if (cnt < 20) break;
    for (let r = 0; r < 10; r++) A[r * 11 + r] += 1e-6 * cnt; // keep it well-posed
    const coef = gauss(A, 10);
    if (!coef) break;
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      const i = by * gw + bx; fillBasis(bx, by);
      let fit = 0; for (let r = 0; r < 10; r++) fit += basis[r] * coef[r];
      ok[i] = !colored[i] && PL[i] >= 0.92 * fit ? 1 : 0;
    }
  }
  // Fill the other blocks from neighboring paper, growing inward.
  let left = ok.reduce((a, v) => a + (v ? 0 : 1), 0);
  if (left === g) { // nothing looked like paper: use the brightest blocks overall
    const idx = PL.indexOf(Lg); for (let i = 0; i < g; i++) { PR[i] = PR[idx]; PG[i] = PG[idx]; PB[i] = PB[idx]; ok[i] = 1; }
    left = 0;
  }
  while (left > 0) {
    const nxt = ok.slice();
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      const i = by * gw + bx; if (ok[i]) continue;
      let r = 0, gg = 0, b = 0, m = 0;
      for (let y = Math.max(0, by - 1); y <= Math.min(gh - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(gw - 1, bx + 1); x++) {
        const k = y * gw + x; if (ok[k]) { r += PR[k]; gg += PG[k]; b += PB[k]; m++; }
      }
      if (m) { PR[i] = r / m; PG[i] = gg / m; PB[i] = b / m; nxt[i] = 1; left--; }
    }
    ok.set(nxt);
  }
  for (const a of [PR, PG, PB]) for (let pass = 0; pass < 2; pass++) { // smooth out block steps
    const t = a.slice();
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      let s = 0, m = 0;
      for (let y = Math.max(0, by - 1); y <= Math.min(gh - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(gw - 1, bx + 1); x++) { s += t[y * gw + x]; m++; }
      a[by * gw + bx] = s / m;
    }
  }
  // Paper color at any pixel (bilinear between block centers), written into out[0..2].
  const at = (x, y, out) => {
    const fx = clamp((x + 0.5) / S - 0.5, 0, gw - 1), fy = clamp((y + 0.5) / S - 0.5, 0, gh - 1);
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1), ax = fx - x0, ay = fy - y0;
    const i00 = y0 * gw + x0, i10 = y0 * gw + x1, i01 = y1 * gw + x0, i11 = y1 * gw + x1;
    for (let c = 0; c < 3; c++) {
      const P = c === 0 ? PR : c === 1 ? PG : PB;
      const top = P[i00] + (P[i10] - P[i00]) * ax, bot = P[i01] + (P[i11] - P[i01]) * ax;
      out[c] = Math.max(20, top + (bot - top) * ay);
    }
  };
  return { at };
}

const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// Looks: "original" (as photographed), "magic" (color, clean white paper, black text,
// vivid color print), "gray" (same, in grays), "bw" (crisp black on white).
function applyFilter(img, mode) {
  if (mode === "original") return img;
  const { width: w, height: h, data: d } = img, n = w * h;
  const pm = paperModel(img), bg = [0, 0, 0];
  // 1) Brightness relative to the paper (1 = paper, lower = ink), kept as 16-bit.
  const K = 16000, Ln = new Uint16Array(n);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    pm.at(x, y, bg);
    const j = i * 4;
    const v = 0.299 * d[j] / bg[0] + 0.587 * d[j + 1] / bg[1] + 0.114 * d[j + 2] / bg[2];
    Ln[i] = Math.min(65535, v * K);
  }
  // 2) Sharpen it a little (unsharp mask) so text edges look crisp.
  const blur = Ln.slice(), tmp = new Uint16Array(n);
  const passes = w * h > 4e6 ? 2 : 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) tmp[r + x] = (blur[r + Math.max(0, x - 1)] + 2 * blur[r + x] + blur[r + Math.min(w - 1, x + 1)]) >> 2; }
    for (let y = 0; y < h; y++) { const r0 = Math.max(0, y - 1) * w, r1 = y * w, r2 = Math.min(h - 1, y + 1) * w; for (let x = 0; x < w; x++) blur[r1 + x] = (tmp[r0 + x] + 2 * tmp[r1 + x] + tmp[r2 + x]) >> 2; }
  }
  const amount = 0.7;
  // 3) Tone curves. Neutral ink (text, lines) goes firmly to black on white paper;
  //    colored print (stamps, logos, bands) keeps its color, a bit richer.
  const ink = (v) => Math.pow(clamp((v - 0.25) / 0.67, 0, 1), 1.6);
  const soft = (v) => Math.pow(clamp((v - 0.08) / 0.85, 0, 1), 1.2);
  const out = new ImageData(w, h), o = out.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const j = i * 4, ln = Ln[i] / K, sharp = amount * (ln - blur[i] / K), ls = ln + sharp;
    pm.at(x, y, bg);
    const rn = d[j] / bg[0], gn = d[j + 1] / bg[1], bn = d[j + 2] / bg[2];
    const color = smooth01((Math.max(rn, gn, bn) - Math.min(rn, gn, bn) - 0.07) / 0.09); // 0 = neutral ink, 1 = colored
    if (mode === "bw") {
      // colored ink (stamps, signatures) counts as ink even when pale; light color
      // areas (highlighter, tinted boxes) stay white so their text remains readable
      const inkish = color * clamp((1 - ls) / 0.4, 0, 1);
      o[j] = o[j + 1] = o[j + 2] = 255 * smooth01((ls - 0.2 * inkish - 0.6) / 0.16);
    } else {
      const vi = ink(ls);
      if (mode === "gray") {
        o[j] = o[j + 1] = o[j + 2] = 255 * (vi + (soft(ls) - vi) * color);
      } else if (color === 0) {
        o[j] = o[j + 1] = o[j + 2] = 255 * vi;
      } else {
        let r = soft(rn + sharp), g = soft(gn + sharp), b = soft(bn + sharp);
        const L = 0.299 * r + 0.587 * g + 0.114 * b, s = 1.15;
        r = L + (r - L) * s; g = L + (g - L) * s; b = L + (b - L) * s;
        o[j] = 255 * (vi + (r - vi) * color); o[j + 1] = 255 * (vi + (g - vi) * color); o[j + 2] = 255 * (vi + (b - vi) * color);
      }
    }
    o[j + 3] = 255;
  }
  return out;
}


export { detectDocument, orderCorners, isConvex };
// src : toile de la photo ; coins : 4 points ; plis : ce que detectDocument a trouvé, ou null
export function redresser(src, coins, plis) {
  Object.assign(state, { src, srcData: null });
  try { return applyFilter(warp(outputLayout(coins, plis)), 'gray'); } finally { state.src = state.srcData = null; }
}

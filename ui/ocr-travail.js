// Lecture d'une page, hors ligne, dans un fil à part. Un premier modèle trouve les lignes,
// même courbes ; chaque ligne est mise à plat ; un second modèle la lit (PP-OCR, licence Apache 2.0).
import * as ort from '/lecture/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = '/lecture/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2))) : 1;
ort.env.logLevel = 'error';
let pret = null;

async function preparer() {
  const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const [lignes, texte, dico] = await Promise.all([ort.InferenceSession.create('/lecture/lignes.onnx', opt), ort.InferenceSession.create('/lecture/texte.onnx', opt), fetch('/lecture/lettres.json').then(r => r.json())]);
  // Un compte rendu français n'a pas de caractères chinois : on ne garde que les lettres utiles
  const garde = [0]; const signes = ['']; // 0 = « rien »
  const bon = /^[\x21-\x7eÀ-ÖØ-öø-ÿŒœŸ°²³µ€«»’‘“”–—•…×±≤≥→]$/;
  dico.forEach((c, i) => { if (bon.test(c)) { garde.push(i + 1); signes.push(c); } });
  garde.push(dico.length + 1); signes.push(' ');
  return { lignes, texte, garde, signes, classes: dico.length + 2 };
}

/* ---------- Trouver les lignes ---------- */

async function trouver(s, img, W, H, cote) {
  const k = Math.min(1.6, cote / Math.max(W, H)), w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32);
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, n = w * h, t = new Float32Array(n * 3), m = [.485, .456, .406], e = [.229, .224, .225];
  for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) t[q * n + i] = (d[i * 4 + 2 - q] / 255 - m[q]) / e[q];
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, h, w]) });
  return { p: r[s.outputNames[0]].data, w, h, kx: W / w, ky: H / h };
}

// Chaque tache claire est une ligne. On suit son milieu, colonne par colonne.
function taches({ p, w, h }) {
  const vu = new Uint8Array(w * h), pile = new Int32Array(w * h), out = [];
  for (let i0 = 0; i0 < w * h; i0++) {
    if (vu[i0] || p[i0] < .3) continue;
    let n = 0, tete = 0, somme = 0, x0 = w, x1 = 0; pile[n++] = i0; vu[i0] = 1;
    while (tete < n) {
      const i = pile[tete++], x = i % w, y = (i / w) | 0; somme += p[i]; if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (x > 0 && !vu[i - 1] && p[i - 1] >= .3) { vu[i - 1] = 1; pile[n++] = i - 1; } if (x < w - 1 && !vu[i + 1] && p[i + 1] >= .3) { vu[i + 1] = 1; pile[n++] = i + 1; }
      if (y > 0 && !vu[i - w] && p[i - w] >= .3) { vu[i - w] = 1; pile[n++] = i - w; } if (y < h - 1 && !vu[i + w] && p[i + w] >= .3) { vu[i + w] = 1; pile[n++] = i + w; }
    }
    if (n < 12 || somme / n < .5) continue;
    const L = x1 - x0 + 1, haut = new Float32Array(L).fill(1e9), bas = new Float32Array(L).fill(-1);
    for (let j = 0; j < n; j++) { const x = pile[j] % w - x0, y = (pile[j] / w) | 0; if (y < haut[x]) haut[x] = y; if (y > bas[x]) bas[x] = y; }
    const ep = []; for (let x = 0; x < L; x++) if (bas[x] >= 0) ep.push(bas[x] - haut[x] + 1); ep.sort((a, b) => a - b);
    const e = ep[ep.length >> 1]; if (e < 2) continue;
    const xs = [], ys = []; for (let x = 0; x < L; x++) if (bas[x] >= 0) { xs.push(x + x0); ys.push((haut[x] + bas[x]) / 2 + .5); }
    out.push({ x0, x1: x1 + 1, e, f: courbe(xs, ys, L > e * 14 ? 4 : L > e * 5 ? 2 : 1) });
  }
  return out;
}

// Courbe lisse qui passe au milieu de la ligne (moindres carrés, puis sans les points aberrants)
function courbe(xs, ys, deg) {
  const a = xs[0], b = Math.max(1, xs[xs.length - 1] - a), m = deg + 1; let poids = new Float32Array(xs.length).fill(1), c;
  for (let tour = 0; tour < 3; tour++) {
    const A = Array.from({ length: m }, () => new Float64Array(m + 1));
    for (let i = 0; i < xs.length; i++) { if (!poids[i]) continue; const t = (xs[i] - a) / b * 2 - 1, P = [1]; for (let k = 1; k < m; k++) P.push(P[k - 1] * t); for (let r = 0; r < m; r++) { for (let k = 0; k < m; k++) A[r][k] += P[r] * P[k]; A[r][m] += P[r] * ys[i]; } }
    for (let r = 0; r < m; r++) A[r][r] += 1e-6 * xs.length;
    for (let i = 0; i < m; i++) { let q = i; for (let r = i + 1; r < m; r++) if (Math.abs(A[r][i]) > Math.abs(A[q][i])) q = r; [A[i], A[q]] = [A[q], A[i]]; for (let r = 0; r < m; r++) if (r !== i) { const z = A[r][i] / A[i][i]; for (let k = i; k <= m; k++) A[r][k] -= z * A[i][k]; } }
    c = A.map((r, i) => r[m] / r[i]);
    const g = x => { const t = (x - a) / b * 2 - 1; let v = 0; for (let k = m - 1; k >= 0; k--) v = v * t + c[k]; return v; };
    const res = xs.map((x, i) => Math.abs(ys[i] - g(x))), s = [...res].sort((x, y) => x - y)[Math.floor(res.length * .8)] * 2.5 + .6; poids = res.map(v => v < s ? 1 : 0);
    if (tour === 2) return g;
  }
}

/* ---------- Mettre une ligne à plat, puis la lire ---------- */

const HT = 48;
function aplatir(px, W, H, l, g) { // suit la courbe : le texte ressort droit, 48 points de haut
  const e = l.e * g.ky, ht = e * 2.25, marge = e * .75, X0 = l.x0 * g.kx - marge, X1 = l.x1 * g.kx + marge, y = X => l.f(Math.min(l.x1, Math.max(l.x0, X / g.kx))) * g.ky;
  const long = [0], pas = Math.max(1, (X1 - X0) / 200), xs = [X0]; for (let X = X0 + pas; X <= X1 + pas * .5; X += pas) { long.push(long.at(-1) + Math.hypot(pas, y(X) - y(X - pas))); xs.push(X); }
  const w = Math.max(16, Math.min(3200, Math.round(long.at(-1) * HT / ht))), t = new Float32Array(3 * HT * w), pos = new Float32Array(w); let j = 0;
  for (let i = 0; i < w; i++) {
    const s = (i + .5) / w * long.at(-1); while (j < long.length - 2 && long[j + 1] < s) j++;
    const X = xs[j] + (s - long[j]) / (long[j + 1] - long[j] || 1) * pas, Y = y(X), p = (y(X + 2) - y(X - 2)) / 4, n = Math.hypot(1, p); pos[i] = X;
    for (let r = 0; r < HT; r++) {
      const d = ((r + .5) / HT - .5) * ht, fx = Math.min(W - 1.01, Math.max(0, X - d * p / n - .5)), fy = Math.min(H - 1.01, Math.max(0, Y + d / n - .5)), a = fx | 0, b = fy | 0, u = fx - a, v = fy - b, q = (b * W + a) * 4, z = q + W * 4;
      for (let c = 0; c < 3; c++) { const k = 2 - c; t[(c * HT + r) * w + i] = ((px[q + k] * (1 - u) + px[q + 4 + k] * u) * (1 - v) + (px[z + k] * (1 - u) + px[z + 4 + k] * u) * v) / 127.5 - 1; }
    }
  }
  return { t, w, pos, ht };
}

function decoder(d, off, T, m, w, pos) { // le caractère le plus probable à chaque pas
  const mots = []; let avant = 0, cour = null;
  for (let t = 0; t < T; t++) {
    const o = off + t * m.classes; let b = 0, v = -1; for (let k = 0; k < m.garde.length; k++) { const q = d[o + m.garde[k]]; if (q > v) { v = q; b = k; } }
    if (b && b !== avant) {
      const c = m.signes[b], X = pos[Math.min(w - 1, Math.floor((t + .5) / T * w))];
      if (c === ' ') cour = null; else { if (!cour) mots.push(cour = { t: '', c: [], x0: X, x1: X }); cour.t += c; cour.c.push(v); cour.x1 = X; }
    } else if (b && b === avant && cour) cour.c[cour.c.length - 1] = Math.max(cour.c.at(-1), v);
    avant = b;
  }
  return mots;
}

async function lire({ image, cote = 1920, max }) {
  const m = await (pret ||= preparer()), W = image.width, H = image.height, c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(image, 0, 0); const px = x.getImageData(0, 0, W, H).data;
  const g = await trouver(m.lignes, c, W, H, cote), out = []; let L = taches(g);
  if (max) L = L.sort((a, b) => (b.x1 - b.x0) / b.e - (a.x1 - a.x0) / a.e).slice(0, max); // un simple coup d'œil
  postMessage({ etape: 'lignes', n: L.length });
  let fait = 0;
  for (const l of L) {
    const a = aplatir(px, W, H, l, g); if (a.w < 16) continue;
    const r = await m.texte.run({ [m.texte.inputNames[0]]: new ort.Tensor('float32', a.t, [1, 3, HT, a.w]) }), s = r[m.texte.outputNames[0]];
    const mots = decoder(s.data, 0, s.dims[1], m, a.w, a.pos); fait++; if (fait % 6 === 0) postMessage({ etape: 'texte', fait, n: L.length }); if (!mots.length) continue;
    const y = X => l.f(X / g.kx) * g.ky, conf = mots.flatMap(q => q.c).reduce((p, q, _, z) => p + q / z.length, 0); if (conf < .45) continue;
    out.push({ y: y((l.x0 + l.x1) / 2 * g.kx), x: l.x0 * g.kx, x1: l.x1 * g.kx, yg: y(l.x0 * g.kx), yd: y(l.x1 * g.kx), h: l.e * g.ky * 1.7, conf, mots: mots.map(q => { const Y = y((q.x0 + q.x1) / 2), b = a.ht; return { t: q.t, conf: Math.min(...q.c) * 100, moy: q.c.reduce((p, z) => p + z, 0) / q.c.length * 100, x: Math.round(q.x0 - b * .3), y: Math.round(Y - b * .42), l: Math.round(q.x1 - q.x0 + b * .6), h: Math.round(b * .84) }; }) });
  }
  return out;
}

self.onmessage = async e => {
  try { postMessage({ fini: await lire(e.data) }); } catch (x) { postMessage({ erreur: String(x && x.message || x) }); }
};

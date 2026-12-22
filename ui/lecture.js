// Du fichier au texte : PDF avec texte, PDF scanné, ou photo.
import * as pdfjs from './pdf/pdf.mjs';
import { api } from './outils.js';
pdfjs.GlobalWorkerOptions.workerSrc = './pdf/pdf.worker.mjs';

const toile = (l, h) => { const c = document.createElement('canvas'); c.width = Math.round(l); c.height = Math.round(h); return c; };

// Efface les ombres d'une photo : chaque pixel est comparé au fond qui l'entoure.
export function nettoyer(src, tour = 0) {
  const W = src.width, H = src.height, quart = tour % 2, l0 = quart ? H : W;
  const k = Math.min(Math.max(2300 / l0, 0.4), 3), c = toile((quart ? H : W) * k, (quart ? W : H) * k), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(tour * Math.PI / 2); x.imageSmoothingQuality = 'high'; x.drawImage(src, -W * k / 2, -H * k / 2, W * k, H * k); x.setTransform(1, 0, 0, 1, 0, 0);
  const p = toile(Math.max(8, c.width / 28), Math.max(8, c.height / 28)), y = p.getContext('2d', { willReadFrequently: true });
  y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, p.width, p.height);
  const d = x.getImageData(0, 0, c.width, c.height), a = d.data, f = y.getImageData(0, 0, p.width, p.height).data, w = p.width, hh = p.height;
  const g = new Float32Array(w * hh); for (let i = 0; i < g.length; i++) g[i] = f[i * 4] * .3 + f[i * 4 + 1] * .59 + f[i * 4 + 2] * .11;
  const m = new Float32Array(g.length); // le plus clair du voisinage = le papier
  for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) { let v = 0; for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) { const q = Math.min(hh - 1, Math.max(0, j + b)) * w + Math.min(w - 1, Math.max(0, i + e)); if (g[q] > v) v = g[q]; } m[j * w + i] = v; }
  for (let j = 0; j < c.height; j++) { const fy = Math.min(hh - 1.001, j / c.height * hh), jy = fy | 0, ty = fy - jy, jz = Math.min(hh - 1, jy + 1);
    for (let i = 0; i < c.width; i++) { const fx = Math.min(w - 1.001, i / c.width * w), ix = fx | 0, tx = fx - ix, iz = Math.min(w - 1, ix + 1);
      const fond = (m[jy * w + ix] * (1 - tx) + m[jy * w + iz] * tx) * (1 - ty) + (m[jz * w + ix] * (1 - tx) + m[jz * w + iz] * tx) * ty;
      const q = (j * c.width + i) * 4, v = a[q] * .3 + a[q + 1] * .59 + a[q + 2] * .11, r = Math.max(0, Math.min(255, (v / Math.max(40, fond) - .28) / .6 * 255));
      a[q] = a[q + 1] = a[q + 2] = r; } }
  x.putImageData(d, 0, 0); return c;
}

function lignesTsv(tsv) {
  const lignes = []; let id = '', cour = null;
  for (const l of tsv.split('\n').slice(1)) {
    const c = l.split('\t'); if (c.length < 12 || c[0] !== '5') continue;
    const t = c.slice(11).join('\t').trim(); if (!t) continue;
    const k = c.slice(1, 5).join('.');
    if (k !== id) { cour = { bloc: c[2] + '.' + c[3], mots: [] }; lignes.push(cour); id = k; }
    cour.mots.push({ t, conf: +c[10], x: +c[6], y: +c[7], l: +c[8], h: +c[9] });
  }
  return lignes;
}

export async function lireImage(image, tour, signal) {
  const c = nettoyer(image, tour);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const { tsv } = await api('photo', blob, 'POST', signal);
  const L = lignesTsv(tsv); let texte = '', bloc = null; const mots = [];
  let prec = null;
  for (const l of L) {
    const suite = prec && !/[.:;!?]$/.test(prec.mots.at(-1).t) && /^[\p{Ll}\d(]/u.test(l.mots[0].t);
    if (bloc !== null && l.bloc !== bloc && !suite) texte += '\n'; bloc = l.bloc; prec = l;
    l.mots.forEach((m, i) => { if (i) texte += ' '; mots.push({ ...m, pos: texte.length, avant: texte.slice(-14) }); texte += m.t; });
    texte += '\n';
  }
  const conf = mots.length ? mots.reduce((s, m) => s + m.conf, 0) / mots.length : 0;
  return { texte: texte.trim(), mots, conf, apercu: c.toDataURL('image/jpeg', .8), toile: c, image, tour, ocr: true };
}

// Remet les morceaux de texte d'un PDF en lignes
function lignesPdf(items) {
  const l = [];
  for (const i of items) {
    if (!i.str || !i.str.trim()) continue;
    const x = i.transform[4], y = i.transform[5], t = Math.abs(i.transform[3]) || i.height || 10;
    let q = l.find(o => Math.abs(o.y - y) < Math.max(2, t * .4)); if (!q) l.push(q = { y, t, m: [] });
    q.m.push({ x, f: x + i.width, s: i.str });
  }
  l.sort((a, b) => b.y - a.y); let out = '', py = null;
  for (const q of l) {
    q.m.sort((a, b) => a.x - b.x); let s = '', f = null;
    for (const m of q.m) { if (f !== null && m.x - f > q.t * .16 && !/\s$/.test(s)) s += m.x - f > q.t * 5 ? '   ' : ' '; s += m.s; f = m.f; }
    if (py !== null && py - q.y > q.t * 2.1) out += '\n'; out += s.trim() + '\n'; py = q.y;
  }
  return out.normalize('NFC').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').trim();
}

export async function lireFichier(f, dire, signal) {
  const pages = [];
  if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
    let doc;
    try { doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, standardFontDataUrl: './pdf/standard_fonts/', wasmUrl: './pdf/wasm/' }).promise; }
    catch (e) { throw new Error(e.name === 'PasswordException' ? `« ${f.name} » est protégé par un mot de passe. Ouvrez-le, enregistrez-en une copie sans mot de passe, puis ajoutez-la.` : `« ${f.name} » n’a pas pu être ouvert.`); }
    for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
      signal?.throwIfAborted(); dire(`Lecture de la page ${n} sur ${doc.numPages}…`);
      const p = await doc.getPage(n), t = lignesPdf((await p.getTextContent()).items);
      const large = t.replace(/\s/g, '').length < 60, v = p.getViewport({ scale: large ? 3.4 : 1.7 }), c = toile(v.width, v.height);
      await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
      if (large) { const r = await lireImage(c, 0, signal); if (r.texte.length > 20 || !t) { pages.push(r); continue; } }
      pages.push({ texte: t, apercu: c.toDataURL('image/jpeg', .82), mots: [], ocr: false });
    }
    doc.destroy?.(); return pages;
  }
  dire(`Lecture de la photo « ${f.name} »…`);
  let img; try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
  catch { throw new Error(/hei[cf]$/i.test(f.name) ? 'Ce PC ne sait pas ouvrir les photos HEIC de l’iPhone. Sur l’iPhone : Réglages, Apps, Photos, « Transférer sur Mac ou PC », Automatique. Ou envoyez-vous la photo en JPEG.' : `« ${f.name} » n’est pas une image que Calque sait lire.`); }
  return [await lireImage(img, 0, signal)];
}

// Les nombres qui comptent, avec leur image, pour les relire d'un coup d'œil
export function aRelire(pages) {
  const out = [];
  pages.forEach((p, n) => p.mots.forEach((m, i) => {
    if (!/\d/.test(m.t)) return;
    const av = p.mots.slice(Math.max(0, i - 3), i).map(q => q.t).join(' '), ap = p.mots.slice(i + 1, i + 4).map(q => q.t).join(' ');
    const compte = /(?:mm|cm)\b/i.test(m.t + ' ' + ap) || /SUV|deauville|rads|contre|\bà$/i.test(av) || /^\W*\d{1,2}[/.]\d{1,2}[/.]\d{2,4}/.test(m.t);
    if (!compte && m.conf > 60) return;
    const a = p.mots[i - 1], b = p.mots[i + 1], memeL = q => q && Math.abs(q.y - m.y) < m.h;
    const x0 = Math.max(0, (memeL(a) ? a.x : m.x) - 6), x1 = Math.min(p.toile.width, (memeL(b) ? b.x + b.l : m.x + m.l) + 6), y0 = Math.max(0, m.y - 9), hh = m.h + 18;
    const c = toile(x1 - x0, hh); c.getContext('2d').drawImage(p.toile, x0, y0, x1 - x0, hh, 0, 0, x1 - x0, hh);
    out.push({ page: n, t: m.t, doute: m.conf < 80, img: c.toDataURL(), avant: m.avant, ordre: i });
  }));
  return out.slice(0, 60);
}

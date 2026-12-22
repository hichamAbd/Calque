// Du fichier au texte : PDF avec texte, PDF scanné, ou photo.
import * as pdfjs from './pdf/pdf.mjs';
import { api } from './outils.js';
import { redresser } from './redressement.js';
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

async function reconnaitre(c, psm, signal) {
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const { tsv } = await api('photo?psm=' + psm, blob, 'POST', signal), L = lignesTsv(tsv), m = L.flatMap(l => l.mots);
  // Note : ce qui ressemble à de vrais mots, lus avec assurance
  const bons = m.filter(x => x.conf > 65 && /^[\p{L}\d.,:;()'’/%-]{2,}$/u.test(x.t)).reduce((s, x) => s + x.t.length * x.conf / 100, 0);
  return { L, conf: m.length ? m.reduce((s, x) => s + x.conf, 0) / m.length : 0, bons };
}
// Le bord de la feuille laisse parfois un trait : on blanchit une fine marge
const enToile = d => { const c = toile(d.width, d.height), x = c.getContext('2d'), m = Math.round(Math.min(d.width, d.height) * .012); x.putImageData(d, 0, 0); x.lineWidth = m * 2; x.strokeStyle = '#fff'; x.strokeRect(0, 0, d.width, d.height); return c; };
function pivoter(src, tour, large) {
  const q = tour % 2, k = Math.min(1.6, large / (q ? src.height : src.width)), c = toile((q ? src.height : src.width) * k, (q ? src.width : src.height) * k), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.translate(c.width / 2, c.height / 2); x.rotate(tour * Math.PI / 2); x.scale(k, k); x.drawImage(src, -src.width / 2, -src.height / 2); return c;
}

// cadre : { coins, plis, tour } posé par l'utilisateur, ou rien pour une page déjà à plat
export async function lireImage(image, cadre, dire = () => {}, signal) {
  let tour = cadre?.tour || 0;
  const plat = cadre?.coins ? enToile(redresser(image, cadre.coins, cadre.plis)) : null;
  const page = t => plat ? pivoter(plat, t, 2480) : nettoyer(image, t);
  dire('Lecture du texte…');
  let c = page(tour), r = await reconnaitre(c, 4, signal);
  if (r.conf < 50) { // peut-être à l'envers ou couchée
    for (const t of [2, 1, 3]) { dire('La page semble tournée, nouvel essai…'); const c2 = page((tour + t) % 4), r2 = await reconnaitre(c2, 4, signal); if (r2.bons > r.bons * 1.5) { c = c2; r = r2; if (r.conf > 70) { tour = (tour + t) % 4; break; } } }
  }
  if (r.conf < 84) { // mise en page difficile : une autre façon de découper la page
    dire('Deuxième lecture, pour être plus sûr…'); const r2 = await reconnaitre(c, 6, signal); if (r2.bons > r.bons * 1.04) r = r2;
  }
  let texte = '', bloc = null, prec = null; const mots = [];
  for (const l of r.L) {
    if (l.mots.every(m => m.conf < 30) || l.mots.length === 1 && /^[^\d]$/.test(l.mots[0].t)) continue; // taches et traits
    const suite = prec && !/[.:;!?]$/.test(prec.mots.at(-1).t) && /^[\p{Ll}\d(]/u.test(l.mots[0].t);
    if (bloc !== null && l.bloc !== bloc && !suite) texte += '\n'; bloc = l.bloc; prec = l;
    l.mots.forEach((m, i) => { if (i) texte += ' '; mots.push({ ...m, pos: texte.length, avant: texte.slice(-14) }); texte += m.t; });
    texte += '\n';
  }
  return { texte: texte.trim(), mots, conf: r.conf, apercu: c.toDataURL('image/jpeg', .82), toile: c, image, cadre: { ...(cadre || {}), tour }, ocr: true };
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

// Ouvre un fichier. Rend des pages lues, ou des photos à redresser d'abord ({ aRedresser }).
export async function ouvrirFichier(f, dire, signal) {
  const pages = [];
  if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
    let doc;
    try { doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, standardFontDataUrl: './pdf/standard_fonts/', wasmUrl: './pdf/wasm/' }).promise; }
    catch (e) { throw new Error(e.name === 'PasswordException' ? `« ${f.name} » est protégé par un mot de passe. Ouvrez-le, enregistrez-en une copie sans mot de passe, puis ajoutez-la.` : `« ${f.name} » n’a pas pu être ouvert.`); }
    for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
      signal?.throwIfAborted(); dire(`Page ${n} sur ${doc.numPages}…`);
      const p = await doc.getPage(n), t = lignesPdf((await p.getTextContent()).items);
      const vide = t.replace(/\s/g, '').length < 60, v = p.getViewport({ scale: vide ? 3.4 : 1.7 }), c = toile(v.width, v.height);
      await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
      if (vide) { const r = await lireImage(c, null, s => dire(`Page ${n} sur ${doc.numPages} : ${s}`), signal); if (r.texte.length > 20 || !t) { pages.push(r); continue; } }
      pages.push({ texte: t, apercu: c.toDataURL('image/jpeg', .82), mots: [], ocr: false });
    }
    doc.destroy?.(); return pages;
  }
  let img; try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
  catch { throw new Error(/hei[cf]$/i.test(f.name) ? 'Ce PC ne sait pas ouvrir les photos HEIC de l’iPhone. Sur l’iPhone : Réglages, Apps, Photos, « Transférer sur Mac ou PC », Automatique. Ou envoyez-vous la photo en JPEG.' : `« ${f.name} » n’est pas une image que Calque sait lire.`); }
  const k = Math.min(1, 4200 / Math.max(img.width, img.height)), c = toile(img.width * k, img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return [{ aRedresser: c, nom: f.name }];
}

// Les nombres qui comptent, avec leur image, pour les relire d'un coup d'œil
export function aRelire(pages) {
  const out = [];
  pages.forEach((p, n) => p.mots.forEach((m, i) => {
    if (!/\d/.test(m.t)) return;
    const av = p.mots.slice(Math.max(0, i - 3), i).map(q => q.t).join(' '), ap = p.mots.slice(i + 1, i + 4).map(q => q.t).join(' ');
    const compte = /(?:mm|cm)\b/i.test(m.t + ' ' + ap) || /SUV|deauville|rads|contre|\bà$/i.test(av) || /^\W*\d{1,2}[/.]\d{1,2}[/.]\d{2,4}/.test(m.t);
    if (!compte) return;
    const a = p.mots[i - 1], b = p.mots[i + 1], memeL = q => q && Math.abs(q.y - m.y) < m.h;
    const x0 = Math.max(0, (memeL(a) ? a.x : m.x) - 6), x1 = Math.min(p.toile.width, (memeL(b) ? b.x + b.l : m.x + m.l) + 6), y0 = Math.max(0, m.y - 9), hh = m.h + 18;
    const c = toile(x1 - x0, hh); c.getContext('2d').drawImage(p.toile, x0, y0, x1 - x0, hh, 0, 0, x1 - x0, hh);
    const [, tete, coeur] = /^([^\d]*)(.*?)[.,;:)]*$/.exec(m.t); // sans la ponctuation autour
    out.push({ page: n, t: coeur, doute: m.conf < 80, img: c.toDataURL(), avant: m.avant + tete, ordre: i });
  }));
  return out.slice(0, 60);
}

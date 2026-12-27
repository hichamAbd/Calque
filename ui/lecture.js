// Du fichier au texte : PDF avec texte, PDF scanné, ou photo.
import * as pdfjs from './pdf/pdf.mjs';
import { redresser } from './redressement.js';
pdfjs.GlobalWorkerOptions.workerSrc = './pdf/pdf.worker.mjs';

const toile = (l, h) => { const c = document.createElement('canvas'); c.width = Math.round(l); c.height = Math.round(h); return c; };

/* ---------- Lecture ---------- */
let fil = null, repos;
export function lignesDe(c, dire = () => {}, signal, max) { // les lignes d'une page à plat, avec leurs mots
  clearTimeout(repos); fil ||= new Worker('/ocr-travail.js', { type: 'module' });
  return new Promise(async (ok, non) => {
    const finir = () => { signal?.removeEventListener('abort', arret); repos = setTimeout(() => { fil?.terminate(); fil = null; }, 45000); }; // rend la mémoire
    const arret = () => { fil?.terminate(); fil = null; finir(); non(new DOMException('', 'AbortError')); }; signal?.addEventListener('abort', arret);
    fil.onmessage = e => { const m = e.data; if (m.fini) { finir(); ok(m.fini); } else if (m.erreur) { finir(); console.warn(m.erreur); non(new Error('Cette page n’a pas pu être lue. Fermez d’autres programmes, puis réessayez.')); } else if (m.etape === 'texte') dire(`Lecture du texte, ligne ${m.fait} sur ${m.n}…`); };
    fil.onerror = e => { finir(); console.warn(e.message); non(new Error('La lecture des photos n’a pas pu démarrer. Réinstallez Calque.')); };
    const image = await createImageBitmap(c); fil.postMessage({ image, max }, [image]);
  });
}

// Remet les lignes dans l'ordre de lecture
export function composer(L) {
  if (!L.length) return { texte: '', mots: [], conf: 0 };
  const rangs = [], med = [...L].map(l => l.h).sort((a, b) => a - b)[L.length >> 1];
  for (const l of [...L].sort((a, b) => a.x - b.x)) {
    let r = null, d = 1e9; for (const q of rangs) { const f = q.at(-1), e = Math.abs(f.yd - l.yg); if (l.x > f.x1 - med && e < Math.min(f.h, l.h) * .55 && e < d) { d = e; r = q; } }
    r ? r.push(l) : rangs.push([l]);
  }
  rangs.sort((a, b) => a[0].yg - b[0].yg);
  let texte = '', prec = null; const mots = [];
  for (const r of rangs) {
    if (prec && r[0].yg - prec > med * 2.4) texte += '\n'; prec = r[0].yg;
    r.forEach((l, i) => { if (i) texte += l.x - r[i - 1].x1 > med * 3 ? '   ' : ' '; l.mots.forEach((m, k) => { if (k) texte += ' '; m.t = m.t.replace(/^(\D*\d{1,3})\.(\d{1,2})(?=\D*$)/, '$1,$2'); mots.push({ ...m, pos: texte.length, avant: texte.slice(-14) }); texte += m.t; }); });
    texte += '\n';
  }
  return { texte: texte.trim(), mots, conf: L.reduce((s, l) => s + l.conf * l.mots.length, 0) / L.reduce((s, l) => s + l.mots.length, 0) * 100 };
}

// Le bord de la feuille laisse parfois un trait : on blanchit une fine marge
const enToile = d => { const c = toile(d.width, d.height), x = c.getContext('2d'), m = Math.round(Math.min(d.width, d.height) * .012); x.putImageData(d, 0, 0); x.lineWidth = m * 2; x.strokeStyle = '#fff'; x.strokeRect(0, 0, d.width, d.height); return c; };
function pivoter(src, tour, large) {
  const q = tour % 2, k = Math.min(1.6, large / (q ? src.height : src.width)), c = toile((q ? src.height : src.width) * k, (q ? src.width : src.height) * k), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.translate(c.width / 2, c.height / 2); x.rotate(tour * Math.PI / 2); x.scale(k, k); x.drawImage(src, -src.width / 2, -src.height / 2); return c;
}

// cadre : { coins, plis, tour } posé par l'utilisateur, ou rien pour une page déjà à plat
export const mettreAPlat = (image, coins) => enToile(redresser(image, coins));
export async function lireImage(image, cadre, dire = () => {}, signal) {
  let tour = cadre?.tour || 0; dire('Mise à plat de la page…'); await new Promise(r => setTimeout(r, 20));
  const plat = cadre?.plat || (cadre?.coins ? mettreAPlat(image, cadre.coins) : null), page = t => pivoter(plat || image, t, 2480);
  // Un coup d'œil à quelques lignes dit si la page est dans le bon sens
  const vite = async t => { const l = (await lignesDe(page(t), () => {}, signal, 7)).filter(x => x.mots.length); return l.length ? l.reduce((s, x) => s + x.conf, 0) / l.length * Math.min(1, l.reduce((s, x) => s + x.x1 - x.x, 0) / l.reduce((s, x) => s + x.h, 0) / 12) : 0; };
  let note = await vite(tour); if (note < .9) for (const t of [2, 1, 3]) { dire('Recherche du sens de la page…'); const n = await vite((tour + t) % 4); if (n > note + .06) { note = n; tour = (tour + t) % 4; if (n > .93) break; } }
  const c = page(tour), r = composer(await lignesDe(c, dire, signal));
  return { ...r, apercu: c.toDataURL('image/jpeg', .82), toile: c, image, cadre: { ...(cadre || {}), tour, plat: null }, ocr: true };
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
// Garde les extraits utiles, puis libère les grandes images : dix photos tiendraient mal dans la mémoire
export function alleger(p, fichier) { if (p.toile) { p.relire = aRelire([p]); p.toile = null; } p.fichier = fichier; if (fichier) p.image = null; return p; }
export function aRelire(pages) {
  const out = [];
  pages.forEach((p, n) => p.relire ? out.push(...p.relire.map(m => ({ ...m, page: n }))) : p.mots.forEach((m, i) => {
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

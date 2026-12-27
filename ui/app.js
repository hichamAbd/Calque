import * as M from './engine/moteur.js';
import { EXAMENS, GLOSSAIRE } from './engine/lexique.js';
import * as RE from './engine/recit.js';
import { demandePassage, demandeHistoire, demandeQuestions, demander } from './engine/ia.js';
import { h, svg, bouton, api, annoncer, confirmer, taille, cle, pluriel } from './outils.js';

const app = document.getElementById('app');
const AUJ = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const VIDE = () => ({ v: 1, rapports: [], decisions: {}, ia: {}, questions: [], reglages: { auto: true } });
let D = VIDE(), E = {}, vue = 'frise', arg = null, demo = null, suivi = null, choix = null;
const doc = () => demo || D;

/* ---------- Données ---------- */
let file = Promise.resolve();
function garder() {
  if (demo) return Promise.resolve();
  const s = JSON.stringify(D);
  file = file.then(() => api('donnees', new Blob([s]), 'PUT')).catch(e => { if (e.code === 401) verrou(); else annoncer(e.message); });
  return file;
}
const recalculer = () => { suivi = M.suivre(doc().rapports, doc().decisions); };
const rap = id => doc().rapports.find(r => r.id === id);
const examenDate = r => `${M.examenDe(r.examen).nom} du ${M.dateFr(r.date)}`;

/* ---------- Démarrage, mot de passe ---------- */
async function demarrer() {
  new EventSource('/api/vivant');
  try { E = await api('etat'); } catch (e) { app.replaceChildren(h('.porte', h('.boite.feuille', h('h1', 'Calque'), h('p', e.message)))); return; }
  if (E.ouvert) return entrer();
  E.coffre ? ecranOuvrir() : ecranCreer();
}
const champMdp = (id, nom, aide, auto) => h('label.ch', nom, aide && h('small', aide), h('input', { type: 'password', id, autocomplete: auto || 'off', required: true }));
function ecranCreer() {
  const err = h('p.err', { role: 'alert' });
  const f = h('form.feuille', { onsubmit: async e => { e.preventDefault(); const a = f.querySelector('#a').value, b = f.querySelector('#b').value;
    if ([...a].length < 8) return err.textContent = 'Il faut au moins 8 caractères.'; if (a !== b) return err.textContent = 'Les deux mots de passe sont différents.';
    try { await api('creer', { Mdp: a }); entrer(); } catch (x) { err.textContent = x.message; } } },
    h('img', { src: 'icone.svg', alt: '' }), h('h1', 'Choisissez un mot de passe'),
    h('p.doux', 'Il chiffre vos comptes rendus sur ce PC. Personne ne peut le retrouver : si vous l’oubliez, il faudra tout effacer et remettre vos fichiers.'),
    champMdp('a', 'Mot de passe', 'Au moins 8 caractères'), champMdp('b', 'Encore une fois'), err, h('button.b.p', 'Continuer'));
  app.replaceChildren(h('.porte', f)); f.querySelector('#a').focus();
}
function ecranOuvrir(msg) {
  const err = h('p.err', { role: 'alert' }, msg || ''), b = h('button.b.p', 'Ouvrir');
  const f = h('form.feuille', { onsubmit: async e => { e.preventDefault(); b.disabled = true; try { await api('ouvrir', { Mdp: f.querySelector('#a').value }); entrer(); } catch (x) { err.textContent = x.message; b.disabled = false; f.querySelector('#a').select(); } } },
    h('img', { src: 'icone.svg', alt: '' }), h('h1', 'Calque'), champMdp('a', 'Mot de passe'), err, b,
    bouton('Mot de passe oublié', async () => { if (await confirmer('Tout effacer ?', 'Le mot de passe ne peut pas être retrouvé. Vous pouvez effacer les comptes rendus enregistrés et repartir de zéro avec vos fichiers d’origine.', 'Tout effacer', true)) { try { await api('effacer', {}); ecranCreer(); } catch (x) { err.textContent = x.message; } } }, 'nu'));
  app.replaceChildren(h('.porte', f)); f.querySelector('#a').focus();
}
async function verrou(msg) { arreterIA(); await file; await api('fermer', {}).catch(() => 0); D = VIDE(); demo = suivi = choix = lot = null; vue = 'frise'; arg = null; ecranOuvrir(msg); }
async function entrer() {
  D = Object.assign(VIDE(), await api('donnees')); E = await api('etat'); recalculer(); peindre(); suivreIA(); lancerIA();
}
let geste = Date.now(); for (const e of ['pointerdown', 'keydown', 'wheel', 'pointermove']) addEventListener(e, () => geste = Date.now(), { passive: true });
setInterval(() => { if (Date.now() - geste > 20 * 60e3 && document.querySelector('.cadre') && !travail && E.ia?.etape === '') verrou('Calque s’est verrouillé après 20 minutes sans activité.'); }, 15e3);

/* ---------- Cadre ---------- */
let ouvert = null; // la piste regardée de près
function aller(v, a = null) { if (abandon) { abandon.abort(); abandon = null; } vue = v; arg = a; choix = null; ouvert = null; peindre(); scrollTo(0, 0); lancerIA(); }
function peindre() {
  const d = doc(), y = scrollY, lien = (v, t, n) => h('button.l', { type: 'button', 'aria-current': vue === v || v === 'frise' && vue === 'rapport' ? 'page' : null, onclick: async () => { if (lot && !await confirmer('Quitter sans ajouter ?', 'Les comptes rendus lus ne sont pas encore sur la frise.', 'Quitter', true)) return; lot = null; aller(v); } }, t, n ? h('span', n) : null);
  const w = h('main.w' + (vue === 'frise' || vue === 'rapport' || vue === 'ajout' ? '.large' : ''));
  if (demo) w.append(h('.bandeau.feuille', h('p', h('b', 'Exemple fictif. '), 'Ces comptes rendus sont inventés et ne seront pas enregistrés.'), bouton('Quitter l’exemple', quitterDemo)));
  w.append(...[VUES[vue]()].flat(3).filter(Boolean));
  app.replaceChildren(h('.cadre', h('header.haut', h('.marque', h('img', { src: 'icone.svg', alt: '' }), h('span', 'Calque')),
    h('nav', { 'aria-label': 'Menu' }, lien('frise', 'Examens'), lien('questions', 'Questions au médecin', d.questions.filter(q => !q.fait).length), lien('reglages', 'Réglages')),
    h('div', { id: 'etatia' }), bouton('Verrouiller', async () => { if (lot && !await confirmer('Verrouiller sans ajouter ?', 'Les comptes rendus lus ne sont pas encore sur la frise.', 'Verrouiller', true)) return; verrou(); }, 'nu')), w));
  scrollTo(0, y); peindreEtatIA();
}
async function ouvrirDemo() {
  const r = await Promise.all(['a1', 'a2', 'a3'].map(async n => { const texte = await (await fetch(`exemple/${n}.txt`)).text(); return { id: n, texte, date: M.devinerDate(texte), examen: M.devinerExamen(texte), source: 'exemple' }; }));
  arreterIA(); demo = { ...VIDE(), rapports: r }; recalculer(); aller('frise');
}
function quitterDemo() { arreterIA(); demo = null; recalculer(); aller('frise'); }

/* ---------- Frise ---------- */
const extrait = (r, [a, b]) => rap(r).texte.slice(a, b).replace(/\s+/g, ' ').trim();
const phraseDe = x => x.f ? x.f.phrase : x.phrase;
const cleHist = r => 'h' + cle(M.indicationDe(r.texte) + '|' + M.conclusionDe(r.texte));

function frise(R, r) {
  return h('.frise.sans-impr', h('.rail', R.map(e => h('button.arret', { type: 'button', 'aria-current': e === r ? 'date' : null, onclick: () => aller('frise', e.id) }, h('i'), h('b', M.dateFr(e.date, 1)), h('span', M.examenDe(e.examen).nom))),
    demo ? null : h('button.arret.plus', { type: 'button', onclick: () => aller('ajout') }, h('i', '+'), h('b', 'Ajouter'), h('span', 'des examens'))));
}

/* Le corps, vu de face */
const CORPS = '<path class="peau" d="M150 6C171 6 185 23 185 47C185 65 178 80 168 89L169 104C171 113 183 118 199 123C221 129 232 140 236 162L249 260L256 334C257 345 243 349 239 338L220 264L207 190L204 252C203 276 210 300 213 330C218 366 216 400 211 440L201 552L166 552L157 454C156 442 154 436 150 436C146 436 144 442 143 454L134 552L99 552L89 440C84 400 82 366 87 330C90 300 97 276 96 252L93 190L80 264L61 338C57 349 43 345 44 334L51 260L64 162C68 140 79 129 101 123C117 118 129 113 131 104L132 89C122 80 115 65 115 47C115 23 129 6 150 6Z"/>'
  + '<g class="organes"><path d="M143 142c-17-4-33 16-37 46-3 22-4 42 0 50 12 0 27-6 36-14Z"/><path d="M157 142c17-4 33 16 37 46 3 22 4 42 0 50-11 0-22-5-29-12l-8-18Z"/><path d="M108 246c18-7 44-7 60 2-6 16-30 34-54 36-7-10-9-26-6-38Z"/><path d="M175 252c12-2 20 6 17 20-3 13-15 20-26 17 8-9 10-24 9-37Z"/><path d="M121 288c-9 0-13 9-11 19s8 14 14 10 5-10 3-14 3-15-6-15ZM179 288c9 0 13 9 11 19s-8 14-14 10-5-10-3-14-3-15 6-15Z"/><path d="M137 400c0-9 26-9 26 0s-5 16-13 16-13-7-13-16Z"/></g>';
const COUL = { grand: 'grand', nouveau: 'nouveau', mixte: 'grand', petit: 'petit', disparu: 'petit', stable: 'stable', vu: 'vu', absent: 'absent' };
function corps(L) {
  const pris = [], pts = [];
  for (const x of L) {
    if (x.d.classe === 'absent') continue; const p = RE.place(x.d.lieu); if (!p) continue;
    const f = x.p.points.at(-1).f, mm = f?.mm, r = mm ? Math.min(23, 5 + Math.sqrt(mm) * 1.75) : 9, av = x.p.comp?.mm && x.p.comp.mm.sens ? Math.min(25, 5 + Math.sqrt(x.p.comp.mm.avant) * 1.75) : 0;
    let [cx, cy] = p; const R0 = Math.max(r, 10);
    for (let k = 0; k < 40 && pris.some(q => Math.hypot(q[0] - cx, q[1] - cy) < q[2] + R0 + 1); k++) { const a = k * 2.4, e = 5 + k * 1.5; cx = p[0] + Math.cos(a) * e; cy = p[1] + Math.sin(a) * e; }
    pris.push([cx, cy, R0]); pts.push({ ...x, cx, cy, r, av });
  }
  const s = svg(`<svg viewBox="28 0 244 584" class="corps" role="group" aria-label="Où se trouvent les éléments, corps vu de face">${CORPS}<text class="cote" x="92" y="576" text-anchor="middle">côté droit</text><text class="cote" x="208" y="576" text-anchor="middle">côté gauche</text></svg>`);
  for (const q of pts) {
    const g = svg(`<svg><g class="pt ${COUL[q.d.classe]}${q.d.classe === 'disparu' ? ' parti' : ''}" tabindex="0" role="button"><circle class="zone" cx="${q.cx}" cy="${q.cy}" r="${Math.max(q.r, 15)}"/>${q.av ? `<circle class="avant" cx="${q.cx}" cy="${q.cy}" r="${q.av}"/>` : ''}<circle class="rond" cx="${q.cx}" cy="${q.cy}" r="${q.r}"/><text x="${q.cx}" y="${q.cy + 4}" text-anchor="middle">${q.n}</text></g></svg>`).firstElementChild;
    g.setAttribute('aria-label', `${q.n}. ${q.d.nom} ${q.d.ou} ${q.d.verbe}`); g.dataset.n = q.n; if (ouvert === q.p.id) g.classList.add('choisi');
    const f = () => ouvrir(q.p.id); g.onclick = f; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } };
    g.onpointerenter = () => lier(q.n, true); g.onpointerleave = () => lier(q.n, false); s.append(g);
  }
  return s;
}
const lier = (n, oui) => document.querySelectorAll(`[data-n="${n}"]`).forEach(e => e.classList.toggle('vise', oui));
let avantDetail = 0;
function ouvrir(id) {
  if (!ouvert) avantDetail = scrollY; ouvert = ouvert === id ? null : id; peindre(); lancerIA();
  const z = document.querySelector(innerWidth < 860 ? '.cote-recit' : '.scene-corps'); // le détail commence en haut ; au retour, on retrouve sa place
  if (!ouvert) scrollTo(0, avantDetail); else if (z) { const t = z.getBoundingClientRect().top + scrollY - 84; if (scrollY > t || innerWidth < 860) scrollTo(0, t); }
}

function etatExamen(id) { // l'état vu depuis cet examen : on ne regarde que lui et les précédents
  const i = suivi.tries.findIndex(r => r.id === id), T = suivi.tries.slice(0, i + 1), s = i === suivi.tries.length - 1 ? suivi : M.suivre(T, doc().decisions);
  const L = RE.trier(s.pistes.map(p => ({ p, d: RE.dire(p, i === 0) }))); L.forEach((x, k) => x.n = k + 1); return { L, i, prec: T[i - 1], s };
}

function ligne(x) {
  const { d } = x;
  return h('button.fait', { type: 'button', 'data-n': x.n, onclick: () => ouvrir(x.p.id), onpointerenter: () => lier(x.n, true), onpointerleave: () => lier(x.n, false) },
    h('span.num.' + COUL[d.classe] + (d.classe === 'disparu' ? '.parti' : ''), RE.place(d.lieu) && d.classe !== 'absent' ? x.n : '·'),
    h('span', `${d.nom}${d.ou ? ' ' + d.ou : ''} `, d.verbe && h('b.' + COUL[d.classe], d.verbe), d.chiffres.length ? h('span.ch', d.chiffres.join(', ')) : null));
}
const petitTitre = t => h('h3.pt3', t);

function vueFrise() {
  const R = suivi.tries;
  if (!R.length) return h('.vide', svg('<svg viewBox="0 0 512 440"><g transform="translate(0,-60)"><rect x="92" y="128" width="236" height="292" rx="20" fill="var(--feuille)" stroke="var(--trait)" stroke-width="3" transform="rotate(-9 210 274)"/><rect x="172" y="100" width="248" height="306" rx="20" fill="var(--feuille)" stroke="var(--trait)" stroke-width="3" transform="rotate(5 296 253)"/><circle class="c0" style="stroke-width:7;stroke-dasharray:22 17" cx="286" cy="262" r="98"/><circle class="c1" style="stroke-width:9" cx="286" cy="262" r="55"/></g></svg>'),
    h('h1', 'Comprendre un compte rendu, puis voir ce qui change'), h('p', 'Ajoutez un premier compte rendu : Calque raconte ce que dit le radiologue et le montre sur le corps. Avec le suivant, il montre ce qui a changé. Rien ne quitte ce PC.'),
    h('.rang', bouton('Ajouter un compte rendu', () => aller('ajout'), 'p'), bouton('Voir un exemple', ouvrirDemo)));
  const r = rap(arg) || R.at(-1); arg = r.id; const { L, i, prec, s } = etatExamen(r.id), choisi = L.find(x => x.p.id === ouvert);
  return [frise(R, r), h('.scene-corps', h('.cote-corps', corps(L)), h('.cote-recit', choisi ? detail(choisi, r, i, s) : recit(r, L, i, prec)))];
}

function recit(r, L, i, prec) {
  const concl = M.conclusionDe(r.texte), pourquoi = M.indicationDe(r.texte), a = doc().ia[cleHist(r)], out = [];
  out.push(h('p.sur', M.examenDe(r.examen).long), h('h1', M.dateFr(r.date)));
  // 1. L'histoire
  if (a?.simple) out.push(h('p.histoire', a.simple), h('p.par', 'Raconté par l’IA à partir de la conclusion du radiologue. Elle peut se tromper.'));
  else {
    if (pourquoi) out.push(petitTitre('Pourquoi cet examen'), h('p.histoire', maj(pourquoi)));
    if (concl) out.push(petitTitre('Ce que conclut le radiologue'), h('blockquote.histoire', concl), motsSous(concl));
    if (E.ia?.installee && !a && concl) out.push(h('p.par', D.reglages.auto ? 'L’IA prépare une version en mots simples…' : bouton('Raconter en mots simples', () => lancerIA(true), 'nu colle')));
    else if (a?.refus) out.push(h('p.par', 'L’IA n’a pas su le raconter de façon fiable : voici le texte d’origine.'));
    else if (!E.ia?.installee && concl) out.push(h('p.par', bouton('Installer l’IA pour l’avoir en mots simples', () => aller('reglages'), 'nu colle')));
  }
  // 2. Les faits
  const vus = L.filter(x => !['stable', 'absent'].includes(x.d.classe)), st = L.filter(x => x.d.classe === 'stable'), ab = L.filter(x => x.d.classe === 'absent');
  out.push(petitTitre(i ? 'Ce qui a changé' : 'Ce que le radiologue a vu'), h('p.bref', RE.enBref(L, !i, prec && 'le ' + M.dateFr(prec.date))));
  if (vus.length + st.length) out.push(h('.faits', [...vus, ...st].map(ligne)));
  if (ab.length) out.push(h('details.absents', h('summary', ab.length > 1 ? `${ab.length} éléments d’avant ne sont pas cités` : 'Un élément d’avant n’est pas cité'), h('p.note', 'Le radiologue n’en parle pas cette fois. Cela ne veut pas dire que c’est parti : cela peut être hors de la zone examinée, ou jugé sans importance.'), h('.faits', ab.map(ligne))));
  const sc = M.scores(r.texte); if (sc.length) out.push(h('p.note', { style: 'margin-top:16px' }, sc.map(x => `${x.nom} : ${x.val}`).join(' · '), '. ', explScore(sc[0].nom)));
  out.push(h('.rang.sans-impr', { style: 'margin-top:24px' }, bouton('Lire le texte du radiologue', () => aller('rapport', r.id)), !demo && bouton('Corriger', () => aller('ajout', r.id), 'nu'), !demo && bouton('Supprimer', () => supprimer(r), 'nu x')));
  return out;
}
const maj = s => s.charAt(0).toUpperCase() + s.slice(1);
const explScore = n => GLOSSAIRE.find(g => g.t === n)?.s || '';
const motsSous = t => { const m = RE.motsDe(t); return m.length ? h('details', h('summary', 'Que veulent dire ces mots ?'), h('dl', m.map(g => h('div', h('dt', g.t), h('dd', g.s), h('dd.m', g.d))))) : null; };

/* Un élément de près */
function courbe(p) {
  const pts = [...p.points]; const f0 = pts[0].f; if (f0 && pts.length === 1 && (f0.mmAvant || f0.suvAvant)) pts.unshift({ date: null, f: { mm: f0.mmAvant, suv: f0.suvAvant } });
  const k = pts.filter(x => x.f?.mm).length >= pts.filter(x => x.f?.suv).length ? 'mm' : 'suv', v = pts.map(x => x.disparu || x.f?.dit === 'disparu' ? 0 : x.f?.[k] ?? null), n = pts.length;
  if (n < 2 || v.filter(z => z !== null).length < 2) return null;
  const max = Math.max(...v), W = 460, x = i => 46 + i * (W - 92) / (n - 1), y = z => 112 - z / max * 76, bons = v.map((z, i) => [z, i]).filter(q => q[0] !== null);
  return svg(`<svg viewBox="0 0 ${W} 156" class="courbe" role="img" aria-label="${k === 'mm' ? 'Taille' : 'Activité'} au fil des examens"><line class="sol" x1="20" x2="${W - 20}" y1="112" y2="112"/><polyline points="${bons.map(([z, i]) => x(i) + ',' + y(z)).join(' ')}"/>${bons.map(([z, i]) => `<circle class="${z === 0 ? 'zero' : ''}" cx="${x(i)}" cy="${y(z)}" r="6"/><text class="v" x="${x(i)}" y="${y(z) - 14}" text-anchor="middle">${z === 0 ? 'ne se voit plus' : k === 'mm' ? M.fmt(z) + ' mm' : M.fmtS(z)}</text>`).join('')}${pts.map((q, i) => `<text x="${x(i)}" y="138" text-anchor="middle">${q.date ? M.dateFr(q.date, 1) : 'avant'}</text>`).join('')}</svg>`);
}
function detail(x, r, i, s) {
  const { p, d } = x, der = p.points.at(-1), src = extrait(der.rep, phraseDe(der)), a = doc().ia[cle(src)], dd = doc();
  const out = [bouton('← Retour à l’examen', () => ouvrir(p.id), 'nu colle'), h('h2', { style: 'margin-top:8px' }, d.nom, d.ou ? ' ' + d.ou : ''),
    h('p.vals', d.verbe && h('b.' + COUL[d.classe], maj(d.verbe.replace(/^(?:est|sont) /, ''))), d.chiffres.length ? [d.verbe && h('span.sep', '·'), d.chiffres.join(', ')] : null), courbe(p)];
  if (a?.simple) out.push(petitTitre('En mots simples'), h('p.histoire', a.simple), h('p.par', 'Écrit par l’IA. Elle peut se tromper : le texte du radiologue fait foi.'));
  else { const sm = simpleSansIA(rap(der.rep), phraseDe(der)); if (sm.length) out.push(petitTitre('En mots simples'), sm.map(t => h('p.histoire', t))); if (E.ia?.installee && !a && D.reglages.auto) out.push(h('p.par', 'L’explication de l’IA arrive.')); }
  if (d.activite || d.chiffres.some(c => /activité/.test(c))) out.push(h('p.note', '« Activité » : ', explScore('SUV')));
  for (const n of p.notes || []) out.push(h('p.note', n));
  out.push(petitTitre('Ce qu’écrit le radiologue'));
  const pts = [...p.points]; pts.forEach((q, k) => { const av = pts[k - 1];
    out.push(h('.cite', h('.d', M.dateFr(q.date), ' · ', M.examenDe(q.examen).nom), h('blockquote', '« ', extrait(q.rep, phraseDe(q)), ' »'),
      av?.f && bouton('Ce n’est pas la même chose', () => decider(av.f.id, q.f ? q.f.id : q.negId, false, 'Séparé.'), 'nu colle petitb'))); });
  out.push(motsSous(src));
  // Relier à la main
  const f0 = p.points[0].f, iR = suivi.tries.findIndex(q => q.id === p.points[0].rep);
  if (f0 && iR > 0) { const avant = M.suivre(suivi.tries.slice(0, iR), dd.decisions).pistes.filter(q => q.points.at(-1).f && q.points.at(-1).f.dit !== 'disparu').map(q => ({ q, d: RE.dire(q, false) }));
    if (avant.length) out.push(h('details', h('summary', 'Relier à un élément d’avant'), h('p.note', 'Calque ne l’a relié à rien, faute de certitude. Si vous savez que c’est la même chose, choisissez :'), h('.rang', { style: 'margin-top:10px' }, avant.map(({ q, d }) => bouton(`${d.nom} ${d.ou}`, () => decider(q.points.at(-1).f.id, f0.id, true, 'Relié.')))))); }
  return out;
}
function decider(a, b, v, msg) {
  const d = doc(), av = { ...d.decisions }, id = a; d.decisions[`${a}|${b}`] = v; garder(); recalculer();
  ouvert = v ? suivi.pistes.find(p => p.points.some(q => q.f?.id === b))?.id || null : null; peindre();
  annoncer(msg, 'Annuler', () => { d.decisions = av; ouvert = null; garder(); recalculer(); peindre(); });
}

/* ---------- Le texte du radiologue ---------- */
function supprimer(r) {
  const d = doc(), i = d.rapports.indexOf(r), av = d.decisions; d.rapports.splice(i, 1);
  d.decisions = Object.fromEntries(Object.entries(av).filter(([k]) => !k.includes(r.id + ':'))); garder(); recalculer(); aller('frise');
  annoncer('Compte rendu supprimé.', 'Annuler', () => { d.rapports.splice(i, 0, r); d.decisions = av; garder(); recalculer(); peindre(); });
}
function vueRapport() {
  const r = rap(arg); if (!r) { vue = 'frise'; return vueFrise(); }
  const ph = M.phrases(r.texte), t = h('.texte.feuille'); let i = 0; const forts = new Set(M.analyser(r).filter(f => !f.nie).map(f => f.phrase[0]));
  for (const p of ph) {
    if (p.debut < i) continue; t.append(r.texte.slice(i, p.debut)); const s = r.texte.slice(p.debut, p.fin), oui = choix && choix[0] === p.debut;
    if (forts.has(p.debut) || oui || p.section !== 'technique' && s.length > 30) {
      const f = () => { if (!String(getSelection())) { choix = [p.debut, p.fin]; peindre(); lancerIA(); } };
      const m = h('mark' + (oui ? '.oui' : ''), { tabindex: 0, role: 'button', onclick: f, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } } }, s);
      if (!forts.has(p.debut) && !oui) m.classList.add('faible'); t.append(m);
    } else t.append(s);
    i = p.fin;
  }
  t.append(r.texte.slice(i));
  return [bouton('← Retour à l’examen', () => aller('frise', r.id), 'nu colle'), h('h1', { style: 'margin-top:6px' }, `${M.examenDe(r.examen).nom} du ${M.dateFr(r.date)}`), h('.lecture', t, h('aside.volet.feuille', { 'aria-live': 'polite' }, volet(r)))];
}
// Explication sans IA : phrases écrites à l'avance
function simpleSansIA(r, p) {
  const out = [];
  for (const f of M.analyser(r).filter(f => f.phrase[0] === p[0])) {
    const n = M.typeDe(f.type).nom, g = GLOSSAIRE.find(x => x.t.toLowerCase() === ({ lithiase: 'lithiase', stenose: 'sténose', lytique: 'lytique' }[f.type] || n.toLowerCase()));
    if (f.nie) { out.push(`Le radiologue écrit qu’il n’y en a pas : ${n.toLowerCase()}${f.site ? ' ' + RE.ou(f) : ''}.`); continue; }
    out.push(f.type === 'foyer' ? 'Une zone qui retient plus de produit que les tissus voisins : elle « s’allume » sur l’image.' : g ? `${n} : ${g.s.charAt(0).toLowerCase() + g.s.slice(1)}` : `${n}${f.site ? ' ' + RE.ou(f) : ''}.`);
  }
  return [...new Set(out)];
}
function volet(r) {
  const p = choix; if (!p) return [h('h3', 'Cliquez une phrase'), h('p.doux', 'L’explication apparaît ici. Les phrases surlignées parlent d’un élément suivi par Calque.')];
  const src = r.texte.slice(p[0], p[1]).replace(/\s+/g, ' ').trim(), a = doc().ia[cle(src)], sans = simpleSansIA(r, p), out = [h('h3', 'Ce que dit ce passage'), h('blockquote', '« ', src, ' »')];
  if (a?.simple) out.push(h('p.simple', a.simple), h('p.par', 'Écrit par l’IA et relu par un contrôle automatique. Elle peut se tromper : le texte du radiologue fait foi.'));
  else if (sans.length) out.push(...sans.map(s => h('p.simple', s)));
  if (!a && E.ia?.installee) out.push(h('p.par', D.reglages.auto ? 'L’IA écrit une explication…' : bouton('Expliquer avec l’IA', () => lancerIA(true), 'nu colle')));
  if (a?.refus) out.push(h('p.par', 'L’IA n’a pas donné d’explication assez fiable pour ce passage.'), bouton('Réessayer', () => { delete doc().ia[cle(src)]; peindre(); lancerIA(); }, 'nu colle'));
  const m = motsSous(src); if (m) { if (!a?.simple) m.open = true; out.push(m); } else if (!a?.simple && !sans.length) out.push(h('p.doux', 'Pas de mot médical connu dans cette phrase.'));
  return out;
}

/* ---------- Ajouter ---------- */
let abandon = null;
function vueAjout() {
  const z = h('div'), ex = arg && rap(arg);
  if (ex) formulaire(z, { texte: ex.texte, pages: [], ex }); else depot(z);
  return [h('h1', { style: 'margin-bottom:22px' }, ex ? 'Corriger le compte rendu' : 'Ajouter des comptes rendus'), z];
}
const attente = (z, ctl) => { const t = h('h2', 'Lecture…'); z.replaceChildren(h('.depot', { role: 'status' }, h('.tourne'), t, h('p.doux', 'Tout se passe sur ce PC. Une page peut prendre une minute.'), h('.rang', bouton('Annuler', () => { ctl.abort(); depot(z); })))); return s => t.textContent = s; };
// Les coins, puis le résultat à valider ; on peut revenir aux coins autant de fois qu'il faut
async function cadrer(z, image, quoi, deja, signal) {
  const { placerCoins, montrerResultat } = await import('./coins.js'), { mettreAPlat } = await import('./lecture.js'); let cadre = deja;
  for (;;) {
    cadre = await placerCoins(z, image, { titre: 'Cadrez la feuille' + quoi, deja: cadre, signal }); if (!cadre || signal.aborted) return null;
    cadre.plat = mettreAPlat(image, cadre.coins); scrollTo(0, 0);
    const r = await montrerResultat(z, cadre.plat, cadre, { titre: 'Voici la page mise à plat' + quoi, signal }); if (signal.aborted) return null;
    if (r === 'ok') return cadre; cadre.plat = null;
  }
}
function depot(z, msg) {
  const inp = h('input', { type: 'file', accept: '.pdf,image/*,.heic,.heif', multiple: true, style: 'display:none', onchange: () => inp.files.length && lire([...inp.files]) });
  const lire = async fs => {
    const ctl = abandon = new AbortController(), rates = [], plusieurs = fs.length > 1;
    fs.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
    try {
      let dire = attente(z, ctl); const { ouvrirFichier, lireImage, alleger } = await import('./lecture.js'), brut = [];
      const image = async f => (await ouvrirFichier(f, () => {}, ctl.signal))[0].aRedresser;
      const rate = (f, e) => { if (ctl.signal.aborted || !plusieurs) throw e; rates.push(e.message || `« ${f.name} » n’a pas pu être lu.`); };
      const photos = fs.filter(f => !(/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name))); let k = 0;
      // D'abord cadrer toutes les photos, puis tout lire : on n'attend qu'une fois
      for (const f of photos) { k++; try { const i = await image(f), cadre = await cadrer(z, i, photos.length > 1 ? `, photo ${k} sur ${photos.length}` : '', null, ctl.signal); if (ctl.signal.aborted) return; if (photos.length > 1) cadre.plat = null; brut.push({ f, cadre }); } catch (e) { rate(f, e); } }
      dire = attente(z, ctl); await new Promise(r => setTimeout(r, 30)); const pages = []; k = 0;
      for (const f of fs) {
        k++; const quoi = plusieurs ? `Fichier ${k} sur ${fs.length} : ` : '', dis = t => dire(quoi ? quoi + t.toLowerCase() : t);
        try {
          const p = photos.includes(f) ? brut.find(b => b.f === f) : null; if (photos.includes(f) && !p) continue; dis('Lecture…');
          const l = p ? [alleger(await lireImage(await image(f), p.cadre, dis, ctl.signal), f)] : (await ouvrirFichier(f, dis, ctl.signal)).map(q => alleger(q));
          for (const q of l) pages.push({ ...q, source: f.name, pdf: !p });
        } catch (e) { rate(f, e); }
      }
      if (ctl.signal.aborted) return; abandon = null;
      if (!pages.length) throw new Error(rates.join(' '));
      const G = M.regrouper(pages, AUJ());
      if (G.length === 1 && !plusieurs) formulaire(z, { texte: pages.map(p => p.texte).join('\n\n'), pages }); else trier(z, G.map(nouveauLot), rates);
    } catch (e) { if (!ctl.signal.aborted) depot(z, e.message || 'Ce fichier n’a pas pu être lu.'); }
  };
  const zone = h('.depot', { ondragover: e => { e.preventDefault(); zone.classList.add('sur'); }, ondragleave: () => zone.classList.remove('sur'), ondrop: e => { e.preventDefault(); zone.classList.remove('sur'); if (e.dataTransfer.files.length) lire([...e.dataTransfer.files]); } },
    h('h2', 'Déposez vos PDF et vos photos ici'), h('p.doux', 'Un ou plusieurs comptes rendus à la fois. Calque trouve la date de chacun et le range sur la frise.'),
    h('.rang', bouton('Choisir les fichiers', () => inp.click(), 'p'), bouton('Coller du texte', () => formulaire(z, { texte: '', pages: [] }))), inp);
  z.replaceChildren(...[msg && h('p.err', { role: 'alert', style: 'margin-bottom:16px' }, msg), zone, h('p.note', 'Pour une photo : feuille à plat, bien éclairée, les quatre coins visibles. Le PDF donne le meilleur résultat, si vous l’avez. Gardez vos fichiers d’origine : Calque n’enregistre que le texte.')].filter(Boolean));
}
/* Plusieurs comptes rendus d'un coup : on montre ce qui a été trouvé avant de ranger */
let lot = null; // en cours, pas encore sur la frise
const uni = t => t.replace(/\s+/g, ' ').trim();
function nouveauLot(pages) {
  const texte = pages.map(p => p.texte).join('\n\n'), q = M.chercherDate(texte, AUJ()), l = { pages, texte, date: q.d || '', sure: q.sure, extrait: q.extrait, examen: M.devinerExamen(texte), verifie: !pages.some(p => p.ocr) };
  if (l.verifie && texte.trim().length < 40) l.verifie = false;
  l.double = doc().rapports.some(r => uni(r.texte) === uni(texte)); return l;
}
function trier(z, L, rates = []) {
  lot = L; scrollTo(0, 0);
  const refaire = () => trier(z, L, rates), err = h('p.err', { role: 'alert' });
  if (!L.length) { lot = null; return depot(z); }
  const utiles = L.filter(l => !l.double), aVoir = utiles.filter(l => !l.verifie);
  const verifier = l => { const n = aVoir.indexOf(l); formulaire(z, { texte: l.texte, pages: l.pages, lot: { ...l, titre: aVoir.length > 1 && n >= 0 ? `Vérification ${n + 1} sur ${aVoir.length}` : 'Vérification',
    fini: v => { Object.assign(l, v, { sure: true, verifie: true }); const suite = L.find(q => !q.double && !q.verifie); suite && n >= 0 ? verifierSuite(suite) : refaire(); }, retour: refaire } }); scrollTo(0, 0); };
  const verifierSuite = l => { trier(z, L, rates); document.querySelector(`[data-lot="${L.indexOf(l)}"]`)?.click(); };
  const ranger = async () => {
    const S = utiles.filter(l => l.verifie), sans = S.find(l => !l.date); if (sans) { err.textContent = 'Il manque une date. Indiquez-la dans la case encadrée.'; document.querySelector(`[data-date="${L.indexOf(sans)}"]`)?.focus(); return; }
    const d = doc(), t = Date.now(); S.forEach((l, i) => d.rapports.push({ id: 'r' + (t + i).toString(36), texte: l.texte, date: l.date, examen: l.examen, source: l.pages.some(p => p.ocr) ? 'photo' : 'pdf', ajoute: AUJ() }));
    await garder(); recalculer(); const reste = L.filter(l => !S.includes(l) && !l.double);
    if (reste.length) { annoncer(`${pluriel(S.length, 'compte rendu ajouté', 'comptes rendus ajoutés')} à la frise.`); return trier(z, reste, []); }
    lot = null; aller('frise', suivi.tries.at(-1).id); annoncer(`${pluriel(S.length, 'compte rendu ajouté', 'comptes rendus ajoutés')} à la frise.`);
  };
  const carte = (l, i) => {
    const jumeau = l.date && (doc().rapports.some(r => r.date === l.date && r.examen === l.examen) || L.some(q => q !== l && !q.double && q.date === l.date && q.examen === l.examen));
    const mot = l.double ? ['Déjà sur la frise', 'absent'] : !l.date ? ['Date non trouvée', 'grand'] : !l.verifie ? ['Chiffres à vérifier', 'grand'] : !l.sure ? ['Date à vérifier', 'grand'] : ['Prêt', 'petit'];
    return h('article.feuille.lot' + (l.double ? '.double' : ''), h('.vignettes', l.pages.map((p, k) => [k ? h('button.couper', { type: 'button', title: 'Séparer ici', 'aria-label': `Séparer avant la page ${k + 1}`, onclick: () => { L.splice(i, 1, nouveauLot(l.pages.slice(0, k)), nouveauLot(l.pages.slice(k))); refaire(); } }, 'Séparer') : null, h('img', { src: p.apercu, alt: `Page ${k + 1}, ${p.source}` })])),
      h('.infos', h('p', h('b.' + mot[1], mot[0]), h('span.doux', ' · ', [...new Set(l.pages.map(p => p.source))].join(', '))),
        h('.champs', h('label.ch', 'Date de l’examen', h('input' + (!l.date || !l.sure ? '.manque' : ''), { type: 'date', max: AUJ(), value: l.date, 'data-date': i, onchange: e => { l.date = e.target.value; l.sure = !!l.date; refaire(); } })), h('label.ch', 'Type d’examen', h('select', { value: l.examen, onchange: e => { l.examen = e.target.value; refaire(); } }, EXAMENS.map(e => h('option', { value: e.id }, e.long))))),
        l.extrait && !l.sure ? h('p.note', 'Trouvée ici : « … ', l.extrait, ' … »') : null,
        l.double ? h('p.note', 'Ce texte est déjà enregistré : il ne sera pas ajouté une deuxième fois.') : jumeau ? h('p.note', 'Un autre compte rendu a la même date et le même type. Si c’est la suite du même, joignez-les.') : null,
        h('.rang', l.double ? null : bouton(l.verifie ? 'Voir le texte' : 'Vérifier', () => verifier(l), 'petitb', { 'data-lot': i }), i ? bouton('Joindre au précédent', () => { const q = nouveauLot([...L[i - 1].pages, ...l.pages]); L.splice(i - 1, 2, q); refaire(); }, 'nu petitb') : null, bouton('Retirer', () => { L.splice(i, 1); refaire(); annoncer('Retiré de la liste.', 'Annuler', () => { L.splice(i, 0, l); refaire(); }); }, 'nu petitb'))));
  };
  const prets = utiles.length - aVoir.length;
  z.replaceChildren(...[h('h2', `Calque a trouvé ${pluriel(L.length, 'compte rendu', 'comptes rendus')}`), h('p.doux', { style: 'margin-top:6px;max-width:72ch' }, 'Vérifiez la date de chacun : c’est elle qui le place sur la frise. Si deux comptes rendus ont été mélangés, séparez-les ; si un seul a été coupé, joignez-le au précédent.'),
    rates.length ? h('p.err', { style: 'margin-top:12px' }, 'Non lus : ', rates.join(' ')) : null, h('.lots', L.map(carte)),
    h('.rang.piedlot.feuille', err, bouton('Annuler', async () => { if (await confirmer('Abandonner ?', 'Les fichiers lus ne seront pas ajoutés à la frise.', 'Abandonner', true)) { lot = null; aller('frise'); } }, 'nu'),
      h('span.pousse'), aVoir.length ? [prets ? bouton(`Ajouter ${prets > 1 ? 'les ' + prets + ' prêts' : 'celui qui est prêt'}`, ranger) : null, bouton(aVoir.length > 1 ? `Vérifier les ${aVoir.length} photos lues` : 'Vérifier les chiffres', () => verifier(aVoir[0]), 'p')] : bouton(prets > 1 ? `Ajouter les ${prets} à la frise` : 'Ajouter à la frise', ranger, 'p', { disabled: !prets }))].filter(Boolean));
}
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());

const imageDe = async p => p.image || (await (await import('./lecture.js')).ouvrirFichier(p.fichier, () => {}))[0].aRedresser;
async function formulaire(z, { texte, pages, ex, lot: lo }) {
  const ta = h('textarea.grand', { spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', writingsuggestions: 'false', 'aria-label': 'Texte du compte rendu', placeholder: 'Collez ici le texte du compte rendu', value: texte });
  const ocr = pages.some(p => p.ocr), dt = h('input', { type: 'date', max: AUJ() }), ty = h('select', EXAMENS.map(e => h('option', { value: e.id }, e.long)));
  const err = h('p.err', { role: 'alert' }), coche = h('input', { type: 'checkbox' });
  let mainD = false, mainT = false;
  const deviner = () => { if (!mainD) dt.value = M.devinerDate(ta.value, AUJ()) || ''; if (!mainT) ty.value = M.devinerExamen(ta.value); };
  if (ex || lo) { dt.value = (ex || lo).date; ty.value = (ex || lo).examen; mainD = !!dt.value; mainT = true; if (!mainD) deviner(); } else deviner();
  dt.oninput = () => mainD = true; ty.oninput = () => mainT = true; ta.oninput = deviner;
  const relire = async i => {
    const ctl = abandon = new AbortController(), { lireImage, alleger } = await import('./lecture.js'), garde = ta.value, img = await imageDe(pages[i]);
    const cadre = await cadrer(z, img, pages.length > 1 ? `, page ${i + 1}` : '', pages[i].cadre, ctl.signal); if (ctl.signal.aborted || !cadre) return;
    try { const { source, pdf, fichier } = pages[i]; pages[i] = { ...alleger(await lireImage(img, cadre, attente(z, ctl), ctl.signal), fichier), source, pdf }; abandon = null; formulaire(z, { texte: pages.map(p => p.texte).join('\n\n'), pages, lot: lo }); }
    catch (e) { if (!ctl.signal.aborted) { annoncer(e.message); formulaire(z, { texte: garde, pages, lot: lo }); } }
  };
  let chiffres = null;
  if (ocr) {
    const { aRelire } = await import('./lecture.js'), l = aRelire(pages), flou = pages.some(p => p.ocr && p.conf < 93);
    chiffres = h('section.chiffres.feuille', h('h2', 'Vérifiez les chiffres'), h('p.doux', { style: 'margin-top:6px' }, 'En haut, l’image de la page. En dessous, ce que Calque a lu. Corrigez ce qui est différent.', flou ? ' Cette photo est difficile à lire : certains mots peuvent être faux. Si vous pouvez, reprenez-la de plus près, sans bouger et en pleine lumière.' : ''),
      h('.gr', l.map(m => { let val = m.t; return h('.chiffre' + (m.doute ? '.dou' : ''), h('img', { src: m.img, alt: 'Extrait de la page' }), h('input', { value: m.t, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Valeur lue', onchange: e => {
        const n = e.target.value.trim(); if (!n || n === val) return; const ctx = m.avant + val; let p = ta.value.indexOf(ctx); if (p >= 0) p += m.avant.length; else p = ta.value.indexOf(val);
        if (p < 0) return annoncer('Corrigez aussi ce chiffre dans le texte.'); ta.value = ta.value.slice(0, p) + n + ta.value.slice(p + val.length); val = n; deviner(); } })); })),
      l.length ? h('label.coche', { style: 'margin-top:12px' }, coche, 'J’ai vérifié ces chiffres') : h('p.note', 'Aucun chiffre repéré.'));
    if (!l.length) coche.checked = true; else coche.checked = false;
  } else coche.checked = true;
  const ok = async () => {
    err.textContent = ''; if (ta.value.trim().length < 40) return err.textContent = 'Le texte est vide ou trop court.'; if (!dt.value) return err.textContent = 'Indiquez la date de l’examen.'; if (!coche.checked) { err.textContent = 'Vérifiez les chiffres, puis cochez la case.'; chiffres.scrollIntoView({ block: 'start' }); return; }
    if (lo) return lo.fini({ texte: ta.value, date: dt.value, examen: ty.value });
    const d = doc(), jumeau = d.rapports.find(r => r !== ex && r.date === dt.value && r.examen === ty.value);
    if (jumeau && !await confirmer('Déjà ajouté ?', `Vous avez déjà un compte rendu de ce type à cette date (${examenDate(jumeau)}).`, 'Ajouter quand même')) return;
    if (ex) { if (ex.texte !== ta.value) d.decisions = Object.fromEntries(Object.entries(d.decisions).filter(([k]) => !k.includes(ex.id + ':'))); Object.assign(ex, { texte: ta.value, date: dt.value, examen: ty.value }); }
    else d.rapports.push({ id: 'r' + Date.now().toString(36), texte: ta.value, date: dt.value, examen: ty.value, source: pages.length ? ocr ? 'photo' : 'pdf' : 'texte', ajoute: AUJ() });
    await garder(); recalculer(); const nv = ex || d.rapports.at(-1); aller('frise', nv.id); annoncer(ex ? 'Correction enregistrée.' : 'Compte rendu ajouté.');
  };
  z.replaceChildren(...[lo && h('h2', { style: 'margin-bottom:4px' }, lo.titre), chiffres, h('.verif', { style: pages.length ? '' : 'grid-template-columns:minmax(0,1fr)' }, pages.length ? h('.pages.feuille', pages.map((p, i) => h('figure', h('img', { src: p.apercu, alt: `Page ${i + 1}` }), (p.image || p.fichier) && bouton('Recadrer', () => relire(i))))) : null, h('div', ta)),
    h('.pied.feuille', h('label.ch', 'Date de l’examen', dt), h('label.ch', 'Type d’examen', ty), h('.rang', err, lo ? bouton('Retour à la liste', lo.retour) : bouton('Annuler', () => aller('frise', ex ? ex.id : null)), bouton(lo ? 'C’est vérifié' : 'Enregistrer', ok, 'p')))].filter(Boolean));
}

/* ---------- Questions ---------- */
function modeles() {
  const q = [];
  for (const p of suivi.pistes) {
    const d = RE.dire(p, suivi.tries.length === 1), n = `${d.nom} ${d.ou}`.trim(), v = d.verbe + (d.chiffres.length ? ` (${d.chiffres.join(', ')})` : '');
    if (p.etat === 'grand') q.push(`${n} ${v}. Qu’est-ce que cela change pour la suite ?`);
    if (p.etat === 'nouveau') q.push(`${n} ${v}. Qu’est-ce que cela peut être, et faut-il un contrôle ?`);
    if (p.etat === 'mixte') q.push(`${n} ${v}. Comment faut-il le comprendre ?`);
    if (p.etat === 'absent') q.push(`Le dernier compte rendu ne parle plus de ceci : ${n.charAt(0).toLowerCase() + n.slice(1)}. Est-ce encore là ?`);
  }
  const s = suivi.tries.length ? M.scores(suivi.tries.at(-1).texte) : []; for (const x of s) q.push(`Que veut dire « ${x.nom} ${x.val} » dans ma situation ?`);
  if (suivi.tries.length) q.push('Quand est prévu le prochain examen, et que va-t-on y regarder ?');
  return q;
}
const ajouterQ = l => { const d = doc(); let n = 0; for (const t of l) if (!d.questions.some(q => q.t === t)) { d.questions.push({ id: cle(t + Math.random()), t, fait: false }); n++; } garder(); peindre(); return n; };
let iaQ = false;
function vueQuestions() {
  const d = doc(), inp = h('input', { placeholder: 'Écrire une question', spellcheck: 'false', 'aria-label': 'Nouvelle question' });
  const reste = d.questions.filter(q => !q.fait).map(q => '- ' + q.t).join('\n');
  return [h('.tete', h('h1', 'Questions au médecin'), h('p.sans-impr', 'Préparez le rendez-vous. Cochez les questions déjà posées.')),
    d.questions.map(q => h('.q.feuille' + (q.fait ? '.fait' : ''), h('input', { type: 'checkbox', checked: q.fait, 'aria-label': 'Posée', onchange: e => { q.fait = e.target.checked; garder(); peindre(); } }), h('p', q.t), bouton('Retirer', () => { const i = d.questions.indexOf(q); d.questions.splice(i, 1); garder(); peindre(); annoncer('Question retirée.', 'Annuler', () => { d.questions.splice(i, 0, q); garder(); peindre(); }); }, 'nu sans-impr'))),
    h('form.rang.sans-impr', { style: 'margin:18px 0', onsubmit: e => { e.preventDefault(); if (inp.value.trim()) ajouterQ([inp.value.trim()]); } }, h('div', { style: 'flex:1;min-width:240px' }, inp), h('button.b', 'Ajouter')),
    h('.rang.sans-impr', d.rapports.length ? bouton('Proposer des questions', () => annoncer(ajouterQ(modeles()) ? 'Questions ajoutées.' : 'Toutes les questions proposées sont déjà là.'), d.questions.length ? '' : 'p') : null,
      E.ia?.installee && d.rapports.length ? bouton(iaQ ? 'L’IA écrit…' : 'Demander d’autres idées à l’IA', questionsIA, '', { disabled: iaQ }) : null,
      reste ? bouton('Copier', () => navigator.clipboard.writeText(reste).then(() => annoncer('Questions copiées.'), () => annoncer('La copie n’a pas marché.'))) : null, reste ? bouton('Imprimer', () => print()) : null)];
}
async function questionsIA() {
  iaQ = true; peindre();
  const src = suivi.pistes.slice(0, 9).map(p => `- ${(d => [d.nom, d.ou, d.verbe, d.chiffres.join(', ')].filter(Boolean).join(' '))(RE.dire(p, suivi.tries.length === 1))}`).join('\n') + '\n' + M.conclusionDe(suivi.tries.at(-1).texte);
  try { const r = await demander(d => api('ia', d).then(x => x.texte), demandeQuestions(src), src); iaQ = false; if (r.ok) { ajouterQ(r.questions); annoncer('Idées ajoutées. Gardez celles qui vous parlent.'); } else annoncer('L’IA n’a pas trouvé de question assez sûre.'); }
  catch (e) { annoncer(e.message); }
  iaQ = false; if (vue === 'questions') peindre();
}

/* ---------- IA en arrière-plan ---------- */
let travail = null, serre = false, arretIA = null, fileIA = [], faitIA = 0, erreurIA = '', tourne = false;
function taches() {
  const d = doc(), l = [], aj = (src, dem, k = cle(src)) => { if (src && !d.ia[k] && !l.some(x => x.k === k)) l.push({ k, src, dem }); };
  const passage = (r, p) => { const s = r.texte.slice(...p).replace(/\s+/g, ' ').trim(); aj(s, () => demandePassage(s)); };
  const hist = r => { const c = M.conclusionDe(r.texte).slice(0, 1800), i = M.indicationDe(r.texte).slice(0, 500); if (c) aj(i + ' ' + c, () => demandeHistoire(i, c), cleHist(r)); };
  const la = rap(arg), ordre = [...(la ? [la] : []), ...[...suivi.tries].reverse().filter(r => r !== la)];
  if (vue === 'rapport' && la && choix) passage(la, choix);
  if (vue === 'frise' && la) { hist(la); const p = ouvert && suivi.pistes.find(q => q.id === ouvert), der = p && p.points.at(-1); if (der) passage(rap(der.rep), phraseDe(der)); }
  ordre.forEach(hist);
  for (const r of ordre) for (const f of M.analyser(r)) if (!f.nie) passage(r, f.phrase);
  return l;
}
async function lancerIA(force) {
  if (tourne || !suivi || !E.ia?.installee || E.ia.etape || !(D.reglages.auto || force)) return;
  tourne = true; serre = !E.ia.active && E.ia.libre > 0 && E.ia.libre < 4.2e9; erreurIA = ''; faitIA = 0; const ctl = arretIA = new AbortController(), d = doc();
  try {
    while (!ctl.signal.aborted && (D.reglages.auto || force)) {
      fileIA = taches(); travail = fileIA[0]; if (!travail) break; peindreEtatIA();
      const t = travail, r = await demander(q => api('ia', q, 'POST', ctl.signal).then(x => x.texte), t.dem(), t.src);
      if (ctl.signal.aborted) break;
      d.ia[t.k] = r.ok ? { simple: r.simple } : { refus: true }; faitIA++; garder();
      if (vue === 'rapport') { const v = document.querySelector('.volet'), x = rap(arg); if (v && x) { const s = v.scrollTop; v.replaceChildren(...volet(x).flat(3).filter(Boolean)); v.scrollTop = s; } } else if (vue === 'frise' && !document.querySelector('dialog')) peindre();
      if (force && !D.reglages.auto) break;
    }
  } catch (e) { if (!ctl.signal.aborted) erreurIA = e.message; }
  if (arretIA === ctl) { tourne = false; travail = null; peindreEtatIA(); }
}
function arreterIA() { arretIA?.abort(); arretIA = null; tourne = false; travail = null; }
function peindreEtatIA() {
  const z = document.getElementById('etatia'); if (!z) return; const i = E.ia || {};
  const c = i.etape ? [h('span', i.etape === 'verifie' ? 'Vérification…' : `IA : ${Math.round(i.recu / i.taille * 100)} %`), h('.barre', h('i', { style: `width:${i.recu / i.taille * 100}%` }))]
    : !i.installee ? [bouton('Installer l’IA', () => aller('reglages'), 'nu')]
    : erreurIA ? [h('span.err', { title: erreurIA }, 'IA arrêtée'), bouton('Réessayer', () => lancerIA(true), 'nu')]
    : travail ? [serre && h('span.serre', 'Peu de mémoire : fermez vos autres programmes'), h('span', `L’IA écrit ${faitIA + 1}/${faitIA + fileIA.length}`), bouton('Pause', () => { arreterIA(); D.reglages.auto = false; garder(); peindre(); }, 'nu')]
    : !D.reglages.auto && taches().length ? [bouton('Reprendre l’IA', () => { D.reglages.auto = true; garder(); peindre(); lancerIA(); }, 'nu')] : [];
  z.replaceChildren(...c.flat(2).filter(Boolean));
}
async function suivreIA() {
  for (;;) {
    await new Promise(r => setTimeout(r, E.ia?.etape ? 1200 : 6000)); if (!document.querySelector('.cadre')) return;
    const av = E.ia; try { E = await api('etat'); } catch { continue; } if (!E.ouvert) return ecranOuvrir();
    peindreEtatIA(); if (vue === 'reglages') { const z = document.getElementById('blocia'); z?.replaceWith(blocIA()); }
    if (E.ia.installee && !av.installee) { annoncer('L’IA est installée. Calque n’a plus besoin d’internet.'); if (vue !== 'ajout') peindre(); lancerIA(); }
  }
}

/* ---------- Réglages ---------- */
function blocIA() {
  const i = E.ia || {}, act = (c) => async () => { try { await api(c, {}); E = await api('etat'); } catch (e) { annoncer(e.message); } peindre(); if (c === 'ia/installer') lancerIA(); };
  const z = h('section.regl.feuille', { id: 'blocia' }, h('h2', 'L’IA'));
  if (i.installee) z.append(h('p', `${i.nom} est installée sur ce PC. Elle explique les passages sans internet.`), h('label.coche', h('input', { type: 'checkbox', checked: D.reglages.auto, onchange: e => { D.reglages.auto = e.target.checked; garder(); e.target.checked ? lancerIA() : arreterIA(); peindreEtatIA(); } }), 'Expliquer automatiquement chaque nouveau compte rendu'),
    h('p.note', 'Pendant qu’elle travaille, le PC peut ralentir. Fermez les programmes lourds, comme un navigateur avec beaucoup d’onglets.'), bouton(`Supprimer l’IA (${taille(i.taille)})`, async () => { if (await confirmer('Supprimer l’IA ?', 'Vos comptes rendus restent. Il faudra la télécharger à nouveau pour l’utiliser.', 'Supprimer', true)) { arreterIA(); act('ia/supprimer')(); } }, 'x'));
  else if (i.etape) z.append(h('p', i.etape === 'verifie' ? 'Vérification du fichier…' : `${taille(i.recu)} reçus sur ${taille(i.taille)}`), h('.barre', h('i', { style: `width:${i.recu / i.taille * 100}%` })), h('p.note', 'Laissez Calque ouvert. Vous pouvez déjà ajouter des comptes rendus.'), bouton('Mettre en pause', act('ia/pause')));
  else z.append(h('p', `Un seul téléchargement de ${taille(i.taille)}, puis plus besoin d’internet. Sans l’IA, Calque compare déjà les comptes rendus et explique les mots courants.`), i.erreur && h('p.err', i.erreur) || '', i.ram && i.ram < 7e9 ? h('p.err', 'Ce PC a moins de 8 Go de mémoire : l’IA risque de ne pas marcher.') : '',
    h('p.note', `Modèle : ${i.nom}. Source : ${i.source}. En l’installant, vous acceptez ses conditions : ${i.conditions}`), bouton(i.recu ? 'Reprendre le téléchargement' : 'Télécharger l’IA', act('ia/installer'), 'p'));
  return z;
}
function vueReglages() {
  const err = h('p.err', { role: 'alert' }), maj = h('div', { role: 'status' });
  const f = h('form.regl.feuille', { onsubmit: async e => { e.preventDefault(); const [a, b, c] = ['m0', 'm1', 'm2'].map(k => f.querySelector('#' + k).value); err.textContent = ''; if (b !== c) return err.textContent = 'Les deux nouveaux mots de passe sont différents.'; try { await file; await api('mdp', { Ancien: a, Mdp: b }); f.reset(); f.querySelector('details').open = false; annoncer('Mot de passe changé.'); } catch (x) { err.textContent = x.message; } } },
    h('h2', 'Mot de passe'), h('p', 'Calque se verrouille aussi tout seul après 20 minutes sans activité.'), h('details', h('summary', 'Changer le mot de passe'), h('div', { style: 'display:grid;gap:13px;margin-top:12px' }, champMdp('m0', 'Mot de passe actuel'), champMdp('m1', 'Nouveau mot de passe', 'Au moins 8 caractères'), champMdp('m2', 'Encore une fois'), err, h('button.b', 'Changer'))));
  const verifier = async () => { maj.replaceChildren(h('p', 'Vérification…')); try { const v = await api('maj/verifier', {}); maj.replaceChildren(...(v.nouvelle ? [h('p', h('b', `Version ${v.version} disponible. `), v.notes), h('p', { style: 'margin-top:10px' }, bouton('Mettre à jour', async () => { maj.replaceChildren(h('p', 'Téléchargement… Calque va se fermer puis se rouvrir.')); try { await file; await api('maj/installer', {}); } catch (e) { maj.replaceChildren(h('p.err', e.message)); } }, 'p'))] : [h('p', 'Vous avez la dernière version.')])); } catch (e) { maj.replaceChildren(h('p.err', e.message)); } };
  return [h('.tete', h('h1', 'Réglages')), blocIA(), f,
    h('section.regl.feuille', h('h2', 'Vos données'), h('p', 'Le texte des comptes rendus est chiffré sur ce PC et n’en sort jamais. Calque ne va sur internet que pour télécharger l’IA et pour chercher une mise à jour, quand vous le demandez.'), h('p.note', 'Vos PDF et photos d’origine sont votre sauvegarde : gardez-les.'),
      bouton('Tout effacer', async () => { if (await confirmer('Tout effacer ?', 'Tous les comptes rendus, explications et questions seront supprimés de Calque. Cela ne peut pas être annulé.', 'Tout effacer', true)) { arreterIA(); await file; await api('effacer', {}); D = VIDE(); demo = null; ecranCreer(); } }, 'x')),
    h('section.regl.feuille', h('h2', 'À propos'), h('p', `Calque, version ${E.version}. Calque aide à lire les comptes rendus. Ce n’est pas un dispositif médical et il ne remplace pas un médecin.`), bouton('Rechercher une mise à jour', verifier), maj)];
}

const VUES = { frise: vueFrise, rapport: vueRapport, ajout: vueAjout, questions: vueQuestions, reglages: vueReglages };
demarrer();

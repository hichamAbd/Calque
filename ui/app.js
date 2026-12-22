import * as M from './engine/moteur.js';
import { EXAMENS, GLOSSAIRE } from './engine/lexique.js';
import { demandePassage, demandeConclusion, demandeQuestions, demander } from './engine/ia.js';
import { h, svg, bouton, api, annoncer, confirmer, taille, cle, pluriel } from './outils.js';

const app = document.getElementById('app');
const AUJ = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const VIDE = () => ({ v: 1, rapports: [], decisions: {}, ia: {}, questions: [], reglages: { auto: true } });
let D = VIDE(), E = {}, vue = 'evolution', arg = null, demo = null, suivi = null, choix = null;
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
async function verrou(msg) { arreterIA(); await file; await api('fermer', {}).catch(() => 0); D = VIDE(); demo = suivi = choix = null; vue = 'evolution'; ecranOuvrir(msg); }
async function entrer() {
  D = Object.assign(VIDE(), await api('donnees')); E = await api('etat'); recalculer(); peindre(); suivreIA(); lancerIA();
}
let geste = Date.now(); for (const e of ['pointerdown', 'keydown', 'wheel', 'pointermove']) addEventListener(e, () => geste = Date.now(), { passive: true });
setInterval(() => { if (Date.now() - geste > 20 * 60e3 && document.querySelector('.cadre') && !travail && E.ia?.etape === '') verrou('Calque s’est verrouillé après 20 minutes sans activité.'); }, 15e3);

/* ---------- Cadre ---------- */
function aller(v, a = null) { if (abandon) { abandon.abort(); abandon = null; } vue = v; arg = a; choix = null; peindre(); document.querySelector('main')?.scrollTo(0, 0); }
function peindre() {
  const d = doc(), lien = (v, t, n) => h('button.l', { type: 'button', 'aria-current': vue === v || v === 'rapports' && vue === 'rapport' ? 'page' : null, onclick: () => aller(v) }, t, n ? h('span', n) : null);
  const m = h('main'), haut = document.querySelector('main')?.scrollTop || 0;
  const cadre = h('.cadre', h('nav', h('.marque', h('img', { src: 'icone.svg', alt: '' }), h('span', 'Calque')),
    bouton('Ajouter un compte rendu', () => { if (demo) quitterDemo(); aller('ajout'); }, 'p'),
    lien('evolution', 'Évolution'), lien('rapports', 'Comptes rendus', d.rapports.length), lien('questions', 'Questions au médecin', d.questions.filter(q => !q.fait).length), lien('reglages', 'Réglages'),
    h('.bas', h('div', { id: 'etatia' }), bouton('Verrouiller', () => verrou(), 'nu'))), m);
  const w = h('.w' + (['rapport', 'ajout'].includes(vue) ? '.large' : ''));
  if (demo) w.append(h('.bandeau.feuille', h('p', h('b', 'Exemple fictif. '), 'Ces comptes rendus sont inventés et ne seront pas enregistrés.'), bouton('Quitter l’exemple', quitterDemo)));
  w.append(...[VUES[vue]()].flat(3).filter(Boolean)); m.append(w);
  app.replaceChildren(cadre); m.scrollTop = haut; peindreEtatIA();
}
async function ouvrirDemo() {
  const r = await Promise.all(['a1', 'a2', 'a3'].map(async n => { const texte = await (await fetch(`exemple/${n}.txt`)).text(); return { id: n, texte, date: M.devinerDate(texte), examen: M.devinerExamen(texte), source: 'exemple' }; }));
  arreterIA(); demo = { ...VIDE(), rapports: r }; recalculer(); aller('evolution'); lancerIA();
}
function quitterDemo() { arreterIA(); demo = null; recalculer(); aller('evolution'); lancerIA(); }

/* ---------- Dessin superposé ---------- */
function calque(p) {
  const pts = p.points.filter(x => x.f), mm = pts.filter(x => x.f.mm), su = pts.filter(x => x.f.suv), fin = p.etat === 'disparu' || p.etat === 'absent';
  if (mm.length) {
    const max = Math.max(...mm.map(x => x.f.mm)), der = mm[mm.length - 1], c = mm.map(x => {
      const r = Math.max(4, x.f.mm / max * 48); return `<circle class="${x === der && !fin ? 'c1' : 'c0'}" cx="56" cy="56" r="${r.toFixed(1)}"/>`; });
    if (mm.length === 1 && der.f.mmAvant && !fin) { const M2 = Math.max(max, der.f.mmAvant); return svg(`<svg viewBox="0 0 112 112" role="img" aria-label="Tailles superposées"><circle class="c0" cx="56" cy="56" r="${der.f.mmAvant / M2 * 48}"/><circle class="c1" cx="56" cy="56" r="${Math.max(4, der.f.mm / M2 * 48)}"/></svg>`); }
    return svg(`<svg viewBox="0 0 112 112" role="img" aria-label="Tailles superposées">${c.join('')}</svg>`);
  }
  if (su.length) {
    const v = su.map(x => x.f.suv); if (v.length === 1 && su[0].f.suvAvant) v.unshift(su[0].f.suvAvant);
    const max = Math.max(...v), n = v.length, l = Math.min(22, 84 / n - 6), x0 = 56 - (n * (l + 8) - 8) / 2;
    return svg(`<svg viewBox="0 0 112 112" role="img" aria-label="Activité SUV par examen">${v.map((s, i) => { const t = Math.max(4, s / max * 74); return `<rect class="br" x="${x0 + i * (l + 8)}" y="${92 - t}" width="${l}" height="${t}" rx="4" fill-opacity="${i === n - 1 && !fin ? .85 : .28}"/>`; }).join('')}<text x="56" y="108" text-anchor="middle">SUV</text></svg>`);
  }
  return svg('<svg viewBox="0 0 112 112" role="img" aria-label="Pas de mesure"><circle class="rien" cx="56" cy="56" r="34"/><text x="56" y="60" text-anchor="middle">sans mesure</text></svg>');
}

/* ---------- Évolution ---------- */
const GROUPES = [['grand', 'Plus grand ou plus actif'], ['nouveau', 'Nouveau'], ['mixte', 'Évolution mixte', 'une mesure monte, l’autre baisse'], ['petit', 'Plus petit ou moins actif'], ['stable', 'Stable'], ['disparu', 'Disparu', 'le radiologue l’écrit'], ['absent', 'Non mentionné dans le dernier compte rendu'], ['seul', 'Décrit, sans comparaison possible']];
const extrait = (r, [a, b]) => rap(r).texte.slice(a, b).replace(/\s+/g, ' ').trim();
const mesureTxt = f => [f.mm !== null && M.fmt(f.mm) + ' mm', f.suv !== null && 'SUV ' + M.fmtS(f.suv)].filter(Boolean).join(' · ') || 'sans mesure';

function chiffres(p) {
  const c = p.comp || {}, l = [];
  if (c.mm) l.push([h('i', M.fmt(c.mm.avant) + ' mm → '), h('b', M.fmt(c.mm.apres) + ' mm')]);
  if (c.suv) l.push([h('i', 'SUV ' + M.fmtS(c.suv.avant) + ' → '), h('b', M.fmtS(c.suv.apres))]);
  if (!l.length) { const f = [...p.points].reverse().find(x => x.f)?.f; if (f && (f.mm !== null || f.suv !== null)) l.push([h('b', mesureTxt(f))]); }
  return l.length ? h('p.vals', l.map((x, i) => [i ? h('span.sep', '·') : '', x])) : null;
}
const ouverts = new Set();
function carte(p) {
  const f = [...p.points].reverse().find(x => x.f)?.f, art = h('article.piste.feuille');
  const remplir = () => {
    const oui = ouverts.has(p.id), notes = [...(p.notes || [])];
    if (p.comp?.mm && p.comp.mm.sens === 0 && p.comp.mm.d !== 0) notes.unshift('Un écart de moins de 2 mm entre deux examens est une différence de mesure courante.');
    if (p.comp?.suv && p.comp.suv.sens === 0 && p.comp.suv.d !== 0) notes.push('Un SUV qui varie de moins de 30 % est souvent considéré comme peu changé.');
    if (p.cite) notes.push('L’ancienne mesure est celle que cite le radiologue.');
    const d0 = p.points.at(-1), dit = doc().ia[cle(extrait(d0.rep, d0.f ? d0.f.phrase : d0.phrase))];
    art.replaceChildren(calque(p), h('div', h('h3', p.nom.type, ' ', h('em', p.nom.lieu)), chiffres(p), dit?.simple && h('p', { style: 'margin-top:7px;max-width:66ch' }, dit.simple), notes.map(n => h('p.note', n)),
      bouton(oui ? 'Replier' : 'Ce qu’écrit le radiologue', () => { oui ? ouverts.delete(p.id) : ouverts.add(p.id); remplir(); }, 'nu', { 'aria-expanded': String(oui), style: 'margin:6px 0 0 -9px' })));
    if (oui) art.append(h('.points', [...p.points].reverse().map(x => h('.point', h('.d', M.dateFr(x.date, 1), h('span', M.examenDe(x.examen).nom), x.f && h('span', mesureTxt(x.f))),
      h('div', h('blockquote', '« ', extrait(x.rep, x.f ? x.f.phrase : x.phrase), ' »'), bouton('Voir l’explication', () => { aller('rapport', x.rep); choisir(x.f ? x.f.phrase : x.phrase); }, 'nu', { style: 'margin-left:-9px' }))))));
  };
  remplir(); return art;
}
function phraseResume() {
  const c = M.resume(suivi), l = [], a = (k, un, des) => c[k] && l.push(`${c[k]} ${c[k] > 1 ? des : un}`);
  a('grand', 'plus grand ou plus actif', 'plus grands ou plus actifs'); a('nouveau', 'nouveau', 'nouveaux'); a('mixte', 'd’évolution mixte', 'd’évolution mixte'); a('petit', 'plus petit ou moins actif', 'plus petits ou moins actifs'); a('stable', 'stable', 'stables'); a('disparu', 'disparu', 'disparus'); a('absent', 'non mentionné', 'non mentionnés'); a('aconfirmer', 'à confirmer', 'à confirmer');
  return l.length ? `Sur ${pluriel(suivi.pistes.length, 'élément suivi', 'éléments suivis')} : ${l.join(', ')}.` : '';
}
function vueEvolution() {
  const d = doc(), R = suivi.tries;
  if (!d.rapports.length) return h('.vide', svg('<svg viewBox="0 0 512 440"><g transform="translate(0,-60)"><rect x="92" y="128" width="236" height="292" rx="20" fill="var(--feuille)" stroke="var(--trait)" stroke-width="3" transform="rotate(-9 210 274)"/><rect x="172" y="100" width="248" height="306" rx="20" fill="var(--feuille)" stroke="var(--trait)" stroke-width="3" transform="rotate(5 296 253)"/><circle class="c0" style="stroke-width:7;stroke-dasharray:22 17" cx="286" cy="262" r="98"/><circle class="c1" style="stroke-width:9" cx="286" cy="262" r="55"/></g></svg>'),
    h('h1', 'Posez vos comptes rendus l’un sur l’autre'), h('p', 'Calque les lit, explique les mots du radiologue et montre ce qui a changé d’un examen à l’autre. Rien ne quitte ce PC.'),
    h('.rang', bouton('Ajouter un compte rendu', () => aller('ajout'), 'p'), bouton('Voir un exemple', ouvrirDemo)));
  const der = R[R.length - 1], out = [h('.tete', h('h1', R.length > 1 ? `Du ${M.dateFr(R[0].date)} au ${M.dateFr(der.date)}` : examenDate(der)),
    h('p', phraseResume() || 'Aucune anomalie à suivre n’a été repérée automatiquement. Lisez le compte rendu pour vérifier.', R.length === 1 ? ' Ajoutez un deuxième compte rendu pour voir ce qui change.' : ''),
    h('.dates', R.map(r => h('button', { type: 'button', onclick: () => aller('rapport', r.id) }, M.dateFr(r.date, 1), ' · ', M.examenDe(r.examen).nom))),
    h('p.note', { style: 'font-size:14.5px;margin-top:16px' }, 'Calque lit les textes, pas les images, et ne donne pas de diagnostic. « Plus petit » ou « plus grand » compare les mesures écrites. Le sens pour la santé se discute avec le médecin.'))];
  if (suivi.questions.length) out.push(h('section.groupe', h('h2', 'À confirmer', h('small', 'Calque n’est pas sûr')), suivi.questions.map(q => {
    const rep = v => { d.decisions[`${q.a.id}|${q.b.id}`] = v; garder(); recalculer(); peindre(); };
    const bloc = (r, f) => h('div', h('.d', examenDate(rap(r))), h('blockquote', '« ', extrait(r, f.phrase), ' »'));
    return h('article.question.feuille', h('h3', q.disparu ? 'Ce passage veut-il dire que c’est parti ?' : 'Est-ce la même chose ?'), h('.deux', bloc(q.repA, q.a), bloc(q.repB, q.b)),
      h('.rang', bouton(q.disparu ? 'Oui, ce n’est plus là' : 'Oui, c’est la même', () => rep(true), 'p'), bouton('Non', () => rep(false)), h('span.doux.pt', 'En cas de doute, laissez la question ouverte.')));
  })));
  for (const [k, t, s] of GROUPES) { const l = suivi.pistes.filter(p => p.etat === k); if (l.length) out.push(h('section.groupe', h('h2', t, h('small', s || '')), l.map(carte))); }
  const decs = Object.keys(d.decisions).length; if (decs) out.push(h('p', { style: 'margin-top:26px' }, bouton(`Revoir mes ${pluriel(decs, 'réponse')} « à confirmer »`, () => { const av = d.decisions; d.decisions = {}; garder(); recalculer(); peindre(); annoncer('Les questions sont de nouveau ouvertes.', 'Annuler', () => { d.decisions = av; garder(); recalculer(); peindre(); }); }, 'nu')));
  return out;
}

/* ---------- Comptes rendus ---------- */
function vueRapports() {
  const l = [...suivi.tries].reverse();
  return [h('.tete.rang', h('h1', 'Comptes rendus')), l.length ? l.map(r => { const n = M.analyser(r).filter(f => !f.nie).length; return h('button.ligne.feuille', { type: 'button', onclick: () => aller('rapport', r.id) }, h('.g', h('h3', M.examenDe(r.examen).long), h('p.doux', M.dateFr(r.date))), h('span.doux', n ? pluriel(n, 'élément repéré', 'éléments repérés') : 'rien de repéré')); }) : h('p.doux', 'Aucun compte rendu pour le moment.')];
}
function supprimer(r) {
  const d = doc(), i = d.rapports.indexOf(r), av = d.decisions; d.rapports.splice(i, 1);
  d.decisions = Object.fromEntries(Object.entries(av).filter(([k]) => !k.includes(r.id + ':'))); garder(); recalculer(); aller('rapports');
  annoncer('Compte rendu supprimé.', 'Annuler', () => { d.rapports.splice(i, 0, r); d.decisions = av; garder(); recalculer(); peindre(); });
}
function passages(r) {
  const l = []; for (const f of M.analyser(r)) if (!f.nie) for (const p of [f.phrase]) if (!l.some(x => x.p[0] === p[0])) l.push({ p, f });
  return l.sort((a, b) => a.p[0] - b.p[0]);
}
function choisir(p) { choix = p; peindre(); document.querySelector('mark.oui')?.scrollIntoView({ block: 'center' }); lancerIA(); }
function vueRapport() {
  const r = rap(arg); if (!r) { vue = 'rapports'; return vueRapports(); }
  const ph = M.phrases(r.texte), t = h('.texte.feuille'); let i = 0; const forts = new Set(passages(r).map(x => x.p[0]));
  for (const p of ph) {
    if (p.debut < i) continue; t.append(r.texte.slice(i, p.debut)); const s = r.texte.slice(p.debut, p.fin);
    const oui = choix && choix[0] === p.debut;
    if (forts.has(p.debut) || oui || p.section !== 'technique' && s.length > 30) {
      const m = h('mark' + (oui ? '.oui' : ''), { tabindex: 0, role: 'button', onclick: () => { if (!String(getSelection())) choisirSansSaut([p.debut, p.fin]); }, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisirSansSaut([p.debut, p.fin]); } } }, s);
      if (!forts.has(p.debut) && !oui) m.style.background = 'none'; t.append(m);
    } else t.append(s);
    i = p.fin;
  }
  t.append(r.texte.slice(i));
  return [h('.rang', h('div', h('h1', M.examenDe(r.examen).long), h('p.doux', M.dateFr(r.date))), !demo && h('.rang.pousse.sans-impr', bouton('Corriger', () => aller('ajout', r.id)), bouton('Supprimer', () => supprimer(r), 'x'))),
    scoresDe(r), h('.lecture', t, h('aside.volet.feuille', { 'aria-live': 'polite' }, volet(r)))];
}
function choisirSansSaut(p) { choix = p; const m = document.querySelector('main').scrollTop; peindre(); document.querySelector('main').scrollTop = m; lancerIA(); }
function scoresDe(r) {
  const s = M.scores(r.texte); if (!s.length) return null;
  return h('p', { style: 'margin-top:14px' }, s.map((x, i) => [i ? ' · ' : '', h('b', x.nom + ' : ' + x.val)]), h('span.doux.pt', ' (cliquez la phrase dans le texte pour l’explication)'));
}
// Explication sans IA : phrases écrites à l'avance
function simpleSansIA(r, p) {
  const fs = M.analyser(r).filter(f => f.phrase[0] === p[0]), out = [];
  for (const f of fs) {
    const n = M.typeDe(f.type).nom, lieu = f.site ? M.lieuDe(f) : null, g = GLOSSAIRE.find(x => x.t.toLowerCase() === { ganglion: 'adénopathie', lithiase: 'lithiase', stenose: 'sténose', lytique: 'lytique' }[f.type] || x.t.toLowerCase() === n.toLowerCase());
    if (f.nie) { out.push(`Le radiologue écrit qu’il n’y en a pas : ${n.toLowerCase()}${lieu ? ` (${lieu})` : ''}.`); continue; }
    out.push(`${n}${lieu ? ` · ${lieu}` : ''}${f.mm !== null ? ` · ${M.fmt(f.mm)} mm` : ''}.${f.type === 'foyer' ? ' Une zone qui retient plus de produit que les tissus voisins : elle « s’allume » sur l’image.' : g ? ' ' + g.s : ''}`);
    if (f.mm !== null && f.mmAvant !== null) out.push(`Taille : ${M.fmt(f.mmAvant)} mm avant, ${M.fmt(f.mm)} mm maintenant.`);
    if (f.suv !== null && f.suvAvant !== null) out.push(`Activité au TEP-scan : SUV ${M.fmtS(f.suvAvant)} avant, ${M.fmtS(f.suv)} maintenant.`);
    const d = { stable: 'Le radiologue le décrit comme stable.', petit: 'Le radiologue décrit une diminution.', grand: 'Le radiologue décrit une augmentation.', nouveau: 'Le radiologue le décrit comme nouveau.', disparu: 'Le radiologue écrit que ce n’est plus visible.' }[f.dit]; if (d) out.push(d);
  }
  return [...new Set(out)];
}
function volet(r) {
  const concl = M.conclusionDe(r.texte), p = choix, src = p ? r.texte.slice(p[0], p[1]).replace(/\s+/g, ' ').trim() : concl;
  if (!src) return [h('h3', 'Cliquez une phrase'), h('p.doux', 'L’explication apparaît ici.')];
  const a = doc().ia[cle(src)], mots = [...new Map(M.termes(src).map(t => [t.g.t, t.g])).values()], sans = p ? simpleSansIA(r, p) : [];
  const out = [h('h3', p ? 'Ce que dit ce passage' : 'La conclusion'), h('blockquote', '« ', src, ' »')];
  if (a?.simple) out.push(h('p.simple', a.simple), h('p.par', 'Écrit par l’IA et relu par un contrôle automatique. Elle peut se tromper : le texte du radiologue fait foi.'));
  else if (sans.length) out.push(...sans.map(s => h('p.simple', s)));
  if (!a) { if (E.ia?.installee) out.push(h('p.par', travail && travail.k === cle(src) ? 'L’IA écrit une explication…' : D.reglages.auto ? 'L’explication de l’IA arrive.' : bouton('Expliquer avec l’IA', () => lancerIA(true), 'nu', { style: 'margin-left:-9px' }))); else if (!sans.length && !mots.length) out.push(h('p.doux', 'Installez l’IA dans les réglages pour une explication en mots simples.')); }
  else if (a.refus) out.push(h('p.par', 'L’IA n’a pas donné d’explication assez fiable pour ce passage. Les définitions ci-dessous sont sûres.'), bouton('Réessayer', () => { delete doc().ia[cle(src)]; peindre(); lancerIA(); }, 'nu', { style: 'margin-left:-9px' }));
  if (mots.length) out.push(h('details', { open: !a?.simple }, h('summary', 'Les mots, avec le détail médical'), h('dl', mots.map(g => h('div', h('dt', g.t), h('dd', g.s), h('dd.m', g.d))))));
  if (p && concl) out.push(h('p', { style: 'margin-top:15px' }, bouton('Revenir à la conclusion', () => choisirSansSaut(null), 'nu', { style: 'margin-left:-9px' })));
  return out;
}

/* ---------- Ajouter ---------- */
let abandon = null;
function vueAjout() {
  const z = h('div'), ex = arg && rap(arg);
  if (ex) formulaire(z, { texte: ex.texte, pages: [], ex }); else depot(z);
  return [h('.tete', h('h1', ex ? 'Corriger le compte rendu' : 'Ajouter un compte rendu')), z];
}
function depot(z, msg) {
  const inp = h('input', { type: 'file', accept: '.pdf,image/*,.heic,.heif', multiple: true, style: 'display:none', onchange: () => inp.files.length && lire([...inp.files]) });
  const lire = async fs => {
    const ctl = abandon = new AbortController(), t = h('h2', 'Lecture…'); z.replaceChildren(h('.depot', { role: 'status' }, t, h('p.doux', 'Sur ce PC, sans internet. Une photo peut prendre une minute.'), h('.rang', bouton('Annuler', () => { ctl.abort(); depot(z); }))));
    try {
      const { lireFichier } = await import('./lecture.js'); const pages = [];
      for (const f of fs) pages.push(...await lireFichier(f, s => t.textContent = s, ctl.signal));
      if (ctl.signal.aborted) return; abandon = null;
      formulaire(z, { texte: pages.map(p => p.texte).join('\n\n'), pages });
    } catch (e) { if (!ctl.signal.aborted) depot(z, e.message || 'Ce fichier n’a pas pu être lu.'); }
  };
  const zone = h('.depot', { ondragover: e => { e.preventDefault(); zone.classList.add('sur'); }, ondragleave: () => zone.classList.remove('sur'), ondrop: e => { e.preventDefault(); zone.classList.remove('sur'); if (e.dataTransfer.files.length) lire([...e.dataTransfer.files]); } },
    h('h2', 'Déposez le PDF ou les photos ici'), h('p.doux', 'Un seul compte rendu à la fois. S’il a plusieurs pages, prenez toutes les photos ensemble, dans l’ordre.'),
    h('.rang', bouton('Choisir les fichiers', () => inp.click(), 'p'), bouton('Coller du texte', () => formulaire(z, { texte: '', pages: [] }))), inp);
  z.replaceChildren(...[msg && h('p.err', { role: 'alert', style: 'margin-bottom:16px' }, msg), zone, h('p.note', 'Gardez vos fichiers d’origine : Calque n’enregistre que le texte.')].filter(Boolean));
}
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());

async function formulaire(z, { texte, pages, ex }) {
  const ta = h('textarea.grand', { spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', writingsuggestions: 'false', 'aria-label': 'Texte du compte rendu', placeholder: 'Collez ici le texte du compte rendu', value: texte });
  const ocr = pages.some(p => p.ocr), dt = h('input', { type: 'date', max: AUJ() }), ty = h('select', EXAMENS.map(e => h('option', { value: e.id }, e.long)));
  const err = h('p.err', { role: 'alert' }), coche = h('input', { type: 'checkbox' });
  let mainD = false, mainT = false;
  const deviner = () => { if (!mainD) dt.value = M.devinerDate(ta.value, AUJ()) || ''; if (!mainT) ty.value = M.devinerExamen(ta.value); };
  if (ex) { dt.value = ex.date; ty.value = ex.examen; mainD = mainT = true; } else deviner();
  dt.oninput = () => mainD = true; ty.oninput = () => mainT = true; ta.oninput = deviner;
  const relire = async (i, tour) => { const { lireImage } = await import('./lecture.js'); annoncer('Nouvelle lecture de la page…'); try { pages[i] = await lireImage(pages[i].image, tour); formulaire(z, { texte: pages.map(p => p.texte).join('\n\n'), pages }); annoncer('Page relue.'); } catch (e) { annoncer(e.message); } };
  let chiffres = null;
  if (ocr) {
    const { aRelire } = await import('./lecture.js'), l = aRelire(pages), flou = pages.some(p => p.ocr && p.conf < 72);
    chiffres = h('section.chiffres.feuille', h('h2', 'Vérifiez les chiffres'), h('p.doux', { style: 'margin-top:6px' }, 'En haut de chaque case, ce qui est sur la page. En dessous, ce que Calque a lu. Un chiffre mal lu fausse toute la suite.', flou ? ' La photo est peu nette : reprenez-la bien à plat et en pleine lumière si vous voyez beaucoup d’erreurs.' : ''),
      h('.gr', l.map(m => { let val = m.t; return h('.chiffre' + (m.doute ? '.dou' : ''), h('img', { src: m.img, alt: 'Extrait de la page' }), h('input', { value: m.t, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Valeur lue', onchange: e => {
        const n = e.target.value.trim(); if (!n || n === val) return; const ctx = m.avant + val; let p = ta.value.indexOf(ctx); if (p >= 0) p += m.avant.length; else p = ta.value.indexOf(val);
        if (p < 0) return annoncer('Corrigez aussi ce chiffre dans le texte.'); ta.value = ta.value.slice(0, p) + n + ta.value.slice(p + val.length); val = n; deviner(); } })); })),
      l.length ? h('label.coche', { style: 'margin-top:12px' }, coche, 'J’ai vérifié ces chiffres') : h('p.note', 'Aucun chiffre repéré.'));
    if (!l.length) coche.checked = true; else coche.checked = false;
  } else coche.checked = true;
  const ok = async () => {
    err.textContent = ''; if (ta.value.trim().length < 40) return err.textContent = 'Le texte est vide ou trop court.'; if (!dt.value) return err.textContent = 'Indiquez la date de l’examen.'; if (!coche.checked) { err.textContent = 'Vérifiez les chiffres, puis cochez la case.'; chiffres.scrollIntoView({ block: 'start' }); return; }
    const d = doc(), jumeau = d.rapports.find(r => r !== ex && r.date === dt.value && r.examen === ty.value);
    if (jumeau && !await confirmer('Déjà ajouté ?', `Vous avez déjà un compte rendu de ce type à cette date (${examenDate(jumeau)}).`, 'Ajouter quand même')) return;
    if (ex) { if (ex.texte !== ta.value) d.decisions = Object.fromEntries(Object.entries(d.decisions).filter(([k]) => !k.includes(ex.id + ':'))); Object.assign(ex, { texte: ta.value, date: dt.value, examen: ty.value }); }
    else d.rapports.push({ id: 'r' + Date.now().toString(36), texte: ta.value, date: dt.value, examen: ty.value, source: pages.length ? ocr ? 'photo' : 'pdf' : 'texte', ajoute: AUJ() });
    await garder(); recalculer(); aller(ex ? 'rapport' : 'evolution', ex ? ex.id : null); annoncer(ex ? 'Correction enregistrée.' : 'Compte rendu ajouté.'); lancerIA();
  };
  z.replaceChildren(...[chiffres, h('.verif', { style: pages.length ? '' : 'grid-template-columns:minmax(0,1fr)' }, pages.length ? h('.pages.feuille', pages.map((p, i) => h('figure', h('img', { src: p.apercu, alt: `Page ${i + 1}` }), p.image && bouton('Tourner', () => relire(i, (p.tour + 1) % 4))))) : null, h('div', ta)),
    h('.pied.feuille', h('label.ch', 'Date de l’examen', dt), h('label.ch', 'Type d’examen', ty), h('.rang', err, bouton('Annuler', () => ex ? aller('rapport', ex.id) : aller('evolution')), bouton('Enregistrer', ok, 'p')))].filter(Boolean));
}

/* ---------- Questions ---------- */
function modeles() {
  const q = [], n = p => `${p.nom.type.toLowerCase()} (${p.nom.lieu})`;
  for (const p of suivi.pistes) {
    const c = p.comp || {}, v = c.mm ? ` passe de ${M.fmt(c.mm.avant)} à ${M.fmt(c.mm.apres)} mm` : c.suv ? ` : le SUV passe de ${M.fmtS(c.suv.avant)} à ${M.fmtS(c.suv.apres)}` : '';
    if (p.etat === 'grand') q.push(`${p.nom.type} (${p.nom.lieu})${v || ' est décrit comme augmenté'}. Qu’est-ce que cela change pour la suite ?`);
    if (p.etat === 'nouveau') q.push(`Le compte rendu décrit un nouvel élément : ${n(p)}. Qu’est-ce que cela peut être, et faut-il un contrôle ?`);
    if (p.etat === 'mixte') q.push(`${p.nom.type} (${p.nom.lieu}) : une mesure monte et l’autre baisse. Comment faut-il le lire ?`);
    if (p.etat === 'absent') q.push(`Le dernier compte rendu ne parle plus de : ${n(p)}. Est-ce encore là ?`);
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
  const src = suivi.pistes.slice(0, 9).map(p => `- ${p.nom.type}, ${p.nom.lieu} : ${M.ETATS[p.etat].toLowerCase()}${M.phraseEvolution(p) ? ', ' + M.phraseEvolution(p) : ''}`).join('\n') + '\n' + M.conclusionDe(suivi.tries.at(-1).texte);
  try { const r = await demander(d => api('ia', d).then(x => x.texte), demandeQuestions(src), src); iaQ = false; if (r.ok) { ajouterQ(r.questions); annoncer('Idées ajoutées. Gardez celles qui vous parlent.'); } else annoncer('L’IA n’a pas trouvé de question assez sûre.'); }
  catch (e) { annoncer(e.message); }
  iaQ = false; if (vue === 'questions') peindre();
}

/* ---------- IA en arrière-plan ---------- */
let travail = null, serre = false, arretIA = null, fileIA = [], faitIA = 0, erreurIA = '', tourne = false;
function taches() {
  const d = doc(), l = [], aj = (src, dem, k = cle(src)) => { if (src && !d.ia[k] && !l.some(x => x.k === k)) l.push({ k, src, dem }); };
  if (vue === 'rapport' && rap(arg) && choix) { const r = rap(arg), s = r.texte.slice(...choix).replace(/\s+/g, ' ').trim(); aj(s, () => demandePassage(s)); }
  for (const r of [...suivi.tries].reverse()) { const c = M.conclusionDe(r.texte); aj(c, () => demandeConclusion(c.slice(0, 1800))); }
  for (const r of [...suivi.tries].reverse()) for (const { p } of passages(r)) { const s = r.texte.slice(...p).replace(/\s+/g, ' ').trim(); aj(s, () => demandePassage(s)); }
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
      if (vue === 'rapport') { const v = document.querySelector('.volet'), x = rap(arg); if (v && x) { const s = v.scrollTop; v.replaceChildren(...volet(x).flat(3).filter(Boolean)); v.scrollTop = s; } } else if (vue === 'evolution' && !document.querySelector('dialog')) peindre();
      if (force && !D.reglages.auto) break;
    }
  } catch (e) { if (!ctl.signal.aborted) erreurIA = e.message; }
  if (arretIA === ctl) { tourne = false; travail = null; peindreEtatIA(); }
}
function arreterIA() { arretIA?.abort(); arretIA = null; tourne = false; travail = null; }
function peindreEtatIA() {
  const z = document.getElementById('etatia'); if (!z) return; const i = E.ia || {};
  const c = i.etape ? [h('p.pt', i.etape === 'verifie' ? 'Vérification du fichier…' : `Téléchargement de l’IA : ${taille(i.recu)} sur ${taille(i.taille)}`), h('.barre', h('i', { style: `width:${i.recu / i.taille * 100}%` }))]
    : !i.installee ? [h('p.pt.doux', 'L’IA n’est pas installée.'), bouton('Installer l’IA', () => aller('reglages'))]
    : erreurIA ? [h('p.pt.err', erreurIA), bouton('Réessayer', () => lancerIA(true))]
    : travail ? [serre && h('p.pt', { style: 'color:var(--grand)' }, 'Peu de mémoire libre : l’IA sera très lente. Fermez votre navigateur et les autres programmes.'), h('p.pt', `L’IA explique : ${faitIA + 1} sur ${faitIA + fileIA.length}`), h('.barre', h('i', { style: `width:${faitIA / (faitIA + fileIA.length) * 100}%` })), bouton('Mettre en pause', () => { arreterIA(); D.reglages.auto = false; garder(); peindre(); }, 'nu')]
    : !D.reglages.auto && taches().length ? [h('p.pt.doux', 'IA en pause.'), bouton('Reprendre', () => { D.reglages.auto = true; garder(); peindre(); lancerIA(); }, 'nu')] : [];
  z.replaceChildren(...c.flat(2).filter(Boolean)); z.style.cssText = 'display:grid;gap:8px';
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

const VUES = { evolution: vueEvolution, rapports: vueRapports, rapport: vueRapport, ajout: vueAjout, questions: vueQuestions, reglages: vueReglages };
demarrer();

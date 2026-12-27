// Le moteur : lit un compte rendu en français, repère les anomalies, et compare
// les comptes rendus entre eux. Tout ici est du code ordinaire, sans IA.
import { TYPES, SITES, REGIONS, EXAMENS, GLOSSAIRE } from './lexique.js';

// En JavaScript, \b ne comprend pas les lettres accentuées : on le remplace.
const L = '[\\p{L}\\p{N}]';
export const u = (re, f = 'iu') => new RegExp(
  re.source.replace(/\\b/g, `(?:(?<!${L})(?=${L})|(?<=${L})(?!${L}))`), f);

const T = TYPES.map(t => ({ ...t, x: u(t.re, 'giu') }));
const Z = SITES.map(s => ({ ...s, x: u(s.re, 'giu') }));
const X = EXAMENS.map(e => ({ ...e, x: u(e.re, 'giu') }));
const GL = GLOSSAIRE.map(g => ({ ...g, x: u(g.re, 'giu') }));
export const typeDe = id => TYPES.find(t => t.id === id);
export const siteDe = id => SITES.find(s => s.id === id);
export const examenDe = id => EXAMENS.find(e => e.id === id) || EXAMENS[EXAMENS.length - 1];

const SECTIONS = [
  ['indication', /^(?:indications?|renseignements? cliniques?|motif|contexte|ant[ée]c[ée]dents|histoire de la maladie)\b/],
  ['technique', /^(?:techniques?|protocole|m[ée]thode|acquisition|r[ée]alisation de l.examen|dosim[ée]trie|dose)\b/],
  ['conclusion', /^(?:conclusions?|synth[èe]se|au total|impression|en conclusion|en r[ée]sum[ée])\b/],
  ['resultats', /^(?:r[ée]sultats?|compte[- ]rendu|description|interpr[ée]tation|analyse|lecture|constatations|comparaison|examens? comparatifs?)\b/],
].map(([id, re]) => [id, u(re)]);

/* ---------- Texte ---------- */

// Même longueur que l'original, pour que les positions restent justes.
function adoucir(texte) {
  const t = texte.replace(/\r/g, ' ').replace(/[\t\u00a0\u202f]/g, ' ').replace(/[’`]/g, "'");
  const c = [...t].length === t.length ? t.split('') : t.split('');
  for (let i = 0; i < c.length; i++) {
    if (c[i] !== '\n') continue;
    let a = i - 1; while (a >= 0 && c[a] === ' ') a--;
    let b = i + 1; while (b < c.length && c[b] === ' ') b++;
    if (c[b] === '\n' && a >= 0 && !/[.:;!?\n]/.test(c[a])) { // ligne vide au milieu d'une phrase
      let e = b; while (e < c.length && /\s/.test(c[e])) e++;
      if (/[\p{Ll}(]/u.test(c[e] || '') && !(a > 0 && i - a > 60)) { for (let k = i; k < e; k++) c[k] = ' '; continue; }
    }
    if (a < 0 || b >= c.length || c[b] === '\n' || c[a] === '\n') continue;
    if (/[.:;!?]/.test(c[a])) continue;
    let l = a; while (l > 0 && c[l - 1] !== '\n') l--;
    const suite = c.slice(b, b + 40).join('');
    const puce = /^[-•*·▪]/.test(suite) || /^[\p{Lu}][^\n.]{0,38}:/u.test(suite);
    if (/[\p{Ll}\d(]/u.test(c[b]) || c[a] === ',' || a - l > 64 && !puce) c[i] = ' '; // ligne coupée par la mise en page
  }
  return c.join('');
}

export function phrases(texte) {
  const t = adoucir(texte);
  const out = [];
  let debut = 0, section = 'resultats', region = null;
  const pousser = fin => {
    let a = debut, b = fin;
    while (a < b && /[\s•*·▪-]/.test(t[a])) a++;
    while (b > a && /\s/.test(t[b - 1])) b--;
    debut = fin;
    if (b <= a) return;
    let s = t.slice(a, b);
    // Titre de rubrique, seul ou suivi du texte
    for (const [id, re] of SECTIONS) {
      if (re.test(s)) {
        const m = s.match(/^[^:\n.]{0,45}:/);
        const seul = s.length < 48 && !/\d\s?(?:mm|cm)/.test(s) && !/,/.test(s);
        if (m || seul || /^(?:au total|en conclusion|en résumé)/i.test(s)) { section = id; region = null; }
        break;
      }
    }
    // Titre de zone : « Thorax : », « Étage abdominal : »
    const z = s.match(/^([\p{L}\s\-/']{3,40}?)\s*:\s*/u);
    if (z) { const r = regionDuTitre(z[1]); if (r) region = r; }
    else if (s.length < 40 && !/[.\d]/.test(s)) { const r = regionDuTitre(s); if (r) region = r; }
    out.push({ debut: a, fin: b, texte: s, section, region });
  };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\n') pousser(i + 1);
    else if (/[.;!?]/.test(ch)) {
      const avant = t.slice(Math.max(0, i - 6), i);
      const suite = t.slice(i + 1, i + 4);
      if (ch === '.' && /\d$/.test(avant) && /^\d/.test(suite)) continue;
      if (ch === '.' && /(?:^|\s)(?:dr|pr|m|mme|env|cf|max|moy|inf|sup|dt|gche|ex|n)$/i.test(avant)) continue;
      if (/^\s|^$/.test(suite)) pousser(i + 1);
    }
  }
  pousser(t.length);
  return out;
}

function regionDuTitre(s) {
  const x = s.toLowerCase();
  if (/thora|poum|pulm|médiast|sus-diaph/.test(x)) return 'thorax';
  if (/abdo|foie|hépat|sous-diaph/.test(x)) return 'abdomen';
  if (/pelv/.test(x)) return 'pelvis';
  if (/\bcou\b|cervic|orl|tête et cou/.test(x)) return 'cou';
  if (/crân|céréb|encéph/.test(x)) return 'tete';
  if (/\bos\b|osseu|squelet|rachis/.test(x)) return 'os';
  if (/\bsein|mamm/.test(x)) return 'sein';
  return null;
}

/* ---------- Examen et date ---------- */

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const sansAccent = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const MOISN = MOIS.map(sansAccent);
const iso = (a, m, j) => {
  a = +a; m = +m; j = +j; if (a < 100) a += 2000;
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCMonth() === m - 1 && a > 1990 && a < 2100 ? d.toISOString().slice(0, 10) : null;
};
export function datesDans(texte) {
  const out = [];
  for (const m of texte.matchAll(/(?<!\d)(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)/g)) {
    const d = iso(m[3], m[2], m[1]); if (d) out.push({ d, pos: m.index, len: m[0].length });
  }
  for (const m of texte.matchAll(/(?<!\d)(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(\d{4})/gi)) {
    const d = iso(m[3], MOISN.indexOf(sansAccent(m[2])) + 1, m[1]); if (d) out.push({ d, pos: m.index, len: m[0].length });
  }
  return out.sort((a, b) => a.pos - b.pos);
}
export function dateFr(d, court) {
  if (!d) return 'date inconnue';
  const [a, m, j] = d.split('-').map(Number);
  const jj = j === 1 ? '1er' : j;
  return court ? `${String(j).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}` : `${jj} ${MOIS[m - 1]} ${a}`;
}

// La date de l'examen, et si Calque en est sûr : { d, sure, extrait }
export function chercherDate(texte, aujourdhui) {
  const notes = new Map();
  for (const { d, pos, len } of datesDans(texte)) {
    const avant = texte.slice(Math.max(0, pos - 60), pos).toLowerCase();
    let n = 10 - pos / 400;
    if (/n[ée]+(?:\(e\)|e)?\s*(?:le)?\s*:?\s*$|naissance[^\n]{0,20}$|ddn[^\n]{0,8}$/.test(avant)) continue;
    if (/(?:contre|compar|antérieur|précédent|depuis|par rapport|opéré|traitement|découvert|connue?|initial|prescri|ordonnance|édité|imprimé|dicté|validé|signé|envoyé|reçu|rendez-vous|prochain)[^\n.]{0,45}$/.test(avant)) n -= 20;
    if (/(?:examen|réalisée?|effectuée?|date|scanner|irm|tep|tdm|fdg|échographie|mammographie|radiographie|scintigraphie)[^\n.]{0,30}$/.test(avant)) n += 8;
    if (aujourdhui && d > aujourdhui) n -= 30;
    if (!notes.has(d) || notes.get(d).n < n) notes.set(d, { d, n, extrait: texte.slice(Math.max(0, pos - 34), pos + len + 6).replace(/\s+/g, ' ').trim() });
  }
  const l = [...notes.values()].sort((x, y) => y.n - x.n);
  if (!l.length || l[0].n <= -10) return { d: null, sure: false, extrait: '' };
  return { d: l[0].d, sure: l[0].n >= 12 && (l.length < 2 || l[0].n - l[1].n >= 4), extrait: l[0].extrait };
}
export const devinerDate = (texte, aujourdhui) => chercherDate(texte, aujourdhui).d;

// Range des pages lues en comptes rendus. Pages : { texte, source, pdf } dans l'ordre des fichiers.
// Un PDF est un compte rendu ; une photo rejoint la précédente sauf si elle en commence un autre.
export function regrouper(pages, aujourdhui) {
  const G = [];
  const entete = t => { const x = t.slice(0, 750), n = t.match(/page\s*:?\s*(\d{1,2})\s*(?:\/|sur)\s*(\d{1,2})/i); return { suite: !!n && +n[1] > 1, d: chercherDate(x, aujourdhui).d, e: devinerExamen(x), rub: phrases(x).some(p => p.section === 'indication' || p.section === 'technique') }; };
  const fini = g => g.pages.some(p => phrases(p.texte).some(q => q.section === 'conclusion'));
  for (const p of pages) {
    const g = G[G.length - 1], h = entete(p.texte); let neuf;
    if (!g) neuf = true;
    else if (g.source !== p.source && (p.pdf || g.pdf)) neuf = true;
    else if (h.suite) neuf = false;
    else if (h.d && h.e !== 'AUTRE' && g.d) neuf = h.d !== g.d || h.e !== g.e && h.rub;
    else neuf = h.rub && fini(g);
    if (neuf) G.push({ pages: [p], source: p.source, pdf: p.pdf, d: h.d, e: h.e }); else { g.pages.push(p); g.source = p.source; g.d ||= h.d; if (g.e === 'AUTRE') g.e = h.e; }
  }
  return G.map(g => g.pages);
}

export function devinerExamen(texte) {
  const phr = phrases(texte);
  const debut = adoucir(texte).slice(0, 700);
  let mieux = 'AUTRE', note = 0;
  for (const e of X) {
    let n = 0;
    for (const m of debut.matchAll(e.x)) {
      const avant = debut.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
      if (/(?:contre|compar|antérieur|précédent|suite|découvert|sur (?:un|le)|depuis)[^\n]{0,30}$/.test(avant)) continue;
      n = Math.max(n, 10 - m.index / 120 + (e.id === 'TEP' ? 3 : 0));
    }
    for (const p of phr) if (p.section === 'technique') { e.x.lastIndex = 0; if (e.x.test(p.texte)) n += 2; }
    if (n > note) { note = n; mieux = e.id; }
  }
  return mieux;
}

export function regionsCouvertes(texte, examen) {
  if (examen === 'TEP' || examen === 'SCINTI') return ['thorax', 'abdomen', 'pelvis', 'cou', 'os'];
  if (examen === 'MAMMO') return ['sein'];
  const t = adoucir(texte).slice(0, 700).toLowerCase(), r = new Set();
  if (/thora|pulmon|poumon|\btap\b/.test(t)) r.add('thorax');
  if (/abdom|hépat|foie|\btap\b/.test(t)) r.add('abdomen');
  if (/pelvi|prostat|\btap\b/.test(t)) r.add('pelvis');
  if (/cérébr|crân|encéphal/.test(t)) r.add('tete');
  if (/cervic|thyro/.test(t)) r.add('cou');
  if (/mammaire|\bseins?\b/.test(t)) r.add('sein');
  if (/rachis|genou|épaule|osseu|hanche|bassin/.test(t)) r.add('os');
  if (r.has('thorax') || r.has('abdomen')) r.add('os');
  return [...r];
}

/* ---------- Mesures ---------- */

const N = '(\\d+(?:[.,]\\d+)?)';
const RE_MES = new RegExp(`${N}(?:\\s*(mm|cm))?(?:\\s*(?:x|×|\\*|sur|par)\\s*${N}(?:\\s*(mm|cm))?)?(?:\\s*(?:x|×|\\*|sur|par)\\s*${N}(?:\\s*(mm|cm))?)?`, 'giu');
const RE_SUV = new RegExp(`SUV\\s?-?(?:max|peak|moyen|mean)?\\.?\\s*(?:[ée]tait|est|mesur[ée]e?|estim[ée]e?|passe|pass[ée]e?)?\\s*(?:à|a|de|=|:|~|environ|était de|est de|passant de|passé de)?\\s*(?:de|à|environ)?\\s*${N}`, 'giu');
const AVANT = /(?:contre|versus|\bvs\b|au lieu de|précédemment|antérieurement|auparavant|initialement|mesurai(?:t|ent)|était (?:de|à)|étaient|pour (?=\d)|passant de|passée?s? de|passe de|passent de|l'examen (?:précédent|antérieur))/iu;
const MAINT = /(?:actuellement|ce jour|aujourd'hui|mesure (?:ce|désormais|maintenant)|désormais|maintenant|à présent)/iu;
const num = s => parseFloat(s.replace(',', '.'));

export function mesures(s) {
  const v = [];
  for (const m of s.matchAll(RE_SUV)) {
    const p = m.index + m[0].length - m[1].length;
    const apres = s.slice(p + m[1].length);
    if (/^\s*(?:mm|cm|%)/.test(apres)) continue;
    const autour = s.slice(Math.max(0, m.index - 45), m.index).toLowerCase() + ' ' + m[0].toLowerCase();
    if (/référence|bruit de fond|pool sanguin|fond hépatique|foie sain|médiastinal de réf/.test(autour) || /^\s*(?:pour le |au niveau du )?(?:foie|pool|médiastin) (?:de référence|sain|vasculaire)/i.test(apres)) continue;
    v.push({ k: 'suv', val: num(m[1]), a: p, b: p + m[1].length, tete: m.index });
  }
  for (const m of s.matchAll(RE_MES)) {
    const un = m[6] || m[4] || m[2]; if (!un) continue;
    if (v.some(x => m.index < x.b && m.index + m[0].length > x.a)) continue;
    const avant = s.slice(Math.max(0, m.index - 22), m.index);
    const apres = s.slice(m.index + m[0].length);
    if (/(?:à|situ[ée]e? à)\s*$/i.test(avant) && /^\s*(?:du |de la |de l'|des |en |au-dess|sous )/i.test(apres) && !/(?:mesur|passant|passé|diam|augment|diminu|réduit|estim|contre|de \d[\d.,]*(?:\s*[cm]m)? )/i.test(s.slice(Math.max(0, m.index - 40), m.index))) continue; // une distance
    if (/(?:coupes?|épaisseur de coupe|marge|incréments?)\s*(?:de|:)?\s*$/i.test(avant)) continue;
    const dims = [[m[1], m[2]], [m[3], m[4]], [m[5], m[6]]].filter(x => x[0])
      .map(([n, w]) => Math.round(num(n) * ((w || un).toLowerCase() === 'cm' ? 10 : 1) * 10) / 10);
    v.push({ k: 'mm', val: Math.max(...dims), dims, a: m.index, b: m.index + m[0].length, tete: m.index });
  }
  // « de 21 à 13 mm » : l'unité n'est écrite qu'une fois
  for (const m of s.matchAll(new RegExp(`(?:pass|évolu|diminu|augment|régress|rédui)[^.;]{0,40}?de\\s*${N}\\s*(?:à|puis)\\s*${N}\\s*(mm|cm)`, 'giu'))) {
    const k = m[3].toLowerCase() === 'cm' ? 10 : 1, p = m.index + m[0].indexOf(m[1]);
    const d = v.find(x => x.k === 'mm' && x.b === m.index + m[0].length);
    if (d) v.push({ k: 'mm', val: num(m[1]) * k, dims: [num(m[1]) * k], a: p, b: p + m[1].length, tete: p, force: true });
  }
  v.sort((x, y) => x.a - y.a);
  // « contre 8,1 » après un SUV : le nombre n'a pas d'unité
  const plus = [];
  for (const m of s.matchAll(new RegExp(`(?:contre|versus|vs\\.?|au lieu de|précédemment|antérieurement|initialement|à)\\s*(?:à|de|:)?\\s*${N}(?!\\s*(?:mm|cm|%|mois|ans?|semaines?|jours?|[/\\-.]\\d|x|×|er|e\\b))(?![\\d.,]*\\d)`, 'giu'))) {
    const p = m.index + m[0].length - m[1].length;
    if (v.some(x => p < x.b && p + m[1].length > x.a)) continue;
    const d = [...v].filter(x => x.b <= m.index + 1).pop();
    if (d && d.k === 'suv' && m.index - d.b < 40) plus.push({ k: 'suv', val: num(m[1]), a: p, b: p + m[1].length, tete: m.index, nu: true });
  }
  v.push(...plus); v.sort((x, y) => x.a - y.a);
  let etat = 'mtn', fin = 0;
  for (const x of v) {
    const trou = s.slice(fin, x.a);
    const pa = trou.search(AVANT), pm = trou.search(MAINT);
    if (/^\s*(?:mm|cm)?\s*(?:à|puis)\s*$/i.test(trou) && fin) etat = 'mtn';           // « de 8 à 4 »
    else if (pa >= 0 && pa > pm) etat = 'avant';
    else if (pm >= 0) etat = 'mtn';
    else if (fin && !/^\s*[([]/.test(trou) && /[,;]|\bet\b|\bavec\b|\)/.test(trou)) etat = 'mtn';
    // « 12 mm le 03/02/2026 » entre parenthèses : une mesure ancienne
    if (etat === 'mtn' && /^\s*(?:mm|cm)?\s*(?:le|en|au)\s+(?:\d{1,2}[/.]|\d{1,2}\s+\p{L}+\s+\d{4}|janv|févr|mars|avril|mai|juin|juil|août|sept|oct|nov|déc)/iu.test(s.slice(x.b)) && /[([]\s*(?:SUV\S*\s*)?$/i.test(s.slice(0, x.a))) etat = 'avant';
    // « 72 mm précédemment » : le mot vient après
    const postAvant = /^\s*(?:mm|cm)?\s*(?:précédemment|antérieurement|auparavant|initialement|(?:sur|à|lors de) (?:l'examen|du) (?:précédent|antérieur|initial))(?!\s*(?:à|de|:)?\s*\d)/i.test(s.slice(x.b));
    // « (12 mm, SUVmax 5,2 le 12/03/2026) » : toute la parenthèse est ancienne
    const par = s.lastIndexOf('(', x.a), finPar = s.indexOf(')', x.a);
    if (par > 0 && s.indexOf(')', par) === finPar && v.some(y => y !== x && y.k === x.k && y.b <= par) && /(?:le|en) (?:\d{1,2}[/. ]|janv|févr|mars|avril|mai|juin|juil|août|sept|oct|nov|déc)/i.test(s.slice(par, finPar))) { x.avant = true; fin = x.b; etat = 'mtn'; continue; }
    if (postAvant) { x.avant = true; fin = x.b; continue; }
    if (x.force) etat = 'avant';
    x.avant = etat === 'avant'; fin = x.b;
  }
  return v;
}

/* ---------- Anomalies ---------- */

const NEG = u(/\b(?:pas d(?:e|es|u)?|pas d'|absence d(?:e|es|u)?|absence d'|aucune?|sans|ni|n'(?:y a|existe|a) (?:pas|plus)|non (?:retrouv|visualis)[ée]e?s?|indemnes? de)\b/, 'giu');
const FIN_NEG = u(/\b(?:mais|en revanche|hormis|except[ée]|en dehors|à l'exception|par contre|toutefois|cependant|persistance|pr[ée]sence|en rapport|on note)\b/, 'giu');
const MOTS = {
  disparu: u(/\bdisparition (?!partielle|incompl|quasi)|\bdispar(?:u|ue|us|ues)\b|\br[ée]solu(?:e|s|es)?\b|\br[ée]solution (?:compl[èe]te|de)\b|\bn(?:e |')(?:est|sont|s?e?) ?(?:est |sont )?plus (?:visibles?|retrouv|individualis|vu|identifi|fixant)|\bplus de fixation\b|\bne fixent? plus\b/),
  petit: u(/\bquasi-?\s?disparition\b|\bdisparition (?:partielle|incompl[èe]te)\b|\br[ée]gress(?:ion|[ée]e?s?|e|ent|ant)\b|\bdiminu(?:tion|[ée]e?s?|e|ent|ant)\b|\br[ée]duction\b|\br[ée]duite?s?\b|\bmoins (?:volumineu|intens|actif|active|hyperm)/),
  grand: u(/\bmajor(?:ation|[ée]e?s?|ant)\b|\baugment(?:ation|[ée]e?s?|e|ent|ant)\b|\bprogress(?:ion|[ée]e?s?|e|ent|ive|if)\b|\baccrue?s?\b|\baccroissement\b|(?<!(?:le|la|les|dont) )\bplus (?:volumineu|intens|active?s?\b|hyperm)|\bcroissance\b/),
  stable: u(/\bstables?\b|\bstabilit[ée]\b|\binchang[ée]e?s?\b|\bsans (?:modification|changement|[ée]volution)\b|\bsuperposables?\b|\bidentiques?\b|\bpas d'[ée]volution\b|\bnon [ée]volutif|\b(?:non|pas|peu) (?:significativement |notablement )?modifi[ée]|\b(?:sans|pas de|pas d') ?(?:majoration|augmentation|progression)\b/),
  nouveau: u(/\bapparition\b|\bapparue?s?\b|\bnouve(?:au|aux|l|lle|lles)\b|\bde novo\b|\bnon (?:visibles?|d[ée]crite?s?|pr[ée]sente?s?|connue?s?) (?:sur|ant[ée]rieurement|auparavant|pr[ée]c[ée]demment|lors)/),
};
function dit(s) {
  if (MOTS.stable.test(s)) return 'stable';
  if (MOTS.petit.test(s)) return 'petit';
  if (MOTS.disparu.test(s)) return 'disparu';
  if (MOTS.grand.test(s)) return 'grand';
  if (MOTS.nouveau.test(s)) return 'nouveau';
  return null;
}

function trouver(liste, s) {
  const out = [];
  for (const e of liste) for (const m of s.matchAll(e.x)) {
    const a = m.index, b = a + m[0].length;
    if (!out.some(o => a < o.b && b > o.a)) out.push({ e, a, b, mot: m[0] });
  }
  return out.sort((p, q) => p.a - q.a);
}

function coteDe(s) {
  const x = s.toLowerCase();
  if (/bilat[ée]ra|des deux côtés/.test(x)) return 'B';
  const d = x.search(/(?<!\p{L})(?:droite?s?|dte?)(?!\p{L})/u), g = x.search(/(?<!\p{L})(?:gauches?|gche)(?!\p{L})/u);
  if (d >= 0 && g >= 0) return d < g ? 'D' : 'G';
  return d >= 0 ? 'D' : g >= 0 ? 'G' : null;
}
const ROM = 'VIII|VII|VI|IV|V|III|II|I';
function detailDe(s, site) {
  let m;
  if (['foie'].includes(site) && (m = s.match(new RegExp(`segments?\\s+(${ROM}|[1-8])(?![\\p{L}\\d])`, 'iu')))) {
    const r = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8 }[m[1].toUpperCase()] || +m[1]; return 'segment ' + r;
  }
  const v = vertebreDans(s); if (v && (site === 'vertebre' || site === 'os' || site === 'sacrum')) return v;
  if (site === 'cote' && (m = s.match(/(\d{1,2})\s*(?:e|è|ème|eme)\s*c[ôo]te/i))) return m[1] + 'e';
  if (site === 'mediastin' || site === 'paratracheal' || site === 'hile') if ((m = s.match(/(?:(?:station|aire)s?\s*(\d{1,2}\s?[RL]?)|\(?(?<!\d)(1?\d\s?[RL]))(?![\p{L}\d.,]|\s*mm)/iu))) return 'station ' + (m[1] || m[2]).replace(/\s/g, '').toUpperCase();
  if (site === 'pancreas' && (m = s.match(/(?<!\p{L})(t[êe]te|corps|queue|isthme|uncus)(?!\p{L})/iu))) return m[1].toLowerCase();
  if (site === 'sein' && (m = s.match(/quadrant (sup[ée]ro|inf[ée]ro)-?\s?(externe|interne)|(?<!\p{L})(QSE|QSI|QIE|QII)(?!\p{L})/iu)))
    return m[3] ? m[3].toUpperCase() : 'Q' + (/^s/i.test(m[1]) ? 'S' : 'I') + (/^e/i.test(m[2]) ? 'E' : 'I');
  return null;
}
function vertebreDans(s) {
  const m = s.match(/(?<![\p{L}\d])(?:(C[1-7])|([TD])(1[0-2]|[1-9])|(L[1-5]))(?!\d|N\d|\s*N\d)(?![\p{L}])/u);
  if (!m) return null;
  if (m[2] === 'T' && +m[3] <= 2 && !/vert[èe]b|corps/i.test(s)) return null; // T1 et T2 : réglages d'IRM
  return m[1] || m[4] || 'T' + m[3];
}

export function analyser(rep) {
  const ph = phrases(rep.texte), bruts = [];
  for (const p of ph) {
    if (p.section === 'indication' || p.section === 'technique') continue;
    const s = p.texte;
    const types = trouver(T, s).filter(t => {
      const w = s.slice(Math.max(0, t.a - 4), t.b + 26).toLowerCase();
      if (t.e.id === 'foyer' && /physiologi|fixation (?:normale|habituelle|homogène)/.test(s.slice(t.a, t.b + 30).toLowerCase())) return false;
      return !/aires? ganglionnaires?|chaînes? ganglionnaires?|curage ganglionnaire/.test(w);
    });
    if (!types.length) continue;
    // Fusionner « lésion nodulaire », « foyer hypermétabolique ... »
    const men = [];
    for (const t of types) {
      const d = men[men.length - 1];
      const entre = d ? s.slice(d.b, t.a) : '';
      if (d && (entre.length < 34 && !/[,;]|(?<!\p{L})(?:et|ou|ni|avec|puis|associ|sans|pas|mais)(?!\p{L})/iu.test(entre) || t.e.id === 'foyer' && !mesures(entre).length === false && !/(?<!\p{L})et(?!\p{L})/u.test(entre) && trouver(Z, s.slice(t.a)).length === 0 || t.e.id === 'foyer' && !/[;]|(?<!\p{L})(?:et|avec un|avec une)(?!\p{L})/iu.test(entre) && trouver(Z, s.slice(t.a)).length === 0 || d && /en regard d|correspondant à|au sein d/i.test(entre) && !/[;]/.test(entre) && trouver(Z, s.slice(t.a)).length === 0)) { d.b2 = t.b; if (['lesion', 'foyer'].includes(d.e.id) && !['lesion', 'foyer'].includes(t.e.id)) d.e = t.e; continue; }
      men.push({ ...t });
    }
    // Chaque anomalie a son morceau de phrase
    men.forEach((t, i) => {
      const suiv = men[i + 1]; let fin = s.length;
      if (suiv) {
        const e = s.slice(t.b, suiv.a); const c = Math.max(e.lastIndexOf(','), e.lastIndexOf(';'), e.search(/\s(?:et|ou|ni|avec|sans)\s(?!.*\s(?:et|ou|ni|avec|sans)\s)/));
        fin = c >= 0 ? t.b + c : suiv.a;
      }
      t.fin = fin; t.deb = i === 0 ? 0 : men[i - 1].fin;
    });
    // Négation, qui se propage : « pas de nodule ni de masse »
    const neg = [...s.matchAll(NEG)].map(m => m.index), stop = [...s.matchAll(FIN_NEG)].map(m => m.index);
    men.forEach((t, i) => {
      const n = neg.filter(x => x < t.a).pop(); t.neg = false;
      if (n === undefined) return;
      if (stop.some(x => x > n && x < t.a)) return;
      const entre = s.slice(n, t.a), premier = men.find(m => m.a > n);
      if (/^sans/i.test(entre) && premier !== t && !/(?:\sni\s|\sou\s)/.test(entre)) return;
      if (u(/\bsans (?:modification|changement|[ée]volution|majoration|augmentation|progression|injection)/).test(entre)) return;
      if (/pas (?:de |d')(?:modification|changement|évolution|majoration|augmentation|progression|argument)/i.test(entre)) { if (!/argument/i.test(entre)) return; }
      if (mesures(s.slice(t.a, t.fin)).length && premier !== t) return;
      t.neg = true;
    });
    let dernier = null;
    for (const t of men) {
      const bout = s.slice(t.deb, t.fin);
      let zs = trouver(Z, bout);
      // « nodule hépatique stable » : la zone la plus proche du mot compte
      const pos = t.a - t.deb;
      zs.sort((a, b) => dist(a, pos) - dist(b, pos) || 0);
      let z = zs.find(q => !['poumon', 'mediastin', 'os', 'cerveau', 'cervical', 'aorte'].includes(q.e.id)) || zs[0] || null;
      const vb = vertebreDans(bout);
      if (vb && (!z || ['os', 'vertebre'].includes(z.e.id))) z = { e: siteDe('vertebre'), a: 0, b: 0 };
      if (z && z.e.id === 'plevre' && t.e.id !== 'epanchement' && t.e.id !== 'epaississement' && zs.some(q => q.e.id === 'poumon')) z = zs.find(q => q.e.id === 'poumon');
      if (!z && t.e.id === 'epanchement' && /ascite/i.test(t.mot)) z = { e: siteDe('peritoine') };
      let site = z ? z.e.id : null, cote = z && z.e.cote ? coteDe(bout) : null;
      if (!site && dernier && men.length > 1) { site = dernier.site; }
      if (t.e.id === 'lesion' && /métasta|secondaire/i.test(t.mot)) t.e = T.find(q => q.id === 'metastase');
      const ms = mesures(bout), pick = (k, av) => ms.find(x => x.k === k && x.avant === av);
      const mm = pick('mm', false), mmA = pick('mm', true), sv = pick('suv', false), svA = pick('suv', true);
      const etat = dit(men.length > 1 ? bout : s);
      const f = {
        p: p.debut, a: p.debut + t.deb, b: p.debut + t.fin, ma: p.debut + t.a, mb: p.debut + t.b,
        type: t.e.id, groupe: t.e.g, site, cote, detail: site ? detailDe(bout, site) : null,
        region: site ? REGIONS[siteDe(site).r] : p.region,
        mm: mm ? mm.val : null, dims: mm ? mm.dims : null, mmAvant: mmA ? mmA.val : null,
        suv: sv ? sv.val : null, suvAvant: svA ? svA.val : null,
        infra: !mm && /infra-?centim/i.test(bout), pluriel: /s$/.test(t.mot.split(' ')[0]) && !/plus|corps/.test(t.mot) || /multiples?|plusieurs|quelques|diffus/i.test(bout),
        dit: t.neg ? null : etat, nie: t.neg, nuance: /significati|suspect|taille pathologique|pathologique|évolutif/i.test(s.slice(t.b, t.fin)),
        section: p.section, phrase: [p.debut, p.fin],
      };
      if (!t.neg) dernier = f;
      bruts.push(f);
    }
  }
  // Une même anomalie décrite dans les résultats puis dans la conclusion
  const out = [];
  for (const f of bruts) {
    if (f.nie) { out.push(f); continue; }
    if (!f.site && f.mm === null && f.suv === null && !f.dit) continue; // trop vague pour être suivi
    let m = null;
    if (f.section === 'conclusion' || f.dit || f.mm === null) {
      const c = out.filter(o => !o.nie).map(o => ({ o, n: proche(o, f, true) })).filter(x => x.n >= 55).sort((a, b) => b.n - a.n);
      if (c.length && (c.length === 1 || c[0].n - c[1].n >= 8) && (f.section === 'conclusion' || f.phrase[0] === c[0].o.phrase[1] || f.mm === null && f.suv === null && f.p !== c[0].o.p)) m = c[0].o;
    }
    if (m) {
      (m.aussi ||= []).push(f.phrase);
      if (m.mm !== null && f.mm !== null && Math.abs(m.mm - f.mm) > 1) m.ecart = f.mm;
      for (const k of ['mm', 'dims', 'mmAvant', 'suv', 'suvAvant', 'dit', 'detail', 'cote']) if (m[k] === null && f[k] !== null) m[k] = f[k];
    } else if (f.site || f.mm !== null || f.suv !== null) out.push(f);
  }
  return out.map((f, i) => ({ ...f, id: `${rep.id}:${f.ma}` }));
}
function dist(z, pos) { return z.b <= pos ? (pos - z.b) * 1.6 : z.a - pos; }

const COMPAT = { 'focal|ganglion': 14, 'focal|condensation': 10, 'focal|kyste': 8, 'fracture|focal': 6 };
const compat = (a, b) => a === b ? 25 : COMPAT[`${a}|${b}`] || COMPAT[`${b}|${a}`] || -1;

// Note de ressemblance entre deux anomalies, de 0 à 130. 0 = impossible.
export function proche(a, b, meme) {
  const c = compat(a.groupe, b.groupe); if (c < 0) return 0;
  if (a.cote && b.cote && a.cote !== b.cote && a.cote !== 'B' && b.cote !== 'B') return 0;
  if (a.detail && b.detail && a.detail !== b.detail) return 0;
  let n = c;
  if (a.site && b.site) {
    if (a.site === b.site) n += 45 + (a.detail && b.detail ? 10 : 0) + (a.cote && a.cote === b.cote ? 5 : 0);
    else {
      const ra = siteDe(a.site), rb = siteDe(b.site);
      const general = x => ['poumon', 'mediastin', 'os', 'cerveau', 'cervical'].includes(x);
      if (ra.r === rb.r && (general(a.site) || general(b.site))) n += coteLobe(a, b) ? 24 : -200; else return 0;
    }
  } else n += a.region && b.region && a.region !== b.region ? -100 : 8;
  if (meme) {
    if (a.mm !== null && b.mm !== null) n += Math.abs(a.mm - b.mm) <= 1 ? 30 : -22;
    if (a.suv !== null && b.suv !== null) n += Math.abs(a.suv - b.suv) < 0.2 ? 25 : -22;
  } else {
    if (b.mmAvant !== null && a.mm !== null) n += Math.abs(b.mmAvant - a.mm) <= 1.5 ? 32 : -10;
    if (b.suvAvant !== null && a.suv !== null) n += Math.abs(b.suvAvant - a.suv) < 0.3 ? 32 : -8;
    if (a.mm && b.mm && b.mmAvant === null) { const r = b.mm / a.mm; n += r > 0.6 && r < 1.7 ? 8 : 0; }
    if (b.dit === 'nouveau') n -= 60;
  }
  if (a.pluriel !== b.pluriel) n -= 5;
  return Math.max(0, n);
}
function coteLobe(a, b) {
  const c = f => f.cote || ({ lsd: 'D', lm: 'D', lid: 'D', lsg: 'G', lingula: 'G', lig: 'G' })[f.site] || null;
  const x = c(a), y = c(b); return !x || !y || x === 'B' || y === 'B' || x === y;
}

/* ---------- Suivi d'un compte rendu à l'autre ---------- */

export const SUR = 75, MARGE = 12;
const VAGUES = ['poumon', 'mediastin', 'os', 'cerveau', 'cervical', 'foie', 'sein', 'vertebre', 'cote', 'rein', 'thyroide', 'prostate', 'aorte'];

// Une preuve que c'est bien la même chose, au-delà de la zone : une mesure qui se suit,
// l'ancienne valeur citée par le radiologue, ou un mot comme « stable » ou « régression ».
function preuve(a, b) {
  if (b.dit === 'nouveau') return false;
  if (b.mmAvant !== null && a.mm !== null && Math.abs(b.mmAvant - a.mm) <= 1.5) return true;
  if (b.suvAvant !== null && a.suv !== null && Math.abs(b.suvAvant - a.suv) < 0.3) return true;
  if (b.mmAvant !== null && a.mm !== null && Math.abs(b.mmAvant - a.mm) > 4) return false;
  if (a.detail && a.detail === b.detail) return true;
  if (a.mm !== null && b.mm !== null && b.mm / a.mm > 0.6 && b.mm / a.mm < 1.7) return true;
  return ['stable', 'petit', 'grand', 'disparu'].includes(b.dit);
}
function sur(a, b, n) {
  if (n < SUR - (a.site === b.site && a.site && !VAGUES.includes(a.site) ? 5 : 0)) return false;
  if (!a.site || !b.site) return false;
  if (a.pluriel !== b.pluriel && a.mm === null) return false;
  return VAGUES.includes(a.site) || VAGUES.includes(b.site) || a.site !== b.site ? preuve(a, b) : true;
}

// decisions : { "idA|idB": true|false }, ce que l'utilisateur a relié ou séparé
export function suivre(reps, decisions = {}) {
  const tries = [...reps].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const pistes = [], proches = [];
  const dec = (x, y) => decisions[`${x}|${y}`];
  for (const r of tries) {
    const fs = analyser(r), pos = fs.filter(f => !f.nie), neg = fs.filter(f => f.nie);
    const prises = new Set(), liees = new Set(), paires = [];
    pistes.forEach((p, i) => { const d = p.points[p.points.length - 1]; if (d.f && d.f.dit !== 'disparu') pos.forEach((f, j) => {
      const q = dec(d.f.id, f.id); let n = proche(d.f, f, false);
      if (q === true) n = 999; if (q === false) n = 0;
      if (n >= 40) paires.push({ i, j, n, a: d.f, b: f });
    }); });
    paires.sort((a, b) => b.n - a.n);
    for (const x of paires) {
      if (prises.has(x.i) || liees.has(x.j)) continue;
      const rival = Math.max(0, ...paires.filter(y => y !== x && (y.i === x.i && !liees.has(y.j) || y.j === x.j && !prises.has(y.i))).map(y => y.n));
      if (x.n === 999 || sur(x.a, x.b, x.n) && x.n - rival >= MARGE) {
        pistes[x.i].points.push({ rep: r.id, date: r.date, examen: r.examen, f: x.b }); prises.add(x.i); liees.add(x.j);
      } else proches.push({ a: x.a.id, b: x.b.id });
    }
    // « Pas d'adénopathie rétropéritonéale » : ce qui était exactement là ne se voit plus
    for (const f of neg) {
      if (f.nuance || !f.site) continue;
      pistes.forEach((p, i) => {
        const d = p.points[p.points.length - 1];
        if (!d.f || prises.has(i) || d.f.dit === 'disparu' || d.f.site !== f.site || compat(d.f.groupe, f.groupe) < 25 && !(d.f.groupe === f.groupe)) return;
        if (proche(d.f, f, false) < 60 || dec(d.f.id, f.id) === false) return;
        p.points.push({ rep: r.id, date: r.date, examen: r.examen, f: null, disparu: true, phrase: f.phrase, negId: f.id }); prises.add(i);
      });
    }
    pos.forEach((f, j) => { if (!liees.has(j)) pistes.push({ id: f.id, points: [{ rep: r.id, date: r.date, examen: r.examen, f }] }); });
  }
  const dernier = tries[tries.length - 1];
  // Dit disparu il y a plusieurs examens : ce n'est plus de l'actualité
  const vives = pistes.filter(p => { const d = p.points[p.points.length - 1]; return d.rep === dernier.id || !(d.disparu || d.f.dit === 'disparu'); });
  for (const p of vives) Object.assign(p, etatDe(p, dernier, tries));
  return { pistes: vives, tries, proches };
}

export const ETATS = {
  nouveau: 'Nouveau', grand: 'Plus grand', stable: 'Stable', petit: 'Plus petit', disparu: 'Disparu', absent: 'Non mentionné', seul: 'Décrit une fois', mixte: 'Évolution mixte',
};

// Écarts considérés comme une simple différence de mesure
export const SEUIL_MM = 2, SEUIL_SUV = 0.3;

export function comparer(a, b) {
  const r = {};
  if (a.mm !== null && b.mm !== null) {
    const d = Math.round((b.mm - a.mm) * 10) / 10;
    r.mm = { avant: a.mm, apres: b.mm, d, pct: Math.round(d / a.mm * 100), sens: Math.abs(d) < SEUIL_MM ? 0 : Math.sign(d) };
  }
  if (a.suv !== null && b.suv !== null) {
    const d = Math.round((b.suv - a.suv) * 10) / 10;
    r.suv = { avant: a.suv, apres: b.suv, d, pct: Math.round(d / a.suv * 100), sens: Math.abs(d / a.suv) < SEUIL_SUV ? 0 : Math.sign(d) };
  }
  return r;
}

function etatDe(p, dernier, tries) {
  const pts = p.points, d = pts[pts.length - 1], prev = [...pts].slice(0, -1).reverse().find(x => x.f);
  const base = { nom: nomDe(pts.filter(x => x.f).map(x => x.f)), site: null, notes: [] };
  if (d.disparu || d.f && d.f.dit === 'disparu') return { ...base, etat: d.rep === dernier.id || d.disparu ? 'disparu' : 'disparu' };
  if (d.rep !== dernier.id) {
    const couv = regionsCouvertes(dernier.texte, dernier.examen), reg = d.f.region;
    if (reg && couv.length && !couv.includes(reg)) base.notes.push('Cette zone ne semble pas faire partie du dernier examen.');
    else base.notes.push('Le dernier compte rendu n’en parle pas. Cela ne veut pas dire que c’est parti.');
    return { ...base, etat: 'absent' };
  }
  // Repères : l'examen précédent, sinon les anciennes valeurs citées par le radiologue
  let ref = prev ? { ...prev.f } : null, cite = false;
  if (!ref && (d.f.mmAvant !== null || d.f.suvAvant !== null)) { ref = { mm: d.f.mmAvant, suv: d.f.suvAvant }; cite = true; }
  if (!ref) return { ...base, etat: d.f.dit && d.f.dit !== 'disparu' ? d.f.dit : 'seul', dit: d.f.dit, ...(d.f.dit !== 'nouveau' && !d.f.dit && tries.length > 1 && tries[0].id !== d.rep ? { notes: ['Pas décrit dans les comptes rendus précédents que vous avez ajoutés.'] } : {}) };
  const c = comparer(ref, d.f), s = [c.mm, c.suv].filter(Boolean).map(x => x.sens);
  let etat;
  if (!s.length) etat = d.f.dit && d.f.dit !== 'nouveau' ? d.f.dit : 'stable';
  else if (s.includes(1) && s.includes(-1)) etat = 'mixte';
  else etat = s.includes(1) ? 'grand' : s.includes(-1) ? 'petit' : 'stable';
  if (!s.length && !d.f.dit) { base.notes.push('Décrit dans les deux comptes rendus, mais sans mesure à comparer.'); etat = 'seul'; }
  if (s.length && d.f.dit && ['grand', 'petit', 'stable'].includes(d.f.dit) && d.f.dit !== etat && etat !== 'mixte') {
    const calcul = etat; etat = d.f.dit === 'stable' || calcul === 'stable' ? d.f.dit : 'mixte';
    base.notes.push(`Le radiologue parle plutôt de « ${{ grand: 'augmentation', petit: 'diminution', stable: 'stabilité' }[d.f.dit]} » : son avis compte plus que l’écart de mesure.`);
  }
  if (prev && prev.examen !== d.examen && c.mm && c.mm.d !== 0) base.notes.push('Deux types d’examen différents : les tailles se comparent avec prudence.');
  if (d.f.ecart) base.notes.push(`Ce compte rendu donne aussi une autre taille : ${fmt(d.f.ecart)} mm.`);
  if (prev && d.f.mmAvant !== null && prev.f.mm !== null && Math.abs(prev.f.mm - d.f.mmAvant) > 1.5)
    base.notes.push(`Le radiologue cite ${fmt(d.f.mmAvant)} mm avant, mais le compte rendu précédent disait ${fmt(prev.f.mm)} mm.`);
  return { ...base, etat, comp: c, cite };
}

export const fmtS = n => n.toFixed(1).replace('.', ',');
export const fmt = n => String(Math.round(n * 10) / 10).replace('.', ',');

export function nomDe(fs) {
  const f = fs.find(x => x.detail && x.site) || fs.find(x => x.site && !['poumon', 'mediastin', 'os'].includes(x.site)) || fs[0];
  const g = ['foyer', 'lesion'].includes(f.type) ? fs.find(x => !['foyer', 'lesion'].includes(x.type)) || f : f;
  return { type: typeDe(g.type).nom, lieu: lieuDe({ ...f, cote: f.cote || (fs.find(x => x.cote) || {}).cote }) };
}
export function lieuDe(f) {
  if (!f.site) return f.region ? { thorax: 'thorax', abdomen: 'abdomen', pelvis: 'bassin', cou: 'cou', tete: 'tête', os: 'os', sein: 'sein' }[f.region] : 'endroit non précisé';
  const s = siteDe(f.site); let t = s.nom;
  if (f.site === 'vertebre' && f.detail) t = 'vertèbre ' + f.detail;
  else if (f.detail && f.site !== 'cote') t += ', ' + f.detail;
  if (f.cote) t += { D: ', côté droit', G: ', côté gauche', B: ', des deux côtés' }[f.cote];
  return t;
}

// Les endroits du corps nommés dans un passage, avec leur nom simple
export function lieuxDans(texte) {
  const t = adoucir(texte), out = [];
  for (const z of trouver(Z, t)) if (!out.some(o => o.id === z.e.id)) out.push({ id: z.e.id, mot: z.mot, nom: z.e.nom });
  const v = vertebreDans(t); if (v && !out.some(o => o.id === 'vertebre')) out.push({ id: 'vertebre', mot: v, nom: 'vertèbre ' + v });
  return out;
}

/* ---------- Scores, glossaire, phrases toutes faites ---------- */

export function scores(texte) {
  const out = [], t = adoucir(texte), aj = (nom, val, i) => { if (!out.some(o => o.nom === nom && o.val === val)) out.push({ nom, val, i }); };
  let m;
  for (m of t.matchAll(/Deauville\s*(?:\(?\s*(?:score|à|de|est[ée]?|:|=|cot[ée]|coté|stade)?\s*(?:à|de|:)?\s*)([1-5](?:\s*(?:à|-|ou|\/)\s*[1-5])?)(?!\d|\s*mm)/gi)) aj('Score de Deauville', m[1].replace(/\s*(?:-|\/)\s*/, ' à '), m.index);
  for (m of t.matchAll(/BI-?\s?RADS\s*(?:de l'ACR)?\s*:?\s*([0-6][a-c]?)|\bACR\s?([0-6][a-c]?)(?!\w)/gi)) aj('BI-RADS / ACR', m[1] || m[2], m.index);
  for (m of t.matchAll(/PI-?\s?RADS\s*(?:v\s?2(?:[.,]1)?)?\s*:?\s*([1-5])(?![.,]?\d)/gi)) aj('PI-RADS', m[1], m.index);
  for (m of t.matchAll(/TI-?\s?RADS\s*:?\s*([1-5])/gi)) aj('TI-RADS', m[1], m.index);
  for (m of t.matchAll(/Bosniak\s*:?\s*(IIF|IV|III|II|I|[1-4])/gi)) aj('Bosniak', m[1].toUpperCase(), m.index);
  return out;
}

export function termes(texte) {
  const t = texte.replace(/[’`]/g, "'"), out = [];
  GL.forEach((g, k) => { for (const m of t.matchAll(g.x)) {
    const a = m.index, b = a + m[0].length;
    const i = out.findIndex(o => a < o.b && b > o.a);
    if (i < 0) out.push({ a, b, g: GLOSSAIRE[k] }); else if (b - a > out[i].b - out[i].a) out[i] = { a, b, g: GLOSSAIRE[k] };
  } });
  return out.sort((x, y) => x.a - y.a);
}

// L'histoire racontée : pourquoi l'examen, puis ce qu'il conclut
export function indicationDe(texte) {
  const p = phrases(texte).filter(x => x.section === 'indication');
  return p.length ? texte.slice(p[0].debut, p[p.length - 1].fin).replace(/^\s*(?:indications?|renseignements? cliniques?|motif|contexte)[^:\n]{0,25}:?\s*/i, '').replace(/\s+/g, ' ').trim() : '';
}

export function conclusionDe(texte) {
  const p = phrases(texte).filter(x => x.section === 'conclusion');
  return p.length ? texte.slice(p[0].debut, p[p.length - 1].fin).replace(/^\s*(?:en )?conclusions?\s*:?\s*/i, '').trim() : '';
}

export function resume(suivi) {
  const c = {}; for (const p of suivi.pistes) c[p.etat] = (c[p.etat] || 0) + 1;
  return c;
}

export function phraseEvolution(p) {
  const c = p.comp || {}, b = [];
  if (c.mm) b.push(c.mm.d === 0 ? `même taille, ${fmt(c.mm.apres)} mm` : `${fmt(c.mm.avant)} mm avant, ${fmt(c.mm.apres)} mm maintenant (${c.mm.d > 0 ? '+' : '−'}${fmt(Math.abs(c.mm.d))} mm${c.mm.sens === 0 ? ', dans la marge de mesure' : ''})`);
  if (c.suv) b.push(`activité (SUV) ${fmtS(c.suv.avant)} avant, ${fmtS(c.suv.apres)} maintenant${c.suv.sens === 0 && c.suv.d !== 0 ? ', écart faible' : ''}`);
  return b.join(' ; ');
}

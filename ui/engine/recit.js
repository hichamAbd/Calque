// Le récit : où se trouve chaque élément sur le corps, et comment dire en une phrase
// simple ce qui a changé. Du code et des phrases écrites à la main, sans IA.
import { siteDe, fmt, fmtS, termes } from './moteur.js';

// Pour chaque zone : [écart au milieu, hauteur] sur le dessin, puis « où » dans une phrase.
// Le dessin est vu de face : la droite de la personne est à gauche de l'image.
const O = {
  lsd: [-27, 158, 'en haut du poumon droit'], lm: [-28, 195, 'au milieu du poumon droit'], lid: [-31, 222, 'en bas du poumon droit'],
  lsg: [27, 158, 'en haut du poumon gauche'], lingula: [30, 198, 'au milieu du poumon gauche'], lig: [31, 222, 'en bas du poumon gauche'],
  poumon: [29, 190, 'dans le poumon'], sousclav: [31, 122, 'au-dessus de la clavicule'], axillaire: [58, 158, 'dans l’aisselle'],
  carinaire: [0, 188, 'au centre du thorax, sous la trachée'], paratracheal: [7, 160, 'au centre du thorax, près de la trachée'], hile: [13, 180, 'à l’entrée du poumon'],
  mediastin: [0, 175, 'au centre du thorax'], hilehep: [-12, 268, 'à l’entrée du foie'], lomboaortique: [4, 302, 'au fond du ventre, devant la colonne'],
  mesentere: [2, 330, 'autour de l’intestin'], coeliaque: [0, 272, 'en haut du ventre, devant la colonne'], inguinal: [33, 418, 'dans l’aine'],
  oiliaque: [44, 362, 'dans l’os du bassin'], iliaque: [27, 380, 'dans le bassin'], pericarde: [9, 208, 'autour du cœur'], plevre: [43, 232, 'autour du poumon'],
  arterepulm: [14, 185, 'dans une artère du poumon'], surrenale: [23, 279, 'dans la glande au-dessus du rein'], foie: [-28, 260, 'dans le foie'],
  vesicule: [-20, 278, 'dans la vésicule biliaire'], biliaire: [-12, 274, 'dans les voies biliaires'], rate: [44, 262, 'dans la rate'],
  pancreas: [7, 284, 'dans le pancréas'], rein: [29, 302, 'dans le rein'], uretere: [18, 345, 'dans l’uretère'], vessie: [0, 402, 'dans la vessie'],
  prostate: [0, 415, 'dans la prostate'], uterus: [0, 392, 'dans l’utérus'], ovaire: [21, 388, 'dans l’ovaire'], thyroide: [8, 108, 'dans la thyroïde'],
  parotide: [28, 76, 'dans la glande parotide, près de l’oreille'], amygdale: [10, 82, 'dans l’amygdale'], larynx: [0, 102, 'dans le larynx'],
  pharynx: [0, 88, 'dans la gorge'], oesophage: [2, 200, 'dans l’œsophage'], estomac: [22, 270, 'dans l’estomac'], rectum: [0, 408, 'dans le rectum'],
  colon: [38, 335, 'dans le gros intestin'], grele: [4, 348, 'dans l’intestin grêle'], peritoine: [10, 355, 'dans le ventre, autour des organes'],
  sein: [33, 188, 'dans le sein'], cerveletr: [11, 62, 'dans le cervelet, à l’arrière du cerveau'], frontal: [13, 24, 'à l’avant du cerveau'],
  temporal: [22, 46, 'sur le côté du cerveau'], parietal: [15, 30, 'dans le haut du cerveau'], occipital: [9, 54, 'à l’arrière du cerveau'], cerveau: [11, 38, 'dans le cerveau'],
  aorte: [3, 240, 'dans l’aorte'], sternum: [0, 168, 'dans le sternum'], cote: [47, 205, 'dans une côte'], scapula: [48, 146, 'dans l’omoplate'],
  clavicule: [37, 131, 'dans la clavicule'], humerus: [76, 205, 'dans l’os du bras'], femur: [36, 470, 'dans l’os de la cuisse'], sacrum: [0, 372, 'dans le sacrum, en bas du dos'],
  vertebre: [0, 320, 'dans une vertèbre'], genou: [34, 545, 'dans le genou'], epaule: [62, 136, 'dans l’épaule'], bassin: [42, 392, 'dans l’os du bassin'],
  os: [0, 345, 'dans un os'], cervical: [17, 104, 'dans le cou'],
};
const VERT = { C: [92, 3.2], T: [134, 11.5], L: [282, 15] };

export function place(f) {
  if (!f || !f.site || !O[f.site]) return null;
  let [dx, y] = O[f.site];
  const v = f.detail && /^([CTL])(\d+)$/.exec(f.detail);
  if (v) return [150, VERT[v[1]][0] + VERT[v[1]][1] * v[2]];
  if (f.site === 'pancreas' && f.detail) dx = { tête: -8, corps: 8, queue: 28 }[f.detail] ?? dx;
  if (siteDe(f.site).cote) dx = f.cote === 'D' ? -dx : f.cote === 'G' ? dx : f.site === 'colon' ? dx : 0;
  if (f.site === 'foie') dx = f.cote === 'G' ? -4 : -28;
  return [150 + dx, y];
}
export function ou(f) {
  if (!f.site || !O[f.site]) return '';
  let t = O[f.site][2];
  if (f.site === 'vertebre' && f.detail) t = `dans la vertèbre ${f.detail}`;
  else if (f.site === 'cote' && f.detail) t = `dans la ${f.detail} côte`;
  else if (f.site === 'foie' && f.detail) t += ` (${f.detail})`;
  if (f.cote && siteDe(f.site).cote) t += { D: ', à droite', G: ', à gauche', B: ', des deux côtés' }[f.cote];
  return t;
}

// [singulier avec article, pluriel avec article, féminin ?]
const NOM = {
  nodule: ['Le nodule', 'Les nodules', 0], masse: ['La masse', 'Les masses', 1], metastase: ['La métastase', 'Les métastases', 1], lytique: ['La lésion osseuse', 'Les lésions osseuses', 1],
  kyste: ['Le kyste', 'Les kystes', 0], lesion: ['La lésion', 'Les lésions', 1], ganglion: ['Le ganglion', 'Les ganglions', 0], foyer: ['La zone active', 'Les zones actives', 1],
  epanchement: ['Le liquide', 'Le liquide', 0], embolie: ['Le caillot', 'Les caillots', 0], thrombose: ['Le caillot', 'Les caillots', 0], condensation: ['La zone dense', 'Les zones denses', 1],
  depoli: ['La zone voilée', 'Les zones voilées', 1], opacite: ['L’opacité', 'Les opacités', 1], tassement: ['Le tassement', 'Les tassements', 0], fracture: ['La fracture', 'Les fractures', 1],
  polype: ['Le polype', 'Les polypes', 0], lithiase: ['Le calcul', 'Les calculs', 0], microcalc: ['Les microcalcifications', 'Les microcalcifications', 1], anevrisme: ['L’anévrisme', 'Les anévrismes', 0],
  stenose: ['Le rétrécissement', 'Les rétrécissements', 0], dilatation: ['La dilatation', 'Les dilatations', 1], hernie: ['La hernie', 'Les hernies', 1], hematome: ['L’hématome', 'Les hématomes', 0],
  collection: ['La poche de liquide', 'Les poches de liquide', 1], epaississement: ['L’épaississement', 'Les épaississements', 0], angiome: ['L’angiome', 'Les angiomes', 0], atelectasie: ['La zone mal gonflée', 'Les zones mal gonflées', 1],
};

const fleche = (a, b, u) => `${u === 'mm' ? fmt(a) : fmtS(a)} → ${u === 'mm' ? fmt(b) + ' mm' : fmtS(b)}`;

// Décrit une piste au dernier examen : { classe, nom, ou, verbe, chiffres }
export function dire(p, premier) {
  const fs = p.points.filter(x => x.f).map(x => x.f), f = fs[fs.length - 1];
  const g = ['foyer', 'lesion'].includes(f.type) ? fs.find(x => !['foyer', 'lesion'].includes(x.type)) || f : f;
  const pl = f.pluriel && !(g.type === 'epanchement') || g.type === 'microcalc', [s, ps, fem] = NOM[g.type] || NOM.lesion;
  const lieu = { ...(fs.find(x => x.detail && x.site) || fs.find(x => x.site) || f) }; lieu.cote = lieu.cote || (fs.find(x => x.cote) || {}).cote || null;
  const nom = pl ? ps : s, a = (x) => x + (fem ? 'e' : '') + (pl ? 's' : ''), c = p.comp || {};
  const mm = c.mm, suv = c.suv, taille = f.mm !== null ? `${fmt(f.mm)} mm` : '', act = f.suv !== null ? `activité ${fmtS(f.suv)}` : '';
  const chiffres = [mm ? mm.d === 0 ? `${fmt(mm.apres)} mm` : fleche(mm.avant, mm.apres, 'mm') : taille, suv ? `activité ${suv.d === 0 ? fmtS(suv.apres) : fleche(suv.avant, suv.apres)}` : act].filter(Boolean);
  const seulActif = suv && suv.sens && (!mm || mm.sens === 0);
  let classe = p.etat, verbe;
  switch (p.etat) {
    case 'grand': verbe = seulActif ? `${pl ? 'sont' : 'est'} plus ${fem ? 'active' : 'actif'}${pl ? 's' : ''}` : pl ? 'ont augmenté' : 'a augmenté'; break;
    case 'petit': verbe = seulActif ? `${pl ? 'sont' : 'est'} moins ${fem ? 'active' : 'actif'}${pl ? 's' : ''}` : pl ? 'ont diminué' : 'a diminué'; break;
    case 'mixte': verbe = mm && mm.sens < 0 ? `${pl ? 'ont' : 'a'} diminué, mais ${pl ? 'sont' : 'est'} plus ${fem ? 'active' : 'actif'}${pl ? 's' : ''}` : mm && mm.sens > 0 ? `${pl ? 'ont' : 'a'} grandi, mais ${pl ? 'sont' : 'est'} moins ${fem ? 'active' : 'actif'}${pl ? 's' : ''}` : pl ? 'ont changé' : 'a changé'; break;
    case 'stable': verbe = pl ? 'n’ont pas changé' : 'n’a pas changé'; break;
    case 'disparu': verbe = pl ? 'ne se voient plus' : 'ne se voit plus'; chiffres.length = 0; break;
    case 'nouveau': verbe = `${pl ? 'sont' : 'est'} ${pl ? fem ? 'nouvelles' : 'nouveaux' : fem ? 'nouvelle' : 'nouveau'}`; break;
    case 'absent': verbe = 'non cité'; chiffres.length = 0; break;
    default: classe = 'vu'; verbe = premier ? '' : `${pl ? 'sont' : 'est'} ${p.points.length > 1 ? 'toujours ' : ''}${a('décrit')}`;
  }
  return { classe, nom, ou: ou(lieu), verbe, chiffres, lieu, pl, fem, activite: suv ? suv : null };
}

const ORDRE = ['grand', 'nouveau', 'mixte', 'petit', 'disparu', 'vu', 'stable', 'absent'];
export const trier = l => [...l].sort((a, b) => ORDRE.indexOf(a.d.classe) - ORDRE.indexOf(b.d.classe) || (b.p.points.at(-1).f?.mm || 0) - (a.p.points.at(-1).f?.mm || 0));

// Une phrase d'accueil pour l'examen choisi
export function enBref(l, premier, depuis) {
  let premierMot = true;
  const n = c => l.filter(x => x.d.classe === c).length, s = (k, un, des) => k ? [`${k}${premierMot ? (premierMot = false, k > 1 ? ' éléments' : ' élément') : ''} ${k > 1 ? des : un}`] : [];
  if (!l.length) return 'Calque n’a repéré aucune anomalie dans ce texte.';
  if (premier) return `Le radiologue décrit ${l.length > 1 ? l.length + ' éléments' : 'un élément'}.`;
  const b = [...s(n('grand'), 'a augmenté', 'ont augmenté'), ...s(n('nouveau'), 'est nouveau', 'sont nouveaux'), ...s(n('mixte'), 'a changé dans les deux sens', 'ont changé dans les deux sens'), ...s(n('petit'), 'a diminué', 'ont diminué'), ...s(n('disparu'), 'ne se voit plus', 'ne se voient plus'), ...s(n('stable'), 'n’a pas changé', 'n’ont pas changé')];
  if (!b.length) return `Aucun changement mesurable depuis ${depuis}.`;
  const t = b.length > 1 ? b.slice(0, -1).join(', ') + ' et ' + b.at(-1) : b[0];
  return `Depuis ${depuis} : ${t}.`;
}
export const motsDe = t => [...new Map(termes(t).map(x => [x.g.t, x.g])).values()];

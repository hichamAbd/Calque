// Ce que l'IA a le droit de faire : redire UN passage en mots simples, ou proposer
// des questions. Elle ne compare rien et ne calcule rien. Chaque réponse est
// vérifiée par du code avant d'être montrée.
import { termes, mesures, lieuxDans } from './moteur.js';

const REGLES = `Tu expliques un compte rendu de radiologie à une personne qui n'a aucune formation médicale. On te donne un passage. Tu le redis en français de tous les jours, en 1 à 4 phrases courtes.
Règles :
- Remplace chaque mot médical par son sens simple. Ne le recopie pas.
- Redis tout ce que dit le passage, et rien d'autre : pas de cause, pas de diagnostic, pas de conseil, pas d'avis.
- Garde les chiffres importants tels quels, avec leur unité. N'en ajoute aucun.
- Garde les doutes du radiologue : « suspect », « probable », « à contrôler ».
- Ne nomme pas d'autre endroit du corps que ceux du passage.
- Garde les négations : ce qui est absent reste absent.
- Ne rassure pas et n'inquiète pas.
- Écris seulement l'explication, sans titre ni liste.`;

// Des exemples valent mieux qu'une longue consigne pour un petit modèle.
const EX_PASSAGE = [
  ["Diminution de l'adénopathie axillaire gauche, mesurant 7 mm contre 15 mm, SUVmax 1,9 contre 6,3.", "Le ganglion situé sous le bras gauche est plus petit : il mesure 7 mm, contre 15 mm avant. Il est aussi moins actif sur l'image : la valeur est de 1,9, contre 6,3 avant."],
  ["Lésion hypodense du segment IV du foie de 12 mm, non spécifique.", "Il y a une zone plus sombre de 12 mm dans une partie du foie. L'image ne permet pas de dire ce que c'est."],
  ["Micronodule du lobe supérieur gauche de 5 mm, inchangé.", "Il y a une toute petite zone arrondie de 5 mm en haut du poumon gauche. Elle n'a pas changé depuis l'examen précédent."],
  ["Réponse métabolique complète. Score de Deauville 1.", "Il n'y a plus d'activité anormale sur l'image. La note est de 1, sur une échelle de 1 à 5."],
  ["Absence d'épanchement péricardique.", "Il n'y a pas de liquide anormal autour du cœur."],
  ["Foyer hypermétabolique suspect de la 5e côte droite, SUVmax 4,4.", "Une zone de la 5e côte, à droite, est plus active que la normale sur l'image, avec une valeur de 4,4. Le radiologue la trouve suspecte : cela demande à être vérifié, ce n'est pas une certitude."],
];

function reperes(passage) {
  const vus = new Set(), l = [];
  for (const t of termes(passage)) if (!vus.has(t.g.t) && l.length < 5) { vus.add(t.g.t); l.push(`- ${t.g.t} : ${t.g.s}`); }
  return l.length ? `\n\nSens des mots :\n${l.join('\n')}` : '';
}
const lieux = p => { const l = lieuxDans(p); return l.length ? `\n\nEndroits du corps :\n${l.map(x => `- ${x.mot} : ${x.nom}`).join('\n')}` : ''; };
const passageMsg = p => `Passage : « ${p.trim()} »${lieux(p)}${reperes(p)}`;
const exemples = EX_PASSAGE.map(([q, r]) => [passageMsg(q), r]);

export const demandePassage = passage => ({ sys: REGLES, ex: exemples, msg: passageMsg(passage), max: 220 });
// L'histoire d'un examen : pourquoi il a été fait, puis ce que le radiologue conclut.
const REGLES_H = REGLES.replace("On te donne un passage. Tu le redis en français de tous les jours, en 1 à 4 phrases courtes.", "On te donne la raison de l'examen et la conclusion du radiologue. Tu racontes en français de tous les jours, en 2 à 6 phrases courtes : d'abord pourquoi l'examen a été fait, si c'est écrit, puis ce que le radiologue conclut, point par point.");
const histMsg = (i, c) => `${i ? `Raison de l'examen : « ${i} »\n` : ''}Conclusion : « ${c} »${lieux(c)}${reperes(i + ' ' + c)}`;
const EX_HIST = [
  ["Contrôle d'un nodule du lobe moyen découvert en janvier.", "Stabilité du nodule du lobe moyen de 6 mm. Pas de nouvelle lésion. Petit kyste hépatique simple.", "Cet examen servait à contrôler un petit nodule du poumon droit, découvert en janvier. Il mesure 6 mm et n'a pas changé. Le radiologue ne voit rien de nouveau. Il note aussi un petit kyste simple dans le foie, c'est-à-dire une poche remplie de liquide."],
  ["", "Régression partielle des adénopathies axillaires droites. Foyer hypermétabolique de la 5e côte droite, à contrôler.", "Les ganglions sous le bras droit ont diminué, sans disparaître. Une zone de la 5e côte, à droite, est plus active que la normale sur l'image. Le radiologue demande de la contrôler."],
].map(([i, c, r]) => [histMsg(i, c), r]);
export const demandeHistoire = (raison, conclusion) => ({ sys: REGLES_H, ex: EX_HIST, msg: histMsg(raison, conclusion), max: 360 });
export const demandeQuestions = resume => ({
  liste: true,
  sys: `Tu aides une personne à préparer son rendez-vous avec le médecin qui suit ses examens. À partir du résumé, écris 4 questions courtes à lui poser, en français simple, à la première personne, une par ligne. Chaque question porte sur un point précis du résumé et finit par « ? ». Pas de diagnostic, pas de pronostic, pas de conseil, pas de chiffre absent du résumé.`,
  ex: [["- Ganglion, aisselle droite : plus petit, 15 mm avant, 7 mm maintenant\n- Foyer actif, 5e côte : nouveau", "Le ganglion de l'aisselle droite a diminué : est-ce ce que vous attendiez ?\nLa zone active sur la 5e côte est nouvelle : comment saura-t-on ce que c'est ?\nEst-ce que je dois surveiller quelque chose d'ici le prochain examen ?\nQuand faut-il refaire un examen ?"]],
  msg: resume, max: 220,
});

/* ---------- Vérification ---------- */

const nums = s => (s.match(/\d+(?:[.,]\d+)?/g) || []).map(x => parseFloat(x.replace(',', '.')));
const net = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").toLowerCase();
// Un mot grave ou rassurant dans la réponse doit avoir une racine dans le passage.
const GRAVES = [
  [/\bcancer|\bcancereu/, /cancer|carcino|neoplas|tumor|tumeur|malin|malign|lymphome|metasta|secondaire/],
  [/\btumeur|\btumora/, /tumeur|tumor|cancer|carcino|neoplas|lymphome|metasta|secondaire|processus/],
  [/\bmetasta/, /metasta|secondaire/],
  [/\bmalin|\bmalign/, /malin|malign|cancer|carcino/],
  [/\bbenin|\bbenign/, /benin|benign/],
  [/\blymphome|\bleucemi/, /lymphome|leucemi/],
  [/\binfect/, /infect|septi|abces|pneumopath/],
  [/\binflamm/, /inflamm/],
  [/\bgrave|\bdangereu|\burgen/, /grave|urgen/],
  [/\binquiet/, /suspect|inquiet/],
  [/rassur|bonne nouvelle|mauvaise nouvelle|\bnormal(?:e|es)?\b|aucun danger|sans danger|\bguer/, /rassur|normal|physiolog|guer|homogene|sans particularite|sans anomalie/],
  [/\bchimio|\bradiotherap|\bchirurg|\boper(?:er|ation)|\bbiops|\btraitement/, /chimio|radiother|chirurg|oper|biops|traitement|cure|therap|reponse/],
  [/\bmort|\bdeces|\bsurvie|\bpronosti/, /mort|deces|survie|pronosti/],
];
const ORGANES = [[/\bfoie\b/, /foie|hepat/], [/\bpoumons?\b/, /poumon|pulm|pleur|plevre|thora|bronch|epanchement/], [/\breins?\b/, /\brein|\brenal|\brenaux|cortical/], [/\bcoeur\b|\bcœur\b/, /coeur|cœur|cardi|myocard|pericard/], [/\bcerveau\b/, /cerveau|cerebr|encephal|cranien|frontal|temporal|parietal|occipital|cervelet/], [/\bseins?\b/, /\bsein|mammaire/], [/\brate\b/, /\brate|splen/], [/\bpancreas/, /pancrea/], [/\bestomac/, /estomac|gastr/], [/\bintestin|\bcolon\b/, /intestin|colon|colique|sigmo|caec|grel|mesent|rect/], [/\bprostate/, /prostat/], [/\bvessie/, /vessie|vesical/], [/\bthyroide/, /thyroid/], [/\bvertebre|\bcolonne\b/, /vertebr|rachi|disc|disqu|\b[cdlt]\d/], [/\bcotes?\b(?! )/, /cote|costal/], [/\bgorge\b/, /gorge|pharyn|amygdal|larynx/]];
const HAUSSE = /augment|agrandi|plus gros|plus grand|progress|grossi/, BAISSE = /diminu|reduit|plus petit|regress|retreci|baiss/;

export function verifier(reponse, source, repere = '') {
  const pb = [], r = net(reponse), s = net(source), dans = nums(source + ' ' + repere);
  if (reponse.trim().length < 12) pb.push('réponse vide');
  for (const n of nums(reponse)) if (!dans.some(x => Math.abs(x - n) < 1e-9 || Math.abs(x * 10 - n) < 1e-9 || Math.abs(x / 10 - n) < 1e-9)) pb.push(`chiffre ajouté : ${n}`);
  // Une taille avant/après ne doit pas être à moitié perdue, ni inversée
  const t = [...source.matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm)/g)].map(m => m[1]);
  if (t.length === 2 && nums(reponse).filter(n => t.some(x => parseFloat(x.replace(',', '.')) === n)).length === 1) pb.push('une des deux tailles manque');
  // Une phrase du glossaire peut dire « cancer » : seul le passage compte ici.
  for (const [a, b] of GRAVES) { const m = r.match(a); if (m && !b.test(s)) pb.push(`mot ajouté : ${m[0]}`); }
  if (HAUSSE.test(r) && !/evoluti|augment|major|progress|accr|croiss|plus|apparition|appar|megal|dilat|epaiss|hypertroph|volumin|adenopath|adenomeg|hyper/.test(s)) pb.push('dit une augmentation');
  if (BAISSE.test(r) && !/diminu|regress|reduc|redui|moins|moindre|dispar|contre|reponse|passant|versus|resid|atteno|attenu|precedemment|tassement|hypo|steno|fonte/.test(s)) pb.push('dit une diminution');
  // Aucun organe qui n'est pas dans le passage
  const permis = s + ' ' + net(lieuxDans(source).map(l => l.nom).join(' ')) + ' ' + net(repere);
  for (const [a, b] of ORGANES) { const m = r.match(a); if (m && !b.test(permis)) pb.push(`endroit ajouté : ${m[0]}`); }
  if (/(?:sus|supra)-?\s?clavicul/.test(s) && /(?:sous|dessous de) (?:la|l'os de la) clavicule/.test(r)) pb.push('au-dessus, pas sous la clavicule');
  // Le sens du changement vient des chiffres, pas de l'IA
  const v = mesures(source), sens = k => { const x = v.find(m => m.k === k && !m.avant), y = v.find(m => m.k === k && m.avant); return x && y ? Math.sign(x.val - y.val) : 0; };
  const sm = sens('mm'), ss = sens('suv'), monte = /augment|agrandi|grossi|plus (?:gros|grand|acti|intens|eleve)[a-z]* qu'(?:avant|auparavant)/.test(r), descend = /diminu|reduit|retreci|regress|plus petit|moins (?:gros|grand|acti|intens|eleve)/.test(r);
  if ((sm < 0 || ss < 0) && sm <= 0 && ss <= 0 && monte && !descend) pb.push('changement dans le mauvais sens');
  if ((sm > 0 || ss > 0) && sm >= 0 && ss >= 0 && descend && !monte) pb.push('changement dans le mauvais sens');
  const pr = r.match(/(?:de|passe de|etait de) (\d+(?:[.,]\d+)?) ?(?:mm|cm)? a (\d+(?:[.,]\d+)?)/);
  if (pr && sm && Math.sign(parseFloat(pr[2].replace(',', '.')) - parseFloat(pr[1].replace(',', '.'))) === -sm && !/x|×/.test(pr[0])) pb.push('tailles inversées');
  if (/\b(?:the|and|with|shows|lesion is)\b/.test(r)) pb.push('pas en français');
  // Tout est nié dans le passage, mais plus rien ne l'est dans la réponse
  if (/^(?:pas d|absence d|aucun)/.test(s) && !/\b(?:pas|aucun|aucune|absence|sans|ni)\b|n'(?:y )?a pas/.test(r)) pb.push('négation perdue');
  if (/\bsuspect|\bprobable|\bpossible|\bevocat|\ba controler|\bindetermin/.test(s) && /c'est (?:un|une) (?:cancer|tumeur|metastase)|il s'agit d'(?:un|une) (?:cancer|tumeur|metastase)/.test(r)) pb.push('certitude ajoutée');
  return pb;
}

const propre = t => t.replace(/<[^>]{1,20}>/g, '').replace(/[*#_`]/g, '').replace(/^\s*(?:explication|réponse)\s*:\s*/i, '').replace(/[ \t]+/g, ' ').trim();

// parler({sys,ex,msg,max,temp}) -> texte. Deux essais, puis on renonce. Une panne remonte telle quelle.
export async function demander(parler, d, source, repere = '') {
  let pb = [], brut = '';
  for (let essai = 0; essai < 2; essai++) {
    const plus = essai ? `\n\nTon premier essai avait un défaut (${pb.slice(0, 3).join(' ; ')}). Reste au plus près du passage.` : '';
    brut = propre(await parler({ sys: d.sys, ex: d.ex, max: d.max, msg: d.msg + plus, temp: essai ? 0.4 : 0.1 }) || '');
    if (d.liste) {
      const ok = brut.split('\n').map(q => q.replace(/^\s*(?:[-•]|\d+[.)])\s*/, '').trim()).filter(q => /\?$/.test(q) && !verifier(q, source + ' traitement augment diminu biopsie', repere).length);
      if (ok.length >= 2) return { ok: true, questions: ok.slice(0, 5), essai };
      pb = ['questions hors sujet']; continue;
    }
    brut = brut.replace(/\s*\n+\s*/g, ' ');
    if (!/[.!?»)]$/.test(brut)) { pb = ['réponse coupée']; continue; }
    pb = verifier(brut, source, repere);
    if (!pb.length) return { ok: true, simple: brut, essai };
  }
  return { ok: false, pb, brut };
}

// Ce que l'IA a le droit de faire : redire UN passage en mots simples, ou proposer
// des questions. Elle ne compare rien et ne calcule rien. Chaque réponse est
// vérifiée par du code avant d'être montrée.
import { termes, siteDe } from './moteur.js';

const REGLES = `Tu aides une personne sans formation médicale à comprendre un compte rendu de radiologie écrit en français.
Règles :
- Réponds en français simple, avec des phrases courtes.
- Redis seulement ce que le passage dit. N'ajoute aucune cause, aucun diagnostic, aucun pronostic, aucun conseil de traitement.
- Ne donne aucun chiffre qui n'est pas dans le passage.
- Si le radiologue emploie « suspect », « probable » ou « à contrôler », garde la même prudence.
- Ne rassure pas et n'inquiète pas : reste neutre.
- Si le passage dit qu'il n'y a pas quelque chose, dis bien qu'il n'y en a pas.`;

const obj = (p) => ({ type: 'object', properties: p, required: Object.keys(p), additionalProperties: false });
const txt = { type: 'string' };

function reperes(passage) {
  const vus = new Set(), l = [];
  for (const t of termes(passage)) if (!vus.has(t.g.t) && l.length < 6) { vus.add(t.g.t); l.push(`- ${t.g.t} : ${t.g.s}`); }
  return l.length ? `\n\nSens des mots (sûr) :\n${l.join('\n')}` : '';
}

export function demandePassage(passage, lieu) {
  return {
    sys: REGLES,
    msg: `Passage du radiologue :\n« ${passage.trim()} »${reperes(passage)}${lieu ? `\n\nEndroit du corps : ${lieu}.` : ''}\n\nÉcris :\n- "simple" : ce que dit ce passage, en 1 à 3 phrases simples.\n- "detail" : le même passage pour quelqu'un qui veut comprendre les mots médicaux, en 2 à 4 phrases, sans rien ajouter au sens.`,
    schema: obj({ simple: txt, detail: txt }), max: 420,
  };
}
export function demandeConclusion(texte) {
  return {
    sys: REGLES,
    msg: `Conclusion du radiologue :\n« ${texte.trim()} »${reperes(texte)}\n\nÉcris dans "simple" ce que dit cette conclusion, point par point, en 2 à 5 phrases simples.`,
    schema: obj({ simple: txt }), max: 380,
  };
}
export function demandeQuestions(resume) {
  return {
    sys: `Tu aides une personne à préparer son rendez-vous avec le médecin qui suit ses examens. Tu écris des questions courtes, en français, à la première personne. Elles sont ouvertes et neutres. Elles ne contiennent ni diagnostic, ni pronostic, ni conseil, ni chiffre absent du résumé.`,
    msg: `Ce que disent les comptes rendus :\n${resume}\n\nÉcris 4 questions utiles à poser au médecin, chacune sur un point précis ci-dessus.`,
    schema: obj({ questions: { type: 'array', items: txt, minItems: 3, maxItems: 5 } }), max: 320,
  };
}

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
  [/\bgrave|\bdangereu|\burgen|\binquiet/, /grave|urgen/],
  [/rassur|bonne nouvelle|mauvaise nouvelle|\bnormal(?:e|es)?\b|aucun danger|sans danger|\bguer/, /rassur|normal|physiolog|guer|homogene|sans particularite|sans anomalie/],
  [/\bchimio|\bradiotherap|\bchirurg|\boper(?:er|ation)|\bbiops|\btraitement/, /chimio|radiother|chirurg|oper|biops|traitement|cure|therap|reponse/],
  [/\bmort|\bdeces|\bsurvie|\bpronosti/, /mort|deces|survie|pronosti/],
];
const HAUSSE = /augment|agrandi|plus gros|plus grand|progress|grossi/, BAISSE = /diminu|reduit|plus petit|regress|retreci|baiss/;

export function verifier(reponse, source, repere = '') {
  const pb = [], r = net(reponse), s = net(source), dans = nums(source + ' ' + repere);
  if (reponse.trim().length < 12) pb.push('réponse vide');
  for (const n of nums(reponse)) if (!dans.some(x => Math.abs(x - n) < 1e-9 || Math.abs(x * 10 - n) < 1e-9 || Math.abs(x / 10 - n) < 1e-9)) pb.push(`chiffre ajouté : ${n}`);
  // Une phrase du glossaire peut dire « cancer » : seul le passage compte ici.
  for (const [a, b] of GRAVES) { const m = r.match(a); if (m && !b.test(s)) pb.push(`mot ajouté : ${m[0]}`); }
  if (HAUSSE.test(r) && !/augment|major|progress|accr|croiss|plus|apparition|appar|megal|dilat|epaiss|hypertroph|volumin|adenopath|adenomeg|hyper/.test(s)) pb.push('dit une augmentation');
  if (BAISSE.test(r) && !/diminu|regress|reduc|redui|moins|moindre|dispar|contre|reponse|passant|versus|resid|atteno|attenu|precedemment|tassement|hypo|steno|fonte/.test(s)) pb.push('dit une diminution');
  if (/\b(?:the|and|with|shows|lesion is)\b/.test(r)) pb.push('pas en français');
  // Tout est nié dans le passage, mais plus rien ne l'est dans la réponse
  if (/^(?:pas d|absence d|aucun)/.test(s) && !/\b(?:pas|aucun|aucune|absence|sans|ni)\b|n'(?:y )?a pas/.test(r)) pb.push('négation perdue');
  if (/\bsuspect|\bprobable|\bpossible|\bevocat|\ba controler|\bindetermin/.test(s) && /c'est (?:un|une) (?:cancer|tumeur|metastase)|il s'agit d'(?:un|une) (?:cancer|tumeur|metastase)/.test(r)) pb.push('certitude ajoutée');
  return pb;
}

const lireJson = t => { const m = t.match(/\{[\s\S]*\}/); return JSON.parse(m ? m[0] : t); };

// parler({sys,msg,schema,max,temp}) -> texte. Deux essais, puis on renonce.
export async function demander(parler, d, source, repere = '') {
  let pb = [];
  for (let essai = 0; essai < 2; essai++) {
    let rep;
    {
      const plus = essai ? `\n\nAttention, ton premier essai avait un défaut (${pb.slice(0, 3).join(' ; ')}). Reste au plus près du passage.` : '';
      const brut = await parler({ ...d, msg: d.msg + plus, temp: essai ? 0.4 : 0.1 }); // une panne remonte telle quelle
      try { rep = lireJson(brut); } catch { pb = ['réponse illisible']; continue; }
    }
    if (rep.questions) {
      const ok = rep.questions.map(q => q.trim()).filter(q => /\?$/.test(q) && !verifier(q, source + ' traitement augment diminu biopsie', repere).length);
      if (ok.length >= 2) return { ok: true, questions: ok, essai };
      pb = ['questions hors sujet']; continue;
    }
    pb = verifier(rep.simple, source, repere);
    if (!pb.length) { if (rep.detail && verifier(rep.detail, source, repere).length) rep.detail = null; return { ok: true, ...rep, essai }; }
  }
  return { ok: false, pb };
}
export const nomLieu = f => (f && f.site ? siteDe(f.site).nom : '');

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../ui/engine/moteur.js';
const lire = n => { const texte = readFileSync(new URL(`../ui/exemple/${n}.txt`, import.meta.url), 'utf8'); return { id: n, texte, date: M.devinerDate(texte), examen: M.devinerExamen(texte) }; };
const R = ['a1', 'a2', 'a3'].map(lire);
const de = (s, k) => { const f = M.analyser({ id: 'x', texte: 'RÉSULTATS :\n' + s }).filter(x => !x.nie); return k === undefined ? f : f[k]; };
export const voir = () => { for (const r of R) { console.log('\n==', r.id, r.date, r.examen, M.scores(r.texte).map(s => s.nom + ' ' + s.val)); for (const f of M.analyser(r)) console.log(f.nie ? ' NIE' : ' ', f.type, '|', f.site, f.cote, f.detail, '|', f.mmAvant, '→', f.mm, 'mm |', f.suvAvant, '→', f.suv, '|', f.dit, f.aussi ? '+concl' : ''); }
  const s = M.suivre(R); console.log(); for (const p of s.pistes) console.log(p.etat, '|', p.nom.type, '·', p.nom.lieu, '|', p.points.map(x => x.rep + ':' + (x.f ? x.f.mm + '/' + x.f.suv : 'X')).join(' '), '|', M.phraseEvolution(p), p.notes.join(' ')); for (const q of s.questions) console.log('?', q.n, q.disparu || '', q.a.site, q.repA, '→', q.b.site, q.repB, q.b.type); };
if (process.env.VOIR) voir();
test('dates et examens', () => { assert.deepEqual(R.map(r => [r.date, r.examen]), [['2026-06-03', 'TEP'], ['2026-09-15', 'TEP'], ['2026-12-02', 'TDM']]); });
const cas = [
  ['Nodule du lobe supérieur droit de 12 mm contre 15 mm.', { type: 'nodule', site: 'lsd', mm: 12, mmAvant: 15 }],
  ['Lésion hépatique du segment VII de 1,8 cm, précédemment 2,4 cm.', { site: 'foie', detail: 'segment 7', mm: 18, mmAvant: 24 }],
  ['Adénopathie hilaire gauche passant de 21 à 13 mm.', { type: 'ganglion', site: 'hile', cote: 'G', mm: 13, mmAvant: 21 }],
  ['Adénopathie hilaire gauche passant de 21 mm à 13 mm.', { mm: 13, mmAvant: 21 }],
  ['Foyer hypermétabolique du sein droit, SUVmax = 4,2 (contre 8,1).', { type: 'foyer', site: 'sein', cote: 'D', suv: 4.2, suvAvant: 8.1 }],
  ['Le nodule mesurait 9 mm et mesure actuellement 14 mm, lobe moyen.', { site: 'lm', mm: 14, mmAvant: 9 }],
  ['Nodule du lobe inférieur droit de 7 mm situé à 15 mm de la plèvre.', { site: 'lid', mm: 7 }],
  ['Nodule thyroïdien gauche de 14 x 9 x 11 mm, EU-TIRADS 3.', { site: 'thyroide', cote: 'G', mm: 14 }],
  ['Lésion lytique de T8 de 12 mm.', { site: 'vertebre', detail: 'T8', mm: 12 }],
  ['Lésion hépatique de 20 mm en hypersignal T2, hyposignal T1.', { site: 'foie', detail: null, mm: 20 }],
  ['Épanchement pleural gauche de moyenne abondance.', { type: 'epanchement', site: 'plevre', cote: 'G' }],
];
for (const [s, att] of cas) test(s, () => { const f = de(s, 0); assert.ok(f, 'rien trouvé'); for (const k in att) assert.deepEqual(f[k], att[k], `${k} : ${f[k]} au lieu de ${att[k]}`); });
test('négations', () => {
  for (const s of ["Pas d'épanchement pleural ni péricardique.", 'Absence de nodule, masse ou condensation pulmonaire.', 'Foie homogène, sans lésion suspecte.', 'Aucune adénopathie médiastinale.']) assert.equal(de(s).length, 0, s);
  assert.equal(de("Pas de nodule hépatique mais kyste du rein droit de 12 mm.").length, 1);
  assert.equal(de("Nodule du lobe moyen de 5 mm sans épanchement pleural.").length, 1);
  assert.equal(de("Nodule du lobe moyen de 5 mm, sans modification.", 0).dit, 'stable');
});
test('deux anomalies dans une phrase', () => { const f = de('Nodule du lobe supérieur droit de 12 mm et nodule lobaire inférieur gauche de 6 mm.'); assert.deepEqual(f.map(x => [x.site, x.mm]), [['lsd', 12], ['lig', 6]]); });
test('le SUV du foie de référence est ignoré', () => assert.equal(de('Lésion du rein droit, foie de référence SUVmax 2,4.', 0).suv, null));
test('suivi des trois examens', () => {
  const s = M.suivre(R), e = (site) => s.pistes.find(p => p.points[0].f.site === site)?.etat;
  assert.equal(e('sousclav'), 'absent'); assert.equal(e('axillaire'), 'disparu'); assert.equal(e('lsd'), 'stable'); assert.equal(e('lig'), 'disparu');
  assert.equal(e('plevre'), 'nouveau'); assert.equal(e('rein'), 'stable'); assert.equal(e('vertebre'), 'absent');
  assert.ok(s.questions.some(q => q.a.site === 'lomboaortique' && q.disparu));
  assert.equal(e('mediastin'), 'stable'); assert.equal(e('lomboaortique'), 'aconfirmer');
});
test('côtés opposés jamais reliés', () => { const s = M.suivre([{ id: 'p', date: '2026-01-01', examen: 'TDM', texte: 'Nodule rénal droit de 12 mm.' }, { id: 'q', date: '2026-05-01', examen: 'TDM', texte: 'Nodule rénal gauche de 12 mm.' }]); assert.equal(s.pistes.length, 2); assert.equal(s.questions.length, 0); });
test('deux candidats semblables : on demande', () => { const s = M.suivre([{ id: 'p', date: '2026-01-01', examen: 'TDM', texte: 'Nodule hépatique de 12 mm. Nodule hépatique de 14 mm.' }, { id: 'q', date: '2026-05-01', examen: 'TDM', texte: 'Nodule hépatique de 13 mm.' }]); assert.ok(s.questions.length >= 1); });
const plus = [
  ['Majoration en taille du nodule du lobe inférieur droit, mesurant 11 mm versus 7 mm.', { site: 'lid', mm: 11, mmAvant: 7, dit: 'grand' }],
  ['Nodule surrénalien gauche de 18 mm (17 mm le 12/01/2025).', { site: 'surrenale', cote: 'G', mm: 18, mmAvant: 17 }],
  ['Ganglion axillaire gauche infracentimétrique, SUV max 1.9 vs 3.', { site: 'axillaire', cote: 'G', suv: 1.9, suvAvant: 3, mm: null }],
  ['Lésion frontale droite de 23 mm en hypersignal FLAIR, prenant le contraste.', { site: 'frontal', cote: 'D', mm: 23 }],
  ['Masse du quadrant supéro-externe du sein gauche de 17 mm, ACR 5.', { type: 'masse', site: 'sein', cote: 'G', detail: 'QSE', mm: 17 }],
  ['Calcul vésiculaire de 9 mm.', { type: 'lithiase', site: 'vesicule', mm: 9 }],
  ['Adénopathie de la station 4R de 12 mm de petit axe.', { type: 'ganglion', mm: 12 }],
  ['Tassement de L1 inchangé.', { type: 'tassement', site: 'vertebre', detail: 'L1', dit: 'stable' }],
  ['Micronodule apical droit de 4 mm, non visible sur le scanner antérieur.', { site: 'poumon', cote: 'D', mm: 4, dit: 'nouveau' }],
  ['Hernie discale L4-L5 médiane.', { type: 'hernie', site: 'vertebre' }],
  ['Embolie pulmonaire segmentaire du lobe inférieur droit.', { type: 'embolie' }],
  ['Quasi-disparition du foyer hépatique du segment IV, SUVmax 2,6 contre 9,3.', { site: 'foie', detail: 'segment 4', suv: 2.6, suvAvant: 9.3, dit: 'petit' }],
];
for (const [s, att] of plus) test(s, () => { const f = de(s, 0); assert.ok(f, 'rien trouvé'); for (const k in att) assert.deepEqual(f[k], att[k], `${k} : ${f[k]} au lieu de ${att[k]}`); });

test('Deauville entre deux notes', () => assert.equal(M.scores('Score de Deauville 3 à 4 au niveau du médiastin.')[0].val, '3 à 4'));
test('phrase coupée par une ligne vide', () => { const f = de('Masse médiastinale de 41 mm (72 mm\n\nprécédemment), SUVmax passant de 14,8 à 3,6.', 0); assert.deepEqual([f.mm, f.mmAvant, f.suv, f.suvAvant], [41, 72, 3.6, 14.8]); });
import { verifier, demander, demandePassage } from '../ui/engine/ia.js';
test('contrôle des réponses de l’IA', () => {
  const s = "Régression de l'adénopathie hilaire droite, 9 mm contre 22 mm.";
  assert.deepEqual(verifier('Le ganglion est plus petit : 9 mm, contre 22 mm avant.', s), []);
  for (const m of ['Le ganglion fait 9 mm contre 23 mm avant.', 'Le cancer diminue : 9 mm contre 22 mm.', 'Bonne nouvelle, le ganglion est passé de 22 mm à 9 mm.', 'Le ganglion a augmenté, de 9 mm à 22 mm.', 'Le ganglion mesure 9 mm.', 'The node is smaller, 9 mm and 22 mm.']) assert.ok(verifier(m, s).length, m);
  assert.ok(verifier('Il y a du liquide autour du poumon.', "Pas d'épanchement pleural.").length);
});
test('une panne n’est pas prise pour une mauvaise réponse', async () => { await assert.rejects(demander(async () => { throw new Error('panne'); }, demandePassage('x'), 'x')); });
test('l’IA ne change pas d’organe', () => {
  assert.ok(verifier('Petite zone de 6 mm en haut du foie droit.', 'Nodule du lobe supérieur droit de 6 mm.').length);
  assert.deepEqual(verifier('Petite zone de 6 mm en haut du poumon droit.', 'Nodule du lobe supérieur droit de 6 mm.'), []);
  assert.ok(verifier('Le ganglion sous la clavicule gauche mesure 9 mm.', 'Adénopathie sus-claviculaire gauche de 9 mm.').length);
});

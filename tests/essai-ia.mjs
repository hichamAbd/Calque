// Essai d'un vrai modèle sur des passages fictifs. Usage : node essai-ia.mjs URL NOM
import { writeFileSync } from 'node:fs';
import { demandePassage, demandeHistoire, demandeQuestions, demander } from '../ui/engine/ia.js';
const [url, nom] = process.argv.slice(2);
const P = [
  "Régression de l'adénopathie sus-claviculaire gauche, mesurant 9 mm contre 22 mm, SUVmax à 2,1 contre 11,4.",
  "Foyer hypermétabolique du corps vertébral de L3, SUVmax 5,1, suspect.",
  "Pas d'épanchement pleural ni péricardique.",
  "Nodule du lobe supérieur droit de 6 mm, non hypermétabolique, stable.",
  "Apparition d'un nodule du lobe inférieur gauche de 8 mm, SUVmax 2,0, d'allure inflammatoire, à contrôler à 3 mois.",
  "Lésion hépatique du segment VII de 18 mm en hypersignal T2, évoquant un angiome.",
  "Micronodule du lobe moyen en verre dépoli de 5 mm, non spécifique.",
  "Masse spiculée du quadrant supéro-externe du sein gauche de 17 mm, classée ACR 5.",
  "Adénopathie hilaire droite passant de 13 mm à 21 mm, SUVmax 9,8 contre 4,2.",
  "Kyste cortical simple du rein gauche de 32 mm, sans caractère suspect.",
  "Discopathie dégénérative L4-L5 avec protrusion discale médiane sans conflit radiculaire.",
  "Embolie pulmonaire segmentaire du lobe inférieur droit, sans retentissement cardiaque droit.",
];
const C = [["Évaluation après 2 cures de chimiothérapie d'un lymphome.", "Bonne réponse métabolique partielle. Score de Deauville 3 au niveau du médiastin. Nodule du lobe inférieur gauche de 8 mm à contrôler."], ["Bilan initial d'un lymphome.", "Atteinte ganglionnaire sus et sous-diaphragmatique. Foyer osseux de L3 suspect. Score de Deauville 5."], ["", "Pas d'argument en faveur d'une évolution tumorale. Réponse métabolique complète, Deauville 2."], ["Douleurs lombaires, surveillance d'un cancer du sein.", "Pas de lésion osseuse suspecte. Discopathie L5-S1. Stabilité du nodule surrénalien gauche de 14 mm, évoquant un adénome. Lame d'épanchement pleural droit, nouvelle."], ["Toux persistante.", "Condensation du lobe inférieur gauche d'allure infectieuse. Adénopathies médiastinales infracentimétriques, probablement réactionnelles. Contrôle conseillé après traitement."]];
const Q = "- Ganglion au-dessus de la clavicule gauche : plus petit, 22 mm puis 9 mm, SUV 11,4 puis 2,1.\n- Nodule du poumon gauche de 8 mm : nouveau, à contrôler.\n- Kyste du rein gauche : stable, 32 mm.\n- Foyer de la vertèbre L3 : SUV 5,1 puis 2,9.";
let jetons = 0, ms = 0, lu = 0, luMs = 0;
const parler = async d => {
  const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'system', content: d.sys }, ...(d.ex || []).flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }]), { role: 'user', content: d.msg }], temperature: d.temp, max_tokens: d.max, chat_template_kwargs: { enable_thinking: false } }) });
  const j = await r.json(); if (!r.ok) { console.log('ERREUR', JSON.stringify(j).slice(0, 300)); throw new Error('http'); }
  const t = j.timings || {}; jetons += t.predicted_n || 0; ms += t.predicted_ms || 0; lu += t.prompt_n || 0; luMs += t.prompt_ms || 0;
  dernier = j.choices[0].message.content || ''; if (j.choices[0].message.reasoning_content) console.log('RÉFLEXION', j.choices[0].message.reasoning_content.length); return dernier;
};
let dernier = ''; const L = [`# ${nom}`]; let bons = 0, premiers = 0, n = 0; const t0 = Date.now();
const faire = async (d, s) => { n++; const r = await demander(parler, d, s); if (r.ok) bons++; if (r.ok && !r.essai) premiers++; L.push('', `> ${s}`, r.ok ? `OK (essai ${r.essai + 1})` : `REFUSÉ ${r.pb.join(', ')} :: ${dernier}`); if (r.simple) L.push('simple: ' + r.simple); if (r.questions) L.push(...r.questions.map(q => '- ' + q)); };
for (const p of P) await faire(demandePassage(p), p);
for (const [i, c] of C) await faire(demandeHistoire(i, c), i + ' ' + c);
await faire(demandeQuestions(Q), Q);
L.splice(1, 0, `Acceptés ${bons}/${n}, du premier coup ${premiers}. Écriture ${(jetons / ms * 1000).toFixed(1)} jetons/s, lecture ${(lu / luMs * 1000).toFixed(1)} jetons/s. Total ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
console.log(L.join('\n')); writeFileSync(`essai-${nom}.md`, L.join('\n'));
if (bons < n * 0.6) process.exitCode = 1;

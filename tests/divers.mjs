// Phrases variées, pour regarder ce que le moteur en tire
import * as M from '../ui/engine/moteur.js';
for (const s of [
"Fixation intense et focale du creux axillaire gauche (SUVmax : 7.3), en regard d'un ganglion de 11 mm.",
"Plusieurs nodules pulmonaires bilatéraux, le plus volumineux du lobe inférieur droit mesurant 14 mm versus 10 mm.",
"Multiples métastases hépatiques, dont une du segment VI de 34 x 28 mm (contre 25 x 20 mm).",
"Lésion cible n°1 : adénopathie sous-carinaire, 17 mm ce jour, 24 mm auparavant.",
"Diminution de taille et d'intensité de l'adénopathie inguinale droite : 8 mm, SUVmax 1,4 (12 mm, SUVmax 5,2 le 12/03/2026).",
"Absence de fixation pathologique au niveau hépatique, splénique ou surrénalien.",
"Hyperfixation diffuse de la thyroïde évoquant une thyroïdite.",
"Nodule solide du lobe supérieur gauche mesurant 9 mm, non significativement modifié.",
"L'adénopathie axillaire droite n'est plus visible.",
"Lésion nodulaire hypoéchogène du sein gauche à 3 h, de 8 x 6 x 9 mm.",
"Pas de localisation secondaire osseuse.",
"Volumineux épanchement pleural gauche, majoré par rapport à l'examen précédent.",
"Le nodule du LSD mesure 0,9 cm (1,1 cm en juin 2025).",
"Anévrisme de l'aorte abdominale sous-rénale de 38 mm de diamètre.",
"Ganglions médiastinaux infracentimétriques non hypermétaboliques.",
"Lésion du lobe temporal gauche de 21 mm, prenant le contraste, avec œdème périlésionnel.",
"Score PI-RADS 4 : lésion de la zone périphérique droite de la prostate de 12 mm.",
"Nodule du lobe moyen, SUVmax 3,4, soit une baisse de 45 %.",
"Persistance d'un foyer hypermétabolique du lobe droit du foie, SUV max mesuré à 6,1 (versus 9,0 précédemment).",
"Lésions osseuses condensantes de D8 et L2, stables."]) {
  console.log('\n' + s); for (const f of M.analyser({ id: 'x', texte: 'RÉSULTATS :\n' + s })) console.log('  ', f.nie ? 'NIÉ' : '', f.type, f.site, f.cote || '', f.detail || '', `mm ${f.mmAvant}→${f.mm}`, `suv ${f.suvAvant}→${f.suv}`, f.dit || '');
}

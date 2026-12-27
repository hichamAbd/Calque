# Calque : notes pour les prochaines sessions

## Le besoin
Appli Windows en français, pour une personne, sur un PC de 8 Go sans carte graphique. Elle lit des comptes rendus de radiologie en français (PDF, photos), les explique en mots simples et montre l'évolution. Tout se passe hors ligne. Le propriétaire n'est pas développeur et écrit depuis un iPhone : messages courts, mots simples.

## Décisions prises (ne pas redemander)
- PC seulement, pas d'accès depuis l'iPhone. Une seule personne. Mot de passe à l'ouverture.
- Explications : mots simples d'abord, détail au clic. Interface en français.
- Look « Papier calque » : blanc froid, bleu encre, feuilles translucides, titres en Lora, texte en Inter. Clair et sombre suivent Windows. Un seul écran principal, choisi par le propriétaire (décembre 2026) : la frise des examens en haut, le corps à gauche avec des ronds numérotés, le récit de l'examen à droite. Le rond pointillé montre la taille d'avant.
- **Pas de sauvegarde sur GitHub**, contrairement à ses autres applis : les comptes rendus ne quittent jamais le PC. Les fichiers d'origine sont la sauvegarde.
- Jamais de vrai compte rendu dans ce dépôt public.

## Sûreté : à ne pas affaiblir
- Le code compare et calcule, jamais l'IA. L'IA ne fait que redire un passage ou proposer des questions.
- `verifier()` dans `ui/engine/ia.js` refuse une réponse qui ajoute un chiffre, un organe, un mot grave ou rassurant, ou qui inverse le sens. Les modèles se trompent vraiment d'organe (« lobe supérieur droit » devenait « foie »). Après deux refus, l'appli montre le glossaire.
- La phrase du radiologue est toujours à un clic de l'explication. « Non cité » n'est jamais « disparu ».
- Le propriétaire s'est perdu dans la première version : trop de groupes, des questions « À confirmer », des liens faux. Donc : jamais de question posée d'office, on ne relie que si c'est sûr (`sur()` et `preuve()` dans `moteur.js`), et on peut séparer ou relier à la main dans le détail.
- Ajout de plusieurs fichiers d'un coup : `regrouper()` range les pages en comptes rendus, `chercherDate()` trouve la date et dit si elle est sûre, puis `trier()` (dans `app.js`) montre la liste à valider. Rien n'est rangé sans date.
- Photos : l'utilisateur valide la page mise à plat, puis doit vérifier les chiffres avant d'enregistrer.
- La fenêtre Edge est lancée avec un faux proxy, donc elle ne peut joindre que Calque. Correcteur d'orthographe coupé dans les champs, car celui d'Edge peut envoyer le texte.

## Où est quoi
- `main.go`, `coffre.go` (chiffrement), `ia.go` (téléchargement et llama-server), `maj.go`, `sys_windows.go`. Go, bibliothèque standard seulement.
- `ui/` : l'écran, HTML/CSS/JS sans étape de construction, intégré au programme. `ui/engine/lexique.js` : anomalies, zones, glossaire. `ui/engine/moteur.js` : lecture et suivi. `ui/engine/recit.js` : phrases simples et place sur le corps. `ui/coins.js` et `ui/redressement.js` : cadrer et redresser une photo, repris de Pocket Scanner.
- `modele.json` : le modèle d'IA et son empreinte. `installeur/versions.sh` : versions figées des moteurs.

## Lecture des photos
PP-OCRv6 small dans un Worker (`ui/ocr-travail.js`), avec ONNX Runtime Web. Il suit chaque ligne courbe et la met à plat. Tesseract a été abandonné en décembre 2026 : 67 % des lettres justes sur les photos difficiles, contre 98 %. Ne pas remettre les plis automatiques ni le nettoyage de Pocket Scanner : ils coupaient les feuilles bombées en deux et abîmaient les photos sombres. Pour mesurer : `python3 tests/photos.py /tmp/photos` puis `python3 tests/comparer_ocr.py /tmp/photos EXTRAS`, où EXTRAS contient `lecture/` (fichiers de `installeur/versions.sh`).

## Essais
- `node --test tests/moteur.test.mjs` ; `node tests/divers.mjs` pour voir des phrases variées.
- `go build -o /tmp/calque . && python3 tests/ecran.py` : tout l'écran avec une fausse IA, sous Linux.
- Workflow « Essai IA » : vrais modèles, mémoire et cœurs limités comme sur le PC.
- Workflow « Calque pour Windows » : construit, installe, ouvre et essaie pour de vrai sur Windows, puis publie.

## Publier une version
Branche `main`, poussée directe. Augmenter `Version` dans `main.go` et écrire une ligne dans `installeur/notes.txt`. Le workflow publie la version sur la page Releases avec `version.json`, que lit « Rechercher une mise à jour ». Une version déjà publiée n'est pas remplacée. L'appli est aussi sur Shelf (`hichamAbd/Shelf`).

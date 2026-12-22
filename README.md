# Calque

Comprendre ses comptes rendus de radiologie et voir ce qui change de l'un à l'autre, sur un PC Windows et sans internet.

**[Télécharger Calque](https://github.com/hichamAbd/Calque/releases/latest)** (Windows 10 ou 11, 64 bits)

1. Sur le PC, ouvrez le lien, puis téléchargez `Calque-Setup.exe`.
2. Ouvrez-le. Windows peut afficher « Windows a protégé votre ordinateur », car l'appli n'est pas signée : cliquez **Informations complémentaires**, puis **Exécuter quand même**.
3. Choisissez un mot de passe. L'IA s'installe depuis les réglages, en un seul téléchargement.

## Ce qu'elle fait

- Lit les PDF, les PDF scannés et les photos de comptes rendus en français : TEP-scan, scanner, IRM, échographie, radiographie, mammographie, scintigraphie.
- Relie les anomalies d'un examen à l'autre et compare les tailles et les SUV. En cas de doute, elle demande.
- Explique les mots du radiologue, à côté de sa phrase.

Elle lit les textes, pas les images. Ce n'est pas un dispositif médical, elle ne donne pas de diagnostic et peut se tromper.

## Ce qui est enregistré, et où

Le texte des comptes rendus est chiffré (AES-256) dans `%LOCALAPPDATA%\Calque`, avec le mot de passe. Rien n'est envoyé. L'appli ne va sur internet que pour télécharger l'IA et chercher une mise à jour, quand on le demande.

Les comptes rendus de ce dépôt sont inventés.

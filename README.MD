# Accordeur ukulélé, mandoline, guitare et basse

Accordeur web, sans installation, pour ordinateur (Mac, Windows, Linux) et téléphone (iPhone, Android). L'écoute du micro reste dans le navigateur : aucun son n'est envoyé.

Page : https://alexmacapple.github.io/accordeur-ukulele/

## Préréglages

Dans l'ordre de jeu, la 1re corde en dernier :

- Ukulélé standard, sol aigu : G4 C4 E4 A4
- Ukulélé hawaïen en ré, réentrant : A4 D4 F#4 B4, les notes du standard avec un capodastre en 2e case
- Ukulélé hawaïen en ré grave : A3 D4 F#4 B4, les notes du low G avec un capodastre en 2e case
- Ukulélé à l'octave, réentrant : G5 C5 E5 A5, le standard une octave plus haut
- Ukulélé low G : G3 C4 E4 A4
- Ukulélé baryton : D3 G3 B3 E4
- Guitare standard : E2 A2 D3 G3 B3 E4
- Basse 4 cordes standard : E1 A1 D2 G2
- Mandoline ou violon, en quintes : G3 D4 A4 E5
- Diatonique 3 cordes : D3 A3 D4, ou A3 D4 A4
- Chromatique : toutes les notes
- Accordage personnalisé : saisir ses notes avec l'octave, en notation anglaise ou française (`D3 A3 D4`, `Ré3 La3 Ré4`, `F#3`, `Sib3`), autant de cordes que voulu, de E1 à E6 ; mémorisé sur l'appareil

Diapason réglable de 415 à 466 Hz (440 par défaut). La corde jouée est reconnue et s'allume toute seule, en vert quand elle est juste. Toucher un bouton de corde joue sa note de référence. Pour une corde désaccordée de plus d'un demi-ton, qui serait prise pour sa voisine, cocher « Choisir la corde moi-même » puis toucher la corde à accorder.

## Navigateurs

Navigateur récent requis (Chrome, Edge, Firefox, Safari), page ouverte en HTTPS. Sur iPhone et iPad, tous les navigateurs utilisent le moteur de Safari.

## Utilisation sur iPhone

Ouvrir la page dans Safari, autoriser le micro, puis Partager > Sur l'écran d'accueil pour l'avoir comme une application.

## Fichiers

- `tuner-core.js` : détection de hauteur (méthode McLeod, NSDF), préréglages et conversions, sans DOM
- `mic-session.js` : cycle du micro (démarrer, analyser, arrêter), sans DOM
- `index.html` : interface
- `test/` : détection sur signaux synthétiques, accordages, lissage, cycle du micro

## Tests

```bash
node --test test/
```

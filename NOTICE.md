# Données tierces

Le code de Galaxie Studio est sous licence MIT (voir `LICENSE`). Le paquet
embarque aussi deux jeux de données, qui gardent leurs propres conditions.

## Panorama de la Voie lactée — ESO/S. Brunier

- Fichier : `src/data/voie-lactee-eso.png`
- Source : ESO, *The Milky Way panorama* (eso0932a),
  <https://www.eso.org/public/images/eso0932a/>
- Crédit : **ESO/S. Brunier**
- Licence : [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
- Modifications : réduction à 4096×2048 ; étoiles atténuées par filtre médian
  5×5 sur deux échelles ; planètes présentes lors de la prise de vue retirées
  hors du plan galactique ; léger débruitage 3×3.

Toute image produite avec cette carte (option `milkyWay.map`, activée par
défaut) en est une adaptation : **le crédit « ESO/S. Brunier » doit
l'accompagner de façon visible**. Le studio l'écrit automatiquement dans les
métadonnées PNG (`Copyright`, `Credit`). Avec `milkyWay.map: false`, la Voie
lactée est entièrement procédurale et aucun crédit n'est requis.

## Yale Bright Star Catalogue, 5e édition

- Fichier : `src/data/bsc5.json`
- Source : D. Hoffleit et W. H. Warren Jr. (1991), *The Bright Star Catalogue,
  5th Revised Ed.*, distribué par le Harvard-Smithsonian Center for
  Astrophysics, <http://tdc-www.harvard.edu/catalogs/bsc5.html>
  (aussi VizieR V/50 et NASA HEASARC).
- La page de distribution n'indique pas de licence explicite ; le catalogue
  est une référence astronomique publiée et largement redistribuée.
- Modifications : conversion en JSON compact (ascension droite et déclinaison
  J2000, magnitude V, température estimée d'après le type spectral) ;
  14 entrées sans position retirées.

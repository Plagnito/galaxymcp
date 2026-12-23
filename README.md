# Galaxie Studio

Serveur **MCP** et studio local qui génèrent des nuits étoilées procédurales : Voie lactée, nébuleuses, aurores, Lune, planètes, météores, constellations, paysages et post-traitement photographique.

- **Zéro dépendance npm** : Node.js ≥ 18 suffit (CommonJS, `node:*` uniquement).
- **Sortie PNG / APNG** encodée en JavaScript pur, avec métadonnées `tEXt` reproductibles.
- **Trois façades, une seule logique** : MCP stdio, CLI et atelier web consomment les mêmes outils (`src/tools.js`).
- **Réellement configurable** : 28 presets, catalogue d’options documenté, recettes JSON et graines déterministes.
- Aucun appel réseau, aucun modèle d’image externe : tout est calculé localement.

> ⚠️ Le rendu est une composition d’art génératif, pas une simulation astrophysique complète. Les éphémérides (Lune, crépuscules, planètes, centre galactique) sont calculées ; l’apparence des nébuleuses, du relief et de la lumière est artistique.

## Installation

```bash
# Sans installation, avec npx
npx -y -p @plagnito/galaxymcp galaxie night photo-realiste --seed 7 --res hd

# Ou installé globalement : commandes galaxie (CLI et atelier) et galaxymcp (serveur MCP)
npm install -g @plagnito/galaxymcp
galaxie presets
galaxie studio --port 4780
```

Node.js 18 ou plus récent suffit, aucune autre dépendance. Installé par npm, le studio enregistre les images dans **Images/Galaxie Studio** (dossier personnel) ; depuis les sources, dans `output/`. `--out <dossier>` ou `GALAXIE_OUTPUT_DIR` changent ce dossier. Le registre des fichiers et les archives se trouvent dans son sous-dossier `.galaxie-outputs/`.

Depuis les sources :

```bash
git clone https://github.com/Plagnito/galaxymcp.git
cd galaxymcp
node src/cli.js help
node src/cli.js night lac-voie-lactee --seed 42 --res preview
```

## Utiliser comme serveur MCP

Le serveur parle JSON-RPC sur **stdin/stdout**. Les journaux vont sur stderr, donc stdout reste réservé au protocole.

```json
{
  "mcpServers": {
    "galaxie": {
      "command": "npx",
      "args": ["-y", "@plagnito/galaxymcp"]
    }
  }
}
```

Avec Claude Code : `claude mcp add galaxie -- npx -y @plagnito/galaxymcp`. Depuis les sources, remplacez la commande par `node` et le chemin de `src/index.js`.

Protocoles négociés : `2024-11-05`, `2025-03-26`, `2025-06-18` ( repli sur `2025-06-18`). Les réponses sont sérialisées dans l’ordre des requêtes, même quand plusieurs rendus tournent en parallèle. Le serveur attend la fin des rendus en cours avant de quitter.

Exemple de requête :

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"generate_night","arguments":{"preset":"orion","seed":7,"resolution":"preview"}}}
```

### Outils exposés (12)

| Outil | Rôle |
| --- | --- |
| `generate_night` | Image complète, avec preset, graine, date, lieu, options imbriquées et sauvegarde. |
| `generate_variations` | Planche de plusieurs graines ou recettes. |
| `create_timelapse` | Animation APNG qui fait évoluer ciel, Lune et saison. |
| `create_contact_sheet` | Planche légendée à partir de PNG existants ou de `file_id`. |
| `random_night` | Tirage reproductible d’un preset et d’options, avec thème ou tags. |
| `inspect_sky` | Rapport d’observation : crépuscules, phase lunaire, planètes, visibilité, Bortle, exposition. |
| `render_recipe` | Rejoue une recette JSON complète, telle que stockée dans les métadonnées. |
| `list_catalog` | Presets, palettes, paysages, résolutions, limites, valeurs par défaut. |
| `describe_options` | Documentation d’une option ou d’un groupe d’options. |
| `list_outputs` | Liste paginée des fichiers générés. |
| `manage_outputs` | `list`, `archive` ou `restore` via `file_id`. |
| `export_gallery_html` | Galerie HTML autonome, sans JavaScript ni ressource externe. |

Chaque outil renvoie `content` (texte lisible) et `structuredContent` (données exploitables). Les erreurs d’outil utilisent `isError: true` plutôt qu’une erreur JSON-RPC, afin que le modèle puisse les lire et corriger ses arguments.

## CLI

Les commandes sont les mêmes outils, avec des raccourcis pratiques.

```bash
# Une nuit, en n’écrivant pas le fichier
node src/cli.js night orion --seed 7 --no-save --json

# Surcharges imbriquées
node src/cli.js night lac-voie-lactee --seed 42 aspect=9:16 \
  milkyWay.intensity=1.4 stars.density=1.3 post.bloom=0.7

# Variantes, animation, éphémérides
node src/cli.js variations 6 --preset nuit-boreale --columns 3 --seed 9
node src/cli.js timelapse 12 --preset orion --delay-ms 160
node src/cli.js sky 2026-08-12 --lat 44.5 --lon 6.5

# Recette extraite des métadonnées, puis galerie
node src/cli.js recipe '{"preset":"orion","seed":7,"resolution":"preview"}'
node src/cli.js gallery 'Mon portfolio'

# Découverte
node src/cli.js presets
node src/cli.js catalog limits
node src/cli.js options milkyWay
node src/cli.js tools
```

La Voie lactée est calculée en coordonnées galactiques réelles (`src/milkyway.js`) : disque d’étoiles épaissi vers le centre, bulbe du Sagittaire, nuages d’étoiles aux positions connues (Sagittaire, Écu, Cygne, Carène), poussière turbulente plus fine que le disque qui creuse la grande faille et rougit ses bords, nuages sombres d’Ophiuchus et nébuleuses H-alpha (Lagune, Carène, Amérique du Nord…). Tout le bruit est échantillonné sur la sphère, donc isotrope. Les étoiles suivent la même carte : des centaines de milliers d’étoiles faibles peuplent les nuages et désertent les bandes sombres, ce qui donne le grain d’une pose longue.

Le preset `photo-realiste` montre le ciel seul, comme une pose sur monture équatoriale ; `photo-realiste-montagnes` place la même nuit au-dessus d’une chaîne de montagnes. Tous deux visent le rendu le plus naturel : ciel sombre, pollution lumineuse quasi nulle, Voie lactée peu saturée et structurée, étoiles fines sans croisillons, airglow discret, relief brumeux et post-traitement léger (peu de bloom, grain photo et vignettage modérés).

```bash
node src/cli.js night photo-realiste --seed 7 --resolution 4k
```

Toute valeur positionnelle `clé=valeur` est convertie en arbre d’options : nombres, booléens, `null`, tableaux JSON et objets JSON sont reconnus. Les raccourcis connus (`--seed`, `--preset`, `--aspect`, …) écrasent la même clé dans les surcharges.

`--out <dossier>` et la variable d’environnement `GALAXIE_OUTPUT_DIR` permettent de changer le dossier de sortie.

## Atelier web local

```bash
node src/cli.js studio --port 4780
# ou : npm run studio
```

Ouvrir <http://127.0.0.1:4780>. L’interface propose un onglet par outil de rendu, des formulaires générés depuis les schémas MCP, un aperçu, le JSON structuré et la gestion des fichiers (archiver/restaurer). Le serveur n’écoute que `127.0.0.1` par défaut.

La page ouvre une session dans le navigateur. Les autres sites sont refusés, et le studio ne lit et n’écrit que dans le dossier de sortie. La CLI et le MCP gardent leurs chemins libres.

Pour appeler l’API depuis un script, définir `GALAXIE_STUDIO_TOKEN` (au moins 16 caractères) avant de lancer le studio, puis envoyer `Authorization: Bearer <jeton>`.

API JSON :

- `GET /api/health` — état du serveur, sans session.
- `GET /api/options` — `catalog`, `options`, `tools`.
- `POST /api/generate` — `{ "tool": "generate_night", "arguments": { ... } }`.
- `GET /api/outputs?offset=0&limit=30` — fichiers générés.
- `POST /api/outputs` — `{ "action": "archive" | "restore", "file_id": "…" }`.
- `GET /image/<nom.png>` — sert un fichier du dossier de sortie (protection contre les traversées de chemin).

`--host 0.0.0.0` ouvre le studio au réseau local et exige `GALAXIE_STUDIO_TOKEN` : le navigateur le demande comme mot de passe, avec un nom d’utilisateur quelconque. L’échange n’est pas chiffré et le studio reste un outil de travail, pas un service public : ne l’exposez pas sur Internet.

## Options et recettes

La source de vérité est `catalog()` dans `src/options.js`, exposée par `list_catalog` et `/api/options`. Groupes principaux :

- `sky` : dégradé, airglow, pollution lumineuse, lueur d’horizon.
- `stars` : densité, magnitude limite, couleurs, halos, spikes.
- `milkyWay` : intensité, palette, largeur, noyau, poussière, structure, angle, nébuleuses.
- `camera` : cible, RA/Dec, champ, projection gnomonique ou stéréographique, rotation.
- `constellations` : figures, lignes, étiquettes, couleur.
- `moon`, `planets`, `meteors`, `satellites`, `aurora` : corps et phénomènes.
- `clouds`, `landscape`, `props` : nuages, relief, eau, arbres, silhouettes.
  `landscape.foreground` (0 à 1,5) éclaire le premier plan par la lumière du ciel (herbe et rochers, ou sable ridé) ; `landscape.snow` (0 à 1) enneige le sol et les arbres d’une forêt.
- `post` : exposition, contraste, température, bloom, halation, grain, vignettage, tonemap ACES…
- `labels`, `frame`, `output`, `metadata`.

Dimensions : `preview` (960 px), `hd` (1600 px), `2k`, `4k`, ou `custom` avec `width`/`height`. Formats : `9:16`, `16:9`, `21:9`, `1:1`, etc. Supersampling de 1 à 3. Limites : 12 Mpixels, 12 variantes, 60 images d’animation, 7680 px par côté.

`recipeOf(options)` produit une recette sans champs calculés (`width`, `height`, `aspectRatio`, identifiants de preset). Elle est écrite dans le PNG sous `Recipe` et peut être rejouée avec `render_recipe`.

Exemple de recette :

```json
{
  "seed": 42,
  "date": "2026-08-12T22:30:00",
  "latitude": 44.5,
  "longitude": 6.5,
  "bortle": 2,
  "style": "photo",
  "palette": "nuit-profonde",
  "sky": { "airglow": 0.3 },
  "milkyWay": { "intensity": 1.3, "dust": 1.2 },
  "landscape": { "type": "lac", "water": true }
}
```

## Tests et démos

```bash
npm test              # 7 vérifications : catalogue, déterminisme, PNG, APNG, MCP, JSON-RPC
npm run demo          # 4 nuits + variantes + APNG + planche + galerie dans output/
npm run preview       # une vignette par preset + planche de contact
npm run preview -- orion boreale --columns 2 --size 400
```

`npm test` n’écrit aucun fichier. `npm run demo` et `npm run preview` remplacent leurs propres fichiers quand ils existent (`overwrite: true`).

## Fichiers générés

Les noms incluent la date, le preset et la graine, par exemple `2026-11-27T07-04-23-lac-voie-lactee-42.png`. Un registre JSON sous `.galaxie-outputs/` attribue un `file_id` stable à chaque fichier. `manage_outputs` déplace les fichiers archivés dans `output/.galaxie-outputs/archive/` ; ils restent listables et restaurables.

Chaque PNG contient : `Title`, `Software`, `Seed`, `Preset`, `Aspect`, `Resolution`, `Date`, `Latitude`, `Longitude`, `Bortle` et `Recipe`. Désactivez avec `--no-metadata` ou `metadata: false`.

## Structure

```text
src/
  index.js        serveur MCP stdio et protocole JSON-RPC
  tools.js        catalogue des 12 outils et dispatch partagé
  cli.js          CLI et commande studio
  studio.js       serveur HTTP local et API JSON
  options.js      normalisation, catalogue, recettes, parseur d’assignations
  presets.js      28 presets
  render.js       orchestration du rendu et métadonnées
  sky.js          ciel, étoiles, Lune, planètes, météores, aurores…
  milkyway.js     Voie lactée en coordonnées galactiques (disque, bulbe, poussière)
  data/bsc5.json  Yale Bright Star Catalogue (9 096 étoiles réelles)
  data/voie-lactee-eso.png  panorama ESO/S. Brunier sans étoiles (CC BY 4.0)
  landscape.js    relief, eau, silhouettes
  post.js         post-traitement et conversion sRGB
  raster.js       buffer linéaire, dessin, mise à l’échelle
  png.js          encodeur/décodeur PNG et encodeur APNG
  gallery.js      sorties, planches de contact, galerie HTML
  astronomy.js    éphémérides et constellations
  noise.js        bruit et fractales
  color.js        courbes de couleur et palettes
  rng.js          générateur aléatoire déterministe
  text.js         étiquettes sur l’image
web/              interface de l’atelier
scripts/          smoke, démo, aperçu
```

Les outils futurs doivent consommer `catalog` et `parseOptionAssignment()` depuis `src/options.js` plutôt que de recréer le schéma d’options.

## Données

Les étoiles visibles à l’œil nu viennent du **Yale Bright Star Catalogue, 5e édition** (D. Hoffleit et W. H. Warren, 1991), distribué par le Harvard-Smithsonian Center for Astrophysics (<http://tdc-www.harvard.edu/catalogs/bsc5.html>). Le fichier `src/data/bsc5.json` en est une conversion compacte : 9 096 étoiles (ascension droite et déclinaison J2000, magnitude V, température estimée d’après le type spectral). Les étoiles plus faibles que la magnitude 6,5 sont générées, en suivant la densité de la Voie lactée.

La Voie lactée vient du **panorama de la Voie lactée de l’ESO** (ESO/S. Brunier, <https://www.eso.org/public/images/eso0932a/>), sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Le fichier `src/data/voie-lactee-eso.png` en est une version modifiée : réduite à 4096×2048, étoiles atténuées par filtre médian (elles sont redessinées depuis le catalogue), planètes présentes lors de la prise de vue retirées, léger débruitage. **Toute image produite avec la carte en est une adaptation et doit porter le crédit « ESO/S. Brunier »** : le studio l’écrit automatiquement dans les métadonnées PNG (`Copyright`, `Credit`). Pour revenir au modèle procédural, sans crédit requis : `milkyWay.map: false`.

## Licence

Voir aussi `NOTICE.md` pour les conditions des données embarquées (carte ESO sous CC BY 4.0 avec crédit obligatoire, catalogue Yale).


MIT — voir `LICENSE`.

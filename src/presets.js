'use strict';

/**
 * Presets de composition. Chaque preset n’est qu’un jeu d’options :
 * l’utilisateur peut tout surcharger, et le seed reste la seule source
 * de variation aléatoire.
 */

const PRESETS = {
  'lac-voie-lactee': {
    label: 'Lac et Voie lactée',
    description: 'Le classique absolu : un lac immobile, des montagnes et la Voie lactée en diagonale.',
    tags: ['classique', 'lac', 'montagnes'],
    options: {
      palette: 'nuit-profonde',
      landscape: { type: 'lac', horizon: 0.7, water: true, reflection: 0.8, ripple: 0.8, layers: 3 },
      props: [
        { type: 'tente', x: 0.16, scale: 1.05 },
        { type: 'sapins', x: 0.86, scale: 1.2 },
      ],
      moon: { enabled: false },
      stars: { density: 1.1, brightness: 1.05 },
      milkyWay: { intensity: 1.2, align: 'diagonale', angle: -30, width: 10 },
      camera: { target: 'voie-lactee', fov: 82 },
      post: { bloom: 0.6, grain: 0.05, saturation: 1.05 },
    },
  },

  'nuit-boreale': {
    label: 'Nuit boréale',
    description: 'Aurores vertes au-dessus d’une banquise, une cabane pour l’échelle.',
    tags: ['aurore', 'arctique', 'hiver'],
    options: {
      palette: 'boreale',
      aurora: { enabled: true, intensity: 1.25, palette: 'verte', height: 0.4, curtain: 1.1 },
      landscape: { type: 'arctique', horizon: 0.72, layers: 2, haze: 0.4 },
      props: [{ type: 'cabane', x: 0.24, scale: 1.1 }],
      moon: { enabled: true, phase: 0.14, scale: 5, x: 0.78, y: 0.24 },
      stars: { density: 0.85, brightness: 0.95 },
      milkyWay: { intensity: 0.7 },
      clouds: { amount: 0.22, opacity: 0.45 },
      post: { bloom: 0.7, temperature: -6, saturation: 1.1 },
    },
  },

  'desert-namibie': {
    label: 'Désert de Namibie',
    description: 'Dunes rouges, arbre mort et Voie lactée à l’horizontale.',
    tags: ['désert', 'dunes', 'chaud'],
    options: {
      palette: 'saharienne',
      landscape: { type: 'dunes', horizon: 0.76, layers: 3, haze: 0.28 },
      props: [{ type: 'arbre', x: 0.2, scale: 1.35 }],
      moon: { enabled: false },
      stars: { density: 1.15 },
      milkyWay: { intensity: 1.25, align: 'horizontale', width: 11, core: 1.1 },
      camera: { target: 'voie-lactee', fov: 88 },
      post: { temperature: 8, bloom: 0.55, grain: 0.06 },
    },
  },

  'pleine-lune-ocean': {
    label: 'Pleine lune sur l’océan',
    description: 'Un phare, une mer d’argent et la lune qui trace son chemin.',
    tags: ['lune', 'océan', 'phare'],
    options: {
      palette: 'bleu-nuit',
      landscape: { type: 'ocean', horizon: 0.62, water: true, reflection: 0.95, ripple: 1.1 },
      moon: { enabled: true, phase: 0.5, scale: 9, x: 0.68, y: 0.24, glow: 1.3, halo: 0.9 },
      props: [{ type: 'phare', x: 0.14, scale: 1.25 }],
      stars: { density: 0.55, brightness: 0.8 },
      milkyWay: { intensity: 0.35 },
      clouds: { amount: 0.12, opacity: 0.35 },
      post: { bloom: 0.9, exposure: 1.1, temperature: -4 },
    },
  },

  'croissant-dunes': {
    label: 'Croissant sur les dunes',
    description: 'Fin croissant, feu de camp et silence saharien.',
    tags: ['lune', 'dunes', 'feu'],
    options: {
      palette: 'crepuscule',
      landscape: { type: 'dunes', horizon: 0.8, layers: 2, haze: 0.35 },
      moon: { enabled: true, phase: 0.18, scale: 8, x: 0.7, y: 0.3, earthshine: 0.12 },
      props: [{ type: 'feu', x: 0.32, scale: 1.15 }],
      stars: { density: 0.9 },
      milkyWay: { intensity: 0.65, align: 'horizontale' },
      sky: { glow: 1.2 },
      post: { temperature: 10, bloom: 0.6 },
    },
  },

  'hiver-orion': {
    label: 'Hiver, Orion',
    description: 'Orion au-dessus d’une forêt enneigée, air glacé et étoiles nettes.',
    tags: ['hiver', 'constellations', 'forêt'],
    options: {
      palette: 'glaciaire',
      landscape: { type: 'foret', horizon: 0.8, layers: 2, color: '#05070d', snow: 1 },
      camera: { target: 'orion', fov: 72 },
      constellations: {
        show: ['orion', 'taureau', 'gemeaux', 'grand-chien', 'petit-chien'],
        lines: 0.45,
        labels: 0.7,
        starLabels: 0.25,
      },
      props: [{ type: 'cabane', x: 0.8, scale: 1.0 }],
      moon: { enabled: false },
      stars: { density: 1.15, brightness: 1.05, spikes: 0.8 },
      milkyWay: { intensity: 0.5, align: 'aucune' },
      post: { temperature: -8, contrast: 1.08 },
    },
  },

  observatoire: {
    label: 'Observatoire',
    description: 'Un dôme blanc sous la Voie lactée, télescope et astronome.',
    tags: ['observatoire', 'science', 'montagnes'],
    options: {
      palette: 'nuit-profonde',
      landscape: { type: 'montagnes', horizon: 0.76, layers: 3, haze: 0.3 },
      props: [
        { type: 'observatoire', x: 0.72, scale: 1.25 },
        { type: 'telescope', x: 0.26, scale: 1.1 },
      ],
      moon: { enabled: false },
      stars: { density: 1.1 },
      milkyWay: { intensity: 1.15, align: 'diagonale', angle: 24 },
      post: { bloom: 0.55, grain: 0.045 },
    },
  },

  'cabane-lac': {
    label: 'Cabane au bord du lac',
    description: 'Fenêtres chaudes, eau noire et reflets de la Voie lactée.',
    tags: ['cabane', 'lac', 'chaleureux'],
    options: {
      palette: 'bleu-nuit',
      landscape: { type: 'lac', horizon: 0.7, water: true, reflection: 0.85, ripple: 0.9 },
      props: [{ type: 'cabane', x: 0.3, scale: 1.15 }],
      moon: { enabled: true, phase: 0.26, scale: 6, x: 0.78, y: 0.22 },
      stars: { density: 1.0 },
      milkyWay: { intensity: 0.95, align: 'diagonale', angle: -22 },
      post: { bloom: 0.65, temperature: 3, grain: 0.05 },
    },
  },

  perseides: {
    label: 'Nuit des Perséides',
    description: 'Pluie d’étoiles filantes au-dessus des collines, tente et feu.',
    tags: ['météores', 'été', 'tente'],
    options: {
      palette: 'nuit-profonde',
      landscape: { type: 'collines', horizon: 0.82, layers: 2, haze: 0.25 },
      props: [
        { type: 'tente', x: 0.24, scale: 1.1 },
        { type: 'feu', x: 0.34, scale: 0.9 },
      ],
      meteors: { count: 16, shower: 'perseides', intensity: 1.2 },
      moon: { enabled: false },
      stars: { density: 1.15 },
      milkyWay: { intensity: 1.05, align: 'diagonale', angle: -40 },
      post: { bloom: 0.6 },
    },
  },

  'ville-nuit': {
    label: 'Ville la nuit',
    description: 'Skyline, fenêtres allumées et dôme de pollution lumineuse.',
    tags: ['ville', 'urbain', 'pollution'],
    options: {
      palette: 'magnetique',
      landscape: { type: 'ville', horizon: 0.68, layers: 2, haze: 0.5, water: true, reflection: 0.6, ripple: 1.8 },
      sky: { lightPollution: 0.9, lightPollutionX: 0.5, glow: 1.1 },
      stars: { density: 0.32, brightness: 0.75 },
      milkyWay: { intensity: 0.12 },
      moon: { enabled: false },
      post: { grain: 0.08, temperature: 5, bloom: 0.7 },
    },
  },

  'savane-australe': {
    label: 'Savane australe',
    description: 'Acacias, Croix du Sud et Voie lactée du sud.',
    tags: ['savane', 'austral', 'constellations'],
    options: {
      palette: 'saharienne',
      landscape: { type: 'savane', horizon: 0.78, layers: 2, haze: 0.3 },
      camera: { target: 'croix-du-sud', fov: 78 },
      constellations: {
        show: ['croix-du-sud', 'centaure', 'carine'],
        lines: 0.4,
        labels: 0.65,
      },
      moon: { enabled: false },
      stars: { density: 1.1 },
      milkyWay: { intensity: 1.15, align: 'diagonale', angle: 32 },
      post: { temperature: 7, bloom: 0.5 },
    },
  },

  arctique: {
    label: 'Arctique',
    description: 'Banquise, aurores cyan et lune froide.',
    tags: ['arctique', 'aurore', 'lune'],
    options: {
      palette: 'glaciaire',
      landscape: { type: 'arctique', horizon: 0.7, layers: 2, haze: 0.45 },
      aurora: { enabled: true, intensity: 1.4, palette: 'cyan', height: 0.45, curtain: 1.2 },
      moon: { enabled: true, phase: 0.58, scale: 5.5, x: 0.24, y: 0.2 },
      stars: { density: 0.9 },
      milkyWay: { intensity: 0.55 },
      clouds: { amount: 0.18, opacity: 0.35 },
      post: { temperature: -10, bloom: 0.75, saturation: 1.1 },
    },
  },

  ruines: {
    label: 'Ruines sous les étoiles',
    description: 'Colonnes antiques et Voie lactée verticale.',
    tags: ['ruines', 'histoire', 'verticale'],
    options: {
      palette: 'indigo',
      landscape: { type: 'ruines', horizon: 0.74, layers: 2, haze: 0.35 },
      props: [{ type: 'personnage', x: 0.56, scale: 0.8 }],
      moon: { enabled: false },
      stars: { density: 1.1 },
      milkyWay: { intensity: 1.25, align: 'verticale', width: 9 },
      camera: { target: 'voie-lactee', fov: 80 },
      post: { bloom: 0.55, temperature: 2 },
    },
  },

  'science-fiction': {
    label: 'Science-fiction',
    description: 'Géante gazeuse, anneaux, canyon alien et ciel magenta.',
    tags: ['science-fiction', 'planète', 'spectaculaire'],
    options: {
      palette: 'cyberpunk',
      landscape: { type: 'canyon', horizon: 0.72, layers: 3, haze: 0.4 },
      planets: {
        show: 'aucune',
        giant: {
          enabled: true,
          x: 0.68,
          y: 0.3,
          radius: 0.17,
          color1: '#c98a5a',
          color2: '#f0d8a8',
          bands: 1.2,
          rings: true,
          ringColor: '#d8c0a0',
          moons: 2,
        },
      },
      stars: { density: 0.75, brightness: 0.9 },
      milkyWay: { intensity: 0.35, palette: 'rose' },
      aurora: { enabled: true, intensity: 0.35, palette: 'violette', height: 0.25 },
      props: [{ type: 'observatoire', x: 0.18, scale: 1.1 }],
      post: { chromatic: 0.4, bloom: 0.7, saturation: 1.15 },
    },
  },

  minimaliste: {
    label: 'Minimaliste',
    description: 'Un dégradé, quelques étoiles, beaucoup de silence.',
    tags: ['minimal', 'ciel', 'épuré'],
    options: {
      palette: 'encre',
      landscape: { type: 'none' },
      stars: { density: 0.45, brightness: 0.9, spikes: 0.3 },
      milkyWay: { intensity: 0.22, align: 'horizontale' },
      moon: { enabled: false },
      post: { grain: 0.02, vignette: 0.2, contrast: 1.02 },
    },
  },

  'panorama-alpes': {
    label: 'Panorama des Alpes',
    description: 'Format 21:9, crêtes acérées et Voie lactée verticale.',
    tags: ['panorama', 'alpes', 'montagnes'],
    options: {
      aspect: '21:9',
      resolution: '2k',
      palette: 'nuit-profonde',
      landscape: { type: 'alpes', horizon: 0.72, layers: 4, haze: 0.3 },
      props: [{ type: 'tente', x: 0.12, scale: 1.0 }],
      moon: { enabled: false },
      stars: { density: 1.15 },
      milkyWay: { intensity: 1.2, align: 'verticale', width: 10 },
      camera: { target: 'voie-lactee', fov: 95 },
      post: { bloom: 0.55, grain: 0.045 },
    },
  },

  'foret-lucioles': {
    label: 'Forêt aux lucioles',
    description: 'Nuit noire, lucioles et cabane au fond des bois.',
    tags: ['forêt', 'lucioles', 'chaleureux'],
    options: {
      palette: 'vert-aurore',
      landscape: { type: 'foret', horizon: 0.7, layers: 3, haze: 0.4 },
      props: [
        { type: 'lucioles', x: 0.5, scale: 1.5 },
        { type: 'cabane', x: 0.82, scale: 0.9 },
      ],
      moon: { enabled: false },
      stars: { density: 0.95 },
      milkyWay: { intensity: 0.85, align: 'diagonale', angle: 35 },
      clouds: { amount: 0.08, opacity: 0.3 },
      post: { bloom: 0.65, saturation: 1.1 },
    },
  },

  'aube-astronomique': {
    label: 'Aube astronomique',
    description: 'Le ciel s’éclaircit, le croissant se lève, tout est bleu.',
    tags: ['aube', 'crépuscule', 'lune'],
    options: {
      palette: 'crepuscule',
      landscape: { type: 'montagnes', horizon: 0.78, layers: 3, haze: 0.45 },
      moon: { enabled: true, phase: 0.12, scale: 6, x: 0.24, y: 0.36 },
      stars: { density: 0.55, brightness: 0.85 },
      milkyWay: { intensity: 0.3 },
      sky: { glow: 1.3, gradient: 1.1 },
      post: { temperature: 12, bloom: 0.5 },
    },
  },

  'carte-du-ciel': {
    label: 'Carte du ciel',
    description: 'Toutes les constellations, tracés et noms, comme un planétarium.',
    tags: ['carte', 'constellations', 'pédagogique'],
    options: {
      palette: 'indigo',
      landscape: { type: 'none' },
      camera: { target: 'voie-lactee', fov: 110 },
      constellations: {
        show: 'toutes',
        lines: 0.55,
        labels: 0.8,
        starLabels: 0.3,
        color: '#9ec4ff',
      },
      stars: { density: 1.2, spikes: 0.35 },
      milkyWay: { intensity: 0.9, align: 'horizontale', width: 12 },
      moon: { enabled: false },
      labels: { title: 'CARTE DU CIEL', subtitle: 'GALAXIE STUDIO' },
      post: { vignette: 0.25, grain: 0.02, bloom: 0.4 },
    },
  },

  'verticale-9-16': {
    label: 'Verticale 9:16',
    description: 'Format mobile : Voie lactée verticale, désert et cactus.',
    tags: ['vertical', 'mobile', 'désert'],
    options: {
      aspect: '9:16',
      palette: 'nuit-profonde',
      landscape: { type: 'desert', horizon: 0.82, layers: 2, haze: 0.25 },
      props: [{ type: 'cactus', x: 0.2, scale: 1.1 }],
      moon: { enabled: false },
      stars: { density: 1.1 },
      milkyWay: { intensity: 1.25, align: 'verticale', width: 9 },
      camera: { target: 'voie-lactee', fov: 85 },
      post: { bloom: 0.55, grain: 0.05 },
    },
  },

  volcan: {
    label: 'Volcan',
    description: 'Lave incandescente, panache et ciel étoilé.',
    tags: ['volcan', 'feu', 'spectaculaire'],
    options: {
      palette: 'volcanique',
      landscape: { type: 'volcan', horizon: 0.72, layers: 2, haze: 0.3 },
      props: [{ type: 'tente', x: 0.76, scale: 1.0 }],
      moon: { enabled: false },
      stars: { density: 0.95 },
      milkyWay: { intensity: 0.9, align: 'diagonale', angle: 28 },
      post: { bloom: 0.8, temperature: 10, grain: 0.06 },
    },
  },

  'phare-tempete': {
    label: 'Phare dans la tempête',
    description: 'Nuages, houle et faisceau qui balaie la nuit.',
    tags: ['phare', 'mer', 'nuages'],
    options: {
      palette: 'brume',
      landscape: { type: 'ocean', horizon: 0.6, water: true, reflection: 0.7, ripple: 1.4 },
      clouds: { amount: 0.62, opacity: 0.7, height: 0.6 },
      moon: { enabled: true, phase: 0.36, scale: 7, x: 0.76, y: 0.2 },
      props: [{ type: 'phare', x: 0.2, scale: 1.3 }],
      stars: { density: 0.4, brightness: 0.8 },
      milkyWay: { intensity: 0.2 },
      post: { temperature: -5, bloom: 0.75, grain: 0.07 },
    },
  },

  'menhirs-brume': {
    label: 'Menhirs dans la brume',
    description: 'Pierres dressées, brouillard et lune gibbeuse.',
    tags: ['menhirs', 'brume', 'mystique'],
    options: {
      palette: 'brume',
      landscape: { type: 'collines', horizon: 0.76, layers: 3, haze: 0.55 },
      props: [{ type: 'menhirs', x: 0.5, scale: 1.25 }],
      moon: { enabled: true, phase: 0.56, scale: 7, x: 0.3, y: 0.26 },
      clouds: { amount: 0.3, opacity: 0.45 },
      stars: { density: 0.7 },
      milkyWay: { intensity: 0.5 },
      post: { temperature: -3, bloom: 0.6, grain: 0.06 },
    },
  },

  affiche: {
    label: 'Affiche',
    description: 'Composition graphique, cadre et titre, façon sérigraphie.',
    tags: ['affiche', 'graphique', 'titre'],
    options: {
      style: 'affiche',
      palette: 'magnetique',
      landscape: { type: 'montagnes', horizon: 0.7, layers: 2, haze: 0.2 },
      moon: { enabled: false },
      stars: { density: 1.0, brightness: 1.05 },
      milkyWay: { intensity: 1.3, align: 'diagonale', angle: -35, width: 12 },
      post: { saturation: 1.2, contrast: 1.12, grain: 0.03, vignette: 0.2 },
      labels: {
        title: 'NUIT ÉTOILÉE',
        subtitle: 'GALAXIE STUDIO',
        position: 'bas-gauche',
        scale: 1.2,
      },
      frame: { enabled: true, width: 0.022, color: '#05030a' },
    },
  },

  argentique: {
    label: 'Argentique',
    description: 'Grain, halation et couleurs chaudes, comme une pellicule poussée.',
    tags: ['argentique', 'grain', 'rétro'],
    options: {
      style: 'argentique',
      palette: 'sepia',
      landscape: { type: 'montagnes', horizon: 0.75, layers: 3, haze: 0.35 },
      moon: { enabled: true, phase: 0.3, scale: 6, x: 0.74, y: 0.24 },
      stars: { density: 0.95 },
      milkyWay: { intensity: 0.85, align: 'diagonale', angle: 20 },
      post: {
        grain: 0.15,
        halation: 0.55,
        bloom: 0.7,
        temperature: 6,
        contrast: 1.06,
        saturation: 0.92,
      },
    },
  },

  'canyon-etoiles': {
    label: 'Canyon étoilé',
    description: 'Falaises de grès, feu de camp et Voie lactée verticale.',
    tags: ['canyon', 'feu', 'verticale'],
    options: {
      palette: 'cuivre',
      landscape: { type: 'canyon', horizon: 0.7, layers: 3, haze: 0.3 },
      props: [{ type: 'feu', x: 0.5, scale: 1.0 }],
      moon: { enabled: false },
      stars: { density: 1.1 },
      milkyWay: { intensity: 1.2, align: 'verticale', width: 9 },
      post: { temperature: 8, bloom: 0.65 },
    },
  },

  'photo-realiste': {
    label: 'Photo réaliste',
    description: 'Le ciel seul, comme une pose longue sur monture équatoriale : Voie lactée, vraies étoiles du catalogue, nébuleuses. Aucun paysage ni accessoire.',
    tags: ['photographie', 'réaliste', 'ciel-seul', 'voie-lactee', 'astrophoto'],
    options: {
      sky: {
        gradient: 1.0,
        glow: 0.48,
        airglow: 0.22,
        lightPollution: 0.03,
        lightPollutionX: 0.82,
        horizonGlow: 0.25,
      },
      stars: {
        density: 1.1,
        brightness: 0.82,
        colors: 0.68,
        spikes: 0.12,
        limitingMagnitude: 7.1,
        halo: 0.24,
      },
      milkyWay: {
        intensity: 0.78,
        palette: 'naturelle',
        width: 8.5,
        core: 0.72,
        dust: 1.15,
        structure: 1.25,
        align: 'diagonale',
        angle: -28,
        offsetY: -0.1,
        nebula: 0.7,
      },
      camera: { target: 'voie-lactee', fov: 70, roll: -2, projection: 'gnomonique' },
      constellations: { lines: 0.12, labels: 0, starLabels: 0 },
      moon: { enabled: false },
      planets: { show: 'aucune', labels: false },
      meteors: { count: 0 },
      satellites: { count: 0 },
      clouds: { amount: 0 },
      landscape: { type: 'none', horizon: 1.0, foreground: 0 },
      props: [],
      post: {
        exposure: 0.88,
        contrast: 1.03,
        saturation: 0.92,
        temperature: -2,
        tint: 0,
        bloom: 0.18,
        bloomThreshold: 0.87,
        halation: 0.08,
        grain: 0.022,
        vignette: 0.22,
        chromatic: 0.05,
        tonemap: 'aces',
        sharpen: 0.2,
        lift: 0,
        gamma: 1,
      },
    },
  },
  'photo-realiste-montagnes': {
    label: 'Photo réaliste, montagnes',
    description: 'La même nuit naturelle au-dessus d’une chaîne de montagnes : relief voilé par la distance, premier plan éclairé par le ciel, Voie lactée et vraies étoiles.',
    tags: ['photographie', 'réaliste', 'montagnes', 'paysage', 'voie-lactee'],
    options: {
      sky: {
        gradient: 1.0,
        glow: 0.48,
        airglow: 0.45,
        lightPollution: 0.03,
        lightPollutionX: 0.82,
        horizonGlow: 0.55,
      },
      stars: {
        density: 1.1,
        brightness: 0.82,
        colors: 0.68,
        spikes: 0.12,
        limitingMagnitude: 7.1,
        halo: 0.24,
      },
      milkyWay: {
        intensity: 0.78,
        palette: 'naturelle',
        width: 8.5,
        core: 0.72,
        dust: 1.15,
        structure: 1.25,
        align: 'diagonale',
        angle: -28,
        offsetY: -0.02,
        nebula: 0.7,
      },
      camera: { target: 'voie-lactee', fov: 70, roll: -2, projection: 'gnomonique' },
      constellations: { lines: 0.12, labels: 0, starLabels: 0 },
      moon: { enabled: false },
      planets: { show: 'aucune', labels: false },
      meteors: { count: 0 },
      satellites: { count: 0 },
      clouds: { amount: 0.08, opacity: 0.28, height: 0.62 },
      landscape: {
        type: 'montagnes',
        horizon: 0.88,
        layers: 3,
        haze: 0.42,
        color: '#06070b',
        detail: 1.1,
        foreground: 0.8,
      },
      props: [{ type: 'sapins', x: 0.88, scale: 0.75 }],
      post: {
        exposure: 0.88,
        contrast: 1.03,
        saturation: 0.92,
        temperature: -2,
        tint: 0,
        bloom: 0.18,
        bloomThreshold: 0.87,
        halation: 0.08,
        grain: 0.022,
        vignette: 0.22,
        chromatic: 0.05,
        tonemap: 'aces',
        sharpen: 0.2,
        lift: 0,
        gamma: 1,
      },
    },
  },
};

const PRESET_IDS = Object.keys(PRESETS);

function getPreset(id) {
  if (!id) return null;
  const key = String(id).toLowerCase();
  if (PRESETS[key]) return { id: key, ...PRESETS[key] };
  // Tolérance : accents et espaces.
  const normalized = key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return PRESETS[normalized] ? { id: normalized, ...PRESETS[normalized] } : null;
}

module.exports = { PRESETS, PRESET_IDS, getPreset };

'use strict';

/**
 * Catalogue de constellations : positions J2000 (ascension droite en heures,
 * déclinaison en degrés) et tracés traditionnels simplifiés.
 * Les magnitudes servent à dessiner les étoiles réelles avec le bon éclat.
 */

const CONSTELLATIONS = [
  {
    id: 'orion', name: 'Orion', abbr: 'Ori',
    stars: [
      ['Bételgeuse', 5.9195, 7.407, 0.42], ['Rigel', 5.2423, -8.202, 0.13],
      ['Bellatrix', 5.4189, 6.350, 1.64], ['Mintaka', 5.5334, -0.299, 2.23],
      ['Alnilam', 5.6036, -1.202, 1.69], ['Alnitak', 5.6793, -1.943, 1.77],
      ['Saiph', 5.7959, -9.670, 2.07], ['Meissa', 5.5856, 9.934, 3.39],
    ],
    lines: [[0, 2], [2, 3], [3, 4], [4, 5], [5, 0], [3, 1], [5, 6], [1, 6], [7, 0], [7, 2]],
  },
  {
    id: 'grande-ourse', name: 'Grande Ourse', abbr: 'UMa',
    stars: [
      ['Dubhe', 11.0621, 61.751, 1.79], ['Merak', 11.0307, 56.382, 2.37],
      ['Phecda', 11.8972, 53.695, 2.44], ['Megrez', 12.2571, 57.033, 3.31],
      ['Alioth', 12.9005, 55.960, 1.77], ['Mizar', 13.3987, 54.925, 2.23],
      ['Alkaid', 13.7923, 49.313, 1.86],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]],
  },
  {
    id: 'cassiopee', name: 'Cassiopée', abbr: 'Cas',
    stars: [
      ['Caph', 0.1529, 59.150, 2.28], ['Schedar', 0.6751, 56.537, 2.24],
      ['Gamma Cas', 0.9451, 60.717, 2.47], ['Ruchbah', 1.4303, 60.235, 2.68],
      ['Segin', 1.9066, 63.670, 3.35],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
  },
  {
    id: 'cygne', name: 'Cygne', abbr: 'Cyg',
    stars: [
      ['Deneb', 20.6905, 45.280, 1.25], ['Sadr', 20.3705, 40.257, 2.23],
      ['Gienah', 20.7702, 33.970, 2.48], ['Delta Cyg', 19.7496, 45.131, 2.87],
      ['Albireo', 19.5120, 27.960, 3.05],
    ],
    lines: [[0, 1], [1, 2], [1, 3], [1, 4]],
  },
  {
    id: 'lyre', name: 'Lyre', abbr: 'Lyr',
    stars: [
      ['Véga', 18.6156, 38.784, 0.03], ['Zeta Lyr', 18.7460, 37.605, 4.36],
      ['Delta Lyr', 18.9083, 36.899, 4.30], ['Sulafat', 18.9824, 32.690, 3.25],
      ['Sheliak', 18.8347, 33.363, 3.52],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]],
  },
  {
    id: 'aigle', name: 'Aigle', abbr: 'Aql',
    stars: [
      ['Altaïr', 19.8464, 8.868, 0.77], ['Tarazed', 19.7709, 10.613, 2.72],
      ['Alshain', 19.9219, 6.407, 3.71], ['Delta Aql', 19.4251, 3.115, 3.36],
      ['Zeta Aql', 19.0902, 13.863, 2.99], ['Theta Aql', 20.1884, -0.821, 3.23],
    ],
    lines: [[1, 0], [0, 2], [0, 3], [3, 4], [2, 5]],
  },
  {
    id: 'scorpion', name: 'Scorpion', abbr: 'Sco',
    stars: [
      ['Antarès', 16.4901, -26.432, 1.06], ['Graffias', 16.0906, -19.805, 2.62],
      ['Dschubba', 16.0056, -22.622, 2.29], ['Pi Sco', 15.9810, -26.114, 2.89],
      ['Epsilon Sco', 16.8361, -34.293, 2.29], ['Mu Sco', 16.8645, -38.018, 3.00],
      ['Zeta Sco', 16.9101, -42.361, 3.62], ['Eta Sco', 17.2026, -43.239, 3.33],
      ['Sargas', 17.6222, -42.998, 1.86], ['Shaula', 17.5601, -37.104, 1.62],
    ],
    lines: [[1, 2], [2, 3], [3, 0], [0, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9]],
  },
  {
    id: 'sagittaire', name: 'Sagittaire', abbr: 'Sgr',
    stars: [
      ['Kaus Borealis', 18.4662, -25.421, 2.82], ['Kaus Media', 18.3499, -29.828, 2.70],
      ['Kaus Australis', 18.4029, -34.385, 1.85], ['Alnasl', 18.0968, -30.424, 2.98],
      ['Nunki', 18.9211, -26.297, 2.05], ['Ascella', 19.0435, -29.880, 2.60],
      ['Rukbat', 19.3981, -40.616, 3.96], ['Arkab', 19.1880, -44.800, 3.96],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [0, 4], [4, 5], [5, 1], [5, 6], [6, 7]],
  },
  {
    id: 'taureau', name: 'Taureau', abbr: 'Tau',
    stars: [
      ['Aldébaran', 4.5987, 16.509, 0.87], ['Elnath', 5.4382, 28.608, 1.65],
      ['Zeta Tau', 5.6274, 21.143, 3.00], ['Theta Tau', 4.4776, 15.871, 3.40],
      ['Epsilon Tau', 4.4767, 19.180, 3.53], ['Lambda Tau', 4.0113, 12.490, 3.41],
      ['Alcyone', 3.7914, 24.105, 2.87], ['Atlas', 3.8194, 24.053, 3.62],
    ],
    lines: [[0, 1], [1, 2], [0, 2], [0, 3], [3, 4], [4, 5], [4, 6], [6, 7]],
  },
  {
    id: 'gemeaux', name: 'Gémeaux', abbr: 'Gem',
    stars: [
      ['Castor', 7.5766, 31.888, 1.58], ['Pollux', 7.7553, 28.026, 1.16],
      ['Alhena', 6.6285, 16.399, 1.93], ['Wasat', 7.3354, 21.982, 3.53],
      ['Mebsuta', 6.7323, 25.131, 3.06], ['Tejat', 6.3827, 22.514, 2.87],
      ['Propus', 6.2479, 22.507, 3.28],
    ],
    lines: [[0, 1], [0, 4], [4, 5], [5, 6], [1, 3], [3, 2]],
  },
  {
    id: 'lion', name: 'Lion', abbr: 'Leo',
    stars: [
      ['Régulus', 10.1395, 11.967, 1.36], ['Denebola', 11.8177, 14.572, 2.14],
      ['Algieba', 10.3328, 19.841, 2.01], ['Zosma', 11.2351, 20.524, 2.56],
      ['Chertan', 11.2373, 15.430, 3.33], ['Adhafera', 10.2781, 23.417, 3.43],
      ['Rasalas', 9.8790, 26.007, 3.88], ['Epsilon Leo', 9.7642, 23.774, 2.98],
    ],
    lines: [[0, 4], [4, 3], [3, 1], [3, 2], [2, 5], [5, 6], [6, 7], [7, 0]],
  },
  {
    id: 'vierge', name: 'Vierge', abbr: 'Vir',
    stars: [
      ['Spica', 13.4199, -11.161, 0.98], ['Porrima', 12.6943, -1.449, 2.74],
      ['Vindemiatrix', 13.0363, 10.959, 2.83], ['Zaniah', 12.3318, -0.666, 3.89],
      ['Heze', 13.5783, -0.596, 3.38], ['Auva', 12.9267, 3.398, 3.38],
      ['Syrma', 14.0432, -6.000, 4.07],
    ],
    lines: [[0, 4], [4, 1], [1, 3], [3, 5], [5, 2], [4, 6]],
  },
  {
    id: 'belier', name: 'Bélier', abbr: 'Ari',
    stars: [
      ['Hamal', 2.1196, 23.463, 2.00], ['Sheratan', 2.0209, 20.808, 2.64],
      ['Mesarthim', 2.0099, 19.294, 3.88], ['41 Ari', 2.8331, 27.260, 3.63],
    ],
    lines: [[0, 1], [1, 2], [0, 3]],
  },
  {
    id: 'poissons', name: 'Poissons', abbr: 'Psc',
    stars: [
      ['Alrescha', 2.0341, 2.764, 3.82], ['Eta Psc', 1.5245, 15.346, 3.62],
      ['Gamma Psc', 23.2863, 3.282, 3.70], ['Omega Psc', 23.9988, 6.863, 4.01],
      ['Iota Psc', 23.6659, 5.626, 4.13],
    ],
    lines: [[3, 4], [4, 2], [0, 1], [0, 2]],
  },
  {
    id: 'verseau', name: 'Verseau', abbr: 'Aqr',
    stars: [
      ['Sadalsuud', 21.5260, -5.571, 2.90], ['Sadalmelik', 22.0964, -0.320, 2.95],
      ['Sadachbia', 22.3609, -1.387, 3.84], ['Skat', 22.6294, -15.821, 3.27],
      ['Albali', 20.7947, -9.496, 3.77],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [0, 4]],
  },
  {
    id: 'capricorne', name: 'Capricorne', abbr: 'Cap',
    stars: [
      ['Deneb Algedi', 21.7840, -16.127, 2.85], ['Dabih', 20.3500, -14.781, 3.05],
      ['Algedi', 20.3009, -12.545, 3.58], ['Nashira', 21.6683, -16.662, 3.68],
      ['Omega Cap', 20.8587, -26.919, 4.11], ['Zeta Cap', 21.4445, -22.411, 3.74],
    ],
    lines: [[2, 1], [1, 0], [0, 3], [0, 5], [5, 4], [4, 1]],
  },
  {
    id: 'cancer', name: 'Cancer', abbr: 'Cnc',
    stars: [
      ['Acubens', 8.9747, 11.858, 4.25], ['Asellus Borealis', 8.7215, 21.469, 4.66],
      ['Asellus Australis', 8.7449, 18.154, 3.94], ['Iota Cnc', 8.7785, 28.760, 4.02],
      ['Zeta Cnc', 8.2035, 17.647, 4.67],
    ],
    lines: [[3, 1], [1, 2], [2, 0], [2, 4]],
  },
  {
    id: 'grand-chien', name: 'Grand Chien', abbr: 'CMa',
    stars: [
      ['Sirius', 6.7525, -16.716, -1.46], ['Mirzam', 6.3783, -17.956, 1.98],
      ['Wezen', 7.1399, -26.393, 1.83], ['Adhara', 6.9771, -28.972, 1.50],
      ['Aludra', 7.4015, -29.303, 2.45], ['Muliphein', 7.0628, -15.633, 4.10],
      ['Furud', 6.3385, -30.063, 3.02],
    ],
    lines: [[0, 1], [0, 5], [0, 2], [2, 3], [2, 4], [3, 6], [6, 1]],
  },
  {
    id: 'petit-chien', name: 'Petit Chien', abbr: 'CMi',
    stars: [['Procyon', 7.6550, 5.225, 0.34], ['Gomeisa', 7.4528, 8.289, 2.89]],
    lines: [[0, 1]],
  },
  {
    id: 'persee', name: 'Persée', abbr: 'Per',
    stars: [
      ['Mirfak', 3.4054, 49.861, 1.79], ['Algol', 3.1361, 40.956, 2.09],
      ['Zeta Per', 3.9021, 31.884, 2.85], ['Epsilon Per', 3.9642, 40.010, 2.90],
      ['Gamma Per', 3.0798, 53.506, 2.93], ['Delta Per', 3.7151, 47.788, 3.01],
    ],
    lines: [[4, 0], [0, 5], [5, 1], [1, 3], [3, 2], [0, 3]],
  },
  {
    id: 'andromede', name: 'Andromède', abbr: 'And',
    stars: [
      ['Alpheratz', 0.1398, 29.091, 2.06], ['Delta And', 0.6555, 30.861, 3.27],
      ['Mirach', 1.1622, 35.621, 2.05], ['Mu And', 0.9431, 38.499, 3.86],
      ['Almach', 2.0650, 42.330, 2.10],
    ],
    lines: [[0, 1], [1, 2], [2, 4], [2, 3]],
  },
  {
    id: 'pegase', name: 'Pégase', abbr: 'Peg',
    stars: [
      ['Markab', 23.0794, 15.205, 2.48], ['Scheat', 23.0629, 28.083, 2.42],
      ['Algenib', 0.2206, 15.184, 2.83], ['Enif', 21.7364, 9.875, 2.39],
      ['Homam', 22.6910, 10.831, 3.40], ['Matar', 22.7101, 30.221, 2.94],
      ['Alpheratz', 0.1398, 29.091, 2.06],
    ],
    lines: [[0, 1], [1, 6], [6, 2], [2, 0], [0, 4], [4, 3], [4, 5]],
  },
  {
    id: 'cephee', name: 'Céphée', abbr: 'Cep',
    stars: [
      ['Alderamin', 21.3097, 62.586, 2.45], ['Alfirk', 21.4776, 70.561, 3.23],
      ['Errai', 23.6558, 77.632, 3.21], ['Zeta Cep', 22.1808, 58.201, 3.35],
      ['Iota Cep', 22.8281, 66.200, 3.52],
    ],
    lines: [[0, 1], [1, 2], [2, 4], [4, 0], [0, 3]],
  },
  {
    id: 'dragon', name: 'Dragon', abbr: 'Dra',
    stars: [
      ['Eltanin', 17.9434, 51.489, 2.24], ['Rastaban', 17.5072, 52.301, 2.79],
      ['Edasich', 15.4155, 58.966, 3.29], ['Thuban', 14.0731, 64.376, 3.65],
      ['Aldhibah', 17.1464, 65.715, 3.17], ['Altais', 19.2093, 67.661, 3.07],
      ['Xi Dra', 17.8925, 56.873, 3.75],
    ],
    lines: [[0, 1], [1, 4], [4, 2], [2, 3], [4, 6], [6, 5]],
  },
  {
    id: 'couronne-boreale', name: 'Couronne boréale', abbr: 'CrB',
    stars: [
      ['Alphecca', 15.5781, 26.715, 2.23], ['Nusakan', 15.4638, 29.106, 3.68],
      ['Gamma CrB', 15.7112, 26.296, 3.84], ['Theta CrB', 15.5488, 31.359, 4.14],
      ['Epsilon CrB', 15.9599, 26.878, 4.15],
    ],
    lines: [[2, 0], [0, 1], [1, 3], [3, 4]],
  },
  {
    id: 'hercule', name: 'Hercule', abbr: 'Her',
    stars: [
      ['Kornephoros', 16.5037, 31.603, 2.78], ['Zeta Her', 16.6881, 31.603, 2.81],
      ['Pi Her', 17.2504, 36.809, 3.16], ['Eta Her', 16.7147, 38.922, 3.48],
      ['Epsilon Her', 17.0048, 30.926, 3.92], ['Delta Her', 17.2504, 24.839, 3.12],
      ['Rasalgethi', 17.2441, 14.390, 3.48],
    ],
    lines: [[0, 1], [1, 4], [4, 2], [2, 3], [3, 1], [4, 5], [5, 6]],
  },
  {
    id: 'bouvier', name: 'Bouvier', abbr: 'Boo',
    stars: [
      ['Arcturus', 14.2610, 19.182, -0.05], ['Izar', 14.7498, 27.074, 2.37],
      ['Seginus', 14.5346, 38.308, 3.03], ['Nekkar', 15.0324, 40.390, 3.49],
      ['Muphrid', 13.9114, 18.398, 2.68],
    ],
    lines: [[0, 4], [0, 1], [1, 2], [2, 3], [3, 1]],
  },
  {
    id: 'croix-du-sud', name: 'Croix du Sud', abbr: 'Cru',
    stars: [
      ['Acrux', 12.4433, -63.099, 0.77], ['Mimosa', 12.7953, -59.689, 1.25],
      ['Gacrux', 12.5194, -57.113, 1.63], ['Delta Cru', 12.2525, -58.749, 2.79],
    ],
    lines: [[0, 2], [1, 3]],
  },
  {
    id: 'centaure', name: 'Centaure', abbr: 'Cen',
    stars: [
      ['Rigil Kentaurus', 14.6601, -60.834, -0.27], ['Hadar', 14.0637, -60.373, 0.61],
      ['Menkent', 14.1114, -36.370, 2.06], ['Muhlifain', 12.6919, -48.960, 2.20],
      ['Delta Cen', 12.1392, -50.723, 2.58],
    ],
    lines: [[0, 1], [1, 3], [3, 4], [3, 2]],
  },
  {
    id: 'carine', name: 'Carène', abbr: 'Car',
    stars: [
      ['Canopus', 6.3992, -52.696, -0.72], ['Miaplacidus', 9.2200, -69.717, 1.67],
      ['Avior', 8.3752, -59.510, 1.86], ['Theta Car', 10.7159, -64.394, 2.74],
      ['Upsilon Car', 9.7850, -65.072, 2.97],
    ],
    lines: [[0, 2], [2, 1], [1, 4], [4, 3]],
  },
];

const BY_ID = new Map(CONSTELLATIONS.map((c) => [c.id, c]));

function constellationStars(c) {
  return c.stars.map(([name, raHours, dec, mag]) => ({ name, ra: raHours * 15, dec, mag }));
}

/** Centre approximatif (pour les rapports de visibilité et les libellés). */
function constellationCenter(c) {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const [, raHours, dec] of c.stars) {
    const ra = raHours * 15 * Math.PI / 180;
    const d = dec * Math.PI / 180;
    sx += Math.cos(d) * Math.cos(ra);
    sy += Math.cos(d) * Math.sin(ra);
    sz += Math.sin(d);
  }
  const ra = Math.atan2(sy, sx) * 180 / Math.PI;
  const dec = Math.atan2(sz, Math.sqrt(sx * sx + sy * sy)) * 180 / Math.PI;
  return { ra: (ra + 360) % 360, dec };
}

function getConstellation(id) {
  return BY_ID.get(String(id || '').toLowerCase()) || null;
}

/** Sélection `auto` : constellations dont le centre est le plus proche du champ. */
function selectConstellations(selection, camera) {
  if (!selection || selection === 'aucune' || selection === 'none') return [];
  if (selection === 'toutes' || selection === 'all') return CONSTELLATIONS.slice();
  if (Array.isArray(selection)) {
    return selection.map((id) => getConstellation(id)).filter(Boolean);
  }
  if (selection === 'auto') {
    const center = { ra: ((camera.ra % 360) + 360) % 360, dec: camera.dec };
    const fov = Number(camera.fov) || 80;
    return CONSTELLATIONS
      .map((c) => {
        const cc = constellationCenter(c);
        const dra = Math.abs(((cc.ra - center.ra + 540) % 360) - 180) * Math.cos(center.dec * Math.PI / 180);
        const ddec = Math.abs(cc.dec - center.dec);
        return { c, d: Math.hypot(dra, ddec) };
      })
      .filter((x) => x.d < fov * 0.62)
      .sort((a, b) => a.d - b.d)
      .slice(0, 8)
      .map((x) => x.c);
  }
  return [];
}

module.exports = {
  CONSTELLATIONS,
  constellationStars,
  constellationCenter,
  getConstellation,
  selectConstellations,
};

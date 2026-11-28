'use strict';

/**
 * Astronomie de terrain : temps sidéral, phases de la Lune, positions
 * approchées des planètes, crépuscules et fenêtres d'observation.
 *
 * Les formules sont volontairement compactes (précision de l'ordre du degré,
 * suffisante pour composer une image) et sans dépendance externe.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const J2000 = 2451545.0;
const OBLIQUITY = 23.4392911;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const norm360 = (v) => ((v % 360) + 360) % 360;

/* --------------------------------- temps --------------------------------- */

function jdFromDate(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

function dateFromJd(jd) {
  return new Date((jd - 2440587.5) * 86400000);
}

/** Temps sidéral de Greenwich, en degrés. */
function gmstDeg(jd) {
  const d = jd - J2000;
  const T = d / 36525;
  const g = 280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - (T * T * T) / 38710000;
  return norm360(g);
}

function lstDeg(jd, longitude) {
  return norm360(gmstDeg(jd) + longitude);
}

/**
 * Convertit ascension droite / déclinaison en hauteur / azimut.
 * Azimut mesuré depuis le nord, vers l'est.
 */
function radecToAltAz(raDeg, decDeg, latDeg, lst) {
  const H = (lst - raDeg) * DEG;
  const dec = decDeg * DEG;
  const lat = latDeg * DEG;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(H);
  const alt = Math.asin(clamp(sinAlt, -1, 1)) * RAD;
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(H),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H),
  ) * RAD;
  return { alt, az: norm360(az) };
}

function eclipticToEquatorial(lonDeg, latDeg, jd) {
  const T = (jd - J2000) / 36525;
  const eps = (OBLIQUITY - 0.0130042 * T) * DEG;
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const x = Math.cos(lat) * Math.cos(lon);
  const y = Math.cos(lat) * Math.sin(lon) * Math.cos(eps) - Math.sin(lat) * Math.sin(eps);
  const z = Math.cos(lat) * Math.sin(lon) * Math.sin(eps) + Math.sin(lat) * Math.cos(eps);
  return {
    ra: norm360(Math.atan2(y, x) * RAD),
    dec: Math.asin(clamp(z, -1, 1)) * RAD,
  };
}

/* --------------------------------- Soleil -------------------------------- */

function sunPosition(jd) {
  const T = (jd - J2000) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M)
    + (0.019993 - 0.000101 * T) * Math.sin(2 * M)
    + 0.000289 * Math.sin(3 * M);
  const trueLon = L0 + C;
  const omega = (125.04 - 1934.136 * T) * DEG;
  const lon = trueLon - 0.00569 - 0.00478 * Math.sin(omega);
  const eq = eclipticToEquatorial(lon, 0, jd);
  return { lon: norm360(lon), ra: eq.ra, dec: eq.dec };
}

/* ---------------------------------- Lune --------------------------------- */

function moonPosition(jd) {
  const T = (jd - J2000) / 36525;
  const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T
    + (T * T * T) / 538841 - (T * T * T * T) / 65194000;
  const D = (297.8501921 + 445267.1114034 * T - 0.0018819 * T * T
    + (T * T * T) / 545868 - (T * T * T * T) / 113065000) * DEG;
  const M = (357.5291092 + 35999.0502909 * T - 0.0001536 * T * T
    + (T * T * T) / 24490000) * DEG;
  const Mp = (134.9633964 + 477198.8675055 * T + 0.0087414 * T * T
    + (T * T * T) / 69699 - (T * T * T * T) / 14712000) * DEG;
  const F = (93.2720950 + 483202.0175233 * T - 0.0036539 * T * T
    - (T * T * T) / 3526000 + (T * T * T * T) / 863310000) * DEG;

  const lon = Lp
    + 6.288774 * Math.sin(Mp)
    + 1.274027 * Math.sin(2 * D - Mp)
    + 0.658314 * Math.sin(2 * D)
    + 0.213618 * Math.sin(2 * Mp)
    - 0.185116 * Math.sin(M)
    - 0.114332 * Math.sin(2 * F)
    + 0.058793 * Math.sin(2 * D - 2 * Mp)
    + 0.057066 * Math.sin(2 * D - M - Mp)
    + 0.053322 * Math.sin(2 * D + Mp)
    + 0.045758 * Math.sin(2 * D - M)
    - 0.040923 * Math.sin(M - Mp)
    - 0.034720 * Math.sin(D)
    - 0.030383 * Math.sin(M + Mp)
    + 0.015327 * Math.sin(2 * D - 2 * F)
    - 0.012528 * Math.sin(Mp + 2 * F)
    + 0.010980 * Math.sin(Mp - 2 * F);

  const lat = 5.128122 * Math.sin(F)
    + 0.280602 * Math.sin(Mp + F)
    + 0.277693 * Math.sin(Mp - F)
    + 0.173237 * Math.sin(2 * D - F)
    + 0.055413 * Math.sin(2 * D - Mp + F)
    + 0.046271 * Math.sin(2 * D - Mp - F)
    + 0.032573 * Math.sin(2 * D + F)
    + 0.017198 * Math.sin(2 * Mp + F)
    + 0.009266 * Math.sin(2 * D + Mp - F)
    + 0.008822 * Math.sin(2 * Mp - F);

  const distance = 385000.56
    - 20905.355 * Math.cos(Mp)
    - 3699.111 * Math.cos(2 * D - Mp)
    - 2955.968 * Math.cos(2 * D)
    - 569.925 * Math.cos(2 * Mp)
    + 48.888 * Math.cos(M)
    - 3.149 * Math.cos(2 * F)
    + 246.158 * Math.cos(2 * D - 2 * Mp);

  const eq = eclipticToEquatorial(lon, lat, jd);
  return {
    lon: norm360(lon),
    lat,
    ra: eq.ra,
    dec: eq.dec,
    distanceKm: distance,
  };
}

const PHASE_NAMES = [
  'Nouvelle lune',
  'Premier croissant',
  'Premier quartier',
  'Gibbeuse croissante',
  'Pleine lune',
  'Gibbeuse décroissante',
  'Dernier quartier',
  'Dernier croissant',
];

function phaseName(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.02 || p > 0.98) return PHASE_NAMES[0];
  if (p < 0.23) return PHASE_NAMES[1];
  if (p < 0.27) return PHASE_NAMES[2];
  if (p < 0.48) return PHASE_NAMES[3];
  if (p < 0.52) return PHASE_NAMES[4];
  if (p < 0.73) return PHASE_NAMES[5];
  if (p < 0.77) return PHASE_NAMES[6];
  return PHASE_NAMES[7];
}

/** Phase 0 = nouvelle lune, 0.5 = pleine lune, 1 = nouvelle lune suivante. */
function moonPhase(jd) {
  const sun = sunPosition(jd);
  const moon = moonPosition(jd);
  const elongation = norm360(moon.lon - sun.lon);
  const phase = elongation / 360;
  const illumination = (1 - Math.cos(elongation * DEG)) / 2;
  const waxing = elongation < 180;
  const ageDays = phase * 29.530588853;
  return {
    phase,
    illumination,
    ageDays,
    waxing,
    elongation,
    name: phaseName(phase),
    distanceKm: moon.distanceKm,
    ra: moon.ra,
    dec: moon.dec,
    sunLon: sun.lon,
    moonLon: moon.lon,
  };
}

/* -------------------------------- Planètes ------------------------------- */

// Éléments orbitaux approchés (J2000) + vitesses séculaires, d'après JPL.
const PLANET_ELEMENTS = {
  mercure: {
    a: [0.38709927, 0.00000037], e: [0.20563593, 0.00001906], i: [7.00497902, -0.00594749],
    L: [252.25032350, 149472.67411175], peri: [77.45779628, 0.16047689], node: [48.33076593, -0.12534081],
  },
  venus: {
    a: [0.72333566, 0.00000390], e: [0.00677672, -0.00004107], i: [3.39467605, -0.00078890],
    L: [181.97909950, 58517.81538729], peri: [131.60246718, 0.00268329], node: [76.67984255, -0.27769418],
  },
  earth: {
    a: [1.00000261, 0.00000562], e: [0.01671123, -0.00004392], i: [-0.00001531, -0.01294668],
    L: [100.46457166, 35999.37244981], peri: [102.93768193, 0.32327364], node: [0.0, 0.0],
  },
  mars: {
    a: [1.52371034, 0.00001847], e: [0.09339410, 0.00007882], i: [1.84969142, -0.00813131],
    L: [-4.55343205, 19140.30268499], peri: [-23.94362959, 0.44441088], node: [49.55953891, -0.29257343],
  },
  jupiter: {
    a: [5.20288700, -0.00011607], e: [0.04838624, -0.00013253], i: [1.30439695, -0.00183714],
    L: [34.39644051, 3034.74612775], peri: [14.72847983, 0.21252668], node: [100.47390909, 0.20469106],
  },
  saturne: {
    a: [9.53667594, -0.00125060], e: [0.05386179, -0.00050991], i: [2.48599187, 0.00193609],
    L: [49.95424423, 1222.49362201], peri: [92.59887831, -0.41897216], node: [113.66242448, -0.28867794],
  },
  uranus: {
    a: [19.18916464, -0.00196176], e: [0.04725744, -0.00004397], i: [0.77263783, -0.00242939],
    L: [313.23810451, 428.48202785], peri: [170.95427630, 0.40805281], node: [74.01692503, 0.04240589],
  },
  neptune: {
    a: [30.06992276, 0.00026291], e: [0.00859048, 0.00005105], i: [1.77004347, 0.00035372],
    L: [-55.12002969, 218.45945325], peri: [44.96476227, -0.32241464], node: [131.78422574, -0.00508664],
  },
};

const PLANET_NAMES = {
  mercure: 'Mercure', venus: 'Vénus', mars: 'Mars', jupiter: 'Jupiter',
  saturne: 'Saturne', uranus: 'Uranus', neptune: 'Neptune',
};

const PLANET_COLORS = {
  mercure: '#d8c8b0', venus: '#fff4d8', mars: '#ff8a5a',
  jupiter: '#ffe8c0', saturne: '#ffe0a0', uranus: '#b8f0ff', neptune: '#8aa8ff',
};

function heliocentric(name, jd) {
  const el = PLANET_ELEMENTS[name];
  const T = (jd - J2000) / 36525;
  const a = el.a[0] + el.a[1] * T;
  const e = el.e[0] + el.e[1] * T;
  const inc = (el.i[0] + el.i[1] * T) * DEG;
  const L = el.L[0] + el.L[1] * T;
  const peri = el.peri[0] + el.peri[1] * T;
  const node = el.node[0] + el.node[1] * T;
  const w = (peri - node) * DEG;
  const O = node * DEG;

  let M = norm360(L - peri);
  if (M > 180) M -= 360;
  M *= DEG;
  let E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
  for (let k = 0; k < 6; k++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  const xp = a * (Math.cos(E) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E);

  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const cO = Math.cos(O);
  const sO = Math.sin(O);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);

  const x = (cw * cO - sw * sO * ci) * xp + (-sw * cO - cw * sO * ci) * yp;
  const y = (cw * sO + sw * cO * ci) * xp + (-sw * sO + cw * cO * ci) * yp;
  const z = (sw * si) * xp + (cw * si) * yp;
  return { x, y, z, r: Math.sqrt(x * x + y * y + z * z), lon: norm360(Math.atan2(y, x) * RAD), lat: Math.asin(z / Math.sqrt(x * x + y * y + z * z)) * RAD };
}

function planetMagnitude(name, r, R, phaseAngle) {
  const base = 5 * Math.log10(Math.max(1e-6, r * R));
  switch (name) {
    case 'mercure':
      return -0.42 + base + 0.0380 * phaseAngle - 0.000273 * phaseAngle * phaseAngle + 0.000002 * phaseAngle ** 3;
    case 'venus':
      return -4.40 + base + 0.0009 * phaseAngle + 0.000239 * phaseAngle * phaseAngle - 0.00000065 * phaseAngle ** 3;
    case 'mars':
      return -1.52 + base + 0.016 * phaseAngle;
    case 'jupiter':
      return -9.40 + base + 0.005 * phaseAngle;
    case 'saturne':
      return -8.88 + base + 0.044 * phaseAngle;
    case 'uranus':
      return -7.19 + base;
    case 'neptune':
      return -6.87 + base;
    default:
      return base;
  }
}

function planetPositions(jd) {
  const earth = heliocentric('earth', jd);
  const out = [];
  for (const name of Object.keys(PLANET_ELEMENTS)) {
    if (name === 'earth') continue;
    const p = heliocentric(name, jd);
    const gx = p.x - earth.x;
    const gy = p.y - earth.y;
    const gz = p.z - earth.z;
    const R = Math.sqrt(gx * gx + gy * gy + gz * gz);
    const lon = norm360(Math.atan2(gy, gx) * RAD);
    const lat = Math.asin(gz / R) * RAD;
    const eq = eclipticToEquatorial(lon, lat, jd);
    const cosPhase = (p.r * p.r + R * R - earth.r * earth.r) / (2 * p.r * R);
    const phaseAngle = Math.acos(clamp(cosPhase, -1, 1)) * RAD;
    out.push({
      name,
      label: PLANET_NAMES[name],
      color: PLANET_COLORS[name],
      ra: eq.ra,
      dec: eq.dec,
      distanceAU: R,
      heliocentricAU: p.r,
      phaseAngle,
      magnitude: planetMagnitude(name, p.r, R, phaseAngle),
      elongation: norm360(lon - sunPosition(jd).lon),
    });
  }
  return out.sort((a, b) => a.magnitude - b.magnitude);
}

/* ------------------------------ observation ------------------------------ */

const BORTLE = [
  null,
  { label: 'Bortle 1 — ciel vierge', limitingMagnitude: 7.8, description: 'Voie lactée structurée, zodiacale évidente, aucune pollution lumineuse.' },
  { label: 'Bortle 2 — ciel vraiment noir', limitingMagnitude: 7.3, description: 'Voie lactée très riche, lueur zodiacale visible.' },
  { label: 'Bortle 3 — ciel rural', limitingMagnitude: 6.8, description: 'Voie lactée bien contrastée, pollution lumineuse discrète à l’horizon.' },
  { label: 'Bortle 4 — transition rural/périurbain', limitingMagnitude: 6.3, description: 'Voie lactée visible mais moins détaillée, dôme de lumière au loin.' },
  { label: 'Bortle 5 — ciel périurbain', limitingMagnitude: 5.8, description: 'Voie lactée faible, ciel grisâtre près de l’horizon.' },
  { label: 'Bortle 6 — ciel urbain clair', limitingMagnitude: 5.3, description: 'Voie lactée à peine perceptible, fond de ciel lumineux.' },
  { label: 'Bortle 7 — ciel urbain', limitingMagnitude: 4.8, description: 'Voie lactée invisible, halo urbain marqué.' },
  { label: 'Bortle 8 — ville', limitingMagnitude: 4.3, description: 'Quelques dizaines d’étoiles, ciel orange/gris.' },
  { label: 'Bortle 9 — centre-ville', limitingMagnitude: 3.8, description: 'Ciel très lumineux, étoiles brillantes seulement.' },
];

function bortleInfo(value) {
  const n = clamp(Math.round(Number(value) || 2), 1, 9);
  return { value: n, ...BORTLE[n] };
}

/** Parse une date ISO ou locale ; `tzOffset` en heures (ex. 2 pour Paris l'été). */
function parseDateInput(value, tzOffset = 0) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (value === null || value === undefined || value === '') return new Date();
  const str = String(value).trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(str);
  if (hasZone) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const utc = Date.UTC(
      Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0),
    );
    return new Date(utc - (Number(tzOffset) || 0) * 3600000);
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function formatLocal(date, tzOffset) {
  return new Date(date.getTime() + (Number(tzOffset) || 0) * 3600000)
    .toISOString().slice(0, 16).replace('T', ' ');
}

function formatClock(date, tzOffset) {
  return new Date(date.getTime() + (Number(tzOffset) || 0) * 3600000)
    .toISOString().slice(11, 16);
}

/** Fenêtres de nuit : coucher, crépuscules, nuit astronomique, lever. */
function nightInfo(date, latitude, longitude, tzOffset = 0) {
  const localNoon = new Date(date.getTime() - (date.getTime() % 86400000));
  // On part de midi local pour couvrir toute la nuit suivante.
  const start = new Date(
    Date.UTC(
      date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),
      12 - (Number(tzOffset) || 0), 0, 0,
    ),
  );
  const stepMs = 5 * 60000;
  const samples = [];
  for (let t = start.getTime(); t <= start.getTime() + 24 * 3600000; t += stepMs) {
    const d = new Date(t);
    const jd = jdFromDate(d);
    const sun = sunPosition(jd);
    const lst = lstDeg(jd, longitude);
    const alt = radecToAltAz(sun.ra, sun.dec, latitude, lst).alt;
    samples.push({ date: d, alt });
  }

  const crossing = (threshold, rising) => {
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1].alt - threshold;
      const b = samples[i].alt - threshold;
      if (rising ? a <= 0 && b > 0 : a >= 0 && b < 0) {
        const f = Math.abs(a) / (Math.abs(a) + Math.abs(b) || 1);
        return new Date(samples[i - 1].date.getTime() + f * stepMs);
      }
    }
    return null;
  };

  const result = {
    sunset: crossing(0, false),
    sunrise: crossing(0, true),
    civilDusk: crossing(-6, false),
    civilDawn: crossing(-6, true),
    nauticalDusk: crossing(-12, false),
    nauticalDawn: crossing(-12, true),
    astroDusk: crossing(-18, false),
    astroDawn: crossing(-18, true),
  };

  const fmt = (d) => (d ? formatClock(d, tzOffset) : null);
  const iso = (d) => (d ? d.toISOString() : null);
  return {
    date: formatLocal(date, tzOffset),
    timezone: Number(tzOffset) || 0,
    latitude,
    longitude,
    sunset: fmt(result.sunset),
    sunrise: fmt(result.sunrise),
    civilDusk: fmt(result.civilDusk),
    civilDawn: fmt(result.civilDawn),
    nauticalDusk: fmt(result.nauticalDusk),
    nauticalDawn: fmt(result.nauticalDawn),
    astroDusk: fmt(result.astroDusk),
    astroDawn: fmt(result.astroDawn),
    raw: {
      sunset: iso(result.sunset), sunrise: iso(result.sunrise),
      astroDusk: iso(result.astroDusk), astroDawn: iso(result.astroDawn),
    },
  };
}

const GALACTIC_CENTER = { ra: 266.4168, dec: -29.0078 };

function galacticCenterAltAz(date, latitude, longitude) {
  const jd = jdFromDate(date);
  return radecToAltAz(GALACTIC_CENTER.ra, GALACTIC_CENTER.dec, latitude, lstDeg(jd, longitude));
}

/** Meilleur moment de la nuit pour le cœur de la Voie lactée. */
function bestMilkyWayTime(date, latitude, longitude, tzOffset = 0) {
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12 - (Number(tzOffset) || 0), 0, 0),
  );
  let best = null;
  for (let i = 0; i <= 24 * 12; i++) {
    const d = new Date(start.getTime() + i * 5 * 60000);
    const jd = jdFromDate(d);
    const sunAlt = radecToAltAz(sunPosition(jd).ra, sunPosition(jd).dec, latitude, lstDeg(jd, longitude)).alt;
    if (sunAlt > -12) continue;
    const gc = galacticCenterAltAz(d, latitude, longitude);
    if (gc.alt <= 0) continue;
    if (!best || gc.alt > best.altitude) {
      const phase = moonPhase(jd);
      const moon = radecToAltAz(phase.ra, phase.dec, latitude, lstDeg(jd, longitude));
      best = {
        time: formatLocal(d, tzOffset),
        iso: d.toISOString(),
        altitude: Math.round(gc.alt * 10) / 10,
        azimuth: Math.round(gc.az * 10) / 10,
        moonAltitude: Math.round(moon.alt * 10) / 10,
        moonIllumination: Math.round(phase.illumination * 100),
        moonPhase: phase.name,
        sunAltitude: Math.round(sunAlt * 10) / 10,
      };
    }
  }
  return best;
}

/** Règle des 500 secondes, exposition max sans filé d'étoiles. */
function exposureTips(focalLength = 24, cropFactor = 1, aperture = 2.8, iso = 3200) {
  const focal = Math.max(5, Number(focalLength) || 24);
  const crop = Math.max(0.5, Number(cropFactor) || 1);
  const rule500 = 500 / (focal * crop);
  const rule400 = 400 / (focal * crop);
  return {
    focalLength: focal,
    cropFactor: crop,
    aperture,
    iso,
    maxExposureSeconds: Math.round(rule500 * 10) / 10,
    conservativeExposureSeconds: Math.round(rule400 * 10) / 10,
    advice: `À ${focal} mm (crop ${crop}), visez ${Math.round(rule500)} s maximum, ${Math.round(rule400)} s pour des étoiles bien ponctuelles.`,
  };
}

function visibilityReport(date, latitude, longitude, tzOffset = 0, constellations = []) {
  const jd = jdFromDate(date);
  const lst = lstDeg(jd, longitude);
  const sun = sunPosition(jd);
  const sunAlt = radecToAltAz(sun.ra, sun.dec, latitude, lst).alt;
  const phase = moonPhase(jd);
  const moonAlt = radecToAltAz(phase.ra, phase.dec, latitude, lst);
  const planets = planetPositions(jd).map((p) => {
    const aa = radecToAltAz(p.ra, p.dec, latitude, lst);
    return {
      name: p.label,
      magnitude: Math.round(p.magnitude * 10) / 10,
      altitude: Math.round(aa.alt * 10) / 10,
      azimuth: Math.round(aa.az * 10) / 10,
      visible: aa.alt > 5,
      elongation: Math.round(p.elongation * 10) / 10,
    };
  });
  const gc = galacticCenterAltAz(date, latitude, longitude);

  return {
    date: formatLocal(date, tzOffset),
    sunAltitude: Math.round(sunAlt * 10) / 10,
    twilight: sunAlt > -0.833 ? 'jour' : sunAlt > -6 ? 'crépuscule civil'
      : sunAlt > -12 ? 'crépuscule nautique' : sunAlt > -18 ? 'crépuscule astronomique' : 'nuit noire',
    moon: {
      phase: Math.round(phase.phase * 1000) / 1000,
      name: phase.name,
      illumination: Math.round(phase.illumination * 1000) / 1000,
      ageDays: Math.round(phase.ageDays * 10) / 10,
      waxing: phase.waxing,
      altitude: Math.round(moonAlt.alt * 10) / 10,
      azimuth: Math.round(moonAlt.az * 10) / 10,
      aboveHorizon: moonAlt.alt > 0,
    },
    milkyWayCore: {
      altitude: Math.round(gc.alt * 10) / 10,
      azimuth: Math.round(gc.az * 10) / 10,
      visible: gc.alt > 5,
    },
    planets,
    constellations: constellations.map((c) => {
      const aa = radecToAltAz(c.ra, c.dec, latitude, lst);
      return { name: c.name, altitude: Math.round(aa.alt * 10) / 10, azimuth: Math.round(aa.az * 10) / 10, visible: aa.alt > 5 };
    }),
    night: nightInfo(date, latitude, longitude, tzOffset),
    bestMilkyWay: bestMilkyWayTime(date, latitude, longitude, tzOffset),
  };
}

module.exports = {
  DEG,
  RAD,
  J2000,
  jdFromDate,
  dateFromJd,
  gmstDeg,
  lstDeg,
  radecToAltAz,
  eclipticToEquatorial,
  sunPosition,
  moonPosition,
  moonPhase,
  phaseName,
  planetPositions,
  bortleInfo,
  parseDateInput,
  formatLocal,
  formatClock,
  nightInfo,
  galacticCenterAltAz,
  bestMilkyWayTime,
  exposureTips,
  visibilityReport,
  GALACTIC_CENTER,
  PLANET_NAMES,
  PLANET_COLORS,
};

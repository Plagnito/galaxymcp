'use strict';

/**
 * Ciel nocturne : caméra céleste, fond (dégradé, Voie lactée, aurores,
 * nuages), étoiles, Lune, planètes, constellations, météores et satellites.
 *
 * Le fond est calculé en basse résolution puis agrandi : la Voie lactée est
 * un objet très doux, alors que les étoiles et la Lune sont dessinées à la
 * résolution finale pour rester nettes.
 */

const {
  DEG, RAD, jdFromDate, lstDeg, moonPhase, planetPositions, radecToAltAz,
  parseDateInput,
} = require('./astronomy');
const {
  SKY_PALETTES, MILKY_WAY_PALETTES, NEBULA_PALETTES, AURORA_PALETTES,
  METEOR_SHOWERS, hexToLinear, starColor, pickSpectralType, smoothstep,
  clamp01, lerp,
} = require('./color');
const { createNoise2D, createNoise3D, fbm, ridged, smoothstep: noiseSmooth } = require('./noise');
const { makeRng, hash32 } = require('./rng');
const { createMilkyWay } = require('./milkyway');
// Yale Bright Star Catalogue : les 9 096 étoiles visibles à l’œil nu, à leur
// vraie position, avec magnitude et température (voir src/data/bsc5.json).
const BSC = require('./data/bsc5.json').stars;
// Au-delà de cette magnitude, le catalogue s’arrête : les étoiles plus
// faibles sont tirées au hasard, en suivant la densité de la Voie lactée.
const BSC_LIMIT = 6.5;
const {
  CONSTELLATIONS, constellationStars, constellationCenter, getConstellation,
  selectConstellations,
} = require('./constellations');
const {
  addGlow, addSegment, fillCircle, mixPixel, addPixel, sampleBilinearRGB,
  clamp01: c01,
} = require('./raster');

/* ------------------------------ vecteurs 3D ------------------------------ */

const v3 = (x, y, z) => [x, y, z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const subv = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mulv = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const normv = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Vecteur équatorial (x vers RA=0, y vers RA=6h, z vers le pôle nord). */
function eqVec(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const cd = Math.cos(dec);
  return [cd * Math.cos(ra), cd * Math.sin(ra), Math.sin(dec)];
}

// Repère galactique J2000 (lignes de la matrice de transformation standard).
const GAL_X = [-0.0548755604, -0.8734370902, -0.4838350155];
const GAL_Y = [0.4941094279, -0.4448296300, 0.7469822445];
const GAL_Z = [-0.8676661490, -0.1980763734, 0.4559837762];

const TARGET_COORDS = {
  'voie-lactee': { ra: 266.4, dec: -20.0 },
  orion: { ra: 83.0, dec: 2.0 },
  scorpion: { ra: 245.0, dec: -28.0 },
  cygne: { ra: 305.0, dec: 42.0 },
  'croix-du-sud': { ra: 187.0, dec: -60.0 },
  pleiades: { ra: 56.75, dec: 24.1 },
  andromede: { ra: 10.7, dec: 41.3 },
};

/* ------------------------------- caméra ---------------------------------- */

function buildBasis(raDeg, decDeg, rollDeg) {
  const forward = eqVec(raDeg, decDeg);
  const north = [0, 0, 1];
  // On regarde la sphère céleste de l’intérieur : nord en haut, l’est est à
  // GAUCHE. cross(nord, visée) mettait l’est à droite et dessinait toutes
  // les constellations en miroir (Bételgeuse à droite d’Orion).
  let right = normv(cross(forward, north));
  if (!Number.isFinite(right[0]) || Math.hypot(...right) < 1e-6) {
    // Aux pôles : on choisit un axe arbitraire stable.
    right = normv(cross(forward, [1, 0, 0]));
  }
  let up = normv(cross(right, forward));
  const r = (rollDeg || 0) * DEG;
  const cr = Math.cos(r);
  const sr = Math.sin(r);
  const right2 = addv(mulv(right, cr), mulv(up, sr));
  const up2 = addv(mulv(right, -sr), mulv(up, cr));
  return { forward, right: right2, up: up2 };
}

function makeProjector(camera) {
  const fovX = camera.fovX * DEG;
  const fovY = camera.fovY * DEG;
  const tanX = Math.tan(fovX / 2);
  const tanY = Math.tan(fovY / 2);
  const stereoX = Math.tan(fovX / 4);
  const stereoY = Math.tan(fovY / 4);
  const stereo = camera.projection === 'stereographique';
  const { forward, right, up } = camera.basis;

  function project(d) {
    const z = dot(d, forward);
    if (z <= 1e-5) return null;
    const x = dot(d, right);
    const y = dot(d, up);
    let nx;
    let ny;
    if (stereo) {
      const denom = 1 + z;
      nx = x / denom / stereoX;
      ny = y / denom / stereoY;
    } else {
      nx = x / z / tanX;
      ny = y / z / tanY;
    }
    return { x: nx * 0.5 + 0.5, y: 0.5 - ny * 0.5, nx, ny, z };
  }

  function unproject(nx, ny) {
    if (stereo) {
      const u = nx * stereoX;
      const v = ny * stereoY;
      const r2 = u * u + v * v;
      return normv(addv(
        addv(mulv(forward, 1 - r2), mulv(right, 2 * u)),
        mulv(up, 2 * v),
      ));
    }
    return normv(addv(
      addv(forward, mulv(right, nx * tanX)),
      mulv(up, ny * tanY),
    ));
  }

  return { project, unproject, tanX, tanY, stereoX, stereoY, stereo };
}

function resolveCamera(options, rng, moonData) {
  const aspect = options.aspectRatio || 16 / 9;
  const fov = options.camera.fov;
  let fovX;
  let fovY;
  if (aspect >= 1) {
    fovX = fov;
    fovY = 2 * Math.atan(Math.tan((fov * DEG) / 2) / aspect) * RAD;
  } else {
    fovY = fov;
    fovX = 2 * Math.atan(Math.tan((fov * DEG) / 2) * aspect) * RAD;
  }

  let ra;
  let dec;
  const target = options.camera.target || 'voie-lactee';
  if (options.camera.ra !== null && options.camera.dec !== null) {
    ra = options.camera.ra;
    dec = options.camera.dec;
  } else if (target === 'lune' && moonData) {
    ra = moonData.ra;
    dec = moonData.dec;
  } else if (TARGET_COORDS[target]) {
    ra = TARGET_COORDS[target].ra;
    dec = TARGET_COORDS[target].dec;
  } else if (target === 'random') {
    ra = rng.range(0, 360);
    dec = rng.range(-55, 60);
  } else {
    ra = TARGET_COORDS['voie-lactee'].ra;
    dec = TARGET_COORDS['voie-lactee'].dec;
  }

  // Décalage artistique du champ, exprimé en demi-champs.
  if (target === 'voie-lactee' && (options.milkyWay.offsetX || options.milkyWay.offsetY)) {
    ra += options.milkyWay.offsetX * fovX;
    dec += options.milkyWay.offsetY * fovY;
    ra = ((ra % 360) + 360) % 360;
    dec = Math.max(-88, Math.min(88, dec));
  }

  const camera = {
    ra, dec, fov, fovX, fovY,
    projection: options.camera.projection,
    roll: options.camera.roll,
    basis: buildBasis(ra, dec, options.camera.roll),
  };

  // Alignement automatique de la bande de la Voie lactée.
  if (options.milkyWay.enabled && options.milkyWay.align !== 'aucune') {
    const desired = options.milkyWay.align === 'horizontale' ? 0
      : options.milkyWay.align === 'verticale' ? 90
        : options.milkyWay.angle;
    const projector = makeProjector(camera);
    const angle = galacticPlaneAngle(camera, projector, aspect);
    if (angle !== null) {
      const roll = options.camera.roll - (desired - angle);
      camera.roll = roll;
      camera.basis = buildBasis(ra, dec, roll);
    }
  }
  return camera;
}

/** Angle (dans l’image, degrés, anti-horaire) de la bande galactique au centre. */
function galacticPlaneAngle(camera, projector, aspect) {
  const f = camera.basis.forward;
  const b = dot(f, GAL_Z);
  let p = subv(f, mulv(GAL_Z, b));
  if (Math.hypot(...p) < 1e-6) p = [...GAL_X];
  p = normv(p);
  const t = normv(cross(GAL_Z, p));
  const p1 = projector.project(p);
  const p2 = projector.project(normv(addv(p, mulv(t, 0.03))));
  if (!p1 || !p2) return null;
  const dx = (p2.x - p1.x) * aspect;
  const dy = p2.y - p1.y;
  if (Math.abs(dx) < 1e-8 && Math.abs(dy) < 1e-8) return null;
  return Math.atan2(-dy, dx) * RAD;
}

/* -------------------------------- scène ---------------------------------- */

function resolveDate(options, seed) {
  if (options.date) return parseDateInput(options.date, options.timezone);
  const base = Date.UTC(2026, 0, 1, 21 - options.timezone, 0, 0);
  const offsetDays = hash32(`date:${seed}`) % 1095;
  return new Date(base + offsetDays * 86400000);
}

function pickShowerForDate(date) {
  const md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  let best = null;
  for (const [id, s] of Object.entries(METEOR_SHOWERS)) {
    const [m, d] = s.peak.split('-').map(Number);
    const peak = m * 100 + d;
    let diff = Math.abs(md - peak);
    if (diff > 1800) diff = 3600 - diff;
    if (!best || diff < best.diff) best = { id, diff };
  }
  return best && best.diff <= 25 ? best.id : null;
}

function buildScene(options, frame) {
  const seed = options.seed;
  const W = frame.width;
  const H = frame.height;
  const rng = makeRng(seed);
  const date = resolveDate(options, seed);
  const jd = jdFromDate(date);
  const lst = lstDeg(jd, options.longitude);
  const phase = moonPhase(jd);
  const camera = resolveCamera(options, rng.fork('camera'), phase);
  const projector = makeProjector(camera);
  const aspect = options.aspectRatio || W / H;

  const scene = {
    seed,
    options,
    width: W,
    height: H,
    date,
    jd,
    lst,
    latitude: options.latitude,
    longitude: options.longitude,
    timezone: options.timezone,
    bortle: options.bortle,
    camera,
    projector,
    aspect,
    moonPhase: phase,
    rng,
  };

  /* ------------------------------- Lune ---------------------------------- */
  if (options.moon.enabled) {
    const p = options.moon.phase === 'auto' ? phase.phase : options.moon.phase;
    const illumination = (1 - Math.cos(p * Math.PI * 2)) / 2;
    let x = options.moon.x;
    let y = options.moon.y;
    if (x === null || y === null) {
      const pr = projector.project(eqVec(phase.ra, phase.dec));
      if (pr && pr.x > -0.15 && pr.x < 1.15 && pr.y > -0.1 && pr.y < options.landscape.horizon + 0.02) {
        x = pr.x;
        y = pr.y;
      } else {
        x = 0.7;
        y = 0.22;
      }
    }
    const radiusDeg = 0.26 * options.moon.scale;
    const radiusPx = Math.max(
      2,
      (Math.tan(radiusDeg * DEG) / Math.tan((camera.fovY * DEG) / 2)) * (H / 2),
    );
    scene.moon = {
      x, y, phase: p, illumination,
      waxing: p < 0.5,
      radiusPx,
      color: hexToLinear(options.moon.color),
      glow: options.moon.glow,
      halo: options.moon.halo,
      earthshine: options.moon.earthshine,
    };
  } else {
    scene.moon = null;
  }

  /* ----------------------------- Planètes -------------------------------- */
  const planets = [];
  if (options.planets.show !== 'aucune' && options.planets.show !== 'none') {
    const show = options.planets.show;
    let wanted = null;
    if (Array.isArray(show)) wanted = show.map((s) => String(s).toLowerCase());
    else if (show !== 'auto') wanted = [String(show).toLowerCase()];
    const all = planetPositions(jd);
    for (const p of all) {
      if (wanted && !wanted.includes(p.name)) continue;
      const alt = radecToAltAz(p.ra, p.dec, options.latitude, lst).alt;
      if (alt < 2) continue;
      const pr = projector.project(eqVec(p.ra, p.dec));
      if (!pr || pr.x < -0.05 || pr.x > 1.05 || pr.y < -0.05 || pr.y > 1.05) continue;
      const flux = Math.pow(10, -0.4 * (p.magnitude - 0.0));
      planets.push({
        name: p.name,
        label: p.label,
        x: pr.x,
        y: pr.y,
        magnitude: p.magnitude,
        color: hexToLinear(p.color),
        flux,
      });
      if (!wanted && planets.length >= 3) break;
    }
  }
  scene.planets = planets;

  /* --------------------------- Constellations ---------------------------- */
  const constellations = [];
  if (options.constellations.show !== 'aucune' && options.constellations.show !== 'none') {
    const list = selectConstellations(options.constellations.show, camera);
    for (const c of list) {
      const stars = constellationStars(c).map((s) => {
        const pr = projector.project(eqVec(s.ra, s.dec));
        return { ...s, x: pr ? pr.x : null, y: pr ? pr.y : null, visible: Boolean(pr) };
      });
      const center = constellationCenter(c);
      const pr = projector.project(eqVec(center.ra, center.dec));
      constellations.push({
        id: c.id,
        name: c.name,
        abbr: c.abbr,
        stars,
        lines: c.lines,
        center: pr ? { x: pr.x, y: pr.y } : null,
      });
    }
  }
  scene.constellations = constellations;

  // Le vrai ciel : toutes les étoiles du catalogue dans le champ, à leur
  // position pour cette date et ce lieu (Antarès dans sa nébuleuse, Véga…).
  scene.catalogStars = [];
  for (const [ra, dec, mag, temp] of BSC) {
    const pr = projector.project(eqVec(ra, dec));
    if (!pr || pr.x < -0.02 || pr.x > 1.02 || pr.y < -0.02 || pr.y > 1.02) continue;
    scene.catalogStars.push({ x: pr.x, y: pr.y, mag, temp, visible: true });
  }

  /* ------------------------------ Météores ------------------------------- */
  scene.meteors = buildMeteors(options, scene, rng.fork('meteors'));

  /* ----------------------------- Satellites ------------------------------ */
  scene.satellites = buildSatellites(options, rng.fork('satellites'));

  /* ----------------------------- Géante gazeuse -------------------------- */
  if (options.planets.giant.enabled) {
    const g = options.planets.giant;
    scene.giant = {
      x: g.x,
      y: g.y,
      radius: Math.max(8, g.radius * Math.min(W, H)),
      color1: hexToLinear(g.color1),
      color2: hexToLinear(g.color2),
      ringColor: hexToLinear(g.ringColor),
      bands: g.bands,
      rings: g.rings,
      moons: g.moons,
      tilt: -14,
    };
  }

  /* --------------------------- Voie lactée / sol ------------------------- */
  scene.milkyWay = {
    palette: MILKY_WAY_PALETTES[options.milkyWay.palette],
    intensity: options.milkyWay.intensity,
    width: options.milkyWay.width,
    core: options.milkyWay.core,
    dust: options.milkyWay.dust,
    structure: options.milkyWay.structure,
    nebula: options.milkyWay.nebula,
    enabled: options.milkyWay.enabled,
  };

  return scene;
}

function buildMeteors(options, scene, rng) {
  const count = options.meteors.count;
  if (!count) return [];
  let showerId = options.meteors.shower;
  if (showerId === 'auto') {
    showerId = pickShowerForDate(scene.date) || rng.pick(Object.keys(METEOR_SHOWERS));
  }
  const shower = METEOR_SHOWERS[showerId] || METEOR_SHOWERS.perseides;
  const pr = scene.projector.project(eqVec(shower.radiantRa, shower.radiantDec));
  let rx = pr ? pr.x : 0.5;
  let ry = pr ? pr.y : 0.05;
  if (!pr) {
    rx = rng.range(0.2, 0.8);
    ry = rng.range(-0.1, 0.15);
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    // Point de départ : quelque part autour du radiant, puis direction opposée.
    const ang = rng.range(0, Math.PI * 2);
    const dist = Math.sqrt(rng.next()) * 1.15;
    const sx = rx + Math.cos(ang) * dist * 0.7;
    const sy = ry + Math.sin(ang) * dist * 0.55;
    const dirAng = Math.atan2(sy - ry, sx - rx) + rng.range(-0.18, 0.18);
    const len = rng.range(0.035, 0.16) * (0.5 + options.meteors.intensity * 0.5);
    const ex = sx + Math.cos(dirAng) * len;
    const ey = sy + Math.sin(dirAng) * len * 0.85;
    if (sx < -0.2 || sx > 1.2 || sy < -0.2 || sy > 1.2) continue;
    out.push({
      x0: sx, y0: sy, x1: ex, y1: ey,
      width: rng.range(0.8, 2.2),
      intensity: rng.range(0.35, 1.0) * options.meteors.intensity,
      color: rng.chance(0.25) ? [0.75, 0.9, 1.0] : [1.0, 0.92, 0.78],
      head: rng.range(0.5, 1.0),
    });
  }
  return out;
}

function buildSatellites(options, rng) {
  const out = [];
  for (let i = 0; i < options.satellites.count; i++) {
    const x = rng.range(0.08, 0.92);
    const y = rng.range(0.05, 0.55);
    const ang = rng.range(-0.5, 0.5) + (rng.chance(0.5) ? 0 : Math.PI);
    const len = rng.range(0.012, 0.045);
    out.push({
      x0: x, y0: y,
      x1: x + Math.cos(ang) * len,
      y1: y + Math.sin(ang) * len * 0.6,
      intensity: rng.range(0.25, 0.7),
    });
  }
  return out;
}

/* --------------------------- fond basse résolution ------------------------ */

function fbm3(noise, x, y, z, octaves = 4, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

function ridged3(noise, x, y, z, octaves = 3, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise(x * freq, y * freq, z * freq));
    sum += amp * n * n;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Détail structuré de la Voie lactée, à petite échelle angulaire.
 * Trois bruits indépendants forment des filaments sombres et des nuages
 * clairs alignés avec le plan galactique. Le résultat reste doux après
 * agrandissement, mais casse l’aspect « nébuleuse uniforme » du fond.
 */
function milkyWayDetail(noise, u, along, seed) {
  const warp = 0.13 * noise(u * 2.7 + 11.3, along * 7.1 - 3.4, seed * 0.013)
    + 0.045 * noise(u * 9.4 - 5.2, along * 21 + 1.7, seed * 0.027);
  const v = u + warp;
  const ridge = ridged3(noise, v * 8.5, along * 18, seed * 0.021, 4, 2.1, 0.55);
  const clumps = fbm3(noise, v * 15, along * 31, seed * 0.017 + 7.1, 3, 2.3, 0.5);
  const lanes = ridged3(noise, v * 24 + 3.7, along * 52, seed * 0.009 - 2.6, 3, 2, 0.48);
  const fine = ridged3(noise, v * 41 - 6.2, along * 86, seed * 0.031 + 2.4, 2, 2.2, 0.5);
  // Nœuds brillants épars : Photo d’un champ stellaire, pas une texture
  // de nébuleuse lisse. Leur contribution reste faible et localisée.
  const knots = fbm3(noise, v * 27 + 6.4, along * 44 - 3.8, seed * 0.019 + 9.2, 2, 2.4, 0.5);
  const knotMask = noiseSmooth(0.38, 0.82, knots * 0.5 + 0.5);
  return clamp01(
    0.4 * ridge
    + 0.21 * (clumps * 0.5 + 0.5)
    + 0.18 * lanes
    + 0.1 * fine
    + 0.11 * knotMask,
  );
}

function sampleStops(stops, t) {
  const x = clamp01(t);
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const [p0, c0] = stops[i - 1];
      const [p1, c1] = stops[i];
      const f = p1 > p0 ? (x - p0) / (p1 - p0) : 0;
      return [
        lerp(c0[0], c1[0], f),
        lerp(c0[1], c1[1], f),
        lerp(c0[2], c1[2], f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

function preparePalette(name) {
  const p = SKY_PALETTES[name] || SKY_PALETTES['nuit-profonde'];
  return {
    stops: p.stops.map(([pos, hex]) => [pos, hexToLinear(hex)]),
    glow: hexToLinear(p.glow),
  };
}

function renderBackground(scene, bw, bh) {
  const { options } = scene;
  const palette = preparePalette(options.palette);
  const mwSample = options.milkyWay.enabled && options.milkyWay.intensity > 0
    ? createMilkyWay(options, scene.seed) : null;
  const mwOut = new Float64Array(4);
  scene.milkyWaySample = mwSample;
  const nCloud = createNoise2D(hash32(`${scene.seed}:clouds`));
  // Domaine tourné de 21° : le réseau du bruit de valeur n’est plus aligné
  // sur les axes de l’image, ce qui faisait des nuages en damier.
  const nCloudRot = (p, q) => nCloud(p * 0.934 - q * 0.358, p * 0.358 + q * 0.934);
  const nAurora = createNoise2D(hash32(`${scene.seed}:aurora`));
  const rngSky = makeRng(hash32(`${scene.seed}:photon-noise`));

  const out = new Float32Array(bw * bh * 3);
  const cloudLayer = options.clouds.amount > 0
    ? new Float32Array(bw * bh * 4) : null;
  const projector = scene.projector;
  const horizon = options.landscape.horizon;
  const lpColor = hexToLinear('#ff8a4a');
  const airglowColor = [0.05, 0.17, 0.10];
  const auroraPal = AURORA_PALETTES[options.aurora.palette] || AURORA_PALETTES.verte;
  const auroraLow = hexToLinear(auroraPal.low);
  const auroraMid = hexToLinear(auroraPal.mid);
  const auroraHigh = hexToLinear(auroraPal.high);
  const auroraGlow = hexToLinear(auroraPal.glow);
  const cloudColor = hexToLinear(options.clouds.color);
  const moon = scene.moon;

  for (let y = 0; y < bh; y++) {
    const ny = 1 - ((y + 0.5) / bh) * 2;
    const t = (y + 0.5) / bh;
    for (let x = 0; x < bw; x++) {
      const nx = ((x + 0.5) / bw) * 2 - 1;
      const d = projector.unproject(nx, ny);
      const gx = dot(d, GAL_X);
      const gy = dot(d, GAL_Y);
      const gz = dot(d, GAL_Z);
      let mwLight = 0;

      // Dégradé de ciel.
      let r;
      let g;
      let bl;
      // Ciel seul : pas d’horizon dans le cadre, donc un fond presque uniforme
      // (le dégradé vers l’horizon éclaircissait le bas et y noyait les étoiles).
      const grad = sampleStops(palette.stops, options.landscape.type === 'none' ? 0.2 + 0.15 * t : t);
      const gradient = options.sky.gradient;
      r = grad[0] * gradient;
      g = grad[1] * gradient;
      bl = grad[2] * gradient;

      // Lueur d’horizon.
      const hz = Math.exp(-Math.pow((t - horizon) / 0.22, 2));
      const hzAmt = hz * options.sky.horizonGlow * 0.55 * options.sky.glow;
      r += palette.glow[0] * hzAmt;
      g += palette.glow[1] * hzAmt;
      bl += palette.glow[2] * hzAmt;

      // Pollution lumineuse : dôme localisé + bande à l’horizon.
      if (options.sky.lightPollution > 0) {
        const dx = (x / bw - options.sky.lightPollutionX) * 1.7;
        const dome = Math.exp(-(dx * dx) / 0.16 - Math.pow((t - horizon) / 0.16, 2));
        const band = Math.exp(-Math.pow((t - horizon) / 0.09, 2)) * 0.45;
        const lp = (dome * 0.9 + band) * options.sky.lightPollution;
        r += lpColor[0] * lp * 0.5;
        g += lpColor[1] * lp * 0.32;
        bl += lpColor[2] * lp * 0.18;
      }

      // Airglow : fine bande verte au-dessus de l’horizon.
      if (options.sky.airglow > 0) {
        const ag = Math.exp(-Math.pow((t - (horizon - 0.16)) / 0.14, 2)) * options.sky.airglow;
        r += airglowColor[0] * ag * 0.35;
        g += airglowColor[1] * ag * 0.35;
        bl += airglowColor[2] * ag * 0.35;
      }

      // Voie lactée : modèle galactique (src/milkyway.js).
      if (mwSample) {
        mwSample(gx, gy, gz, mwOut);
        r += mwOut[0];
        g += mwOut[1];
        bl += mwOut[2];
        mwLight = clamp01(mwOut[3]);
      }

      // Aurores boréales : rideaux en arc, bord inférieur net et lumineux,
      // rayons verticaux, vert en bas et pourpre en haut. L’intensité varie
      // fortement le long de l’arc : des plis brillants et des trouées.
      if (options.aurora.enabled && options.aurora.intensity > 0) {
        const u = x / bw;
        const height = options.aurora.height * 0.85;
        const arcY = horizon - 0.03 - height * 0.18
          - 0.13 * fbm(nAurora, u * 1.3 + 7.1, 0.5, 2)
          - 0.045 * Math.sin(u * 3.1 + (scene.seed % 13));
        const v = (arcY - t) / Math.max(0.001, height);
        if (v > -0.08 && v < 1.15) {
          const fold = fbm(nAurora, u * 2.4 + 3.3, 1.1, 3);
          const big = noiseSmooth(-0.35, 0.45, fold);
          const shift = 0.35 * fbm(nAurora, u * 3.2 - 4.4, 2.6, 2);
          // Rayons : bruit à une dimension (le long de l’arc seulement), sinon
          // le réseau du bruit de valeur dessine un quadrillage.
          const ru = (u + shift * 0.04) * 46;
          const rays = 0.45 + 0.55 * (0.6 * nAurora(ru, 9.1) + 0.3 * nAurora(ru * 2.3, 21.7)
            + 0.1 * nAurora(ru * 5.1, 33.3)) * 0.5 + 0.275;
          const curtain = Math.pow(clamp01(rays), 1.6 * options.aurora.curtain);
          const edge = noiseSmooth(-0.05, 0.015, v);
          const fade = edge * (0.25 + 0.75 * Math.exp(-Math.max(0, v) * 2.6))
            * (1 - noiseSmooth(0.75, 1.15, v));
          const amt = big * curtain * fade * options.aurora.intensity;
          if (amt > 0.0005) {
            const mix = clamp01(v * 1.6);
            const top = noiseSmooth(0.45, 1.0, v);
            const cr = lerp(auroraLow[0], auroraMid[0], mix) * (1 - top) + auroraHigh[0] * top;
            const cg = lerp(auroraLow[1], auroraMid[1], mix) * (1 - top) + auroraHigh[1] * top;
            const cb = lerp(auroraLow[2], auroraMid[2], mix) * (1 - top) + auroraHigh[2] * top;
            r += cr * amt * 0.2 + auroraGlow[0] * amt * 0.03;
            g += cg * amt * 0.2 + auroraGlow[1] * amt * 0.03;
            bl += cb * amt * 0.2 + auroraGlow[2] * amt * 0.03;
          }
        }
      }

      // Nuages : couche distincte, peinte APRÈS les étoiles par render.js
      // pour que les nuages occultent réellement le fond étoilé. Le masque
      // étiré horizontalement et déformé casse l’aspect « tache ronde ».
      if (cloudLayer) {
        const cy = options.clouds.height;
        const dcy = (t - cy) / 0.17;
        const vert = Math.exp(-dcy * dcy);
        if (vert > 0.008) {
          const u = x / bw;
          // Nuages étirés, avec une couche de fond large et des filaments
          // internes : la couverture n’est plus une simple tache floue.
          const warp = fbm(nCloudRot, u * 2.2 + 13, t * 3.1 + 5, 3);
          const uu = u + warp * 0.045;
          const broad = fbm(nCloudRot, uu * 2.6 + 7, t * 7.2 + warp * 0.45, 4);
          const body = fbm(nCloudRot, uu * 6.2 + broad * 0.6 + 7, t * 15.5 + warp * 0.8, 5);
          const wisps = ridged(nCloudRot, uu * 8.4 + 3, t * 18 + 9, 3);
          const holes = ridged(nCloudRot, uu * 14 - 5, t * 27 - 2, 2);
          const cov = clamp01(
            broad * 0.34 + body * 0.32 + wisps * 0.2 + holes * 0.12 + 0.3,
          );
          const mask = noiseSmooth(0.5 - options.clouds.amount * 0.42, 0.84, cov)
            * vert * (0.84 + 0.16 * (body * 0.5 + 0.5));
          const alpha = mask * options.clouds.opacity;
          if (alpha > 0.002) {
            const shade = 0.84 + 0.18 * (body * 0.5 + 0.5) + 0.1 * wisps;
            let cr = cloudColor[0] * shade;
            let cg = cloudColor[1] * shade;
            let cb = cloudColor[2] * shade;
            if (moon) {
              const dx = u - moon.x;
              const dy = t - moon.y;
              const md = Math.hypot(dx, dy);
              const lit = Math.exp(-md * 4) * 0.16 * (0.3 + moon.illumination);
              cr += moon.color[0] * lit;
              cg += moon.color[1] * lit;
              cb += moon.color[2] * lit;
            }
            const ci = (y * bw + x) * 4;
            cloudLayer[ci] = cr;
            cloudLayer[ci + 1] = cg;
            cloudLayer[ci + 2] = cb;
            cloudLayer[ci + 3] = alpha;
          }
        }
      }

      // Bruit de photon : cassure du lissage numérique, plus marqué dans la
      // bande galactique où la lumière faible est naturellement granuleuse.
      const photon = (rngSky.next() - 0.5) * (0.0016 + 0.004 * mwLight);
      const i = (y * bw + x) * 3;
      out[i] = Math.max(0, r + photon);
      out[i + 1] = Math.max(0, g + photon * 0.95);
      out[i + 2] = Math.max(0, bl + photon * 1.08);
    }
  }
  scene.cloudLayer = cloudLayer ? { data: cloudLayer, width: bw, height: bh } : null;
  return out;
}

/* ------------------------------- étoiles --------------------------------- */



function starRadius(flux, scale) {
  // Une étoile reste quasi ponctuelle, même en 4K : la taille suit à peine
  // la résolution, comme sur un capteur photo.
  // Les étoiles brillantes débordent sur plusieurs pixels, comme sur un
  // capteur : sans cela, Bételgeuse et Rigel n’étaient qu’un point d’un pixel.
  const f = Math.max(0, flux);
  const base = 0.3 + 0.5 * Math.pow(f, 0.2) + 1.8 * Math.pow(f, 0.6);
  return Math.max(0.55, base * scale);
}

// Extinction atmosphérique près de l’horizon : les étoiles faiblissent et
// rougissent légèrement, comme sur une photographie prise au sol.
/** Horizon utilisé pour l’extinction : aucun quand le cadre ne montre que le ciel. */
function starHorizon(options) {
  return options.landscape.type === 'none' ? null : options.landscape.horizon;
}

function horizonExtinction(y, height, horizon, color) {
  // Ciel seul : pas d’horizon dans le cadre, donc pas d’atmosphère épaisse à
  // traverser. Sans ce cas, le bas de l’image se vidait de ses étoiles.
  if (horizon === null) return { factor: 1, color };
  const altitude = c01((horizon - y / height) / 0.3);
  const redden = (1 - altitude) * 0.3;
  return {
    factor: 0.3 + 0.7 * Math.pow(altitude, 0.55),
    color: redden > 0.001
      ? [lerp(color[0], 1, redden), lerp(color[1], 0.72, redden), lerp(color[2], 0.5, redden)]
      : color,
  };
}

/**
 * Carte grossière de la densité d’étoiles de la Voie lactée (out[3] du
 * modèle galactique), lue par interpolation bilinéaire.
 */
function buildStarMap(scene, W, H) {
  const step = Math.max(4, Math.round(Math.max(W, H) / 480));
  const gw = Math.ceil(W / step) + 1;
  const gh = Math.ceil(H / step) + 1;
  const data = new Float32Array(gw * gh);
  const out = new Float64Array(4);
  for (let j = 0; j < gh; j++) {
    const ny = 1 - ((j * step) / H) * 2;
    for (let i = 0; i < gw; i++) {
      const nx = ((i * step) / W) * 2 - 1;
      const d = scene.projector.unproject(nx, ny);
      scene.milkyWaySample(dot(d, GAL_X), dot(d, GAL_Y), dot(d, GAL_Z), out);
      data[j * gw + i] = out[3];
    }
  }
  const sorted = Float32Array.from(data).sort();
  const ref = Math.max(1e-4, sorted[Math.floor(sorted.length * 0.985)]);
  return {
    ref,
    at(px, py) {
      const fx = Math.max(0, Math.min(gw - 1.001, px / step));
      const fy = Math.max(0, Math.min(gh - 1.001, py / step));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const i = y0 * gw + x0;
      return (data[i] * (1 - tx) + data[i + 1] * tx) * (1 - ty)
        + (data[i + gw] * (1 - tx) + data[i + gw + 1] * tx) * ty;
    },
  };
}

/**
 * Poussière d’étoiles : des centaines de milliers d’étoiles trop faibles
 * pour être vues une à une. C’est elles qui donnent à la Voie lactée son
 * grain de photo, au lieu d’un voile lisse.
 */
function drawUnresolvedStars(buf, W, H, scene, mwMap) {
  const { options } = scene;
  const rng = makeRng(hash32(`${scene.seed}:poussiere-etoiles`));
  const target = Math.min(2000000, Math.round(
    (W * H / 13) * options.stars.density * Math.sqrt(options.milkyWay.intensity),
  ));
  const tints = [];
  for (let k = 0; k < 12; k++) tints.push(starColor(3400 + k * 700, options.stars.colors * 0.85));
  // Étoiles faibles fines : une pose réelle les rend sur 1 à 2 pixels.
  const radius = 0.45 * Math.max(1, Math.min(W, H) / 1300);
  const horizon = starHorizon(options);
  const bright = options.stars.brightness;
  // Loin du plan galactique, une pose longue montre encore des milliers
  // d’étoiles : environ un tiers de la densité des nuages stellaires.
  const floor = 0.2 + 0.04 * Math.max(0, options.stars.limitingMagnitude - 5);
  let n = 0;
  let tries = 0;
  while (n < target && tries < target * 10) {
    tries++;
    const px = rng.next() * W;
    const py = rng.next() * H;
    // Plancher : le ciel entier est semé d’étoiles faibles, pas seulement la bande.
    if (rng.next() > floor + mwMap.at(px, py) / mwMap.ref) continue;
    n++;
    const v = rng.next();
    // Distribution très asymétrique : beaucoup de points à peine visibles,
    // quelques-uns qui ressortent, comme les magnitudes réelles.
    const amp = (0.006 + 0.04 * v * v * v + 0.3 * Math.pow(v, 12)) * bright
      * horizonExtinction(py, H, horizon, tints[0]).factor;
    addGlow(buf, W, H, px, py, radius, tints[Math.floor(rng.next() * tints.length)], amp);
  }
}

function drawStars(buf, W, H, scene) {
  const { options } = scene;
  const rng = makeRng(hash32(`${scene.seed}:stars`));
  const area = W * H;
  const limit = options.stars.limitingMagnitude;
  const density = options.stars.density;
  // La tache d’une étoile grandit avec la définition : en 4K, une étoile
  // brillante couvre bien plus de pixels qu’en HD pour le même angle.
  const starScale = Math.pow(Math.max(0.5, Math.min(W, H) / 900), 0.65);

  // Densité d’étoiles : on garde une couverture riche en 4K, mais les
  // étoiles restent fines (petit rayon) et la concentration galactique est
  // conservée — c’est la forme du champ, pas le nombre, qui fait le réalisme.
  let count = Math.round((area / 660) * density * (0.55 + (limit - 4) * 0.22));
  count = Math.max(200, Math.min(30000, count));

  const projector = scene.projector;
  const mw = options.milkyWay;
  const spikes = options.stars.spikes;
  const halo = options.stars.halo;
  const colorSat = options.stars.colors;

  const mwMap = mw.enabled && scene.milkyWaySample ? buildStarMap(scene, W, H) : null;

  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 4) {
    guard++;
    const nx = rng.range(-1, 1);
    const ny = rng.range(-1, 1);
    const d = projector.unproject(nx, ny);
    const b = Math.asin(Math.max(-1, Math.min(1, dot(d, GAL_Z)))) * RAD;
    // Concentration vers la bande (nuages d’étoiles), sans vider le reste.
    if (mwMap) {
      // Les étoiles suivent la lumière de la Voie lactée : nombreuses dans
      // les nuages stellaires, presque absentes des bandes de poussière.
      const dens = mwMap.at((nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H) / mwMap.ref;
      const p = 0.45 + 0.55 * Math.min(1, dens);
      if (rng.next() > p) continue;
    } else if (mw.enabled) {
      const p = 0.35 + 0.65 * Math.exp(-Math.pow(b / 26, 2));
      if (rng.next() > p) continue;
    }

    // Comptages réels : le nombre d’étoiles plus brillantes que m croît
    // comme 10^(0.45 m). On tire jusqu’à la profondeur d’une photo
    // (limite + 2,5) : sur un grand champ, cela ne laisse qu’une poignée
    // d’étoiles de magnitude < 2, comme dans le vrai ciel.
    // Seules les étoiles plus faibles que le catalogue sont inventées.
    const deep = Math.max(BSC_LIMIT + 0.5, limit + 2.5);
    const lo = Math.pow(10, 0.45 * (BSC_LIMIT - deep));
    const mag = deep + Math.log10(lo + (1 - lo) * rng.next()) / 0.45;

    const flux = Math.pow(10, -0.4 * mag);
    const r = starRadius(flux, starScale) * (0.85 + 0.3 * rng.next());
    const spectral = pickSpectralType(rng);
    const col = starColor(spectral.temp, colorSat);

    const px = (nx * 0.5 + 0.5) * W;
    const py = (0.5 - ny * 0.5) * H;
    if (px < -4 || py < -4 || px > W + 4 || py > H + 4) continue;

    const atmosphere = horizonExtinction(py, H, starHorizon(options), col);
    // Réponse compressée, comme un capteur : les étoiles de magnitude 6 à 9
    // restent des points nets, les plus brillantes ne deviennent pas des disques.
    const amp = (0.045 + 2.4 * Math.pow(flux, 0.72)) * options.stars.brightness * atmosphere.factor;
    const psfColor = atmosphere.color;
    addGlow(buf, W, H, px, py, r, psfColor, amp);
    if (flux > 0.08) {
      // Noyau plus serré et ailes douces : PSF d’un objectif photographique.
      addGlow(buf, W, H, px, py, r * 0.58, psfColor, amp * 0.28);
      addGlow(buf, W, H, px, py, r * 2.6, psfColor, amp * 0.075 * halo);
    }
    if (spikes > 0 && flux > 0.2) {
      const len = r * (1.8 + 2.4 * Math.pow(flux, 0.3)) * spikes;
      const si = amp * 0.045 * spikes;
      addSegment(buf, W, H, px - len, py, px + len, py, Math.max(0.5, r * 0.2), psfColor, si);
      addSegment(buf, W, H, px, py - len, px, py + len, Math.max(0.5, r * 0.2), psfColor, si);
    }
    placed++;
  }

  if (mwMap) drawUnresolvedStars(buf, W, H, scene, mwMap);

  // Étoiles des constellations : positions et magnitudes réelles.
  for (const c of [{ stars: scene.catalogStars }]) {
    for (const s of c.stars) {
      if (!s.visible || s.x === null) continue;
      const px = s.x * W;
      const py = s.y * H;
      if (px < -10 || py < -10 || px > W + 10 || py > H + 10) continue;
      const flux = Math.pow(10, -0.4 * s.mag);
      const r = starRadius(flux, starScale) * 1.05;
      const col = starColor(s.temp, colorSat);
      const atmosphere = horizonExtinction(py, H, starHorizon(options), col);
      // Même réponse que le champ tiré au hasard : aucune rupture entre les
      // étoiles du catalogue et les plus faibles.
      const amp = (0.045 + 2.4 * Math.pow(flux, 0.72)) * options.stars.brightness * atmosphere.factor;
      const psfColor = atmosphere.color;
      addGlow(buf, W, H, px, py, r, psfColor, amp);
      addGlow(buf, W, H, px, py, r * 0.58, psfColor, amp * 0.28);
      addGlow(buf, W, H, px, py, r * 2.8, psfColor, amp * 0.08 * halo);
      // Halo doux des étoiles de première grandeur : elles dominent leur
      // constellation au lieu d’être un point parmi d’autres.
      if (s.mag < 1.8) addGlow(buf, W, H, px, py, r * 5.5, psfColor, amp * 0.022 * (1.8 - s.mag) * (0.5 + halo));
      if (spikes > 0 && s.mag < 1.7) {
        const len = r * 2.8 * spikes;
        addSegment(buf, W, H, px - len, py, px + len, py, Math.max(0.5, r * 0.22), psfColor, amp * 0.05);
        addSegment(buf, W, H, px, py - len, px, py + len, Math.max(0.5, r * 0.22), psfColor, amp * 0.05);
      }
    }
  }
}

/* ---------------------------- constellations ------------------------------ */

function drawConstellations(buf, W, H, scene) {
  const { options } = scene;
  if (!scene.constellations.length) return;
  const color = hexToLinear(options.constellations.color);
  const base = options.constellations.lines;
  if (base <= 0) return;
  for (const c of scene.constellations) {
    for (const [a, b] of c.lines) {
      const sa = c.stars[a];
      const sb = c.stars[b];
      if (!sa || !sb || !sa.visible || !sb.visible) continue;
      const x0 = sa.x * W;
      const y0 = sa.y * H;
      const x1 = sb.x * W;
      const y1 = sb.y * H;
      const margin = 0.2 * W;
      if (Math.max(x0, x1) < -margin || Math.min(x0, x1) > W + margin) continue;
      if (Math.max(y0, y1) < -margin || Math.min(y0, y1) > H + margin) continue;
      const alpha = base * 0.22;
      addSegment(buf, W, H, x0, y0, x1, y1, Math.max(1, W / 1400), color, alpha);
    }
  }
}

/* --------------------------------- Lune ---------------------------------- */

function drawMoon(buf, W, H, scene) {
  const m = scene.moon;
  if (!m) return;
  const cx = m.x * W;
  const cy = m.y * H;
  const R = m.radiusPx;
  if (R < 1) return;

  // Halo atmosphérique.
  if (m.halo > 0) {
    addGlow(buf, W, H, cx, cy, R * 4.5, m.color, 0.035 * m.glow * (0.25 + m.illumination) * m.halo);
    addGlow(buf, W, H, cx, cy, R * 1.8, m.color, 0.08 * m.glow * (0.2 + m.illumination) * m.halo);
  }

  const elong = m.phase * Math.PI * 2;
  const cosE = Math.cos(elong);
  const dir = m.waxing ? 1 : -1;
  const n = createNoise2D(hash32(`${scene.seed}:moon`));
  const rim = Math.max(1, R * 0.035);

  const x0 = Math.max(0, Math.floor(cx - R - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + R + 2));
  const y0 = Math.max(0, Math.floor(cy - R - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + R + 2));

  for (let y = y0; y <= y1; y++) {
    const v = (y + 0.5 - cy) / R;
    if (v < -1 || v > 1) continue;
    const h = Math.sqrt(Math.max(0, 1 - v * v));
    for (let x = x0; x <= x1; x++) {
      const u = (x + 0.5 - cx) / R;
      const rr = u * u + v * v;
      if (rr > 1) continue;
      const lit = dir * u > cosE * h;
      const edge = 1 - Math.sqrt(rr);
      const limb = 0.62 + 0.38 * Math.pow(clamp01(edge * 3.2), 0.5);
      if (lit) {
        // Mers et reliefs lunaires.
        const maria = fbm(n, u * 3.2 + 4.1, v * 3.2 + 1.7, 3) * 0.5 + 0.5;
        const fine = fbm(n, u * 11 + 2, v * 11 + 7, 2) * 0.5 + 0.5;
        const surf = 0.68 + 0.2 * (1 - maria) + 0.08 * fine;
        const amt = surf * limb * 1.15 * (0.75 + 0.25 * m.illumination);
        const i = (y * W + x) * 3;
        buf[i] += m.color[0] * amt;
        buf[i + 1] += m.color[1] * amt;
        buf[i + 2] += m.color[2] * amt;
        if (edge < 0.06) {
          const a = (1 - edge / 0.06) * 0.35;
          buf[i] += m.color[0] * a;
          buf[i + 1] += m.color[1] * a;
          buf[i + 2] += m.color[2] * a;
        }
      } else if (m.earthshine > 0) {
        const a = m.earthshine * 0.05 * (0.4 + 0.6 * limb);
        const i = (y * W + x) * 3;
        buf[i] += 0.12 * a;
        buf[i + 1] += 0.16 * a;
        buf[i + 2] += 0.26 * a;
      }
    }
  }

  // Croissant très fin : renforcer le bord éclairé.
  if (m.illumination < 0.2) {
    for (let k = 0; k < 90; k++) {
      const a = (k / 90) * Math.PI * 2;
      const px = cx + Math.cos(a) * R * 0.98;
      const py = cy + Math.sin(a) * R * 0.98;
      if (dir * Math.cos(a) > cosE * 0.3) {
        addGlow(buf, W, H, px, py, rim * 1.6, m.color, 0.12);
      }
    }
  }
}

/* ------------------------------- planètes -------------------------------- */

function drawPlanets(buf, W, H, scene) {
  const { options } = scene;
  const scale = options.planets.scale;
  for (const p of scene.planets) {
    const cx = p.x * W;
    const cy = p.y * H;
    const base = Math.max(0.7, Math.min(4.5, 1.2 + (2.2 - p.magnitude) * 0.55));
    const r = base * scale * 0.7 * Math.max(0.7, Math.sqrt((W * H) / (1600 * 900)) * 0.6);
    addGlow(buf, W, H, cx, cy, r * 1.5, p.color, 0.9);
    addGlow(buf, W, H, cx, cy, r * 6, p.color, 0.06 * options.planets.glow);
    if (options.planets.labels) {
      // Les libellés sont dessinés après le rendu (texte sRGB).
    }
  }
}

/* ---------------------------- géante gazeuse ----------------------------- */

function drawGiant(buf, W, H, scene) {
  const g = scene.giant;
  if (!g) return;
  const cx = g.x * W;
  const cy = g.y * H;
  const R = g.radius;
  if (R < 2) return;

  const tilt = (g.tilt * DEG);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const ringA = R * 2.25;
  const ringB = R * 0.62;
  const ringThickness = R * 0.34;
  const n = createNoise2D(hash32(`${scene.seed}:giant`));

  // Halo général.
  addGlow(buf, W, H, cx, cy, R * 1.7, g.color2, 0.16);
  addGlow(buf, W, H, cx, cy, R * 4.0, g.color1, 0.05);

  const bbox = Math.ceil(ringA + ringThickness + 4);
  const x0 = Math.max(0, Math.floor(cx - bbox));
  const x1 = Math.min(W - 1, Math.ceil(cx + bbox));
  const y0 = Math.max(0, Math.floor(cy - bbox));
  const y1 = Math.min(H - 1, Math.ceil(cy + bbox));

  const drawRing = (front) => {
    if (!g.rings) return;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        // Repère incliné.
        const rx = dx * cosT + dy * sinT;
        const ry = -dx * sinT + dy * cosT;
        const isFront = ry > 0;
        if (isFront !== front) continue;
        const q = Math.hypot(rx / ringA, ry / ringB);
        if (q < 0.72 || q > 1.08) continue;
        const band = 0.5 + 0.5 * Math.sin(q * 38 + n(rx * 0.02, ry * 0.02) * 2.2);
        const alpha = (0.18 + 0.32 * band) * (1 - Math.abs(q - 0.9) / 0.18);
        if (alpha <= 0) continue;
        const i = (y * W + x) * 3;
        buf[i] += g.ringColor[0] * alpha * 0.7;
        buf[i + 1] += g.ringColor[1] * alpha * 0.7;
        buf[i + 2] += g.ringColor[2] * alpha * 0.7;
      }
    }
  };

  drawRing(false);

  // Sphère.
  const lx = -0.45;
  const ly = -0.55;
  const lz = 0.7;
  const ll = Math.hypot(lx, ly, lz);
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(H - 1, Math.ceil(cy + R)); y++) {
    const v = (y + 0.5 - cy) / R;
    for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(W - 1, Math.ceil(cx + R)); x++) {
      const u = (x + 0.5 - cx) / R;
      const rr = u * u + v * v;
      if (rr > 1) continue;
      const nz = Math.sqrt(Math.max(0, 1 - rr));
      const nx3 = u;
      const ny3 = -v;
      const lat = Math.asin(Math.max(-1, Math.min(1, ny3)));
      const turb = n(u * 2.2 + 5, v * 7.5) * 0.22;
      const bands = Math.sin(lat * g.bands * 7 + turb * 3) * 0.5 + 0.5;
      const bands2 = Math.sin(lat * g.bands * 17 - turb * 2) * 0.5 + 0.5;
      const mix = clamp01(bands * 0.7 + bands2 * 0.3);
      let cr = lerp(g.color1[0], g.color2[0], mix);
      let cg = lerp(g.color1[1], g.color2[1], mix);
      let cb = lerp(g.color1[2], g.color2[2], mix);
      const ndl = Math.max(0, nx3 * lx + ny3 * ly + nz * lz) / ll;
      const shade = 0.12 + 0.95 * Math.pow(ndl, 0.75);
      cr *= shade;
      cg *= shade;
      cb *= shade;
      const rim = Math.pow(1 - nz, 3.2) * 0.35;
      cr += g.color2[0] * rim;
      cg += g.color2[1] * rim;
      cb += g.color2[2] * rim;
      const i = (y * W + x) * 3;
      buf[i] += cr;
      buf[i + 1] += cg;
      buf[i + 2] += cb;
    }
  }

  drawRing(true);

  // Lunes.
  const mrng = makeRng(hash32(`${scene.seed}:giant-moons`));
  for (let k = 0; k < g.moons; k++) {
    const a = mrng.range(0, Math.PI * 2);
    const dist = R * mrng.range(1.55, 2.6);
    const mx = cx + Math.cos(a) * dist;
    const my = cy + Math.sin(a) * dist * 0.45;
    const mr = Math.max(1.2, R * mrng.range(0.025, 0.06));
    addGlow(buf, W, H, mx, my, mr * 1.4, g.color2, 0.8);
    addGlow(buf, W, H, mx, my, mr * 5, g.color2, 0.05);
  }
}

/* ------------------------------ météores --------------------------------- */

function drawMeteors(buf, W, H, scene) {
  for (const m of scene.meteors) {
    const x0 = m.x0 * W;
    const y0 = m.y0 * H;
    const x1 = m.x1 * W;
    const y1 = m.y1 * H;
    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const fade = Math.pow(1 - t0, 1.8);
      addSegment(
        buf, W, H,
        lerp(x0, x1, t0), lerp(y0, y1, t0),
        lerp(x0, x1, t1), lerp(y0, y1, t1),
        Math.max(0.6, m.width * (1 - t0 * 0.7) * (W / 1600)),
        m.color, m.intensity * fade * 0.55,
      );
    }
    addGlow(buf, W, H, x0, y0, Math.max(1, 2.2 * (W / 1600)), m.color, m.intensity * 0.9 * m.head);
  }
}

function drawSatellites(buf, W, H, scene) {
  for (const s of scene.satellites) {
    const x0 = s.x0 * W;
    const y0 = s.y0 * H;
    const x1 = s.x1 * W;
    const y1 = s.y1 * H;
    addSegment(buf, W, H, x0, y0, x1, y1, Math.max(0.8, 1.1 * (W / 1600)), [0.75, 0.85, 1.0], s.intensity * 0.5);
    addGlow(buf, W, H, x1, y1, Math.max(1, 1.6 * (W / 1600)), [0.9, 0.95, 1.0], s.intensity * 0.8);
  }
}

module.exports = {
  buildScene,
  renderBackground,
  drawStars,
  drawConstellations,
  drawMoon,
  drawPlanets,
  drawGiant,
  drawMeteors,
  drawSatellites,
  makeProjector,
  eqVec,
  GAL_X,
  GAL_Y,
  GAL_Z,
};

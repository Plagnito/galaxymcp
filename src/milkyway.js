'use strict';

/**
 * Voie lactée photographique, calculée en coordonnées galactiques.
 *
 * Le modèle suit ce qu'on voit sur une vraie pose longue :
 *  - un disque mince dont l'épaisseur augmente vers le centre galactique,
 *    plus un bulbe autour du Sagittaire ;
 *  - des nuages d'étoiles marbrés (Sagittaire, Écu, Cygne, Carène…) aux
 *    positions réelles ;
 *  - de la poussière plus fine que le disque d'étoiles, turbulente et
 *    filamenteuse, qui creuse la grande faille et rougit ses bords ;
 *  - les nuages sombres d'Ophiuchus (Pipe, Rho Oph) au-dessus du cœur ;
 *  - quelques nébuleuses H-alpha connues (Lagune, Carène, Amérique du Nord…).
 *
 * Tout le bruit est échantillonné sur la sphère (vecteur unitaire galactique) :
 * il est isotrope, donc sans traînées parallèles ni raccord à l = ±180°.
 *
 * `createMilkyWay()` renvoie `sample(gx, gy, gz, out)` qui écrit dans `out`
 * la lumière linéaire [r, g, b] et la densité d'étoiles visibles (out[3]),
 * utilisée par drawStars pour peupler les nuages et vider les bandes sombres.
 */

const fs = require('node:fs');
const path = require('node:path');
const { MILKY_WAY_PALETTES, hexToLinear, clamp01, lerp, srgbToLinear } = require('./color');
const { decodePNG } = require('./png');
const { createNoise3D, smoothstep } = require('./noise');
const { hash32 } = require('./rng');

const RAD = 180 / Math.PI;

/** Écart de longitude ramené dans [-180, 180]. */
const wrap = (dl) => ((((dl + 180) % 360) + 360) % 360) - 180;

function gauss2(l, b, l0, b0, sl, sb) {
  const x = wrap(l - l0) / sl;
  const y = (b - b0) / sb;
  return Math.exp(-0.5 * (x * x + y * y));
}

// Nuages d'étoiles : longitude, latitude, étendues (degrés), amplitude.
const STAR_CLOUDS = [
  [4, -3.5, 5.5, 3.6, 0.62], // grand nuage du Sagittaire
  [1, -6.5, 2.6, 2.0, 0.22], // fenêtre de Baade
  [27, -2.2, 5.5, 3.0, 0.38], // nuage de l'Écu
  [78, 1.0, 13, 5.0, 0.36], // nuage du Cygne
  [-73, -0.6, 13, 4.0, 0.36], // Carène
  [-52, -1.0, 9, 3.5, 0.26], // Centaure, Croix du Sud
  [-28, -1.0, 8, 3.2, 0.22], // Règle
];

// Région de Rho Ophiuchi, au-dessus du cœur : la plus colorée du ciel.
// Nébuleuse de réflexion bleue autour de rho Oph, lueur jaune-orangé
// d’Antarès, et IC 4592 (bleue) un peu plus haut. Longitude, latitude,
// rayon (degrés), amplitude, couleur linéaire.
const REFLECTION = [
  [-6.4, 17.0, 1.3, 0.9, [0.25, 0.45, 1.0]], // rho Ophiuchi (IC 4604)
  [-8.4, 15.1, 1.7, 1.0, [1.0, 0.62, 0.22]], // halo d’Antarès (IC 4606)
  [-0.8, 22.2, 2.2, 0.45, [0.3, 0.5, 1.0]], // IC 4592
  [-7.4, 20.2, 1.0, 0.35, [0.95, 0.35, 0.45]], // émission rouge de sigma Sco
];

// Nébuleuses en émission : longitude, latitude, rayon (degrés), amplitude.
const NEBULAE = [
  [6.0, -1.2, 0.8, 1.0], // Lagune (M8)
  [7.0, -0.3, 0.38, 0.55], // Trifide (M20)
  [15.1, -0.7, 0.35, 0.6], // Oméga (M17)
  [17.0, 0.8, 0.4, 0.45], // Aigle (M16)
  [-72.4, -0.6, 1.1, 1.1], // nébuleuse de la Carène
  [85.6, -1.0, 1.4, 0.6], // Amérique du Nord
  [99.3, 3.7, 1.4, 0.38], // IC 1396
  [-153.9, -2.0, 0.9, 0.45], // Rosette
  [160.6, -12.0, 1.6, 0.32], // Californie
  [-151.0, -19.4, 0.7, 0.9], // Orion (M42)
];

function fbmS(n, x, y, z, f, octaves, gain = 0.5) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n(x * f + 17.3, y * f - 9.1, z * f + 3.7);
    norm += amp;
    amp *= gain;
    f *= 2.03;
  }
  return sum / norm;
}

function ridgedS(n, x, y, z, f, octaves, gain = 0.5) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const v = 1 - Math.abs(n(x * f - 4.2, y * f + 11.8, z * f - 6.6));
    sum += amp * v * v;
    norm += amp;
    amp *= gain;
    f *= 2.07;
  }
  return sum / norm;
}

/* ---------------------- carte réelle (ESO/S. Brunier) ---------------------- */

/**
 * Panorama de la Voie lactée de l’ESO (S. Brunier, CC BY 4.0), réduit à
 * 2048×1024 et débarrassé de ses étoiles (src/data/voie-lactee-eso.png).
 * Projection équirectangulaire en coordonnées galactiques : centre galactique
 * au milieu, longitude croissante vers la gauche, latitude vers le haut.
 * Chargée une fois, convertie en lumière linéaire, fond du ciel soustrait.
 */
const MAP_CREDIT = 'Voie lactée : ESO/S. Brunier (CC BY 4.0), réduite et sans étoiles';
let MAP = null;
function loadMap() {
  if (MAP !== null) return MAP;
  try {
    const im = decodePNG(fs.readFileSync(path.join(__dirname, 'data', 'voie-lactee-eso.png')));
    const n = im.width * im.height;
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) lut[i] = srgbToLinear(i / 255);
    const data = new Float32Array(n * 3);
    const lums = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      data[i * 3] = lut[im.rgb[i * 3]];
      data[i * 3 + 1] = lut[im.rgb[i * 3 + 1]];
      data[i * 3 + 2] = lut[im.rgb[i * 3 + 2]];
      lums[i] = 0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2];
    }
    // Fond du ciel de la photo (2e centile) : retiré, notre ciel a le sien.
    const sorted = Float32Array.from(lums).sort();
    const black = sorted[Math.floor(n * 0.02)];
    const ref = Math.max(1e-4, sorted[Math.floor(n * 0.995)] - black);
    for (let i = 0; i < n * 3; i++) data[i] = Math.max(0, data[i] - black);
    MAP = { w: im.width, h: im.height, data, ref };
  } catch {
    MAP = false;
  }
  return MAP;
}

function sampleMap(map, l, b, out) {
  const fx = (0.5 - l / 360) * map.w - 0.5;
  const fy = Math.max(0, Math.min(map.h - 1.001, (0.5 - b / 180) * map.h - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const xa = ((x0 % map.w) + map.w) % map.w;
  const xb = (xa + 1) % map.w;
  const ia = (y0 * map.w + xa) * 3;
  const ib = (y0 * map.w + xb) * 3;
  const ic = ((y0 + 1) * map.w + xa) * 3;
  const id = ((y0 + 1) * map.w + xb) * 3;
  const d = map.data;
  for (let c = 0; c < 3; c++) {
    out[c] = (d[ia + c] * (1 - tx) + d[ib + c] * tx) * (1 - ty)
      + (d[ic + c] * (1 - tx) + d[id + c] * tx) * ty;
  }
}

/**
 * Voie lactée tirée de la carte réelle : structure, poussière et nébuleuses
 * sont celles du vrai ciel. Un grain procédural très fin s’ajoute au-delà de
 * la résolution de la carte (environ 0,18° par pixel). Les palettes autres que
 * « naturelle » teintent la carte pour les presets stylisés.
 */
function createMapMilkyWay(options, seed, map) {
  const mw = options.milkyWay;
  const pal = MILKY_WAY_PALETTES[mw.palette] || MILKY_WAY_PALETTES.naturelle;
  const tint = mw.palette === 'naturelle' ? 0 : 0.65;
  const cool = hexToLinear(pal.cool);
  const warm = hexToLinear(pal.core);
  const nG = createNoise3D(hash32(`${seed}:voie-lactee:grain-carte`));
  const widthK = mw.width / 9;
  const K = 0.1 * mw.intensity / map.ref;
  const px = new Float64Array(3);
  const q1 = new Float64Array(3);
  const q2 = new Float64Array(3);
  return function sample(gx, gy, gz, out) {
    const b = Math.asin(gz < -1 ? -1 : gz > 1 ? 1 : gz) * RAD;
    const l = Math.atan2(gy, gx) * RAD;
    sampleMap(map, l, b / widthK, px);
    const lum = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
    // Détail fin au-delà de la résolution de la carte, seulement là où elle a
    // des bords (poussière contre nuages d’étoiles) : on aiguise le vrai dessin
    // sans en inventer un autre dans les zones lisses.
    const d = 360 / map.w;
    sampleMap(map, l + d, b / widthK, q1);
    sampleMap(map, l - d, b / widthK, q2);
    const ex = Math.abs(q1[1] - q2[1]);
    sampleMap(map, l, (b + d) / widthK, q1);
    sampleMap(map, l, (b - d) / widthK, q2);
    const edge = Math.min(1, ((ex + Math.abs(q1[1] - q2[1])) / (lum + map.ref * 0.02)) * 1.5);
    const fine = fbmS(nG, gx, gy, gz, 320, 3, 0.6);
    const grain = Math.exp(mw.structure * (0.08 + 0.22 * edge) * fine);
    let r = px[0];
    let g = px[1];
    let bl = px[2];
    if (tint > 0) {
      const w = clamp01(lum / map.ref * 1.4);
      r = lerp(r, lum * lerp(cool[0], warm[0], w), tint);
      g = lerp(g, lum * lerp(cool[1], warm[1], w), tint);
      bl = lerp(bl, lum * lerp(cool[2], warm[2], w), tint);
    }
    out[0] = r * K * grain;
    out[1] = g * K * grain;
    out[2] = bl * K * grain;
    out[3] = (lum / map.ref) * 1.6 * grain;
  };
}

function createMilkyWay(options, seed) {
  if (options.milkyWay.map !== false) {
    const map = loadMap();
    if (map) return createMapMilkyWay(options, seed, map);
  }
  return createProceduralMilkyWay(options, seed);
}

function createProceduralMilkyWay(options, seed) {
  const mw = options.milkyWay;
  const pal = MILKY_WAY_PALETTES[mw.palette] || MILKY_WAY_PALETTES.naturelle;
  const cool = hexToLinear(pal.cool);
  const warm = hexToLinear(pal.core);
  const ha = hexToLinear(pal.ha);

  const noise = (tag) => createNoise3D(hash32(`${seed}:voie-lactee:${tag}`));
  const nWarp = noise('plan');
  const nA = noise('nuages');
  const nB = noise('grain');
  const nQ1 = noise('remous-1');
  const nQ2 = noise('remous-2');
  const nT = noise('turbulence');
  const nF = noise('filaments');
  const nO = noise('ophiuchus');
  const nH = noise('halpha');

  const widthK = mw.width / 9;
  const structure = mw.structure;
  const dustK = mw.dust;
  const coreK = mw.core;
  const nebK = mw.nebula;
  const K = 0.11 * mw.intensity;

  return function sample(gx, gy, gz, out) {
    const b = Math.asin(gz < -1 ? -1 : gz > 1 ? 1 : gz) * RAD;
    const l = Math.atan2(gy, gx) * RAD;
    const ab = Math.abs(b);
    const lc = Math.exp(-0.5 * (l / 38) * (l / 38));
    const hBase = widthK * (2.4 + 3.4 * lc);

    // Halo diffus : très faible, froid, presque sans structure.
    const halo = 0.05 * Math.exp(-0.5 * Math.pow(b / (hBase * 4.5), 2)) * (0.35 + lc);
    if (ab > 45) {
      out[0] = K * cool[0] * halo;
      out[1] = K * cool[1] * halo;
      out[2] = K * cool[2] * halo;
      out[3] = halo * 0.4;
      return;
    }

    // Plan légèrement ondulé et épaisseur variable.
    const warpB = 1.1 * widthK * fbmS(nWarp, gx, gy, gz, 2.5, 2);
    const bp = b - warpB;
    const h = hBase * (1 + 0.25 * fbmS(nWarp, gx, gy, gz, 5.5, 2));
    const x = bp / h;
    const disk = 0.8 * Math.exp(-0.5 * x * x) + 0.2 * Math.exp(-Math.abs(x) / 1.2);
    const lp = 0.18 + 0.52 * Math.exp(-0.5 * (l / 52) * (l / 52));

    let clouds = 0;
    for (let i = 0; i < STAR_CLOUDS.length; i++) {
      const c = STAR_CLOUDS[i];
      clouds += c[4] * gauss2(l, b, c[0], c[1], c[2] * widthK, c[3] * widthK);
    }
    const bulgeCore = Math.exp(-0.5 * ((l / 9) * (l / 9) + (b / (6.5 * widthK)) ** 2));
    const bulge = coreK * (bulgeCore
      + 0.18 * Math.exp(-0.5 * ((l / 18) * (l / 18) + (b / (9 * widthK)) ** 2)));

    // Marbrure des nuages d'étoiles : log-normale, donc des zones très
    // denses et d'autres creuses, comme sur une vraie photo.
    const m1 = fbmS(nA, gx, gy, gz, 4.5, 3);
    const m2 = fbmS(nB, gx, gy, gz, 24, 4, 0.6);
    const S = Math.exp(structure * (0.6 * m1 + 0.75 * m2));
    const starlight = (lp * disk + clouds + bulge) * S;

    // Poussière : couche plus mince que les étoiles, remuée par un champ
    // de déformation, pour des bandes qui serpentent et se ramifient.
    const q1 = fbmS(nQ1, gx, gy, gz, 3.2, 2);
    const q2 = fbmS(nQ2, gx, gy, gz, 3.2, 2);
    const X = gx + 0.09 * q1;
    const Y = gy + 0.09 * q2;
    const Z = gz - 0.07 * (q1 - q2);
    const turb = fbmS(nT, X, Y, Z, 9, 6, 0.58);
    const fil = ridgedS(nF, X, Y, Z, 20, 3, 0.55);
    const dustL = 0.35 + 0.65 * Math.exp(-0.5 * Math.pow(wrap(l - 32) / 48, 2))
      + 0.15 * Math.exp(-0.5 * (l / 14) * (l / 14));
    // Vue de loin, la poussière du centre galactique reste une couche fine :
    // elle ne s’épaissit pas comme le bulbe, qui la déborde de part et d’autre.
    // Vers le centre, la bande sombre se resserre (1 à 2° de large) et laisse
    // le bulbe briller de part et d’autre, Lagune comprise.
    const hd = widthK * (1.55 - 0.75 * Math.exp(-0.5 * (l / 9) * (l / 9))) * (1 + 0.25 * q2);
    const dz = Math.exp(-0.5 * Math.pow((bp - hd * 0.6 * q1) / hd, 2));
    const tauPlane = dz * dustL
      * (1.3 * smoothstep(-0.3, 0.4, turb) + 0.8 * fil * fil * fil);
    // Grande faille : une bande sombre plus dense au milieu du plan, qui
    // se dédouble et se perce selon la turbulence.
    const rift = Math.exp(-0.5 * Math.pow((bp + hd * 0.15 - hd * 0.7 * q2) / (hd * 0.38), 2))
      * smoothstep(-0.35, 0.18, turb) * dustL;

    // Nuages sombres d'Ophiuchus, au-dessus du cœur.
    let tauOph = 0;
    const oph = gauss2(l, b, -3, 5.5, 5, 2.4) + 0.9 * gauss2(l, b, -6.5, 15, 4.5, 4)
      + 0.6 * gauss2(l, b, -1, 10, 3, 6);
    if (oph > 0.02) {
      const o = ridgedS(nO, X, Y, Z, 11, 3, 0.55);
      tauOph = oph * (0.12 + 1.15 * smoothstep(0.5, 0.92, o));
    }

    // Grain fin de la poussière : bords effilochés plutôt que taches lisses.
    const fine = fbmS(nF, X, Y, Z, 90, 3, 0.62);
    const tau = dustK * (1.0 * tauPlane + 0.95 * rift + 0.85 * tauOph) * (1 + 0.1 * lc)
      * Math.max(0, 1 + 0.9 * fine);
    const er = Math.exp(-tau * 0.78);
    const eg = Math.exp(-tau);
    const eb = Math.exp(-tau * 1.3);

    // Couleur : bleutée dans les bras, crème vers le bulbe.
    const w = clamp01(0.22 * lc + 1.15 * bulgeCore * coreK + 0.5 * clouds * lc);
    const cr = lerp(cool[0], warm[0], w);
    const cg = lerp(cool[1], warm[1], w);
    const cb = lerp(cool[2], warm[2], w);

    // H-alpha : nébuleuses connues + émission diffuse le long du plan.
    let em = 0;
    if (nebK > 0) {
      for (let i = 0; i < NEBULAE.length; i++) {
        const n = NEBULAE[i];
        if (Math.abs(b - n[1]) > n[2] * 4) continue;
        const dl = wrap(l - n[0]);
        if (Math.abs(dl) > n[2] * 4) continue;
        const d2 = (dl * dl + (b - n[1]) * (b - n[1])) / (n[2] * n[2]);
        em += n[3] * Math.exp(-0.5 * d2);
      }
      const diffuse = dz * dustL * smoothstep(0.08, 0.5, fbmS(nH, gx, gy, gz, 7, 3)) * 0.2;
      em = (em * (0.55 + 0.45 * fbmS(nH, X, Y, Z, 40, 2)) + diffuse) * nebK;
      em *= Math.exp(-tau * 0.45);
    }
    let rr = 0;
    let rg = 0;
    let rb = 0;
    if (nebK > 0) {
      for (let i = 0; i < REFLECTION.length; i++) {
        const n = REFLECTION[i];
        const dl = wrap(l - n[0]);
        const db = b - n[1];
        if (Math.abs(dl) > n[2] * 4 || Math.abs(db) > n[2] * 4) continue;
        const d2 = (dl * dl + db * db) / (n[2] * n[2]);
        const a = n[3] * Math.exp(-0.5 * d2) * (0.6 + 0.4 * fbmS(nH, X, Y, Z, 60, 2)) * nebK;
        rr += n[4][0] * a;
        rg += n[4][1] * a;
        rb += n[4][2] * a;
      }
    }

    // Les nébuleuses sont assez lumineuses pour être vues sur une pose
    // longue : la Lagune rose et le complexe de Rho Ophiuchi en couleurs.
    out[0] = K * (cr * starlight * er + cool[0] * halo + ha[0] * em * 1.8 + rr * 1.3);
    out[1] = K * (cg * starlight * eg + cool[1] * halo + ha[1] * em * 1.8 + rg * 1.3);
    out[2] = K * (cb * starlight * eb + cool[2] * halo + ha[2] * em * 1.8 + rb * 1.3);
    out[3] = starlight * eg + halo * 0.4;
    if (out.length > 4) {
      out[4] = tauPlane;
      out[5] = rift;
      out[6] = tauOph;
    }
  };
}

module.exports = { createMilkyWay, loadMap, MAP_CREDIT, STAR_CLOUDS, NEBULAE };

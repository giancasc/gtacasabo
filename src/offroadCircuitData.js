/* ===== src/offroadCircuitData.js — Datos geométricos, relieve y rampas del Circuito Off-Road Casabó ===== */
/* Basado fielmente en plano_mi_plano_circuito_off_road_2026-12-26.json (gtacasabo-plano-2d) */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function pointToSegDistSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qz = az + t * dz;
  const ex = px - qx;
  const ez = pz - qz;
  return ex * ex + ez * ez;
}

/* 1. Polígono de expansión de terreno Suroeste (it_1 — 14 vértices, ~82.258 m²) */
export const OFFROAD_PENINSULA_POLY = [
  [-202, 200],
  [-232, 432],
  [-218, 598],
  [-124, 642],
  [20, 650],
  [74, 608],
  [98, 542],
  [98, 492],
  [54, 480],
  [-8, 438],
  [-90, 372],
  [-144, 300],
  [-168, 232],
  [-176, 202]
];

export const OFFROAD_BOUNDS = {
  minX: -232,
  maxX: 98,
  minZ: 200,
  maxZ: 650
};

/* 2. Camino de acceso de pedregullo desde Rambla/Casabó hacia el circuito (it_2) */
export const OFFROAD_GRAVEL_ROAD = {
  width: 10.5,
  pts: [
    [-172, 172],
    [-188, 180],
    [-192, 202],
    [-198, 300],
    [-198, 318]
  ]
};

/* 3. Cerca de alambre perimetral remuestreada (~8 m) con apertura limpia (~16.45 m) en el ingreso de it_2 (it_4) */
export const OFFROAD_FENCE_PTS = [
  [-185, 213.5],
  [-177.48, 216.2],
  [-174.34, 221.97],
  [-171.82, 229.2],
  [-169.14, 236.62],
  [-166.72, 244.07],
  [-165.02, 251.87],
  [-161.75, 259.13],
  [-159.23, 266.71],
  [-156.12, 274.05],
  [-152.99, 281.38],
  [-150.67, 288.99],
  [-147.66, 296.37],
  [-144.63, 303.74],
  [-140.55, 310.59],
  [-136.49, 317.39],
  [-132.04, 323.93],
  [-127.88, 330.52],
  [-123.93, 337.42],
  [-119.67, 343.96],
  [-114.61, 350.09],
  [-108.47, 355.07],
  [-102.74, 360.6],
  [-96.39, 365.31],
  [-90.2, 370.29],
  [-84.71, 375.75],
  [-78.81, 380.9],
  [-73.09, 386.26],
  [-68.02, 392.21],
  [-62.77, 397.87],
  [-56.6, 402.77],
  [-51.12, 408.16],
  [-44.9, 413.03],
  [-39.3, 418.25],
  [-33.21, 423.36],
  [-26.53, 427.34],
  [-20.88, 432.99],
  [-14.65, 437.84],
  [-8.41, 442.76],
  [-1.38, 446.49],
  [5.18, 450.74],
  [12.76, 453.26],
  [20.04, 456.52],
  [27.18, 460.1],
  [33.61, 464.66],
  [40.48, 468.73],
  [48.02, 471.33],
  [55.78, 472.37],
  [61.85, 477.43],
  [69, 481],
  [75.65, 485.04],
  [81.16, 490.44],
  [88.35, 493.68],
  [93.34, 499.87],
  [96.72, 507.07],
  [97.52, 514.93],
  [96.48, 522.82],
  [96.17, 530.78],
  [96.17, 538.77],
  [95.5, 546.65],
  [93.47, 554.36],
  [92.64, 562.27],
  [89.75, 569.65],
  [87.04, 577.11],
  [84.9, 584.31],
  [79.94, 590.25],
  [78.59, 597.92],
  [74.99, 604.57],
  [70.43, 611],
  [64.58, 615.88],
  [57.99, 620.04],
  [51.5, 624.45],
  [44.82, 628.44],
  [38.35, 632.89],
  [31.36, 636.5],
  [24.38, 640.02],
  [16.57, 641.71],
  [8.61, 642.02],
  [0.63, 642.02],
  [-7.22, 643.18],
  [-14.85, 645.45],
  [-22.65, 646.37],
  [-30.51, 647.43],
  [-38.5, 647.43],
  [-46.49, 647.43],
  [-54.31, 648.78],
  [-62.3, 648.78],
  [-70.29, 648.78],
  [-78.28, 648.78],
  [-85.15, 646.08],
  [-93.14, 646.08],
  [-101.05, 645.46],
  [-108.91, 644.44],
  [-116.72, 643.37],
  [-124.32, 641.56],
  [-130.9, 637.36],
  [-138.38, 634.62],
  [-145.14, 631.2],
  [-152.81, 629.85],
  [-159.78, 626.31],
  [-167.13, 623.23],
  [-173.59, 618.73],
  [-181.16, 616.29],
  [-188.39, 613.08],
  [-194.65, 608.18],
  [-199.52, 601.96],
  [-204.32, 595.7],
  [-209.29, 589.49],
  [-212.21, 582.23],
  [-213.56, 574.41],
  [-214.92, 566.74],
  [-214.92, 558.75],
  [-214.92, 550.76],
  [-216.31, 543.09],
  [-217.62, 535.24],
  [-217.98, 527.31],
  [-219.33, 519.56],
  [-221.68, 512.13],
  [-223.75, 504.53],
  [-224.38, 496.6],
  [-225.42, 488.78],
  [-227.43, 481.05],
  [-229.79, 473.51],
  [-229.79, 465.52],
  [-229.79, 457.53],
  [-229.79, 449.54],
  [-228.84, 441.7],
  [-228.44, 433.78],
  [-228.07, 425.85],
  [-227.09, 418.02],
  [-227.09, 410.03],
  [-227.09, 402.04],
  [-227.09, 394.05],
  [-226.15, 386.14],
  [-223.28, 378.77],
  [-223.03, 370.84],
  [-221.68, 363.17],
  [-220.6, 355.29],
  [-220.33, 347.32],
  [-220.33, 339.33],
  [-220.33, 331.34],
  [-220.33, 323.36],
  [-220.33, 315.37],
  [-220.08, 307.44],
  [-216.92, 300.1],
  [-216.27, 292.24],
  [-216.05, 284.29],
  [-214.92, 276.48],
  [-214.92, 268.49],
  [-213.6, 260.72],
  [-213.07, 252.85],
  [-211.92, 245.13],
  [-209, 237.76],
  [-208.15, 229.86],
  [-208.15, 221.87],
  [-208.15, 213.88],
  [-207.28, 206.1],
  [-200.5, 208]
];

/* 4. Paddock de NPCs y puesto de inscripción (it_5) */
export const OFFROAD_NPC_ANCHOR = { x: -173.92, z: 295.44 };

/* 3 rivales dispuestos en semicírculo mirando hacia el camino de acceso oeste (-X), cada moto estacionada a ~2.1 m */
export const OFFROAD_NPC_SPOTS = [
  {
    level: 1,
    npcX: -176.5,
    npcZ: 288.5,
    npcA: -1.35,
    bikeX: -176.0,
    bikeZ: 286.4,
    bikeA: -1.48
  },
  {
    level: 2,
    npcX: -173.92,
    npcZ: 295.44,
    npcA: -1.55,
    bikeX: -173.75,
    bikeZ: 293.35,
    bikeA: -1.60
  },
  {
    level: 3,
    npcX: -176.5,
    npcZ: 302.5,
    npcA: -1.78,
    bikeX: -176.0,
    bikeZ: 304.6,
    bikeA: -1.66
  }
];

/* Caseta / cartel de inscripción junto al camino de acceso y paddock (frente mirando al Oeste hacia el acceso) */
export const OFFROAD_BOOTH_SPOT = {
  x: -187.5,
  z: 295.5,
  a: -Math.PI / 2
};

/* 8 vehículos Off-Road estacionados en el Paddock (2 autos, 2 camionetas, 2 quads, 2 motos), libres de cercas, caseta, trailer, NPCs y pista */
export const OFFROAD_PADDOCK_VEHICLES = [
  /* Autos Off-Road — bahía oeste junto al camino de acceso, mirando al Este (+X) */
  { id: 'porsche_911_dakar',    type: 'porsche_911_dakar',    x: -208.2, z: 279.5, a: Math.PI / 2 },
  { id: 'buggy_baja',           type: 'buggy_baja',           x: -208.2, z: 285.0, a: Math.PI / 2 },
  /* Camionetas Off-Road — bahía oeste frente a la caseta de inscripción, mirando al Este (+X) */
  { id: 'ford_f150_raptor',     type: 'ford_f150_raptor',     x: -208.8, z: 291.5, a: Math.PI / 2 },
  { id: 'toyota_hilux_dakar',   type: 'toyota_hilux_dakar',   x: -208.8, z: 297.5, a: Math.PI / 2 },
  /* Quads / ATVs — explanada norte del paddock, al norte de la caseta, mirando al camino/pista */
  { id: 'yamaha_raptor_700',    type: 'yamaha_raptor_700',    x: -187.5, z: 284.8, a: -Math.PI * 0.55 },
  { id: 'canam_outlander_1000', type: 'canam_outlander_1000', x: -187.5, z: 288.2, a: -Math.PI * 0.55 },
  /* Motos Off-Road — fila contigua a los quads en la explanada norte del paddock */
  { id: 'ktm_450_sxf',          type: 'ktm_450_sxf',          x: -183.2, z: 284.8, a: -Math.PI * 0.55 },
  { id: 'honda_crf450_rally',   type: 'honda_crf450_rally',   x: -183.2, z: 288.2, a: -Math.PI * 0.55 }
];

/* 5. Circuito cerrado de tierra suavizado y remuestreado (~8.97 m entre puntos, índice 0 = línea de largada/llegada) */
export const OFFROAD_TRACK_WIDTH = 10.5;

export const OFFROAD_TRACK_LOOP = [
  { x: -200.6, z: 363.12, cumDist: 0 },
  { x: -201.29, z: 372.06, cumDist: 8.97 },
  { x: -201.7, z: 381.02, cumDist: 17.94 },
  { x: -201.77, z: 389.99, cumDist: 26.91 },
  { x: -201.28, z: 398.94, cumDist: 35.87 },
  { x: -199.39, z: 407.68, cumDist: 44.82 },
  { x: -195.11, z: 415.54, cumDist: 53.76 },
  { x: -189.39, z: 422.43, cumDist: 62.72 },
  { x: -182.4, z: 428.03, cumDist: 71.67 },
  { x: -174.39, z: 432.01, cumDist: 80.62 },
  { x: -165.68, z: 434.05, cumDist: 89.56 },
  { x: -156.77, z: 435, cumDist: 98.53 },
  { x: -147.82, z: 435.62, cumDist: 107.5 },
  { x: -138.87, z: 436.19, cumDist: 116.47 },
  { x: -129.92, z: 436.78, cumDist: 125.44 },
  { x: -120.96, z: 437.32, cumDist: 134.41 },
  { x: -112, z: 437.63, cumDist: 143.38 },
  { x: -103.03, z: 437.69, cumDist: 152.35 },
  { x: -94.06, z: 437.77, cumDist: 161.32 },
  { x: -85.11, z: 438.24, cumDist: 170.28 },
  { x: -76.26, z: 439.69, cumDist: 179.25 },
  { x: -67.65, z: 442.17, cumDist: 188.21 },
  { x: -59.2, z: 445.2, cumDist: 197.18 },
  { x: -51.07, z: 448.96, cumDist: 206.14 },
  { x: -43.79, z: 454.16, cumDist: 215.09 },
  { x: -37.15, z: 460.2, cumDist: 224.06 },
  { x: -30.3, z: 465.98, cumDist: 233.03 },
  { x: -23.6, z: 471.94, cumDist: 242 },
  { x: -16.7, z: 477.67, cumDist: 250.97 },
  { x: -9.73, z: 483.32, cumDist: 259.94 },
  { x: -2.56, z: 488.71, cumDist: 268.9 },
  { x: 5.3, z: 493, cumDist: 277.86 },
  { x: 13.84, z: 495.73, cumDist: 286.82 },
  { x: 22.55, z: 497.86, cumDist: 295.79 },
  { x: 31.3, z: 499.86, cumDist: 304.76 },
  { x: 39.97, z: 502.13, cumDist: 313.73 },
  { x: 48.3, z: 505.45, cumDist: 322.69 },
  { x: 56.3, z: 509.49, cumDist: 331.66 },
  { x: 64.25, z: 513.66, cumDist: 340.63 },
  { x: 71.67, z: 518.66, cumDist: 349.58 },
  { x: 77.15, z: 525.63, cumDist: 358.45 },
  { x: 78.19, z: 534.42, cumDist: 367.31 },
  { x: 76.72, z: 543.27, cumDist: 376.27 },
  { x: 74.3, z: 551.89, cumDist: 385.23 },
  { x: 70.53, z: 560.02, cumDist: 394.19 },
  { x: 66.12, z: 567.83, cumDist: 403.16 },
  { x: 61.41, z: 575.47, cumDist: 412.13 },
  { x: 56.6, z: 583.04, cumDist: 421.1 },
  { x: 51.11, z: 590.12, cumDist: 430.06 },
  { x: 44.79, z: 596.46, cumDist: 439.02 },
  { x: 37.42, z: 601.57, cumDist: 447.98 },
  { x: 29.72, z: 606.18, cumDist: 456.95 },
  { x: 21.61, z: 609.96, cumDist: 465.91 },
  { x: 12.94, z: 612.23, cumDist: 474.87 },
  { x: 4.16, z: 614.06, cumDist: 483.84 },
  { x: -4.77, z: 614.83, cumDist: 492.8 },
  { x: -13.74, z: 614.9, cumDist: 501.77 },
  { x: -22.71, z: 614.7, cumDist: 510.74 },
  { x: -31.59, z: 613.59, cumDist: 519.69 },
  { x: -39.9, z: 610.31, cumDist: 528.62 },
  { x: -47.24, z: 605.24, cumDist: 537.54 },
  { x: -50.09, z: 596.95, cumDist: 546.31 },
  { x: -50.32, z: 587.98, cumDist: 555.28 },
  { x: -50.32, z: 579.01, cumDist: 564.25 },
  { x: -50.31, z: 570.04, cumDist: 573.22 },
  { x: -50.25, z: 561.07, cumDist: 582.19 },
  { x: -50.04, z: 552.11, cumDist: 591.16 },
  { x: -49.62, z: 543.15, cumDist: 600.13 },
  { x: -49.29, z: 534.18, cumDist: 609.1 },
  { x: -49.19, z: 525.22, cumDist: 618.07 },
  { x: -49.32, z: 516.25, cumDist: 627.03 },
  { x: -49.97, z: 507.31, cumDist: 636 },
  { x: -51.78, z: 498.54, cumDist: 644.95 },
  { x: -56.14, z: 490.78, cumDist: 653.85 },
  { x: -63.29, z: 485.43, cumDist: 662.78 },
  { x: -71.42, z: 481.67, cumDist: 671.74 },
  { x: -80.01, z: 479.1, cumDist: 680.7 },
  { x: -88.79, z: 477.32, cumDist: 689.67 },
  { x: -97.64, z: 475.8, cumDist: 698.64 },
  { x: -106.53, z: 474.65, cumDist: 707.6 },
  { x: -115.48, z: 474.06, cumDist: 716.57 },
  { x: -124.44, z: 473.86, cumDist: 725.54 },
  { x: -133.41, z: 473.84, cumDist: 734.51 },
  { x: -142.38, z: 473.88, cumDist: 743.48 },
  { x: -151.33, z: 474.46, cumDist: 752.44 },
  { x: -159.93, z: 476.88, cumDist: 761.38 },
  { x: -167.85, z: 481.06, cumDist: 770.33 },
  { x: -175.11, z: 486.3, cumDist: 779.29 },
  { x: -180.58, z: 493.33, cumDist: 788.2 },
  { x: -183.34, z: 501.83, cumDist: 797.13 },
  { x: -184.24, z: 510.74, cumDist: 806.09 },
  { x: -184.39, z: 519.71, cumDist: 815.06 },
  { x: -184.36, z: 528.68, cumDist: 824.03 },
  { x: -184.11, z: 537.64, cumDist: 833 },
  { x: -183.34, z: 546.58, cumDist: 841.97 },
  { x: -182.08, z: 555.46, cumDist: 850.93 },
  { x: -180.41, z: 564.27, cumDist: 859.9 },
  { x: -177.95, z: 572.89, cumDist: 868.86 },
  { x: -173.81, z: 580.81, cumDist: 877.8 },
  { x: -167.8, z: 587.44, cumDist: 886.75 },
  { x: -160.59, z: 592.75, cumDist: 895.71 },
  { x: -152.73, z: 597.07, cumDist: 904.68 },
  { x: -144.72, z: 601.12, cumDist: 913.64 },
  { x: -136.5, z: 604.67, cumDist: 922.6 },
  { x: -127.72, z: 606.36, cumDist: 931.54 },
  { x: -118.76, z: 606.41, cumDist: 940.5 },
  { x: -109.93, z: 604.93, cumDist: 949.45 },
  { x: -101.88, z: 601.11, cumDist: 958.36 },
  { x: -95.84, z: 594.61, cumDist: 967.24 },
  { x: -92.39, z: 586.38, cumDist: 976.17 },
  { x: -90.71, z: 577.59, cumDist: 985.12 },
  { x: -90.32, z: 568.63, cumDist: 994.08 },
  { x: -90.74, z: 559.68, cumDist: 1003.05 },
  { x: -91.77, z: 550.77, cumDist: 1012.02 },
  { x: -93.13, z: 541.9, cumDist: 1020.98 },
  { x: -94.61, z: 533.05, cumDist: 1029.95 },
  { x: -96.11, z: 524.21, cumDist: 1038.92 },
  { x: -97.6, z: 515.37, cumDist: 1047.89 },
  { x: -99.1, z: 506.52, cumDist: 1056.86 },
  { x: -100.75, z: 497.71, cumDist: 1065.83 },
  { x: -102.62, z: 488.93, cumDist: 1074.8 },
  { x: -104.61, z: 480.19, cumDist: 1083.77 },
  { x: -106.59, z: 471.44, cumDist: 1092.74 },
  { x: -108.64, z: 462.71, cumDist: 1101.71 },
  { x: -111.2, z: 454.12, cumDist: 1110.68 },
  { x: -114.4, z: 445.74, cumDist: 1119.64 },
  { x: -117.87, z: 437.47, cumDist: 1128.61 },
  { x: -121.31, z: 429.18, cumDist: 1137.58 },
  { x: -124.8, z: 420.92, cumDist: 1146.55 },
  { x: -128.64, z: 412.82, cumDist: 1155.52 },
  { x: -132.19, z: 404.58, cumDist: 1164.49 },
  { x: -135.36, z: 396.19, cumDist: 1173.46 },
  { x: -138.16, z: 387.67, cumDist: 1182.42 },
  { x: -140.39, z: 378.98, cumDist: 1191.39 },
  { x: -142.68, z: 370.31, cumDist: 1200.36 },
  { x: -145.09, z: 361.68, cumDist: 1209.33 },
  { x: -148.33, z: 353.32, cumDist: 1218.29 },
  { x: -152.56, z: 345.42, cumDist: 1227.25 },
  { x: -157.59, z: 337.99, cumDist: 1236.22 },
  { x: -163.26, z: 331.05, cumDist: 1245.18 },
  { x: -170.05, z: 325.24, cumDist: 1254.13 },
  { x: -178.35, z: 322.08, cumDist: 1263 },
  { x: -187.08, z: 323.54, cumDist: 1271.85 },
  { x: -194.42, z: 328.6, cumDist: 1280.77 },
  { x: -198.76, z: 336.3, cumDist: 1289.61 },
  { x: -199.58, z: 345.21, cumDist: 1298.56 },
  { x: -199.91, z: 354.17, cumDist: 1307.53 }
];

export const OFFROAD_TRACK_LENGTH = 1316.49;

/* Helper interno para muestrear posición y tangente en cualquier distancia s del circuito cerrado */
export function sampleOffroadLoopAtDist(dist) {
  const n = OFFROAD_TRACK_LOOP.length;
  const L = OFFROAD_TRACK_LENGTH;
  let d = dist % L;
  if (d < 0) d += L;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (OFFROAD_TRACK_LOOP[mid].cumDist <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = OFFROAD_TRACK_LOOP[lo];
  const b = OFFROAD_TRACK_LOOP[(lo + 1) % n];
  const nextDist = lo === n - 1 ? L : b.cumDist;
  const span = Math.max(1e-4, nextDist - a.cumDist);
  const t = (d - a.cumDist) / span;
  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const dirX = dx / len;
  const dirZ = dz / len;
  return {
    x: +x.toFixed(3),
    z: +z.toFixed(3),
    dirX: +dirX.toFixed(5),
    dirZ: +dirZ.toFixed(5),
    heading: +Math.atan2(dirX, dirZ).toFixed(5)
  };
}

/* 6. Línea de largada / llegada (convención de vehículos del juego: fwd = (sin(a), cos(a)), heading = atan2(dirX, dirZ)) */
const _startSample = sampleOffroadLoopAtDist(0);
export const OFFROAD_START_LINE = {
  x: OFFROAD_TRACK_LOOP[0].x,
  z: OFFROAD_TRACK_LOOP[0].z,
  dirX: _startSample.dirX,
  dirZ: _startSample.dirZ,
  heading: _startSample.heading
};

/* 7. 12 checkpoints espaciados uniformemente (0..10 a lo largo del circuito; 11 = línea de meta/vuelta en índice 0) */
export const OFFROAD_CHECKPOINTS = Array.from({ length: 12 }, (_, idx) => {
  if (idx === 11) {
    return {
      idx: 11,
      x: OFFROAD_START_LINE.x,
      z: OFFROAD_START_LINE.z,
      dirX: OFFROAD_START_LINE.dirX,
      dirZ: OFFROAD_START_LINE.dirZ,
      dist: OFFROAD_TRACK_LENGTH,
      radius: 13
    };
  }
  const dist = +(((idx + 1) / 12) * OFFROAD_TRACK_LENGTH).toFixed(2);
  const s = sampleOffroadLoopAtDist(dist);
  return {
    idx,
    x: s.x,
    z: s.z,
    dirX: s.dirX,
    dirZ: s.dirZ,
    dist,
    radius: 13
  };
});

/* 8. 8 posiciones escalonadas en grilla (2 columnas × 4 filas) detrás de OFFROAD_START_LINE sobre la recta plana */
export const OFFROAD_GRID_SLOTS = Array.from({ length: 8 }, (_, slotIdx) => {
  const row = slotIdx >> 1;
  const col = slotIdx & 1; // 0 = izquierda, 1 = derecha
  const backDist = 3.6 + row * 5.2 + (col === 1 ? 1.5 : 0);
  const s = sampleOffroadLoopAtDist(OFFROAD_TRACK_LENGTH - backDist);
  /* Vector lateral derecho del chasis: (cos(a), -sin(a)) = (dirZ, -dirX) */
  const rightX = s.dirZ;
  const rightZ = -s.dirX;
  const latOff = col === 0 ? -2.15 : 2.15;
  return {
    x: +(s.x + rightX * latOff).toFixed(2),
    z: +(s.z + rightZ * latOff).toFixed(2),
    a: s.heading
  };
});

/* 9. 7 rampas de tierra diferenciadas integradas sobre tramos rectos del circuito:
 *    kicker, tabletop, double (Pro MX), whoops (6 lomos), stepup, big y camelback */
export const OFFROAD_RAMPS = [
  {
    id: 'ramp_1',
    name: 'Kicker Inicial',
    kind: 'kicker',
    x: -30.3,
    z: 465.98,
    dirX: 0.7557,
    dirZ: 0.655,
    length: 14.5,
    width: 10.6,
    height: 1.85,
    flatTop: 0
  },
  {
    id: 'ramp_2',
    name: 'Meseta del Este',
    kind: 'tabletop',
    x: 31.3,
    z: 499.86,
    dirX: 0.9712,
    dirZ: 0.2381,
    length: 25,
    width: 10.6,
    height: 2.1,
    flatTop: 11.0
  },
  {
    id: 'ramp_3',
    name: 'Doble Pro del Sur',
    kind: 'double',
    x: -7.2,
    z: 614.8,
    dirX: -0.9996,
    dirZ: 0.028,
    length: 34,
    width: 10.8,
    height: 2.7,
    landingHeight: 2.45,
    takeoffPeak: -7.2,
    gapStart: -4.6,
    gapEnd: 1.2,
    landingPeak: 4.0,
    flatTop: 0
  },
  {
    id: 'ramp_4',
    name: 'Whoops de la Recta Norte',
    kind: 'whoops',
    x: -50.0,
    z: 552.1,
    dirX: 0.0354,
    dirZ: -0.9994,
    length: 35,
    width: 10.8,
    height: 0.9,
    bumps: 6,
    flatTop: 0
  },
  {
    id: 'ramp_5',
    name: 'Step-Up del Oeste',
    kind: 'stepup',
    x: -184.11,
    z: 537.64,
    dirX: 0.0572,
    dirZ: 0.9984,
    length: 28,
    width: 10.6,
    height: 2.85,
    takeoffHeight: 1.95,
    flatTop: 5.0
  },
  {
    id: 'ramp_6',
    name: 'Gran Salto de la Loma',
    kind: 'big',
    x: -93.13,
    z: 541.9,
    dirX: -0.1585,
    dirZ: -0.9874,
    length: 28,
    width: 10.8,
    height: 2.95,
    flatTop: 0
  },
  {
    id: 'ramp_7',
    name: 'Camello del Paddock',
    kind: 'camelback',
    x: -140.39,
    z: 378.98,
    dirX: -0.2522,
    dirZ: -0.9677,
    length: 26,
    width: 10.6,
    height: 1.75,
    firstPeakHeight: 1.55,
    flatTop: 0
  }
];

/* 10. 6 peraltes reales de motocross en las curvas cerradas clave (relieve 3D + apoyo lateral físico) */
export const OFFROAD_BERMS = [
  { id: 'berm_1', name: 'Peralte Curva 1 SO',    distStart: 36,   distEnd: 94,   outerSign:  1, height: 1.75 },
  { id: 'berm_2', name: 'Peralte Horquilla Este', distStart: 334,  distEnd: 392,  outerSign: -1, height: 2.05 },
  { id: 'berm_3', name: 'Peralte Curva Sur-Oeste',distStart: 516,  distEnd: 560,  outerSign: -1, height: 2.05 },
  { id: 'berm_4', name: 'Peralte Curva Norte',    distStart: 632,  distEnd: 678,  outerSign:  1, height: 1.85 },
  { id: 'berm_5', name: 'Peralte Curva Sur Baja', distStart: 932,  distEnd: 990,  outerSign:  1, height: 1.95 },
  { id: 'berm_6', name: 'Peralte Horquilla Final',distStart: 1240, distEnd: 1292, outerSign:  1, height: 2.10 }
];

/* Precomputar bounding boxes rápidos por rampa para consultas O(1) en todo el mapa */
const _RAMP_CACHE = OFFROAD_RAMPS.map(r => {
  const halfL = r.length * 0.5;
  const halfW = r.width * 0.5;
  const outerW = halfW + 2.8;
  const reach = Math.hypot(halfL + 1.0, outerW);
  return {
    r,
    halfL,
    halfW,
    outerW,
    minX: r.x - reach,
    maxX: r.x + reach,
    minZ: r.z - reach,
    maxZ: r.z + reach
  };
});

/* Precomputar arcos muestreados y bounding boxes rápidos por peralte (consultas O(1) fuera de cada curva) */
const _BERM_INNER_START = -3.2;  /* empieza a levantarse suavemente pasado el tercio interno de la pista */
const _BERM_CREST_START = 5.55;  /* borde exterior de la pista (~18°-22° de apoyo máximo) */
const _BERM_CREST_END = 6.35;    /* corona natural de tierra del peralte */
const _BERM_BACK_END = 11.2;     /* talud exterior volviendo al nivel del pasto */

const _BERM_CACHE = OFFROAD_BERMS.map(b => {
  const span = Math.max(8, b.distEnd - b.distStart);
  const segCount = Math.max(12, Math.round(span / 3.0));
  const samples = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i <= segCount; i++) {
    const u = i / segCount;
    const d = b.distStart + u * span;
    const s = sampleOffroadLoopAtDist(d);
    samples.push({ x: s.x, z: s.z, dirX: s.dirX, dirZ: s.dirZ, u });
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }
  const pad = _BERM_BACK_END + 2.5;
  return {
    b,
    samples,
    segCount,
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad
  };
});

/* Precomputar segmentos del camino de pedregullo y del circuito para consultas rápidas */
const _GRAVEL_SEGS = [];
for (let i = 0; i < OFFROAD_GRAVEL_ROAD.pts.length - 1; i++) {
  const a = OFFROAD_GRAVEL_ROAD.pts[i];
  const b = OFFROAD_GRAVEL_ROAD.pts[i + 1];
  _GRAVEL_SEGS.push([a[0], a[1], b[0], b[1]]);
}

const _TRACK_SEGS = [];
for (let i = 0; i < OFFROAD_TRACK_LOOP.length; i++) {
  const a = OFFROAD_TRACK_LOOP[i];
  const b = OFFROAD_TRACK_LOOP[(i + 1) % OFFROAD_TRACK_LOOP.length];
  _TRACK_SEGS.push([a.x, a.z, b.x, b.z]);
}

/* ===== FUNCIONES AUXILIARES DE TERRENO, RELIEVE, RAMPAS Y SUPERFICIE ===== */

export function isPointInOffroadPeninsula(x, z) {
  if (x < -232.1 || x > 98.1 || z < 199.9 || z > 650.1) return false;
  const poly = OFFROAD_PENINSULA_POLY;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = ((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/* Distancia firmada al polígono de la península Off-Road (< 0 adentro, > 0 afuera) */
export function offroadPeninsulaSignedDist(x, z) {
  /* Aproximación rápida y continua muy lejos de la península para ahorrar CPU en todo el resto del mapa */
  if (x < -310 || x > 180 || z < 120 || z > 730) {
    const dx = x < -232 ? -232 - x : (x > 98 ? x - 98 : 0);
    const dz = z < 200 ? 200 - z : (z > 650 ? z - 650 : 0);
    return Math.hypot(dx, dz);
  }
  const poly = OFFROAD_PENINSULA_POLY;
  let minD2 = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const d2 = pointToSegDistSq(x, z, xj, zj, xi, zi);
    if (d2 < minD2) minD2 = d2;
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) {
      inside = !inside;
    }
  }
  const d = Math.sqrt(minD2);
  return inside ? -d : d;
}

function minDistToGravelRoad(x, z) {
  let minD2 = Infinity;
  for (let i = 0; i < _GRAVEL_SEGS.length; i++) {
    const s = _GRAVEL_SEGS[i];
    const d2 = pointToSegDistSq(x, z, s[0], s[1], s[2], s[3]);
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

/* Lomas y dunas suaves (~0..2.4 m) dentro de la península, niveladas a 0 en bordes, paddock, largada y camino de pedregullo */
export function getOffroadReliefOffset(x, z) {
  if (x < -235 || x > 100 || z < 200 || z > 652) return 0;
  const sd = offroadPeninsulaSignedDist(x, z);
  if (sd >= 0) return 0;

  /* Desvanecer suavemente en el perímetro costero y en el cuello Norte de entrada */
  const edgeFade = smoothstep(0, 26, -sd);
  const neckFade = smoothstep(208, 255, z);
  let mask = edgeFade * neckFade;
  if (mask <= 0.001) return 0;

  /* Aplanar paddock de NPCs, caseta de inscripción y recta de largada/grilla */
  const dNpc = Math.hypot(x - OFFROAD_NPC_ANCHOR.x, z - OFFROAD_NPC_ANCHOR.z);
  mask *= smoothstep(18, 36, dNpc);
  if (mask <= 0.001) return 0;

  const dBooth = Math.hypot(x - OFFROAD_BOOTH_SPOT.x, z - OFFROAD_BOOTH_SPOT.z);
  mask *= smoothstep(14, 28, dBooth);
  if (mask <= 0.001) return 0;

  /* Aplanar bahía oeste de exhibición de vehículos Off-Road del paddock */
  const dWestBay = Math.hypot(x - (-208.5), z - 288.5);
  mask *= smoothstep(14, 26, dWestBay);
  if (mask <= 0.001) return 0;

  const dStart = Math.hypot(x - (-199.8), z - 353.0);
  mask *= smoothstep(22, 40, dStart);
  if (mask <= 0.001) return 0;

  /* Aplanar a lo largo del camino de acceso de pedregullo */
  if (x < -160 && z < 340) {
    const dGravel = minDistToGravelRoad(x, z);
    mask *= smoothstep(8.5, 22.0, dGravel);
    if (mask <= 0.001) return 0;
  }

  /* Suavizar levemente en los 2 cruces en X del circuito para que queden planos y legibles */
  const dCross1 = Math.hypot(x - (-120.0), z - 437.5);
  const dCross2 = Math.hypot(x - (-105.0), z - 475.0);
  mask *= 0.35 + 0.65 * smoothstep(8, 22, Math.min(dCross1, dCross2));

  /* Relieve ondulado suave estilo dunas/lomas de motocross (máx ~2.45 m) */
  const dune1 = 1.05 + 0.72 * Math.sin(x * 0.023 + 0.45) * Math.cos(z * 0.021 - 0.55);
  const dune2 = 0.48 * Math.cos((x - z) * 0.016 + 1.05);
  const dune3 = 0.24 * Math.sin(x * 0.048 + z * 0.042 + 0.3);
  const raw = Math.max(0, Math.min(2.5, dune1 + dune2 + dune3));
  return raw * mask;
}

/* Perfil longitudinal exacto (en metros, >= 0) de cualquiera de los 7 tipos de rampa en el offset s ∈ [-L/2, +L/2] */
export function getOffroadRampLongHeight(r, s) {
  const halfL = r.length * 0.5;
  if (s <= -halfL || s >= halfL) return 0;

  if (r.kind === 'double') {
    /* Doble Pro Motocross: kicker firme -> caída trasera al hueco profundo -> cara frontal (casing) -> recepción larga */
    const sTake = r.takeoffPeak != null ? r.takeoffPeak : -7.2;
    const sGapA = r.gapStart != null ? r.gapStart : -4.6;
    const sGapB = r.gapEnd != null ? r.gapEnd : 1.2;
    const sLand = r.landingPeak != null ? r.landingPeak : 4.0;
    const hLand = r.landingHeight != null ? r.landingHeight : r.height * 0.9;
    if (s <= sTake) {
      const u = (s + halfL) / Math.max(1.0, sTake + halfL);
      return r.height * Math.pow(u, 1.58);
    }
    if (s <= sGapA) {
      return r.height * (1.0 - smoothstep(sTake, sGapA, s));
    }
    if (s < sGapB) {
      return 0;
    }
    if (s <= sLand) {
      return hLand * smoothstep(sGapB, sLand, s);
    }
    return hLand * (1.0 - smoothstep(sLand, halfL, s));
  }

  if (r.kind === 'whoops') {
    /* Sección ondulada de 6 lomos de burro de motocross (C1 en entrada/salida, crestas firmes y valles marcados) */
    const u = (s + halfL) / Math.max(1.0, r.length);
    const bumps = r.bumps || 6;
    const wave = 0.5 * (1.0 - Math.cos(Math.PI * 2 * bumps * u));
    const shaped = Math.pow(wave, 1.15);
    const env = 0.82 + 0.18 * Math.sin(Math.PI * u);
    return r.height * shaped * env;
  }

  if (r.kind === 'stepup') {
    /* Step-Up: despegue hacia una meseta/recepción más alta que la rampa de salida */
    const sTake = -5.5;
    const sDip = -2.2;
    const sDeckA = 2.0;
    const sDeckB = 7.0;
    const hTake = r.takeoffHeight != null ? r.takeoffHeight : r.height * 0.68;
    const hDip = 0.65;
    if (s <= sTake) {
      const u = (s + halfL) / Math.max(1.0, sTake + halfL);
      return hTake * Math.pow(u, 1.52);
    }
    if (s <= sDip) {
      return hTake + (hDip - hTake) * smoothstep(sTake, sDip, s);
    }
    if (s <= sDeckA) {
      return hDip + (r.height - hDip) * smoothstep(sDip, sDeckA, s);
    }
    if (s <= sDeckB) {
      return r.height;
    }
    return r.height * (1.0 - smoothstep(sDeckB, halfL, s));
  }

  if (r.kind === 'camelback') {
    /* Camello / doble suave: dos lomas conectadas con valle intermedio fluido */
    const s1 = -6.2;
    const sMid = -0.4;
    const s2 = 5.2;
    const h1 = r.firstPeakHeight != null ? r.firstPeakHeight : r.height * 0.88;
    const hMid = 0.55;
    if (s <= s1) {
      const u = (s + halfL) / Math.max(1.0, s1 + halfL);
      return h1 * Math.pow(u, 1.45);
    }
    if (s <= sMid) {
      return h1 + (hMid - h1) * smoothstep(s1, sMid, s);
    }
    if (s <= s2) {
      return hMid + (r.height - hMid) * smoothstep(sMid, s2, s);
    }
    return r.height * (1.0 - smoothstep(s2, halfL, s));
  }

  if (r.kind === 'tabletop' && r.flatTop > 0) {
    const halfFlat = r.flatTop * 0.5;
    const rampSpan = Math.max(1.5, halfL - halfFlat);
    if (s < -halfFlat) {
      const u = (s + halfL) / rampSpan;
      return r.height * Math.pow(u, 1.48);
    }
    if (s <= halfFlat) {
      return r.height;
    }
    const v = (s - halfFlat) / rampSpan;
    return r.height * (1.0 - (v * v * (3 - 2 * v)));
  }

  if (r.kind === 'kicker') {
    /* Salto asimétrico / kicker rápido: despegue corto y picante (30%) + recepción larga y suave (70%) */
    const sPeak = -0.20 * r.length;
    const takeSpan = sPeak + halfL;
    const landSpan = halfL - sPeak;
    if (s <= sPeak) {
      const u = (s + halfL) / Math.max(1.0, takeSpan);
      return r.height * Math.pow(u, 1.65);
    }
    const v = (s - sPeak) / Math.max(1.0, landSpan);
    return r.height * (1.0 - (v * v * (3 - 2 * v)));
  }

  /* Gran Salto ('big') y fallback: kicker progresivo largo y aterrizaje tendido */
  const sPeak = -0.08 * r.length;
  const takeSpan = sPeak + halfL;
  const landSpan = halfL - sPeak;
  if (s <= sPeak) {
    const u = (s + halfL) / Math.max(1.0, takeSpan);
    return r.height * Math.pow(u, 1.52);
  }
  const v = (s - sPeak) / Math.max(1.0, landSpan);
  return r.height * (1.0 - (v * v * (3 - 2 * v)));
}

/* Altura analítica suave (>= 0) de las 7 rampas de tierra sobre el terreno base (100% compartida por malla y física) */
export function getOffroadRampElevation(x, z) {
  if (x < -206 || x > 96 || z < 355 || z > 638) return 0;
  let maxH = 0;
  for (let i = 0; i < _RAMP_CACHE.length; i++) {
    const c = _RAMP_CACHE[i];
    if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    const r = c.r;
    const rx = x - r.x;
    const rz = z - r.z;
    const s = rx * r.dirX + rz * r.dirZ;
    if (s <= -c.halfL || s >= c.halfL) continue;
    const lat = Math.abs(rx * (-r.dirZ) + rz * r.dirX);
    if (lat >= c.outerW) continue;

    /* Perfil lateral: plano sobre el ancho útil de la pista y talud de tierra suave hacia los bordes */
    const latFactor = lat <= c.halfW * 0.90 ? 1.0 : (1.0 - smoothstep(c.halfW * 0.90, c.outerW, lat));
    if (latFactor <= 0.0001) continue;

    const h = getOffroadRampLongHeight(r, s) * latFactor;
    if (h > maxH) maxH = h;
  }
  return maxH;
}

/* Consulta detallada del peralte (elevación, ángulo de apoyo y dirección hacia el interior de la curva) */
export function getOffroadBermInfo(x, z) {
  if (x < -222 || x > 98 || z < 306 || z > 632) return null;
  let best = null;
  for (let i = 0; i < _BERM_CACHE.length; i++) {
    const c = _BERM_CACHE[i];
    if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    const pts = c.samples;
    let minD2 = Infinity;
    let bestSeg = -1;
    let bestT = 0;
    for (let j = 0; j < c.segCount; j++) {
      const a = pts[j];
      const b = pts[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 1e-8 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const qx = a.x + t * dx;
      const qz = a.z + t * dz;
      const ex = x - qx;
      const ez = z - qz;
      const d2 = ex * ex + ez * ez;
      if (d2 < minD2) {
        minD2 = d2;
        bestSeg = j;
        bestT = t;
      }
    }
    if (bestSeg < 0 || minD2 > _BERM_BACK_END * _BERM_BACK_END) continue;

    const a = pts[bestSeg];
    const b = pts[bestSeg + 1];
    const u = a.u + (b.u - a.u) * bestT;
    const longFade = smoothstep(0.0, 0.22, u) * (1.0 - smoothstep(0.76, 1.0, u));
    if (longFade <= 0.0005) continue;

    const cx = a.x + (b.x - a.x) * bestT;
    const cz = a.z + (b.z - a.z) * bestT;
    let dirX = a.dirX + (b.dirX - a.dirX) * bestT;
    let dirZ = a.dirZ + (b.dirZ - a.dirZ) * bestT;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;

    /* Normal lateral n = (-dirZ, dirX); outerSign (+1/-1) apunta hacia el borde exterior de la curva */
    const nx = -dirZ;
    const nz = dirX;
    const lat = (x - cx) * nx + (z - cz) * nz;
    const outerLat = lat * c.b.outerSign;
    if (outerLat <= _BERM_INNER_START || outerLat >= _BERM_BACK_END) continue;

    const maxH = c.b.height * longFade;
    let elev = 0;
    let slope = 0;
    const spanW = _BERM_CREST_START - _BERM_INNER_START;

    if (outerLat <= _BERM_CREST_START) {
      const w = (outerLat - _BERM_INNER_START) / spanW;
      elev = maxH * Math.pow(w, 1.55);
      /* Derivada analítica dh/d(outerLat) para el apoyo lateral en física (tan del ángulo de peralte) */
      slope = maxH * 1.55 * Math.pow(Math.max(0.0001, w), 0.55) / spanW;
    } else if (outerLat <= _BERM_CREST_END) {
      elev = maxH;
      slope = 0.08 * longFade;
    } else {
      elev = maxH * (1.0 - smoothstep(_BERM_CREST_END, _BERM_BACK_END, outerLat));
      slope = 0;
    }

    if (elev > (best ? best.elevation : 0)) {
      /* Vector hacia el INTERIOR de la curva (dirección en que el peralte empuja/sostiene al vehículo) */
      best = {
        id: c.b.id,
        elevation: elev,
        slope,
        outerLat,
        longFade,
        inwardX: -nx * c.b.outerSign,
        inwardZ: -nz * c.b.outerSign
      };
    }
  }
  return best;
}

/* Altura analítica (>= 0) de los 6 peraltes de motocross (compartida por terreno, pista, mallas y física) */
export function getOffroadBermElevation(x, z) {
  const info = getOffroadBermInfo(x, z);
  return info ? info.elevation : 0;
}

/* Devuelve true si (x, z) cae bajo la huella de una rampa o peralte esculpido de alta resolución
 * (usado por la malla gruesa de terreno para no atravesar huecos de doble/whoops ni concavidades de peraltes) */
export function isPointInOffroadSculptFootprint(x, z) {
  if (x < -224 || x > 100 || z < 304 || z > 640) return false;
  for (let i = 0; i < _RAMP_CACHE.length; i++) {
    const c = _RAMP_CACHE[i];
    if (x < c.minX - 3.5 || x > c.maxX + 3.5 || z < c.minZ - 3.5 || z > c.maxZ + 3.5) continue;
    const r = c.r;
    const rx = x - r.x;
    const rz = z - r.z;
    const s = rx * r.dirX + rz * r.dirZ;
    const lat = Math.abs(rx * (-r.dirZ) + rz * r.dirX);
    if (Math.abs(s) <= c.halfL + 3.0 && lat <= c.outerW + 2.5) return true;
  }
  if (getOffroadBermElevation(x, z) > 0.02) return true;
  return false;
}

/* Consulta rápida de tipo de superficie en la zona Off-Road */
export function getOffroadSurfaceAt(x, z) {
  if (x < -240 || x > 105 || z < 164 || z > 656) return null;

  /* 1. Circuito de tierra (it_6) */
  if (x >= -212 && x <= 88 && z >= 312 && z <= 624) {
    const trackHalf = OFFROAD_TRACK_WIDTH * 0.5 + 0.55;
    const trackHalfSq = trackHalf * trackHalf;
    for (let i = 0; i < _TRACK_SEGS.length; i++) {
      const s = _TRACK_SEGS[i];
      if (pointToSegDistSq(x, z, s[0], s[1], s[2], s[3]) <= trackHalfSq) {
        return 'dirt_track';
      }
    }
  }

  /* 2. Camino de acceso de pedregullo (it_2) y explanada de paddock */
  if (x >= -208 && x <= -162 && z >= 166 && z <= 326) {
    const gravHalf = OFFROAD_GRAVEL_ROAD.width * 0.5 + 0.45;
    if (minDistToGravelRoad(x, z) <= gravHalf) return 'gravel';
    /* Explanada de pedregullo que conecta el acceso con la caseta y los 3 NPCs */
    if (x >= -196 && x <= -168 && z >= 282 && z <= 310) {
      const dPad = Math.hypot((x - (-182)) / 14.5, (z - 295.5) / 14.5);
      if (dPad <= 1.0) return 'gravel';
    }
  }

  /* 3. Terreno verde de la península Off-Road (it_1) */
  if (isPointInOffroadPeninsula(x, z)) return 'grass';

  return null;
}

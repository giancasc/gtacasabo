/* ===== src/treesData.js — Metadatos síncronos del catálogo de 10 árboles low-poly GLB ===== */

export const TREE_DEFS = [
  {
    id: 'arbol_viejo_enorme',
    name: 'Árbol Añoso Gigante',
    icon: '🌳',
    glb: 'assets/models/arboles/arbol_viejo_enorme.glb',
    width: 12.4,
    depth: 11.95,
    height: 12.75,
    colliderRadius: 0.92,
    doubleSide: false,
    windScale: 0.72,
    scaleRange: [0.88, 1.18],
    palette: ['#2b692d', '#337532', '#265c29', '#3d7d34', '#2e6f35']
  },
  {
    id: 'ombu_centenario',
    name: 'Ombú Centenario',
    icon: '🌳',
    glb: 'assets/models/arboles/ombu_centenario.glb',
    width: 14.7,
    depth: 13.66,
    height: 11.28,
    colliderRadius: 1.42,
    doubleSide: false,
    windScale: 0.58,
    scaleRange: [0.85, 1.16],
    palette: ['#245e27', '#2b6a2c', '#1f5323', '#317232']
  },
  {
    id: 'arbol_barrio_a',
    name: 'Árbol de Barrio Frondoso',
    icon: '🌳',
    glb: 'assets/models/arboles/arbol_barrio_a.glb',
    width: 5.48,
    depth: 5.05,
    height: 7.36,
    colliderRadius: 0.38,
    doubleSide: false,
    windScale: 0.92,
    scaleRange: [0.82, 1.18],
    palette: ['#348236', '#3f913c', '#2e7532', '#4c9a3f', '#57943b', '#3a7f37']
  },
  {
    id: 'arbol_barrio_b',
    name: 'Árbol de Barrio Inclinado',
    icon: '🌳',
    glb: 'assets/models/arboles/arbol_barrio_b.glb',
    width: 5.34,
    depth: 4.58,
    height: 8.65,
    colliderRadius: 0.35,
    doubleSide: false,
    windScale: 0.95,
    scaleRange: [0.80, 1.16],
    palette: ['#3f8c39', '#4d9b40', '#337b35', '#5da141', '#488c38'],
    autumnPalette: ['#d48b28', '#e0a536', '#c46d24', '#cf7d2b', '#b8862b']
  },
  {
    id: 'arbol_chico_joven',
    name: 'Arbolito Joven',
    icon: '🌱',
    glb: 'assets/models/arboles/arbol_chico_joven.glb',
    width: 2.53,
    depth: 2.18,
    height: 4.21,
    colliderRadius: 0.22,
    doubleSide: false,
    windScale: 1.05,
    scaleRange: [0.76, 1.18],
    palette: ['#4ca140', '#58ad45', '#40913b', '#66b249']
  },
  {
    id: 'arbusto_arbolito',
    name: 'Arbolito Bajo / Matorral',
    icon: '🌿',
    glb: 'assets/models/arboles/arbusto_arbolito.glb',
    width: 2.69,
    depth: 2.82,
    height: 2.85,
    colliderRadius: 0,
    doubleSide: false,
    windScale: 0.95,
    scaleRange: [0.75, 1.25],
    palette: ['#448236', '#518e3b', '#3b7330', '#5d913e', '#6b8c3b']
  },
  {
    id: 'eucalipto_alto',
    name: 'Eucalipto Alto',
    icon: '🌲',
    glb: 'assets/models/arboles/eucalipto_alto.glb',
    width: 7.65,
    depth: 7.63,
    height: 16.35,
    colliderRadius: 0.50,
    doubleSide: false,
    windScale: 1.18,
    scaleRange: [0.85, 1.18],
    palette: ['#467c6a', '#528a77', '#3c6e5f', '#4e8268', '#5b917c']
  },
  {
    id: 'pino_alto',
    name: 'Pino Costero',
    icon: '🌲',
    glb: 'assets/models/arboles/pino_alto.glb',
    width: 5.53,
    depth: 5.48,
    height: 11.30,
    colliderRadius: 0.42,
    doubleSide: false,
    windScale: 0.78,
    scaleRange: [0.82, 1.18],
    palette: ['#1f5930', '#266838', '#1a4d2a', '#2c703c']
  },
  {
    id: 'jacaranda',
    name: 'Jacarandá / Ornamental',
    icon: '🌸',
    glb: 'assets/models/arboles/jacaranda.glb',
    width: 8.55,
    depth: 8.87,
    height: 8.34,
    colliderRadius: 0.45,
    doubleSide: false,
    windScale: 0.95,
    scaleRange: [0.84, 1.14],
    palette: ['#845ec9', '#9470d6', '#744eb8', '#9e7ce0'],
    pinkPalette: ['#d85a9a', '#e573b3', '#c74b8b', '#e36aa6'],
    autumnPalette: ['#d48b28', '#e0a536', '#c46d24', '#cf7d2b'],
    greenPalette: ['#3c883a', '#489640', '#327834']
  },
  {
    id: 'palmera_costera',
    name: 'Palmera Costera',
    icon: '🌴',
    glb: 'assets/models/arboles/palmera_costera.glb',
    width: 6.30,
    depth: 6.43,
    height: 9.37,
    colliderRadius: 0.36,
    doubleSide: true,
    windScale: 1.38,
    scaleRange: [0.84, 1.16],
    palette: ['#3b8c3b', '#479c43', '#317a33', '#52a346']
  }
];

export const TREE_BY_ID = Object.fromEntries(TREE_DEFS.map(d => [d.id, d]));

export function resolveTreeDef(modelId) {
  if (modelId && TREE_BY_ID[modelId]) return TREE_BY_ID[modelId];
  return TREE_BY_ID.arbol_barrio_a;
}

/* Perfiles ponderados por zona para distribución orgánica en el mapa */
export const TREE_ZONE_WEIGHTS = {
  /* Veredas y lotes del barrio: mayoría medianos y chicos, algún jacarandá u otoño, pocos gigantes */
  street: [
    ['arbol_barrio_a', 30],
    ['arbol_barrio_b', 24],
    ['arbol_chico_joven', 22],
    ['arbusto_arbolito', 7],
    ['jacaranda', 8],
    ['arbol_viejo_enorme', 6],
    ['pino_alto', 3]
  ],
  /* Quintas, jardines grandes y esquinas amplias */
  quinta: [
    ['arbol_barrio_a', 24],
    ['arbol_barrio_b', 18],
    ['arbol_viejo_enorme', 20],
    ['ombu_centenario', 8],
    ['jacaranda', 12],
    ['arbol_chico_joven', 10],
    ['eucalipto_alto', 5],
    ['pino_alto', 3]
  ],
  /* Plazas y parques barriales */
  plaza: [
    ['arbol_viejo_enorme', 22],
    ['ombu_centenario', 14],
    ['jacaranda', 16],
    ['arbol_barrio_a', 20],
    ['arbol_barrio_b', 14],
    ['arbol_chico_joven', 10],
    ['arbusto_arbolito', 4]
  ],
  /* Laderas naturales del Cerro: mezcla rica con viejos enormes, eucaliptos altos, pinos, medianos y chicos */
  cerro: [
    ['arbol_barrio_b', 18],
    ['arbol_barrio_a', 14],
    ['eucalipto_alto', 16],
    ['arbol_viejo_enorme', 14],
    ['arbol_chico_joven', 14],
    ['arbusto_arbolito', 10],
    ['pino_alto', 9],
    ['ombu_centenario', 5]
  ],
  /* Enriquecimiento liviano en laderas del Cerro: arbolitos jóvenes y matorrales bajos */
  cerro_scrub: [
    ['arbusto_arbolito', 56],
    ['arbol_chico_joven', 36],
    ['pino_alto', 8]
  ]
};

export function pickWeightedTreeId(zone, randFn) {
  const list = TREE_ZONE_WEIGHTS[zone] || TREE_ZONE_WEIGHTS.street;
  let total = 0;
  for (let i = 0; i < list.length; i++) total += list[i][1];
  let r = randFn() * total;
  for (let i = 0; i < list.length; i++) {
    r -= list[i][1];
    if (r <= 0) return list[i][0];
  }
  return list[0][0];
}

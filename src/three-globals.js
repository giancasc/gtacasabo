/* ===== src/three-globals.js — Expone Three.js local (r187) y GLTFLoader en globalThis.THREE ===== */
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

globalThis.THREE = Object.assign({}, THREE_NS, { GLTFLoader });

if (globalThis.__WEBGPU) globalThis.TSL = await import('../vendor/three/three.tsl.js');

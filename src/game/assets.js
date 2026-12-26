import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export const MODEL_MANIFEST = [
  { key: 'auto_rickshaw', url: '/models/auto_rickshaw.glb', label: 'Indian Auto-Rickshaw' },
  { key: 'ferrari', url: '/models/ferrari.glb', label: 'Hero Supercar' },
  { key: 'indian_bus', url: '/models/indian_bus.glb', label: 'Indian Tourist Bus' },
  { key: 'scooter', url: '/models/scooter.glb', label: 'Commuter Scooter' },
  { key: 'taxi', url: '/models/taxi.glb', label: 'City Taxi' },
  { key: 'suv', url: '/models/suv.glb', label: 'Luxury SUV' },
  { key: 'sedan_sport', url: '/models/sedan_sport.glb', label: 'Sport Sedan' },
  { key: 'player', url: '/models/civilian_player.glb', label: 'Civilian Protagonist' },
  { key: 'npc_man', url: '/models/npc_man.glb', label: 'Civilian Man NPC' },
  { key: 'npc_male_casual', url: '/models/npc_male_casual.glb', label: 'Realistic Casual Male' },
  { key: 'npc_woman', url: '/models/npc_woman.glb', label: 'Civilian Woman NPC' },
  { key: 'npc_biz_woman', url: '/models/npc_biz_woman.glb', label: 'Office Woman NPC' },
  { key: 'npc_walker', url: '/models/npc_walker.glb', label: 'Pedestrian NPC' },
  { key: 'apartment', url: '/models/apartment.glb', label: 'Apartment Building' },
  { key: 'office', url: '/models/office.glb', label: 'Office Tower' },
  { key: 'tree', url: '/models/tree.glb', label: 'City Shade Tree' },
  { key: 'motorcycle', url: '/models/motorcycle.glb', label: 'Sport Motorcycle' },
  { key: 'food_truck', url: '/models/food_truck.glb', label: 'Street Food Truck' },
  { key: 'street_lamp', url: '/models/street_lamp.glb', label: 'City Street Lamp' },
  { key: 'bird_stork', url: '/models/bird_stork.glb', label: 'Flying Stork Bird' },
  { key: 'bird_parrot', url: '/models/bird_parrot.glb', label: 'Flying Parrot Bird' },
  { key: 'animal_dog', url: '/models/animal_dog.glb', label: 'Street Dog' },
  { key: 'animal_cat', url: '/models/animal_cat.glb', label: 'City Cat' },
  { key: 'animal_cow', url: '/models/animal_cow.glb', label: 'Indian Street Cow' },
  { key: 'cafe_racer', url: '/models/cafe_racer.glb', label: 'Green Café Racer Motorcycle' },
];

// Authentic fallback tints only used if a WebView blocks embedded blob/imageBitmap textures
const FALLBACK_COLORS = {
  auto_rickshaw: '#1f6f3b',
  ferrari: '#c81d25',
  indian_bus: '#1d4ed8',
  scooter: '#0f766e',
  taxi: '#eab308',
  suv: '#334155',
  sedan_sport: '#b91c1c',
  player: '#6b7280',
  npc_man: '#d4a373',
  npc_male_casual: '#c69c6d',
  npc_woman: '#e07a5f',
  npc_biz_woman: '#4a5568',
  npc_walker: '#3b82f6',
  apartment: '#b58d6c',
  office: '#526f8a',
  tree: '#2f6d34',
  motorcycle: '#dc2626',
  food_truck: '#ea580c',
  street_lamp: '#334155',
  bird_stork: '#e2e8f0',
  bird_parrot: '#22c55e',
  animal_dog: '#b08968',
  animal_cat: '#d4a373',
  animal_cow: '#f5f0e6',
  cafe_racer: '#14532d',
};

function hasValidTextureImage(tex) {
  if (!tex || !tex.image) return false;
  const img = tex.image;
  const w = img.width || img.naturalWidth || img.videoWidth || 0;
  const h = img.height || img.naturalHeight || img.videoHeight || 0;
  return w > 0 && h > 0;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Extracts the primary baseColorTexture directly from a GLB binary as a data: URI
 * so textures load reliably even inside restricted Android WebViews where blob:/ImageBitmap may fail.
 */
async function extractBaseColorDataTexture(arrayBuffer, gltfJson, binChunkOffset) {
  try {
    const mat = gltfJson.materials?.[0];
    const texIdx = mat?.pbrMetallicRoughness?.baseColorTexture?.index;
    if (texIdx === undefined) return null;
    const imgIdx = gltfJson.textures?.[texIdx]?.source;
    if (imgIdx === undefined) return null;
    const imgDef = gltfJson.images?.[imgIdx];
    if (!imgDef || imgDef.bufferView === undefined) return null;
    const bv = gltfJson.bufferViews[imgDef.bufferView];
    const start = binChunkOffset + (bv.byteOffset || 0);
    const bytes = new Uint8Array(arrayBuffer, start, bv.byteLength);
    const mime = imgDef.mimeType || 'image/jpeg';
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });

    const tex = new THREE.Texture(img);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.cache = new Map();
  }

  async loadAll(onProgress) {
    let done = 0;
    const total = MODEL_MANIFEST.length;
    const loadOne = async (item) => {
      try {
        const res = await fetch(item.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();

        // Parse GLB header so we can safely recover embedded baseColorTexture as data: URI
        let fallbackTex = null;
        try {
          const dv = new DataView(buf);
          const jsonLen = dv.getUint32(12, true);
          const jsonBytes = new Uint8Array(buf, 20, jsonLen);
          const gltfJson = JSON.parse(new TextDecoder().decode(jsonBytes));
          const binChunkOffset = 20 + jsonLen + 8;
          if (item.key !== 'ferrari') {
            fallbackTex = await extractBaseColorDataTexture(buf, gltfJson, binChunkOffset);
          }
        } catch {
          // Ignore header parse fallback errors
        }

        const gltf = await new Promise((resolve, reject) => {
          this.loader.parse(buf, '/models/', resolve, reject);
        });

        this.optimizeScene(gltf.scene, item.key, fallbackTex);
        this.cache.set(item.key, gltf);
      } catch (err) {
        console.warn(`[Assets] Failed to load ${item.key} (${item.url}):`, err);
        this.cache.set(item.key, null);
      } finally {
        done++;
        if (onProgress) onProgress(done / total, item.label);
      }
    };
    const concurrency = 4;
    let cursor = 0;
    const worker = async () => {
      while (cursor < total) {
        const item = MODEL_MANIFEST[cursor++];
        await loadOne(item);
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, total); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  optimizeScene(root, key, fallbackTex) {
    const isMintPBR = [
      'auto_rickshaw',
      'indian_bus',
      'scooter',
      'taxi',
      'apartment',
      'office',
      'tree',
      'motorcycle',
      'food_truck',
      'street_lamp',
      'npc_man',
      'npc_male_casual',
      'npc_woman',
      'npc_biz_woman',
      'npc_walker',
      'animal_dog',
      'animal_cat',
      'animal_cow',
    ].includes(key);

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.renderOrder = 0;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((orig) => {
        if (!orig) return orig;
        const m = orig.clone();

        // Force opaque rendering on non-glass meshes so characters/vehicles never look ghostly
        const mName = (m.name || '').toLowerCase();
        const isGlass = mName.includes('glass') || mName.includes('window') || mName.includes('windshield');
        if (!isGlass) {
          m.transparent = false;
          m.opacity = 1.0;
          m.depthWrite = true;
          m.depthTest = true;
          m.alphaTest = 0;
        }

        // Recover embedded texture as data: URI if GLTFLoader texture didn't decode in WebView
        if (fallbackTex && (!hasValidTextureImage(m.map) || key === 'player' || isMintPBR)) {
          if (m.map && m.map !== fallbackTex && typeof m.map.dispose === 'function') {
            m.map.dispose();
          }
          m.map = fallbackTex;
          m.needsUpdate = true;
        }

        // If texture is still unavailable, apply a crisp realistic base color instead of pure white
        if (!m.map && key !== 'ferrari' && key !== 'cafe_racer' && FALLBACK_COLORS[key]) {
          m.color = new THREE.Color(FALLBACK_COLORS[key]);
        }

        if (m.map) {
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.anisotropy = 4;
          m.map.needsUpdate = true;
        }

        if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
          // Mint GLBs ship with metallicFactor=1.0 which blows out white under RoomEnvironment
          if (isMintPBR) {
            m.metalness = 0.08;
            m.roughness = key === 'tree' ? 0.92 : key.startsWith('npc_') ? 0.8 : key === 'apartment' || key === 'office' ? 0.78 : 0.42;
            m.metalnessMap = null;
            m.roughnessMap = null;
          } else if (key === 'player') {
            m.metalness = 0.05;
            m.roughness = 0.78;
            m.color = new THREE.Color('#ffffff');
          }

          // Smart material-name PBR presets (works brilliantly on cafe_racer, ferrari & multi-material vehicles)
          if (mName.includes('tire') || mName.includes('rubber')) {
            m.metalness = 0.0;
            m.roughness = 0.88;
            m.envMapIntensity = 0.25;
          } else if (mName.includes('chrome') || mName.includes('polished')) {
            m.metalness = 0.95;
            m.roughness = 0.14;
            m.envMapIntensity = 1.15;
          } else if (mName.includes('aluminium') || mName.includes('steel') || mName.includes('iron')) {
            m.metalness = 0.82;
            m.roughness = 0.32;
            m.envMapIntensity = 0.85;
          } else if (mName.includes('leather') || mName.includes('seat')) {
            m.metalness = 0.0;
            m.roughness = 0.56;
            m.envMapIntensity = 0.3;
          } else if (isGlass) {
            m.roughness = 0.08;
            m.metalness = 0.12;
            m.envMapIntensity = 1.1;
          } else if (key === 'ferrari' || key === 'cafe_racer') {
            m.envMapIntensity = 0.9;
          } else {
            m.envMapIntensity = 0.35;
          }
        }

        return m;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });
  }

  has(key) {
    return Boolean(this.cache.get(key));
  }

  getAnimations(key) {
    const gltf = this.cache.get(key);
    return gltf?.animations || [];
  }

  /**
   * Returns a normalized Group whose forward direction is +Z,
   * centered on X/Z, and resting cleanly on y = 0.
   */
  instantiateNormalized(key, { targetLength = null, targetHeight = null, rotY = 0, rigged = false } = {}) {
    const gltf = this.cache.get(key);
    if (!gltf) return null;

    const raw = rigged ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
    raw.rotation.y += rotY;

    const wrapper = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(raw);
    wrapper.add(inner);
    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    let scale = 1;
    if (targetLength !== null) {
      const maxHoriz = Math.max(size.x, size.z, 0.001);
      scale = targetLength / maxHoriz;
    } else if (targetHeight !== null) {
      scale = targetHeight / Math.max(size.y, 0.001);
    }

    inner.scale.setScalar(scale);
    inner.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    wrapper.updateMatrixWorld(true);

    const finalBox = new THREE.Box3().setFromObject(wrapper);
    const finalSize = new THREE.Vector3();
    finalBox.getSize(finalSize);
    wrapper.userData.size = finalSize;
    return wrapper;
  }
}

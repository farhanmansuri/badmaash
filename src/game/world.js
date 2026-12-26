import * as THREE from 'three';
import {
  createAsphaltTextures,
  createBuildingFacadeTexture,
  createFoliageCardTexture,
  createGrassTexture,
  createSidewalkTextures,
  createSignTexture,
} from './textures.js';

export const ROAD_COORDS = [-120, -60, 0, 60, 120];
export const BLOCK_COORDS = [-90, -30, 30, 90];
export const ROAD_WIDTH = 14;
export const BLOCK_SIZE = 46;
export const WORLD_HALF = 132;
export const LANE_OFFSET = 3.5;

export function getDistrictName(x, z) {
  if (x >= -10 && x <= 75 && z >= -10 && z <= 75) return 'Commercial Bazaar';
  if (x < -10 && z > 55) return 'Central Park Plaza';
  if (x >= -10 && z < -10) return 'Petrol Highway';
  if (x < -10 && z < -10) return 'Badmaash Auto Garage';
  if (x < -10 && z >= -10) return 'Residential Colony';
  if (x > 65) return 'IT Office Plaza';
  return 'Badmaash City Center';
}

export class CityWorld {
  constructor(scene, assets) {
    this.scene = scene;
    this.assets = assets;
    this.colliders = []; // { minX, maxX, minZ, maxZ }
    this.interactables = []; // { id, type, label, cost, x, z, radius }
    this.nightMaterials = [];
    this.lampBulbs = [];
    this.lampLights = [];
    this.trafficSignals = []; // { x, z, nsMats, ewMats }
    this.signalTimer = 0;
    this.signalState = 'NS'; // NS | NS_Y | EW | EW_Y
    this.emissiveFacades = [];
    this.skyMat = null;
    this.sunLight = null;
    this.hemiLight = null;
    this.moonLight = null;

    this.buildLightingAndSky();
    this.buildGroundAndRoads();
    this.buildBlocks();
    this.buildStreetProps();
    this.buildTrafficLights();
  }

  buildLightingAndSky() {
    // Atmospheric sky dome shader with soft drifting clouds
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#1f4f85') },
        bottomColor: { value: new THREE.Color('#cfd8e3') },
        sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        sunColor: { value: new THREE.Color('#ffebc2') },
        uTime: { value: 0 },
        cloudOpacity: { value: 0.42 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform float uTime;
        uniform float cloudOpacity;
        varying vec3 vWorldPos;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y * 1.15, 0.0, 1.0);
          vec3 sky = mix(bottomColor, topColor, pow(h, 0.62));
          if (dir.y > 0.04) {
            vec2 uv = dir.xz / (dir.y + 0.16) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
            float cl = noise(uv) * 0.55 + noise(uv * 2.15 + 3.1) * 0.3 + noise(uv * 4.4) * 0.15;
            float cloudMask = smoothstep(0.52, 0.78, cl) * smoothstep(0.04, 0.25, dir.y);
            vec3 cloudCol = mix(vec3(0.86, 0.89, 0.94), sunColor, 0.35);
            sky = mix(sky, cloudCol, cloudMask * cloudOpacity);
          }
          float sunAmt = max(dot(dir, sunDir), 0.0);
          sky += sunColor * pow(sunAmt, 20.0) * 0.42;
          sky += sunColor * pow(sunAmt, 220.0) * 1.3;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 24, 16), this.skyMat);
    this.scene.add(sky);

    this.scene.fog = new THREE.FogExp2('#cfdbe8', 0.0042);

    this.hemiLight = new THREE.HemisphereLight('#b9d6f5', '#6a5b4a', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff4dc', 2.1);
    this.sunLight.position.set(85, 130, 65);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 64;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.moonLight = new THREE.DirectionalLight('#7ea8e0', 0.0);
    this.moonLight.position.set(-70, 90, -50);
    this.scene.add(this.moonLight);
  }

  buildGroundAndRoads() {
    const { map: asphaltMap, bumpMap: asphaltBump, roughnessMap: asphaltRough } = createAsphaltTextures();
    asphaltMap.repeat.set(24, 24);
    asphaltBump.repeat.set(24, 24);
    asphaltRough.repeat.set(24, 24);

    // Base city asphalt slab
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_HALF * 2 + 120, WORLD_HALF * 2 + 120),
      new THREE.MeshStandardMaterial({
        map: asphaltMap,
        bumpMap: asphaltBump,
        bumpScale: 0.055,
        roughnessMap: asphaltRough,
        roughness: 0.92,
        metalness: 0.08,
      })
    );
    base.rotation.x = -Math.PI / 2;
    base.receiveShadow = true;
    this.scene.add(base);

    // Lane dashes & zebra crossings
    const dashMat = new THREE.MeshStandardMaterial({
      color: '#e8c547',
      roughness: 0.7,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#e5e7eb',
      roughness: 0.75,
    });
    const dashGeo = new THREE.PlaneGeometry(0.28, 3.4);
    const zebraGeo = new THREE.PlaneGeometry(0.9, 3.2);

    const dashPositions = [];
    const zebraPositions = [];

    for (const r of ROAD_COORDS) {
      for (const b of BLOCK_COORDS) {
        // Vertical road center dashes
        for (let off = -18; off <= 18; off += 6) {
          dashPositions.push({ x: r, z: b + off, rot: 0 });
          dashPositions.push({ x: b + off, z: r, rot: Math.PI / 2 });
        }
      }
    }

    const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashPositions.length);
    const dummy = new THREE.Object3D();
    dashPositions.forEach((p, i) => {
      dummy.position.set(p.x, 0.03, p.z);
      dummy.rotation.set(-Math.PI / 2, 0, p.rot);
      dummy.updateMatrix();
      dashInst.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(dashInst);

    // Zebra crossings at inner intersections
    for (const rx of [-60, 0, 60]) {
      for (const rz of [-60, 0, 60]) {
        for (let s = -4.5; s <= 4.5; s += 1.8) {
          zebraPositions.push({ x: rx + s, z: rz - 9.2, rot: 0 });
          zebraPositions.push({ x: rx + s, z: rz + 9.2, rot: 0 });
          zebraPositions.push({ x: rx - 9.2, z: rz + s, rot: Math.PI / 2 });
          zebraPositions.push({ x: rx + 9.2, z: rz + s, rot: Math.PI / 2 });
        }
      }
    }
    const zebraInst = new THREE.InstancedMesh(zebraGeo, whiteMat, zebraPositions.length);
    zebraPositions.forEach((p, i) => {
      dummy.position.set(p.x, 0.035, p.z);
      dummy.rotation.set(-Math.PI / 2, 0, p.rot);
      dummy.updateMatrix();
      zebraInst.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(zebraInst);

    // Outer perimeter highway barrier
    const barrierMat = new THREE.MeshStandardMaterial({ color: '#c4b8a6', roughness: 0.9 });
    const wallLen = WORLD_HALF * 2;
    const walls = [
      { x: 0, z: -WORLD_HALF, w: wallLen, d: 2 },
      { x: 0, z: WORLD_HALF, w: wallLen, d: 2 },
      { x: -WORLD_HALF, z: 0, w: 2, d: wallLen },
      { x: WORLD_HALF, z: 0, w: 2, d: wallLen },
    ];
    walls.forEach((wl) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wl.w, 1.8, wl.d), barrierMat);
      m.position.set(wl.x, 0.9, wl.z);
      m.receiveShadow = true;
      this.scene.add(m);
    });
  }

  buildBlocks() {
    const sidewalkTex = createSidewalkTextures();
    sidewalkTex.repeat.set(6, 6);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      roughness: 0.88,
    });
    const curbMat = new THREE.MeshStandardMaterial({ color: '#8a867e', roughness: 0.92 });
    const grassTex = createGrassTexture();

    // Shared facade materials (Indian palette: sandstone, terracotta, cream, pastel blue, modern glass)
    const facadeSpecs = [
      { baseColor: '#e2cfb5', accentColor: '#9c6844', rows: 5, cols: 4, modern: false },
      { baseColor: '#d99e82', accentColor: '#6f3e2d', rows: 4, cols: 3, modern: false },
      { baseColor: '#e6e0d4', accentColor: '#7a756b', rows: 6, cols: 4, modern: false },
      { baseColor: '#b7c9d8', accentColor: '#4c657b', rows: 7, cols: 5, modern: true },
      { baseColor: '#d5e0d4', accentColor: '#566f59', rows: 5, cols: 4, modern: false },
    ];
    this.facadeMats = facadeSpecs.map((spec) => {
      const { map, emissiveMap, roughnessMap } = createBuildingFacadeTexture(spec);
      const mat = new THREE.MeshStandardMaterial({
        map,
        emissive: new THREE.Color('#ffda9e'),
        emissiveMap,
        emissiveIntensity: 0.0,
        roughnessMap,
        roughness: 1.0,
        metalness: spec.modern ? 0.38 : 0.06,
      });
      this.emissiveFacades.push(mat);
      return mat;
    });

    for (let bi = 0; bi < BLOCK_COORDS.length; bi++) {
      for (let bj = 0; bj < BLOCK_COORDS.length; bj++) {
        const bx = BLOCK_COORDS[bi];
        const bz = BLOCK_COORDS[bj];

        // Raised sidewalk platform
        const sw = new THREE.Mesh(
          new THREE.BoxGeometry(BLOCK_SIZE, 0.24, BLOCK_SIZE),
          sidewalkMat
        );
        sw.position.set(bx, 0.12, bz);
        sw.receiveShadow = true;
        this.scene.add(sw);

        // Decorative curb rim
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(BLOCK_SIZE + 0.5, 0.18, BLOCK_SIZE + 0.5),
          curbMat
        );
        curb.position.set(bx, 0.09, bz);
        this.scene.add(curb);

        // Special interactive districts
        if (bx === 30 && bz === -30) {
          this.buildPetrolPump(bx, bz);
        } else if (bx === -30 && bz === -30) {
          this.buildAutoGarage(bx, bz);
        } else if (bx === -30 && bz === 90) {
          this.buildCentralPark(bx, bz, grassTex);
        } else if (bx === 30 && bz === 30) {
          this.buildBazaarBlock(bx, bz);
        } else if (bx === -30 && bz === 30) {
          this.buildDhabaBlock(bx, bz);
        } else {
          this.buildMixedCityBlock(bx, bz, bi * 4 + bj);
        }
      }
    }
  }

  addCollider(cx, cz, w, d) {
    this.colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
  }

  buildDetailedBuilding(x, z, w, d, h, matIdx, { shopTitle = null, shopSub = '', shopBg = '#b91c1c' } = {}) {
    const group = new THREE.Group();
    group.position.set(x, 0.24, z);

    const facadeMat = this.facadeMats[matIdx % this.facadeMats.length];
    const trimMat = new THREE.MeshStandardMaterial({ color: '#5c534a', roughness: 0.85 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#9c968d', roughness: 0.9 });

    // Main body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Ground floor plinth & commercial awning
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 3.4, d + 0.4), trimMat);
    plinth.position.y = 1.7;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    // Roof parapet + rooftop water tank (authentic Indian skyline)
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.9, d + 0.6), concreteMat);
    parapet.position.y = h + 0.45;
    parapet.castShadow = true;
    group.add(parapet);

    const stairRoom = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(4, w * 0.3), 2.4, Math.min(4, d * 0.3)),
      concreteMat
    );
    stairRoom.position.set(w * 0.22, h + 1.4, -d * 0.2);
    stairRoom.castShadow = true;
    group.add(stairRoom);

    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 1.5, 10),
      new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.5 })
    );
    tank.position.set(-w * 0.22, h + 1.5, d * 0.18);
    group.add(tank);

    // Balconies on front & back
    const floors = Math.max(1, Math.floor((h - 4) / 3.4));
    const railMat = new THREE.MeshStandardMaterial({ color: '#374151', roughness: 0.6, metalness: 0.4 });
    for (let f = 0; f < Math.min(floors, 4); f++) {
      const fy = 4.5 + f * 3.3;
      const bal = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.22, 1.1), concreteMat);
      bal.position.set(0, fy, d / 2 + 0.55);
      bal.castShadow = true;
      group.add(bal);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.85, 0.12), railMat);
      rail.position.set(0, fy + 0.5, d / 2 + 1.05);
      group.add(rail);
    }

    // Shopfront sign
    if (shopTitle) {
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.88, 0.2, 1.9),
        new THREE.MeshStandardMaterial({ color: shopBg, roughness: 0.65 })
      );
      awning.position.set(0, 3.25, d / 2 + 0.95);
      awning.rotation.x = 0.2;
      group.add(awning);

      const signTex = createSignTexture(shopTitle, shopSub, shopBg);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: new THREE.Color('#fff1c9'),
        emissiveMap: signTex,
        emissiveIntensity: 0.35,
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(Math.min(w * 0.85, 7.5), 1.8, 0.22), signMat);
      sign.position.set(0, 4.15, d / 2 + 0.35);
      group.add(sign);
      this.nightMaterials.push(signMat);
    }

    this.scene.add(group);
    this.addCollider(x, z, w, d);
  }

  placeGLBBuilding(key, x, z, targetHeight, rotY = 0) {
    const inst = this.assets.instantiateNormalized(key, { targetHeight, rotY });
    if (!inst) {
      this.buildDetailedBuilding(x, z, 14, 12, targetHeight, 0);
      return;
    }
    inst.position.set(x, 0.24, z);
    this.scene.add(inst);
    const sz = inst.userData.size || { x: 12, z: 12 };
    this.addCollider(x, z, sz.x * 0.88, sz.z * 0.88);
  }

  buildMixedCityBlock(bx, bz, seed) {
    const useGLB = seed % 2 === 0;
    if (useGLB && this.assets.has('apartment') && this.assets.has('office')) {
      const h1 = 18 + (seed % 3) * 4;
      const h2 = 22 + ((seed + 1) % 3) * 5;
      this.placeGLBBuilding(seed % 4 === 0 ? 'office' : 'apartment', bx - 10, bz - 8, h1, (seed % 4) * Math.PI * 0.5);
      this.placeGLBBuilding(seed % 3 === 0 ? 'apartment' : 'office', bx + 10, bz + 8, h2, ((seed + 2) % 4) * Math.PI * 0.5);
      this.buildDetailedBuilding(bx + 10, bz - 10, 12, 11, 13 + (seed % 4) * 3, seed + 1);
      this.placeTree(bx - 12, bz + 12, 1.0);
    } else {
      const shops = [
        { shopTitle: 'KIRANA MART', shopSub: 'Groceries & Daily Needs', shopBg: '#166534' },
        { shopTitle: 'SHARMA SWEETS', shopSub: 'Fresh Mithai & Snacks', shopBg: '#9a3412' },
        { shopTitle: 'METRO PLAZA', shopSub: 'Electronics & Mobile', shopBg: '#1d4ed8' },
        { shopTitle: 'APOLLO PHARMA', shopSub: '24x7 Medical Store', shopBg: '#0f766e' },
      ];
      const sh = shops[seed % shops.length];
      this.buildDetailedBuilding(bx - 9.5, bz - 9, 15, 13, 15 + (seed % 4) * 3.5, seed, sh);
      this.buildDetailedBuilding(bx + 10, bz - 8.5, 13, 14, 19 + ((seed + 2) % 3) * 4, seed + 2);
      this.buildDetailedBuilding(bx, bz + 10.5, 22, 12, 14 + (seed % 3) * 4, seed + 3);
    }
  }

  buildBazaarBlock(bx, bz) {
    this.buildDetailedBuilding(bx + 8, bz + 8, 16, 14, 16, 0, {
      shopTitle: 'BAZAAR HUB',
      shopSub: 'Market • Fashion • Tech',
      shopBg: '#b45309',
    });
    this.placeGLBBuilding('office', bx + 9, bz - 10, 22, Math.PI * 0.5);

    // Interactive Chai Point Stall at corner facing (0,0)
    const sx = bx - 12;
    const sz = bz - 12;
    this.buildFoodStall(sx, sz, 'CHAI POINT', 'Masala Chai ₹40', '#d97706');
    this.interactables.push({
      id: 'chai_stall',
      type: 'food',
      label: 'Buy Masala Chai — ₹40 (+40 HP)',
      cost: 40,
      heal: 40,
      x: sx,
      z: sz + 3.2,
      radius: 5.5,
    });
    this.placeTree(bx - 12, bz + 10, 1.1);
  }

  buildDhabaBlock(bx, bz) {
    this.buildDetailedBuilding(bx - 8, bz + 8, 16, 14, 15, 1, {
      shopTitle: 'SHARMA DHABA',
      shopSub: 'Vada Pav • Dosa • Chai',
      shopBg: '#b91c1c',
    });
    const sx = bx + 11;
    const sz = bz - 11;
    this.buildFoodStall(sx, sz, 'VADA PAV', 'Hot Snacks ₹80', '#dc2626');
    this.interactables.push({
      id: 'dhaba_stall',
      type: 'food',
      label: 'Buy Vada Pav & Lassi — ₹80 (+75 HP)',
      cost: 80,
      heal: 75,
      x: sx,
      z: sz + 3.2,
      radius: 5.5,
    });
    this.placeGLBBuilding('apartment', bx - 8, bz - 10, 19, 0);
  }

  buildFoodStall(x, z, title, sub, color) {
    const g = new THREE.Group();
    g.position.set(x, 0.24, z);

    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 1.15, 2.2),
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.8 })
    );
    counter.position.y = 0.58;
    counter.castShadow = true;
    g.add(counter);

    const steelTop = new THREE.Mesh(
      new THREE.BoxGeometry(5.4, 0.12, 2.4),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.7, roughness: 0.25 })
    );
    steelTop.position.y = 1.2;
    g.add(steelTop);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.6 });
    [[-2.4, -0.9], [2.4, -0.9], [-2.4, 0.9], [2.4, 0.9]].forEach(([px, pz]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 6), poleMat);
      pole.position.set(px, 1.5, pz);
      g.add(pole);
    });

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, 0.2, 3.0),
      new THREE.MeshStandardMaterial({ color, roughness: 0.6 })
    );
    roof.position.y = 3.05;
    roof.castShadow = true;
    g.add(roof);

    const signTex = createSignTexture(title, sub, color);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color('#ffe8a3'),
      emissiveMap: signTex,
      emissiveIntensity: 0.55,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.0, 0.15), signMat);
    sign.position.set(0, 3.5, 1.45);
    g.add(sign);
    this.nightMaterials.push(signMat);

    // Warm glowing hanging bulb (emissive mesh — zero shader light cost on mobile)
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#ffdf9a' })
    );
    bulb.position.set(0, 2.6, 0.6);
    g.add(bulb);

    this.scene.add(g);
    this.addCollider(x, z, 5.2, 2.2);
  }

  buildPetrolPump(bx, bz) {
    const g = new THREE.Group();
    g.position.set(bx, 0.24, bz);

    // Canopy roof (Bharat Petrol style orange/blue)
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(22, 1.1, 14),
      new THREE.MeshStandardMaterial({ color: '#0369a1', roughness: 0.45, metalness: 0.2 })
    );
    canopy.position.set(0, 6.2, -2);
    canopy.castShadow = true;
    g.add(canopy);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(22.2, 0.45, 14.2),
      new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#f97316', emissiveIntensity: 0.25 })
    );
    stripe.position.set(0, 6.0, -2);
    g.add(stripe);

    const pillarMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.5 });
    [[-8, -6], [8, -6], [-8, 2], [8, 2]].forEach(([px, pz]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 6.0, 10), pillarMat);
      p.position.set(px, 3.0, pz);
      p.castShadow = true;
      g.add(p);
    });

    // Fuel islands
    [-4.5, 4.5].forEach((ix) => {
      const pump = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 2.0, 0.7),
        new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.4 })
      );
      pump.position.set(ix, 1.0, -2);
      pump.castShadow = true;
      g.add(pump);
    });

    const signTex = createSignTexture('BHARAT PETROL', '24H FUEL • AIR • OIL', '#0284c7', '#fde047');
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color('#fff3c4'),
      emissiveMap: signTex,
      emissiveIntensity: 0.5,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(8.5, 2.2, 0.3), signMat);
    sign.position.set(0, 7.6, 5.1);
    g.add(sign);
    this.nightMaterials.push(signMat);

    // Station office behind
    this.buildDetailedBuilding(bx, bz - 14, 18, 9, 6.5, 2);

    this.scene.add(g);
    this.interactables.push({
      id: 'petrol_pump',
      type: 'fuel',
      label: 'Refuel Vehicle to 100% — ₹150',
      cost: 150,
      x: bx,
      z: bz + 6,
      radius: 9.0,
    });
  }

  buildAutoGarage(bx, bz) {
    this.buildDetailedBuilding(bx, bz - 10, 26, 14, 8.5, 0, {
      shopTitle: 'BADMAASH GARAGE',
      shopSub: 'Repair • Paint • Tuning',
      shopBg: '#1e293b',
    });

    // Floor pad marker
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 9),
      new THREE.MeshStandardMaterial({
        color: '#f5a623',
        transparent: true,
        opacity: 0.25,
      })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(bx, 0.27, bz + 8);
    this.scene.add(pad);

    this.interactables.push({
      id: 'auto_garage',
      type: 'repair',
      label: 'Repair & Service Vehicle — ₹250',
      cost: 250,
      x: bx,
      z: bz + 8,
      radius: 8.5,
    });
    this.placeTree(bx - 16, bz + 12, 1.0);
  }

  buildCentralPark(bx, bz, grassTex) {
    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(BLOCK_SIZE - 2, 0.08, BLOCK_SIZE - 2),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96 })
    );
    lawn.position.set(bx, 0.26, bz);
    lawn.receiveShadow = true;
    this.scene.add(lawn);

    // Central fountain
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.5, 0.85, 24),
      new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.75 })
    );
    rim.position.set(bx, 0.65, bz);
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.scene.add(rim);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(4.6, 4.6, 0.15, 24),
      new THREE.MeshStandardMaterial({
        color: '#0ea5e9',
        roughness: 0.12,
        metalness: 0.25,
      })
    );
    water.position.set(bx, 0.95, bz);
    this.scene.add(water);
    this.addCollider(bx, bz, 9.5, 9.5);

    const treeOffsets = [
      [-14, -14], [14, -14], [-14, 14], [14, 14],
      [-15, 0], [15, 0], [0, -15], [0, 15],
    ];
    treeOffsets.forEach(([ox, oz]) => this.placeTree(bx + ox, bz + oz, 0.9 + Math.random() * 0.3));
  }

  placeTree(x, z, scale = 1) {
    if (!this._foliageMat) {
      this._foliageTex = createFoliageCardTexture();
      this._foliageMat = new THREE.MeshStandardMaterial({
        map: this._foliageTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.92,
        metalness: 0.0,
      });
      this._barkMat = new THREE.MeshStandardMaterial({
        color: '#4a3a2d',
        roughness: 0.96,
      });
    }

    const g = new THREE.Group();
    g.position.set(x, 0.24, z);
    g.rotation.y = Math.random() * Math.PI * 2;

    // Tapered organic bark trunk
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 * scale, 0.34 * scale, 3.8 * scale, 7),
      this._barkMat
    );
    trunk.position.y = 1.9 * scale;
    trunk.castShadow = true;
    g.add(trunk);

    // 3 angled secondary branches
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2 + 0.4;
      const br = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08 * scale, 0.14 * scale, 2.2 * scale, 5),
        this._barkMat
      );
      br.position.set(Math.cos(a) * 0.65 * scale, 3.6 * scale, Math.sin(a) * 0.65 * scale);
      br.rotation.z = -Math.cos(a) * 0.55;
      br.rotation.x = Math.sin(a) * 0.55;
      br.castShadow = true;
      g.add(br);
    }

    // Layered crossed alpha-cutout leaf cards (realistic airy canopy, never cartoon spheres!)
    const cardGeo = new THREE.PlaneGeometry(3.8 * scale, 3.2 * scale);
    const crownOffsets = [
      [0, 5.0, 0],
      [1.2, 4.4, 0.7],
      [-1.1, 4.3, 0.8],
      [0.3, 4.2, -1.2],
      [-0.8, 5.2, -0.5],
    ];
    crownOffsets.forEach(([ox, oy, oz], idx) => {
      for (let k = 0; k < 2; k++) {
        const card = new THREE.Mesh(cardGeo, this._foliageMat);
        card.position.set(ox * scale, oy * scale, oz * scale);
        card.rotation.set(
          (idx % 2 === 0 ? 0.25 : -0.22),
          k * (Math.PI / 2) + idx * 0.7,
          (k === 0 ? 0.1 : -0.1)
        );
        card.castShadow = true;
        g.add(card);
      }
    });

    this.scene.add(g);
  }

  buildStreetProps() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.65, roughness: 0.4 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fff3c4',
      emissive: new THREE.Color('#ffcf70'),
      emissiveIntensity: 0.0,
    });
    this.lampBulbs.push(bulbMat);

    const lampPositions = [];
    for (const r of [-60, 0, 60]) {
      for (const b of [-90, -30, 30, 90]) {
        lampPositions.push({ x: r + 8.1, z: b, armX: -1.4 });
        lampPositions.push({ x: r - 8.1, z: b, armX: 1.4 });
      }
    }

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 6);
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
    const headGeo = new THREE.BoxGeometry(1.0, 0.22, 0.5);
    const headInst = new THREE.InstancedMesh(headGeo, bulbMat, lampPositions.length);
    const dummy = new THREE.Object3D();

    lampPositions.forEach((lp, i) => {
      dummy.position.set(lp.x, 3.6, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x + lp.armX * 0.7, 7.1, lp.z);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(poleInst, headInst);

    // Warm additive radial ground light pools under ALL street lamps (1 draw call, zero extra PointLights!)
    const poolCanvas = document.createElement('canvas');
    poolCanvas.width = 64;
    poolCanvas.height = 64;
    const pctx = poolCanvas.getContext('2d');
    const pgrad = pctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    pgrad.addColorStop(0, 'rgba(255, 214, 130, 1)');
    pgrad.addColorStop(0.45, 'rgba(255, 185, 90, 0.35)');
    pgrad.addColorStop(1, 'rgba(255, 160, 60, 0)');
    pctx.fillStyle = pgrad;
    pctx.fillRect(0, 0, 64, 64);
    const poolTex = new THREE.CanvasTexture(poolCanvas);
    this.lampPoolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const poolInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(16, 16),
      this.lampPoolMat,
      lampPositions.length
    );
    lampPositions.forEach((lp, i) => {
      dummy.position.set(lp.x + lp.armX * 0.7, 0.06, lp.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      poolInst.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(poolInst);

    // Single central warm PointLight at night (mobile shader optimization; lamp heads stay emissive)
    const centerPl = new THREE.PointLight('#ffca72', 0, 52, 1.3);
    centerPl.position.set(0, 8.0, 0);
    this.scene.add(centerPl);
    this.lampLights.push(centerPl);

    // Trees along outer avenue corners
    for (const b of BLOCK_COORDS) {
      this.placeTree(b + 20.5, -110.5, 0.85);
      this.placeTree(b - 20.5, 110.5, 0.85);
    }
  }

  buildTrafficLights() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 0.6, roughness: 0.45 });
    for (const ix of [-60, 0, 60]) {
      for (const iz of [-60, 0, 60]) {
        const nsRed = new THREE.MeshBasicMaterial({ color: '#331111' });
        const nsGrn = new THREE.MeshBasicMaterial({ color: '#22c55e' });
        const ewRed = new THREE.MeshBasicMaterial({ color: '#ef4444' });
        const ewGrn = new THREE.MeshBasicMaterial({ color: '#113311' });

        // Corner poles
        const p1 = new THREE.Group();
        p1.position.set(ix + 7.8, 0, iz + 7.8);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 5.2, 6), poleMat);
        shaft.position.y = 2.6;
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.4, 0.55), poleMat);
        box.position.y = 5.0;
        const l1 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), nsRed);
        l1.position.set(0, 5.32, 0.28);
        const l2 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), nsGrn);
        l2.position.set(0, 4.72, 0.28);
        const l3 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), ewRed);
        l3.position.set(0.28, 5.32, 0);
        const l4 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), ewGrn);
        l4.position.set(0.28, 4.72, 0);
        p1.add(shaft, box, l1, l2, l3, l4);
        this.scene.add(p1);

        this.trafficSignals.push({ x: ix, z: iz, nsRed, nsGrn, ewRed, ewGrn });
      }
    }
  }

  canPassIntersection(x, z, axis) {
    // Only stop if approaching an intersection center on red
    for (const sig of this.trafficSignals) {
      const dx = Math.abs(x - sig.x);
      const dz = Math.abs(z - sig.z);
      if (axis === 'z' && dx < 6 && dz > 7.5 && dz < 11.5) {
        return this.signalState === 'NS';
      }
      if (axis === 'x' && dz < 6 && dx > 7.5 && dx < 11.5) {
        return this.signalState === 'EW';
      }
    }
    return true;
  }

  update(dt, timeOfDay, focusPos = null) {
    // Traffic light cycle
    this.signalTimer += dt;
    const cycle = this.signalTimer % 18;
    const prev = this.signalState;
    if (cycle < 7.5) this.signalState = 'NS';
    else if (cycle < 9) this.signalState = 'NS_Y';
    else if (cycle < 16.5) this.signalState = 'EW';
    else this.signalState = 'EW_Y';

    if (prev !== this.signalState) {
      for (const s of this.trafficSignals) {
        const nsGo = this.signalState === 'NS';
        const ewGo = this.signalState === 'EW';
        const nsY = this.signalState === 'NS_Y';
        const ewY = this.signalState === 'EW_Y';
        s.nsRed.color.set(nsGo ? '#2a1212' : nsY ? '#f59e0b' : '#ef4444');
        s.nsGrn.color.set(nsGo ? '#22c55e' : '#122a18');
        s.ewRed.color.set(ewGo ? '#2a1212' : ewY ? '#f59e0b' : '#ef4444');
        s.ewGrn.color.set(ewGo ? '#22c55e' : '#122a18');
      }
    }

    // Dynamic Day / Night lighting
    const angle = ((timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(angle); // -1 midnight .. +1 noon
    const dayFactor = THREE.MathUtils.clamp((elev + 0.15) / 0.85, 0, 1);
    const duskFactor = THREE.MathUtils.clamp(1 - Math.abs(elev) * 3.2, 0, 1);
    const nightFactor = 1 - dayFactor;

    if (!this._sunDir) {
      this._sunDir = new THREE.Vector3();
      this._colSunBase = new THREE.Color('#fff0d1');
      this._colSunDusk = new THREE.Color('#ff8c42');
      this._colTopNight = new THREE.Color('#091122');
      this._colTopDay = new THREE.Color('#2b6cb0');
      this._colBotNight = new THREE.Color('#131d2e');
      this._colBotDay = new THREE.Color('#d8e6f3');
      this._colBotDusk = new THREE.Color('#f4a261');
      this._topCol = new THREE.Color();
      this._botCol = new THREE.Color();
    }

    this._sunDir.set(Math.cos(angle) * 0.75, Math.max(elev, -0.3), 0.42).normalize();
    if (focusPos) {
      const fx = Math.round(focusPos.x / 4) * 4;
      const fz = Math.round(focusPos.z / 4) * 4;
      this.sunLight.target.position.set(fx, 0, fz);
      this.sunLight.position.set(fx + this._sunDir.x * 150, this._sunDir.y * 150, fz + this._sunDir.z * 150);
    } else {
      this.sunLight.position.copy(this._sunDir).multiplyScalar(150);
    }
    this.sunLight.intensity = dayFactor * 2.35 + duskFactor * 1.1;
    this.sunLight.color.copy(this._colSunBase).lerp(this._colSunDusk, duskFactor * 0.78);
    this.moonLight.intensity = nightFactor * 0.78;
    this.hemiLight.intensity = 0.28 + dayFactor * 0.58;

    this._topCol.copy(this._colTopNight).lerp(this._colTopDay, dayFactor);
    this._botCol.copy(this._colBotNight).lerp(this._colBotDay, dayFactor).lerp(this._colBotDusk, duskFactor * 0.78);
    this.skyMat.uniforms.topColor.value.copy(this._topCol);
    this.skyMat.uniforms.bottomColor.value.copy(this._botCol);
    this.skyMat.uniforms.sunDir.value.copy(this._sunDir);
    if (this.skyMat.uniforms.sunColor) {
      this.skyMat.uniforms.sunColor.value.copy(this.sunLight.color);
    }
    if (this.skyMat.uniforms.uTime) this.skyMat.uniforms.uTime.value += dt;
    if (this.skyMat.uniforms.cloudOpacity) this.skyMat.uniforms.cloudOpacity.value = 0.08 + dayFactor * 0.38;
    this.scene.fog.color.copy(this._botCol);
    this.scene.fog.density = 0.0032 + nightFactor * 0.0016;

    this.emissiveFacades.forEach((m) => {
      m.emissiveIntensity = nightFactor * 0.92 + duskFactor * 0.28;
    });
    this.nightMaterials.forEach((m) => {
      m.emissiveIntensity = nightFactor * 0.95 + duskFactor * 0.35;
    });
    this.lampBulbs.forEach((m) => {
      m.emissiveIntensity = nightFactor * 2.4 + duskFactor * 0.95;
    });
    this.lampLights.forEach((l) => {
      l.intensity = nightFactor * 34 + duskFactor * 10;
    });
    if (this.lampPoolMat) {
      this.lampPoolMat.opacity = nightFactor * 0.28 + duskFactor * 0.08;
    }

    return nightFactor;
  }

  resolveCircleCollision(pos, radius) {
    // Clamp inside world barriers
    const lim = WORLD_HALF - radius - 1.2;
    pos.x = Math.max(-lim, Math.min(lim, pos.x));
    pos.z = Math.max(-lim, Math.min(lim, pos.z));

    let hit = false;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          pos.x += radius;
        }
      }
    }
    return hit;
  }
}

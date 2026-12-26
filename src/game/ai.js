import * as THREE from 'three';
import { BLOCK_COORDS, LANE_OFFSET, ROAD_COORDS, WORLD_HALF } from './world.js';
import { getVehicleSpec } from './vehicles.js';
import { createContactShadowTexture } from './textures.js';

const TRAFFIC_POOL = ['auto_rickshaw', 'taxi', 'suv', 'sedan_sport', 'scooter', 'motorcycle', 'food_truck', 'indian_bus'];
const CIVILIAN_NPC_POOL = ['npc_male_casual', 'npc_walker', 'npc_woman', 'npc_man', 'npc_biz_woman'];

const CLOTHING_TINTS = [
  '#ffffff',
  '#f5e6d3',
  '#e0f2fe',
  '#fce7f3',
  '#dcfce7',
  '#fef3c7',
  '#ede9fe',
  '#ffedd5',
];

export class TrafficManager {
  constructor(assets, scene, world, maxCount = 12) {
    this.assets = assets;
    this.scene = scene;
    this.world = world;
    this.cars = [];
    this.maxCount = maxCount;
    this.spawnInitial(maxCount);
  }

  setTargetCount(count) {
    this.maxCount = count;
    while (this.cars.length > count) {
      const c = this.cars.pop();
      this.scene.remove(c.root);
    }
    while (this.cars.length < count) {
      this.spawnOne(this.cars.length);
    }
  }

  spawnInitial(count) {
    for (let i = 0; i < count; i++) {
      this.spawnOne(i);
    }
  }

  spawnOne(idx) {
    const id = TRAFFIC_POOL[idx % TRAFFIC_POOL.length];
    const spec = getVehicleSpec(id);
    const axis = idx % 2 === 0 ? 'z' : 'x';
    const dir = idx % 4 < 2 ? 1 : -1;
    const road = ROAD_COORDS[1 + (idx % 3)];
    const along = ((idx * 37) % 180) - 90;

    const x = axis === 'z' ? road + (dir === 1 ? LANE_OFFSET : -LANE_OFFSET) : along;
    const z = axis === 'x' ? road + (dir === 1 ? -LANE_OFFSET : LANE_OFFSET) : along;
    const heading = axis === 'z' ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI / 2 : -Math.PI / 2;

    const model = this.assets.instantiateNormalized(id, {
      targetLength: spec.length,
      rotY: spec.rotY,
    });
    if (!model) return;

    const root = new THREE.Group();
    root.add(model);

    // Attach visible civilian rider/driver on two-wheelers & auto-rickshaws (no ghost riderless bikes!)
    if (id === 'motorcycle' || id === 'scooter' || id === 'auto_rickshaw') {
      const riderKey = CIVILIAN_NPC_POOL[idx % CIVILIAN_NPC_POOL.length];
      const riderModel = this.assets.instantiateNormalized(riderKey, {
        targetHeight: id === 'auto_rickshaw' ? 1.48 : 1.42,
      });
      if (riderModel) {
        const tint = new THREE.Color(CLOTHING_TINTS[(idx + 2) % CLOTHING_TINTS.length]);
        riderModel.traverse((o) => {
          if (o.isMesh && o.material) {
            const m = o.material.clone();
            if (m.color) m.color.multiply(tint);
            o.material = m;
          }
        });
        const riderGroup = new THREE.Group();
        riderGroup.add(riderModel);
        if (id === 'motorcycle') {
          riderGroup.position.set(0, 0.38, -0.22);
          riderGroup.rotation.x = 0.28; // sporty forward riding lean
          // Sleek dark riding helmet
          const helmet = new THREE.Mesh(
            new THREE.SphereGeometry(0.145, 10, 10),
            new THREE.MeshStandardMaterial({ color: idx % 2 === 0 ? '#111827' : '#b91c1c', roughness: 0.25, metalness: 0.35 })
          );
          helmet.position.set(0, 1.32, 0.04);
          riderGroup.add(helmet);
        } else if (id === 'scooter') {
          riderGroup.position.set(0, 0.32, -0.24);
          riderGroup.rotation.x = 0.08; // upright commuter posture
          const helmet = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 10, 10),
            new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.3, metalness: 0.25 })
          );
          helmet.position.set(0, 1.32, 0.02);
          riderGroup.add(helmet);
        } else {
          // Auto-rickshaw driver seated cleanly inside front cab
          riderGroup.position.set(0, 0.26, 0.35);
          riderGroup.scale.setScalar(0.92);
        }
        root.add(riderGroup);
      }
    }

    root.position.set(x, 0, z);
    root.rotation.y = heading;
    this.scene.add(root);

    this.cars.push({
      id,
      spec,
      root,
      axis,
      dir,
      road,
      speed: 7 + Math.random() * 5,
      maxSpeed: id === 'indian_bus' ? 8.5 : 10 + Math.random() * 4,
      heading,
    });
  }

  update(dt, playerPos, playerActiveVehicle) {
    const limit = WORLD_HALF - 10;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      let targetSpeed = c.maxSpeed;

      if (!this.world.canPassIntersection(c.root.position.x, c.root.position.z, c.axis)) {
        targetSpeed = 0;
      }

      const dxp = playerPos.x - c.root.position.x;
      const dzp = playerPos.z - c.root.position.z;
      const fwdDotP = c.axis === 'z' ? dzp * c.dir : dxp * c.dir;
      const latDistP = Math.abs(c.axis === 'z' ? dxp : dzp);
      if (fwdDotP > 0 && fwdDotP < c.spec.length + 6.5 && latDistP < 3.1) {
        targetSpeed = 0;
      }

      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const o = this.cars[j];
        if (o.axis !== c.axis || o.dir !== c.dir || o.road !== c.road) continue;
        const ahead =
          c.axis === 'z'
            ? (o.root.position.z - c.root.position.z) * c.dir
            : (o.root.position.x - c.root.position.x) * c.dir;
        if (ahead > 0 && ahead < (c.spec.length + o.spec.length) * 0.55 + 6) {
          targetSpeed = Math.min(targetSpeed, 0);
        }
      }

      const accel = targetSpeed > c.speed ? 6.5 : 11.5;
      c.speed = THREE.MathUtils.lerp(c.speed, targetSpeed, Math.min(1, dt * accel * 0.4));

      if (c.axis === 'z') {
        c.root.position.z += c.dir * c.speed * dt;
        if (Math.abs(c.root.position.z) > limit) {
          c.dir *= -1;
          c.root.position.x = c.road + (c.dir === 1 ? LANE_OFFSET : -LANE_OFFSET);
          c.heading = c.dir === 1 ? 0 : Math.PI;
          c.root.rotation.y = c.heading;
          c.root.position.z = Math.sign(c.root.position.z) * (limit - 1);
        }
      } else {
        c.root.position.x += c.dir * c.speed * dt;
        if (Math.abs(c.root.position.x) > limit) {
          c.dir *= -1;
          c.root.position.z = c.road + (c.dir === 1 ? -LANE_OFFSET : LANE_OFFSET);
          c.heading = c.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
          c.root.rotation.y = c.heading;
          c.root.position.x = Math.sign(c.root.position.x) * (limit - 1);
        }
      }

      if (playerActiveVehicle) {
        const dx = playerActiveVehicle.root.position.x - c.root.position.x;
        const dz = playerActiveVehicle.root.position.z - c.root.position.z;
        const minD = playerActiveVehicle.spec.radius + c.spec.radius * 0.85;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 0.001) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.8;
          playerActiveVehicle.root.position.x += (dx / d) * push;
          playerActiveVehicle.root.position.z += (dz / d) * push;
          playerActiveVehicle.speed *= 0.45;
          c.speed = 0;
        }
      }
    }
  }
}

export class PedestrianManager {
  constructor(assets, scene, maxCount = 12) {
    this.assets = assets;
    this.scene = scene;
    this.peds = [];
    this.vendors = [];
    this.shadowTex = createContactShadowTexture();
    this.spawnVendors();
    this.spawnInitial(maxCount);
  }

  /**
   * Place realistic stationary civilian shopkeepers & vendors at Chai Point, Sharma Dhaba,
   * Bharat Petrol Pump, and Arpit Auto Garage.
   */
  spawnVendors() {
    const spots = [
      { key: 'npc_male_casual', x: 18, z: 20.5, rotY: 0, tint: '#fef3c7' },          // Chai Point vendor
      { key: 'npc_man', x: -19, z: 21.5, rotY: 0, tint: '#ffedd5' },         // Sharma Dhaba vendor
      { key: 'npc_biz_woman', x: 30, z: -26, rotY: 0, tint: '#e0f2fe' },     // Bharat Petrol attendant
      { key: 'npc_man', x: -30, z: -26, rotY: 0, tint: '#dcfce7' },          // Arpit Garage mechanic
      { key: 'npc_woman', x: 16, z: 23, rotY: 2.2, tint: '#fce7f3' },        // Bazaar customer
    ];
    for (const s of spots) {
      if (!this.assets.has(s.key)) continue;
      const model = this.assets.instantiateNormalized(s.key, {
        targetHeight: s.key.includes('woman') ? 1.66 : 1.76,
      });
      if (!model) continue;
      const tint = new THREE.Color(s.tint);
      model.traverse((o) => {
        if (o.isMesh && o.material) {
          const m = o.material.clone();
          if (m.color) m.color.multiply(tint);
          o.material = m;
        }
      });
      const root = new THREE.Group();
      root.add(model);
      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.95),
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.65 })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.03;
      root.add(sh);
      root.position.set(s.x, 0.24, s.z);
      root.rotation.y = s.rotY;
      this.scene.add(root);
      this.vendors.push({ root, model, phase: Math.random() * Math.PI * 2 });
    }
  }

  setTargetCount(count) {
    while (this.peds.length > count) {
      const p = this.peds.pop();
      this.scene.remove(p.root);
    }
    while (this.peds.length < count) {
      this.spawnOne(this.peds.length);
    }
  }

  spawnInitial(count) {
    for (let i = 0; i < count; i++) {
      this.spawnOne(i);
    }
  }

  spawnOne(idx) {
    const key = CIVILIAN_NPC_POOL[idx % CIVILIAN_NPC_POOL.length];
    if (!this.assets.has(key)) return;

    const isWoman = key.includes('woman');
    const targetHeight = (isWoman ? 1.64 : 1.74) + (idx % 3) * 0.04;
    const model = this.assets.instantiateNormalized(key, { targetHeight });
    if (!model) return;

    // Subtle varied civilian outfit tinting
    const tint = new THREE.Color(CLOTHING_TINTS[idx % CLOTHING_TINTS.length]);
    model.traverse((o) => {
      if (o.isMesh && o.material) {
        const m = o.material.clone();
        if (m.color) m.color.multiply(tint);
        o.material = m;
      }
    });

    const bx = BLOCK_COORDS[idx % BLOCK_COORDS.length];
    const bz = BLOCK_COORDS[Math.floor(idx / 4) % BLOCK_COORDS.length];
    const edgeOff = 21.4;
    const axis = idx % 2 === 0 ? 'x' : 'z';
    const side = idx % 4 < 2 ? 1 : -1;
    const startX = axis === 'x' ? bx + ((idx * 9) % 34) - 17 : bx + side * edgeOff;
    const startZ = axis === 'z' ? bz + ((idx * 9) % 34) - 17 : bz + side * edgeOff;

    const root = new THREE.Group();
    root.add(model);

    // Contact shadow grounding
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.62 })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.03;
    root.add(sh);

    root.position.set(startX, 0.24, startZ);
    this.scene.add(root);

    this.peds.push({
      root,
      model,
      bx,
      bz,
      axis,
      dir: Math.random() > 0.5 ? 1 : -1,
      speed: 1.5 + Math.random() * 0.65,
      edgeOff,
      phase: Math.random() * Math.PI * 2,
    });
  }

  triggerPanic(originX, originZ, radius = 36) {
    for (const p of this.peds) {
      const dx = p.root.position.x - originX;
      const dz = p.root.position.z - originZ;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        p.panicTimer = 6.5 + Math.random() * 3.5;
        p.fleeDirX = d > 0.01 ? dx / d : 1;
        p.fleeDirZ = d > 0.01 ? dz / d : 0;
      }
    }
  }

  update(dt, playerPos) {
    // Subtle alive breathing/talking sway on stationary shopkeepers & vendors
    for (const v of this.vendors) {
      v.phase += dt * 1.6;
      v.model.rotation.z = Math.sin(v.phase) * 0.015;
    }

    // Diverse civilian sidewalk pedestrians with panic flee + recovery
    for (const p of this.peds) {
      if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        const fleeSpeed = 4.9;
        p.root.position.x = THREE.MathUtils.clamp(
          p.root.position.x + p.fleeDirX * fleeSpeed * dt,
          -WORLD_HALF + 8,
          WORLD_HALF - 8
        );
        p.root.position.z = THREE.MathUtils.clamp(
          p.root.position.z + p.fleeDirZ * fleeSpeed * dt,
          -WORLD_HALF + 8,
          WORLD_HALF - 8
        );
        p.root.rotation.y = Math.atan2(p.fleeDirX, p.fleeDirZ);
        p.phase += dt * 15;
        p.model.position.y = Math.abs(Math.sin(p.phase)) * 0.09;
        p.model.rotation.z = Math.sin(p.phase) * 0.075;
        continue;
      }

      const distToPlayer = Math.hypot(
        p.root.position.x - playerPos.x,
        p.root.position.z - playerPos.z
      );

      const pause = distToPlayer < 2.8;
      if (!pause) {
        if (p.axis === 'x') {
          p.root.position.x += p.dir * p.speed * dt;
          if (Math.abs(p.root.position.x - p.bx) > 20) p.dir *= -1;
          p.root.rotation.y = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          p.root.position.z += p.dir * p.speed * dt;
          if (Math.abs(p.root.position.z - p.bz) > 20) p.dir *= -1;
          p.root.rotation.y = p.dir > 0 ? 0 : Math.PI;
        }
        p.phase += dt * (p.speed * 4.2);
        p.model.position.y = Math.abs(Math.sin(p.phase)) * 0.05;
        p.model.rotation.z = Math.sin(p.phase) * 0.035;
      } else {
        p.model.position.y = THREE.MathUtils.lerp(p.model.position.y, 0, Math.min(1, dt * 8));
        p.model.rotation.z = THREE.MathUtils.lerp(p.model.rotation.z, 0, Math.min(1, dt * 8));
      }
    }
  }
}

export class AnimalManager {
  constructor(assets, scene) {
    this.assets = assets;
    this.scene = scene;
    this.birds = [];
    this.animals = [];
    this.shadowTex = createContactShadowTexture();
    this.spawnBirds();
    this.spawnGroundAnimals();
  }

  spawnBirds() {
    const birdKeys = ['bird_stork', 'bird_parrot'];
    for (let i = 0; i < 8; i++) {
      const key = birdKeys[i % birdKeys.length];
      if (!this.assets.has(key)) continue;
      const model = this.assets.instantiateNormalized(key, {
        targetLength: key === 'bird_stork' ? 1.5 : 0.85,
        rigged: false,
      });
      if (!model) continue;

      const root = new THREE.Group();
      root.add(model);
      this.scene.add(root);

      let mixer = null;
      const clips = this.assets.getAnimations(key);
      if (clips.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        const act = mixer.clipAction(clips[0]);
        act.timeScale = 0.85 + Math.random() * 0.45;
        act.play();
      }

      this.birds.push({
        root,
        mixer,
        centerX: (i % 2 === 0 ? -15 : 22) + (Math.random() - 0.5) * 40,
        centerZ: (i < 4 ? 10 : -20) + (Math.random() - 0.5) * 50,
        radius: 18 + Math.random() * 24,
        height: 15 + Math.random() * 14,
        speed: 0.28 + Math.random() * 0.22,
        angle: Math.random() * Math.PI * 2,
      });
    }
  }

  spawnGroundAnimals() {
    const specs = [
      // Friendly street dogs roaming Bazaar & sidewalks
      { key: 'animal_dog', h: 0.62, x: 14, z: 24, bx: 18, bz: 24, axis: 'x', range: 9, spd: 1.4 },
      { key: 'animal_dog', h: 0.58, x: -24, z: 72, bx: -24, bz: 72, axis: 'z', range: 11, spd: 1.6 },
      { key: 'animal_dog', h: 0.6, x: 38, z: -22, bx: 38, bz: -22, axis: 'x', range: 8, spd: 1.3 },
      // City cats prowling near stalls & residential alleys
      { key: 'animal_cat', h: 0.38, x: 20, z: 18, bx: 20, bz: 18, axis: 'x', range: 5.5, spd: 0.9 },
      { key: 'animal_cat', h: 0.36, x: -16, z: 18, bx: -16, bz: 18, axis: 'z', range: 5.5, spd: 0.95 },
      { key: 'animal_cat', h: 0.38, x: -34, z: -18, bx: -34, bz: -18, axis: 'x', range: 6, spd: 0.85 },
      // Iconic Indian street cows near Central Park & residential lane
      { key: 'animal_cow', h: 1.42, x: -18, z: 78, bx: -22, bz: 78, axis: 'x', range: 10, spd: 0.72 },
      { key: 'animal_cow', h: 1.38, x: -38, z: 98, bx: -38, bz: 98, axis: 'z', range: 9, spd: 0.68 },
    ];

    for (const s of specs) {
      if (!this.assets.has(s.key)) continue;
      const model = this.assets.instantiateNormalized(s.key, { targetHeight: s.h });
      if (!model) continue;

      const root = new THREE.Group();
      root.add(model);

      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(s.h * 1.45, s.h * 1.45),
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.58 })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.03;
      root.add(sh);

      root.position.set(s.x, 0.24, s.z);
      this.scene.add(root);

      this.animals.push({
        root,
        model,
        bx: s.bx,
        bz: s.bz,
        axis: s.axis,
        range: s.range,
        speed: s.spd,
        dir: Math.random() > 0.5 ? 1 : -1,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  update(dt, playerPos) {
    // Update soaring animated birds
    for (const b of this.birds) {
      b.angle += b.speed * dt;
      const nx = b.centerX + Math.cos(b.angle) * b.radius;
      const nz = b.centerZ + Math.sin(b.angle) * b.radius;
      b.root.position.set(nx, b.height + Math.sin(b.angle * 2) * 1.4, nz);
      // Tangent heading along circular flight path
      b.root.rotation.y = Math.atan2(-Math.sin(b.angle), Math.cos(b.angle));
      if (b.mixer) b.mixer.update(dt);
    }

    // Update dogs, cats & Indian street cows
    for (const a of this.animals) {
      const dist = Math.hypot(a.root.position.x - playerPos.x, a.root.position.z - playerPos.z);
      const pause = dist < 2.2;
      if (!pause) {
        if (a.axis === 'x') {
          a.root.position.x += a.dir * a.speed * dt;
          if (Math.abs(a.root.position.x - a.bx) > a.range) a.dir *= -1;
          a.root.rotation.y = a.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          a.root.position.z += a.dir * a.speed * dt;
          if (Math.abs(a.root.position.z - a.bz) > a.range) a.dir *= -1;
          a.root.rotation.y = a.dir > 0 ? 0 : Math.PI;
        }
        a.phase += dt * (a.speed * 5.2);
        a.model.position.y = Math.abs(Math.sin(a.phase)) * 0.04;
        a.model.rotation.z = Math.sin(a.phase) * 0.03;
      } else {
        a.model.position.y = THREE.MathUtils.lerp(a.model.position.y, 0, Math.min(1, dt * 8));
        a.model.rotation.z = THREE.MathUtils.lerp(a.model.rotation.z, 0, Math.min(1, dt * 8));
      }
    }
  }
}

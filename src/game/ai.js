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

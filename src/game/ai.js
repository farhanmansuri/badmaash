import * as THREE from 'three';
import { BLOCK_COORDS, LANE_OFFSET, ROAD_COORDS, WORLD_HALF } from './world.js';
import { getVehicleSpec } from './vehicles.js';
import { createContactShadowTexture } from './textures.js';

const TRAFFIC_POOL = ['auto_rickshaw', 'taxi', 'suv', 'sedan_sport', 'scooter', 'motorcycle', 'cafe_racer', 'food_truck', 'indian_bus'];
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

function lerpAngle(current, target, t) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

function damp(current, target, rate, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-rate * dt));
}

const RIDER_TINTS = ['#e2e8f0', '#93c5fd', '#fca5a5', '#fde68a', '#cbd5e1', '#d8b4fe'];
const HELMET_COLORS = ['#111827', '#991b1b', '#1e3a8a', '#374151', '#0f766e'];

/**
 * Builds a properly seated rigged rider/driver using the cached `civilian_player` GLB
 * with one-shot root-space IK (bent knees, hands on handlebars, forward lean) and a
 * helmet attached directly to the Head bone so nothing floats or clips.
 */
function createSeatedRider(assets, id, spec, idx) {
  if (!assets.has('player')) return null;
  const model = assets.instantiateNormalized('player', {
    targetHeight: id === 'auto_rickshaw' ? 1.62 : 1.72,
    rigged: true,
  });
  if (!model) return null;

  const tint = new THREE.Color(RIDER_TINTS[idx % RIDER_TINTS.length]);
  const bones = {};
  model.traverse((o) => {
    if (o.isBone) {
      const clean = o.name.replace(/^mixamorig:?/, '');
      bones[clean] = o;
    }
    if (o.isMesh || o.isSkinnedMesh) {
      o.frustumCulled = false;
      if (o.material) {
        const m = o.material.clone();
        if (m.color) m.color.multiply(tint);
        o.material = m;
      }
    }
  });

  const riderRoot = new THREE.Group();
  riderRoot.add(model);

  const cfg =
    spec.riderConfig || {
      seatOffset: { x: 0, y: 0.14, z: 0.34 },
      lean: 0.08,
      armTarget: { x: 0.25, y: -0.25, z: 0.9 },
      foreArmTarget: { x: 0.1, y: -0.1, z: 0.96 },
      thighTarget: { x: 0.24, y: -0.25, z: 0.94 },
      calfTarget: { x: 0.08, y: -0.94, z: 0.18 },
    };

  riderRoot.position.set(cfg.seatOffset.x, cfg.seatOffset.y, cfg.seatOffset.z);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const qParent = new THREE.Quaternion();
  const qRootInv = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion();
  const qTargetWorld = new THREE.Quaternion();

  const aimBone = (boneName, childName, dx, dy, dz) => {
    const bone = bones[boneName];
    const child = bones[childName];
    if (!bone || !child || !bone.parent) return;

    riderRoot.updateMatrixWorld(true);
    bone.getWorldPosition(vA);
    child.getWorldPosition(vB);

    qRootInv.copy(riderRoot.getWorldQuaternion(qTargetWorld)).invert();
    vB.sub(vA).applyQuaternion(qRootInv);
    if (vB.lengthSq() < 1e-8) return;
    vB.normalize();

    vC.set(dx, dy, dz).normalize();
    qDelta.setFromUnitVectors(vB, vC);

    const rootWorldQ = riderRoot.getWorldQuaternion(qTargetWorld);
    const worldBoneQ = bone.getWorldQuaternion(qParent);
    qTargetWorld.copy(rootWorldQ).multiply(qDelta).multiply(qRootInv).multiply(worldBoneQ);

    bone.parent.getWorldQuaternion(qParent).invert();
    bone.quaternion.copy(qParent).multiply(qTargetWorld);
    bone.updateMatrixWorld(true);
  };

  aimBone('Spine', 'Spine01', 0, Math.cos(cfg.lean * 0.6), Math.sin(cfg.lean * 0.6));
  aimBone('Spine01', 'Spine02', 0, Math.cos(cfg.lean), Math.sin(cfg.lean));
  aimBone('neck', 'Head', 0, 0.96, 0.18);

  const t = cfg.thighTarget;
  aimBone('LeftUpLeg', 'LeftLeg', t.x, t.y, t.z);
  aimBone('RightUpLeg', 'RightLeg', -t.x, t.y, t.z);

  const c = cfg.calfTarget;
  aimBone('LeftLeg', 'LeftFoot', c.x, c.y, c.z);
  aimBone('RightLeg', 'RightFoot', -c.x, c.y, c.z);

  const a = cfg.armTarget;
  const f = cfg.foreArmTarget;
  aimBone('LeftArm', 'LeftForeArm', a.x, a.y, a.z);
  aimBone('RightArm', 'RightForeArm', -a.x, a.y, a.z);
  aimBone('LeftForeArm', 'LeftHand', -f.x, f.y, f.z);
  aimBone('RightForeArm', 'RightHand', f.x, f.y, f.z);

  // Attach fitted helmet directly to the Head bone on two-wheelers
  if ((id === 'motorcycle' || id === 'scooter' || id === 'cafe_racer') && bones.Head) {
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 12, 10),
      new THREE.MeshStandardMaterial({
        color: HELMET_COLORS[idx % HELMET_COLORS.length],
        roughness: 0.25,
        metalness: 0.35,
      })
    );
    helmet.position.set(0, 0.085, 0.01);
    helmet.scale.set(0.95, 1.05, 1.12);
    bones.Head.add(helmet);
  }

  return riderRoot;
}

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

    // Attach properly seated rigged civilian rider/driver on bikes, scooters & autos
    if (id === 'motorcycle' || id === 'scooter' || id === 'cafe_racer' || id === 'auto_rickshaw') {
      const riderGroup = createSeatedRider(this.assets, id, spec, idx);
      if (riderGroup) root.add(riderGroup);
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

    let maxImpact = 0;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      let targetSpeed = c.maxSpeed;

      if (c.hornYieldTimer > 0) {
        c.hornYieldTimer -= dt;
        targetSpeed = 0;
      }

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
          const impact = Math.abs(playerActiveVehicle.speed) + Math.abs(c.speed) * 0.5;
          if (impact > maxImpact) maxImpact = impact;
          playerActiveVehicle.speed *= 0.45;
          c.speed = 0;
        }
      }
    }
    return maxImpact;
  }

  reactToHorn(originX, originZ, radius = 18) {
    for (const c of this.cars) {
      const d = Math.hypot(c.root.position.x - originX, c.root.position.z - originZ);
      if (d < radius) {
        c.hornYieldTimer = 2.0;
      }
    }
  }
}

export class PedestrianManager {
  constructor(assets, scene, maxCount = 14) {
    this.assets = assets;
    this.scene = scene;
    this.peds = [];
    this.vendors = [];
    this.frameCount = 0;
    this.shadowTex = createContactShadowTexture();
    this.shopSpots = [
      { x: 18, z: 20.5, label: 'chai' },
      { x: -19, z: 21.5, label: 'dhaba' },
      { x: 30, z: -26, label: 'petrol' },
      { x: -30, z: -26, label: 'garage' },
    ];
    this.spawnVendors();
    this.spawnInitial(maxCount);
  }

  /**
   * Place realistic stationary civilian shopkeepers & vendors at Chai Point, Sharma Dhaba,
   * Bharat Petrol Pump, and Badmaash Auto Garage.
   */
  spawnVendors() {
    const spots = [
      { key: 'npc_male_casual', x: 18, z: 20.5, rotY: 0, tint: '#fef3c7' },   // Chai Point vendor
      { key: 'npc_man', x: -19, z: 21.5, rotY: 0, tint: '#ffedd5' },          // Sharma Dhaba vendor
      { key: 'npc_biz_woman', x: 30, z: -26, rotY: 0, tint: '#e0f2fe' },      // Bharat Petrol attendant
      { key: 'npc_man', x: -30, z: -26, rotY: 0, tint: '#dcfce7' },           // Badmaash Garage mechanic
      { key: 'npc_woman', x: 16, z: 23, rotY: 2.2, tint: '#fce7f3' },         // Bazaar customer
      { key: 'npc_walker', x: -17, z: 23.2, rotY: 0.4, tint: '#ede9fe' },     // Dhaba patron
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
      this.vendors.push({
        root,
        model,
        baseRotY: s.rotY,
        phase: Math.random() * Math.PI * 2,
        lookTimer: 1.5 + Math.random() * 3.5,
        lookOffset: 0,
      });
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
    const dir = Math.random() > 0.5 ? 1 : -1;
    const initialHeading = axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI);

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
    root.rotation.y = initialHeading;
    this.scene.add(root);

    this.peds.push({
      root,
      model,
      bx,
      bz,
      axis,
      dir,
      baseSpeed: 1.45 + Math.random() * 0.65,
      curSpeed: 0,
      heading: initialHeading,
      targetHeading: initialHeading,
      edgeOff,
      phase: Math.random() * Math.PI * 2,
      state: 'walk', // walk | idle | talk | shop | avoid_vehicle | panic | horn_react
      stateTimer: 5 + Math.random() * 8,
      panicTimer: 0,
      hornTimer: 0,
      fleeDirX: 1,
      fleeDirZ: 0,
      lookOffset: 0,
      strideBob: 0,
      swayZ: 0,
      leanX: 0,
    });
  }

  triggerPanic(originX, originZ, radius = 36) {
    for (const p of this.peds) {
      const dx = p.root.position.x - originX;
      const dz = p.root.position.z - originZ;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        p.panicTimer = 6.5 + Math.random() * 3.5;
        p.state = 'panic';
        p.fleeDirX = d > 0.01 ? dx / d : 1;
        p.fleeDirZ = d > 0.01 ? dz / d : 0;
      }
    }
  }

  reactToHorn(originX, originZ, radius = 22) {
    for (const p of this.peds) {
      if (p.panicTimer > 0) continue;
      const dx = p.root.position.x - originX;
      const dz = p.root.position.z - originZ;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        p.hornTimer = 1.8 + Math.random() * 1.4;
        p.state = 'horn_react';
        p.fleeDirX = d > 0.01 ? dx / d : 1;
        p.fleeDirZ = d > 0.01 ? dz / d : 0;
        if (d < 8.5) {
          // Hurry aside slightly when honked right next to them
          p.targetHeading = Math.atan2(p.fleeDirX, p.fleeDirZ);
        } else {
          // Look toward the horn
          p.targetHeading = Math.atan2(-dx, -dz);
        }
      }
    }
  }

  update(dt, playerPos, extra = {}) {
    this.frameCount++;
    const timeOfDay = typeof extra.timeOfDay === 'number' ? extra.timeOfDay : 14;
    const isNight = timeOfDay < 5.5 || timeOfDay > 21.5;
    const todSpeedScale = isNight ? 0.78 : 1.0;
    const trafficCars = extra.trafficCars || null;
    const playerVehicle = extra.playerVehicle || null;
    const world = extra.world || null;

    // Alive breathing, subtle talking gesture sway, and player-facing turn on vendors/shopkeepers
    for (const v of this.vendors) {
      const dist = Math.hypot(v.root.position.x - playerPos.x, v.root.position.z - playerPos.z);
      if (dist > 90) continue;
      v.phase += dt * (isNight ? 1.25 : 1.85);
      v.lookTimer -= dt;
      if (dist < 6.0) {
        const want = Math.atan2(playerPos.x - v.root.position.x, playerPos.z - v.root.position.z);
        v.root.rotation.y = lerpAngle(v.root.rotation.y, want, Math.min(1, dt * 3.5));
      } else {
        if (v.lookTimer <= 0) {
          v.lookTimer = 2.4 + Math.random() * 3.8;
          v.lookOffset = (Math.random() - 0.5) * 0.55;
        }
        v.root.rotation.y = lerpAngle(v.root.rotation.y, v.baseRotY + v.lookOffset, Math.min(1, dt * 1.4));
      }
      v.model.position.y = Math.sin(v.phase * 1.3) * 0.012;
      v.model.rotation.z = Math.sin(v.phase) * 0.018;
      v.model.rotation.x = Math.sin(v.phase * 0.7) * 0.012;
    }

    // Diverse civilian sidewalk pedestrians with smooth state machine, separation & LOD
    const n = this.peds.length;
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      const dxp = p.root.position.x - playerPos.x;
      const dzp = p.root.position.z - playerPos.z;
      const distToPlayer = Math.hypot(dxp, dzp);

      // Distance-based LOD tiers
      const isNear = distToPlayer < 45;
      const isMid = distToPlayer >= 45 && distToPlayer < 85;
      const updatePose = isNear || (isMid && (this.frameCount + i) % 2 === 0);

      let targetSpeed = 0;
      let moveX = 0;
      let moveZ = 0;

      // 1) Panic flee from gunfire / danger
      if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        p.state = 'panic';
        targetSpeed = 4.9;
        moveX = p.fleeDirX;
        moveZ = p.fleeDirZ;
        p.targetHeading = Math.atan2(moveX, moveZ);
        if (p.panicTimer <= 0) {
          p.state = 'walk';
          p.stateTimer = 4 + Math.random() * 5;
        }
      } else if (p.hornTimer > 0) {
        // 2) Horn reaction: step aside if very close, otherwise pause and glance toward horn
        p.hornTimer -= dt;
        p.state = 'horn_react';
        targetSpeed = 1.9;
        moveX = p.fleeDirX;
        moveZ = p.fleeDirZ;
        if (p.hornTimer <= 0) {
          p.state = 'walk';
          p.stateTimer = 3.5 + Math.random() * 4;
        }
      } else {
        // 3) Vehicle proximity awareness (step aside / yield instead of walking into bumpers)
        let vehicleNear = false;
        let vPushX = 0;
        let vPushZ = 0;
        if (playerVehicle && Math.abs(playerVehicle.speed) > 1.5) {
          const dVx = p.root.position.x - playerVehicle.root.position.x;
          const dVz = p.root.position.z - playerVehicle.root.position.z;
          const dV = Math.hypot(dVx, dVz);
          if (dV < 5.8 && dV > 0.01) {
            vehicleNear = true;
            vPushX = dVx / dV;
            vPushZ = dVz / dV;
          }
        }
        if (!vehicleNear && trafficCars && isNear) {
          for (let j = 0; j < trafficCars.length; j++) {
            const c = trafficCars[j];
            if (c.speed < 1.2) continue;
            const dVx = p.root.position.x - c.root.position.x;
            const dVz = p.root.position.z - c.root.position.z;
            const dV = Math.hypot(dVx, dVz);
            if (dV < 4.6 && dV > 0.01) {
              vehicleNear = true;
              vPushX = dVx / dV;
              vPushZ = dVz / dV;
              break;
            }
          }
        }

        if (vehicleNear) {
          p.state = 'avoid_vehicle';
          targetSpeed = 0.65;
          moveX = vPushX;
          moveZ = vPushZ;
          p.targetHeading = Math.atan2(-vPushX, -vPushZ);
        } else if (distToPlayer < 2.6) {
          // Pause politely and glance toward the player
          p.state = 'idle';
          targetSpeed = 0;
          p.targetHeading = Math.atan2(-dxp, -dzp);
        } else {
          // 4) Normal daily-life state machine
          p.stateTimer -= dt;
          if (p.stateTimer <= 0) {
            const r = Math.random();
            if (p.state === 'walk') {
              // Occasionally pause to look around, browse a shop, or chat
              let nearShop = false;
              for (const s of this.shopSpots) {
                if (Math.hypot(p.root.position.x - s.x, p.root.position.z - s.z) < 12) {
                  nearShop = true;
                  break;
                }
              }
              if (nearShop && r < 0.45) {
                p.state = 'shop';
                p.stateTimer = 3.2 + Math.random() * 3.5;
              } else if (r < (isNight ? 0.35 : 0.22)) {
                p.state = 'idle';
                p.stateTimer = 2.0 + Math.random() * 3.0;
                p.lookOffset = p.heading + (Math.random() - 0.5) * 1.1;
              } else if (r < 0.34) {
                p.state = 'talk';
                p.stateTimer = 2.6 + Math.random() * 3.4;
              } else {
                p.state = 'walk';
                p.stateTimer = 6.0 + Math.random() * 9.0;
              }
            } else {
              p.state = 'walk';
              p.stateTimer = 6.5 + Math.random() * 10.0;
            }
          }

          if (p.state === 'walk') {
            targetSpeed = p.baseSpeed * todSpeedScale;
            if (p.axis === 'x') {
              if (Math.abs(p.root.position.x - p.bx) > 20) p.dir *= -1;
              moveX = p.dir;
              moveZ = 0;
              p.targetHeading = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
            } else {
              if (Math.abs(p.root.position.z - p.bz) > 20) p.dir *= -1;
              moveX = 0;
              moveZ = p.dir;
              p.targetHeading = p.dir > 0 ? 0 : Math.PI;
            }
          } else if (p.state === 'idle') {
            targetSpeed = 0;
            p.targetHeading = p.lookOffset;
          } else if (p.state === 'shop') {
            targetSpeed = 0;
          } else if (p.state === 'talk') {
            targetSpeed = 0;
          }
        }
      }

      // Smooth velocity acceleration/deceleration & natural turning radius
      const accelRate = targetSpeed > p.curSpeed ? 5.2 : 7.5;
      p.curSpeed = damp(p.curSpeed, targetSpeed, accelRate, dt);
      p.heading = lerpAngle(p.heading, p.targetHeading, Math.min(1, dt * (p.state === 'panic' ? 9.0 : 5.2)));
      p.root.rotation.y = p.heading;

      if (p.curSpeed > 0.04) {
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.001) {
          p.root.position.x = THREE.MathUtils.clamp(
            p.root.position.x + (moveX / len) * p.curSpeed * dt,
            -WORLD_HALF + 8,
            WORLD_HALF - 8
          );
          p.root.position.z = THREE.MathUtils.clamp(
            p.root.position.z + (moveZ / len) * p.curSpeed * dt,
            -WORLD_HALF + 8,
            WORLD_HALF - 8
          );
          if (world?.resolveCircleCollision) {
            world.resolveCircleCollision(p.root.position, 0.42);
          }
        }
      }

      // Lightweight NPC-to-NPC separation (prevents overlapping clones)
      if (isNear && (this.frameCount + i) % 2 === 0) {
        for (let j = i + 1; j < n; j++) {
          const o = this.peds[j];
          const sx = p.root.position.x - o.root.position.x;
          const sz = p.root.position.z - o.root.position.z;
          const dSq = sx * sx + sz * sz;
          if (dSq > 0.001 && dSq < 1.25 * 1.25) {
            const d = Math.sqrt(dSq);
            const push = (1.25 - d) * 0.25;
            const nx = sx / d;
            const nz = sz / d;
            p.root.position.x += nx * push;
            p.root.position.z += nz * push;
            o.root.position.x -= nx * push;
            o.root.position.z -= nz * push;
          }
        }
      }

      // Smooth blended procedural animation (zero snapping, zero sliding)
      if (updatePose) {
        let wantBob = 0;
        let wantSway = 0;
        let wantLean = 0;
        if (p.state === 'panic') {
          p.phase += dt * 15.0;
          wantBob = Math.abs(Math.sin(p.phase)) * 0.095;
          wantSway = Math.sin(p.phase) * 0.075;
          wantLean = 0.14;
        } else if (p.curSpeed > 0.12) {
          p.phase += dt * (p.curSpeed * 4.4);
          const amp = Math.min(1, p.curSpeed / 1.8);
          wantBob = Math.abs(Math.sin(p.phase)) * 0.05 * amp;
          wantSway = Math.sin(p.phase) * 0.036 * amp;
          wantLean = 0.045 * amp;
        } else if (p.state === 'talk') {
          p.phase += dt * 3.1;
          wantBob = Math.sin(p.phase * 1.4) * 0.015;
          wantSway = Math.sin(p.phase) * 0.038;
          wantLean = Math.sin(p.phase * 0.9) * 0.03;
        } else if (p.state === 'shop') {
          p.phase += dt * 1.5;
          wantBob = Math.sin(p.phase) * 0.01;
          wantSway = Math.sin(p.phase * 0.7) * 0.016;
          wantLean = 0.065;
        } else {
          // Subtle idle breathing
          p.phase += dt * 1.65;
          wantBob = Math.sin(p.phase) * 0.011;
          wantSway = Math.sin(p.phase * 0.6) * 0.012;
          wantLean = 0;
        }
        p.strideBob = damp(p.strideBob, wantBob, 11, dt);
        p.swayZ = damp(p.swayZ, wantSway, 10, dt);
        p.leanX = damp(p.leanX, wantLean, 9, dt);
        p.model.position.y = p.strideBob;
        p.model.rotation.z = p.swayZ;
        p.model.rotation.x = p.leanX;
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
    this.frameCount = 0;
    this.shadowTex = createContactShadowTexture();
    this.spawnBirds();
    this.spawnGroundAnimals();
  }

  spawnBirds() {
    const birdKeys = ['bird_stork', 'bird_parrot'];
    const perchSpots = [
      { x: -28, z: 86 },
      { x: -22, z: 92 },
      { x: 14, z: 26 },
      { x: -12, z: 22 },
      { x: 26, z: -20 },
    ];
    for (let i = 0; i < 10; i++) {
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
      let action = null;
      const clips = this.assets.getAnimations(key);
      if (clips.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        action = mixer.clipAction(clips[0]);
        action.timeScale = 0.85 + Math.random() * 0.45;
        action.play();
      }

      const perch = perchSpots[i % perchSpots.length];
      this.birds.push({
        root,
        model,
        mixer,
        action,
        baseTimeScale: action ? action.timeScale : 1,
        centerX: (i % 2 === 0 ? -15 : 22) + (Math.random() - 0.5) * 38,
        centerZ: (i < 5 ? 12 : -18) + (Math.random() - 0.5) * 48,
        radius: 17 + Math.random() * 24,
        cruiseHeight: 14 + Math.random() * 14,
        height: 14 + Math.random() * 14,
        speed: 0.28 + Math.random() * 0.22,
        angle: Math.random() * Math.PI * 2,
        state: 'fly', // fly | descend | peck | takeoff | startle
        stateTimer: 8 + Math.random() * 14,
        perchX: perch.x + (Math.random() - 0.5) * 5,
        perchZ: perch.z + (Math.random() - 0.5) * 5,
        heading: 0,
        phase: Math.random() * Math.PI * 2,
        startleTimer: 0,
        fleeVX: 0,
        fleeVZ: 0,
      });
    }
  }

  spawnGroundAnimals() {
    const specs = [
      // Friendly Indian street dogs in small groups near Bazaar, Park & Petrol Pump
      { type: 'dog', key: 'animal_dog', h: 0.62, x: 14, z: 24, bx: 18, bz: 24, axis: 'x', range: 9, spd: 1.45 },
      { type: 'dog', key: 'animal_dog', h: 0.58, x: 16.5, z: 25.5, bx: 18, bz: 25.5, axis: 'x', range: 8, spd: 1.35 },
      { type: 'dog', key: 'animal_dog', h: 0.59, x: -24, z: 72, bx: -24, bz: 72, axis: 'z', range: 11, spd: 1.6 },
      { type: 'dog', key: 'animal_dog', h: 0.6, x: 38, z: -22, bx: 38, bz: -22, axis: 'x', range: 8, spd: 1.3 },
      // City cats prowling quietly near food stalls & residential alleys
      { type: 'cat', key: 'animal_cat', h: 0.38, x: 20, z: 18, bx: 20, bz: 18, axis: 'x', range: 5.5, spd: 0.9 },
      { type: 'cat', key: 'animal_cat', h: 0.36, x: -16, z: 18, bx: -16, bz: 18, axis: 'z', range: 5.5, spd: 0.95 },
      { type: 'cat', key: 'animal_cat', h: 0.38, x: -34, z: -18, bx: -34, bz: -18, axis: 'x', range: 6, spd: 0.85 },
      // Iconic Indian street cows grazing calmly near Central Park & residential lane
      { type: 'cow', key: 'animal_cow', h: 1.42, x: -18, z: 78, bx: -22, bz: 78, axis: 'x', range: 10, spd: 0.72 },
      { type: 'cow', key: 'animal_cow', h: 1.38, x: -38, z: 98, bx: -38, bz: 98, axis: 'z', range: 9, spd: 0.68 },
      { type: 'cow', key: 'animal_cow', h: 1.4, x: -29, z: 88, bx: -29, bz: 88, axis: 'x', range: 8, spd: 0.64 },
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

      const dir = Math.random() > 0.5 ? 1 : -1;
      const initHeading = s.axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI);
      root.position.set(s.x, 0.24, s.z);
      root.rotation.y = initHeading;
      this.scene.add(root);

      this.animals.push({
        type: s.type,
        root,
        model,
        bx: s.bx,
        bz: s.bz,
        axis: s.axis,
        range: s.range,
        baseSpeed: s.spd,
        curSpeed: 0,
        dir,
        heading: initHeading,
        targetHeading: initHeading,
        phase: Math.random() * Math.PI * 2,
        state: 'walk', // walk | sniff | graze | look | rest | flee | yield
        stateTimer: 4 + Math.random() * 6,
        fleeTimer: 0,
        fleeDirX: 1,
        fleeDirZ: 0,
        bodyY: 0,
        pitchX: 0,
        swayZ: 0,
      });
    }
  }

  /**
   * Startle birds into immediate takeoff/dispersal and make dogs/cats flee
   * or cows calmly step aside on gunfire, honking, or fast nearby vehicles.
   */
  triggerStartle(originX, originZ, radius = 32) {
    for (const b of this.birds) {
      const dx = b.root.position.x - originX;
      const dz = b.root.position.z - originZ;
      const d = Math.hypot(dx, dz);
      if (d < radius + 12) {
        b.state = 'startle';
        b.startleTimer = 4.0 + Math.random() * 2.5;
        const len = Math.max(0.01, d);
        b.fleeVX = (dx / len) * 11.5;
        b.fleeVZ = (dz / len) * 11.5;
        if (b.action) b.action.timeScale = 1.65;
      }
    }

    for (const a of this.animals) {
      const dx = a.root.position.x - originX;
      const dz = a.root.position.z - originZ;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        const len = Math.max(0.01, d);
        a.fleeDirX = dx / len;
        a.fleeDirZ = dz / len;
        if (a.type === 'cow') {
          a.state = 'yield';
          a.fleeTimer = 2.6 + Math.random() * 1.4;
        } else {
          a.state = 'flee';
          a.fleeTimer = 4.2 + Math.random() * 2.5;
        }
      }
    }
  }

  update(dt, playerPos, extra = {}) {
    this.frameCount++;
    const playerVehicle = extra.playerVehicle || null;
    const trafficCars = extra.trafficCars || null;
    const world = extra.world || null;

    // 1) Update birds with real AnimationMixer wing-flap clips + takeoff/peck/startle states
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      const dist = Math.hypot(b.root.position.x - playerPos.x, b.root.position.z - playerPos.z);

      // Distance-based AnimationMixer LOD
      const mixerStep = dist < 60 ? 1 : dist < 110 ? 2 : 4;
      const updateMixer = b.mixer && (this.frameCount + i) % mixerStep === 0;

      if (b.state === 'startle') {
        b.startleTimer -= dt;
        b.root.position.x += b.fleeVX * dt;
        b.root.position.z += b.fleeVZ * dt;
        b.height = damp(b.height, b.cruiseHeight + 6, 2.2, dt);
        b.root.position.y = b.height;
        b.heading = lerpAngle(b.heading, Math.atan2(b.fleeVX, b.fleeVZ), Math.min(1, dt * 6));
        b.root.rotation.y = b.heading;
        b.model.rotation.z = damp(b.model.rotation.z, 0.25, 4, dt);
        b.model.rotation.x = damp(b.model.rotation.x, -0.14, 4, dt);
        if (b.startleTimer <= 0) {
          b.state = 'fly';
          b.stateTimer = 10 + Math.random() * 10;
          b.centerX = THREE.MathUtils.clamp(b.root.position.x, -95, 95);
          b.centerZ = THREE.MathUtils.clamp(b.root.position.z, -95, 95);
          if (b.action) b.action.timeScale = b.baseTimeScale;
        }
      } else if (b.state === 'fly') {
        b.angle += b.speed * dt;
        const nx = b.centerX + Math.cos(b.angle) * b.radius;
        const nz = b.centerZ + Math.sin(b.angle) * b.radius;
        b.height = damp(b.height, b.cruiseHeight + Math.sin(b.angle * 2) * 1.4, 2.0, dt);
        b.root.position.set(nx, b.height, nz);
        const wantHeading = Math.atan2(-Math.sin(b.angle), Math.cos(b.angle));
        b.heading = lerpAngle(b.heading, wantHeading, Math.min(1, dt * 4));
        b.root.rotation.y = b.heading;
        b.model.rotation.z = damp(b.model.rotation.z, 0.16, 3, dt); // subtle bank into circle
        b.model.rotation.x = damp(b.model.rotation.x, 0, 3, dt);
        b.stateTimer -= dt;
        if (b.stateTimer <= 0 && dist < 85) {
          b.state = 'descend';
        }
      } else if (b.state === 'descend') {
        const dx = b.perchX - b.root.position.x;
        const dz = b.perchZ - b.root.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.2) {
          const step = Math.min(d, 7.5 * dt);
          b.root.position.x += (dx / d) * step;
          b.root.position.z += (dz / d) * step;
          b.heading = lerpAngle(b.heading, Math.atan2(dx, dz), Math.min(1, dt * 4));
          b.root.rotation.y = b.heading;
        }
        b.height = damp(b.height, 0.42, 1.35, dt);
        b.root.position.y = b.height;
        b.model.rotation.x = damp(b.model.rotation.x, 0.18, 4, dt);
        b.model.rotation.z = damp(b.model.rotation.z, 0, 4, dt);
        if (b.height < 0.72 && d < 2.2) {
          b.state = 'peck';
          b.stateTimer = 4.0 + Math.random() * 5.0;
          if (b.action) b.action.timeScale = 0.12;
        }
      } else if (b.state === 'peck') {
        b.stateTimer -= dt;
        b.phase += dt * 5.5;
        b.root.position.y = 0.34 + Math.max(0, Math.sin(b.phase * 0.7)) * 0.04;
        // Pecking nod & occasional hop
        b.model.rotation.x = Math.max(0, Math.sin(b.phase)) * 0.48;
        b.model.rotation.z = Math.sin(b.phase * 0.35) * 0.05;
        // Startle away if player walks/drives close
        if (dist < 6.5 || b.stateTimer <= 0) {
          b.state = 'takeoff';
          if (b.action) b.action.timeScale = 1.55;
        }
      } else if (b.state === 'takeoff') {
        b.height = damp(b.height, b.cruiseHeight, 1.8, dt);
        b.root.position.y = b.height;
        b.root.position.x += Math.sin(b.heading) * 6.5 * dt;
        b.root.position.z += Math.cos(b.heading) * 6.5 * dt;
        b.model.rotation.x = damp(b.model.rotation.x, -0.22, 4, dt);
        if (b.height > b.cruiseHeight - 1.5) {
          b.state = 'fly';
          b.stateTimer = 10 + Math.random() * 12;
          if (b.action) b.action.timeScale = b.baseTimeScale;
        }
      }

      if (updateMixer) b.mixer.update(dt * mixerStep);
    }

    // 2) Update dogs, cats & Indian street cows with smooth procedural state machines & LOD
    for (let i = 0; i < this.animals.length; i++) {
      const a = this.animals[i];
      const dxp = a.root.position.x - playerPos.x;
      const dzp = a.root.position.z - playerPos.z;
      const dist = Math.hypot(dxp, dzp);
      const isNear = dist < 48;
      const isMid = dist >= 48 && dist < 85;
      const updatePose = isNear || (isMid && (this.frameCount + i) % 2 === 0);

      let targetSpeed = 0;
      let moveX = 0;
      let moveZ = 0;

      if (a.fleeTimer > 0) {
        a.fleeTimer -= dt;
        targetSpeed = a.type === 'cow' ? 1.35 : a.type === 'dog' ? 4.3 : 3.9;
        moveX = a.fleeDirX;
        moveZ = a.fleeDirZ;
        a.targetHeading = Math.atan2(moveX, moveZ);
        if (a.fleeTimer <= 0) {
          a.state = 'walk';
          a.stateTimer = 4 + Math.random() * 5;
        }
      } else {
        // React calmly to close moving vehicles
        let vehicleNear = false;
        if (playerVehicle && Math.abs(playerVehicle.speed) > 1.8) {
          const dvx = a.root.position.x - playerVehicle.root.position.x;
          const dvz = a.root.position.z - playerVehicle.root.position.z;
          const dv = Math.hypot(dvx, dvz);
          if (dv < 6.2 && dv > 0.01) {
            vehicleNear = true;
            a.fleeDirX = dvx / dv;
            a.fleeDirZ = dvz / dv;
            a.state = a.type === 'cow' ? 'yield' : 'flee';
            a.fleeTimer = a.type === 'cow' ? 2.0 : 3.2;
          }
        }
        if (!vehicleNear && trafficCars && isNear) {
          for (let j = 0; j < trafficCars.length; j++) {
            const c = trafficCars[j];
            if (c.speed < 1.5) continue;
            const dvx = a.root.position.x - c.root.position.x;
            const dvz = a.root.position.z - c.root.position.z;
            const dv = Math.hypot(dvx, dvz);
            if (dv < 4.5 && dv > 0.01) {
              a.fleeDirX = dvx / dv;
              a.fleeDirZ = dvz / dv;
              a.state = a.type === 'cow' ? 'yield' : 'flee';
              a.fleeTimer = 1.8;
              break;
            }
          }
        }

        if (dist < 2.2) {
          // Calmly pause & glance toward player
          a.state = a.type === 'cow' ? 'rest' : 'look';
          targetSpeed = 0;
          a.targetHeading = Math.atan2(-dxp, -dzp);
        } else {
          a.stateTimer -= dt;
          if (a.stateTimer <= 0) {
            const r = Math.random();
            if (a.state === 'walk') {
              if (a.type === 'dog') {
                a.state = r < 0.55 ? 'sniff' : 'rest';
                a.stateTimer = 2.6 + Math.random() * 3.2;
              } else if (a.type === 'cat') {
                a.state = r < 0.5 ? 'look' : 'rest';
                a.stateTimer = 2.8 + Math.random() * 3.8;
              } else {
                a.state = r < 0.65 ? 'graze' : 'rest';
                a.stateTimer = 4.2 + Math.random() * 4.5;
              }
            } else {
              a.state = 'walk';
              a.stateTimer = 5.5 + Math.random() * 8.0;
            }
          }

          if (a.state === 'walk') {
            targetSpeed = a.baseSpeed;
            if (a.axis === 'x') {
              if (Math.abs(a.root.position.x - a.bx) > a.range) a.dir *= -1;
              moveX = a.dir;
              moveZ = 0;
              a.targetHeading = a.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
            } else {
              if (Math.abs(a.root.position.z - a.bz) > a.range) a.dir *= -1;
              moveX = 0;
              moveZ = a.dir;
              a.targetHeading = a.dir > 0 ? 0 : Math.PI;
            }
          }
        }
      }

      a.curSpeed = damp(a.curSpeed, targetSpeed, targetSpeed > a.curSpeed ? 5.0 : 7.0, dt);
      a.heading = lerpAngle(a.heading, a.targetHeading, Math.min(1, dt * (a.state === 'flee' ? 8.5 : 4.2)));
      a.root.rotation.y = a.heading;

      if (a.curSpeed > 0.03) {
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.001) {
          a.root.position.x = THREE.MathUtils.clamp(
            a.root.position.x + (moveX / len) * a.curSpeed * dt,
            -WORLD_HALF + 8,
            WORLD_HALF - 8
          );
          a.root.position.z = THREE.MathUtils.clamp(
            a.root.position.z + (moveZ / len) * a.curSpeed * dt,
            -WORLD_HALF + 8,
            WORLD_HALF - 8
          );
          if (world?.resolveCircleCollision) {
            world.resolveCircleCollision(a.root.position, a.type === 'cow' ? 0.72 : 0.35);
          }
        }
      }

      if (updatePose) {
        let wantY = 0;
        let wantPitch = 0;
        let wantSway = 0;

        if (a.state === 'flee') {
          a.phase += dt * (a.type === 'dog' ? 14 : 13);
          wantY = Math.abs(Math.sin(a.phase)) * 0.075;
          wantPitch = 0.08;
          wantSway = Math.sin(a.phase) * 0.06;
        } else if (a.curSpeed > 0.1) {
          a.phase += dt * (a.curSpeed * (a.type === 'cow' ? 3.2 : 5.4));
          const bobAmp = a.type === 'cow' ? 0.028 : 0.04;
          wantY = Math.abs(Math.sin(a.phase)) * bobAmp;
          wantSway = Math.sin(a.phase) * (a.type === 'cow' ? 0.022 : 0.035);
          wantPitch = 0;
        } else if (a.state === 'sniff') {
          a.phase += dt * 4.5;
          wantY = -0.02;
          wantPitch = 0.23 + Math.sin(a.phase) * 0.04;
          wantSway = Math.sin(a.phase * 0.6) * 0.025;
        } else if (a.state === 'graze') {
          a.phase += dt * 2.2;
          wantY = -0.015;
          wantPitch = 0.2 + Math.sin(a.phase) * 0.045;
          wantSway = Math.sin(a.phase * 0.45) * 0.015;
        } else if (a.state === 'rest') {
          a.phase += dt * 1.4;
          wantY = a.type === 'cow' ? -0.06 : -0.055;
          wantSway = Math.sin(a.phase) * 0.012;
          wantPitch = 0;
        } else if (a.state === 'look') {
          a.phase += dt * 1.8;
          wantY = Math.sin(a.phase) * 0.008;
          wantSway = Math.sin(a.phase * 0.7) * 0.02;
        }

        a.bodyY = damp(a.bodyY, wantY, 8, dt);
        a.pitchX = damp(a.pitchX, wantPitch, 7, dt);
        a.swayZ = damp(a.swayZ, wantSway, 8, dt);
        a.model.position.y = a.bodyY;
        a.model.rotation.x = a.pitchX;
        a.model.rotation.z = a.swayZ;
      }
    }
  }
}

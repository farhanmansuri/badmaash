import * as THREE from 'three';
import { ROAD_COORDS, WORLD_HALF } from './world.js';
import { createContactShadowTexture } from './textures.js';

export class PoliceWantedSystem {
  constructor(assets, scene, world) {
    this.assets = assets;
    this.scene = scene;
    this.world = world;

    this.heat = 0; // 0..5.5
    this.stars = 0; // integer 0..5
    this.evadeTimer = 0; // seconds out of police line-of-sight
    this.inSight = false;

    this.cars = [];
    this.officers = [];
    this.shadowTex = createContactShadowTexture();
    this.strobeTimer = 0;
    this.arrestProgress = 0;
  }

  reportCrime(heatGain = 1.0) {
    this.heat = Math.min(5.0, this.heat + heatGain);
    this.stars = Math.min(5, Math.max(this.stars, Math.ceil(this.heat)));
    this.evadeTimer = 0;
    this.inSight = true;
  }

  clearWanted() {
    this.heat = 0;
    this.stars = 0;
    this.evadeTimer = 0;
    this.inSight = false;
    this.arrestProgress = 0;

    for (const c of this.cars) this.scene.remove(c.root);
    for (const o of this.officers) this.scene.remove(o.root);
    this.cars = [];
    this.officers = [];
  }

  spawnPoliceCar(playerPos) {
    const model = this.assets.instantiateNormalized('suv', { targetLength: 4.7 });
    const root = new THREE.Group();

    if (model) {
      // Classic Indian City Police white-blue patrol livery tint
      model.traverse((o) => {
        if (o.isMesh && o.material) {
          const m = o.material.clone();
          if (m.color) m.color.set('#e2e8f0');
          o.material = m;
        }
      });
      root.add(model);
    }

    // Flashing red/blue rooftop lightbar
    const barBase = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.12, 0.34),
      new THREE.MeshStandardMaterial({ color: '#0f172a' })
    );
    barBase.position.set(0, 1.72, 0.1);
    const redMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const blueMat = new THREE.MeshBasicMaterial({ color: '#2563eb' });
    const redLamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.28), redMat);
    redLamp.position.set(-0.32, 1.82, 0.1);
    const blueLamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.28), blueMat);
    blueLamp.position.set(0.32, 1.82, 0.1);
    root.add(barBase, redLamp, blueLamp);

    // Spawn cleanly on nearest ROAD_COORDS avenue 44–62 m away from player
    const nearRoadX = ROAD_COORDS.reduce((a, b) => (Math.abs(b - playerPos.x) < Math.abs(a - playerPos.x) ? b : a));
    const nearRoadZ = ROAD_COORDS.reduce((a, b) => (Math.abs(b - playerPos.z) < Math.abs(a - playerPos.z) ? b : a));
    const useNS = Math.random() > 0.5;
    const dirSign = Math.random() > 0.5 ? 1 : -1;
    const sx = useNS
      ? nearRoadX + (dirSign > 0 ? 3.5 : -3.5)
      : THREE.MathUtils.clamp(playerPos.x + dirSign * (46 + Math.random() * 14), -WORLD_HALF + 14, WORLD_HALF - 14);
    const sz = useNS
      ? THREE.MathUtils.clamp(playerPos.z + dirSign * (46 + Math.random() * 14), -WORLD_HALF + 14, WORLD_HALF - 14)
      : nearRoadZ + (dirSign > 0 ? -3.5 : 3.5);
    root.position.set(sx, 0, sz);
    this.scene.add(root);

    this.cars.push({
      root,
      redMat,
      blueMat,
      speed: 0,
      deployTimer: 4.5 + Math.random() * 3,
      deployed: false,
    });
  }

  spawnOfficer(x, z) {
    const key = this.assets.has('npc_man') ? 'npc_man' : 'npc_walker';
    const model = this.assets.instantiateNormalized(key, { targetHeight: 1.78 });
    const root = new THREE.Group();

    if (model) {
      // Modern Indian City Police khaki uniform tint (NOT army camouflage!)
      model.traverse((o) => {
        if (o.isMesh && o.material) {
          const m = o.material.clone();
          if (m.color) m.color.multiply(new THREE.Color('#c9ad7c'));
          o.material = m;
        }
      });
      root.add(model);
    }

    // Dark navy peaked police cap on head
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.15, 0.1, 10),
      new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.5 })
    );
    cap.position.set(0, 1.74, 0);
    const brim = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.025, 0.16),
      new THREE.MeshStandardMaterial({ color: '#0f172a' })
    );
    brim.position.set(0, 1.7, 0.12);
    root.add(cap, brim);

    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.65 })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.03;
    root.add(sh);

    root.position.set(x, 0.24, z);
    this.scene.add(root);

    this.officers.push({
      root,
      model,
      hp: 80,
      shootTimer: 1.2 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      dyingTimer: 0,
    });
  }

  spawnEnemyTracer(fromPos, toPos) {
    if (!this.tracers) this.tracers = [];
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(fromPos.x, fromPos.y + 1.25, fromPos.z),
      new THREE.Vector3(toPos.x, toPos.y + 1.0, toPos.z),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: '#ff6b6b', transparent: true, opacity: 0.92 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.09 });
  }

  damageOfficer(off, amount, onKill) {
    if (off.dyingTimer > 0) return;
    off.hp -= amount;
    if (off.hp <= 0) {
      off.dyingTimer = 0.42;
      const drop = 120 + Math.floor(Math.random() * 130);
      if (onKill) onKill(drop);
      else if (this.onOfficerDefeated) this.onOfficerDefeated(drop);
      this.reportCrime(0.65);
    }
  }

  update(dt, playerPos, playerSpeed, isInVehicle, onDamagePlayer, onBusted, onEscape, sound) {
    // Tick active enemy tracers even if wanted just cleared
    if (this.tracers?.length) {
      for (let i = this.tracers.length - 1; i >= 0; i--) {
        const t = this.tracers[i];
        t.life -= dt;
        if (t.life <= 0) {
          this.scene.remove(t.line);
          t.line.geometry.dispose();
          t.line.material.dispose();
          this.tracers.splice(i, 1);
        }
      }
    }

    if (this.stars === 0) return;

    this.strobeTimer += dt * 9;
    const redOn = Math.sin(this.strobeTimer) > 0;

    // Maintain desired patrol vehicle count based on 1..5 stars
    const desiredCars = Math.min(5, this.stars);
    if (this.cars.length < desiredCars) {
      this.spawnPoliceCar(playerPos);
    }

    let closestDist = 999;

    // Update police patrol cars
    for (const c of this.cars) {
      c.redMat.color.set(redOn ? '#ff2a2a' : '#4a1111');
      c.blueMat.color.set(redOn ? '#10244a' : '#38bdf8');

      const dx = playerPos.x - c.root.position.x;
      const dz = playerPos.z - c.root.position.z;
      const dist = Math.hypot(dx, dz);
      closestDist = Math.min(closestDist, dist);

      const targetYaw = Math.atan2(dx, dz);
      c.root.rotation.y = targetYaw;

      const desiredSpeed = dist > 16 ? Math.min(18, 9 + this.stars * 2.1) : 0;
      c.speed = THREE.MathUtils.lerp(c.speed, desiredSpeed, Math.min(1, dt * 3.5));

      c.root.position.x += Math.sin(targetYaw) * c.speed * dt;
      c.root.position.z += Math.cos(targetYaw) * c.speed * dt;
      this.world.resolveCircleCollision(c.root.position, 2.0);

      // Deploy a foot officer when near the player
      if (!c.deployed && dist < 24 && this.officers.length < this.stars + 2) {
        c.deployed = true;
        this.spawnOfficer(c.root.position.x + 2.6, c.root.position.z);
      }
    }

    // Update Indian city police foot officers
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const off = this.officers[i];
      if (off.dyingTimer > 0) {
        off.dyingTimer -= dt;
        off.root.rotation.x = THREE.MathUtils.lerp(off.root.rotation.x, Math.PI / 2, Math.min(1, dt * 10));
        off.root.position.y = Math.max(0.05, off.root.position.y - dt * 0.6);
        if (off.dyingTimer <= 0) {
          this.scene.remove(off.root);
          this.officers.splice(i, 1);
        }
        continue;
      }

      const dx = playerPos.x - off.root.position.x;
      const dz = playerPos.z - off.root.position.z;
      const dist = Math.hypot(dx, dz);
      closestDist = Math.min(closestDist, dist);

      off.root.rotation.y = Math.atan2(dx, dz);

      if (dist > 7.5) {
        const moveSpd = 3.8 + this.stars * 0.35;
        off.root.position.x += (dx / dist) * moveSpd * dt;
        off.root.position.z += (dz / dist) * moveSpd * dt;
        this.world.resolveCircleCollision(off.root.position, 0.55);
        off.phase += dt * 11;
        if (off.model) {
          off.model.position.y = Math.abs(Math.sin(off.phase)) * 0.05;
          off.model.rotation.z = Math.sin(off.phase) * 0.04;
        }
      }

      // Fictional arrest check if player stands still right next to an officer
      if (dist < 3.4 && Math.abs(playerSpeed) < 2.2) {
        this.arrestProgress += dt;
        if (this.arrestProgress > 2.2) {
          this.arrestProgress = 0;
          if (onBusted) onBusted();
          return;
        }
      } else {
        this.arrestProgress = Math.max(0, this.arrestProgress - dt * 0.8);
      }

      // Fictional ranged fire at 2★+ with visible red tracer & audio cue
      if (this.stars >= 2 && dist < 34) {
        off.shootTimer -= dt;
        if (off.shootTimer <= 0) {
          off.shootTimer = Math.max(0.85, 2.3 - this.stars * 0.25);
          this.spawnEnemyTracer(off.root.position, playerPos);
          if (sound?.playGunshot) sound.playGunshot('pistol');
          if (onDamagePlayer) {
            onDamagePlayer(isInVehicle ? 4 : 7);
          }
        }
      }
    }

    // Escape / cooldown timer when player breaks far away from police
    if (closestDist > 58) {
      this.inSight = false;
      this.evadeTimer += dt;
      if (this.evadeTimer > 12) {
        const escapedStars = this.stars;
        this.clearWanted();
        if (onEscape && escapedStars > 0) {
          onEscape(escapedStars * 250, escapedStars);
        }
      }
    } else {
      this.inSight = true;
      this.evadeTimer = 0;
    }
  }
}

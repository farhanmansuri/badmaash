import * as THREE from 'three';

export const WEAPON_SPECS = [
  {
    id: 'unarmed',
    name: 'Unarmed',
    magSize: 0,
    reserve: 0,
    fireRate: 0.45,
    reloadTime: 0,
    damage: 0,
    range: 0,
    spread: 0,
    pellets: 0,
    recoil: 0,
    color: '#94a3b8',
    len: 0,
  },
  {
    id: 'pistol',
    name: 'Service Pistol',
    magSize: 12,
    reserve: 96,
    fireRate: 0.28,
    reloadTime: 1.1,
    damage: 24,
    range: 52,
    spread: 0.018,
    pellets: 1,
    recoil: 0.08,
    color: '#1f2937',
    len: 0.28,
  },
  {
    id: 'heavy_pistol',
    name: 'Heavy Pistol',
    magSize: 8,
    reserve: 64,
    fireRate: 0.42,
    reloadTime: 1.35,
    damage: 42,
    range: 58,
    spread: 0.014,
    pellets: 1,
    recoil: 0.14,
    color: '#475569',
    len: 0.34,
  },
  {
    id: 'smg',
    name: 'Compact SMG',
    magSize: 30,
    reserve: 180,
    fireRate: 0.1,
    reloadTime: 1.5,
    damage: 14,
    range: 44,
    spread: 0.038,
    pellets: 1,
    recoil: 0.05,
    color: '#0f172a',
    len: 0.42,
  },
  {
    id: 'rifle',
    name: 'Carbine Rifle',
    magSize: 28,
    reserve: 168,
    fireRate: 0.14,
    reloadTime: 1.85,
    damage: 28,
    range: 75,
    spread: 0.016,
    pellets: 1,
    recoil: 0.075,
    color: '#334155',
    len: 0.68,
  },
  {
    id: 'shotgun',
    name: 'Scatter Shotgun',
    magSize: 6,
    reserve: 42,
    fireRate: 0.68,
    reloadTime: 1.9,
    damage: 16,
    range: 28,
    spread: 0.085,
    pellets: 6,
    recoil: 0.22,
    color: '#3f3f46',
    len: 0.72,
  },
];

export class CombatSystem {
  constructor(scene, player) {
    this.scene = scene;
    this.player = player;
    this.activeIdx = 0; // 0 = unarmed
    this.aiming = false;
    this.firing = false;
    this.fireCooldown = 0;
    this.reloading = false;
    this.reloadTimer = 0;

    // Ammo inventory per weapon id
    this.ammo = {};
    for (const w of WEAPON_SPECS) {
      this.ammo[w.id] = { mag: w.magSize, reserve: w.reserve };
    }

    // Simple stylized fictional prop mesh attached to player's hand / root
    this.propGroup = new THREE.Group();
    this.propMesh = new THREE.Group();
    this.muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#ffe57f', transparent: true, opacity: 0.95 })
    );
    this.muzzleFlash.visible = false;
    this.muzzleTimer = 0;
    this.muzzleLight = new THREE.PointLight('#ffca55', 0, 10);
    this.propGroup.add(this.propMesh, this.muzzleFlash, this.muzzleLight);
    this.player.root.add(this.propGroup);

    // Pool of tracers & sparks (zero GC churn on mobile)
    this.tracers = [];
    this.sparks = [];
    this._ray = new THREE.Raycaster();
    this._tmpStart = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpEnd = new THREE.Vector3();

    this.rebuildProp();
  }

  get currentWeapon() {
    return WEAPON_SPECS[this.activeIdx] || WEAPON_SPECS[0];
  }

  get currentAmmo() {
    return this.ammo[this.currentWeapon.id];
  }

  selectWeapon(idx) {
    const clamped = Math.max(0, Math.min(WEAPON_SPECS.length - 1, idx));
    if (clamped === this.activeIdx) return;
    this.activeIdx = clamped;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0.15;
    if (clamped === 0) this.aiming = false;
    this.rebuildProp();
  }

  rebuildProp() {
    while (this.propMesh.children.length > 0) {
      this.propMesh.remove(this.propMesh.children[0]);
    }
    const w = this.currentWeapon;
    if (w.id === 'unarmed') {
      this.propGroup.visible = false;
      return;
    }
    this.propGroup.visible = true;
    const mat = new THREE.MeshStandardMaterial({ color: w.color, metalness: 0.45, roughness: 0.45 });
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.08), mat);
    grip.position.set(0, -0.05, -0.04);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.07, w.len), mat);
    barrel.position.set(0, 0.02, w.len * 0.42);
    this.propMesh.add(grip, barrel);

    this.muzzleFlash.position.set(0, 0.02, w.len * 0.92 + 0.06);
    this.muzzleLight.position.copy(this.muzzleFlash.position);
  }

  startReload(sound) {
    const w = this.currentWeapon;
    const a = this.currentAmmo;
    if (w.id === 'unarmed' || this.reloading) return false;
    if (a.mag >= w.magSize || a.reserve <= 0) return false;
    this.reloading = true;
    this.reloadTimer = w.reloadTime;
    if (sound?.playReload) sound.playReload();
    return true;
  }

  spawnTracer(start, end) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.065 });
  }

  spawnImpactSpark(pos, color = '#fbbf24') {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 5, 5),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.sparks.push({ mesh, life: 0.16 });
  }

  update(dt, { camera, world, vehicles, peds, police, sound, onShot }) {
    // Update active visual FX
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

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

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      s.mesh.scale.multiplyScalar(0.88);
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.sparks.splice(i, 1);
      }
    }

    // Hide weapon prop when inside a vehicle
    if (this.player.inVehicle) {
      this.propGroup.visible = false;
      this.firing = false;
      this.aiming = false;
      return 0;
    }

    const w = this.currentWeapon;
    this.propGroup.visible = w.id !== 'unarmed';
    if (w.id === 'unarmed') return 0;

    // Position prop cleanly near player's right shoulder/hand facing forward
    this.propGroup.position.set(-0.28, this.aiming ? 1.32 : 1.12, this.aiming ? 0.34 : 0.2);
    this.propGroup.rotation.set(this.aiming ? 0 : 0.35, 0, 0);

    // Reload tick
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const a = this.currentAmmo;
        const need = w.magSize - a.mag;
        const take = Math.min(need, a.reserve);
        a.mag += take;
        a.reserve -= take;
      }
      return 0;
    }

    if (this.fireCooldown > 0) this.fireCooldown -= dt;

    let recoilKick = 0;
    if (this.firing && this.fireCooldown <= 0) {
      const a = this.currentAmmo;
      if (a.mag <= 0) {
        if (a.reserve > 0) {
          this.startReload(sound);
        } else if (sound?.playEmptyClick) {
          sound.playEmptyClick();
        }
        this.fireCooldown = 0.3;
        return 0;
      }

      a.mag--;
      this.fireCooldown = w.fireRate;
      this.muzzleFlash.visible = true;
      this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      this.muzzleLight.intensity = 9;
      this.muzzleTimer = 0.055;
      recoilKick = w.recoil;

      if (sound?.playGunshot) sound.playGunshot(w.id);

      // Turn character smoothly toward camera aim direction
      camera.getWorldDirection(this._tmpDir);
      this.player.heading = Math.atan2(this._tmpDir.x, this._tmpDir.z);
      this.player.root.rotation.y = this.player.heading;

      // World muzzle origin
      this.muzzleFlash.getWorldPosition(this._tmpStart);

      // Fire pellet(s) along camera center crosshair
      for (let p = 0; p < w.pellets; p++) {
        const dir = this._tmpDir.clone();
        dir.x += (Math.random() - 0.5) * w.spread;
        dir.y += (Math.random() - 0.5) * w.spread;
        dir.z += (Math.random() - 0.5) * w.spread;
        dir.normalize();

        this._ray.set(camera.position, dir);
        this._ray.far = w.range + 10;

        let hitPoint = camera.position.clone().addScaledVector(dir, w.range);
        let hitAnything = false;

        // Check police officers hit
        if (police?.officers?.length) {
          for (const off of police.officers) {
            const dist = Math.hypot(
              off.root.position.x - this._tmpStart.x,
              off.root.position.z - this._tmpStart.z
            );
            if (dist > w.range) continue;
            const target = new THREE.Vector3(off.root.position.x, off.root.position.y + 1.0, off.root.position.z);
            const rayDist = this._ray.ray.distanceToPoint(target);
            if (rayDist < 0.85) {
              hitPoint.copy(target);
              hitAnything = true;
              police.damageOfficer(off, w.damage);
              this.spawnImpactSpark(target, '#ef4444');
              break;
            }
          }
        }

        // Check parked vehicles hit
        if (!hitAnything && vehicles?.length) {
          for (const v of vehicles) {
            const target = new THREE.Vector3(v.root.position.x, v.root.position.y + 0.9, v.root.position.z);
            const dist = target.distanceTo(this._tmpStart);
            if (dist > w.range) continue;
            if (this._ray.ray.distanceToPoint(target) < v.spec.radius * 0.95) {
              hitPoint.copy(target);
              hitAnything = true;
              v.health = Math.max(15, v.health - w.damage * 0.35);
              this.spawnImpactSpark(target, '#fb923c');
              break;
            }
          }
        }

        if (!hitAnything) {
          this.spawnImpactSpark(hitPoint, '#fde68a');
        }
        this.spawnTracer(this._tmpStart.clone(), hitPoint);
      }

      // Trigger panic in nearby civilians & raise police wanted heat
      if (peds?.triggerPanic) {
        peds.triggerPanic(this.player.root.position.x, this.player.root.position.z, 36);
      }
      if (police?.reportCrime) {
        police.reportCrime(0.55);
      }
      if (onShot) onShot(w);
    }

    return recoilKick;
  }
}

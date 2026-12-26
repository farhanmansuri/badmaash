import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AssetManager } from './assets.js';
import { CityWorld, BLOCK_COORDS, BLOCK_SIZE, WORLD_HALF, getDistrictName } from './world.js';
import { VEHICLE_SPECS, VehicleEntity, getVehicleSpec } from './vehicles.js';
import { PlayerController } from './player.js';
import { AnimalManager, PedestrianManager, TrafficManager } from './ai.js';
import { MissionEconomySystem } from './missions.js';
import { SoundEngine } from './audio.js';
import { CombatSystem, WEAPON_SPECS } from './combat.js';
import { PoliceWantedSystem } from './police.js';
import { WeaponWheel } from './weaponWheel.js';
import { StoryDirector, STORY_CHAPTERS } from './story.js';

const QUALITY_PRESETS = {
  low: { dpr: 1.0, shadows: false, traffic: 6, peds: 6, fogFar: 260 },
  medium: { dpr: 1.4, shadows: true, traffic: 10, peds: 10, fogFar: 360 },
  high: { dpr: 2.0, shadows: true, traffic: 16, peds: 14, fogFar: 460 },
};

export class ArpitCityEngine {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');

    this.isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isTouchDevice,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.isTouchDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.2,
      560
    );

    // Single shared headlight SpotLight (attached only to active player vehicle)
    this.sharedHeadSpot = new THREE.SpotLight('#fff0c4', 0, 36, Math.PI / 5, 0.5, 1.4);
    this.sharedHeadTarget = new THREE.Object3D();
    this.scene.add(this.sharedHeadSpot, this.sharedHeadTarget);
    this.sharedHeadSpot.target = this.sharedHeadTarget;

    // Subtle PBR environment reflections for metallic cars & glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    this.assets = new AssetManager();
    this.sound = new SoundEngine();

    this.vehicles = [];
    this.activeVehicle = null;
    this.started = false;
    this.paused = false;
    this.contextLost = false;
    this.timeScale = 1.0;

    // Time of day (0..24)
    this.timeOfDay = 10.5;
    this.autoFollow = true;
    this.camMode = 0; // 0 = Chase, 1 = Close, 2 = High
    this.shakeIntensity = 0;
    this.camYaw = Math.PI; // looking down +Z initially
    this.camPitch = 0.34;
    this.camDragging = false;
    this.camUserCooldown = 0; // pauses auto-follow after user drags
    this.camResetting = false;
    this.camPos = new THREE.Vector3(10, 12, -4);
    this.camLook = new THREE.Vector3(10, 1, 14);
    this._camTargetPos = new THREE.Vector3();
    this._camTargetLook = new THREE.Vector3();

    // Input state
    this.keys = new Set();
    this.touch = { joyX: 0, joyY: 0, gas: false, brake: false, sprint: false, handbrake: false };
    this.quality = this.isTouchDevice ? 'medium' : 'high';
    this.toastTimer = null;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.minimapAccum = 0;
    this.lastTime = performance.now();
    this.nearestInteract = null;
    this.nearestVehicle = null;

    // Android lifecycle: pause audio & simulation on tab switch / screen lock + recover WebGL context
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.paused = true;
        if (this.sound?.ctx?.state === 'running') this.sound.ctx.suspend().catch(() => {});
      } else {
        this.paused = false;
        this.lastTime = performance.now();
        if (this.started && !this.sound?.muted && this.sound?.ctx?.state === 'suspended') {
          this.sound.ctx.resume().catch(() => {});
        }
      }
    });
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.lastTime = performance.now();
    });

    this.bindUI();
    this.bindInput();
    this.applyQuality(this.quality);
    this.handleResize();
  }

  async init() {
    const statusEl = document.getElementById('loading-status');
    const pctEl = document.getElementById('loading-pct');
    const barEl = document.getElementById('loading-bar');

    const LOADING_TIPS = [
      'Explore the city your way.',
      'Discover hidden locations.',
      'Drive, ride, and explore.',
      'Build your own story.',
      'The city is yours.',
    ];
    let tipIdx = 0;
    const tipEl = document.getElementById('loading-tip');
    const tipTimer = setInterval(() => {
      tipIdx = (tipIdx + 1) % LOADING_TIPS.length;
      if (tipEl) tipEl.textContent = LOADING_TIPS[tipIdx];
    }, 2400);

    await this.assets.loadAll((progress, label) => {
      const pct = Math.round(progress * 100);
      if (statusEl) statusEl.textContent = `Loading ${label}...`;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (barEl) barEl.style.width = `${pct}%`;
    });

    if (statusEl) statusEl.textContent = 'Building BADMAASH...';
    this.world = new CityWorld(this.scene, this.assets);
    this.player = new PlayerController(this.assets, this.scene);
    this.combat = new CombatSystem(this.scene, this.player);
    this.weaponWheel = new WeaponWheel(this.combat, {
      onOpen: () => {
        this.sound.unlock();
        this.combat.firing = false;
      },
      onHover: () => {
        if (this.sound?.playClick) this.sound.playClick();
      },
      onClose: (selectedIdx) => {
        this.updateWeaponHUD();
        if (selectedIdx !== null && selectedIdx !== undefined) {
          const w = WEAPON_SPECS[selectedIdx];
          if (w) {
            this.sound.playClick();
            this.showToast(w.id === 'unarmed' ? 'Weapon holstered' : `Equipped ${w.name}`);
          }
        }
      },
    });
    this.police = new PoliceWantedSystem(this.assets, this.scene, this.world);
    this.police.onOfficerDefeated = (cash) => {
      this.missions.addMoney(cash);
      this.updateMoneyHUD();
      this.sound.playCash();
      this.showToast(`Officer Down! +₹${cash}`);
    };
    this.missions = new MissionEconomySystem(this.scene);
    this.story = new StoryDirector();
    this.sirenTimer = 0;
    this.sirenHigh = true;
    this.respawning = false;

    // Spawn iconic starter vehicles cleanly on the asphalt road near player spawn
    this.spawnVehicle('auto_rickshaw', 4, 19, 0);
    this.spawnVehicle('scooter', 4, 12, 0.25);
    this.spawnVehicle('motorcycle', 4, 26, -0.1);
    this.spawnVehicle('cafe_racer', -3.5, 16, 0.15);
    this.spawnVehicle('ferrari', -4, 24, 0);
    this.spawnVehicle('taxi', 24, 3.5, Math.PI * 0.5);
    this.spawnVehicle('food_truck', 36, -4, -Math.PI * 0.5);
    this.spawnVehicle('suv', -3.5, 44, 0);
    this.spawnVehicle('indian_bus', 60, -24, 0);

    const preset = QUALITY_PRESETS[this.quality];
    this.traffic = new TrafficManager(this.assets, this.scene, this.world, preset.traffic);
    this.peds = new PedestrianManager(this.assets, this.scene, preset.peds);
    this.animals = new AnimalManager(this.assets, this.scene);

    this.populateGarageModal();
    this.populateWeaponModal();
    this.updateMoneyHUD();
    this.updateMissionHUD(0);

    if (statusEl) statusEl.textContent = 'Ready';
    if (pctEl) pctEl.textContent = '100%';
    if (barEl) barEl.style.width = '100%';
    clearInterval(tipTimer);

    // Transition smoothly from cinematic loading screen to BADMAASH Main Menu
    setTimeout(() => {
      document.getElementById('loading-screen')?.classList.add('hidden');
      document.getElementById('main-menu')?.classList.remove('hidden');
    }, 350);

    // Start live preview render loop right away
    this.lastTime = performance.now();
    this.loop();
  }

  spawnVehicle(id, x, z, heading = 0) {
    const spec = getVehicleSpec(id);
    const veh = new VehicleEntity(this.assets, spec, x, z, heading);
    this.scene.add(veh.root);
    this.vehicles.push(veh);
    return veh;
  }

  start({ freeRoam = false, reset = false, openGarage = false } = {}) {
    this.sound.unlock();
    if (reset) {
      this.missions.reset();
      this.police.clearWanted();
      this.player.health = 100;
      this.updateMoneyHUD();
      this.updateMissionHUD(0);
    }
    this.started = true;
    // Snap chase camera right behind the player immediately
    const fp = this.player.root.position;
    this.camYaw = this.player.heading + Math.PI;
    this.camPitch = 0.28;
    this.camPos.set(
      fp.x + Math.sin(this.camYaw) * 6.0,
      fp.y + 3.1,
      fp.z + Math.cos(this.camYaw) * 6.0
    );
    this.camLook.set(fp.x, fp.y + 1.4, fp.z);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    document.getElementById('loading-screen')?.classList.add('hidden');
    document.getElementById('main-menu')?.classList.add('hidden');
    document.getElementById('hud')?.classList.remove('hidden');
    document.getElementById('mission-card')?.classList.toggle('hidden', freeRoam);
    if (this.isTouchDevice) {
      document.getElementById('mobile-controls')?.classList.add('visible');
      const chk = document.getElementById('toggle-touch');
      if (chk) chk.checked = true;
    }
    if (openGarage) {
      document.getElementById('garage-modal')?.classList.remove('hidden');
    } else if (freeRoam) {
      this.showToast('Free Roam — Apni Marzi, Apna Sheher!');
    } else {
      const ch = this.missions.currentMission;
      const idx = (this.missions.state.missionIdx % STORY_CHAPTERS.length) + 1;
      if (this.story && ch?.intro) {
        this.story.playLines(`CHAPTER ${idx} / ${STORY_CHAPTERS.length} • ${ch.title.toUpperCase()}`, ch.intro);
      }
      this.showToast(`Chapter ${idx}: ${ch.title}`);
    }
  }

  applyQuality(level) {
    this.quality = level;
    const p = QUALITY_PRESETS[level] || QUALITY_PRESETS.medium;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.dpr));
    this.renderer.shadowMap.enabled = p.shadows;
    if (this.world?.sunLight) this.world.sunLight.castShadow = p.shadows;
    this.camera.far = Math.max(580, p.fogFar + 140);
    this.camera.updateProjectionMatrix();
    if (this.traffic) this.traffic.setTargetCount(p.traffic);
    if (this.peds) this.peds.setTargetCount(p.peds);

    document.querySelectorAll('#quality-select button').forEach((b) => {
      b.classList.toggle('active', b.dataset.q === level);
    });
  }

  handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  bindUI() {
    window.addEventListener('resize', () => this.handleResize());

    document.getElementById('menu-continue')?.addEventListener('click', () => this.start());
    document.getElementById('menu-new')?.addEventListener('click', () => this.start({ reset: true }));
    document.getElementById('menu-freeroam')?.addEventListener('click', () => this.start({ freeRoam: true }));
    document.getElementById('menu-missions')?.addEventListener('click', () => this.start({ freeRoam: false }));
    document.getElementById('menu-garage')?.addEventListener('click', () => this.start({ openGarage: true }));
    document.getElementById('menu-settings')?.addEventListener('click', () => {
      document.getElementById('settings-modal')?.classList.remove('hidden');
    });
    document.getElementById('menu-exit')?.addEventListener('click', () => {
      this.started = false;
      if (this.weaponWheel?.isOpen) this.weaponWheel.close(false);
      document.getElementById('hud')?.classList.add('hidden');
      document.getElementById('main-menu')?.classList.remove('hidden');
      this.showToast('Returned to BADMAASH menu');
    });

    document.getElementById('btn-garage')?.addEventListener('click', () => {
      document.getElementById('garage-modal')?.classList.remove('hidden');
    });
    document.getElementById('close-garage')?.addEventListener('click', () => {
      document.getElementById('garage-modal')?.classList.add('hidden');
    });

    document.getElementById('btn-weapons')?.addEventListener('click', () => {
      if (this.activeVehicle) {
        this.showToast('Exit vehicle to switch weapons');
        return;
      }
      this.weaponWheel?.toggle();
    });
    document.getElementById('close-weapons')?.addEventListener('click', () => {
      document.getElementById('weapon-modal')?.classList.add('hidden');
    });

    document.getElementById('btn-settings')?.addEventListener('click', () => {
      document.getElementById('settings-modal')?.classList.remove('hidden');
    });
    document.getElementById('close-settings')?.addEventListener('click', () => {
      document.getElementById('settings-modal')?.classList.add('hidden');
    });
    document.getElementById('resume-btn')?.addEventListener('click', () => {
      document.getElementById('settings-modal')?.classList.add('hidden');
    });

    document.getElementById('btn-time')?.addEventListener('click', () => {
      this.timeOfDay = this.timeOfDay > 17 || this.timeOfDay < 6 ? 10.5 : 21.0;
      const sl = document.getElementById('time-slider');
      if (sl) sl.value = String(this.timeOfDay);
      this.showToast(this.timeOfDay >= 19 || this.timeOfDay < 6 ? 'Night mode active' : 'Daylight active');
    });

    document.getElementById('time-slider')?.addEventListener('input', (e) => {
      this.timeOfDay = parseFloat(e.target.value);
    });

    document.getElementById('btn-audio')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.setMuted(!this.sound.muted);
      this.showToast(this.sound.muted ? 'Audio muted' : 'Audio enabled');
    });

    document.querySelectorAll('#quality-select button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.applyQuality(btn.dataset.q);
        this.showToast(`Graphics: ${btn.dataset.q.toUpperCase()}`);
      });
    });

    document.getElementById('toggle-touch')?.addEventListener('change', (e) => {
      document.getElementById('mobile-controls')?.classList.toggle('visible', e.target.checked);
    });
    document.getElementById('toggle-autofollow')?.addEventListener('change', (e) => {
      this.autoFollow = e.target.checked;
    });

    ['master', 'sfx', 'ambient', 'music'].forEach((ch) => {
      const el = document.getElementById(`vol-${ch}`);
      if (!el) return;
      el.value = String(this.sound.prefs[ch]);
      el.addEventListener('input', (e) => {
        this.sound.unlock();
        this.sound.setVolume(ch, parseFloat(e.target.value));
      });
    });

    document.querySelectorAll('.icon-btn, .primary-btn, .danger-btn, .close-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
      });
    });

    document.getElementById('reset-save')?.addEventListener('click', () => {
      this.missions.reset();
      this.updateMoneyHUD();
      this.updateMissionHUD(0);
      this.showToast('Progress reset to ₹2,500');
    });

    document.getElementById('interaction-prompt')?.addEventListener('click', () => {
      this.triggerInteract();
    });
  }

  populateGarageModal() {
    const grid = document.getElementById('vehicle-grid');
    if (!grid) return;
    grid.innerHTML = '';
    VEHICLE_SPECS.forEach((spec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vehicle-item';
      btn.innerHTML = `
        <div class="v-type">${spec.type}</div>
        <div class="v-name">${spec.name}</div>
        <div class="v-stats">MAX ${Math.round(spec.maxSpeed * 3.6)} KM/H</div>
      `;
      btn.addEventListener('click', () => {
        const ref = this.activeVehicle ? this.activeVehicle.root.position : this.player.root.position;
        const spawnPos = {
          x: ref.x + Math.sin(this.camYaw) * -6,
          z: ref.z + Math.cos(this.camYaw) * -6,
        };
        const v = this.spawnVehicle(spec.id, spawnPos.x, spawnPos.z, this.activeVehicle ? this.activeVehicle.heading : this.player.heading);
        if (this.activeVehicle) this.exitVehicle();
        this.enterVehicle(v);
        document.getElementById('garage-modal')?.classList.add('hidden');
        this.showToast(`Spawned ${spec.name}`);
      });
      grid.appendChild(btn);
    });
  }

  populateWeaponModal() {
    const grid = document.getElementById('weapon-grid');
    if (!grid) return;
    grid.innerHTML = '';
    WEAPON_SPECS.forEach((w, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vehicle-item';
      btn.innerHTML = `
        <div class="v-type">${w.id === 'unarmed' ? 'Holstered' : w.isMelee ? 'Melee' : `MAG ${w.magSize}`}</div>
        <div class="v-name">${w.name}</div>
        <div class="v-stats">${w.id === 'unarmed' ? 'NO AMMO' : w.isMelee ? `DMG ${w.damage} • CLOSE` : `DMG ${w.damage} • RNG ${w.range}m`}</div>
      `;
      btn.addEventListener('click', () => {
        this.combat.selectWeapon(idx);
        this.updateWeaponHUD();
        this.sound.playClick();
        document.getElementById('weapon-modal')?.classList.add('hidden');
        this.showToast(w.id === 'unarmed' ? 'Weapon holstered' : `Equipped ${w.name}`);
      });
      grid.appendChild(btn);
    });
  }

  updateWeaponHUD() {
    const w = this.combat.currentWeapon;
    const isEquipped = w.id !== 'unarmed' && !this.player.inVehicle;
    const isFirearm = isEquipped && !w.isMelee;
    document.getElementById('weapon-hud')?.classList.toggle('hidden', !isEquipped);
    document.getElementById('touch-fire')?.classList.toggle('hidden', !isEquipped);
    document.getElementById('touch-aim')?.classList.toggle('hidden', !isFirearm);
    document.getElementById('touch-reload')?.classList.toggle('hidden', !isFirearm);
    document.getElementById('crosshair')?.classList.toggle('hidden', !isFirearm || !this.combat.aiming);
    document.getElementById('touch-aim')?.classList.toggle('active-aim', this.combat.aiming);

    if (isEquipped) {
      const a = this.combat.currentAmmo;
      document.getElementById('weapon-name').textContent = w.name;
      document.getElementById('weapon-ammo').textContent = w.isMelee
        ? 'MELEE'
        : this.combat.reloading
          ? 'RELOADING...'
          : `${a.mag} / ${a.reserve}`;
    }
  }

  damagePlayer(amount) {
    if (this.respawning) return;
    this.player.health = Math.max(0, this.player.health - amount);
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.28);
    const flash = document.getElementById('damage-flash');
    if (flash) {
      flash.classList.add('show');
      clearTimeout(this._dmgTimer);
      this._dmgTimer = setTimeout(() => flash.classList.remove('show'), 180);
    }
    if (this.player.health <= 0) {
      this.triggerRespawn('WASTED');
    }
  }

  triggerRespawn(reason = 'WASTED') {
    if (this.respawning) return;
    this.respawning = true;
    this.combat.firing = false;
    this.combat.aiming = false;
    if (this.weaponWheel?.isOpen) this.weaponWheel.close(false);
    if (this.activeVehicle) this.exitVehicle();

    const overlay = document.getElementById('respawn-overlay');
    const title = document.getElementById('respawn-title');
    const sub = document.getElementById('respawn-sub');
    if (title) {
      title.textContent = reason;
      title.className = reason === 'BUSTED' ? 'respawn-title busted' : 'respawn-title';
    }
    if (sub) {
      sub.textContent =
        reason === 'BUSTED'
          ? 'Bail paid (-₹150) • Released near City Hospital'
          : 'Hospital fee (-₹150) • Respawning at City Hospital';
    }
    overlay?.classList.remove('hidden');

    setTimeout(() => {
      this.police.clearWanted();
      this.missions.spendMoney(Math.min(150, this.missions.state.money));
      this.updateMoneyHUD();
      this.player.health = 100;
      // Respawn cleanly near Central Park Hospital plaza
      this.player.root.position.set(-22, 0.24, 62);
      this.player.heading = 0;
      this.combat.selectWeapon(0);
      this.updateWeaponHUD();
      overlay?.classList.add('hidden');
      this.respawning = false;
      this.showToast('Back in BADMAASH! Apni Marzi... Apna Sheher...');
    }, 2200);
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);
      if (!this.started) return;
      this.sound.unlock();

      if (code === 'KeyF') this.toggleVehicle();
      else if (code === 'KeyE') this.triggerInteract();
      else if (code === 'KeyH') {
        this.sound.playHorn();
        const fp = this.activeVehicle ? this.activeVehicle.root.position : this.player.root.position;
        this.peds.reactToHorn(fp.x, fp.z, 22);
        this.animals?.triggerStartle(fp.x, fp.z, 24);
        this.traffic?.reactToHorn(fp.x, fp.z, 18);
      } else if (code === 'KeyG') {
        document.getElementById('garage-modal')?.classList.toggle('hidden');
      } else if (code === 'KeyT') {
        document.getElementById('btn-time')?.click();
      } else if (code === 'KeyM') {
        document.getElementById('btn-audio')?.click();
      } else if (code === 'KeyC') {
        this.cycleCameraMode();
      } else if (code === 'Tab') {
        e.preventDefault();
        if (!e.repeat && !this.activeVehicle && this.weaponWheel && !this.weaponWheel.isOpen) {
          this.weaponWheel.open('hold');
        }
      } else if (code === 'KeyQ') {
        if (!this.activeVehicle && this.weaponWheel) {
          this.weaponWheel.toggle();
        }
      } else if (code === 'KeyR') {
        if (this.activeVehicle) this.resetCamera();
        else this.combat.startReload(this.sound);
      } else if (code.startsWith('Digit') && !this.activeVehicle) {
        const idx = parseInt(code.replace('Digit', ''), 10) - 1;
        if (idx >= 0 && idx < WEAPON_SPECS.length) {
          this.combat.selectWeapon(idx);
          this.updateWeaponHUD();
        }
      } else if (code === 'Space' && !this.activeVehicle) {
        this.player.jump();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab' && this.weaponWheel?.isOpen && this.weaponWheel.mode === 'hold') {
        this.weaponWheel.close(true);
      }
    });

    // Unrestricted 360° drag-to-orbit camera with isolated pointerId & pointer capture
    let orbitPointerId = null;
    let lastX = 0;
    let lastY = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.started || orbitPointerId !== null || this.weaponWheel?.isOpen) return;
      this.sound.unlock();
      orbitPointerId = e.pointerId;
      this.camDragging = true;
      this.camResetting = false;
      this.camUserCooldown = 4.0;
      lastX = e.clientX;
      lastY = e.clientY;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on unsupported browsers
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== orbitPointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.camYaw -= dx * 0.0068;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0052, 0.06, 1.18);
      this.camUserCooldown = 4.0;
    });
    const endOrbit = (e) => {
      if (e.pointerId !== orbitPointerId) return;
      orbitPointerId = null;
      this.camDragging = false;
      this.camUserCooldown = 4.0;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };
    window.addEventListener('pointerup', endOrbit);
    window.addEventListener('pointercancel', endOrbit);

    // Virtual joystick
    const zone = document.getElementById('joystick-zone');
    const knob = document.getElementById('joystick-knob');
    if (zone && knob) {
      let joyId = null;
      const updateJoy = (clientX, clientY) => {
        const rect = zone.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxR = 42;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.touch.joyX = dx / maxR;
        this.touch.joyY = -dy / maxR; // up is positive
      };
      zone.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (joyId !== null) return;
        joyId = e.pointerId;
        try { zone.setPointerCapture(e.pointerId); } catch {}
        updateJoy(e.clientX, e.clientY);
      });
      zone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== joyId) return;
        updateJoy(e.clientX, e.clientY);
      });
      const resetJoy = (e) => {
        if (e && e.pointerId !== undefined && e.pointerId !== joyId) return;
        joyId = null;
        this.touch.joyX = 0;
        this.touch.joyY = 0;
        knob.style.transform = 'translate(0px, 0px)';
      };
      zone.addEventListener('pointerup', resetJoy);
      zone.addEventListener('pointercancel', resetJoy);
    }

    const bindHold = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      let holdId = null;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (holdId !== null) return;
        holdId = e.pointerId;
        try { el.setPointerCapture(e.pointerId); } catch {}
        this.touch[key] = true;
        el.classList.add('active');
      });
      const end = (e) => {
        if (e && e.pointerId !== undefined && e.pointerId !== holdId) return;
        holdId = null;
        this.touch[key] = false;
        el.classList.remove('active');
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    };
    bindHold('touch-gas', 'gas');
    bindHold('touch-brake', 'brake');
    bindHold('touch-sprint', 'sprint');
    bindHold('touch-handbrake', 'handbrake');

    document.getElementById('touch-jump')?.addEventListener('click', () => this.player.jump());
    document.getElementById('touch-cam')?.addEventListener('click', () => this.cycleCameraMode());
    document.getElementById('touch-cam-reset')?.addEventListener('click', () => this.resetCamera());
    document.getElementById('touch-vehicle')?.addEventListener('click', () => this.toggleVehicle());
    document.getElementById('touch-interact')?.addEventListener('click', () => this.triggerInteract());
    document.getElementById('touch-horn')?.addEventListener('click', () => {
      this.sound.playHorn();
      const fp = this.activeVehicle ? this.activeVehicle.root.position : this.player.root.position;
      this.peds.reactToHorn(fp.x, fp.z, 22);
      this.animals?.triggerStartle(fp.x, fp.z, 24);
      this.traffic?.reactToHorn(fp.x, fp.z, 18);
    });

    const fireBtn = document.getElementById('touch-fire');
    if (fireBtn) {
      let fireId = null;
      fireBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (fireId !== null) return;
        fireId = e.pointerId;
        try { fireBtn.setPointerCapture(e.pointerId); } catch {}
        this.sound.unlock();
        this.combat.firing = true;
        fireBtn.classList.add('active');
      });
      const stopFire = (e) => {
        if (e && e.pointerId !== undefined && e.pointerId !== fireId) return;
        fireId = null;
        this.combat.firing = false;
        fireBtn.classList.remove('active');
      };
      fireBtn.addEventListener('pointerup', stopFire);
      fireBtn.addEventListener('pointercancel', stopFire);
    }

    document.getElementById('touch-aim')?.addEventListener('click', () => {
      this.combat.aiming = !this.combat.aiming;
      this.updateWeaponHUD();
    });

    document.getElementById('touch-reload')?.addEventListener('click', () => {
      this.combat.startReload(this.sound);
      this.updateWeaponHUD();
    });

    // Global mouse/touch selection while radial Weapon Wheel is open
    window.addEventListener('pointermove', (e) => {
      if (this.weaponWheel?.isOpen) {
        if (this.weaponWheel.activePointerId === null || e.pointerId === this.weaponWheel.activePointerId) {
          this.weaponWheel.updateSelectionFromPoint(e.clientX, e.clientY);
        }
      }
    });

    // Mobile Weapon Wheel button: hold & drag to select, release to equip (quick tap toggles)
    const wwBtn = document.getElementById('touch-weapon-wheel');
    if (wwBtn) {
      let wwDownTime = 0;
      let wwPointerId = null;
      wwBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.activeVehicle || !this.weaponWheel) return;
        this.sound.unlock();
        wwPointerId = e.pointerId;
        wwDownTime = performance.now();
        wwBtn.classList.add('active');
        this.weaponWheel.activePointerId = e.pointerId;
        if (!this.weaponWheel.isOpen) {
          this.weaponWheel.open('hold');
        }
      });
      const endWW = (e) => {
        if (e.pointerId !== wwPointerId) return;
        wwPointerId = null;
        wwBtn.classList.remove('active');
        if (!this.weaponWheel?.isOpen) return;
        const heldMs = performance.now() - wwDownTime;
        if (heldMs < 210 && this.weaponWheel.hoveredIdx === this.combat.activeIdx) {
          // Quick tap keeps wheel open in toggle mode so user can tap any wedge directly
          this.weaponWheel.mode = 'toggle';
          this.weaponWheel.activePointerId = null;
        } else {
          this.weaponWheel.close(true);
        }
      };
      window.addEventListener('pointerup', endWW);
      window.addEventListener('pointercancel', endWW);
    }
  }

  resetCamera() {
    this.camResetting = true;
    this.camUserCooldown = 0;
    this.camDragging = false;
    this.showToast('Camera reset');
  }

  cycleCameraMode() {
    this.camMode = (this.camMode + 1) % 3;
    const names = ['Chase Camera', 'Close Hero Camera', 'High Aerial Camera'];
    this.showToast(names[this.camMode]);
  }

  getInput() {
    let moveZ = this.touch.joyY;
    let moveX = this.touch.joyX;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX = 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX = -1;

    let throttle = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touch.gas) throttle = 1;
    else if (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touch.brake) throttle = -1;
    else if (Math.abs(this.touch.joyY) > 0.25) throttle = this.touch.joyY;

    let steer = this.touch.joyX;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer = 1;

    return {
      moveZ,
      moveX,
      throttle,
      steer,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.sprint,
      handbrake: this.keys.has('Space') || this.touch.handbrake,
    };
  }

  enterVehicle(v) {
    if (this.weaponWheel?.isOpen) this.weaponWheel.close(false);
    this.activeVehicle = v;
    if (v.riderAnchor) {
      this.player.mountToBike(v);
    } else {
      this.player.setVisible(false);
    }
    document.getElementById('speedometer')?.classList.remove('hidden');
    document.getElementById('vehicle-name').textContent = v.spec.name;
    document.getElementById('mobile-controls')?.setAttribute('data-mode', 'drive');
    this.sound.setVehicleProfile(v.spec.id);
    this.sound.playDoor(true);
    this.sound.playVehicleStart();
    this.showToast(v.riderAnchor ? `Riding ${v.spec.name}` : `Driving ${v.spec.name}`);
  }

  exitVehicle() {
    if (!this.activeVehicle) return;
    const exitPos = this.activeVehicle.getExitPosition();
    this.world.resolveCircleCollision(exitPos, this.player.radius);
    if (this.player.mountedVehicle) {
      this.player.dismountFromBike(exitPos, this.activeVehicle.heading);
    } else {
      this.player.root.position.set(exitPos.x, 0.24, exitPos.z);
      this.player.heading = this.activeVehicle.heading;
      this.player.setVisible(true);
    }
    this.activeVehicle.speed *= 0.25;
    if (this.sharedHeadSpot) this.sharedHeadSpot.intensity = 0;
    this.activeVehicle = null;
    this.sound.playDoor(false);
    this.sound.updateEngine(0, false);
    document.getElementById('speedometer')?.classList.add('hidden');
    document.getElementById('mobile-controls')?.setAttribute('data-mode', 'foot');
  }

  toggleVehicle() {
    if (this.activeVehicle) {
      this.exitVehicle();
      return;
    }
    if (this.nearestVehicle) {
      this.enterVehicle(this.nearestVehicle);
    } else {
      this.showToast('Walk closer to a vehicle or tap the car icon to spawn one');
    }
  }

  triggerInteract() {
    if (this.nearestInteract) {
      const it = this.nearestInteract;
      if (!this.missions.spendMoney(it.cost)) {
        this.showToast(`Not enough cash! Need ₹${it.cost}`);
        return;
      }
      if (it.type === 'food') {
        this.player.health = Math.min(100, this.player.health + (it.heal || 40));
        this.showToast(`Refreshed! +${it.heal} HP (-₹${it.cost})`);
      } else if (it.type === 'fuel') {
        if (this.activeVehicle) {
          this.activeVehicle.fuel = 100;
          this.showToast(`Tank filled to 100%! (-₹${it.cost})`);
        } else {
          this.missions.addMoney(it.cost);
          this.showToast('Bring a vehicle here to refuel!');
          return;
        }
      } else if (it.type === 'repair') {
        if (this.activeVehicle) {
          this.activeVehicle.health = 100;
          this.showToast(`Vehicle repaired to 100%! (-₹${it.cost})`);
        } else {
          this.missions.addMoney(it.cost);
          this.showToast('Drive a vehicle into the garage bay to repair!');
          return;
        }
      }
      this.sound.playCash();
      this.updateMoneyHUD();
    } else if (this.nearestVehicle && !this.activeVehicle) {
      this.enterVehicle(this.nearestVehicle);
    }
  }

  showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  updateMoneyHUD() {
    const el = document.getElementById('money-value');
    if (el) el.textContent = this.missions.state.money.toLocaleString('en-IN');
    const card = el?.closest('.money-card');
    if (card) {
      card.classList.remove('pulse');
      void card.offsetWidth;
      card.classList.add('pulse');
    }
  }

  updateMissionHUD(dist) {
    const m = this.missions.currentMission;
    const chNum = (this.missions.state.missionIdx % STORY_CHAPTERS.length) + 1;
    const eyebrow = document.querySelector('#mission-card .mission-eyebrow');
    if (eyebrow) eyebrow.textContent = `CHAPTER ${chNum} / ${STORY_CHAPTERS.length}`;
    document.getElementById('mission-title').textContent = m.title;
    document.getElementById('mission-desc').textContent = m.desc;
    const tLeft = Math.ceil(this.missions.jobTimer || 0);
    document.getElementById('mission-dist').textContent = tLeft > 0 ? `${Math.round(dist)} m • ${tLeft}s` : `${Math.round(dist)} m`;
    document.getElementById('mission-reward').textContent = tLeft > 0 ? `+₹${m.reward} (+₹300)` : `+₹${m.reward}`;
  }

  updateCamera(dt, focusPos) {
    if (!this.started) {
      // Cinematic orbit preview while on loading screen
      const t = performance.now() * 0.00018;
      this.camera.position.set(Math.cos(t) * 68, 34, Math.sin(t) * 68);
      this.camera.lookAt(0, 6, 0);
      return;
    }

    const modeDistScale = this.camMode === 1 ? 0.76 : this.camMode === 2 ? 1.48 : 1.0;
    const modeHeightAdd = this.camMode === 1 ? -0.3 : this.camMode === 2 ? 2.4 : 0;

    // Count down manual orbit cooldown when not actively dragging
    if (!this.camDragging && this.camUserCooldown > 0) {
      this.camUserCooldown = Math.max(0, this.camUserCooldown - dt);
    }

    if (this.activeVehicle) {
      const targetBehindYaw = this.activeVehicle.heading + Math.PI;
      const shouldSmoothReset = this.camResetting;
      const shouldAutoFollow =
        this.autoFollow &&
        !this.camDragging &&
        this.camUserCooldown <= 0 &&
        Math.abs(this.activeVehicle.speed) > 4.5;

      if (shouldSmoothReset || shouldAutoFollow) {
        let diff = targetBehindYaw - this.camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const followRate = shouldSmoothReset ? 8.5 : 2.6;
        this.camYaw += diff * Math.min(1, dt * followRate);
        if (shouldSmoothReset) {
          this.camPitch = THREE.MathUtils.lerp(this.camPitch, 0.28, Math.min(1, dt * 8));
          if (Math.abs(diff) < 0.025 && Math.abs(this.camPitch - 0.28) < 0.02) {
            this.camResetting = false;
          }
        }
      }

      const isBike = Boolean(this.activeVehicle.riderAnchor);
      const baseDist = (isBike ? 5.6 : 8.2) + Math.min(3.2, Math.abs(this.activeVehicle.speed) * 0.11);
      const dist = baseDist * modeDistScale;
      const lookY = focusPos.y + (isBike ? 1.25 : 1.45);

      // True spherical coordinates for full unrestricted 360° horizontal & vertical orbit
      const horiz = Math.cos(this.camPitch) * dist;
      this._camTargetPos.set(
        focusPos.x + Math.sin(this.camYaw) * horiz,
        Math.max(0.95, lookY + 0.65 + modeHeightAdd + Math.sin(this.camPitch) * dist),
        focusPos.z + Math.cos(this.camYaw) * horiz
      );

      // Keep camera outside buildings
      if (this.world?.resolveCircleCollision) {
        this.world.resolveCircleCollision(this._camTargetPos, 0.9);
      }

      this.camPos.lerp(this._camTargetPos, Math.min(1, dt * (this.camDragging ? 14 : 7.5)));
      this._camTargetLook.set(focusPos.x, lookY, focusPos.z);
      this.camLook.lerp(this._camTargetLook, Math.min(1, dt * 11));

      // Subtle dynamic speed FOV
      const targetFov = 62 + Math.min(8.5, Math.abs(this.activeVehicle.speed) * 0.24);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 5));
        this.camera.updateProjectionMatrix();
      }
    } else {
      const dist = 6.2 * modeDistScale;
      const lookY = focusPos.y + 1.5;
      const horiz = Math.cos(this.camPitch) * dist;
      this._camTargetPos.set(
        focusPos.x + Math.sin(this.camYaw) * horiz,
        Math.max(0.95, lookY + 0.4 + modeHeightAdd * 0.5 + Math.sin(this.camPitch) * dist),
        focusPos.z + Math.cos(this.camYaw) * horiz
      );
      if (this.world?.resolveCircleCollision) {
        this.world.resolveCircleCollision(this._camTargetPos, 0.8);
      }
      this.camPos.lerp(this._camTargetPos, Math.min(1, dt * (this.camDragging ? 14 : 8.5)));
      this._camTargetLook.set(focusPos.x, lookY, focusPos.z);
      this.camLook.lerp(this._camTargetLook, Math.min(1, dt * 11));
      const isSniperAim = this.combat?.aiming && this.combat.currentWeapon?.id === 'sniper';
      const targetFootFov = isSniperAim ? 36 : this.combat?.aiming ? 50 : 62;
      if (Math.abs(this.camera.fov - targetFootFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFootFov, Math.min(1, dt * 8));
        this.camera.updateProjectionMatrix();
      }
    }

    this.camera.position.copy(this.camPos);
    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
    }
    this.camera.lookAt(this.camLook);
  }

  renderMinimap(focusPos, heading) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const zoom = 1.05; // px per meter

    ctx.fillStyle = '#0f1620';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate map so player heading points UP (GTA 5 radar style)
    ctx.rotate(heading);

    const rel = (wx, wz) => [(wx - focusPos.x) * zoom, (wz - focusPos.z) * zoom];

    // City blocks
    for (const bx of BLOCK_COORDS) {
      for (const bz of BLOCK_COORDS) {
        const [rx, ry] = rel(bx - BLOCK_SIZE / 2, bz - BLOCK_SIZE / 2);
        const sz = BLOCK_SIZE * zoom;
        ctx.fillStyle = bx === -30 && bz === 90 ? '#244d33' : '#222d3b';
        ctx.fillRect(rx, ry, sz, sz);
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ry, sz, sz);
      }
    }

    // GPS dashed route line directly to active mission beacon
    const m = this.missions.currentMission;
    const [mx, my] = rel(m.x, m.z);
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(mx, my);
    ctx.stroke();
    ctx.setLineDash([]);

    // Interactable icons (fuel, repair, food)
    for (const it of this.world.interactables) {
      const [ix, iy] = rel(it.x, it.z);
      ctx.fillStyle = it.type === 'fuel' ? '#38bdf8' : it.type === 'repair' ? '#f97316' : '#facc15';
      ctx.beginPath();
      ctx.arc(ix, iy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Parked drivable vehicles (subtle cyan dots)
    ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      const [vx, vy] = rel(v.root.position.x, v.root.position.z);
      ctx.fillRect(vx - 2, vy - 2, 4, 4);
    }

    // AI traffic dots
    ctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
    for (const c of this.traffic.cars) {
      const [tx, ty] = rel(c.root.position.x, c.root.position.z);
      ctx.fillRect(tx - 1.5, ty - 1.5, 3, 3);
    }

    // Flashing police patrol dots (red/blue strobe)
    if (this.police?.cars?.length) {
      const flashRed = Math.sin(performance.now() * 0.014) > 0;
      ctx.fillStyle = flashRed ? '#ef4444' : '#38bdf8';
      for (const pc of this.police.cars) {
        const [px2, py2] = rel(pc.root.position.x, pc.root.position.z);
        ctx.beginPath();
        ctx.arc(px2, py2, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const po of this.police.officers) {
        const [ox, oy] = rel(po.root.position.x, po.root.position.z);
        ctx.fillRect(ox - 2, oy - 2, 4, 4);
      }
    }

    // Mission pulsing destination marker
    const pulse = 5.5 + Math.sin(performance.now() * 0.008) * 1.8;
    ctx.fillStyle = 'rgba(245, 166, 35, 0.35)';
    ctx.beginPath();
    ctx.arc(mx, my, pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();

    // Fixed center player chevron pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#4ade80';
    ctx.strokeStyle = '#062012';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Orbiting North indicator around minimap ring
    const comp = document.getElementById('minimap-compass');
    if (comp) {
      const rad = -heading;
      const nx = 50 + Math.sin(rad) * 40;
      const ny = 50 - Math.cos(rad) * 40;
      comp.style.left = `${nx}%`;
      comp.style.top = `${ny}%`;
      comp.style.transform = 'translate(-50%, -50%)';
    }
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    if (this.paused || this.contextLost) return;
    const now = performance.now();
    const rawDt = Math.max(0, Math.min(0.05, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // Smooth GTA 5 slow-motion while radial Weapon Wheel is open
    const targetScale = this.weaponWheel?.isOpen ? 0.22 : 1.0;
    this.timeScale = THREE.MathUtils.lerp(this.timeScale, targetScale, Math.min(1, rawDt * 10));
    const dt = rawDt * this.timeScale;

    // Gentle clock progression
    this.timeOfDay = (this.timeOfDay + dt * 0.04) % 24;
    const focusRef = this.activeVehicle ? this.activeVehicle.root.position : this.player.root.position;
    const nightFactor = this.world.update(dt, this.timeOfDay, focusRef);

    const input = this.getInput();
    let focusPos = this.player.root.position;
    let focusHeading = this.player.heading;

    if (this.started) {
      if (this.activeVehicle) {
        const impact = this.activeVehicle.updatePlayerControls(dt, input, this.world, nightFactor, this.sound);
        if (impact > 4) {
          this.shakeIntensity = Math.min(0.65, impact * 0.032);
        }
        if (this.player.mountedVehicle) {
          this.player.updateRidingPose(dt, this.activeVehicle.steerAngle);
        }
        focusPos = this.activeVehicle.root.position;
        focusHeading = this.activeVehicle.heading;

        // Position the single shared headlight SpotLight on the active vehicle
        const v = this.activeVehicle;
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        this.sharedHeadSpot.position.set(
          focusPos.x + sinH * (v.spec.lightZ - 0.1),
          focusPos.y + v.spec.lightY + 0.1,
          focusPos.z + cosH * (v.spec.lightZ - 0.1)
        );
        this.sharedHeadTarget.position.set(
          focusPos.x + sinH * (v.spec.lightZ + 18),
          0,
          focusPos.z + cosH * (v.spec.lightZ + 18)
        );
        this.sharedHeadSpot.intensity = nightFactor > 0.2 ? 32 * nightFactor : 0;

        // Speedometer HUD + live SVG RPM arc & condition bar
        const kmh = Math.round(Math.abs(this.activeVehicle.speed) * 3.6);
        document.getElementById('speed-value').textContent = String(kmh);
        document.getElementById('gear-value').textContent =
          this.activeVehicle.speed < -0.5 ? 'R' : kmh < 2 ? 'N' : kmh < 25 ? '1' : kmh < 50 ? '2' : kmh < 80 ? '3' : '4';
        const rpmRatio = Math.min(1, Math.abs(this.activeVehicle.speed) / Math.max(1, this.activeVehicle.spec.maxSpeed));
        const rpmArc = document.getElementById('rpm-arc');
        if (rpmArc) {
          rpmArc.style.strokeDashoffset = String(Math.round(151 * (1 - rpmRatio)));
          rpmArc.style.stroke = rpmRatio > 0.85 ? '#ef4444' : rpmRatio > 0.6 ? '#f59e0b' : '#22c55e';
        }
        const condBar = document.getElementById('veh-cond-bar');
        if (condBar) {
          const hp = Math.round(this.activeVehicle.health);
          condBar.style.width = `${hp}%`;
          condBar.style.background = hp > 50 ? 'linear-gradient(90deg, #22c55e, #4ade80)' : 'linear-gradient(90deg, #ef4444, #f87171)';
        }
        const fuelBar = document.getElementById('fuel-bar');
        if (fuelBar) fuelBar.style.width = `${Math.round(this.activeVehicle.fuel)}%`;
        const dmgInd = document.getElementById('ind-damage');
        if (dmgInd) {
          const ok = this.activeVehicle.health > 50;
          dmgInd.textContent = ok ? 'OK' : 'DMG';
          dmgInd.className = ok ? 'ind-dot on' : 'ind-dot warn';
        }
      } else {
        this.sharedHeadSpot.intensity = 0;
        this.player.update(dt, input, this.camYaw, this.world);
        const onGrass = focusPos.x < -8 && focusPos.x > -52 && focusPos.z > 68 && focusPos.z < 112;
        this.sound.updateFootsteps(dt, this.player.speed, onGrass);
      }

      // Context prompts: interactables & nearby vehicles
      this.nearestInteract = null;
      for (const it of this.world.interactables) {
        const d = Math.hypot(focusPos.x - it.x, focusPos.z - it.z);
        if (d < it.radius) {
          this.nearestInteract = it;
          break;
        }
      }

      this.nearestVehicle = null;
      if (!this.activeVehicle) {
        let best = 4.6;
        for (const v of this.vehicles) {
          const d = Math.hypot(focusPos.x - v.root.position.x, focusPos.z - v.root.position.z);
          if (d < best) {
            best = d;
            this.nearestVehicle = v;
          }
        }
      }

      const promptEl = document.getElementById('interaction-prompt');
      const touchInt = document.getElementById('touch-interact');
      if (this.nearestInteract) {
        promptEl?.classList.remove('hidden');
        touchInt?.classList.remove('hidden');
        document.getElementById('prompt-key').textContent = 'E';
        document.getElementById('prompt-text').textContent = this.nearestInteract.label;
      } else if (this.nearestVehicle && !this.activeVehicle) {
        promptEl?.classList.remove('hidden');
        touchInt?.classList.add('hidden');
        document.getElementById('prompt-key').textContent = 'F';
        document.getElementById('prompt-text').textContent = `Drive ${this.nearestVehicle.spec.name}`;
      } else {
        promptEl?.classList.add('hidden');
        touchInt?.classList.add('hidden');
      }

      // Mission / Story Mode chapter check
      const dist = this.missions.update(dt, focusPos, this.sound, (reward, nextCh, fastBonus, finishedCh, wasLast) => {
        this.updateMoneyHUD();
        if (finishedCh?.clearWantedOnComplete) {
          this.police.clearWanted();
        } else if (finishedCh?.wantedOnComplete > 0) {
          this.police.reportCrime(finishedCh.wantedOnComplete);
        }
        this.showToast(
          wasLast
            ? `Story Complete! +₹${reward}`
            : fastBonus > 0
              ? `Chapter Clear! +₹${reward} (Fast Bonus!)`
              : `Chapter Clear! +₹${reward}`
        );
        if (this.story && finishedCh?.outro) {
          const finLabel = wasLast ? 'FINALE COMPLETE' : `CHAPTER ${finishedCh.id} / ${STORY_CHAPTERS.length} CLEAR`;
          this.story.playLines(finLabel, finishedCh.outro, () => {
            if (!wasLast && nextCh?.intro) {
              this.story.playLines(
                `CHAPTER ${nextCh.id} / ${STORY_CHAPTERS.length} • ${nextCh.title.toUpperCase()}`,
                nextCh.intro
              );
            }
          });
        }
      });
      this.updateMissionHUD(dist);

      // Update bars & district
      const hpBar = document.getElementById('hp-bar');
      if (hpBar) hpBar.style.width = `${Math.round(this.player.health)}%`;
      document.getElementById('district-label').textContent = getDistrictName(focusPos.x, focusPos.z);

      // Clock display
      const hh = Math.floor(this.timeOfDay);
      const mm = Math.floor((this.timeOfDay - hh) * 60);
      document.getElementById('clock-value').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

      this.minimapAccum += rawDt;
      if (this.minimapAccum >= 0.065) {
        this.minimapAccum = 0;
        this.renderMinimap(focusPos, focusHeading);
      }
    }

    const aiCtx = {
      timeOfDay: this.timeOfDay,
      trafficCars: this.traffic.cars,
      playerVehicle: this.activeVehicle,
      world: this.world,
    };
    const trafficImpact = this.traffic.update(dt, focusPos, this.activeVehicle);
    if (trafficImpact > 3.5 && this.activeVehicle) {
      this.shakeIntensity = Math.min(0.65, trafficImpact * 0.03);
      this.activeVehicle.health = Math.max(10, this.activeVehicle.health - Math.min(18, trafficImpact * 0.7));
      if (this.sound?.playCrash) this.sound.playCrash(Math.min(1, trafficImpact / 20));
      if (trafficImpact > 10 && this.police?.reportCrime) this.police.reportCrime(0.35);
    }
    this.peds.update(dt, focusPos, aiCtx);
    this.animals?.update(dt, focusPos, aiCtx);

    if (this.started && !this.respawning) {
      const recoil = this.combat.update(dt, {
        camera: this.camera,
        world: this.world,
        vehicles: this.vehicles,
        peds: this.peds,
        police: this.police,
        sound: this.sound,
      });
      if (recoil > 0) {
        this.shakeIntensity = Math.max(this.shakeIntensity, recoil);
        this.animals?.triggerStartle(focusPos.x, focusPos.z, 36);
      }
      this.updateWeaponHUD();

      const pSpeed = this.activeVehicle ? this.activeVehicle.speed : this.player.speed;
      this.police.update(
        dt,
        focusPos,
        pSpeed,
        Boolean(this.activeVehicle),
        (dmg) => this.damagePlayer(dmg),
        () => this.triggerRespawn('BUSTED'),
        (bonus, stars) => {
          this.missions.addMoney(bonus);
          this.updateMoneyHUD();
          this.sound.playCash();
          this.showToast(`Escaped ${stars}★ Police! +₹${bonus}`);
        },
        this.sound
      );

      // Update 5-star Wanted HUD
      const starsEl = document.getElementById('wanted-stars');
      if (starsEl) {
        const starNodes = starsEl.querySelectorAll('.w-star');
        starNodes.forEach((n, i) => n.classList.toggle('active', i < this.police.stars));
        const flash = this.police.stars > 0 && Math.sin(performance.now() * 0.012) > 0;
        starsEl.classList.toggle('flash-red', this.police.stars > 0 && flash);
        starsEl.classList.toggle('flash-blue', this.police.stars > 0 && !flash);
      }

      // Pulsing police siren audio when wanted
      if (this.police.stars > 0) {
        this.sirenTimer -= dt;
        if (this.sirenTimer <= 0) {
          this.sirenTimer = 0.55;
          this.sirenHigh = !this.sirenHigh;
          if (this.sound.playSirenPulse) this.sound.playSirenPulse(this.sirenHigh);
        }
      }
    }

    this.updateCamera(dt, focusPos);
    if (this.started) {
      this.sound.updateSpatialAndAmbience(dt, this.camera, this.traffic.cars, nightFactor, Boolean(this.activeVehicle));
    }
    this.renderer.render(this.scene, this.camera);

    // FPS counter (use real unscaled frame time so weapon wheel slow-mo doesn't skew FPS)
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.6) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      const fpsEl = document.getElementById('fps-value');
      if (fpsEl) fpsEl.textContent = `${fps} FPS`;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  }
}

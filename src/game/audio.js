import * as THREE from 'three';

const AUDIO_PREFS_KEY = 'arpit_city_audio_prefs_v1';

const ENGINE_PROFILES = {
  auto_rickshaw: { baseFreq: 54, maxFreq: 165, type: 'sawtooth', subType: 'square', filterBase: 280, filterMax: 950, gain: 0.085, horn: [415, 520], hornLen: 0.24 },
  ferrari: { baseFreq: 72, maxFreq: 295, type: 'sawtooth', subType: 'sawtooth', filterBase: 420, filterMax: 2400, gain: 0.095, horn: [390, 490], hornLen: 0.25 },
  indian_bus: { baseFreq: 34, maxFreq: 96, type: 'sawtooth', subType: 'triangle', filterBase: 170, filterMax: 520, gain: 0.11, horn: [185, 232], hornLen: 0.48 },
  motorcycle: { baseFreq: 86, maxFreq: 270, type: 'sawtooth', subType: 'square', filterBase: 480, filterMax: 1900, gain: 0.075, horn: [540, 660], hornLen: 0.16 },
  cafe_racer: { baseFreq: 68, maxFreq: 240, type: 'sawtooth', subType: 'square', filterBase: 390, filterMax: 1750, gain: 0.082, horn: [510, 625], hornLen: 0.17 },
  scooter: { baseFreq: 78, maxFreq: 205, type: 'triangle', subType: 'sawtooth', filterBase: 380, filterMax: 1200, gain: 0.068, horn: [590, 710], hornLen: 0.14 },
  food_truck: { baseFreq: 42, maxFreq: 118, type: 'sawtooth', subType: 'triangle', filterBase: 220, filterMax: 680, gain: 0.09, horn: [280, 350], hornLen: 0.34 },
  taxi: { baseFreq: 48, maxFreq: 160, type: 'sawtooth', subType: 'triangle', filterBase: 290, filterMax: 1150, gain: 0.08, horn: [340, 425], hornLen: 0.28 },
  suv: { baseFreq: 44, maxFreq: 148, type: 'sawtooth', subType: 'triangle', filterBase: 260, filterMax: 1050, gain: 0.088, horn: [310, 392], hornLen: 0.3 },
  sedan_sport: { baseFreq: 56, maxFreq: 205, type: 'sawtooth', subType: 'sawtooth', filterBase: 340, filterMax: 1650, gain: 0.085, horn: [365, 460], hornLen: 0.26 },
};

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.muted = false;
    this.prefs = this.loadPrefs();

    // Mix buses
    this.masterGain = null;
    this.sfxGain = null;
    this.ambientGain = null;
    this.musicGain = null;
    this.noiseBuffer = null;

    // Player engine synth nodes
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.activeVehicleId = 'auto_rickshaw';
    this.lastGear = 0;

    // Tire brake screech
    this.brakeNoiseGain = null;

    // Ambient nodes
    this.cityBedGain = null;
    this.cityBedFilter = null;
    this.ambientTimer = 0;
    this.birdTimer = 2.5;
    this.cricketTimer = 0.6;

    // Spatial nearest AI passing vehicle drone
    this.aiPanner = null;
    this.aiOsc = null;
    this.aiGain = null;

    // Generative background music
    this.musicTimer = 0;
    this.musicStep = 0;
    this.musicMood = 'explore'; // explore | drive

    // Cooldowns to prevent duplicate audio spam
    this.lastCrashAt = 0;
    this.lastHornAt = 0;
    this.footstepAccum = 0;
  }

  loadPrefs() {
    try {
      const raw = localStorage.getItem(AUDIO_PREFS_KEY);
      if (raw) return { master: 0.85, sfx: 0.9, ambient: 0.65, music: 0.35, ...JSON.parse(raw) };
    } catch {
      // Ignore
    }
    return { master: 0.85, sfx: 0.9, ambient: 0.65, music: 0.35 };
  }

  savePrefs() {
    try {
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // Ignore
    }
  }

  setVolume(channel, value) {
    const v = Math.max(0, Math.min(1, value));
    this.prefs[channel] = v;
    this.savePrefs();
    this.applyMixLevels();
  }

  applyMixLevels() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.masterGain?.gain.setTargetAtTime(this.muted ? 0 : this.prefs.master, now, 0.04);
    this.sfxGain?.gain.setTargetAtTime(this.prefs.sfx, now, 0.04);
    this.ambientGain?.gain.setTargetAtTime(this.prefs.ambient, now, 0.08);
    this.musicGain?.gain.setTargetAtTime(this.prefs.music, now, 0.1);
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});

      // Master compressor to prevent speaker clipping on mobile
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(comp);

      // Shared white noise buffer for tire friction, footsteps, city bed, collisions
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      this.initPlayerEngine();
      this.initBrakeNoise();
      this.initAmbientBed();
      this.initSpatialTrafficAudio();

      this.unlocked = true;
      this.applyMixLevels();
    } catch {
      // Ignore audio failures on restricted devices
    }
  }

  initPlayerEngine() {
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.value = 50;
    this.engineOsc2.frequency.value = 100;

    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 2.2;
    this.engineGain.gain.value = 0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  initBrakeNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 5.5;
    this.brakeNoiseGain = this.ctx.createGain();
    this.brakeNoiseGain.gain.value = 0;
    src.connect(bp);
    bp.connect(this.brakeNoiseGain);
    this.brakeNoiseGain.connect(this.sfxGain);
    src.start();
  }

  initAmbientBed() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    this.cityBedFilter = this.ctx.createBiquadFilter();
    this.cityBedFilter.type = 'lowpass';
    this.cityBedFilter.frequency.value = 220;
    this.cityBedGain = this.ctx.createGain();
    this.cityBedGain.gain.value = 0.055;
    src.connect(this.cityBedFilter);
    this.cityBedFilter.connect(this.cityBedGain);
    this.cityBedGain.connect(this.ambientGain);
    src.start();
  }

  initSpatialTrafficAudio() {
    if (!this.ctx.createPanner) return;
    this.aiPanner = this.ctx.createPanner();
    this.aiPanner.panningModel = 'equalpower';
    this.aiPanner.distanceModel = 'inverse';
    this.aiPanner.refDistance = 5;
    this.aiPanner.maxDistance = 55;
    this.aiPanner.rolloffFactor = 1.6;

    this.aiOsc = this.ctx.createOscillator();
    this.aiOsc.type = 'sawtooth';
    this.aiOsc.frequency.value = 62;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 280;
    this.aiGain = this.ctx.createGain();
    this.aiGain.gain.value = 0;

    this.aiOsc.connect(lp);
    lp.connect(this.aiGain);
    this.aiGain.connect(this.aiPanner);
    this.aiPanner.connect(this.ambientGain);
    this.aiOsc.start();
  }

  setMuted(m) {
    this.muted = m;
    this.applyMixLevels();
  }

  setVehicleProfile(vehicleId) {
    this.activeVehicleId = vehicleId;
    const p = ENGINE_PROFILES[vehicleId] || ENGINE_PROFILES.taxi;
    if (this.engineOsc1 && this.engineOsc2) {
      this.engineOsc1.type = p.type;
      this.engineOsc2.type = p.subType;
    }
    this.lastGear = 0;
  }

  updateEngine(speedRatio, active, { throttle = 0, braking = false, gear = 0 } = {}) {
    if (!this.unlocked || !this.engineGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const p = ENGINE_PROFILES[this.activeVehicleId] || ENGINE_PROFILES.taxi;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.brakeNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
      this.musicMood = 'explore';
      return;
    }

    this.musicMood = 'drive';
    const absR = Math.min(1.25, Math.abs(speedRatio));

    // Gear-shift dip for realistic feel
    if (gear > 0 && gear !== this.lastGear && Math.abs(speedRatio) > 0.12) {
      this.playGearShift();
      this.lastGear = gear;
    }

    const gearRpmBoost = gear > 0 ? ((absR * 4) % 1) * 0.25 : 0;
    const rpm = Math.min(1.15, absR * 0.88 + (Math.abs(throttle) > 0.05 ? 0.14 : 0) + gearRpmBoost);
    const freq = p.baseFreq + (p.maxFreq - p.baseFreq) * rpm;
    const filterFreq = p.filterBase + (p.filterMax - p.filterBase) * Math.min(1, rpm + Math.abs(throttle) * 0.2);
    const vol = p.gain * (0.45 + Math.min(1, absR + Math.abs(throttle) * 0.35) * 0.65);

    this.engineOsc1.frequency.setTargetAtTime(freq, now, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * (this.activeVehicleId === 'auto_rickshaw' ? 1.5 : 2.0), now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(filterFreq, now, 0.07);
    this.engineGain.gain.setTargetAtTime(vol, now, 0.06);

    // Tire screech when braking hard at speed
    const screechVol = braking && absR > 0.28 ? Math.min(0.055, absR * 0.05) : 0;
    this.brakeNoiseGain?.gain.setTargetAtTime(screechVol, now, 0.04);
  }

  updateSpatialAndAmbience(dt, camera, trafficCars, nightFactor, isDriving) {
    if (!this.unlocked || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // Sync AudioListener with Three.js camera
    try {
      const l = this.ctx.listener;
      if (l && camera) {
        const p = camera.position;
        if (l.positionX) {
          l.positionX.setTargetAtTime(p.x, now, 0.05);
          l.positionY.setTargetAtTime(p.y, now, 0.05);
          l.positionZ.setTargetAtTime(p.z, now, 0.05);
        }
        if (!this._tmpDir) this._tmpDir = new THREE.Vector3();
        camera.getWorldDirection(this._tmpDir);
        if (l.forwardX) {
          l.forwardX.setTargetAtTime(this._tmpDir.x, now, 0.05);
          l.forwardY.setTargetAtTime(this._tmpDir.y, now, 0.05);
          l.forwardZ.setTargetAtTime(this._tmpDir.z, now, 0.05);
        }
      }
    } catch {
      // Never allow AudioListener API differences to interrupt gameplay
    }

    // Subtle traffic bed shift between day & night
    const bedTarget = 0.032 + (1 - nightFactor) * 0.038 + (isDriving ? 0.015 : 0);
    this.cityBedGain?.gain.setTargetAtTime(bedTarget, now, 0.25);

    // Spatial nearest passing AI car with Doppler-style pitch shift
    if (this.aiPanner && this.aiGain && trafficCars?.length) {
      let best = null;
      let bestDist = 42;
      for (const c of trafficCars) {
        const dx = c.root.position.x - camera.position.x;
        const dz = c.root.position.z - camera.position.z;
        const d = Math.hypot(dx, dz);
        if (d < bestDist && c.speed > 1.2) {
          bestDist = d;
          best = c;
        }
      }
      if (best) {
        this.aiPanner.positionX?.setTargetAtTime(best.root.position.x, now, 0.05);
        this.aiPanner.positionY?.setTargetAtTime(1, now, 0.05);
        this.aiPanner.positionZ?.setTargetAtTime(best.root.position.z, now, 0.05);
        const doppler = 55 + Math.min(40, best.speed * 3.1) * (1 - bestDist / 60);
        this.aiOsc.frequency.setTargetAtTime(doppler, now, 0.08);
        this.aiGain.gain.setTargetAtTime(0.05 * (1 - bestDist / 45), now, 0.1);
      } else {
        this.aiGain.gain.setTargetAtTime(0, now, 0.15);
      }
    }

    // Occasional distant Indian city horn
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 6 + Math.random() * 11;
      if (nightFactor < 0.75) this.playDistantHorn();
    }

    // Daytime birds / Nighttime crickets
    if (nightFactor < 0.45) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 3.5 + Math.random() * 5.5;
        this.playBirdChirp();
      }
    } else {
      this.cricketTimer -= dt;
      if (this.cricketTimer <= 0) {
        this.cricketTimer = 1.8 + Math.random() * 2.2;
        this.playCricketPulse();
      }
    }

    // Original ambient generative music loop (zero copyright risk)
    this.musicTimer -= dt;
    if (this.musicTimer <= 0 && this.prefs.music > 0.01) {
      const bpm = this.musicMood === 'drive' ? 102 : 76;
      this.musicTimer = 60 / bpm;
      this.playMusicBeat();
    }
  }

  playMusicBeat() {
    const now = this.ctx.currentTime;
    const notes = this.musicMood === 'drive'
      ? [146.83, 220.0, 261.63, 293.66, 220.0, 329.63, 261.63, 196.0] // D minor groove
      : [220.0, 261.63, 329.63, 392.0, 293.66, 349.23, 329.63, 246.94]; // calm city pad
    const f = notes[this.musicStep % notes.length];

    // Warm Rhodes-like pluck
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.048, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 0.75);

    // Every 4 steps add a soft bass pad
    if (this.musicStep % 4 === 0) {
      const bass = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      bass.type = 'triangle';
      bass.frequency.value = f * 0.5;
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.06, now + 0.12);
      bg.gain.exponentialRampToValueAtTime(0.0008, now + 1.8);
      bass.connect(bg);
      bg.connect(this.musicGain);
      bass.start(now);
      bass.stop(now + 1.85);
    }

    this.musicStep++;
  }

  updateFootsteps(dt, speed, isGrass = false) {
    if (!this.unlocked || this.muted || speed < 0.8) {
      this.footstepAccum = 0;
      return;
    }
    const cadence = speed > 6 ? 0.28 : 0.44;
    this.footstepAccum += dt;
    if (this.footstepAccum >= cadence) {
      this.footstepAccum = 0;
      this.playFootstep(isGrass, speed > 6);
    }
  }

  playFootstep(isGrass, isRun) {
    if (!this.unlocked || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = isGrass ? 720 : 1200 + Math.random() * 250;
    filter.Q.value = isGrass ? 1.5 : 2.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isRun ? 0.055 : 0.032, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGrass ? 0.09 : 0.055));
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.8, 0.11);
  }

  playGearShift() {
    if (!this.unlocked || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.09);
    g.gain.setValueAtTime(0.05, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playVehicleStart() {
    if (!this.unlocked || this.muted) return;
    const now = this.ctx.currentTime;
    const p = ENGINE_PROFILES[this.activeVehicleId] || ENGINE_PROFILES.taxi;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(p.baseFreq * 0.6, now);
    osc.frequency.exponentialRampToValueAtTime(p.baseFreq * 1.85, now + 0.22);
    osc.frequency.exponentialRampToValueAtTime(p.baseFreq * 1.05, now + 0.42);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  playDoor(open = true) {
    if (!this.unlocked || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(open ? 120 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(open ? 68 : 52, now + 0.11);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playHorn() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHornAt < 0.18) return;
    this.lastHornAt = now;
    const p = ENGINE_PROFILES[this.activeVehicleId] || ENGINE_PROFILES.taxi;
    p.horn.forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + p.hornLen);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + p.hornLen + 0.04);
    });
  }

  playDistantHorn() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const base = 310 + Math.random() * 140;
    [base, base * 1.24].forEach((f) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.012, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
      osc.connect(g);
      g.connect(this.ambientGain);
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }

  playBirdChirp() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const start = 2400 + Math.random() * 1200;
    osc.frequency.setValueAtTime(start, now);
    osc.frequency.exponentialRampToValueAtTime(start * 1.35, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(start * 0.9, now + 0.13);
    g.gain.setValueAtTime(0.011, now);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.14);
    osc.connect(g);
    g.connect(this.ambientGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playCricketPulse() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 4150 + Math.random() * 200;
    g.gain.setValueAtTime(0.006, now);
    g.gain.exponentialRampToValueAtTime(0.0003, now + 0.08);
    osc.connect(g);
    g.connect(this.ambientGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playClick() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playCash() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [587.33, 880, 1174.66].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.075, now + idx * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.26);
    });
  }

  playMissionComplete() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.08, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.36);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
  }

  playCrash(impactSpeed = 10) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrashAt < 0.22) return;
    this.lastCrashAt = now;
    const scale = Math.min(1.4, Math.max(0.4, impactSpeed / 16));

    // Low thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.2);
    g.gain.setValueAtTime(0.11 * scale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);

    // Metallic crunch burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.08 * scale, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(ng);
      ng.connect(this.sfxGain);
      src.start(now, Math.random() * 0.5, 0.15);
    }
  }

  playGunshot(weaponId = 'pistol') {
    if (!this.unlocked || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const profiles = {
      pistol: { freq: 1100, dur: 0.12, gain: 0.13, punch: 150 },
      heavy_pistol: { freq: 820, dur: 0.18, gain: 0.16, punch: 110 },
      smg: { freq: 1450, dur: 0.08, gain: 0.1, punch: 185 },
      rifle: { freq: 960, dur: 0.15, gain: 0.14, punch: 130 },
      shotgun: { freq: 580, dur: 0.28, gain: 0.2, punch: 72 },
      sniper: { freq: 440, dur: 0.38, gain: 0.22, punch: 58 },
    };
    const p = profiles[weaponId] || profiles.pistol;

    // Noise crack
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = p.freq;
    bp.Q.value = 0.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(p.gain, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + p.dur);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(now, Math.random() * 0.5, p.dur + 0.02);

    // Low punch
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(p.punch, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + p.dur * 0.75);
    og.gain.setValueAtTime(p.gain * 0.75, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + p.dur * 0.8);
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + p.dur);
  }

  playReload() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [520, 740].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.04, now + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.045);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.05);
    });
  }

  playEmptyClick() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 980;
    g.gain.setValueAtTime(0.03, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  playSirenPulse(high = true) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    osc.frequency.setValueAtTime(high ? 660 : 880, now);
    osc.frequency.linearRampToValueAtTime(high ? 880 : 660, now + 0.36);
    g.gain.setValueAtTime(0.022, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.ambientGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }
}

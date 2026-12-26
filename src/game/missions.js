import * as THREE from 'three';

const SAVE_KEY = 'arpit_city_save_v2';

export const MISSION_LIST = [
  {
    title: 'Express Auto Drop',
    desc: 'Deliver commuter to Central Park Plaza',
    x: -30,
    z: 68,
    reward: 750,
  },
  {
    title: 'Chai Point Run',
    desc: 'Pick up fresh masala chai at Bazaar corner',
    x: 18,
    z: 22,
    reward: 600,
  },
  {
    title: 'Bharat Fuel Supply',
    desc: 'Rush spare parts to Bharat Petrol Pump',
    x: 30,
    z: -24,
    reward: 900,
  },
  {
    title: 'IT Plaza Courier',
    desc: 'Deliver urgent parcel to East IT Plaza',
    x: 90,
    z: 0,
    reward: 1100,
  },
  {
    title: 'Garage Service Pickup',
    desc: 'Check in at Badmaash Auto Garage',
    x: -30,
    z: -22,
    reward: 850,
  },
  {
    title: 'Dhaba Night Feast',
    desc: 'Deliver hot tiffins to Sharma Dhaba',
    x: -18,
    z: 22,
    reward: 700,
  },
];

export class MissionEconomySystem {
  constructor(scene) {
    this.scene = scene;
    this.state = this.loadState();

    // Glowing 3D mission checkpoint beacon
    this.beacon = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.25, 10, 32),
      new THREE.MeshBasicMaterial({ color: '#f5a623' })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.45;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.6, 16, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#facc15',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 8;
    this.beacon.add(ring, beam);
    this.scene.add(this.beacon);

    this.placeBeacon();
  }

  loadState() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          money: typeof parsed.money === 'number' ? parsed.money : 2500,
          missionIdx: typeof parsed.missionIdx === 'number' ? parsed.missionIdx % MISSION_LIST.length : 0,
          completed: parsed.completed || 0,
        };
      }
    } catch {
      // Ignore storage failures
    }
    return { money: 2500, missionIdx: 0, completed: 0 };
  }

  saveState() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore
    }
  }

  reset() {
    this.state = { money: 2500, missionIdx: 0, completed: 0 };
    this.saveState();
    this.placeBeacon();
  }

  get currentMission() {
    return MISSION_LIST[this.state.missionIdx % MISSION_LIST.length];
  }

  placeBeacon() {
    const m = this.currentMission;
    this.beacon.position.set(m.x, 0, m.z);
    this.jobTimer = 45; // seconds for Fast Bonus (+₹300)
  }

  addMoney(amount) {
    this.state.money += amount;
    this.saveState();
  }

  spendMoney(amount) {
    if (this.state.money < amount) return false;
    this.state.money -= amount;
    this.saveState();
    return true;
  }

  update(dt, pos, sound, onComplete) {
    this.beacon.rotation.y += dt * 1.4;
    this.beacon.position.y = Math.sin(performance.now() * 0.004) * 0.2;
    if (typeof this.jobTimer !== 'number') this.jobTimer = 45;
    if (this.jobTimer > 0) this.jobTimer = Math.max(0, this.jobTimer - dt);

    const m = this.currentMission;
    const dist = Math.hypot(pos.x - m.x, pos.z - m.z);
    if (dist < 6.2) {
      const fastBonus = this.jobTimer > 0 ? 300 : 0;
      const totalReward = m.reward + fastBonus;
      this.addMoney(totalReward);
      this.state.completed++;
      this.state.missionIdx = (this.state.missionIdx + 1) % MISSION_LIST.length;
      this.saveState();
      this.placeBeacon();
      if (sound) sound.playMissionComplete ? sound.playMissionComplete() : sound.playCash();
      if (onComplete) onComplete(totalReward, this.currentMission, fastBonus);
    }
    return dist;
  }
}

import * as THREE from 'three';
import { createContactShadowTexture } from './textures.js';

export const VEHICLE_SPECS = [
  {
    id: 'auto_rickshaw',
    name: 'Auto Rickshaw',
    type: 'Local 3-Wheeler',
    length: 3.1,
    rotY: 0,
    maxSpeed: 20, // m/s (~72 km/h)
    accel: 11.5,
    brake: 18,
    steerRate: 2.8,
    radius: 1.45,
    fuelBurn: 0.008,
    lightY: 0.9,
    lightZ: 1.45,
  },
  {
    id: 'ferrari',
    name: 'Apex GT Coupe',
    type: 'Supercar',
    length: 4.5,
    rotY: -Math.PI / 2,
    maxSpeed: 38, // ~136 km/h
    accel: 21,
    brake: 28,
    steerRate: 2.2,
    radius: 2.0,
    fuelBurn: 0.014,
    lightY: 0.72,
    lightZ: 2.15,
  },
  {
    id: 'taxi',
    name: 'City Taxi',
    type: 'Sedan',
    length: 4.3,
    rotY: 0,
    maxSpeed: 26,
    accel: 13.5,
    brake: 21,
    steerRate: 2.4,
    radius: 1.9,
    fuelBurn: 0.01,
    lightY: 0.78,
    lightZ: 2.05,
  },
  {
    id: 'suv',
    name: 'Luxury SUV',
    type: 'SUV',
    length: 4.6,
    rotY: 0,
    maxSpeed: 27,
    accel: 14,
    brake: 22,
    steerRate: 2.15,
    radius: 2.05,
    fuelBurn: 0.012,
    lightY: 0.92,
    lightZ: 2.2,
  },
  {
    id: 'sedan_sport',
    name: 'Sport Sedan',
    type: 'Sport',
    length: 4.4,
    rotY: 0,
    maxSpeed: 31,
    accel: 16.5,
    brake: 24,
    steerRate: 2.4,
    radius: 1.95,
    fuelBurn: 0.011,
    lightY: 0.76,
    lightZ: 2.1,
  },
  {
    id: 'scooter',
    name: 'City Scooter',
    type: 'Two-Wheeler',
    length: 2.1,
    rotY: 0,
    maxSpeed: 22,
    accel: 14,
    brake: 20,
    steerRate: 3.1,
    radius: 0.95,
    fuelBurn: 0.005,
    lightY: 1.08,
    lightZ: 0.76,
    riderConfig: {
      seatOffset: { x: 0, y: 0.14, z: -0.28 },
      lean: 0.14,
      armTarget: { x: 0.28, y: -0.22, z: 0.92 },
      foreArmTarget: { x: 0.12, y: -0.1, z: 0.98 },
      thighTarget: { x: 0.22, y: -0.28, z: 0.92 },
      calfTarget: { x: 0.08, y: -0.92, z: 0.24 },
    },
  },
  {
    id: 'indian_bus',
    name: 'Tourist Bus',
    type: 'Heavy Bus',
    length: 8.6,
    rotY: 0,
    maxSpeed: 20,
    accel: 7.5,
    brake: 14,
    steerRate: 1.45,
    radius: 2.8,
    fuelBurn: 0.018,
    lightY: 1.1,
    lightZ: 4.15,
  },
  {
    id: 'motorcycle',
    name: 'Sport Bike',
    type: 'Motorcycle',
    length: 2.35,
    rotY: 0,
    maxSpeed: 34,
    accel: 19,
    brake: 25,
    steerRate: 3.0,
    radius: 1.0,
    fuelBurn: 0.006,
    lightY: 0.88,
    lightZ: 0.99,
    riderConfig: {
      seatOffset: { x: 0, y: 0.18, z: -0.28 },
      lean: 0.34,
      armTarget: { x: 0.32, y: -0.36, z: 0.87 },
      foreArmTarget: { x: 0.1, y: -0.16, z: 0.97 },
      thighTarget: { x: 0.34, y: -0.38, z: 0.86 },
      calfTarget: { x: 0.08, y: -0.84, z: -0.52 },
    },
  },
  {
    id: 'cafe_racer',
    name: 'Café Racer GT',
    type: 'Classic Bike',
    length: 2.15,
    rotY: 0,
    maxSpeed: 32,
    accel: 18,
    brake: 24,
    steerRate: 3.1,
    radius: 0.95,
    fuelBurn: 0.006,
    lightY: 0.78,
    lightZ: 0.88,
    riderConfig: {
      seatOffset: { x: 0, y: 0.16, z: -0.26 },
      lean: 0.36,
      armTarget: { x: 0.3, y: -0.34, z: 0.88 },
      foreArmTarget: { x: 0.1, y: -0.14, z: 0.97 },
      thighTarget: { x: 0.3, y: -0.36, z: 0.86 },
      calfTarget: { x: 0.08, y: -0.86, z: -0.46 },
    },
  },
  {
    id: 'food_truck',
    name: 'Chaat Food Truck',
    type: 'Street Vendor',
    length: 5.8,
    rotY: 0,
    maxSpeed: 19,
    accel: 8.5,
    brake: 15,
    steerRate: 1.7,
    radius: 2.2,
    fuelBurn: 0.015,
    lightY: 0.95,
    lightZ: 2.75,
  },
];

export function getVehicleSpec(id) {
  return VEHICLE_SPECS.find((v) => v.id === id) || VEHICLE_SPECS[0];
}

let sharedShadowTex = null;

export class VehicleEntity {
  constructor(assets, spec, x, z, heading = 0) {
    this.spec = spec;
    this.root = new THREE.Group();
    this.root.position.set(x, 0, z);
    this.root.rotation.y = heading;

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    // Rider seat anchor for two-wheelers (moves/leans with bike body)
    this.riderAnchor = null;
    if (spec.riderConfig) {
      this.riderAnchor = new THREE.Object3D();
      this.riderAnchor.name = 'rider_anchor';
      this.riderAnchor.position.set(
        spec.riderConfig.seatOffset.x,
        spec.riderConfig.seatOffset.y,
        spec.riderConfig.seatOffset.z
      );
      this.bodyGroup.add(this.riderAnchor);
    }

    const model = assets.instantiateNormalized(spec.id, {
      targetLength: spec.length,
      rotY: spec.rotY,
    });
    if (model) {
      this.bodyGroup.add(model);
    }

    // Contact shadow plane
    if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.radius * 2.2, spec.length * 1.12),
      new THREE.MeshBasicMaterial({
        map: sharedShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.root.add(shadow);

    // Collect top-level animatable wheels if present in GLB (skip multi-primitive child meshes)
    this.wheels = [];
    this.frontWheels = [];
    const wheelSet = new Set();
    if (model) {
      model.traverse((obj) => {
        const n = (obj.name || '').toLowerCase();
        if (!n.includes('wheel')) return;
        let p = obj.parent;
        while (p && p !== model) {
          if (wheelSet.has(p)) return;
          p = p.parent;
        }
        wheelSet.add(obj);
        this.wheels.push(obj);
        if (n.includes('front') || n.includes('fl') || n.includes('fr')) {
          this.frontWheels.push(obj);
        }
      });
    }

    // Headlights & brake lights
    this.headlightMat = new THREE.MeshBasicMaterial({ color: '#fff8db' });
    this.brakeMat = new THREE.MeshBasicMaterial({ color: '#6b1212' });
    const isTwoWheeler = Boolean(spec.riderConfig);
    if (isTwoWheeler) {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), this.headlightMat);
      hl.position.set(0, spec.lightY, spec.lightZ);
      this.bodyGroup.add(hl);

      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.06), this.brakeMat);
      bl.position.set(0, spec.lightY - 0.14, -spec.lightZ + 0.12);
      this.bodyGroup.add(bl);
    } else {
      const wOff = spec.radius * 0.52;
      [-wOff, wOff].forEach((ox) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.1), this.headlightMat);
        hl.position.set(ox, spec.lightY, spec.lightZ);
        this.bodyGroup.add(hl);

        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.08), this.brakeMat);
        bl.position.set(ox, spec.lightY, -spec.lightZ);
        this.bodyGroup.add(bl);
      });
    }

    // Actual headlight cone beam for night driving (activated only for player vehicle)
    this.headSpot = new THREE.SpotLight('#fff0c4', 0, 36, Math.PI / 5, 0.5, 1.4);
    this.headSpot.position.set(0, spec.lightY + 0.1, spec.lightZ - 0.1);
    this.headSpotTarget = new THREE.Object3D();
    this.headSpotTarget.position.set(0, 0, spec.lightZ + 18);
    this.root.add(this.headSpot, this.headSpotTarget);
    this.headSpot.target = this.headSpotTarget;

    // Physics state
    this.speed = 0;
    this.heading = heading;
    this.steerAngle = 0;
    this.fuel = 100;
    this.health = 100;
    this.pitch = 0;
    this.roll = 0;
    this.wheelSpin = 0;
  }

  updatePlayerControls(dt, input, world, nightFactor, sound) {
    let throttle = input.throttle; // -1..1
    const steerInput = input.steer; // -1 (left)..1 (right)
    const turbo = input.sprint ? 1.28 : 1.0;

    if (this.fuel <= 0.1) {
      throttle = Math.min(0, throttle);
    }

    const maxSpd = this.spec.maxSpeed * turbo;
    const isBraking = (throttle < 0 && this.speed > 0.5) || (throttle > 0 && this.speed < -0.5) || Boolean(input.handbrake);

    if (input.handbrake) {
      const hb = Math.sign(this.speed) * Math.min(Math.abs(this.speed), this.spec.brake * 1.15 * dt);
      this.speed -= hb;
    } else if (throttle > 0) {
      this.speed += this.spec.accel * turbo * throttle * dt;
    } else if (throttle < 0) {
      if (this.speed > 0.5) {
        this.speed -= this.spec.brake * (-throttle) * dt;
      } else {
        this.speed += this.spec.accel * 0.55 * throttle * dt;
      }
    } else {
      // Rolling resistance + aerodynamic drag
      const drag = Math.sign(this.speed) * Math.min(Math.abs(this.speed), (2.8 + Math.abs(this.speed) * 0.14) * dt);
      this.speed -= drag;
    }

    this.speed = THREE.MathUtils.clamp(this.speed, -this.spec.maxSpeed * 0.42, maxSpd);

    // Fuel consumption
    if (Math.abs(throttle) > 0.05 && Math.abs(this.speed) > 0.2) {
      this.fuel = Math.max(0, this.fuel - this.spec.fuelBurn * dt * 10);
    }

    // Speed-dependent steering (sharper turn-in on handbrake drift)
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 6.5, 0, 1);
    const highSpeedDamp = 1 - THREE.MathUtils.clamp((Math.abs(this.speed) - 18) / 36, 0, 0.48);
    const driftBoost = input.handbrake ? 1.38 : 1.0;
    const reverseSign = this.speed >= -0.05 ? 1 : -1;
    const targetSteer = -steerInput * 0.55 * highSpeedDamp;
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, Math.min(1, dt * 10));

    this.heading += this.steerAngle * this.spec.steerRate * driftBoost * speedFactor * reverseSign * dt;

    // Move along heading (+Z forward)
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    this.root.position.x += fwdX * this.speed * dt;
    this.root.position.z += fwdZ * this.speed * dt;

    // Building collision
    let impact = 0;
    const hit = world.resolveCircleCollision(this.root.position, this.spec.radius * 0.92);
    if (hit && Math.abs(this.speed) > 4) {
      impact = Math.abs(this.speed);
      const dmg = Math.min(12, impact * 0.35);
      this.health = Math.max(15, this.health - dmg);
      if (sound) sound.playCrash(impact);
      this.speed *= -0.28;
    } else if (hit) {
      this.speed *= -0.2;
    }

    // Suspension pitch/roll feel
    const targetPitch = throttle * -0.045 + (isBraking ? 0.06 : 0);
    const targetRoll =
      -steerInput *
      speedFactor *
      (this.spec.id === 'scooter'
        ? 0.22
        : this.spec.id === 'motorcycle' || this.spec.id === 'cafe_racer'
          ? 0.28
          : 0.065);
    this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, Math.min(1, dt * 8));
    this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, Math.min(1, dt * 8));

    this.root.rotation.y = this.heading;
    this.bodyGroup.rotation.x = this.pitch;
    this.bodyGroup.rotation.z = this.roll;

    // Animate real wheels
    this.wheelSpin += this.speed * dt * 2.2;
    for (const w of this.wheels) {
      w.rotation.x = this.wheelSpin;
    }
    for (const fw of this.frontWheels) {
      fw.rotation.y = this.steerAngle * 0.7;
    }

    // Lights
    this.brakeMat.color.set(isBraking || throttle < 0 ? '#ff2a2a' : '#551212');
    this.headSpot.intensity = nightFactor > 0.2 ? 32 * nightFactor : 0;
    this.headlightMat.color.set(nightFactor > 0.2 ? '#fff8cc' : '#e2e8f0');

    const kmh = Math.abs(this.speed) * 3.6;
    const gear = this.speed < -0.5 ? 0 : kmh < 2 ? 0 : kmh < 25 ? 1 : kmh < 50 ? 2 : kmh < 80 ? 3 : 4;
    if (sound) sound.updateEngine(this.speed / this.spec.maxSpeed, true, { throttle, braking: isBraking, gear });
    return impact;
  }

  getExitPosition() {
    const sideX = -Math.cos(this.heading) * (this.spec.radius + 1.25);
    const sideZ = Math.sin(this.heading) * (this.spec.radius + 1.25);
    return new THREE.Vector3(this.root.position.x + sideX, 0, this.root.position.z + sideZ);
  }
}

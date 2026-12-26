import * as THREE from 'three';
import { createContactShadowTexture } from './textures.js';

const RIDER_BONES = [
  'Hips',
  'Spine',
  'Spine01',
  'Spine02',
  'neck',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
];

const normBoneName = (n = '') => n.replace(/^mixamorig:?/i, '').replace(/:/g, '');

export class PlayerController {
  constructor(assets, scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.position.set(8.5, 0.24, 15);

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.root.add(this.shadow);

    // Realistic civilian protagonist (casual jacket, sweater, jeans, sneakers — zero military gear)
    this.model = assets.instantiateNormalized('player', {
      targetHeight: 1.8,
      rotY: 0, // civilian_player.glb headfront is on +Z
      rigged: true,
    });

    this.bones = {};
    this.restPose = {};

    if (this.model) {
      this.model.traverse((obj) => {
        if (obj.isMesh || obj.isSkinnedMesh) {
          obj.frustumCulled = false;
          obj.visible = true;
        }
        const key = normBoneName(obj.name);
        if (obj.isBone && RIDER_BONES.includes(key)) {
          this.bones[key] = obj;
        }
      });
      this.root.add(this.model);
    }

    this.scene.add(this.root);

    this.mixer = null;
    this.actions = {};
    this.currentAction = null;

    const clips = assets.getAnimations('player');
    if (this.model && clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of clips) {
        const key = clip.name.toLowerCase();
        this.actions[key] = this.mixer.clipAction(clip);
      }
      // Capture clean rest pose first, then start idle/walk-ready state
      this.captureRestPose();
      if (this.actions.walk) {
        this.playAnim('walk', 0);
        this.mixer.update(0.016);
      }
    }

    this.heading = 0;
    this.health = 100;
    this.visible = true;
    this.inVehicle = false;
    this.mountedVehicle = null;
    this.speed = 0;
    this.jumpY = 0;
    this.jumpVel = 0;
    this.radius = 0.55;
    this.idlePhase = 0;

    // Reusable scratch objects (zero per-frame GC)
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._qParent = new THREE.Quaternion();
    this._qRootInv = new THREE.Quaternion();
    this._qDelta = new THREE.Quaternion();
    this._qTargetWorld = new THREE.Quaternion();
  }

  jump() {
    if (this.inVehicle || this.jumpY > 0.02) return;
    this.jumpVel = 6.8;
  }

  captureRestPose() {
    for (const [name, bone] of Object.entries(this.bones)) {
      this.restPose[name] = {
        quat: bone.quaternion.clone(),
        pos: bone.position.clone(),
      };
    }
  }

  restoreRestPose() {
    for (const [name, bone] of Object.entries(this.bones)) {
      const rest = this.restPose[name];
      if (!rest) continue;
      bone.quaternion.copy(rest.quat);
      bone.position.copy(rest.pos);
    }
  }

  playAnim(name, fade = 0.2) {
    if (!this.mixer) return;
    const next = this.actions[name];
    if (!next || next === this.currentAction) return;
    if (this.currentAction) this.currentAction.fadeOut(fade);
    next.reset().fadeIn(fade).play();
    this.currentAction = next;
  }

  stopAnim() {
    if (!this.mixer) return;
    this.mixer.stopAllAction();
    this.currentAction = null;
  }

  setVisible(v) {
    this.visible = v;
    this.root.visible = v;
    this.inVehicle = !v;
    if (this.shadow) this.shadow.visible = v && !this.mountedVehicle;
  }

  /**
   * Aims a bone so its child limb points along `dx, dy, dz` in `this.root` local space
   * (+Z forward, +Y up, +X left). Works cleanly regardless of rest roll or T-pose axes.
   */
  aimBone(boneName, childName, dx, dy, dz) {
    const bone = this.bones[boneName];
    const child = this.bones[childName];
    if (!bone || !child || !bone.parent) return;

    this.root.updateMatrixWorld(true);
    bone.getWorldPosition(this._vA);
    child.getWorldPosition(this._vB);

    this._qRootInv.copy(this.root.getWorldQuaternion(this._qTargetWorld)).invert();
    this._vB.sub(this._vA).applyQuaternion(this._qRootInv);
    if (this._vB.lengthSq() < 1e-8) return;
    this._vB.normalize();

    this._vC.set(dx, dy, dz).normalize();
    this._qDelta.setFromUnitVectors(this._vB, this._vC);

    const rootWorldQ = this.root.getWorldQuaternion(this._qTargetWorld);
    const worldBoneQ = bone.getWorldQuaternion(this._qParent);

    this._qTargetWorld.copy(rootWorldQ).multiply(this._qDelta).multiply(this._qRootInv).multiply(worldBoneQ);

    bone.parent.getWorldQuaternion(this._qParent).invert();
    bone.quaternion.copy(this._qParent).multiply(this._qTargetWorld);
    bone.updateMatrixWorld(true);
  }

  applyStandingIdle(dt) {
    this.idlePhase += dt * 1.8;
    const breath = Math.sin(this.idlePhase) * 0.008;
    this.restoreRestPose();
    // Gently pull arms naturally down at sides without touching Spine/Head orientation
    this.aimBone('LeftArm', 'LeftForeArm', 0.22, -0.96, 0.05);
    this.aimBone('RightArm', 'RightForeArm', -0.22, -0.96, 0.05);
    this.aimBone('LeftForeArm', 'LeftHand', 0.12, -0.96, 0.2);
    this.aimBone('RightForeArm', 'RightHand', -0.12, -0.96, 0.2);
    if (this.model) {
      this.model.position.y = breath;
    }
  }

  mountToBike(vehicle) {
    if (!vehicle?.riderAnchor) return false;
    this.mountedVehicle = vehicle;
    this.inVehicle = true;
    this.visible = true;
    this.root.visible = true;
    this.jumpY = 0;
    this.jumpVel = 0;
    if (this.shadow) this.shadow.visible = false;

    if (this.model) {
      this.model.visible = true;
      this.model.position.y = 0;
      this.model.traverse((obj) => {
        if (obj.isMesh || obj.isSkinnedMesh) {
          obj.visible = true;
          obj.frustumCulled = false;
        }
      });
    }

    vehicle.riderAnchor.add(this.root);
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.scale.set(1, 1, 1);

    this.stopAnim();
    this.restoreRestPose();
    this.updateRidingPose(0, 0);
    return true;
  }

  dismountFromBike(worldPos, heading) {
    this.mountedVehicle = null;
    this.inVehicle = false;
    this.visible = true;
    this.scene.add(this.root);
    this.root.visible = true;
    this.root.scale.set(1, 1, 1);
    if (worldPos) this.root.position.set(worldPos.x, 0.24, worldPos.z);
    if (typeof heading === 'number') {
      this.heading = heading;
      this.root.rotation.set(0, heading, 0);
    }
    if (this.shadow) {
      this.shadow.visible = true;
      this.shadow.position.y = 0.03;
      this.shadow.scale.set(1, 1, 1);
    }

    this.stopAnim();
    this.applyStandingIdle(0);
  }

  updateRidingPose(dt, steerAngle = 0) {
    if (!this.mountedVehicle || !this.mountedVehicle.spec.riderConfig) return;
    const cfg = this.mountedVehicle.spec.riderConfig;

    this.restoreRestPose();
    const steerShift = THREE.MathUtils.clamp(steerAngle * 0.18, -0.14, 0.14);

    // 1. Torso leaning forward naturally, head level looking straight ahead
    this.aimBone('Spine', 'Spine01', steerShift * 0.3, Math.cos(cfg.lean * 0.6), Math.sin(cfg.lean * 0.6));
    this.aimBone('Spine01', 'Spine02', steerShift * 0.25, Math.cos(cfg.lean), Math.sin(cfg.lean));
    this.aimBone('neck', 'Head', steerShift * 0.5, 0.96, 0.18);

    // 2. Thighs forward & spread around the bike seat/tank
    const t = cfg.thighTarget;
    this.aimBone('LeftUpLeg', 'LeftLeg', t.x, t.y, t.z);
    this.aimBone('RightUpLeg', 'RightLeg', -t.x, t.y, t.z);

    // 3. Calves bent onto footpegs (or forward on scooter floorboard)
    const c = cfg.calfTarget;
    this.aimBone('LeftLeg', 'LeftFoot', c.x, c.y, c.z);
    this.aimBone('RightLeg', 'RightFoot', -c.x, c.y, c.z);

    // 4. Arms & forearms gripping the handlebars
    const a = cfg.armTarget;
    const f = cfg.foreArmTarget;
    this.aimBone('LeftArm', 'LeftForeArm', a.x, a.y, a.z + steerShift);
    this.aimBone('RightArm', 'RightForeArm', -a.x, a.y, a.z - steerShift);
    this.aimBone('LeftForeArm', 'LeftHand', -f.x, f.y, f.z + steerShift * 0.5);
    this.aimBone('RightForeArm', 'RightHand', f.x, f.y, f.z - steerShift * 0.5);

    if (dt > 0 && Math.abs(this.mountedVehicle.speed) > 1) {
      this.root.position.y = Math.sin(performance.now() * 0.03) * 0.005;
    } else {
      this.root.position.y = 0;
    }
  }

  update(dt, input, cameraYaw, world) {
    if (this.inVehicle) return;

    const forwardInput = input.moveZ;
    const rightInput = input.moveX;
    const mag = Math.min(1, Math.hypot(forwardInput, rightInput));

    if (mag > 0.08) {
      const targetSpeed = input.sprint ? 8.2 : 4.2;
      this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed * mag, Math.min(1, dt * 10));

      const camFwdX = -Math.sin(cameraYaw);
      const camFwdZ = -Math.cos(cameraYaw);
      const camRightX = Math.cos(cameraYaw);
      const camRightZ = -Math.sin(cameraYaw);

      const dirX = camFwdX * forwardInput + camRightX * rightInput;
      const dirZ = camFwdZ * forwardInput + camRightZ * rightInput;
      const norm = Math.hypot(dirX, dirZ) || 1;
      const nx = dirX / norm;
      const nz = dirZ / norm;

      this.root.position.x += nx * this.speed * dt;
      this.root.position.z += nz * this.speed * dt;
      world.resolveCircleCollision(this.root.position, this.radius);

      const desiredHeading = Math.atan2(nx, nz);
      let diff = desiredHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 12);
      this.root.rotation.y = this.heading;

      const animKey = input.sprint ? 'run' : 'walk';
      this.playAnim(animKey, 0.16);
      if (this.mixer) this.mixer.update(dt);
    } else {
      this.speed = THREE.MathUtils.lerp(this.speed, 0, Math.min(1, dt * 12));
      this.stopAnim();
      this.applyStandingIdle(dt);
    }

    if (this.jumpY > 0 || this.jumpVel !== 0) {
      this.jumpVel -= 18.5 * dt;
      this.jumpY += this.jumpVel * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVel = 0;
      }
      this.root.position.y = 0.24 + this.jumpY;
      if (this.shadow) {
        this.shadow.position.y = 0.03 - this.jumpY;
        const s = Math.max(0.55, 1 - this.jumpY * 0.22);
        this.shadow.scale.set(s, s, 1);
      }
    }
  }
}

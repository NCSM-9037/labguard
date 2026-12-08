import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const RUNNING_MODEL_URL = 'https://assets.local/Running.glb';
const SITTING_MODEL_URL = 'https://assets.local/Sitting.glb';
const IDLE_MODEL_URL = 'https://assets.local/Breathing%20Idle.glb';
const DANCE_MODEL_URL = 'https://assets.local/Dance.glb';
const TEXTURE_URL = 'https://assets.local/Texture.png';

export class KioskCharacterController {
  constructor(canvas, cardEl, fallbackEl) {
    this.canvas = canvas;
    this.cardEl = cardEl;
    this.fallbackEl = fallbackEl;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.modelRoot = null;
    this.bones = {};

    this.mixer = null;
    this.actions = {};
    this.activeAction = null;

    this.state = 'running'; // 'running' | 'jumping_to_box' | 'sitting' | 'hopping_down' | 'leaning' | 'dancing'
    this.stateTimer = 0;
    this.nextActionAt = 6.5;
    this.actionCycleIndex = 0;
    this.leanSide = -1; // -1 = left edge of card, +1 = right edge of card
    this.leanBlend = 0;
    this.dancePhase = 0;
    this.runX = -3.0;
    this.runDir = 1;
    this.coveringEyes = false;
    this.coverWeight = 0;
    this.jumpProgress = 0;
    this.jumpStartPos = new THREE.Vector3();
    this.jumpEndPos = new THREE.Vector3();

    this.clock = new THREE.Clock();
    this.rafId = null;

    // Scratch math objects
    this._qModelInv = new THREE.Quaternion();
    this._qParent = new THREE.Quaternion();
    this._qDelta = new THREE.Quaternion();
    this._qTarget = new THREE.Quaternion();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
  }

  setCoveringEyes(active) {
    this.coveringEyes = Boolean(active);
    if (this.coveringEyes && this.state === 'running') {
      this.startJumpToBox();
    }
  }

  start() {
    try {
      this.initThree();
      this.loadCharacterAndAnimations();
      window.addEventListener('resize', () => this.onResize());
      this.animate();
    } catch (err) {
      console.warn('WebGL unavailable, falling back to 2D badge:', err);
      this.activateFallback();
    }
  }

  activateFallback() {
    this.canvas.classList.add('hidden');
    this.fallbackEl?.classList.remove('hidden');
  }

  initThree() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    this.camera.position.set(0, 0.3, 10);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const hemi = new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 1.35);
    hemi.position.set(0, 10, 4);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffbeb, 1.5);
    key.position.set(4, 8, 6);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.75);
    fill.position.set(-5, 3, 4);
    this.scene.add(fill);
  }

  loadTextureAsync() {
    return new Promise((resolve) => {
      const texLoader = new THREE.TextureLoader();
      texLoader.load(
        TEXTURE_URL,
        (tex) => {
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  loadGltfAsync(url) {
    const loader = new GLTFLoader();
    return new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });
  }

  stripRootMotion(clip) {
    if (!clip) return null;
    const cloned = clip.clone();
    for (const track of cloned.tracks) {
      if (track.name.endsWith('.position') && track.name.toLowerCase().includes('hips')) {
        const vals = track.values;
        if (vals.length >= 3) {
          const baseX = vals[0];
          const baseY = vals[1];
          for (let i = 0; i < vals.length; i += 3) {
            vals[i] = baseX;
            vals[i + 1] = baseY;
            // Preserve vals[i + 2] (vertical bounce in Armature local Z)
          }
        }
      }
    }
    return cloned;
  }

  async loadCharacterAndAnimations() {
    try {
      const [tex, runGltf, sitGltf, idleGltf, danceGltf] = await Promise.all([
        this.loadTextureAsync(),
        this.loadGltfAsync(RUNNING_MODEL_URL),
        this.loadGltfAsync(SITTING_MODEL_URL).catch(() => null),
        this.loadGltfAsync(IDLE_MODEL_URL).catch(() => null),
        this.loadGltfAsync(DANCE_MODEL_URL).catch(() => null),
      ]);

      const root = new THREE.Group();
      const meshGroup = runGltf.scene;

      // Normalize character height to ~1.65 world units
      const box = new THREE.Box3().setFromObject(meshGroup);
      const size = new THREE.Vector3();
      box.getSize(size);
      const scale = 1.65 / (size.y || 1);
      meshGroup.scale.setScalar(scale);

      box.setFromObject(meshGroup);
      const center = new THREE.Vector3();
      box.getCenter(center);
      // Keep y = 0 because Mixamo Hips track already places feet near ground y = 0
      meshGroup.position.set(-center.x, 0, -center.z);

      meshGroup.traverse((obj) => {
        if (obj.isMesh && tex) {
          obj.material = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.72,
            metalness: 0.02,
            side: THREE.DoubleSide,
          });
        }
        if (obj.isBone) {
          obj.userData.restLocalQuat = obj.quaternion.clone();
          const shortName = obj.name.replace(/^mixamorig:?/i, '');
          this.bones[shortName] = obj;
        }
      });

      root.add(meshGroup);
      this.scene.add(root);
      this.modelRoot = root;

      // Setup AnimationMixer with real Mixamo clips
      this.mixer = new THREE.AnimationMixer(meshGroup);

      const runClip = this.stripRootMotion(runGltf.animations?.[0]);
      if (runClip) {
        this.actions.running = this.mixer.clipAction(runClip);
        this.actions.running.setEffectiveTimeScale(0.95);
      }

      const sitRaw = this.stripRootMotion(sitGltf?.animations?.[0]);
      if (sitRaw) {
        // Trim to the seated portion (frames 84..130 at 30fps) so he stays seated cleanly
        const sitHold = THREE.AnimationUtils.subclip(sitRaw, 'sit_hold', 84, 130, 30);
        this.actions.sitting = this.mixer.clipAction(sitHold);
        this.actions.sitting.setLoop(THREE.LoopPingPong, Infinity);
      }

      const idleClip = this.stripRootMotion(idleGltf?.animations?.[0]);
      if (idleClip) {
        this.actions.idle = this.mixer.clipAction(idleClip);
      }

      const danceClip = this.stripRootMotion(danceGltf?.animations?.[0]);
      if (danceClip) {
        this.actions.dancing = this.mixer.clipAction(danceClip);
      }

      if (this.actions.running) {
        this.activeAction = this.actions.running;
        this.activeAction.play();
      }

      const meadowY = this.getMeadowWorldY();
      this.modelRoot.position.set(this.runX, meadowY, 0);
    } catch (err) {
      console.error('Failed to load character GLB:', err);
      this.activateFallback();
    }
  }

  fadeToAction(name, duration = 0.25) {
    const next = this.actions[name];
    if (!next || next === this.activeAction) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (this.activeAction) {
      this.activeAction.crossFadeTo(next, duration, true);
    }
    this.activeAction = next;
  }

  onResize() {
    if (!this.renderer || !this.camera) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  screenYToWorldY(screenY) {
    const ndcY = 1 - (screenY / window.innerHeight) * 2;
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.z;
    return this.camera.position.y + ndcY * halfH;
  }

  getMeadowWorldY() {
    return this.screenYToWorldY(window.innerHeight * 0.87);
  }

  getCardTopWorldY() {
    const rect = this.cardEl.getBoundingClientRect();
    return this.screenYToWorldY(rect.top + 6);
  }

  getCardSitRootY() {
    // Seated HipsY is ~0.49 above root when meshGroup.position.y = 0
    return this.getCardTopWorldY() - 0.44;
  }

  getHalfWidthWorld() {
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.z;
    return halfH * this.camera.aspect;
  }

  screenXToWorldX(screenX) {
    const ndcX = (screenX / window.innerWidth) * 2 - 1;
    return ndcX * this.getHalfWidthWorld();
  }

  getCardLeanWorldPos(side) {
    const rect = this.cardEl.getBoundingClientRect();
    const edgeX = side < 0 ? rect.left - 18 : rect.right + 18;
    return {
      x: this.screenXToWorldX(edgeX),
      y: this.getMeadowWorldY(),
    };
  }

  startLeaningOnCard() {
    if (!this.modelRoot || this.coveringEyes) return;
    this.leanSide = this.runX <= 0 ? -1 : 1;
    this.state = 'leaning';
    this.stateTimer = 0;
    this.setLayerAboveCard(true);
    this.fadeToAction('idle', 0.3);
  }

  startDancing() {
    if (!this.modelRoot || this.coveringEyes) return;
    this.state = 'dancing';
    this.stateTimer = 0;
    this.dancePhase = 0;
    this.setLayerAboveCard(true);
    this.fadeToAction(this.actions.dancing ? 'dancing' : 'idle', 0.25);
  }

  startJumpToBox() {
    if (!this.modelRoot || this.state === 'jumping_to_box' || this.state === 'sitting') return;
    this.state = 'jumping_to_box';
    this.jumpProgress = 0;
    this.jumpStartPos.copy(this.modelRoot.position);
    this.jumpEndPos.set(0, this.getCardSitRootY(), 0.25);
    this.setLayerAboveCard(true);
    this.fadeToAction('sitting', 0.35);
  }

  startHopDown() {
    if (!this.modelRoot || this.coveringEyes) return;
    this.state = 'hopping_down';
    this.jumpProgress = 0;
    this.jumpStartPos.copy(this.modelRoot.position);
    this.runDir = Math.random() < 0.5 ? 1 : -1;
    this.jumpEndPos.set(this.runDir * 1.4, this.getMeadowWorldY(), 0);
    this.fadeToAction('running', 0.25);
  }

  setLayerAboveCard(above) {
    this.canvas.classList.toggle('above-card', above);
    this.canvas.classList.toggle('behind-card', !above);
  }

  aimBoneFromRest(boneName, childName, targetDirModel, weight) {
    if (weight <= 0.001) return;
    const bone = this.bones[boneName];
    const child = this.bones[childName];
    if (!bone || !child || !this.modelRoot || !bone.userData.restLocalQuat) return;

    const animatedQuat = bone.quaternion.clone();

    bone.quaternion.copy(bone.userData.restLocalQuat);
    this.modelRoot.updateMatrixWorld(true);

    this._qModelInv.copy(this.modelRoot.getWorldQuaternion(this._qTarget)).invert();
    this._qParent.copy(this._qModelInv).multiply(bone.parent.getWorldQuaternion(this._qDelta));

    const boneWorldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
    const boneQuatInModel = this._qModelInv.clone().multiply(boneWorldQuat);

    const childLocalDir = this._vA.copy(child.position).normalize();
    const currentDirModel = childLocalDir.applyQuaternion(boneQuatInModel).normalize();
    const desiredDirModel = this._vB.copy(targetDirModel).normalize();

    this._qDelta.setFromUnitVectors(currentDirModel, desiredDirModel);
    const targetQuat = this._qParent
      .clone()
      .invert()
      .multiply(this._qDelta)
      .multiply(this._qParent)
      .multiply(bone.userData.restLocalQuat);

    bone.quaternion.copy(animatedQuat).slerp(targetQuat, weight);
  }

  animate() {
    this.rafId = requestAnimationFrame(() => this.animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);

    if (this.mixer) {
      this.mixer.update(dt);
    }

    if (this.modelRoot) {
      this.updateBehavior(dt);
      this.updateLeanAndDanceOverlays(dt);
      this.updateEyeCoverOverlay(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }

  updateBehavior(dt) {
    this.stateTimer += dt;
    this.coverWeight = THREE.MathUtils.lerp(
      this.coverWeight,
      this.coveringEyes ? 1 : 0,
      1 - Math.exp(-10 * dt)
    );

    const meadowY = this.getMeadowWorldY();
    const maxEdge = Math.min(4.4, this.getHalfWidthWorld() - 0.8);

    if (this.state === 'running') {
      this.runX += this.runDir * dt * 2.35;

      if (this.runX > maxEdge) {
        this.runX = maxEdge;
        this.runDir = -1;
      } else if (this.runX < -maxEdge) {
        this.runX = -maxEdge;
        this.runDir = 1;
      }

      this.modelRoot.position.set(this.runX, meadowY, 0);

      const targetYaw = this.runDir > 0 ? Math.PI * 0.48 : -Math.PI * 0.48;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        targetYaw,
        1 - Math.exp(-10 * dt)
      );

      if (this.stateTimer >= this.nextActionAt) {
        const nextKind = this.actionCycleIndex % 3;
        this.actionCycleIndex++;
        if (nextKind === 0 && Math.abs(this.runX) < 2.4) {
          this.startJumpToBox();
        } else if (nextKind === 1) {
          this.startLeaningOnCard();
        } else {
          this.startDancing();
        }
      }
    } else if (this.state === 'leaning') {
      this.leanBlend = THREE.MathUtils.lerp(this.leanBlend, 1, 1 - Math.exp(-8 * dt));
      const target = this.getCardLeanWorldPos(this.leanSide);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = THREE.MathUtils.lerp(this.modelRoot.position.y, target.y, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.z = 0.2;

      // Turn slightly outward while shoulder rests against the card edge
      const leanYaw = this.leanSide < 0 ? -0.32 : 0.32;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, leanYaw, 1 - Math.exp(-6 * dt));

      if (!this.coveringEyes && this.stateTimer > 5.0) {
        this.state = 'running';
        this.stateTimer = 0;
        this.nextActionAt = 5.5 + Math.random() * 4;
        this.runDir = this.leanSide; // run away from the card edge
        this.setLayerAboveCard(false);
        this.fadeToAction('running', 0.25);
      }
    } else if (this.state === 'dancing') {
      this.dancePhase += dt * 7.5;
      const grooveSide = Math.sin(this.dancePhase * 0.5) * 0.12;
      const grooveHop = Math.abs(Math.sin(this.dancePhase)) * 0.06;
      this.modelRoot.position.y = meadowY + grooveHop;
      this.modelRoot.position.x += grooveSide * dt;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        Math.sin(this.dancePhase * 0.5) * 0.35,
        1 - Math.exp(-8 * dt)
      );

      if (!this.coveringEyes && this.stateTimer > 4.8) {
        this.state = 'running';
        this.stateTimer = 0;
        this.nextActionAt = 5.5 + Math.random() * 4;
        this.setLayerAboveCard(false);
        this.fadeToAction('running', 0.25);
      }
    } else if (this.state === 'jumping_to_box') {
      this.jumpProgress += dt / 0.7;
      const t = Math.min(this.jumpProgress, 1);
      const arc = Math.sin(t * Math.PI) * 1.15;

      this.modelRoot.position.lerpVectors(this.jumpStartPos, this.jumpEndPos, t);
      this.modelRoot.position.y += arc;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        0,
        1 - Math.exp(-8 * dt)
      );

      if (t >= 1) {
        this.state = 'sitting';
        this.stateTimer = 0;
      }
    } else if (this.state === 'sitting') {
      const sitY = this.getCardSitRootY();
      this.modelRoot.position.set(0, sitY, 0.25);
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        this.coveringEyes ? 0 : Math.sin(this.stateTimer * 0.8) * 0.1,
        1 - Math.exp(-6 * dt)
      );

      if (!this.coveringEyes && this.stateTimer > 6.5) {
        this.startHopDown();
      }
    } else if (this.state === 'hopping_down') {
      this.jumpProgress += dt / 0.65;
      const t = Math.min(this.jumpProgress, 1);
      const arc = Math.sin(t * Math.PI) * 0.85;

      this.modelRoot.position.lerpVectors(this.jumpStartPos, this.jumpEndPos, t);
      this.modelRoot.position.y += arc;

      const targetYaw = this.runDir > 0 ? Math.PI * 0.48 : -Math.PI * 0.48;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        targetYaw,
        1 - Math.exp(-8 * dt)
      );

      if (t > 0.55) {
        this.setLayerAboveCard(false);
      }
      if (t >= 1) {
        this.runX = this.jumpEndPos.x;
        this.state = 'running';
        this.stateTimer = 0;
        this.nextActionAt = 5.5 + Math.random() * 4;
      }
    }

    if (this.state !== 'leaning') {
      this.leanBlend = THREE.MathUtils.lerp(this.leanBlend, 0, 1 - Math.exp(-10 * dt));
    }
  }

  updateLeanAndDanceOverlays(dt) {
    if (this.coverWeight > 0.15) return;

    // 1. Leaning sideways against the login card edge
    if (this.leanBlend > 0.01) {
      const dirToCard = -this.leanSide; // +1 if leaning left side onto card, -1 if right side
      const leanArm = this.leanSide < 0 ? 'LeftArm' : 'RightArm';
      const leanFore = this.leanSide < 0 ? 'LeftForeArm' : 'RightForeArm';
      const leanHand = this.leanSide < 0 ? 'LeftHand' : 'RightHand';

      if (this.bones.Spine1) {
        const rest = this.bones.Spine1.userData.restLocalQuat;
        const tilt = rest.clone().multiply(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, dirToCard * 0.18))
        );
        this.bones.Spine1.quaternion.slerp(tilt, this.leanBlend);
      }
      this.aimBoneFromRest(
        leanArm,
        leanFore,
        new THREE.Vector3(dirToCard * 0.55, 0.35, -0.15),
        this.leanBlend
      );
      this.aimBoneFromRest(
        leanFore,
        leanHand,
        new THREE.Vector3(dirToCard * 0.25, 0.85, 0.2),
        this.leanBlend
      );
    }

    // 2. Procedural upbeat dance when no dedicated Dance.glb is provided
    if (this.state === 'dancing' && !this.actions.dancing) {
      const p = this.dancePhase;
      const beat = Math.sin(p);
      const halfBeat = Math.sin(p * 0.5);

      this.aimBoneFromRest('LeftArm', 'LeftForeArm', new THREE.Vector3(0.55, 0.4 + beat * 0.55, 0.45), 0.9);
      this.aimBoneFromRest('RightArm', 'RightForeArm', new THREE.Vector3(-0.55, 0.4 - beat * 0.55, 0.45), 0.9);
      this.aimBoneFromRest('LeftForeArm', 'LeftHand', new THREE.Vector3(0.1, 0.85, 0.45 + beat * 0.25), 0.9);
      this.aimBoneFromRest('RightForeArm', 'RightHand', new THREE.Vector3(-0.1, 0.85, 0.45 - beat * 0.25), 0.9);

      if (this.bones.Spine1) {
        const rest = this.bones.Spine1.userData.restLocalQuat;
        const sway = rest.clone().multiply(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08 * Math.abs(beat), halfBeat * 0.22, halfBeat * 0.12))
        );
        this.bones.Spine1.quaternion.slerp(sway, 0.85);
      }
      if (this.bones.Head && this.bones.HeadTop_End) {
        this.aimBoneFromRest('Head', 'HeadTop_End', new THREE.Vector3(halfBeat * 0.18, 0.94, 0.3 + Math.abs(beat) * 0.15), 0.75);
      }
    }
  }

  getPosInModel(obj) {
    this.modelRoot.updateMatrixWorld(true);
    const worldPos = obj.getWorldPosition(new THREE.Vector3());
    return this.modelRoot.worldToLocal(worldPos);
  }

  updateEyeCoverOverlay(dt) {
    const cover = this.coverWeight;
    if (cover <= 0.001) return;

    // 0. Gently square torso & shoulders so both arms lift symmetrically
    for (const bn of ['Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder']) {
      const b = this.bones[bn];
      if (b?.userData.restLocalQuat) {
        b.quaternion.slerp(b.userData.restLocalQuat, 0.85 * cover);
      }
    }

    // 1. Slightly bow head forward so eyes face into palms
    if (this.bones.Head && this.bones.HeadTop_End) {
      this.aimBoneFromRest('Head', 'HeadTop_End', new THREE.Vector3(0, 0.88, 0.48), cover);
    }

    // 2. Bring upper arms forward and INWARD in front of chest
    this.aimBoneFromRest('LeftArm', 'LeftForeArm', new THREE.Vector3(-0.18, 0.25, 0.95), cover);
    this.aimBoneFromRest('RightArm', 'RightForeArm', new THREE.Vector3(0.18, 0.25, 0.95), cover);

    // 3. Measure actual animated eye & elbow positions in modelRoot space
    if (this.bones.Head && this.bones.HeadTop_End && this.bones.LeftForeArm && this.bones.RightForeArm) {
      const headPos = this.getPosInModel(this.bones.Head);
      const headTopPos = this.getPosInModel(this.bones.HeadTop_End);
      const eyeCenter = headPos.clone().lerp(headTopPos, 0.34);

      const wristL = new THREE.Vector3(eyeCenter.x + 0.045, eyeCenter.y - 0.045, eyeCenter.z + 0.135);
      const wristR = new THREE.Vector3(eyeCenter.x - 0.045, eyeCenter.y - 0.045, eyeCenter.z + 0.135);

      const elbowL = this.getPosInModel(this.bones.LeftForeArm);
      const elbowR = this.getPosInModel(this.bones.RightForeArm);

      const foreDirL = wristL.sub(elbowL).normalize();
      const foreDirR = wristR.sub(elbowR).normalize();

      this.aimBoneFromRest('LeftForeArm', 'LeftHand', foreDirL, cover);
      this.aimBoneFromRest('RightForeArm', 'RightHand', foreDirR, cover);
    }

    // 4. Angle hands gently upward/inward across the eyes
    this.aimBoneFromRest('LeftHand', 'LeftHandIndex1', new THREE.Vector3(-0.15, 0.96, -0.22), cover);
    this.aimBoneFromRest('RightHand', 'RightHandIndex1', new THREE.Vector3(0.15, 0.96, -0.22), cover);
  }
}

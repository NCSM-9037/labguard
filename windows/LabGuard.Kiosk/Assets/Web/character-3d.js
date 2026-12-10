import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const RUNNING_MODEL_URL = 'https://assets.local/Running.glb';
const START_WALKING_URL = 'https://assets.local/Start%20Walking.glb';
const PUSHING_MODEL_URL = 'https://assets.local/Pushing.glb';
const PUSH_LAST_URL = 'https://assets.local/Pushing%20last%20moment.glb';
const WAVING_MODEL_URL = 'https://assets.local/Waving.glb';
const HEAD_SHAKE_URL = 'https://assets.local/Annoyed%20Head%20Shake.glb';
const SITTING_MODEL_URL = 'https://assets.local/Sitting.glb';
const IDLE_MODEL_URL = 'https://assets.local/Breathing%20Idle.glb';
const DANCE_MODEL_URL = 'https://assets.local/Dance.glb';
const SAD_IDLE_URL = 'https://assets.local/Sad%20Idle.glb';
const YAWN_URL = 'https://assets.local/Yawn.glb';
const SLEEP_IDLE_URL = 'https://assets.local/Sleeping%20Idle.glb';
const TEXTURE_URL = 'https://assets.local/Texture.png';

const GUARD_MODEL_URL = 'https://assets.local/Guard.glb';
const GUARD_TEXTURE_URL = 'https://assets.local/Guard_Texture.png';
const GUARD_WALK_URL = 'https://assets.local/Start%20Walking%20Guard.glb';
const PULL_START_URL = 'https://assets.local/Pull%20Heavy%20Object%20Start.glb';
const PULL_LOOP_URL = 'https://assets.local/Pull%20Heavy%20Object.glb';
const PULL_STOP_URL = 'https://assets.local/Pull%20Heavy%20Object%20Stop.glb';
const POINTING_URL = 'https://assets.local/Pointing.glb';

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

    this.guardRoot = null;
    this.guardMixer = null;
    this.guardActions = {};
    this.activeGuardAction = null;
    this.guardX = 0;

    // 'intro_walk' | 'pushing_card' | 'push_last' | 'waving' | 'leaning' | 'head_shake' | 'celebrating'
    // | 'guard_enter' | 'guard_pull_start' | 'guard_pull_loop' | 'guard_pull_stop' | 'guard_point' | 'guard_hold'
    // | 'sched_wave' | 'sched_yawn' | 'sched_hop_to_sleep' | 'sched_sleep'
    this.state = 'intro_walk';
    this.pendingMode = null;
    this.stateTimer = 0;
    this.nextActionAt = 6.5;
    this.actionCycleIndex = 0;
    this.leanSide = -1; // -1 = left edge of card, +1 = right edge of card
    this.leanBlend = 0;
    this.dancePhase = 0;
    this.runX = -3.8;
    this.runDir = 1;
    this.cardOffsetPx = 0;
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
    if (this.coveringEyes && (this.state === 'intro_walk' || this.state === 'pushing_card' || this.state === 'push_last' || this.state === 'waving' || this.state === 'head_shake')) {
      this.setCardOffsetPx(0);
      this.startLeaningOnCard();
    }
  }

  setCardOffsetPx(px) {
    this.cardOffsetPx = px;
    if (this.cardEl) {
      this.cardEl.style.transform = Math.abs(px) < 0.5 ? '' : `translateX(${px.toFixed(1)}px)`;
    }
  }

  resetIntro() {
    this.pendingMode = null;
    this.coveringEyes = false;
    this.coverWeight = 0;
    this.leanBlend = 0;
    this.cardEl?.classList.remove('shake', 'success-glow');
    if (this.guardRoot) {
      this.guardRoot.visible = false;
    }
    if (!this.modelRoot) {
      this.setCardOffsetPx(0);
      return;
    }
    this.startCardPushIntro();
  }

  startCardPushIntro() {
    if (!this.modelRoot) return;
    if (this.guardRoot) {
      this.guardRoot.visible = false;
    }
    const startOffset = -Math.max(420, window.innerWidth * 0.72);
    this.setCardOffsetPx(startOffset);
    this.state = 'intro_walk';
    this.stateTimer = 0;
    this.setLayerAboveCard(true);
    const meadowY = this.getMeadowWorldY();
    this.runX = -this.getHalfWidthWorld() - 0.8;
    this.runDir = 1;
    this.modelRoot.position.set(this.runX, meadowY, 0.25);
    this.modelRoot.rotation.y = Math.PI * 0.48;
    this.fadeToAction(this.actions.startWalking ? 'startWalking' : 'idle', 0.25);
  }

  playSuspended() {
    this.coveringEyes = false;
    this.coverWeight = 0;
    this.leanBlend = 0;
    this.cardEl?.classList.remove('shake', 'success-glow');
    if (!this.modelRoot) {
      this.pendingMode = 'suspended';
      this.setCardOffsetPx(0);
      return;
    }
    this.pendingMode = null;
    this.setLayerAboveCard(true);
    const meadowY = this.getMeadowWorldY();

    if (!this.guardRoot) {
      this.setCardOffsetPx(0);
      this.state = 'guard_hold';
      this.stateTimer = 0;
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.set(target.x, meadowY, 0.25);
      this.modelRoot.rotation.y = 0.22;
      this.fadeToAction(this.actions.sadIdle ? 'sadIdle' : 'headShake', 0.22);
      return;
    }

    this.setCardOffsetPx(-90);
    const leftPos = this.getCardLeanWorldPos(-1);
    this.modelRoot.position.set(leftPos.x, meadowY, 0.25);
    this.modelRoot.rotation.y = 0.28;
    this.fadeToAction(this.actions.sadIdle ? 'sadIdle' : 'idle', 0.22);

    this.guardRoot.visible = true;
    this.guardX = this.getHalfWidthWorld() + 0.9;
    this.guardRoot.position.set(this.guardX, meadowY, 0.28);
    this.guardRoot.rotation.y = -Math.PI * 0.48;
    this.fadeGuardToAction(this.guardActions.walk ? 'walk' : 'pointing', 0.2);

    this.state = 'guard_enter';
    this.stateTimer = 0;
  }

  dismissGuardAndReturnToLogin() {
    this.pendingMode = null;
    if (this.guardRoot) {
      this.guardRoot.visible = false;
    }
    this.resetIntro();
  }

  playScheduleLock() {
    this.coveringEyes = false;
    this.coverWeight = 0;
    this.leanBlend = 0;
    this.cardEl?.classList.remove('shake', 'success-glow');
    if (!this.modelRoot) {
      this.pendingMode = 'schedule';
      this.setCardOffsetPx(0);
      return;
    }
    this.pendingMode = null;
    if (this.guardRoot) {
      this.guardRoot.visible = false;
    }
    this.setCardOffsetPx(0);
    this.setLayerAboveCard(true);
    this.state = 'sched_wave';
    this.stateTimer = 0;
    this.fadeToAction(this.actions.waving ? 'waving' : 'idle', 0.25);
  }

  playWrongPassword() {
    if (this.cardEl) {
      this.cardEl.classList.remove('shake');
      void this.cardEl.offsetWidth;
      this.cardEl.classList.add('shake');
    }
    if (!this.modelRoot || this.state === 'celebrating') return;
    this.coveringEyes = false;
    this.state = 'head_shake';
    this.stateTimer = 0;
    this.setCardOffsetPx(0);
    this.setLayerAboveCard(true);
    this.fadeToAction(this.actions.headShake ? 'headShake' : 'idle', 0.18);
  }

  playLoginSuccess() {
    this.coveringEyes = false;
    this.coverWeight = 0;
    this.cardEl?.classList.remove('shake');
    this.cardEl?.classList.add('success-glow');
    if (!this.modelRoot) return;
    this.state = 'celebrating';
    this.stateTimer = 0;
    this.dancePhase = 0;
    this.setCardOffsetPx(0);
    this.setLayerAboveCard(true);
    this.fadeToAction(this.actions.dancing ? 'dancing' : 'waving', 0.2);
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
    this.setCardOffsetPx(0);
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

  loadTextureAsync(url = TEXTURE_URL, flipY = false) {
    return new Promise((resolve) => {
      const texLoader = new THREE.TextureLoader();
      texLoader.load(
        url,
        (tex) => {
          tex.flipY = flipY;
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

  adaptClipForUprightRig(clip) {
    if (!clip) return null;
    const cloned = clip.clone();
    const qArmPos = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      Math.PI / 2
    );
    const v = new THREE.Vector3();
    const q = new THREE.Quaternion();

    for (const track of cloned.tracks) {
      if (!track.name.toLowerCase().includes('hips')) continue;

      if (track.name.endsWith('.position')) {
        const vals = track.values;
        for (let i = 0; i < vals.length; i += 3) {
          v.set(vals[i], vals[i + 1], vals[i + 2]).applyQuaternion(qArmPos);
          vals[i] = 0;
          vals[i + 1] = v.y;
          vals[i + 2] = 0;
        }
      } else if (track.name.endsWith('.quaternion')) {
        const vals = track.values;
        for (let i = 0; i < vals.length; i += 4) {
          q.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]);
          q.premultiply(qArmPos);
          vals[i] = q.x;
          vals[i + 1] = q.y;
          vals[i + 2] = q.z;
          vals[i + 3] = q.w;
        }
      }
    }
    return cloned;
  }

  async loadCharacterAndAnimations() {
    try {
      const [
        tex,
        runGltf,
        startWalkGltf,
        pushGltf,
        pushLastGltf,
        waveGltf,
        shakeGltf,
        sitGltf,
        idleGltf,
        danceGltf,
        sadIdleGltf,
        yawnGltf,
        sleepGltf,
        guardTex,
        guardGltf,
        guardWalkGltf,
        pullStartGltf,
        pullLoopGltf,
        pullStopGltf,
        pointingGltf,
      ] = await Promise.all([
        this.loadTextureAsync(TEXTURE_URL, false),
        this.loadGltfAsync(RUNNING_MODEL_URL),
        this.loadGltfAsync(START_WALKING_URL).catch(() => null),
        this.loadGltfAsync(PUSHING_MODEL_URL).catch(() => null),
        this.loadGltfAsync(PUSH_LAST_URL).catch(() => null),
        this.loadGltfAsync(WAVING_MODEL_URL).catch(() => null),
        this.loadGltfAsync(HEAD_SHAKE_URL).catch(() => null),
        this.loadGltfAsync(SITTING_MODEL_URL).catch(() => null),
        this.loadGltfAsync(IDLE_MODEL_URL).catch(() => null),
        this.loadGltfAsync(DANCE_MODEL_URL).catch(() => null),
        this.loadGltfAsync(SAD_IDLE_URL).catch(() => null),
        this.loadGltfAsync(YAWN_URL).catch(() => null),
        this.loadGltfAsync(SLEEP_IDLE_URL).catch(() => null),
        this.loadTextureAsync(GUARD_TEXTURE_URL, true),
        this.loadGltfAsync(GUARD_MODEL_URL).catch(() => null),
        this.loadGltfAsync(GUARD_WALK_URL).catch(() => null),
        this.loadGltfAsync(PULL_START_URL).catch(() => null),
        this.loadGltfAsync(PULL_LOOP_URL).catch(() => null),
        this.loadGltfAsync(PULL_STOP_URL).catch(() => null),
        this.loadGltfAsync(POINTING_URL).catch(() => null),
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

      const startWalkClip = this.stripRootMotion(startWalkGltf?.animations?.[0]);
      if (startWalkClip) {
        this.actions.startWalking = this.mixer.clipAction(startWalkClip);
      }

      const pushClip = this.stripRootMotion(pushGltf?.animations?.[0]);
      if (pushClip) {
        this.actions.pushing = this.mixer.clipAction(pushClip);
      }

      const pushLastClip = this.stripRootMotion(pushLastGltf?.animations?.[0]);
      if (pushLastClip) {
        this.actions.pushLast = this.mixer.clipAction(pushLastClip);
        this.actions.pushLast.setLoop(THREE.LoopOnce, 1);
        this.actions.pushLast.clampWhenFinished = true;
      }

      const waveClip = this.stripRootMotion(waveGltf?.animations?.[0]);
      if (waveClip) {
        this.actions.waving = this.mixer.clipAction(waveClip);
      }

      const shakeClip = this.stripRootMotion(shakeGltf?.animations?.[0]);
      if (shakeClip) {
        this.actions.headShake = this.mixer.clipAction(shakeClip);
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

      const sadIdleClip = this.stripRootMotion(sadIdleGltf?.animations?.[0]);
      if (sadIdleClip) {
        this.actions.sadIdle = this.mixer.clipAction(sadIdleClip);
      }

      const yawnClip = this.stripRootMotion(yawnGltf?.animations?.[0]);
      if (yawnClip) {
        this.actions.yawn = this.mixer.clipAction(yawnClip);
      }

      const sleepClip = this.stripRootMotion(sleepGltf?.animations?.[0]);
      if (sleepClip) {
        this.actions.sleep = this.mixer.clipAction(sleepClip);
      }

      if (guardGltf) {
        try {
          const gRoot = new THREE.Group();
          const gMesh = guardGltf.scene;
          const gBox = new THREE.Box3().setFromObject(gMesh);
          const gSize = new THREE.Vector3();
          gBox.getSize(gSize);
          const gScale = 1.72 / (gSize.y || 1);
          gMesh.scale.setScalar(gScale);

          gBox.setFromObject(gMesh);
          const gCenter = new THREE.Vector3();
          gBox.getCenter(gCenter);
          gMesh.position.set(-gCenter.x, 0, -gCenter.z);

          gMesh.traverse((obj) => {
            if (obj.isMesh && guardTex) {
              const matName = (obj.material?.name || obj.name || '').toLowerCase();
              const isHair = matName.includes('hair') || matName.includes('eyelash');
              obj.material = new THREE.MeshStandardMaterial({
                map: guardTex,
                roughness: 0.72,
                metalness: 0.02,
                side: THREE.DoubleSide,
                ...(isHair ? { alphaTest: 0.35, transparent: true } : {}),
              });
            }
          });

          gRoot.add(gMesh);
          gRoot.visible = false;
          this.scene.add(gRoot);
          this.guardRoot = gRoot;
          this.guardMixer = new THREE.AnimationMixer(gMesh);

          const gWalkClip = this.adaptClipForUprightRig(guardWalkGltf?.animations?.[0]);
          if (gWalkClip) {
            this.guardActions.walk = this.guardMixer.clipAction(gWalkClip);
          }

          const gPullStartClip = this.adaptClipForUprightRig(pullStartGltf?.animations?.[0]);
          if (gPullStartClip) {
            this.guardActions.pullStart = this.guardMixer.clipAction(gPullStartClip);
            this.guardActions.pullStart.setLoop(THREE.LoopOnce, 1);
            this.guardActions.pullStart.clampWhenFinished = true;
          }

          const gPullLoopClip = this.adaptClipForUprightRig(pullLoopGltf?.animations?.[0]);
          if (gPullLoopClip) {
            this.guardActions.pullLoop = this.guardMixer.clipAction(gPullLoopClip);
          }

          const gPullStopClip = this.adaptClipForUprightRig(pullStopGltf?.animations?.[0]);
          if (gPullStopClip) {
            this.guardActions.pullStop = this.guardMixer.clipAction(gPullStopClip);
            this.guardActions.pullStop.setLoop(THREE.LoopOnce, 1);
            this.guardActions.pullStop.clampWhenFinished = true;
          }

          const gPointClip = this.adaptClipForUprightRig(pointingGltf?.animations?.[0]);
          if (gPointClip) {
            this.guardActions.pointing = this.guardMixer.clipAction(gPointClip);
          }
        } catch (guardErr) {
          console.warn('Guard model setup failed cleanly:', guardErr);
          this.guardRoot = null;
          this.guardMixer = null;
        }
      }

      if (this.pendingMode === 'suspended') {
        this.playSuspended();
      } else if (this.pendingMode === 'schedule') {
        this.playScheduleLock();
      } else {
        this.startCardPushIntro();
      }
    } catch (err) {
      console.error('Failed to load character GLB:', err);
      this.activateFallback();
    }
  }

  fadeGuardToAction(name, duration = 0.22) {
    const next = this.guardActions[name];
    if (!next || next === this.activeGuardAction) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (this.activeGuardAction) {
      this.activeGuardAction.crossFadeTo(next, duration, true);
    }
    this.activeGuardAction = next;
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
    if (!this.modelRoot) return;
    this.leanSide = -1;
    this.state = 'leaning';
    this.stateTimer = 0;
    this.setLayerAboveCard(true);
    this.fadeToAction('idle', 0.3);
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
    if (this.guardMixer) {
      this.guardMixer.update(dt);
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

    if (this.state === 'intro_walk') {
      const rect = this.cardEl.getBoundingClientRect();
      const targetX = this.screenXToWorldX(rect.left - 18);
      this.runX += dt * 1.15;
      this.modelRoot.position.set(Math.min(this.runX, targetX), meadowY, 0.25);
      this.modelRoot.rotation.y = Math.PI * 0.48;
      if (this.actions.startWalking) this.actions.startWalking.setEffectiveTimeScale(0.75);

      if (this.runX >= targetX - 0.05 || this.stateTimer >= 2.2) {
        this.state = 'pushing_card';
        this.stateTimer = 0;
        this.fadeToAction(this.actions.pushing ? 'pushing' : 'idle', 0.25);
        if (this.actions.pushing) this.actions.pushing.setEffectiveTimeScale(0.58);
      }
    } else if (this.state === 'pushing_card') {
      const dur = 8.0;
      const startOff = -Math.max(420, window.innerWidth * 0.72);
      const endOff = -48;
      const t = Math.min(this.stateTimer / dur, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.setCardOffsetPx(startOff + (endOff - startOff) * eased);

      const rect = this.cardEl.getBoundingClientRect();
      this.runX = this.screenXToWorldX(rect.left - 22);
      this.modelRoot.position.set(this.runX, meadowY, 0.25);
      this.modelRoot.rotation.y = Math.PI * 0.48;

      if (t >= 1) {
        this.state = 'push_last';
        this.stateTimer = 0;
        this.fadeToAction(this.actions.pushLast ? 'pushLast' : 'idle', 0.25);
        if (this.actions.pushLast) this.actions.pushLast.setEffectiveTimeScale(0.65);
      }
    } else if (this.state === 'push_last') {
      const dur = 2.6;
      const t = Math.min(this.stateTimer / dur, 1);
      // Smooth final push with gentle spring overshoot (+8px) settling to 0px
      const spring = t < 0.65
        ? -48 * (1 - t / 0.65) + 8 * Math.pow(t / 0.65, 2)
        : 8 * (1 - (t - 0.65) / 0.35);
      this.setCardOffsetPx(spring);

      const rect = this.cardEl.getBoundingClientRect();
      this.runX = this.screenXToWorldX(rect.left - 22);
      this.modelRoot.position.set(this.runX, meadowY, 0.25);
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(
        this.modelRoot.rotation.y,
        t > 0.7 ? 0.15 : Math.PI * 0.48,
        1 - Math.exp(-5 * dt)
      );

      if (t >= 1) {
        this.setCardOffsetPx(0);
        this.state = 'waving';
        this.stateTimer = 0;
        this.fadeToAction(this.actions.waving ? 'waving' : 'idle', 0.3);
      }
    } else if (this.state === 'waving') {
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-5 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.25;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.18, 1 - Math.exp(-6 * dt));

      if (!this.coveringEyes && this.stateTimer >= 2.6) {
        this.startLeaningOnCard();
      }
    } else if (this.state === 'head_shake') {
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-8 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.3;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.12, 1 - Math.exp(-8 * dt));

      if (!this.coveringEyes && this.stateTimer >= 2.3) {
        this.startLeaningOnCard();
      }
    } else if (this.state === 'celebrating') {
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x * 0.55, 1 - Math.exp(-8 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.4;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0, 1 - Math.exp(-8 * dt));
    } else if (this.state === 'leaning') {
      this.leanBlend = THREE.MathUtils.lerp(this.leanBlend, this.coveringEyes ? 0 : 1, 1 - Math.exp(-8 * dt));
      const target = this.getCardLeanWorldPos(this.leanSide);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = THREE.MathUtils.lerp(this.modelRoot.position.y, target.y, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.z = 0.22;

      // Turn slightly outward while shoulder rests against card edge, or face forward when covering eyes
      const leanYaw = this.coveringEyes ? 0 : (this.leanSide < 0 ? -0.32 : 0.32);
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, leanYaw, 1 - Math.exp(-6 * dt));
    } else if (this.state === 'guard_enter') {
      const leftPos = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, leftPos.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.25;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.28, 1 - Math.exp(-6 * dt));

      if (this.guardRoot) {
        const rect = this.cardEl.getBoundingClientRect();
        const grabX = this.screenXToWorldX(rect.right + 20);
        this.guardX -= dt * 1.35;
        this.guardRoot.position.set(Math.max(this.guardX, grabX), meadowY, 0.28);
        this.guardRoot.rotation.y = -Math.PI * 0.48;
        if (this.guardActions.walk) this.guardActions.walk.setEffectiveTimeScale(0.75);

        if (this.guardX <= grabX + 0.05 || this.stateTimer >= 2.1) {
          this.guardX = grabX;
          this.state = 'guard_pull_start';
          this.stateTimer = 0;
          this.fadeGuardToAction(this.guardActions.pullStart ? 'pullStart' : 'pullLoop', 0.2);
          if (this.guardActions.pullStart) this.guardActions.pullStart.setEffectiveTimeScale(0.58);
        }
      }
    } else if (this.state === 'guard_pull_start') {
      const dur = 1.9;
      const t = Math.min(this.stateTimer / dur, 1);
      this.setCardOffsetPx(-90 + 45 * t);

      const leftPos = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.set(THREE.MathUtils.lerp(this.modelRoot.position.x, leftPos.x, 1 - Math.exp(-6 * dt)), meadowY, 0.25);

      if (this.guardRoot) {
        const rect = this.cardEl.getBoundingClientRect();
        this.guardX = this.screenXToWorldX(rect.right + 20);
        this.guardRoot.position.set(this.guardX, meadowY, 0.28);
        this.guardRoot.rotation.y = -Math.PI * 0.48;
      }

      if (t >= 1) {
        this.state = 'guard_pull_loop';
        this.stateTimer = 0;
        this.fadeGuardToAction(this.guardActions.pullLoop ? 'pullLoop' : 'pointing', 0.2);
        if (this.guardActions.pullLoop) this.guardActions.pullLoop.setEffectiveTimeScale(0.58);
      }
    } else if (this.state === 'guard_pull_loop') {
      const dur = 4.2;
      const startOff = -45;
      const endOff = 48;
      const t = Math.min(this.stateTimer / dur, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.setCardOffsetPx(startOff + (endOff - startOff) * eased);

      const leftPos = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.set(THREE.MathUtils.lerp(this.modelRoot.position.x, leftPos.x, 1 - Math.exp(-6 * dt)), meadowY, 0.25);

      if (this.guardRoot) {
        const rect = this.cardEl.getBoundingClientRect();
        this.guardX = this.screenXToWorldX(rect.right + 20);
        this.guardRoot.position.set(this.guardX, meadowY, 0.28);
        this.guardRoot.rotation.y = -Math.PI * 0.48;
      }

      if (t >= 1) {
        this.state = 'guard_pull_stop';
        this.stateTimer = 0;
        this.fadeGuardToAction(this.guardActions.pullStop ? 'pullStop' : 'pointing', 0.22);
        if (this.guardActions.pullStop) this.guardActions.pullStop.setEffectiveTimeScale(0.65);
      }
    } else if (this.state === 'guard_pull_stop') {
      const dur = 1.8;
      const t = Math.min(this.stateTimer / dur, 1);
      this.setCardOffsetPx(48 * (1 - t));

      const leftPos = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.set(THREE.MathUtils.lerp(this.modelRoot.position.x, leftPos.x, 1 - Math.exp(-6 * dt)), meadowY, 0.25);

      if (this.guardRoot) {
        const rect = this.cardEl.getBoundingClientRect();
        this.guardX = this.screenXToWorldX(rect.right + 22);
        this.guardRoot.position.set(this.guardX, meadowY, 0.28);
        this.guardRoot.rotation.y = THREE.MathUtils.lerp(
          this.guardRoot.rotation.y,
          t > 0.65 ? -0.22 : -Math.PI * 0.48,
          1 - Math.exp(-6 * dt)
        );
      }

      if (t >= 1) {
        this.setCardOffsetPx(0);
        this.state = 'guard_point';
        this.stateTimer = 0;
        this.fadeGuardToAction(this.guardActions.pointing ? 'pointing' : 'walk', 0.25);
        if (this.guardActions.pointing) this.guardActions.pointing.setEffectiveTimeScale(1.0);
      }
    } else if (this.state === 'guard_point' || this.state === 'guard_hold') {
      const leftPos = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, leftPos.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.25;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.24, 1 - Math.exp(-6 * dt));

      if (this.guardRoot) {
        const rightPos = this.getCardLeanWorldPos(1);
        this.guardRoot.position.x = THREE.MathUtils.lerp(this.guardRoot.position.x, rightPos.x, 1 - Math.exp(-6 * dt));
        this.guardRoot.position.y = meadowY;
        this.guardRoot.position.z = 0.28;
        this.guardRoot.rotation.y = THREE.MathUtils.lerp(this.guardRoot.rotation.y, -0.22, 1 - Math.exp(-6 * dt));
      }
    } else if (this.state === 'sched_wave') {
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = THREE.MathUtils.lerp(this.modelRoot.position.y, meadowY, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.z = 0.25;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.16, 1 - Math.exp(-6 * dt));

      if (this.stateTimer >= 2.2) {
        this.state = 'sched_yawn';
        this.stateTimer = 0;
        this.fadeToAction(this.actions.yawn ? 'yawn' : 'idle', 0.28);
      }
    } else if (this.state === 'sched_yawn') {
      const target = this.getCardLeanWorldPos(-1);
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, target.x, 1 - Math.exp(-6 * dt));
      this.modelRoot.position.y = meadowY;
      this.modelRoot.position.z = 0.25;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.12, 1 - Math.exp(-6 * dt));

      if (this.stateTimer >= 3.8) {
        const rect = this.cardEl.getBoundingClientRect();
        this.jumpStartPos.copy(this.modelRoot.position);
        this.jumpEndPos.set(
          this.screenXToWorldX(rect.left + rect.width * 0.52),
          this.getCardTopWorldY() - 0.05,
          0.3
        );
        this.jumpProgress = 0;
        this.state = 'sched_hop_to_sleep';
        this.stateTimer = 0;
        this.fadeToAction(this.actions.sleep ? 'sleep' : 'sitting', 0.35);
      }
    } else if (this.state === 'sched_hop_to_sleep') {
      const rect = this.cardEl.getBoundingClientRect();
      this.jumpEndPos.set(
        this.screenXToWorldX(rect.left + rect.width * 0.52),
        this.getCardTopWorldY() - 0.05,
        0.3
      );
      this.jumpProgress = Math.min(this.stateTimer / 0.7, 1);
      const t = this.jumpProgress;
      const arc = Math.sin(Math.PI * t) * 0.9;
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.jumpStartPos.x, this.jumpEndPos.x, t);
      this.modelRoot.position.y = THREE.MathUtils.lerp(this.jumpStartPos.y, this.jumpEndPos.y, t) + arc;
      this.modelRoot.position.z = THREE.MathUtils.lerp(this.jumpStartPos.z, this.jumpEndPos.z, t);
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.15, 1 - Math.exp(-8 * dt));

      if (t >= 1) {
        this.state = 'sched_sleep';
        this.stateTimer = 0;
      }
    } else if (this.state === 'sched_sleep') {
      const rect = this.cardEl.getBoundingClientRect();
      const sleepX = this.screenXToWorldX(rect.left + rect.width * 0.52);
      const sleepY = this.getCardTopWorldY() - 0.05;
      this.modelRoot.position.x = THREE.MathUtils.lerp(this.modelRoot.position.x, sleepX, 1 - Math.exp(-8 * dt));
      this.modelRoot.position.y = THREE.MathUtils.lerp(this.modelRoot.position.y, sleepY, 1 - Math.exp(-8 * dt));
      this.modelRoot.position.z = 0.3;
      this.modelRoot.rotation.y = THREE.MathUtils.lerp(this.modelRoot.rotation.y, 0.15, 1 - Math.exp(-8 * dt));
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

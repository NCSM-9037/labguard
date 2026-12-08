'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dollAudio } from '@/lib/dollAudio';

interface DollMascotProps {
  mode: 'login' | 'dashboard';
}

type DollAction = 'running' | 'jumping' | 'dancing' | 'hanging' | 'bouncing' | 'reacting';

interface LimbRig {
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
}

export function DollMascot({ mode }: DollMascotProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let disposed = false;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
      });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      34,
      window.innerWidth / window.innerHeight,
      0.1,
      100
    );
    camera.position.set(0, 0, 14);

    const updateSize = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
    };
    updateSize();

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xfde047, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(5, 8, 8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xfef08a, 0.7);
    rim.position.set(-5, 2, 4);
    scene.add(rim);

    let dollRoot: THREE.Group | null = null;
    let bodyGroup: THREE.Group | null = null;
    let limbs: LimbRig | null = null;
    const parts: Record<string, { obj: THREE.Object3D; scale: THREE.Vector3; rot: THREE.Euler }> = {};

    const screenToWorld = (sx: number, sy: number) => {
      const ndcX = (sx / window.innerWidth) * 2 - 1;
      const ndcY = 1 - (sy / window.innerHeight) * 2;
      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
      const halfW = halfH * camera.aspect;
      return new THREE.Vector3(ndcX * halfW, ndcY * halfH, 0);
    };

    /**
     * Picks grounded surface targets (top edges of cards, header, sidebar, or bottom floor)
     * so the doll's feet stand/run ON surfaces rather than floating in mid-air.
     */
    const pickTargetSurface = (idx: number): {
      startX: number;
      endX: number;
      groundY: number;
      action: DollAction;
    } => {
      if (mode === 'login') {
        const card = document.querySelector('[data-doll-anchor="login-card"]');
        if (card) {
          const r = card.getBoundingClientRect();
          const pLeft = screenToWorld(r.left + 32, r.top);
          const pRight = screenToWorld(r.right - 32, r.top);
          const pBottomL = screenToWorld(r.left + 20, window.innerHeight - 10);
          const pBottomR = screenToWorld(r.right - 20, window.innerHeight - 10);
          const choices = [
            { startX: pLeft.x, endX: pRight.x, groundY: pLeft.y, action: 'running' as DollAction },
            { startX: pRight.x, endX: pRight.x, groundY: pRight.y, action: 'dancing' as DollAction },
            { startX: pBottomL.x, endX: pBottomR.x, groundY: pBottomL.y, action: 'bouncing' as DollAction },
            { startX: pLeft.x, endX: pLeft.x, groundY: pLeft.y - 0.55, action: 'hanging' as DollAction },
          ];
          return choices[idx % choices.length];
        }
      }

      const anchors = Array.from(document.querySelectorAll('[data-doll-anchor]'));
      if (anchors.length > 0) {
        const el = anchors[idx % anchors.length];
        const r = el.getBoundingClientRect();
        const name = el.getAttribute('data-doll-anchor') || '';

        if (name === 'sidebar') {
          const pTop = screenToWorld(r.left + r.width * 0.5, r.top + 64);
          const pEdge = screenToWorld(r.right - 14, Math.min(r.bottom - 20, 290));
          return idx % 2 === 0
            ? { startX: pEdge.x, endX: pEdge.x, groundY: pEdge.y, action: 'hanging' }
            : { startX: pTop.x - 0.5, endX: pTop.x + 0.5, groundY: pTop.y, action: 'dancing' };
        }

        const pLeft = screenToWorld(r.left + 36, r.top + 2);
        const pRight = screenToWorld(r.right - 36, r.top + 2);
        const acts: DollAction[] = ['running', 'dancing', 'bouncing', 'running'];
        const chosenAct = acts[idx % acts.length];
        return {
          startX: pLeft.x,
          endX: chosenAct === 'running' ? pRight.x : (pLeft.x + pRight.x) * 0.5,
          groundY: pLeft.y,
          action: chosenAct,
        };
      }

      const fallback = screenToWorld(window.innerWidth * 0.3, window.innerHeight - 16);
      return { startX: fallback.x, endX: fallback.x + 2, groundY: fallback.y, action: 'running' };
    };

    const buildArticulatedLimbs = (modelCenterX: number, modelCenterZ: number): LimbRig => {
      const pantsMat = new THREE.MeshStandardMaterial({ color: 0x303030, roughness: 0.55 });
      const shoeMat = new THREE.MeshStandardMaterial({ color: 0xcc6743, roughness: 0.45 });
      const soleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
      const armMat = new THREE.MeshStandardMaterial({ color: 0xcc944b, roughness: 0.5 });
      const handMat = new THREE.MeshStandardMaterial({ color: 0xccb5a5, roughness: 0.5 });

      const makeLeg = (xOffset: number) => {
        const hip = new THREE.Group();
        hip.position.set(xOffset, -1.25, 0);

        const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.42, 6, 12), pantsMat);
        thigh.position.y = -0.32;
        hip.add(thigh);

        const knee = new THREE.Group();
        knee.position.set(0, -0.62, 0);
        hip.add(knee);

        const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 6, 12), pantsMat);
        shin.position.y = -0.28;
        knee.add(shin);

        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.62), shoeMat);
        shoe.position.set(0, -0.58, 0.12);
        knee.add(shoe);

        const sole = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.64), soleMat);
        sole.position.set(0, -0.69, 0.12);
        knee.add(sole);

        return { hip, knee };
      };

      const makeArm = (xOffset: number) => {
        const shoulder = new THREE.Group();
        shoulder.position.set(xOffset, -0.15, 0);

        const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.48, 6, 12), armMat);
        sleeve.position.y = -0.3;
        shoulder.add(sleeve);

        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), handMat);
        hand.position.y = -0.64;
        shoulder.add(hand);

        return shoulder;
      };

      const left = makeLeg(-0.42);
      const right = makeLeg(0.42);
      const leftArm = makeArm(-1.12);
      const rightArm = makeArm(1.12);

      // Zero out reference offset so rig attaches cleanly centered under bodyGroup
      void modelCenterX;
      void modelCenterZ;

      return {
        leftHip: left.hip,
        leftKnee: left.knee,
        rightHip: right.hip,
        rightKnee: right.knee,
        leftArm,
        rightArm,
      };
    };

    const loader = new GLTFLoader();
    loader.load('/models/doll.glb', (gltf) => {
      if (disposed) return;

      const root = new THREE.Group();
      const assembly = new THREE.Group();
      const model = gltf.scene;

      const toRemove: THREE.Object3D[] = [];
      model.traverse((obj) => {
        if (obj.name === 'Plane' || Math.abs(obj.position.y) > 8) {
          toRemove.push(obj);
        }
      });
      for (const stray of toRemove) {
        stray.removeFromParent();
      }

      const box = new THREE.Box3();
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) box.expandByObject(obj);
      });
      const center = new THREE.Vector3();
      box.getCenter(center);
      model.position.set(-center.x, -center.y, -center.z);

      model.traverse((obj) => {
        if (!obj.visible) return;
        const keyName = obj.name.toLowerCase();
        if (['body', 'horn', 'circle', 'eye', 'mouth'].includes(keyName)) {
          parts[keyName] = {
            obj,
            scale: obj.scale.clone(),
            rot: obj.rotation.clone(),
          };
        }
      });

      assembly.add(model);

      // Attach articulated legs, shoes, and arms under the doll body
      const rig = buildArticulatedLimbs(center.x, center.z);
      assembly.add(rig.leftHip, rig.rightHip, rig.leftArm, rig.rightArm);

      // Scale assembly cleanly & shift so feet bottom sits right at local y = 0 (grounded!)
      assembly.updateMatrixWorld(true);
      const fullBox = new THREE.Box3();
      assembly.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) fullBox.expandByObject(obj);
      });
      const fullSize = new THREE.Vector3();
      fullBox.getSize(fullSize);
      const scale = 1.25 / Math.max(fullSize.y, 0.1);
      assembly.scale.setScalar(scale);

      assembly.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3();
      assembly.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) scaledBox.expandByObject(obj);
      });
      assembly.position.y = -scaledBox.min.y;

      root.add(assembly);
      scene.add(root);

      dollRoot = root;
      bodyGroup = assembly;
      limbs = rig;

      const initTarget = pickTargetSurface(0);
      dollRoot.position.set(initTarget.startX, initTarget.groundY, 0);
    });

    // Non-blocking Raycaster for hover + click moan reaction
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let isHovering = false;
    let reactTimer = 0;
    let actionIdx = 0;
    let currentAction: DollAction = 'running';
    let nextAction: DollAction = 'dancing';
    let stateTimer = 0;
    let runProgress = 0;
    let runDir = 1;
    let runStartX = 0;
    let runEndX = 0;
    let jumpProgress = 0;
    let lastStepHalf = -1;
    let lastDanceNote = -1;
    const jumpStart = new THREE.Vector3();
    const jumpEnd = new THREE.Vector3();
    let currentGroundY = 0;

    const updatePointer = (clientX: number, clientY: number) => {
      pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
      pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    };

    const hitTestDoll = (): boolean => {
      if (!dollRoot) return false;
      dollRoot.updateMatrixWorld(true);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster
        .intersectObject(dollRoot, true)
        .filter((h) => h.object.visible);
      return hits.length > 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
      const hit = hitTestDoll();
      if (hit && !isHovering) {
        dollAudio.playHoverChirp();
      }
      isHovering = hit;
    };

    const onPointerDown = (e: PointerEvent) => {
      dollAudio.unlock();
      updatePointer(e.clientX, e.clientY);
      if (hitTestDoll()) {
        dollAudio.playMoan();
        reactTimer = 0.85;
        currentAction = 'reacting';
        stateTimer = 0;
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    const clock = new THREE.Clock();

    const triggerJumpToNext = () => {
      if (!dollRoot) return;
      actionIdx++;
      const target = pickTargetSurface(actionIdx);
      jumpStart.copy(dollRoot.position);
      jumpEnd.set(target.startX, target.groundY, 0);
      currentGroundY = target.groundY;
      runStartX = target.startX;
      runEndX = target.endX;
      nextAction = target.action;
      currentAction = 'jumping';
      jumpProgress = 0;
      runProgress = 0;
      dollAudio.playJump();
    };

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      stateTimer += dt;

      if (dollRoot && bodyGroup && limbs) {
        if (currentAction === 'reacting') {
          reactTimer -= dt;
          const p = Math.max(0, reactTimer / 0.85);
          // Expressive squeak/moan reaction: squash, blush-shake, kicking legs, waving arms
          const shake = Math.sin(t * 36) * 0.22 * p;
          dollRoot.rotation.set(0, Math.sin(t * 14) * 0.35 * p, shake);
          dollRoot.scale.set(1 + 0.16 * p, 1 - 0.14 * p, 1 + 0.16 * p);
          limbs.leftArm.rotation.z = -2.4 * p;
          limbs.rightArm.rotation.z = 2.4 * p;
          limbs.leftHip.rotation.x = Math.sin(t * 28) * 0.6 * p;
          limbs.rightHip.rotation.x = -Math.sin(t * 28) * 0.6 * p;
          limbs.leftKnee.rotation.x = 0.7 * p;
          limbs.rightKnee.rotation.x = 0.7 * p;

          if (reactTimer <= 0) {
            dollRoot.scale.set(1, 1, 1);
            dollRoot.rotation.set(0, 0, 0);
            currentAction = 'dancing';
            stateTimer = 0;
          }
        } else if (currentAction === 'jumping') {
          jumpProgress += dt / 0.7;
          const p = Math.min(jumpProgress, 1);
          const arc = Math.sin(p * Math.PI) * 1.45;
          dollRoot.position.lerpVectors(jumpStart, jumpEnd, p);
          dollRoot.position.y += arc;
          dollRoot.rotation.y = p * Math.PI * 2;
          dollRoot.rotation.z = Math.sin(p * Math.PI) * 0.25;

          // Tuck knees up mid-jump
          const tuck = Math.sin(p * Math.PI);
          limbs.leftHip.rotation.x = -0.95 * tuck;
          limbs.rightHip.rotation.x = -0.95 * tuck;
          limbs.leftKnee.rotation.x = 1.45 * tuck;
          limbs.rightKnee.rotation.x = 1.45 * tuck;
          limbs.leftArm.rotation.z = -1.6 * tuck;
          limbs.rightArm.rotation.z = 1.6 * tuck;

          if (p >= 1) {
            currentAction = nextAction;
            stateTimer = 0;
            dollRoot.rotation.set(0, 0, 0);
            dollAudio.playLand();
          }
        } else if (currentAction === 'running') {
          const span = Math.max(0.6, Math.abs(runEndX - runStartX));
          runProgress += (dt * 1.65 * runDir) / span;
          if (runProgress >= 1) {
            runProgress = 1;
            runDir = -1;
          } else if (runProgress <= 0) {
            runProgress = 0;
            runDir = 1;
          }

          const x = THREE.MathUtils.lerp(runStartX, runEndX, runProgress);
          const phase = t * 13.0;
          const stride = Math.sin(phase);
          const stepHalf = Math.floor(phase / Math.PI);
          if (stepHalf !== lastStepHalf) {
            lastStepHalf = stepHalf;
            dollAudio.playFootstep();
          }

          const bounce = Math.abs(Math.cos(phase)) * 0.08;
          dollRoot.position.set(x, currentGroundY + bounce, 0);
          const facingYaw = (runEndX >= runStartX ? runDir : -runDir) > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          dollRoot.rotation.y = THREE.MathUtils.lerp(dollRoot.rotation.y, facingYaw, 1 - Math.exp(-12 * dt));
          dollRoot.rotation.x = 0.14; // Forward run lean
          dollRoot.rotation.z = 0;

          // Articulated running legs + knees + opposite arm swing
          limbs.leftHip.rotation.x = stride * 0.95;
          limbs.rightHip.rotation.x = -stride * 0.95;
          limbs.leftKnee.rotation.x = Math.max(0, -stride) * 1.2 + 0.15;
          limbs.rightKnee.rotation.x = Math.max(0, stride) * 1.2 + 0.15;
          limbs.leftArm.rotation.x = -stride * 0.85;
          limbs.rightArm.rotation.x = stride * 0.85;
          limbs.leftArm.rotation.z = -0.18;
          limbs.rightArm.rotation.z = 0.18;

          if (stateTimer > 4.6) {
            triggerJumpToNext();
          }
        } else if (currentAction === 'dancing') {
          const beat = t * 8.2;
          const noteIdx = Math.floor(beat / (Math.PI * 0.5));
          if (noteIdx !== lastDanceNote) {
            lastDanceNote = noteIdx;
            dollAudio.playDanceNote(noteIdx);
          }

          const s = Math.sin(beat);
          const c = Math.cos(beat * 0.5);
          dollRoot.position.y = currentGroundY + Math.abs(s) * 0.11;
          dollRoot.rotation.set(0, c * 0.5, s * 0.16);
          dollRoot.scale.set(1 + Math.abs(s) * 0.05, 1 - Math.abs(s) * 0.05, 1);

          // Groovy leg bounce + stepping & high arm dance pumps
          limbs.leftHip.rotation.x = Math.max(0, s) * -0.55;
          limbs.rightHip.rotation.x = Math.max(0, -s) * -0.55;
          limbs.leftKnee.rotation.x = Math.max(0, s) * 0.9;
          limbs.rightKnee.rotation.x = Math.max(0, -s) * 0.9;
          limbs.leftArm.rotation.z = -1.1 - s * 0.8;
          limbs.rightArm.rotation.z = 1.1 - s * 0.8;
          limbs.leftArm.rotation.x = c * 0.35;
          limbs.rightArm.rotation.x = -c * 0.35;

          if (stateTimer > 4.2) {
            dollRoot.scale.set(1, 1, 1);
            triggerJumpToNext();
          }
        } else if (currentAction === 'hanging') {
          const swing = Math.sin(t * 2.8);
          dollRoot.rotation.set(0, Math.sin(t * 1.4) * 0.18, swing * 0.24);
          limbs.leftHip.rotation.x = 0.25 + swing * 0.35;
          limbs.rightHip.rotation.x = 0.25 - swing * 0.35;
          limbs.leftKnee.rotation.x = 0.45;
          limbs.rightKnee.rotation.x = 0.45;
          limbs.leftArm.rotation.z = -2.4;
          limbs.rightArm.rotation.z = 2.4;

          if (stateTimer > 3.8) {
            triggerJumpToNext();
          }
        } else if (currentAction === 'bouncing') {
          const hop = Math.abs(Math.sin(t * 5.0));
          dollRoot.position.y = currentGroundY + hop * 0.22;
          dollRoot.rotation.set(0, Math.sin(t * 2) * 0.3, 0);
          limbs.leftHip.rotation.x = -hop * 0.35;
          limbs.rightHip.rotation.x = -hop * 0.35;
          limbs.leftKnee.rotation.x = hop * 0.65;
          limbs.rightKnee.rotation.x = hop * 0.65;
          limbs.leftArm.rotation.z = -0.3 - hop * 0.9;
          limbs.rightArm.rotation.z = 0.3 + hop * 0.9;

          if (stateTimer > 3.8) {
            triggerJumpToNext();
          }
        }

        // Hover wiggle + sub-mesh life (blink, horn wiggle, mouth bounce)
        if (isHovering && currentAction !== 'reacting') {
          dollRoot.scale.setScalar(1.08);
        }

        const blinkCycle = t % 3.4;
        const blinkScale = blinkCycle > 3.25 ? 0.15 : 1;
        if (parts.eye) {
          parts.eye.obj.scale.set(
            parts.eye.scale.x,
            parts.eye.scale.y,
            parts.eye.scale.z * blinkScale
          );
        }
        if (parts.horn) {
          parts.horn.obj.rotation.z = parts.horn.rot.z + Math.sin(t * 6.0) * 0.18;
        }
        if (parts.mouth) {
          const mouthOpen = currentAction === 'reacting' ? 2.1 : 1 + Math.abs(Math.sin(t * 6.0)) * 0.35;
          parts.mouth.obj.scale.set(
            parts.mouth.scale.x,
            parts.mouth.scale.y,
            parts.mouth.scale.z * mouthOpen
          );
        }
      }

      renderer.render(scene, camera);
    };

    animate();
    window.addEventListener('resize', updateSize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      renderer.dispose();
    };
  }, [mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 45,
      }}
    />
  );
}

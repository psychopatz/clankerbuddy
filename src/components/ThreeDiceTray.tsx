import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { playDiceBounceSound } from '../services/audio/sfx';
import {
  createDiceSimulation,
  stepDiceSimulation,
  type DieBody,
  type DiceSimState,
} from '../services/rpg/dicePhysics';
import type { DiceSweetSpot, DiceThrowVector } from '../types/rpg';

export const TRAY_W = 640;
export const TRAY_H = 360;
const WORLD_SCALE = 40; // 640x360 -> 16 x 9 Three.js units
const WORLD_W = TRAY_W / WORLD_SCALE;
const WORLD_H = TRAY_H / WORLD_SCALE;

export interface DiceTrayPlaybackSpec {
  id: string;
  sides: number;
  diceCount: number;
  targetFaces?: number[];
  seed: number;
  sweetSpot: DiceSweetSpot;
  throwVector: DiceThrowVector;
  accentColor?: string;
  highlightCrit?: boolean;
}

export interface ThreeDiceTrayProps {
  mode: 'aim' | 'playback';
  sides: number;
  diceCount: number;
  sweetSpot: DiceSweetSpot;
  accentColor?: string;
  soundEnabled?: boolean;
  idleHint?: string;
  playback?: DiceTrayPlaybackSpec | null;
  onThrow?: (vector: DiceThrowVector) => void;
  onSettled?: (result: { faces: number[]; precisionHit: boolean }) => void;
  className?: string;
}

const PIP_COORDS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.26, 0.26],
    [0.5, 0.5],
    [0.74, 0.74],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.5, 0.5],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  6: [
    [0.28, 0.23],
    [0.72, 0.23],
    [0.28, 0.5],
    [0.72, 0.5],
    [0.28, 0.77],
    [0.72, 0.77],
  ],
};

function createD6FaceTextures(face: number, gold: boolean): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;

  // Diffuse map
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Outer beveled edge frame
  ctx.fillStyle = gold ? '#b45309' : '#c8c1b4';
  ctx.fillRect(0, 0, size, size);

  // Warm resin face pad with subtle radial sheen
  const grad = ctx.createRadialGradient(size * 0.38, size * 0.35, 12, size * 0.5, size * 0.5, size * 0.65);
  if (gold) {
    grad.addColorStop(0, '#fffbeb');
    grad.addColorStop(0.55, '#fcd34d');
    grad.addColorStop(1, '#d97706');
  } else {
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.65, '#f4efe6');
    grad.addColorStop(1, '#dfd8cb');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 10, size - 20, size - 20, 26);
  ctx.fill();

  // Subtle recessed rim highlight
  ctx.strokeStyle = gold ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(14, 14, size - 28, size - 28, 22);
  ctx.stroke();

  // Bump map (white = raised face, dark = recessed pips & beveled rim)
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#ffffff';
  bctx.beginPath();
  bctx.roundRect(12, 12, size - 24, size - 24, 24);
  bctx.fill();

  const pips = PIP_COORDS[face] || PIP_COORDS[1];
  const pipR = face === 1 ? 28 : 21;

  for (const [nx, ny] of pips) {
    const px = nx * size;
    const py = ny * size;

    // Subtle dark recess halo
    const pit = ctx.createRadialGradient(px - 3, py - 3, 2, px, py, pipR + 3);
    if (face === 1 && !gold) {
      pit.addColorStop(0, '#ef4444');
      pit.addColorStop(0.75, '#b91c1c');
      pit.addColorStop(1, '#7f1d1d');
    } else if (gold) {
      pit.addColorStop(0, '#78350f');
      pit.addColorStop(0.8, '#451a03');
      pit.addColorStop(1, '#290f02');
    } else {
      pit.addColorStop(0, '#27272a');
      pit.addColorStop(0.78, '#18181b');
      pit.addColorStop(1, '#09090b');
    }
    ctx.fillStyle = pit;
    ctx.beginPath();
    ctx.arc(px, py, pipR, 0, Math.PI * 2);
    ctx.fill();

    // Specular catchlight inside recessed pip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.arc(px + pipR * 0.26, py + pipR * 0.28, pipR * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Bump pit
    const bpit = bctx.createRadialGradient(px, py, 2, px, py, pipR + 4);
    bpit.addColorStop(0, '#101010');
    bpit.addColorStop(0.75, '#404040');
    bpit.addColorStop(1, '#ffffff');
    bctx.fillStyle = bpit;
    bctx.beginPath();
    bctx.arc(px, py, pipR + 3, 0, Math.PI * 2);
    bctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);
  return { map, bumpMap };
}

function createNumberBadgeTexture(num: number, gold: boolean): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = gold ? 'rgba(251, 191, 36, 0.95)' : 'rgba(9, 9, 11, 0.82)';
  ctx.strokeStyle = gold ? '#fef3c7' : 'rgba(251, 191, 36, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = gold ? '#451a03' : '#fafafa';
  ctx.font = '800 50px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), size / 2, size / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFeltTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 288;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 24, w * 0.5, h * 0.5, w * 0.62);
  grad.addColorStop(0, '#184438');
  grad.addColorStop(0.62, '#0f2c24');
  grad.addColorStop(1, '#081a15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven baize grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 2400; i += 1) {
    const x = (i * 197) % w;
    const y = (i * 113 + Math.floor(i / 25) * 7) % h;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Subtle tabletop compass ring
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, h * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DieVisual {
  group: THREE.Group;
  mesh: THREE.Mesh;
  badge?: THREE.Sprite;
  lastBadgeNum?: number;
  lastGold?: boolean;
}

function simToWorldX(x: number): number {
  return (x - TRAY_W / 2) / WORLD_SCALE;
}

function simToWorldY(y: number): number {
  return -(y - TRAY_H / 2) / WORLD_SCALE;
}

export default function ThreeDiceTray({
  mode,
  sides,
  diceCount,
  sweetSpot,
  accentColor = '#f59e0b',
  soundEnabled = true,
  idleHint = 'Grab & flick anywhere on the felt — land in the Sweet Spot for +1 Precision!',
  playback = null,
  onThrow,
  onSettled,
  className = '',
}: ThreeDiceTrayProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onThrowRef = useRef(onThrow);
  onThrowRef.current = onThrow;
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  // Mutable interactive drag state read directly inside the 60fps Three.js loop
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
  } | null>(null);

  const [dragPower, setDragPower] = useState<number>(0);
  const [precisionLit, setPrecisionLit] = useState<boolean>(false);

  // Sync Three.js scene lifecycle cleanly per tray configuration / playback
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    setPrecisionLit(false);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c0a09);

    // Real 3D angled tabletop camera so dice thickness, elevation arcs & shadows pop!
    const camera = new THREE.PerspectiveCamera(35, WORLD_W / WORLD_H, 0.1, 80);
    camera.position.set(0, -3.5, 16.0);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, -0.15, 0);

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(180, Math.floor(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    updateSize();
    const resizeObs = new ResizeObserver(updateSize);
    resizeObs.observe(container);

    // 3-Point Tabletop Lighting
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x0b261e, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7e6, 2.0);
    keyLight.position.set(-4.5, -3.5, 14.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 32;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xf59e0b, 14, 30);
    rimLight.position.set(6.5, 4.5, 8.5);
    scene.add(rimLight);

    // Track disposable GPU resources
    const disposables: { dispose: () => void }[] = [];

    // 1. Felt Surface
    const feltTex = createFeltTexture();
    disposables.push(feltTex);
    const feltGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_H);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    disposables.push(feltGeo, feltMat);
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.receiveShadow = true;
    scene.add(feltMesh);

    // 2. Walnut Wooden Rails + Brass Inlay Frame
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x2b1b12,
      roughness: 0.55,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.35,
      metalness: 0.72,
    });
    disposables.push(railMat, brassMat);

    const railThick = 0.48;
    const railHeight = 0.85;
    const topBotGeo = new THREE.BoxGeometry(WORLD_W + railThick, railThick, railHeight);
    const leftRightGeo = new THREE.BoxGeometry(railThick, WORLD_H, railHeight);
    disposables.push(topBotGeo, leftRightGeo);

    const topRail = new THREE.Mesh(topBotGeo, railMat);
    topRail.position.set(0, WORLD_H / 2 - railThick / 2, railHeight / 2);
    topRail.receiveShadow = true;
    topRail.castShadow = true;
    scene.add(topRail);

    const botRail = new THREE.Mesh(topBotGeo, railMat);
    botRail.position.set(0, -WORLD_H / 2 + railThick / 2, railHeight / 2);
    botRail.receiveShadow = true;
    botRail.castShadow = true;
    scene.add(botRail);

    const leftRail = new THREE.Mesh(leftRightGeo, railMat);
    leftRail.position.set(-WORLD_W / 2 + railThick / 2, 0, railHeight / 2);
    leftRail.receiveShadow = true;
    leftRail.castShadow = true;
    scene.add(leftRail);

    const rightRail = new THREE.Mesh(leftRightGeo, railMat);
    rightRail.position.set(WORLD_W / 2 - railThick / 2, 0, railHeight / 2);
    rightRail.receiveShadow = true;
    rightRail.castShadow = true;
    scene.add(rightRail);

    // Thin brass inner accent border on felt
    const trimPts = [
      new THREE.Vector3(-WORLD_W / 2 + 0.52, -WORLD_H / 2 + 0.52, 0.02),
      new THREE.Vector3(WORLD_W / 2 - 0.52, -WORLD_H / 2 + 0.52, 0.02),
      new THREE.Vector3(WORLD_W / 2 - 0.52, WORLD_H / 2 - 0.52, 0.02),
      new THREE.Vector3(-WORLD_W / 2 + 0.52, WORLD_H / 2 - 0.52, 0.02),
      new THREE.Vector3(-WORLD_W / 2 + 0.52, -WORLD_H / 2 + 0.52, 0.02),
    ];
    const trimGeo = new THREE.BufferGeometry().setFromPoints(trimPts);
    const trimMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.45 });
    disposables.push(trimGeo, trimMat);
    scene.add(new THREE.Line(trimGeo, trimMat));

    // 3. Dynamic Sweet-Spot Target Ring (+1 Precision Toss)
    const activeSpot = playback?.sweetSpot ?? sweetSpot;
    const spotX = simToWorldX(activeSpot.x * TRAY_W);
    const spotY = simToWorldY(activeSpot.y * TRAY_H);
    const spotR = (activeSpot.radius * TRAY_H) / WORLD_SCALE;

    const spotGroup = new THREE.Group();
    spotGroup.position.set(spotX, spotY, 0.025);

    const ringGeo = new THREE.RingGeometry(spotR - 0.07, spotR, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const fillGeo = new THREE.CircleGeometry(spotR - 0.07, 48);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
    });
    const dotGeo = new THREE.CircleGeometry(0.11, 20);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.7 });
    disposables.push(ringGeo, ringMat, fillGeo, fillMat, dotGeo, dotMat);

    spotGroup.add(new THREE.Mesh(fillGeo, fillMat));
    spotGroup.add(new THREE.Mesh(ringGeo, ringMat));
    spotGroup.add(new THREE.Mesh(dotGeo, dotMat));
    scene.add(spotGroup);

    // 4. 3D Aiming Arrow Group (visible while grabbing & flicking in aim mode)
    const aimGroup = new THREE.Group();
    aimGroup.visible = false;
    const shaftGeo = new THREE.BoxGeometry(1, 0.14, 0.05);
    const shaftMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 });
    const headGeo = new THREE.ConeGeometry(0.28, 0.58, 12);
    headGeo.rotateZ(-Math.PI / 2);
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
    disposables.push(shaftGeo, shaftMat, headGeo, headMat);
    const aimShaft = new THREE.Mesh(shaftGeo, shaftMat);
    const aimHead = new THREE.Mesh(headGeo, headMat);
    aimGroup.add(aimShaft, aimHead);
    scene.add(aimGroup);

    // 5. Build 3D Dice Meshes matching exact physics count & sides
    const effectiveSides = playback?.sides ?? sides;
    const effectiveCount = Math.max(1, Math.min(6, playback?.diceCount ?? diceCount));
    const highlightCrit = Boolean(playback?.highlightCrit);

    // Prebuild d6 ivory + gold material sets (material indices: +X=3, -X=4, +Y=2, -Y=5, +Z=1, -Z=6)
    const d6FaceOrder = [3, 4, 2, 5, 1, 6];
    let ivoryD6Mats: THREE.MeshStandardMaterial[] | null = null;
    let goldD6Mats: THREE.MeshStandardMaterial[] | null = null;

    if (effectiveSides === 6) {
      ivoryD6Mats = d6FaceOrder.map((face) => {
        const { map, bumpMap } = createD6FaceTextures(face, false);
        const mat = new THREE.MeshStandardMaterial({
          map,
          bumpMap,
          bumpScale: 0.06,
          roughness: 0.24,
          metalness: 0.06,
        });
        disposables.push(map, bumpMap, mat);
        return mat;
      });
      goldD6Mats = d6FaceOrder.map((face) => {
        const { map, bumpMap } = createD6FaceTextures(face, true);
        const mat = new THREE.MeshStandardMaterial({
          map,
          bumpMap,
          bumpScale: 0.06,
          roughness: 0.22,
          metalness: 0.55,
        });
        disposables.push(map, bumpMap, mat);
        return mat;
      });
    }

    const radiusFactor =
      effectiveCount === 1
        ? 0.125
        : effectiveCount === 2
          ? 0.105
          : effectiveCount <= 4
            ? 0.092
            : 0.08;
    const dieWorldRadius = (Math.min(TRAY_W, TRAY_H) * radiusFactor) / WORLD_SCALE;

    const polyMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.28,
      metalness: 0.45,
      flatShading: true,
    });
    const polyGoldMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.22,
      metalness: 0.65,
      flatShading: true,
    });
    const polyEdgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(playback?.accentColor || accentColor),
      transparent: true,
      opacity: 0.85,
    });
    disposables.push(polyMat, polyGoldMat, polyEdgeMat);

    const diceVisuals: DieVisual[] = [];
    for (let i = 0; i < effectiveCount; i += 1) {
      const group = new THREE.Group();
      let mesh: THREE.Mesh;
      let badge: THREE.Sprite | undefined;

      if (effectiveSides === 6 && ivoryD6Mats) {
        const cubeSize = dieWorldRadius * 1.88;
        const geo = new THREE.BoxGeometry(cubeSize, cubeSize, cubeSize);
        disposables.push(geo);
        mesh = new THREE.Mesh(geo, ivoryD6Mats);
        mesh.rotation.order = 'ZYX';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      } else {
        const polyGeo =
          effectiveSides === 20
            ? new THREE.IcosahedronGeometry(dieWorldRadius * 1.15, 0)
            : effectiveSides === 12
              ? new THREE.DodecahedronGeometry(dieWorldRadius * 1.15, 0)
              : new THREE.OctahedronGeometry(dieWorldRadius * 1.18, 0);
        const edgesGeo = new THREE.EdgesGeometry(polyGeo);
        disposables.push(polyGeo, edgesGeo);
        mesh = new THREE.Mesh(polyGeo, polyMat);
        mesh.rotation.order = 'ZYX';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const wire = new THREE.LineSegments(edgesGeo, polyEdgeMat);
        mesh.add(wire);
        group.add(mesh);

        const badgeTex = createNumberBadgeTexture(effectiveSides, false);
        const spriteMat = new THREE.SpriteMaterial({ map: badgeTex, depthTest: false });
        disposables.push(badgeTex, spriteMat);
        badge = new THREE.Sprite(spriteMat);
        badge.scale.set(dieWorldRadius * 1.35, dieWorldRadius * 1.35, 1);
        badge.position.set(0, 0, dieWorldRadius * 1.35);
        group.add(badge);
      }

      scene.add(group);
      diceVisuals.push({ group, mesh, badge });
    }

    // Create physics simulation if in playback mode
    const sim: DiceSimState | null =
      mode === 'playback' && playback
        ? createDiceSimulation({
            width: TRAY_W,
            height: TRAY_H,
            sides: playback.sides,
            diceCount: playback.diceCount,
            targetFaces: playback.targetFaces,
            seed: playback.seed,
            sweetSpot: playback.sweetSpot,
            throwVector: playback.throwVector,
          })
        : null;

    let rafId = 0;
    let lastTs = performance.now();
    let lastSoundAt = 0;
    let settledNotified = false;

    const applyDieTransform = (vis: DieVisual, die: DieBody, useGold: boolean) => {
      const halfZ = die.sides === 6 ? dieWorldRadius * 0.94 : dieWorldRadius * 1.12;
      vis.group.position.set(
        simToWorldX(die.x),
        simToWorldY(die.y),
        die.z / WORLD_SCALE + halfZ
      );
      vis.mesh.rotation.set(die.rx, die.ry, die.rz, 'ZYX');

      if (die.sides === 6 && goldD6Mats && ivoryD6Mats && vis.lastGold !== useGold) {
        vis.mesh.material = useGold ? goldD6Mats : ivoryD6Mats;
        vis.lastGold = useGold;
      } else if (die.sides !== 6) {
        if (vis.lastGold !== useGold) {
          vis.mesh.material = useGold ? polyGoldMat : polyMat;
          vis.lastGold = useGold;
        }
        if (vis.badge && (vis.lastBadgeNum !== die.displayFace || vis.lastGold !== useGold)) {
          const oldMap = (vis.badge.material as THREE.SpriteMaterial).map;
          const nextMap = createNumberBadgeTexture(die.displayFace, useGold);
          (vis.badge.material as THREE.SpriteMaterial).map = nextMap;
          (vis.badge.material as THREE.SpriteMaterial).needsUpdate = true;
          oldMap?.dispose();
          disposables.push(nextMap);
          vis.lastBadgeNum = die.displayFace;
        }
      }
    };

    const animate = (ts: number) => {
      const dtSec = Math.min(0.032, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;

      // Subtle pulse on Sweet-Spot ring
      const pulse = 1 + Math.sin(ts * 0.004) * 0.03;
      spotGroup.scale.set(pulse, pulse, 1);

      if (mode === 'aim') {
        const d = dragRef.current;
        const baseX = d ? d.curX : TRAY_W * 0.24;
        const baseY = d ? d.curY : TRAY_H * 0.56;
        const cols = effectiveCount <= 2 ? effectiveCount : Math.ceil(effectiveCount / 2);
        const spacing = (dieWorldRadius * WORLD_SCALE) * 2.3;

        for (let i = 0; i < diceVisuals.length; i += 1) {
          const row = Math.floor(i / cols);
          const col = i % cols;
          const ox = (col - (cols - 1) / 2) * spacing;
          const oy = (row - (Math.ceil(effectiveCount / cols) - 1) / 2) * spacing;

          const lift = d ? 56 : 8 + Math.sin(ts * 0.003 + i * 1.1) * 4;
          const t = ts * 0.0014;
          const mockDie: DieBody = {
            id: i,
            x: Math.max(48, Math.min(TRAY_W - 48, baseX + ox)),
            y: Math.max(48, Math.min(TRAY_H - 48, baseY + oy)),
            z: lift,
            vx: 0,
            vy: 0,
            vz: 0,
            // Smooth continuous gentle 3D hover rotation so players see real 3D dice immediately!
            rx: d ? t * 2.4 + i : 0.45 + Math.sin(t + i) * 0.35,
            ry: d ? t * 2.1 - i : -0.45 + Math.cos(t * 0.8 + i) * 0.35,
            rz: t * 0.6 + i * 0.5,
            wx: 0,
            wy: 0,
            wz: 0,
            angle: 0,
            omega: 0,
            radius: dieWorldRadius * WORLD_SCALE,
            sides: effectiveSides,
            bounces: 0,
            travelDist: 0,
            displayFace: effectiveSides,
            settled: false,
            lastTumbleAt: 0,
          };
          applyDieTransform(diceVisuals[i], mockDie, false);
        }

        // Update 3D aim arrow while dragging
        if (d && d.active) {
          const dx = d.curX - d.startX;
          const dy = d.curY - d.startY;
          const dist = Math.hypot(dx, dy);
          if (dist > 8) {
            const originX = simToWorldX(d.curX);
            const originY = simToWorldY(d.curY);
            const worldDx = dx / WORLD_SCALE;
            const worldDy = -dy / WORLD_SCALE;
            const len = Math.min(5.2, Math.max(0.8, Math.hypot(worldDx, worldDy) * 1.1));
            const ang = Math.atan2(worldDy, worldDx);

            aimGroup.visible = true;
            aimGroup.position.set(originX, originY, 0.35);
            aimGroup.rotation.set(0, 0, ang);
            aimShaft.scale.set(len, 1, 1);
            aimShaft.position.set(len / 2, 0, 0);
            aimHead.position.set(len + 0.22, 0, 0);
          } else {
            aimGroup.visible = false;
          }
        } else {
          aimGroup.visible = false;
        }
      } else if (sim && playback) {
        aimGroup.visible = false;
        const step = stepDiceSimulation(sim, dtSec, playback.seed);

        if (step.impacts > 0 && ts - lastSoundAt > 48) {
          lastSoundAt = ts;
          playDiceBounceSound(Math.min(1, 0.42 + step.impacts * 0.25), soundEnabled);
        }

        const useGold = highlightCrit && sim.settled;
        for (let i = 0; i < sim.dice.length && i < diceVisuals.length; i += 1) {
          applyDieTransform(diceVisuals[i], sim.dice[i], useGold);
        }

        if (sim.settled && sim.precisionHit) {
          ringMat.color.setHex(0x34d399);
          ringMat.opacity = 0.95;
          fillMat.color.setHex(0x34d399);
          fillMat.opacity = 0.26;
        }

        if (step.justSettled && !settledNotified) {
          settledNotified = true;
          setPrecisionLit(sim.precisionHit);
          onSettledRef.current?.({
            faces: sim.dice.map((d) => d.displayFace),
            precisionHit: sim.precisionHit,
          });
        }
      }

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [mode, sides, diceCount, sweetSpot, accentColor, soundEnabled, playback]);

  const getTrayPos = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * TRAY_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * TRAY_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'aim' || !onThrowRef.current) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
    const pos = getTrayPos(e);
    dragRef.current = {
      active: true,
      startX: pos.x,
      startY: pos.y,
      curX: pos.x,
      curY: pos.y,
      lastX: pos.x,
      lastY: pos.y,
      lastTime: performance.now(),
      vx: 0,
      vy: 0,
    };
    setDragPower(5);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || !d.active || mode !== 'aim') return;
    const pos = getTrayPos(e);
    const now = performance.now();
    const dt = Math.max(0.008, (now - d.lastTime) / 1000);
    const instVx = (pos.x - d.lastX) / dt;
    const instVy = (pos.y - d.lastY) / dt;
    d.vx = d.vx * 0.42 + instVx * 0.58;
    d.vy = d.vy * 0.42 + instVy * 0.58;
    d.lastX = pos.x;
    d.lastY = pos.y;
    d.curX = pos.x;
    d.curY = pos.y;
    d.lastTime = now;

    const pwr = Math.min(
      100,
      Math.max(8, Math.round((Math.hypot(pos.x - d.startX, pos.y - d.startY) / 190) * 100))
    );
    setDragPower(pwr);
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    if (!d || !d.active || mode !== 'aim' || !onThrowRef.current) return;
    dragRef.current = null;
    setDragPower(0);

    const dx = d.curX - d.startX;
    const dy = d.curY - d.startY;
    const normVx = (d.vx * 0.55 + dx * 3.8) / TRAY_W;
    const normVy = (d.vy * 0.55 + dy * 3.8) / TRAY_H;
    const mag = Math.hypot(normVx, normVy);

    // Even a quick tap/click throws toward the Sweet Spot with lively tabletop physics!
    const vector: DiceThrowVector =
      mag > 0.22
        ? {
            startX: Math.max(0.1, Math.min(0.9, d.curX / TRAY_W)),
            startY: Math.max(0.12, Math.min(0.88, d.curY / TRAY_H)),
            vx: Math.max(-2.8, Math.min(2.8, normVx)),
            vy: Math.max(-2.8, Math.min(2.8, normVy)),
            spin: (normVx >= 0 ? 1 : -1) * Math.min(28, 10 + mag * 7),
          }
        : {
            startX: 0.2,
            startY: 0.62,
            vx: (sweetSpot.x - 0.2) * 3.2 + (Math.random() - 0.5) * 0.4,
            vy: (sweetSpot.y - 0.62) * 3.2 + (Math.random() - 0.5) * 0.4,
            spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 6),
          };

    onThrowRef.current(vector);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative aspect-[16/9] w-full select-none overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950 shadow-inner touch-none ${
        mode === 'aim' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
      } ${className}`}
    >
      <div ref={hostRef} className="h-full w-full" />

      {/* Crisp HTML HUD overlays on top of WebGL */}
      {mode === 'aim' && dragPower > 0 && (
        <div className="pointer-events-none absolute top-3 right-3 rounded-lg border border-amber-400/60 bg-zinc-950/90 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-300 shadow-lg">
          Throw Power: {dragPower}%
        </div>
      )}

      {mode === 'playback' && precisionLit && (
        <div className="cb-animate-card pointer-events-none absolute top-3 right-3 rounded-lg border border-emerald-400/70 bg-emerald-950/90 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-300 shadow-lg">
          +1 PRECISION TOSS!
        </div>
      )}

      {mode === 'aim' && dragPower === 0 && (
        <div className="pointer-events-none absolute inset-x-3 bottom-2.5 text-center">
          <span className="inline-block rounded-full bg-zinc-950/75 px-3 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur-xs">
            {idleHint}
          </span>
        </div>
      )}
    </div>
  );
}

import * as THREE from 'three';
import { AudioEngine } from './AudioEngine';
import {
  buildAnchorPiton,
  buildBoulder,
  buildClimber,
  buildCloud,
  buildGoat,
  buildHelicopter,
  buildOutcropLedge,
  buildPineTree,
  buildSurvivor,
  disposeObject3D,
  type ClimberRig,
  type GoatRig,
  type HelicopterRig,
  type SurvivorRig,
} from './ModelBuilders';
import {
  PHYSICS_CONSTANTS,
  applyAerodynamicDrag,
  checkBoundsDeath,
  checkHelipadVictory,
  evaluateFallDamage,
  getCliffHalfWidth,
  getCliffNormal,
  getCliffSurfaceZ,
  resolveCliffCollision,
  solveRopeConstraint,
} from './physics';
import {
  STAGES,
  type AnchorKind,
  type BoulderWarning,
  type DeathCategory,
  type FloatingCallout,
  type GameMode,
  type GamePhase,
  type HudSnapshot,
  type StageConfig,
  type SurvivorMarker,
} from './types';

interface AnchorNode {
  id: number;
  kind: AnchorKind;
  pos: THREE.Vector3;
  radius: number;
  group: THREE.Group;
  pickMesh: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  broken: boolean;
  crumbleTimer: number;
  shaking: boolean;
  origX: number;
}

interface SurvivorNode {
  id: number;
  pos: THREE.Vector3;
  rig: SurvivorRig;
  ledge: THREE.Group;
  rescued: boolean;
  role: string;
  waveOffset: number;
}

interface GoatNode {
  id: number;
  pos: THREE.Vector3;
  minX: number;
  maxX: number;
  dir: number;
  speed: number;
  rig: GoatRig;
  ledge: THREE.Group;
  hitCooldown: number;
  hopPhase: number;
  facingAngle: number;
  telegraph: number;
}

interface BoulderNode {
  id: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  mesh: THREE.Mesh;
  warningDecal: THREE.Mesh;
  warningTime: number;
  dustTimer: number;
  active: boolean;
}

interface CliffChunk {
  group: THREE.Group;
  topY: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  life: number;
  gravity: number;
}

interface WorldCallout {
  id: number;
  pos: THREE.Vector3;
  text: string;
  color: string;
  age: number;
  duration: number;
}

const SURVIVOR_ROLES = ['HIKER', 'SCIENTIST', 'EXPLORER', 'CHEF', 'ROYAL'];
const SURVIVOR_COLORS = [0xffa629, 0x2ec4b6, 0x9b5de5, 0xff5ca8, 0x52d14b];
const BEST_KEY = 'hang_line_rescue_best_v1';
const ROPE_SEGMENTS = 10;
const SNOW_COUNT = 260;

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private onHud: (s: HudSnapshot) => void;
  private audio = new AudioEngine();

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private skyMesh!: THREE.Mesh;
  private distantRidgesGroup = new THREE.Group();
  private worldGroup = new THREE.Group();
  private backdropGroup = new THREE.Group();

  // Dynamic lights
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  // Snow motes across depth layers
  private snowPoints: THREE.Points | null = null;
  private snowPositions: Float32Array = new Float32Array(0);
  private snowSpeeds: Float32Array = new Float32Array(0);

  // Player & grapple visuals
  private climber: ClimberRig;
  private ropeGroup = new THREE.Group();
  private ropeSegments: THREE.Mesh[] = [];
  private ropeMat: THREE.MeshStandardMaterial;
  private hookMesh: THREE.Mesh;
  private aimReticle = new THREE.Group();
  private aimReticleOuter: THREE.Mesh;
  private aimReticleInner: THREE.Mesh;

  private heli: HelicopterRig | null = null;
  private clouds: THREE.Group[] = [];

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private contextLost = false;

  private phase: GamePhase = 'title';
  private mode: GameMode = 'stage';
  private stageIndex = 0;
  private stageCfg: StageConfig = STAGES[0];
  private deathReason = '';
  private deathCategory: DeathCategory = null;

  // Physics & health state (full 3D!)
  private pos = new THREE.Vector3(0, 4.5, 2.2);
  private vel = new THREE.Vector3(0, 0, 0);
  private maxReachedY = 4.5;
  private maxSpeed = 0;
  private boostCharge = 1.0;
  private jetFlash = 0;
  private hp: number = PHYSICS_CONSTANTS.MAX_HP;
  private maxHp: number = PHYSICS_CONSTANTS.MAX_HP;
  private invulnTimer = 0;
  private hurtFlash = 0;
  private stunTimer = 0;
  private grappleCooldown = 0;
  private ropeTension = 0;
  private dangerEdge = false;
  private boundsWarning: string | null = null;
  private landingSquash = 0;
  private cameraShake = 0;
  private cameraYaw = 0;

  // Grapple state
  private attachedAnchor: AnchorNode | null = null;
  private ropeLength = 0;
  private missLineTimer = 0;
  private missTarget = new THREE.Vector3();
  private pointerDown = false;
  private pointerNdc = new THREE.Vector2(0, 0);
  private keys = new Set<string>();

  // Entities
  private nextId = 1;
  private cliffChunks: CliffChunk[] = [];
  private anchors: AnchorNode[] = [];
  private survivors: SurvivorNode[] = [];
  private goats: GoatNode[] = [];
  private boulders: BoulderNode[] = [];
  private particles: Particle[] = [];
  private callouts: WorldCallout[] = [];
  private endlessTopY = 0;
  private boulderTimer = 2.6;

  // Score & UI
  private score = 0;
  private bestScore = 0;
  private rescued = 0;
  private totalSurvivors = 0;
  private combo = 0;
  private comboTimer = 0;
  private banner: string | null = null;
  private bannerTimer = 0;

  // Shared reusable geometries
  private particleGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
  private warningDecalGeo = new THREE.RingGeometry(0.85, 1.35, 20);
  private sharedGeos = new Set<THREE.BufferGeometry>([this.particleGeo, this.warningDecalGeo]);
  private ropeUnitGeo = new THREE.CylinderGeometry(0.095, 0.095, 1.0, 6);
  private raycaster = new THREE.Raycaster();
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpVecC = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private upAxis = new THREE.Vector3(0, 1, 0);
  private ropeColorBase = new THREE.Color(0xffb703);
  private ropeColorDanger = new THREE.Color(0xff3b30);

  constructor(canvas: HTMLCanvasElement, onHud: (s: HudSnapshot) => void) {
    this.canvas = canvas;
    this.onHud = onHud;

    try {
      this.bestScore = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
    } catch {
      this.bestScore = 0;
    }

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.5, 480);
    this.camera.position.set(5, 12, 24);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.add(this.backdropGroup);
    this.backdropGroup.add(this.distantRidgesGroup);
    this.scene.add(this.worldGroup);

    // Stage-driven alpine lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xbfe7ff, 0x465d4f, 1.05);
    this.scene.add(this.hemiLight);

    // Raking 3/4 side directional sun with crisp tracking shadow frustum
    this.sunLight = new THREE.DirectionalLight(0xffe8c2, 2.05);
    this.sunLight.position.set(34, 24, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 160;
    this.sunLight.shadow.camera.left = -30;
    this.sunLight.shadow.camera.right = 30;
    this.sunLight.shadow.camera.top = 36;
    this.sunLight.shadow.camera.bottom = -36;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7cc8ff, 0.72);
    this.rimLight.position.set(-28, 16, -22);
    this.scene.add(this.rimLight);

    // Climber rig
    this.climber = buildClimber();
    this.scene.add(this.climber.root);

    // Thick dynamic 3D braided climbing rope (segmented cylinder chain)
    this.ropeMat = new THREE.MeshStandardMaterial({
      color: 0xffb703,
      roughness: 0.52,
      metalness: 0.12,
      emissive: 0x3b2200,
      emissiveIntensity: 0.25,
      flatShading: true,
    });
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const seg = new THREE.Mesh(this.ropeUnitGeo, this.ropeMat);
      seg.castShadow = true;
      this.ropeGroup.add(seg);
      this.ropeSegments.push(seg);
    }
    this.ropeGroup.visible = false;
    this.scene.add(this.ropeGroup);

    // 3D grapple hook head
    this.hookMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.68, 6),
      new THREE.MeshStandardMaterial({
        color: 0xffd02a,
        metalness: 0.65,
        roughness: 0.3,
        flatShading: true,
      }),
    );
    this.hookMesh.rotation.x = -Math.PI / 2;
    this.hookMesh.castShadow = true;
    this.hookMesh.visible = false;
    this.scene.add(this.hookMesh);

    // 3D anchor-locked target reticle (gold = solid, pulsing cyan = crumble)
    this.aimReticleOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.08, 6, 4),
      new THREE.MeshBasicMaterial({
        color: 0xffc83b,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      }),
    );
    this.aimReticleInner = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.26, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        wireframe: true,
        depthTest: false,
      }),
    );
    this.aimReticle.add(this.aimReticleOuter, this.aimReticleInner);
    this.aimReticle.visible = false;
    this.scene.add(this.aimReticle);

    this.initSnowField();
    this.buildSkyAndMountains(this.stageCfg);
    this.buildLevel();
    this.bindEvents();

    this.lastTime = performance.now();
    this.emitHud();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    disposeObject3D(this.worldGroup);
    disposeObject3D(this.backdropGroup);
    disposeObject3D(this.climber.root);
    disposeObject3D(this.ropeGroup);
    disposeObject3D(this.hookMesh);
    disposeObject3D(this.aimReticle);
    if (this.snowPoints) disposeObject3D(this.snowPoints);
    this.particleGeo.dispose();
    this.warningDecalGeo.dispose();
    this.renderer.dispose();
  }

  public selectStage(index: number): void {
    this.stageIndex = Math.max(0, Math.min(STAGES.length - 1, index));
    this.mode = 'stage';
    this.stageCfg = STAGES[this.stageIndex];
    this.buildSkyAndMountains(this.stageCfg);
    this.buildLevel();
    this.emitHud();
  }

  public startGame(mode: GameMode, stageIdx = this.stageIndex): void {
    this.audio.unlock();
    this.audio.setPaused(false);
    this.mode = mode;
    this.stageIndex = Math.max(0, Math.min(STAGES.length - 1, stageIdx));
    this.stageCfg = STAGES[this.stageIndex];

    this.buildSkyAndMountains(this.stageCfg);
    this.buildLevel();

    this.phase = 'playing';
    this.deathReason = '';
    this.deathCategory = null;
    this.score = 0;
    this.rescued = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.boostCharge = 1.0;
    this.jetFlash = 0;
    this.hp = PHYSICS_CONSTANTS.MAX_HP;
    this.maxHp = PHYSICS_CONSTANTS.MAX_HP;
    this.invulnTimer = 0;
    this.hurtFlash = 0;
    this.stunTimer = 0;
    this.grappleCooldown = 0;
    this.ropeTension = 0;
    this.dangerEdge = false;
    this.boundsWarning = null;
    this.landingSquash = 0;
    this.cameraShake = 0;
    this.cameraYaw = 0;
    this.maxSpeed = 0;
    this.boulderTimer = 2.6;
    this.accumulator = 0;

    const startHalfW = getCliffHalfWidth(4.2, this.stageCfg.summitHeight, this.mode);
    const startCliffZ = getCliffSurfaceZ(0, 4.2, startHalfW);
    this.pos.set(0, 4.2, startCliffZ + 2.2);
    this.vel.set(0, 0, 0);
    this.maxReachedY = 4.2;
    this.attachedAnchor = null;
    this.pointerDown = false;
    this.ropeGroup.visible = false;
    this.hookMesh.visible = false;
    this.aimReticle.visible = false;
    this.climber.root.visible = true;

    this.showBanner(mode === 'endless' ? 'ENDLESS ASCENT' : this.stageCfg.name, 2.2);
    this.emitHud();
  }

  public restart(): void {
    this.startGame(this.mode, this.stageIndex);
  }

  public pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.pointerDown = false;
    this.audio.setPaused(true);
    this.audio.updateWind(0, false, false);
    this.audio.updateRopeTension(0, false);
    this.emitHud();
  }

  public resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.audio.setPaused(false);
    this.lastTime = performance.now();
    this.emitHud();
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.attachedAnchor = null;
    this.pointerDown = false;
    this.ropeGroup.visible = false;
    this.hookMesh.visible = false;
    this.aimReticle.visible = false;
    this.climber.root.visible = true;
    this.audio.setPaused(false);
    this.audio.updateWind(0, false, false);
    this.audio.updateRopeTension(0, false);
    this.pos.set(0, 6.5, 2.4);
    this.vel.set(0, 0, 0);
    this.cameraYaw = 0;
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitHud();
  }

  private initSnowField(): void {
    this.snowPositions = new Float32Array(SNOW_COUNT * 3);
    this.snowSpeeds = new Float32Array(SNOW_COUNT);
    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 68;
      this.snowPositions[i * 3 + 1] = Math.random() * 52 - 12;
      this.snowPositions[i * 3 + 2] = -10 + Math.random() * 28;
      this.snowSpeeds[i] = 1.6 + Math.random() * 2.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.24,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(geo, mat);
    this.scene.add(this.snowPoints);
  }

  private updateSnowField(dt: number): void {
    if (!this.snowPoints) return;
    const camY = this.camera.position.y;
    const camX = this.camera.position.x;
    const windDriftX = -2.2 + Math.sin(this.elapsed * 0.45) * 1.1;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const idx = i * 3;
      this.snowPositions[idx] += windDriftX * dt;
      this.snowPositions[idx + 1] -= this.snowSpeeds[i] * dt;
      this.snowPositions[idx + 2] += Math.sin(this.elapsed + i) * 0.25 * dt;

      if (this.snowPositions[idx + 1] < camY - 22) {
        this.snowPositions[idx + 1] = camY + 26 + Math.random() * 8;
        this.snowPositions[idx] = camX + (Math.random() - 0.5) * 68;
      }
      if (this.snowPositions[idx] < camX - 36) {
        this.snowPositions[idx] = camX + 36;
      } else if (this.snowPositions[idx] > camX + 36) {
        this.snowPositions[idx] = camX - 36;
      }
    }
    this.snowPoints.geometry.attributes.position.needsUpdate = true;
  }

  private buildRidgeSilhouette(
    radius: number,
    height: number,
    peakColor: string,
    snowColor: string,
    snowiness: number,
  ): THREE.Mesh {
    const base = new THREE.ConeGeometry(radius, height, 7, 3);
    const geo = base.toNonIndexed();
    base.dispose();

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = Math.sin(x * 0.14 + y * 0.09) * 1.8 + Math.cos(z * 0.16 - y * 0.11) * 1.4;
      const frac = THREE.MathUtils.clamp((y + height * 0.5) / height, 0, 1);
      pos.setX(i, x * (1.25 - frac * 0.22) + n * (1 - frac * 0.6));
      pos.setZ(i, z * 0.72 + n * 0.45);
    }
    geo.computeVertexNormals();

    const norm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const pCol = new THREE.Color(peakColor);
    const sCol = new THREE.Color(snowColor);
    const darkCol = pCol.clone().multiplyScalar(0.66);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i += 3) {
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const ny = (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3;
      const hFrac = THREE.MathUtils.clamp((cy + height * 0.5) / height, 0, 1);
      const snowBlend = THREE.MathUtils.clamp(
        (hFrac - (0.62 - snowiness * 0.28)) * 3.0 + (ny - 0.35) * 1.4,
        0,
        1,
      );
      tmp.copy(darkCol).lerp(pCol, hFrac * 0.9 + 0.15).lerp(sCol, snowBlend);
      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = tmp.r;
        colors[(i + k) * 3 + 1] = tmp.g;
        colors[(i + k) * 3 + 2] = tmp.b;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    return new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        flatShading: true,
      }),
    );
  }

  private buildSkyAndMountains(cfg: StageConfig): void {
    // Dispose old backdrop children except distantRidgesGroup container
    for (let i = this.backdropGroup.children.length - 1; i >= 0; i--) {
      const child = this.backdropGroup.children[i];
      if (child === this.distantRidgesGroup) continue;
      this.backdropGroup.remove(child);
      disposeObject3D(child);
    }
    while (this.distantRidgesGroup.children.length > 0) {
      const child = this.distantRidgesGroup.children[0];
      this.distantRidgesGroup.remove(child);
      disposeObject3D(child);
    }
    this.clouds.length = 0;

    // Apply full per-stage lighting & atmosphere palette
    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.sunLight.color.set(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;
    this.rimLight.color.set(cfg.iceColor);
    this.scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);

    // Crisp alpine sky gradient dome (tracks camera.position.y every frame)
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 16;
    skyCanvas.height = 512;
    const ctx = skyCanvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.0, cfg.skyTop);
    g.addColorStop(0.56, cfg.skyBottom);
    g.addColorStop(1.0, cfg.fogColor);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 512);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    this.skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(280, 20, 14),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.backdropGroup.add(this.skyMesh);

    // Midground flanking mountain shoulders (dramatic parallax & framing)
    for (const side of [-1, 1]) {
      const flank = this.buildRidgeSilhouette(
        26,
        125,
        cfg.peakColor,
        cfg.snowColor,
        cfg.snowiness,
      );
      flank.position.set(side * 42, 22, -32);
      flank.rotation.y = side * 0.4;
      this.distantRidgesGroup.add(flank);

      const lowerShoulder = this.buildRidgeSilhouette(
        22,
        78,
        cfg.peakColor,
        cfg.snowColor,
        cfg.snowiness * 0.8,
      );
      lowerShoulder.position.set(side * 29, 2, -20);
      lowerShoulder.rotation.y = -side * 0.35;
      this.distantRidgesGroup.add(lowerShoulder);
    }

    // 2-ring distant jagged mountain silhouettes (no hard horizontal cone caps)
    const rings = [
      { z: -76, count: 9, spread: 190, hBase: 58, hVar: 26, rBase: 26 },
      { z: -128, count: 11, spread: 260, hBase: 88, hVar: 38, rBase: 38 },
    ];
    for (const ring of rings) {
      for (let i = 0; i < ring.count; i++) {
        const h = ring.hBase + ((i * 19) % 4) * (ring.hVar * 0.36);
        const r = ring.rBase + ((i * 7) % 3) * 10;
        const peak = this.buildRidgeSilhouette(
          r,
          h,
          cfg.peakColor,
          cfg.snowColor,
          cfg.snowiness,
        );
        const px = -ring.spread * 0.5 + (i / (ring.count - 1)) * ring.spread + (Math.random() - 0.5) * 14;
        const pz = ring.z + (Math.random() - 0.5) * 18;
        peak.position.set(px, h * 0.3 - 26, pz);
        peak.rotation.y = Math.random() * Math.PI * 2;
        this.distantRidgesGroup.add(peak);
      }
    }

    // Vast rolling valley cloud sea below y = -12
    const valleyGeo = new THREE.PlaneGeometry(360, 260, 24, 18);
    valleyGeo.rotateX(-Math.PI * 0.5);
    const vPos = valleyGeo.attributes.position;
    for (let i = 0; i < vPos.count; i++) {
      const vx = vPos.getX(i);
      const vz = vPos.getZ(i);
      vPos.setY(i, Math.sin(vx * 0.05) * 2.6 + Math.cos(vz * 0.06) * 2.4);
    }
    valleyGeo.computeVertexNormals();
    const valleySea = new THREE.Mesh(
      valleyGeo,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(cfg.fogColor).lerp(new THREE.Color(0xffffff), 0.55),
        roughness: 0.96,
        metalness: 0,
        flatShading: true,
        transparent: true,
        opacity: 0.88,
      }),
    );
    valleySea.position.set(0, -14, -40);
    this.backdropGroup.add(valleySea);

    // Varied clouds tinted by stage skyBottom
    for (let i = 0; i < 14; i++) {
      const c = buildCloud(cfg.skyBottom);
      c.position.set(
        (Math.random() - 0.5) * 110,
        6 + Math.random() * 140,
        -18 - Math.random() * 44,
      );
      c.scale.setScalar(0.85 + Math.random() * 0.95);
      this.backdropGroup.add(c);
      this.clouds.push(c);
    }
  }

  private buildLevel(): void {
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children[0];
      this.worldGroup.remove(child);
      disposeObject3D(child, this.sharedGeos);
    }
    this.cliffChunks.length = 0;
    this.anchors.length = 0;
    this.survivors.length = 0;
    this.goats.length = 0;
    this.boulders.length = 0;
    this.particles.length = 0;
    this.callouts.length = 0;
    this.heli = null;

    const totalH = this.mode === 'endless' ? 96 : this.stageCfg.summitHeight;
    this.endlessTopY = 0;

    // Starting snow base ledge grounded on a wide rock corbel
    const baseCorbel = buildOutcropLedge(30, 14, this.stageCfg.rockColor, this.stageCfg.snowColor);
    baseCorbel.position.set(0, 0.8, 0.5);
    this.worldGroup.add(baseCorbel);

    for (const tx of [-10.2, -6.8, 7.2, 10.6]) {
      const tree = buildPineTree(
        this.stageCfg.foliageColor,
        this.stageCfg.snowColor,
        this.stageCfg.snowiness,
      );
      const tz = getCliffSurfaceZ(tx, 0.6, PHYSICS_CONSTANTS.BASE_HALF_WIDTH) + 1.8;
      tree.position.set(tx, 0.65, tz);
      tree.scale.setScalar(0.82 + Math.random() * 0.35);
      this.worldGroup.add(tree);
    }

    // Generate seamless sculpted climbing chunks upward
    const chunkH = 16;
    const chunks = Math.ceil(totalH / chunkH);
    for (let i = 0; i < chunks; i++) {
      this.addCliffChunk(i * chunkH, chunkH, i === 0);
    }
    this.endlessTopY = chunks * chunkH;

    // Stage-mode Summit Helipad + Rescue Helicopter
    if (this.mode === 'stage') {
      const summitY = this.stageCfg.summitHeight;
      const summitCorbel = buildOutcropLedge(
        22,
        12,
        this.stageCfg.rockColor,
        this.stageCfg.snowColor,
      );
      summitCorbel.position.set(0, summitY + 1.25, 1.5);
      this.worldGroup.add(summitCorbel);

      // Painted orange H helipad circle
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.8, 3.45, 24),
        new THREE.MeshBasicMaterial({ color: 0xff6b2b, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, summitY + 1.32, 2.0);
      this.worldGroup.add(ring);

      this.heli = buildHelicopter();
      this.heli.root.position.set(0, summitY + 1.32, 1.8);
      this.worldGroup.add(this.heli.root);

      // Place survivors evenly up the sculpted cliff face
      this.totalSurvivors = this.stageCfg.survivorCount;
      for (let i = 0; i < this.totalSurvivors; i++) {
        const sy = 14 + ((summitY - 22) * i) / Math.max(1, this.totalSurvivors - 1);
        const sx = (i % 2 === 0 ? -1 : 1) * (4.0 + Math.random() * 4.0);
        this.spawnSurvivor(sx, sy, i);
      }

      // Place patrolling goats
      for (let i = 0; i < this.stageCfg.goatCount; i++) {
        const gy = 22 + ((summitY - 32) * (i + 0.4)) / Math.max(1, this.stageCfg.goatCount);
        this.spawnGoat(gy);
      }
    } else {
      this.totalSurvivors = 0;
      for (let y = 18; y < this.endlessTopY; y += 22) {
        this.spawnSurvivor((Math.random() - 0.5) * 12, y, Math.floor(y));
        if (Math.random() > 0.4) this.spawnGoat(y + 10);
      }
    }
  }

  /**
   * Builds a seamless sculpted 3D cliff chunk sampled directly from physics.ts
   * getCliffSurfaceZ & getCliffHalfWidth so visual cliff === physics cliff.
   */
  private addCliffChunk(startY: number, height: number, isFirst: boolean): void {
    const chunkGroup = new THREE.Group();
    const depth = 20;
    const widthSegs = 14;
    const heightSegs = 8;
    const depthSegs = 3;

    // Unit width [-1, 1] scaled in X per row by exact getCliffHalfWidth(worldY)
    const baseGeo = new THREE.BoxGeometry(2, height, depth, widthSegs, heightSegs, depthSegs);
    const posAttr = baseGeo.attributes.position;

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i); // -1..1
      const ly = posAttr.getY(i); // -height/2 .. height/2
      const lz = posAttr.getZ(i); // -depth/2 .. depth/2
      const worldY = startY + height * 0.5 + ly;
      const halfW = getCliffHalfWidth(worldY, this.stageCfg.summitHeight, this.mode);
      const worldX = lx * halfW;

      posAttr.setX(i, worldX);

      // Front face (lz > depth/2 - 0.01) sampled EXACTLY from getCliffSurfaceZ
      if (lz > depth * 0.5 - 0.05) {
        const surfZ = getCliffSurfaceZ(worldX, worldY, halfW);
        posAttr.setZ(i, surfZ);
      } else {
        // Taper deep mountain flanks smoothly backward into -Z
        const backFrac = (depth * 0.5 - lz) / depth; // 0 (front) -> 1 (back)
        const flankWiden = 1 + backFrac * 0.28;
        posAttr.setX(i, worldX * flankWiden);
        const surfZ = getCliffSurfaceZ(worldX, worldY, halfW);
        posAttr.setZ(i, surfZ - backFrac * depth);
      }
    }

    const geo = baseGeo.toNonIndexed();
    baseGeo.dispose();
    geo.computeVertexNormals();

    // Per-face vertex coloring: snow caps on upward normals, crevice AO, ice tint in recesses
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    const colors = new Float32Array(p.count * 3);
    const rockCol = new THREE.Color(this.stageCfg.rockColor);
    const snowCol = new THREE.Color(this.stageCfg.snowColor);
    const iceCol = new THREE.Color(this.stageCfg.iceColor);
    const darkRock = rockCol.clone().multiplyScalar(0.62);
    const tmp = new THREE.Color();

    for (let i = 0; i < p.count; i += 3) {
      const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
      const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      const ny = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
      const nz = (n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)) / 3;

      tmp.copy(rockCol);

      // Subtle crevice AO & icy tint inside recessed vertical gullies
      if (cz < -1.1 && nz > 0.2) {
        tmp.lerp(darkRock, 0.45);
        tmp.lerp(iceCol, 0.16 * (0.4 + this.stageCfg.snowiness * 0.6));
      } else if (nz < 0.25) {
        // Side flanks read deeper/cooler for strong 3D mass
        tmp.lerp(darkRock, 0.35);
      }

      // Crisp snow accumulation on upward-facing facets (normal.y > 0.42)
      if (ny > 0.42) {
        const snowFactor = THREE.MathUtils.clamp(
          (ny - 0.42) * 2.2 * (0.55 + this.stageCfg.snowiness * 0.65),
          0,
          0.92,
        );
        tmp.lerp(snowCol, snowFactor);
      } else if (Math.abs(cx) > 10.5) {
        tmp.lerp(darkRock, 0.15);
      }

      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = tmp.r;
        colors[(i + k) * 3 + 1] = tmp.g;
        colors[(i + k) * 3 + 2] = tmp.b;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const cliff = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    cliff.position.set(0, startY + height * 0.5, 0);
    cliff.receiveShadow = true;
    cliff.castShadow = true;
    chunkGroup.add(cliff);

    // Side cliff pine trees seated on rock outcrop corbels
    if (Math.random() > 0.35) {
      const side = Math.random() > 0.5 ? 1 : -1;
      const ty = startY + 2 + Math.random() * (height - 4);
      const halfW = getCliffHalfWidth(ty, this.stageCfg.summitHeight, this.mode);
      const tx = side * (halfW - 1.4 - Math.random() * 1.2);
      const tz = getCliffSurfaceZ(tx, ty, halfW);

      const treeLedge = buildOutcropLedge(3.2, 2.4, this.stageCfg.rockColor, this.stageCfg.snowColor);
      treeLedge.position.set(tx, ty, tz + 0.6);
      chunkGroup.add(treeLedge);

      const tree = buildPineTree(
        this.stageCfg.foliageColor,
        this.stageCfg.snowColor,
        this.stageCfg.snowiness,
      );
      tree.position.set(tx, ty - 0.05, tz + 0.85);
      tree.scale.setScalar(0.72 + Math.random() * 0.28);
      chunkGroup.add(tree);
    }

    this.worldGroup.add(chunkGroup);
    this.cliffChunks.push({ group: chunkGroup, topY: startY + height });

    // Generate grapple piton/icicle anchors embedded on the sculpted cliff surface
    const rows = 3;
    const rowStep = height / rows;
    for (let r = 0; r < rows; r++) {
      const ay = startY + 2.8 + r * rowStep;
      const halfW = getCliffHalfWidth(ay, this.stageCfg.summitHeight, this.mode);
      const count = 2 + (Math.random() > 0.42 ? 1 : 0);
      const baseSpan = Math.max(12, halfW * 1.45);
      for (let c = 0; c < count; c++) {
        const ax =
          -baseSpan / 2 +
          ((c + 0.5) * baseSpan) / count +
          (Math.random() - 0.5) * 2.6;
        const isFirstSafe = isFirst && r === 0;
        const isCrumble = !isFirstSafe && Math.random() < this.stageCfg.crumbleRatio;
        this.spawnAnchor(
          THREE.MathUtils.clamp(ax, -halfW + 1.8, halfW - 1.8),
          ay + (Math.random() - 0.5) * 1.3,
          isCrumble ? 'crumble' : 'solid',
        );
      }
    }
  }

  private spawnAnchor(x: number, y: number, kind: AnchorKind): void {
    const halfW = getCliffHalfWidth(y, this.stageCfg.summitHeight, this.mode);
    const cliffZ = getCliffSurfaceZ(x, y, halfW);
    const visualKind = kind === 'crumble' ? 'crumble' : 'solid';
    const vis = buildAnchorPiton(visualKind, this.stageCfg.rockColor, this.stageCfg.iceColor);
    vis.group.position.set(x, y, cliffZ + 0.15);
    this.worldGroup.add(vis.group);

    this.anchors.push({
      id: this.nextId++,
      kind,
      pos: new THREE.Vector3(x, y, cliffZ + 0.72),
      radius: 1.45,
      group: vis.group,
      pickMesh: vis.pickMesh,
      ringMesh: vis.ringMesh,
      broken: false,
      crumbleTimer: 1.1,
      shaking: false,
      origX: x,
    });
  }

  private spawnSurvivor(x: number, y: number, index: number): void {
    const halfW = getCliffHalfWidth(y, this.stageCfg.summitHeight, this.mode);
    const sx = THREE.MathUtils.clamp(x, -halfW + 2.4, halfW - 2.4);
    const cliffZ = getCliffSurfaceZ(sx, y, halfW);

    const ledge = buildOutcropLedge(3.6, 2.8, this.stageCfg.rockColor, this.stageCfg.snowColor);
    ledge.position.set(sx, y, cliffZ + 0.85);
    this.worldGroup.add(ledge);

    const color = SURVIVOR_COLORS[index % SURVIVOR_COLORS.length];
    const role = SURVIVOR_ROLES[index % SURVIVOR_ROLES.length];
    const rig = buildSurvivor(color);
    rig.root.position.set(sx, y + 0.05, cliffZ + 1.25);
    this.worldGroup.add(rig.root);

    this.survivors.push({
      id: this.nextId++,
      pos: new THREE.Vector3(sx, y + 1.15, cliffZ + 1.25),
      rig,
      ledge,
      rescued: false,
      role,
      waveOffset: Math.random() * Math.PI * 2,
    });
  }

  private spawnGoat(y: number): void {
    const halfW = getCliffHalfWidth(y, this.stageCfg.summitHeight, this.mode);
    const cx = (Math.random() - 0.5) * Math.max(4, halfW * 0.65);
    const cliffZ = getCliffSurfaceZ(cx, y, halfW);

    const ledge = buildOutcropLedge(10.5, 3.0, this.stageCfg.rockColor, this.stageCfg.snowColor);
    ledge.position.set(cx, y, cliffZ + 1.0);
    this.worldGroup.add(ledge);

    const rig = buildGoat();
    rig.root.position.set(cx, y + 0.05, cliffZ + 1.45);
    this.worldGroup.add(rig.root);

    const dir = Math.random() > 0.5 ? 1 : -1;
    this.goats.push({
      id: this.nextId++,
      pos: new THREE.Vector3(cx, y + 0.65, cliffZ + 1.45),
      minX: Math.max(-halfW + 1.5, cx - 4.2),
      maxX: Math.min(halfW - 1.5, cx + 4.2),
      dir,
      speed: 4.2 + Math.random() * 2.0,
      rig,
      ledge,
      hitCooldown: 0,
      hopPhase: Math.random() * Math.PI * 2,
      facingAngle: dir > 0 ? 0 : Math.PI,
      telegraph: 0,
    });
  }

  private spawnBoulder(): void {
    const radius = 0.9 + Math.random() * 0.55;
    const halfW = getCliffHalfWidth(this.pos.y + 12, this.stageCfg.summitHeight, this.mode);
    const x = this.pos.x + (Math.random() - 0.5) * 16;
    const clampedX = THREE.MathUtils.clamp(x, -halfW + 1.5, halfW - 1.5);
    const startY = this.pos.y + 24;
    const laneZ = getCliffSurfaceZ(clampedX, this.pos.y + 6, halfW) + radius + 0.7;

    const mesh = buildBoulder(radius);
    mesh.position.set(clampedX, startY, laneZ);
    mesh.visible = false;
    this.worldGroup.add(mesh);

    // Pulsing cliff-face danger ring decal in the boulder's warning lane
    const decalMat = new THREE.MeshBasicMaterial({
      color: 0xff4d2a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const warningDecal = new THREE.Mesh(this.warningDecalGeo, decalMat);
    const decalY = this.pos.y + 4.5;
    const decalZ = getCliffSurfaceZ(clampedX, decalY, halfW) + 0.35;
    warningDecal.position.set(clampedX, decalY, decalZ);
    this.worldGroup.add(warningDecal);

    this.boulders.push({
      id: this.nextId++,
      pos: new THREE.Vector3(clampedX, startY, laneZ),
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, -2.5, 0.3),
      radius,
      mesh,
      warningDecal,
      warningTime: 1.25,
      dustTimer: 0,
      active: false,
    });
  }

  private cullEndlessBelow(): void {
    const cutoffY = this.pos.y - 45;

    for (let i = this.cliffChunks.length - 1; i >= 0; i--) {
      const ch = this.cliffChunks[i];
      if (ch.topY < cutoffY) {
        this.worldGroup.remove(ch.group);
        disposeObject3D(ch.group);
        this.cliffChunks.splice(i, 1);
      }
    }

    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i];
      if (a.pos.y < cutoffY) {
        if (this.attachedAnchor === a) this.releaseHook();
        this.worldGroup.remove(a.group);
        disposeObject3D(a.group);
        this.anchors.splice(i, 1);
      }
    }

    for (let i = this.survivors.length - 1; i >= 0; i--) {
      const s = this.survivors[i];
      if (s.pos.y < cutoffY) {
        this.worldGroup.remove(s.rig.root);
        this.worldGroup.remove(s.ledge);
        disposeObject3D(s.rig.root);
        disposeObject3D(s.ledge);
        this.survivors.splice(i, 1);
      }
    }

    for (let i = this.goats.length - 1; i >= 0; i--) {
      const g = this.goats[i];
      if (g.pos.y < cutoffY) {
        this.worldGroup.remove(g.rig.root);
        this.worldGroup.remove(g.ledge);
        disposeObject3D(g.rig.root);
        disposeObject3D(g.ledge);
        this.goats.splice(i, 1);
      }
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (this.contextLost) return;

    const frameDt = Math.min(
      PHYSICS_CONSTANTS.MAX_FRAME_DT,
      Math.max(0.001, (now - this.lastTime) / 1000),
    );
    this.lastTime = now;
    this.elapsed += frameDt;

    // Ambient clouds & helicopter rotors animate in all non-paused phases
    if (this.phase !== 'paused') {
      for (const c of this.clouds) {
        c.position.x += frameDt * 0.55;
        if (c.position.x > 60) c.position.x = -60;
      }
      if (this.heli) {
        this.heli.mainRotor.rotation.y += frameDt * 18;
        this.heli.tailRotor.rotation.x += frameDt * 24;
        const strobeOn = Math.sin(this.elapsed * 9.5) > 0.45;
        this.heli.strobeMesh.visible = strobeOn;
        this.heli.strobeLight.intensity = strobeOn ? 1.8 : 0.1;
        this.heli.searchlight.rotation.z = -0.35 + Math.sin(this.elapsed * 1.1) * 0.22;
      }
      for (const s of this.survivors) {
        if (s.rescued) continue;
        const w = Math.sin(this.elapsed * 6.2 + s.waveOffset);
        s.rig.leftArm.rotation.z = 0.45 + w * 0.45;
        s.rig.rightArm.rotation.z = -0.45 - w * 0.45;
        const pulse = 0.85 + Math.sin(this.elapsed * 7.5 + s.waveOffset) * 0.25;
        s.rig.beacon.scale.setScalar(pulse);
        s.rig.flareHalo.scale.setScalar(0.9 + Math.sin(this.elapsed * 5 + s.waveOffset) * 0.28);
        s.rig.flareLight.intensity = 1.4 + Math.sin(this.elapsed * 6.5 + s.waveOffset) * 0.55;
      }
    }

    if (this.phase === 'title') {
      this.updateTitleCamera();
      this.updateSnowField(frameDt);
      this.trackSkyAndSun();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.phase === 'playing') {
      this.updatePlaying(frameDt);
    } else if (this.phase === 'victory' && this.heli) {
      this.heli.root.position.y += frameDt * 4.5;
      this.heli.root.position.x += frameDt * 2.2;
      this.updateParticles(frameDt);
      this.updateCamera(frameDt);
      this.updateSnowField(frameDt);
      this.trackSkyAndSun();
    } else if (this.phase !== 'paused') {
      this.updateParticles(frameDt);
      this.updateSnowField(frameDt);
      this.trackSkyAndSun();
    }

    this.renderer.render(this.scene, this.camera);

    this.hudTimer += frameDt;
    if (this.hudTimer >= 0.04) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  private trackSkyAndSun(): void {
    // Keep sky dome permanently locked to camera Y so Endless >260m never clips
    if (this.skyMesh) {
      this.skyMesh.position.set(this.camera.position.x, this.camera.position.y, 0);
    }
    // Gentle vertical parallax on distant mountain silhouettes
    this.distantRidgesGroup.position.y = Math.max(0, (this.camera.position.y - 12) * 0.48);

    // Track directional sun shadow frustum around climber so shadows stay razor sharp at any altitude
    const focusX = this.pos.x;
    const focusY = this.pos.y;
    this.sunLight.position.set(focusX + 34, focusY + 24, 18);
    this.sunLight.target.position.set(focusX, focusY, 0);
    this.sunLight.target.updateMatrixWorld();
  }

  private updateTitleCamera(): void {
    const sway = Math.sin(this.elapsed * 0.28) * 6.5;
    this.camera.position.set(sway, 16 + Math.sin(this.elapsed * 0.22) * 2.5, 29);
    this.camera.lookAt(0, 14, 0);

    const halfW = getCliffHalfWidth(7.5, this.stageCfg.summitHeight, this.mode);
    const cz = getCliffSurfaceZ(5.5, 7.5, halfW);
    this.climber.root.position.set(5.5, 7.5 + Math.sin(this.elapsed * 2.2) * 0.22, cz + 2.1);
    this.climber.root.rotation.y = Math.PI + 0.55;
    this.climber.body.rotation.z = Math.sin(this.elapsed * 1.4) * 0.12;
    this.climber.leftArm.rotation.z = 2.4;
    this.climber.rightArm.rotation.z = -0.5;
    this.animateScarf(0.016);
  }

  private updatePlaying(frameDt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= frameDt;
      if (this.bannerTimer <= 0) this.banner = null;
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= frameDt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    this.stunTimer = Math.max(0, this.stunTimer - frameDt);
    this.invulnTimer = Math.max(0, this.invulnTimer - frameDt);
    this.hurtFlash = Math.max(0, this.hurtFlash - frameDt * 2.8);
    this.grappleCooldown = Math.max(0, this.grappleCooldown - frameDt);
    this.jetFlash = Math.max(0, this.jetFlash - frameDt * 4);
    this.missLineTimer = Math.max(0, this.missLineTimer - frameDt);
    this.landingSquash = Math.max(0, this.landingSquash - frameDt * 5.0);
    this.boostCharge = Math.min(1, this.boostCharge + frameDt * 0.09);

    // Optional Q/E camera yaw orbit for inspecting 3D depth
    const orbitInput =
      (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    if (orbitInput !== 0) {
      this.cameraYaw = THREE.MathUtils.clamp(
        this.cameraYaw + orbitInput * frameDt * 1.6,
        -0.48,
        0.48,
      );
    } else {
      this.cameraYaw = THREE.MathUtils.lerp(this.cameraYaw, 0, Math.min(1, frameDt * 1.4));
    }

    // Endless chunk streaming & culling
    if (this.mode === 'endless') {
      if (this.pos.y + 42 > this.endlessTopY) {
        this.addCliffChunk(this.endlessTopY, 16, false);
        if (Math.random() > 0.35) {
          this.spawnSurvivor((Math.random() - 0.5) * 12, this.endlessTopY + 5, this.nextId);
        }
        if (Math.random() > 0.45) {
          this.spawnGoat(this.endlessTopY + 11);
        }
        this.endlessTopY += 16;
      }
      this.cullEndlessBelow();
    }

    // Fixed-timestep physics accumulator
    this.accumulator = Math.min(
      PHYSICS_CONSTANTS.MAX_FRAME_DT,
      this.accumulator + frameDt,
    );
    let substeps = 0;
    while (
      this.accumulator >= PHYSICS_CONSTANTS.FIXED_DT &&
      substeps < PHYSICS_CONSTANTS.MAX_SUBSTEPS
    ) {
      if (this.stepPhysics(PHYSICS_CONSTANTS.FIXED_DT)) {
        return; // game over or victory triggered
      }
      this.accumulator -= PHYSICS_CONSTANTS.FIXED_DT;
      substeps++;
    }

    // Update target 3D lock-on reticle
    const hovered =
      this.stunTimer <= 0 && !this.attachedAnchor
        ? this.findAnchorUnderPointer(this.pointerNdc, true)
        : null;
    if (hovered) {
      this.aimReticle.visible = true;
      this.aimReticle.position.set(hovered.pos.x, hovered.pos.y, hovered.pos.z + 0.35);
      this.aimReticle.lookAt(this.camera.position);
      const isCrumble = hovered.kind === 'crumble';
      (this.aimReticleOuter.material as THREE.MeshBasicMaterial).color.setHex(
        isCrumble ? 0x3ef0ff : 0xffc83b,
      );
      const pulse = 0.94 + Math.sin(this.elapsed * (isCrumble ? 14 : 8)) * 0.1;
      this.aimReticle.scale.setScalar(pulse);
      this.aimReticleInner.rotation.y += frameDt * 3.5;
    } else {
      this.aimReticle.visible = false;
    }

    // Check survivor rescues (3D distance)
    for (const s of this.survivors) {
      if (s.rescued) continue;
      if (this.pos.distanceTo(s.pos) < 2.85) {
        s.rescued = true;
        this.worldGroup.remove(s.rig.root);
        this.rescued++;
        this.combo++;
        this.comboTimer = 6.0;
        const pts = 250 * this.combo;
        this.score += pts;
        this.boostCharge = Math.min(1, this.boostCharge + 0.45);
        this.audio.playRescue();
        this.spawnBurst(s.pos, 0x3ef0a8, 16, 10);
        this.addCallout(s.pos, `${s.role} RESCUED! +${pts}`, '#12b886');
      }
    }

    // Update patrolling goats
    for (const g of this.goats) {
      g.hitCooldown = Math.max(0, g.hitCooldown - frameDt);
      g.pos.x += g.dir * g.speed * frameDt;
      if (g.pos.x > g.maxX) {
        g.pos.x = g.maxX;
        g.dir = -1;
      } else if (g.pos.x < g.minX) {
        g.pos.x = g.minX;
        g.dir = 1;
      }
      const gHalfW = getCliffHalfWidth(g.pos.y, this.stageCfg.summitHeight, this.mode);
      const gCliffZ = getCliffSurfaceZ(g.pos.x, g.pos.y, gHalfW);
      g.pos.z = gCliffZ + 1.45;

      // Smooth turn interpolation & headbutt wind-up telegraph
      const targetAngle = g.dir > 0 ? 0 : Math.PI;
      g.facingAngle = THREE.MathUtils.lerp(g.facingAngle, targetAngle, Math.min(1, frameDt * 9));
      const distToPlayer = this.pos.distanceTo(g.pos);
      g.telegraph = THREE.MathUtils.lerp(
        g.telegraph,
        distToPlayer < 6.0 && g.hitCooldown <= 0 ? 1 : 0,
        Math.min(1, frameDt * 8),
      );
      g.hopPhase += frameDt * (g.telegraph > 0.4 ? 16 : 10);
      g.rig.root.position.set(
        g.pos.x,
        g.pos.y - 0.6 + Math.abs(Math.sin(g.hopPhase)) * 0.24,
        g.pos.z,
      );
      g.rig.root.rotation.y = g.facingAngle;
      g.rig.headPivot.rotation.z = -g.telegraph * 0.52;

      if (g.hitCooldown <= 0 && distToPlayer < 1.55) {
        g.hitCooldown = 1.45;
        this.audio.playGoatHeadbutt();
        const knock = new THREE.Vector3(g.dir * 12.5, 2.0, 5.5);
        this.spawnBurst(this.pos, 0xffd02a, 12, 9);
        this.addCallout(this.pos, 'HEADBUTTED!', '#ff6b2b');
        if (this.applyDamage(1, 'HEADBUTTED BY GOAT', 'goat', knock)) return;
      }
    }

    // Spawn & update falling boulders with in-world telegraphing
    this.boulderTimer -= frameDt;
    const interval =
      this.mode === 'endless'
        ? Math.max(1.8, 4.4 - this.maxReachedY * 0.012)
        : this.stageCfg.boulderInterval;
    if (this.boulderTimer <= 0) {
      this.boulderTimer = interval;
      this.spawnBoulder();
    }

    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i];
      if (!b.active) {
        b.warningTime -= frameDt;
        const hw = getCliffHalfWidth(this.pos.y + 4.5, this.stageCfg.summitHeight, this.mode);
        const decalY = this.pos.y + 4.5;
        b.warningDecal.position.set(
          b.pos.x,
          decalY,
          getCliffSurfaceZ(b.pos.x, decalY, hw) + 0.35,
        );
        const pulse = 0.8 + Math.sin(this.elapsed * 22) * 0.25;
        b.warningDecal.scale.setScalar(pulse);

        // Emit falling pebble/dust trickle along warning X lane
        b.dustTimer -= frameDt;
        if (b.dustTimer <= 0) {
          b.dustTimer = 0.1;
          const trickleY = this.pos.y + 12 + Math.random() * 6;
          this.tmpVecA.set(
            b.pos.x + (Math.random() - 0.5) * 1.4,
            trickleY,
            getCliffSurfaceZ(b.pos.x, trickleY, hw) + 1.0,
          );
          this.spawnBurst(this.tmpVecA, 0xd4a373, 1, 3.2);
        }

        if (b.warningTime <= 0) {
          b.active = true;
          b.mesh.visible = true;
          this.worldGroup.remove(b.warningDecal);
          (b.warningDecal.material as THREE.Material).dispose();
        }
        continue;
      }

      b.vel.y -= PHYSICS_CONSTANTS.GRAVITY * frameDt;
      b.pos.addScaledVector(b.vel, frameDt);

      // Bounce boulders gently along sculpted 3D cliff surface
      const bHalfW = getCliffHalfWidth(b.pos.y, this.stageCfg.summitHeight, this.mode);
      const bCliffZ = getCliffSurfaceZ(b.pos.x, b.pos.y, bHalfW);
      if (b.pos.z < bCliffZ + b.radius) {
        b.pos.z = bCliffZ + b.radius;
        b.vel.z = Math.abs(b.vel.z) * 0.45 + 0.8;
      }

      b.mesh.position.copy(b.pos);
      b.mesh.rotation.x += frameDt * 4.2;
      b.mesh.rotation.z += frameDt * 3.1;

      if (this.pos.distanceTo(b.pos) < b.radius + 0.76) {
        const fast = Math.abs(b.vel.y) > 22;
        const dmg = fast ? 2 : 1;
        this.audio.playBoulderHit();
        const knockDir = this.pos.x >= b.pos.x ? 1 : -1;
        const knock = new THREE.Vector3(knockDir * 9.5, -Math.max(8, Math.abs(this.vel.y) * 0.6), 6.2);
        this.spawnBurst(b.pos, 0xff7b29, 16, 13);
        this.addCallout(this.pos, fast ? 'CRUSHED! -2 HP' : 'BOULDER HIT!', '#ff3b2f');
        this.worldGroup.remove(b.mesh);
        disposeObject3D(b.mesh);
        this.boulders.splice(i, 1);
        if (this.applyDamage(dmg, 'CRUSHED BY BOULDER', 'boulder', knock)) return;
        continue;
      }

      if (b.pos.y < this.pos.y - 38) {
        this.worldGroup.remove(b.mesh);
        disposeObject3D(b.mesh);
        this.boulders.splice(i, 1);
      }
    }

    // Update continuous audio loops
    const speed = this.vel.length();
    this.audio.updateWind(speed, this.vel.y < -12, true);
    this.audio.updateRopeTension(this.ropeTension, !!this.attachedAnchor);

    // Visual updates
    this.updateClimberVisuals(frameDt);
    this.updateRopeVisual();
    this.updateParticles(frameDt);
    this.updateCallouts(frameDt);
    this.updateCamera(frameDt);
    this.updateSnowField(frameDt);
    this.trackSkyAndSun();
  }

  private stepPhysics(dt: number): boolean {
    const halfW = getCliffHalfWidth(this.pos.y, this.stageCfg.summitHeight, this.mode);

    // Gravity
    this.vel.y -= PHYSICS_CONSTANTS.GRAVITY * dt;

    // Input (blocked while stunned!)
    const stunned = this.stunTimer > 0;
    const steer = stunned
      ? 0
      : (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const verticalInput = stunned
      ? 0
      : (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);

    if (this.attachedAnchor && !this.attachedAnchor.broken) {
      // Manual W/S rope reel control (no auto-winch spam)
      if (verticalInput !== 0) {
        const reelSpeed = verticalInput > 0 ? 7.2 : 6.4;
        this.ropeLength = THREE.MathUtils.clamp(
          this.ropeLength - verticalInput * reelSpeed * dt,
          PHYSICS_CONSTANTS.ROPE_MIN_LENGTH,
          PHYSICS_CONSTANTS.ROPE_MAX_LENGTH,
        );
      }

      if (steer !== 0) {
        this.vel.x += steer * 19.5 * dt;
      }

      // Crumbling ice anchor shake & break
      if (this.attachedAnchor.kind === 'crumble') {
        this.attachedAnchor.shaking = true;
        this.attachedAnchor.crumbleTimer -= dt;
        this.attachedAnchor.group.position.x =
          this.attachedAnchor.origX + Math.sin(this.elapsed * 48) * 0.14;
        if (Math.random() < 0.16) {
          this.spawnBurst(this.attachedAnchor.pos, 0x9ce8ff, 1, 3.8);
        }
        if (this.attachedAnchor.crumbleTimer <= 0) {
          this.breakAnchor(this.attachedAnchor);
          this.releaseHook();
        }
      }
    } else if (!stunned) {
      // Subtle airborne steering & Z-depth lean control
      if (steer !== 0) this.vel.x += steer * 9.5 * dt;
      if (verticalInput !== 0) this.vel.z += -verticalInput * 6.5 * dt;
    }

    // Exponential linear + quadratic aerodynamic drag
    applyAerodynamicDrag(this.vel, !!this.attachedAnchor, dt);

    // Integrate full 3D position
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    // 3D elastic spring-damper rope pendulum solver
    if (this.attachedAnchor && !this.attachedAnchor.broken) {
      const ropeRes = solveRopeConstraint(
        this.pos,
        this.vel,
        this.attachedAnchor.pos,
        this.ropeLength,
        dt,
      );
      this.ropeTension = ropeRes.tension;
    } else {
      this.ropeTension = 0;
    }

    // 3D cliff face collision resolution with friction & normal impact readout
    const wallHit = resolveCliffCollision(
      this.pos,
      this.vel,
      PHYSICS_CONSTANTS.CLIMBER_RADIUS,
      halfW,
    );
    if (wallHit.hit && wallHit.impactSpeed >= 6.5) {
      this.landingSquash = Math.min(1, wallHit.impactSpeed / 18);
      if (wallHit.impactSpeed >= PHYSICS_CONSTANTS.FALL_DAMAGE_SPEED) {
        const evalRes = evaluateFallDamage(wallHit.impactSpeed, this.maxReachedY, false);
        if (evalRes.damage > 0) {
          this.audio.playFatalFall();
          this.addCallout(
            this.pos,
            evalRes.fatal ? 'SMASHED!' : 'HARD IMPACT!',
            '#ff3b2f',
          );
          if (
            this.applyDamage(
              evalRes.damage,
              evalRes.reason || 'FATAL IMPACT',
              'fall',
              new THREE.Vector3(wallHit.normal.x * 4, -2, Math.max(3.5, wallHit.normal.z * 5)),
            )
          ) {
            return true;
          }
        }
      }
    }

    // Gentle outer Z containment so player stays in front of the mountain face
    const maxZ = getCliffSurfaceZ(this.pos.x, this.pos.y, halfW) + PHYSICS_CONSTANTS.OUTER_Z_OFFSET;
    if (this.pos.z > maxZ) {
      const over = this.pos.z - maxZ;
      this.vel.z -= over * 18 * dt;
      this.vel.z *= Math.exp(-3.0 * dt);
    }

    // Starting snow base ledge collision (with fall damage evaluation!)
    if (this.pos.y < 1.8 && this.maxReachedY < 26 && Math.abs(this.pos.x) <= halfW + 1.0) {
      const fallSpeed = Math.abs(this.vel.y);
      this.pos.y = 1.8;
      if (this.vel.y < 0) {
        if (fallSpeed > 8) this.landingSquash = Math.min(1, fallSpeed / 18);
        const evalBase = evaluateFallDamage(fallSpeed, this.maxReachedY, true);
        if (evalBase.damage > 0) {
          this.audio.playFatalFall();
          if (
            this.applyDamage(
              evalBase.damage,
              evalBase.reason || 'HARD LANDING',
              'fall',
              new THREE.Vector3(0, 2, 2),
            )
          ) {
            return true;
          }
        }
        this.vel.y = 0;
      }
      this.vel.x *= Math.exp(-6.0 * dt);
      this.vel.z *= Math.exp(-6.0 * dt);
    }

    // Track speed & altitude
    const speed = this.vel.length();
    if (speed > this.maxSpeed) this.maxSpeed = speed;
    if (this.pos.y > this.maxReachedY) {
      const gain = (this.pos.y - this.maxReachedY) * 10;
      this.maxReachedY = this.pos.y;
      this.score += Math.round(gain);
    }

    // Stage victory check (3D helipad footprint!)
    if (
      this.mode === 'stage' &&
      checkHelipadVictory(this.pos, this.stageCfg.summitHeight)
    ) {
      this.phase = 'victory';
      this.releaseHook();
      this.score += 500 + this.rescued * 250;
      this.saveBest();
      this.audio.playVictory();
      this.audio.updateWind(0, false, false);
      this.audio.updateRopeTension(0, false);
      this.climber.root.visible = false;
      this.spawnBurst(this.pos, 0xffd02a, 24, 14);
      this.showBanner('SUMMIT REACHED · EXTRACTION!', 4);
      this.emitHud();
      return true;
    }

    // Bounds check: ridge drop-off & abyss fall
    const bounds = checkBoundsDeath(this.pos, this.maxReachedY, halfW);
    this.dangerEdge = bounds.dangerEdge;
    this.boundsWarning = bounds.boundsWarning;
    if (bounds.dead) {
      this.audio.playFatalFall();
      this.triggerGameOver(bounds.reason || 'FELL INTO THE ABYSS', bounds.category || 'fall');
      return true;
    }

    return false;
  }

  private applyDamage(
    amount: number,
    reason: string,
    category: DeathCategory,
    knockbackVec: THREE.Vector3,
  ): boolean {
    if (this.invulnTimer > 0 && amount < this.maxHp) return false;
    const wasHooked = !!this.attachedAnchor;
    this.releaseHook();
    if (wasHooked) {
      this.audio.playRopeSnap();
    }

    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = PHYSICS_CONSTANTS.INVULN_DURATION;
    this.hurtFlash = 1.0;
    this.stunTimer = PHYSICS_CONSTANTS.STUN_LOCKOUT;
    this.grappleCooldown = Math.max(this.grappleCooldown, 0.6);
    this.cameraShake = 0.95;

    this.vel.copy(knockbackVec);

    if (this.hp <= 0) {
      this.triggerGameOver(reason, category);
      return true;
    }
    return false;
  }

  private updateClimberVisuals(dt: number): void {
    this.climber.root.position.copy(this.pos);

    // Invulnerability flicker feedback
    if (this.invulnTimer > 0) {
      this.climber.root.visible = Math.floor(this.elapsed * 18) % 2 === 0;
    } else {
      this.climber.root.visible = true;
    }

    // 3D orientation: readable 3/4 view turning smoothly toward cliff / swing direction
    let targetYaw = Math.PI + THREE.MathUtils.clamp(-this.vel.x * 0.045, -0.65, 0.65);
    if (this.attachedAnchor) {
      const dx = this.attachedAnchor.pos.x - this.pos.x;
      targetYaw = Math.PI + THREE.MathUtils.clamp(-dx * 0.06, -0.7, 0.7);
    }
    this.climber.root.rotation.y = THREE.MathUtils.lerp(
      this.climber.root.rotation.y,
      targetYaw,
      Math.min(1, dt * 8),
    );

    const tilt = THREE.MathUtils.clamp(-this.vel.x * 0.036, -0.52, 0.52);
    this.climber.body.rotation.z = THREE.MathUtils.lerp(
      this.climber.body.rotation.z,
      this.stunTimer > 0 ? this.elapsed * 11 : tilt,
      Math.min(1, dt * 10),
    );

    // Landing squash & stretch
    const sy = 1 - this.landingSquash * 0.24;
    const sxz = 1 + this.landingSquash * 0.16;
    this.climber.body.scale.set(sxz, sy, sxz);

    if (this.attachedAnchor) {
      const ang = Math.atan2(
        this.attachedAnchor.pos.x - this.pos.x,
        this.attachedAnchor.pos.y - this.pos.y,
      );
      this.climber.rightArm.rotation.z = Math.PI - ang;
      this.climber.rightArm.rotation.x = -0.35;
      this.climber.leftArm.rotation.z = 0.55 + Math.sin(this.elapsed * 6) * 0.15;
      this.climber.leftLeg.rotation.x = Math.sin(this.elapsed * 7) * 0.35;
      this.climber.rightLeg.rotation.x = -Math.sin(this.elapsed * 7) * 0.35;
    } else {
      this.climber.rightArm.rotation.z = -1.15 + Math.sin(this.elapsed * 8) * 0.3;
      this.climber.rightArm.rotation.x = 0.1;
      this.climber.leftArm.rotation.z = 1.15 - Math.sin(this.elapsed * 8) * 0.3;
      this.climber.leftLeg.rotation.x = 0.32;
      this.climber.rightLeg.rotation.x = -0.32;
    }

    this.animateScarf(dt);

    // Flickering dual-cone jet flame
    const activeJet = this.jetFlash > 0.02;
    this.climber.jetFlame.visible = activeJet;
    if (activeJet) {
      const flicker = 0.82 + Math.sin(this.elapsed * 60) * 0.22;
      const scale = Math.max(0.25, this.jetFlash) * flicker;
      this.climber.jetOuter.scale.set(0.9 + flicker * 0.2, scale, 0.9 + flicker * 0.2);
      this.climber.jetInner.scale.set(1, scale * 1.1, 1);
      this.climber.jetLight.intensity = 2.6 * this.jetFlash;
    }
  }

  private animateScarf(dt: number): void {
    const speed = this.vel.length();
    const flutter = Math.min(1.0, 0.22 + speed * 0.05);
    for (let i = 0; i < this.climber.scarfSegments.length; i++) {
      const seg = this.climber.scarfSegments[i];
      const wave = Math.sin(this.elapsed * (12 + i * 2) - i * 0.8) * (0.18 + i * 0.09);
      const targetRx = THREE.MathUtils.clamp(this.vel.y * 0.03, -0.55, 0.55) + wave * 0.5;
      const targetRy = THREE.MathUtils.clamp(-this.vel.x * 0.035, -0.45, 0.45) + wave * flutter;
      seg.rotation.x = THREE.MathUtils.lerp(seg.rotation.x, targetRx, Math.min(1, dt * 12));
      seg.rotation.y = THREE.MathUtils.lerp(seg.rotation.y, targetRy, Math.min(1, dt * 12));
    }
  }

  /**
   * Renders the thick braided 3D climbing rope along a 10-point catenary curve.
   */
  private updateRopeVisual(): void {
    const start = this.tmpVecA.set(this.pos.x, this.pos.y + 0.25, this.pos.z);
    let end: THREE.Vector3;
    let sagAmount = 0;

    if (this.attachedAnchor) {
      this.ropeGroup.visible = true;
      this.hookMesh.visible = true;
      end = this.tmpVecB.copy(this.attachedAnchor.pos);
      this.hookMesh.position.copy(end);
      const dist = start.distanceTo(end);
      sagAmount = Math.max(0, (this.ropeLength - dist) * 0.42);
      this.ropeMat.color.copy(this.ropeColorBase).lerp(this.ropeColorDanger, this.ropeTension);
      this.ropeMat.emissive.setHex(this.ropeTension > 0.7 ? 0x5c0a05 : 0x3b2200);
    } else if (this.missLineTimer > 0) {
      this.ropeGroup.visible = true;
      this.hookMesh.visible = false;
      end = this.tmpVecB.copy(this.missTarget);
      sagAmount = 0.2;
      this.ropeMat.color.setHex(0xffc83b);
    } else {
      this.ropeGroup.visible = false;
      this.hookMesh.visible = false;
      return;
    }

    const vibe = this.ropeTension > 0.65 ? Math.sin(this.elapsed * 55) * 0.045 * this.ropeTension : 0;

    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const t0 = i / ROPE_SEGMENTS;
      const t1 = (i + 1) / ROPE_SEGMENTS;

      const s0 = Math.sin(t0 * Math.PI);
      const s1 = Math.sin(t1 * Math.PI);

      const p0x = THREE.MathUtils.lerp(start.x, end.x, t0) + s0 * vibe;
      const p0y = THREE.MathUtils.lerp(start.y, end.y, t0) - s0 * sagAmount;
      const p0z = THREE.MathUtils.lerp(start.z, end.z, t0) + s0 * (sagAmount * 0.25);

      const p1x = THREE.MathUtils.lerp(start.x, end.x, t1) + s1 * vibe;
      const p1y = THREE.MathUtils.lerp(start.y, end.y, t1) - s1 * sagAmount;
      const p1z = THREE.MathUtils.lerp(start.z, end.z, t1) + s1 * (sagAmount * 0.25);

      const segMesh = this.ropeSegments[i];
      segMesh.position.set((p0x + p1x) * 0.5, (p0y + p1y) * 0.5, (p0z + p1z) * 0.5);

      this.tmpVecC.set(p1x - p0x, p1y - p0y, p1z - p0z);
      const segLen = Math.max(0.01, this.tmpVecC.length());
      this.tmpVecC.divideScalar(segLen);
      this.tmpQuat.setFromUnitVectors(this.upAxis, this.tmpVecC);
      segMesh.quaternion.copy(this.tmpQuat);
      segMesh.scale.set(1, segLen + 0.04, 1);
    }
  }

  private updateCamera(dt: number): void {
    const speed = this.vel.length();
    const baseDist = 22.0 + THREE.MathUtils.clamp(speed * 0.26, 0, 7.0);
    const orbitYaw = this.cameraYaw + 0.22; // natural off-axis 3/4 alpine perspective

    const halfW = getCliffHalfWidth(this.pos.y, this.stageCfg.summitHeight, this.mode);
    const cliffZ = getCliffSurfaceZ(this.pos.x, this.pos.y, halfW);

    const lookX = this.pos.x * 0.72;
    const lookY = Math.max(6.5, this.pos.y + 2.6);
    const lookZ = cliffZ + 0.8;

    const parallaxX = this.pointerNdc.x * 2.1;
    const parallaxY = this.pointerNdc.y * 1.1;

    const targetX = lookX + Math.sin(orbitYaw) * baseDist + parallaxX;
    const targetY = Math.max(8.5, this.pos.y + 4.4 - this.vel.y * 0.05 + parallaxY);
    const targetZ = lookZ + Math.cos(orbitYaw) * baseDist;

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, targetX, Math.min(1, dt * 4.2));
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetY, Math.min(1, dt * 4.5));
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetZ, Math.min(1, dt * 3.8));

    // Velocity-reactive FOV pull
    const targetFov = THREE.MathUtils.clamp(50 + speed * 0.34, 50, 58);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4));
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    }

    this.camera.lookAt(lookX, lookY, lookZ);
  }

  private tryAttachHook(ndc: THREE.Vector2): void {
    if (this.phase !== 'playing' || this.stunTimer > 0 || this.grappleCooldown > 0) return;
    const anchor = this.findAnchorUnderPointer(ndc, false);
    this.audio.playHookLaunch();

    if (anchor) {
      this.attachedAnchor = anchor;
      const dist3D = Math.max(PHYSICS_CONSTANTS.ROPE_MIN_LENGTH, this.pos.distanceTo(anchor.pos));
      this.ropeLength = Math.min(PHYSICS_CONSTANTS.ROPE_MAX_LENGTH, dist3D);
      this.audio.playLatch(anchor.kind === 'crumble');
      this.spawnBurst(anchor.pos, anchor.kind === 'crumble' ? 0x8be2ff : 0xffc83b, 7, 6.5);
    } else {
      // Bare rock bounce miss!
      this.raycaster.setFromCamera(ndc, this.camera);
      const halfW = getCliffHalfWidth(this.pos.y, this.stageCfg.summitHeight, this.mode);
      const planeZ = getCliffSurfaceZ(this.pos.x, this.pos.y, halfW) + 0.5;
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -planeZ);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(plane, hit)) {
        this.missTarget.copy(hit);
        this.missLineTimer = 0.14;
        this.audio.playClink();
        this.spawnBurst(hit, 0xffd02a, 5, 5.5);
      }
    }
  }

  private releaseHook(): void {
    if (!this.attachedAnchor) return;
    this.attachedAnchor = null;
    this.ropeTension = 0;
    this.grappleCooldown = PHYSICS_CONSTANTS.GRAPPLE_COOLDOWN;
  }

  /**
   * True 3D anchor picking via raycasting against actual anchor pick spheres.
   */
  private findAnchorUnderPointer(ndc: THREE.Vector2, forPreview: boolean): AnchorNode | null {
    this.raycaster.setFromCamera(ndc, this.camera);
    const validPickMeshes: THREE.Mesh[] = [];
    const pickMap = new Map<THREE.Object3D, AnchorNode>();

    for (const a of this.anchors) {
      if (a.broken) continue;
      const dist3D = a.pos.distanceTo(this.pos);
      if (
        dist3D > PHYSICS_CONSTANTS.MAX_GRAPPLE_REACH ||
        a.pos.y < this.pos.y - PHYSICS_CONSTANTS.MAX_GRAPPLE_BELOW
      ) {
        continue;
      }
      validPickMeshes.push(a.pickMesh);
      pickMap.set(a.pickMesh, a);
    }

    const hits = this.raycaster.intersectObjects(validPickMeshes, false);
    if (hits.length > 0) {
      return pickMap.get(hits[0].object) || null;
    }

    // Generous screen-space ray proximity fallback for smooth aiming in 3D perspective
    let best: AnchorNode | null = null;
    let bestDist = forPreview ? 3.2 : 2.6;
    for (const mesh of validPickMeshes) {
      const a = pickMap.get(mesh)!;
      const rayDist = this.raycaster.ray.distanceToPoint(a.pos);
      if (rayDist < bestDist) {
        bestDist = rayDist;
        best = a;
      }
    }
    return best;
  }

  private breakAnchor(a: AnchorNode): void {
    a.broken = true;
    a.group.visible = false;
    this.audio.playIceBreak();
    this.spawnBurst(a.pos, 0x8be2ff, 14, 10);
  }

  private triggerBoost(): void {
    if (this.phase !== 'playing' || this.stunTimer > 0 || this.boostCharge < 0.99) return;
    this.boostCharge = 0;
    this.jetFlash = 1.0;
    this.vel.y = Math.min(18, Math.max(this.vel.y + 11, 13));
    this.audio.playBoost();
    this.spawnBurst(this.pos, 0x3ef0ff, 12, 8);
    this.addCallout(this.pos, 'JET BOOST!', '#00c8ff');
  }

  private triggerGameOver(reason: string, category: DeathCategory): void {
    this.phase = 'gameover';
    this.deathReason = reason;
    this.deathCategory = category;
    this.releaseHook();
    this.audio.updateWind(0, false, false);
    this.audio.updateRopeTension(0, false);
    this.audio.playGameOver();
    this.saveBest();
    this.emitHud();
  }

  private saveBest(): void {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem(BEST_KEY, String(this.bestScore));
      } catch {
        // ignore storage errors
      }
    }
  }

  private spawnBurst(pos: THREE.Vector3, color: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4,
        (Math.random() - 0.5) * 1.4,
      )
        .normalize()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.worldGroup.add(mesh);
      this.particles.push({ mesh, vel, age: 0, life: 0.4 + Math.random() * 0.35, gravity: 22 });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.worldGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      const t = p.age / p.life;
      p.mesh.scale.setScalar(1 - t);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }
  }

  private addCallout(pos: THREE.Vector3, text: string, color: string): void {
    this.callouts.push({
      id: this.nextId++,
      pos: pos.clone().add(new THREE.Vector3(0, 1.5, 0)),
      text,
      color,
      age: 0,
      duration: 1.15,
    });
  }

  private updateCallouts(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.age += dt;
      c.pos.y += dt * 2.2;
      if (c.age >= c.duration) this.callouts.splice(i, 1);
    }
  }

  private showBanner(text: string, duration: number): void {
    this.banner = text;
    this.bannerTimer = duration;
  }

  private project(pos: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = pos.clone().project(this.camera);
    return {
      x: (v.x + 1) * 0.5,
      y: (-v.y + 1) * 0.5,
      visible: v.z >= -1 && v.z <= 1,
    };
  }

  private emitHud(): void {
    const survivorMarkers: SurvivorMarker[] = [];
    for (const s of this.survivors) {
      if (s.rescued) continue;
      const p = this.project(new THREE.Vector3(s.pos.x, s.pos.y + 2.4, s.pos.z));
      if (p.visible && p.x > 0.04 && p.x < 0.96 && p.y > 0.06 && p.y < 0.95) {
        survivorMarkers.push({
          id: s.id,
          screenX: p.x,
          screenY: p.y,
          label: 'HELP!',
          role: s.role,
        });
      }
    }

    const boulderWarnings: BoulderWarning[] = [];
    for (const b of this.boulders) {
      if (!b.active) {
        const hw = getCliffHalfWidth(this.pos.y + 12, this.stageCfg.summitHeight, this.mode);
        const bz = getCliffSurfaceZ(b.pos.x, this.pos.y + 12, hw) + 1.0;
        const p = this.project(new THREE.Vector3(b.pos.x, this.pos.y + 12, bz));
        if (p.visible) {
          boulderWarnings.push({
            id: b.id,
            screenX: THREE.MathUtils.clamp(p.x, 0.08, 0.92),
          });
        }
      }
    }

    const callouts: FloatingCallout[] = this.callouts
      .map((c) => {
        const p = this.project(c.pos);
        return {
          id: c.id,
          screenX: p.x,
          screenY: p.y,
          text: c.text,
          color: c.color,
          age: c.age,
          duration: c.duration,
        };
      })
      .filter((c) => c.screenY > 0.02 && c.screenY < 0.98);

    const speed = this.vel.length();
    const fallDanger = this.vel.y < -14 ? Math.min(1, (-this.vel.y - 14) / 12) : 0;
    const edgeDanger = this.dangerEdge ? 0.55 : 0;
    const dangerLevel = Math.min(1, Math.max(this.hurtFlash, edgeDanger, fallDanger));

    this.onHud({
      phase: this.phase,
      mode: this.mode,
      stageIndex: this.stageIndex,
      stageName: this.mode === 'endless' ? 'ENDLESS ASCENT' : this.stageCfg.name,
      altitude: Math.max(0, Math.round(this.maxReachedY)),
      currentAltitude: Math.max(0, Math.round(this.pos.y)),
      summitHeight: this.mode === 'endless' ? 0 : this.stageCfg.summitHeight,
      score: this.score,
      bestScore: this.bestScore,
      rescued: this.rescued,
      totalSurvivors: this.totalSurvivors,
      combo: this.combo,
      boostCharge: this.boostCharge,
      speed,
      maxSpeed: this.maxSpeed,
      ropeTension: this.ropeTension,
      isHooked: !!this.attachedAnchor,
      hp: this.hp,
      maxHp: this.maxHp,
      dangerLevel,
      dangerEdge: this.dangerEdge,
      boundsWarning: this.boundsWarning,
      muted: this.audio.isMuted(),
      banner: this.banner,
      deathReason: this.deathReason,
      deathCategory: this.deathCategory,
      survivorMarkers,
      boulderWarnings,
      callouts,
    });
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
  }

  private handlePointerMove = (e: PointerEvent): void => {
    this.updateNdc(e.clientX, e.clientY);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    this.updateNdc(e.clientX, e.clientY);
    this.pointerDown = true;
    this.tryAttachHook(this.pointerNdc);
  };

  private handlePointerUp = (): void => {
    if (this.pointerDown) {
      this.pointerDown = false;
      this.releaseHook();
    }
  };

  private handlePointerCancel = (): void => {
    this.pointerDown = false;
    this.releaseHook();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.phase === 'playing') {
      this.pause();
    }
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lastTime = performance.now();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    this.keys.add(e.code);
    if (e.code === 'Space') {
      e.preventDefault();
      this.triggerBoost();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === 'playing') this.pause();
      else if (this.phase === 'paused') this.resume();
    } else if (
      e.code === 'KeyR' &&
      (this.phase === 'playing' || this.phase === 'gameover' || this.phase === 'victory')
    ) {
      this.startGame(this.mode, this.stageIndex);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };
}

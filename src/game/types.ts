export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type GameMode = 'stage' | 'endless';

export type AnchorKind = 'solid' | 'crumble' | 'rock';

export type DeathCategory = 'fall' | 'boulder' | 'goat' | 'bounds' | null;

export interface StageConfig {
  id: number;
  name: string;
  subtitle: string;
  summitHeight: number;
  survivorCount: number;
  crumbleRatio: number;
  goatCount: number;
  boulderInterval: number;
  skyTop: string;
  skyBottom: string;
  rockColor: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  fogColor: string;
  fogDensity: number;
  snowColor: string;
  iceColor: string;
  foliageColor: string;
  peakColor: string;
  snowiness: number; // 0..1
}

export const STAGES: StageConfig[] = [
  {
    id: 0,
    name: 'PINECREST RIDGE',
    subtitle: 'Beginner Climb · 3 Survivors',
    summitHeight: 78,
    survivorCount: 3,
    crumbleRatio: 0.22,
    goatCount: 1,
    boulderInterval: 5.2,
    skyTop: '#1f6ec2',
    skyBottom: '#c9ecff',
    rockColor: 0x5d6878,
    sunColor: '#ffe8c2',
    sunIntensity: 2.05,
    hemiSky: '#bfe7ff',
    hemiGround: '#465d4f',
    fogColor: '#c2e6ff',
    fogDensity: 0.0046,
    snowColor: '#f5f9ff',
    iceColor: '#8ad8ff',
    foliageColor: '#2a6b4f',
    peakColor: '#6886a3',
    snowiness: 0.35,
  },
  {
    id: 1,
    name: "GOAT'S SPINE",
    subtitle: 'Crumbling Ice · 4 Survivors',
    summitHeight: 108,
    survivorCount: 4,
    crumbleRatio: 0.42,
    goatCount: 3,
    boulderInterval: 3.8,
    skyTop: '#2b589c',
    skyBottom: '#ffe1bd',
    rockColor: 0x5e5568,
    sunColor: '#ffb97a',
    sunIntensity: 1.95,
    hemiSky: '#9eb8f0',
    hemiGround: '#5f4d57',
    fogColor: '#ffd2a8',
    fogDensity: 0.0054,
    snowColor: '#fff1e6',
    iceColor: '#98cfff',
    foliageColor: '#275948',
    peakColor: '#756d8c',
    snowiness: 0.62,
  },
  {
    id: 2,
    name: 'GLACIER SPIRE',
    subtitle: 'Extreme Peak · 5 Survivors',
    summitHeight: 138,
    survivorCount: 5,
    crumbleRatio: 0.52,
    goatCount: 4,
    boulderInterval: 2.9,
    skyTop: '#19355c',
    skyBottom: '#9fd7f0',
    rockColor: 0x3d4e63,
    sunColor: '#e3f6ff',
    sunIntensity: 2.15,
    hemiSky: '#7ab9e8',
    hemiGround: '#324b66',
    fogColor: '#95cbe8',
    fogDensity: 0.0058,
    snowColor: '#eaf8ff',
    iceColor: '#6fd8ff',
    foliageColor: '#244d56',
    peakColor: '#4f789c',
    snowiness: 0.9,
  },
];

export interface SurvivorMarker {
  id: number;
  screenX: number;
  screenY: number;
  label: string;
  role: string;
}

export interface BoulderWarning {
  id: number;
  screenX: number; // 0..1
}

export interface FloatingCallout {
  id: number;
  screenX: number;
  screenY: number;
  text: string;
  color: string;
  age: number;
  duration: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  stageIndex: number;
  stageName: string;
  altitude: number;
  currentAltitude: number;
  summitHeight: number;
  score: number;
  bestScore: number;
  rescued: number;
  totalSurvivors: number;
  combo: number;
  boostCharge: number; // 0..1
  speed: number;
  maxSpeed: number;
  ropeTension: number; // 0..1
  isHooked: boolean;
  hp: number;
  maxHp: number;
  dangerLevel: number; // 0..1
  dangerEdge: boolean;
  boundsWarning: string | null;
  muted: boolean;
  banner: string | null;
  deathReason: string;
  deathCategory: DeathCategory;
  survivorMarkers: SurvivorMarker[];
  boulderWarnings: BoulderWarning[];
  callouts: FloatingCallout[];
}

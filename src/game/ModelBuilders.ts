import * as THREE from 'three';

function flatMat(
  color: THREE.ColorRepresentation,
  roughness = 0.78,
  metalness = 0.08,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

function vertexColorFlatMat(
  roughness = 0.85,
  metalness = 0.08,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness,
    metalness,
    flatShading: true,
  });
}

/**
 * Deterministic pseudo-random helper for consistent low-poly sculpting.
 */
function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Disposes all geometries, materials, and canvas textures inside an Object3D subtree.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  excludeGeos?: Set<THREE.BufferGeometry>,
): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      const geo = obj.geometry;
      if (geo && !disposedGeos.has(geo) && !excludeGeos?.has(geo)) {
        disposedGeos.add(geo);
        geo.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          if ('map' in mat && mat.map instanceof THREE.Texture) {
            mat.map.dispose();
          }
          mat.dispose();
        }
      }
    }
  });
}

export interface ClimberRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  scarfSegments: THREE.Group[];
  iceAxe: THREE.Group;
  jetFlame: THREE.Group;
  jetOuter: THREE.Mesh;
  jetInner: THREE.Mesh;
  jetLight: THREE.PointLight;
  tieInPoint: THREE.Vector3;
}

export function buildClimber(): ClimberRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const parkaMat = flatMat(0xff4e2a, 0.72);
  const parkaTrimMat = flatMat(0xd9381a, 0.78);
  const pantsMat = flatMat(0x28384d, 0.85);
  const skinMat = flatMat(0xf4c49c, 0.7);
  const helmetMat = flatMat(0xffd02a, 0.42, 0.14);
  const packMat = flatMat(0x2c6db5, 0.7);
  const packAccentMat = flatMat(0x1e4c82, 0.75);
  const bootMat = flatMat(0x20242c, 0.88);
  const metalMat = flatMat(0xc8d2dc, 0.3, 0.82);
  const harnessMat = flatMat(0x1d232b, 0.8);
  const goldMat = flatMat(0xffb703, 0.32, 0.75);
  const scarfMat = flatMat(0xffd02a, 0.78);

  // Tapered sculpted torso (broader shoulders, narrower waist)
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.32, 0.94, 7),
    parkaMat,
  );
  torso.scale.set(1.05, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  // Collar / parka shoulder yoke
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.43, 0.22, 7),
    parkaTrimMat,
  );
  collar.position.y = 0.42;
  collar.scale.set(1.02, 1, 0.78);
  collar.castShadow = true;
  body.add(collar);

  // Climbing harness belt + leg loops + front tie-in carabiner ring
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.12, 8),
    harnessMat,
  );
  belt.position.y = -0.32;
  belt.scale.set(1.04, 1, 0.76);
  belt.castShadow = true;
  body.add(belt);

  const tieInLoop = new THREE.Mesh(
    new THREE.TorusGeometry(0.09, 0.028, 6, 10),
    goldMat,
  );
  tieInLoop.position.set(0, -0.28, 0.29);
  tieInLoop.rotation.y = Math.PI * 0.5;
  body.add(tieInLoop);

  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.52, 0.06),
      harnessMat,
    );
    strap.position.set(side * 0.21, 0.1, 0.28);
    strap.rotation.z = side * 0.12;
    body.add(strap);
  }

  // Sculpted tapered backpack + jet thruster nozzle
  const pack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.32, 0.74, 6),
    packMat,
  );
  pack.scale.set(1.08, 1, 0.62);
  pack.position.set(0, 0.08, -0.36);
  pack.castShadow = true;
  body.add(pack);

  const packLid = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.16, 0.34),
    packAccentMat,
  );
  packLid.position.set(0, 0.44, -0.35);
  packLid.castShadow = true;
  body.add(packLid);

  const thrusterNozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.2, 0.24, 7),
    metalMat,
  );
  thrusterNozzle.position.set(0, -0.34, -0.38);
  thrusterNozzle.castShadow = true;
  body.add(thrusterNozzle);

  // Dual-cone layered glowing jet flame
  const jetFlame = new THREE.Group();
  jetFlame.position.set(0, -0.44, -0.38);
  jetFlame.visible = false;

  const jetOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 1.15, 7),
    new THREE.MeshBasicMaterial({
      color: 0x00c8ff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  jetOuter.rotation.x = Math.PI;
  jetOuter.position.y = -0.52;
  jetFlame.add(jetOuter);

  const jetInner = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.72, 6),
    new THREE.MeshBasicMaterial({
      color: 0xe6ffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    }),
  );
  jetInner.rotation.x = Math.PI;
  jetInner.position.y = -0.32;
  jetFlame.add(jetInner);

  const jetLight = new THREE.PointLight(0x3ef0ff, 2.2, 7.5);
  jetLight.position.set(0, -0.4, 0);
  jetFlame.add(jetLight);
  body.add(jetFlame);

  // Articulated 3-segment scarf trailing dynamically behind neck
  const scarfWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.28, 0.14, 7),
    scarfMat,
  );
  scarfWrap.position.set(0, 0.5, 0);
  scarfWrap.castShadow = true;
  body.add(scarfWrap);

  const scarfSegments: THREE.Group[] = [];
  let scarfParent: THREE.Object3D = body;
  for (let i = 0; i < 3; i++) {
    const segGroup = new THREE.Group();
    if (i === 0) {
      segGroup.position.set(0.12, 0.49, -0.24);
    } else {
      segGroup.position.set(0, 0, -0.34);
    }
    const width = 0.24 - i * 0.03;
    const segMesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.075, 0.36),
      i === 2 ? flatMat(0xffae1a, 0.8) : scarfMat,
    );
    segMesh.position.set(0, 0, -0.17);
    segMesh.castShadow = true;
    segGroup.add(segMesh);
    scarfParent.add(segGroup);
    scarfSegments.push(segGroup);
    scarfParent = segGroup;
  }

  // Head + goggles + climbing helmet + headlamp
  const head = new THREE.Group();
  head.position.set(0, 0.76, 0);
  body.add(head);

  const face = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.27, 0),
    skinMat,
  );
  face.scale.set(0.95, 1.0, 0.92);
  face.castShadow = true;
  head.add(face);

  const goggles = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.16, 0.16),
    flatMat(0x16222e, 0.2, 0.65),
  );
  goggles.position.set(0, 0.04, 0.21);
  head.add(goggles);

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.11, 0.06),
    new THREE.MeshStandardMaterial({
      color: 0x3ec8ff,
      emissive: 0x104c6e,
      emissiveIntensity: 0.35,
      roughness: 0.15,
      metalness: 0.85,
      flatShading: true,
    }),
  );
  visor.position.set(0, 0.04, 0.28);
  head.add(visor);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58),
    helmetMat,
  );
  helmet.position.set(0, 0.08, 0);
  helmet.castShadow = true;
  head.add(helmet);

  // Helmet headlamp with subtle emissive lens
  const headlampHousing = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.11, 0.11),
    bootMat,
  );
  headlampHousing.position.set(0, 0.23, 0.28);
  head.add(headlampHousing);

  const headlampLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.04, 6),
    new THREE.MeshStandardMaterial({
      color: 0xfff8d6,
      emissive: 0xffe484,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    }),
  );
  headlampLens.rotation.x = Math.PI / 2;
  headlampLens.position.set(0, 0.23, 0.34);
  head.add(headlampLens);

  // Arms with tapered sleeves & cuff rings
  const makeArm = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.48, 0.32, 0);

    const upper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135, 0.115, 0.42, 6),
      parkaMat,
    );
    upper.position.y = -0.18;
    upper.castShadow = true;
    g.add(upper);

    const elbowCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.08, 6),
      parkaTrimMat,
    );
    elbowCuff.position.y = -0.39;
    g.add(elbowCuff);

    const fore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.095, 0.32, 6),
      parkaMat,
    );
    fore.position.y = -0.55;
    fore.castShadow = true;
    g.add(fore);

    const glove = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      bootMat,
    );
    glove.position.y = -0.74;
    glove.castShadow = true;
    g.add(glove);

    body.add(g);
    return g;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Ice axe / grapple launcher held in right hand
  const iceAxe = new THREE.Group();
  iceAxe.position.set(0, -0.74, 0.12);
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.026, 0.72, 5),
    flatMat(0x3a4a5e, 0.5, 0.4),
  );
  shaft.rotation.x = Math.PI * 0.42;
  shaft.position.set(0, 0.04, 0.26);
  shaft.castShadow = true;
  iceAxe.add(shaft);

  const axeHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.065, 0.34, 4),
    metalMat,
  );
  axeHead.rotation.x = -Math.PI * 0.08;
  axeHead.position.set(0, -0.02, 0.58);
  axeHead.castShadow = true;
  iceAxe.add(axeHead);

  const launcherBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.055, 0.16, 6),
    goldMat,
  );
  launcherBarrel.rotation.x = Math.PI * 0.42;
  launcherBarrel.position.set(0, 0.08, 0.44);
  iceAxe.add(launcherBarrel);
  rightArm.add(iceAxe);

  // Legs with knee pads & cramponed boots
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.2, -0.44, 0);

    const legMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.115, 0.68, 6),
      pantsMat,
    );
    legMesh.position.y = -0.32;
    legMesh.castShadow = true;
    g.add(legMesh);

    const kneePad = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.14, 0.09),
      harnessMat,
    );
    kneePad.position.set(0, -0.36, 0.12);
    g.add(kneePad);

    const boot = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.2, 0.38),
      bootMat,
    );
    boot.position.set(0, -0.7, 0.06);
    boot.castShadow = true;
    g.add(boot);

    // Metallic crampon points under boot sole
    const cramponPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.04, 0.34),
      metalMat,
    );
    cramponPlate.position.set(0, -0.81, 0.07);
    g.add(cramponPlate);

    for (const sx of [-0.07, 0.07]) {
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.03, 0.1, 4),
        metalMat,
      );
      spike.rotation.x = Math.PI * 0.5;
      spike.position.set(sx, -0.78, 0.27);
      g.add(spike);
    }

    body.add(g);
    return g;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    scarfSegments,
    iceAxe,
    jetFlame,
    jetOuter,
    jetInner,
    jetLight,
    tieInPoint: new THREE.Vector3(0, -0.2, 0.28),
  };
}

export interface SurvivorRig {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  beacon: THREE.Mesh;
  signalBeam: THREE.Mesh;
  flareHalo: THREE.Mesh;
  flareLight: THREE.PointLight;
}

export function buildSurvivor(jacketColor: number): SurvivorRig {
  const root = new THREE.Group();

  // Tapered torso
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.3, 0.82, 7),
    flatMat(jacketColor, 0.72),
  );
  torso.scale.set(1.02, 1, 0.75);
  torso.position.y = 1.06;
  torso.castShadow = true;
  root.add(torso);

  const head = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.25, 0),
    flatMat(0xf5c8a0, 0.72),
  );
  head.position.y = 1.72;
  head.castShadow = true;
  root.add(head);

  const hat = new THREE.Mesh(
    new THREE.ConeGeometry(0.29, 0.4, 7),
    flatMat(0xffd02a, 0.78),
  );
  hat.position.y = 2.04;
  hat.castShadow = true;
  root.add(hat);

  const pom = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.08, 0),
    flatMat(0xffffff, 0.9),
  );
  pom.position.y = 2.26;
  pom.castShadow = true;
  root.add(pom);

  // Legs (two separate tapered legs casting shadows)
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.1, 0.68, 6),
      flatMat(0x283545, 0.85),
    );
    leg.position.set(side * 0.16, 0.34, 0);
    leg.castShadow = true;
    root.add(leg);
  }

  const makeArm = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.42, 1.38, 0);
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.09, 0.66, 6),
      flatMat(jacketColor, 0.72),
    );
    arm.position.y = 0.28;
    arm.castShadow = true;
    g.add(arm);
    const glove = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 0.16),
      flatMat(0x22272f, 0.85),
    );
    glove.position.y = 0.62;
    glove.castShadow = true;
    g.add(glove);
    root.add(g);
    return g;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // NOTE: Floating rectangular box ledge removed — GameEngine seats survivors
  // on sculpted rock outcrop ledges via buildOutcropLedge().

  // Rescue flare stick planted beside survivor
  const flareStick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.07, 0.56, 6),
    flatMat(0xd93829, 0.65),
  );
  flareStick.position.set(0.86, 0.28, 0.38);
  flareStick.rotation.z = -0.14;
  flareStick.castShadow = true;
  root.add(flareStick);

  // Glowing flare tip beacon
  const beacon = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.2, 0),
    new THREE.MeshBasicMaterial({ color: 0x3ef0a8 }),
  );
  beacon.position.set(0.9, 0.6, 0.38);
  root.add(beacon);

  // Pulsing outer glow halo
  const flareHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 8, 6),
    new THREE.MeshBasicMaterial({
      color: 0x3ef0a8,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  flareHalo.position.set(0.9, 0.6, 0.38);
  root.add(flareHalo);

  // Vertical translucent rescue signal beam
  const signalBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.42, 10.5, 7, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x3ef0a8,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  signalBeam.position.set(0.9, 5.7, 0.38);
  root.add(signalBeam);

  // Subtle warm/mint point light on surrounding rock & snow
  const flareLight = new THREE.PointLight(0x3ef0a8, 1.8, 9);
  flareLight.position.set(0.9, 1.1, 0.8);
  root.add(flareLight);

  return { root, leftArm, rightArm, beacon, signalBeam, flareHalo, flareLight };
}

export interface GoatRig {
  root: THREE.Group;
  headPivot: THREE.Group;
}

export function buildGoat(): GoatRig {
  const root = new THREE.Group();
  const fur = flatMat(0xece7de, 0.88);
  const underFur = flatMat(0xd6cfc3, 0.9);
  const hornMat = flatMat(0x4a3f37, 0.65, 0.12);
  const hoofMat = flatMat(0x23201e, 0.85);
  const eyeMat = flatMat(0x1b1918, 0.3);

  // Barrel chest body
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.16, 0.6, 0.56),
    fur,
  );
  body.position.set(0, 0.68, 0);
  body.castShadow = true;
  root.add(body);

  // Chest ruff
  const chest = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.32, 0),
    underFur,
  );
  chest.position.set(0.46, 0.68, 0);
  chest.scale.set(0.8, 1.0, 0.9);
  chest.castShadow = true;
  root.add(chest);

  // Short upright tail
  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.28, 5),
    fur,
  );
  tail.position.set(-0.62, 0.88, 0);
  tail.rotation.z = 0.65;
  tail.castShadow = true;
  root.add(tail);

  // Articulated head pivot for charge / headbutt telegraphing
  const headPivot = new THREE.Group();
  headPivot.position.set(0.52, 0.86, 0);
  root.add(headPivot);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.24, 0.36, 6),
    fur,
  );
  neck.position.set(0.12, 0.12, 0);
  neck.rotation.z = -0.35;
  neck.castShadow = true;
  headPivot.add(neck);

  const skull = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.36, 0.38),
    fur,
  );
  skull.position.set(0.24, 0.28, 0);
  skull.castShadow = true;
  headPivot.add(skull);

  // Tapered snout
  const snout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.16, 0.28, 5),
    underFur,
  );
  snout.rotation.z = -Math.PI * 0.5;
  snout.position.set(0.52, 0.22, 0);
  snout.castShadow = true;
  headPivot.add(snout);

  // Goatee beard
  const goatee = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.26, 4),
    underFur,
  );
  goatee.rotation.x = Math.PI;
  goatee.position.set(0.45, 0.04, 0);
  goatee.castShadow = true;
  headPivot.add(goatee);

  // Eyes
  for (const z of [-0.18, 0.18]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.06), eyeMat);
    eye.position.set(0.32, 0.34, z);
    headPivot.add(eye);
  }

  // Angled ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 4), underFur);
    ear.position.set(0.14, 0.36, side * 0.24);
    ear.rotation.x = side * 1.1;
    ear.rotation.z = 0.35;
    ear.castShadow = true;
    headPivot.add(ear);
  }

  // Curved 2-segment horns
  for (const side of [-1, 1]) {
    const hBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.07, 0.28, 5),
      hornMat,
    );
    hBase.position.set(0.18, 0.56, side * 0.12);
    hBase.rotation.z = 0.28;
    hBase.rotation.x = side * 0.15;
    hBase.castShadow = true;
    headPivot.add(hBase);

    const hTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.048, 0.28, 5),
      hornMat,
    );
    hTip.position.set(0.06, 0.72, side * 0.17);
    hTip.rotation.z = 0.85;
    hTip.rotation.x = side * 0.22;
    hTip.castShadow = true;
    headPivot.add(hTip);
  }

  // 4 legs + dark hooves (all cast shadows)
  for (const x of [-0.4, 0.4]) {
    for (const z of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.065, 0.42, 5),
        fur,
      );
      leg.position.set(x, 0.29, z);
      leg.castShadow = true;
      root.add(leg);

      const hoof = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.08, 0.12, 5),
        hoofMat,
      );
      hoof.position.set(x, 0.06, z);
      hoof.castShadow = true;
      root.add(hoof);
    }
  }

  return { root, headPivot };
}

export function buildBoulder(radius: number): THREE.Mesh {
  const baseGeo = new THREE.IcosahedronGeometry(radius, 1);
  const geo = baseGeo.toNonIndexed();
  baseGeo.dispose();

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const basalt = new THREE.Color(0x5a4338);
  const darkBasalt = new THREE.Color(0x3a2a24);
  const rustAmber = new THREE.Color(0xd96b27);
  const crimsonCrack = new THREE.Color(0xff4d2a);
  const temp = new THREE.Color();

  // Sculpt jagged facets using vertex coordinate hashing (keeps seams watertight)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const n = hash3(Math.round(nx * 20), Math.round(ny * 20), Math.round(nz * 20));
    const scale = 0.8 + n * 0.34;
    pos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  geo.computeVertexNormals();

  // Per-face vertex coloring with dark iron-brown basalt + warm amber/rust/crimson hazard fractures
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const band = Math.sin(cx * 3.1 + cy * 2.4 - cz * 2.8);
    const r = hash3(cx * 4.7, cy * 3.9, cz * 5.3);

    if (band > 0.68 || r > 0.82) {
      temp.copy(r > 0.88 ? crimsonCrack : rustAmber);
    } else if (band < -0.55) {
      temp.copy(darkBasalt);
    } else {
      temp.copy(basalt).lerp(rustAmber, Math.max(0, r - 0.55) * 0.65);
    }

    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = temp.r;
      colors[(i + k) * 3 + 1] = temp.g;
      colors[(i + k) * 3 + 2] = temp.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.14,
      emissive: 0x2b1208,
      emissiveIntensity: 0.22,
      flatShading: true,
    }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface HelicopterRig {
  root: THREE.Group;
  mainRotor: THREE.Object3D;
  tailRotor: THREE.Object3D;
  rotorBlurDisc: THREE.Mesh;
  strobeMesh: THREE.Mesh;
  strobeLight: THREE.PointLight;
  searchlight: THREE.Mesh;
}

export function buildHelicopter(): HelicopterRig {
  const root = new THREE.Group();
  const red = flatMat(0xff5a26, 0.42, 0.18);
  const white = flatMat(0xf4f8fc, 0.46, 0.12);
  const glass = new THREE.MeshStandardMaterial({
    color: 0x3ba8f5,
    roughness: 0.14,
    metalness: 0.72,
    flatShading: true,
  });
  const dark = flatMat(0x232933, 0.58, 0.35);

  // Main fuselage cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.85, 2.0), red);
  cabin.position.set(-0.1, 1.62, 0);
  cabin.castShadow = true;
  root.add(cabin);

  // Tapered nose cone
  const nose = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 1.05, 1.35, 6),
    red,
  );
  nose.rotation.z = -Math.PI * 0.5;
  nose.scale.set(0.86, 1, 0.94);
  nose.position.set(1.95, 1.48, 0);
  nose.castShadow = true;
  root.add(nose);

  // Rescue stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.38, 2.06), white);
  stripe.position.set(-0.1, 1.48, 0);
  stripe.castShadow = true;
  root.add(stripe);

  // Rounded cockpit canopy
  const cockpit = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 8, 6, 0, Math.PI, 0, Math.PI * 0.55),
    glass,
  );
  cockpit.rotation.y = Math.PI * 0.5;
  cockpit.scale.set(1.0, 0.9, 1.15);
  cockpit.position.set(1.15, 1.75, 0);
  cockpit.castShadow = true;
  root.add(cockpit);

  // Tapered tail boom
  const boom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.42, 4.1, 6),
    red,
  );
  boom.rotation.z = Math.PI * 0.5;
  boom.position.set(-3.5, 1.92, 0);
  boom.castShadow = true;
  root.add(boom);

  // Tail stabilizer fin
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.55, 0.22), white);
  fin.position.set(-5.35, 2.45, 0);
  fin.rotation.z = -0.22;
  fin.castShadow = true;
  root.add(fin);

  // Tail navigation strobe light
  const strobeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xff2e2e }),
  );
  strobeMesh.position.set(-5.5, 3.28, 0);
  root.add(strobeMesh);

  const strobeLight = new THREE.PointLight(0xff2e2e, 1.4, 7);
  strobeLight.position.copy(strobeMesh.position);
  root.add(strobeLight);

  // Landing skids + struts (all cast shadows)
  for (const z of [-0.95, 0.95]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.2), dark);
    skid.position.set(0.25, 0.16, z);
    skid.castShadow = true;
    root.add(skid);
    const strutF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.16), dark);
    strutF.position.set(1.1, 0.5, z);
    strutF.castShadow = true;
    root.add(strutF);
    const strutB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.16), dark);
    strutB.position.set(-0.85, 0.5, z);
    strutB.castShadow = true;
    root.add(strutB);
  }

  // Rescue winch arm & hanging cable
  const winchArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.9), dark);
  winchArm.position.set(0.35, 2.25, 1.25);
  winchArm.castShadow = true;
  root.add(winchArm);

  const winchCable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5),
    dark,
  );
  winchCable.position.set(0.35, 1.15, 1.55);
  root.add(winchCable);

  const winchHook = new THREE.Mesh(
    new THREE.TorusGeometry(0.1, 0.03, 5, 8),
    flatMat(0xffd02a, 0.3, 0.75),
  );
  winchHook.position.set(0.35, 0.05, 1.55);
  root.add(winchHook);

  // Volumetric nose searchlight cone sweeping the pad
  const searchlight = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 8.2, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  searchlight.position.set(2.3, 1.05, 0);
  searchlight.rotation.z = -0.35;
  searchlight.translateY(-4.1);
  root.add(searchlight);

  // Rotor hub mast + main rotor blades + translucent motion-blur disc
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.52, 7),
    dark,
  );
  mast.position.set(0, 2.68, 0);
  mast.castShadow = true;
  root.add(mast);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.18, 8),
    dark,
  );
  hub.position.set(0, 2.94, 0);
  hub.castShadow = true;
  root.add(hub);

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 2.98, 0);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.07, 0.38), dark);
  b1.castShadow = true;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.07, 9.2), dark);
  b2.castShadow = true;
  mainRotor.add(b1, b2);
  root.add(mainRotor);

  const rotorBlurDisc = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 4.6, 24),
    new THREE.MeshBasicMaterial({
      color: 0x1d2530,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  rotorBlurDisc.rotation.x = -Math.PI / 2;
  rotorBlurDisc.position.set(0, 2.96, 0);
  root.add(rotorBlurDisc);

  // Tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-5.45, 2.45, 0.28);
  const tb1 = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.13, 0.07), dark);
  tb1.castShadow = true;
  const tb2 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.75, 0.07), dark);
  tb2.castShadow = true;
  tailRotor.add(tb1, tb2);
  root.add(tailRotor);

  return { root, mainRotor, tailRotor, rotorBlurDisc, strobeMesh, strobeLight, searchlight };
}

export function buildPineTree(
  foliageColor = '#2a6b4f',
  snowColor = '#f5f9ff',
  snowiness = 0.35,
): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.32, 1.5, 6),
    flatMat(0x5c3e2a, 0.9),
  );
  trunk.position.y = 0.72;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  const baseCol = new THREE.Color(foliageColor);
  const tiers = Math.random() > 0.45 ? 4 : 3;
  const snowMat = flatMat(snowColor, 0.88);
  const twistOffset = Math.random() * Math.PI;

  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 1.42 - t * 0.82;
    const h = 1.75 - t * 0.45;
    const tierColor = baseCol.clone().offsetHSL(0, 0, t * 0.07);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 6),
      flatMat(tierColor, 0.86),
    );
    const yPos = 1.75 + i * 0.95;
    cone.position.y = yPos;
    cone.rotation.y = twistOffset + i * 0.52;
    cone.castShadow = true;
    cone.receiveShadow = true;
    g.add(cone);

    // Snow-cap overlay driven by stage snowiness
    if (snowiness > 0.12) {
      const capHeight = h * (0.28 + snowiness * 0.28);
      const capRadius = r * (0.34 + snowiness * 0.28);
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(capRadius, capHeight, 6),
        snowMat,
      );
      cap.position.y = yPos + (h - capHeight) * 0.52;
      cap.rotation.y = cone.rotation.y;
      cap.castShadow = true;
      g.add(cap);
    }
  }
  return g;
}

export function buildCloud(skyTint = '#c9ecff'): THREE.Group {
  const g = new THREE.Group();
  const topColor = new THREE.Color(0xffffff);
  const bottomColor = new THREE.Color(skyTint).lerp(new THREE.Color(0xffffff), 0.32);

  const puffCount = 3 + Math.floor(Math.random() * 3); // 3..5 varied puffs
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.9,
  });

  for (let i = 0; i < puffCount; i++) {
    const isCenter = i === 0;
    const radius = isCenter ? 2.1 + Math.random() * 0.5 : 1.2 + Math.random() * 0.8;
    const base = new THREE.DodecahedronGeometry(radius, 0);
    const geo = base.toNonIndexed();
    base.dispose();

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const temp = new THREE.Color();

    for (let v = 0; v < pos.count; v++) {
      let py = pos.getY(v);
      // Flatten underside so clouds sit horizontally in the alpine sky
      if (py < -radius * 0.2) {
        py = -radius * 0.2 + (py + radius * 0.2) * 0.28;
        pos.setY(v, py);
      }
      const blend = THREE.MathUtils.clamp((py / radius + 0.45) * 0.85, 0, 1);
      temp.copy(bottomColor).lerp(topColor, blend);
      colors[v * 3] = temp.r;
      colors[v * 3 + 1] = temp.g;
      colors[v * 3 + 2] = temp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    if (isCenter) {
      mesh.position.set(0, 0.2, 0);
    } else {
      const spread = (i % 2 === 0 ? 1 : -1) * (1.4 + i * 0.65);
      mesh.position.set(
        spread + (Math.random() - 0.5) * 0.8,
        -0.35 + (Math.random() - 0.25) * 0.9,
        (Math.random() - 0.5) * 1.1,
      );
    }
    g.add(mesh);
  }
  return g;
}

export interface AnchorVisual {
  group: THREE.Group;
  pickMesh: THREE.Mesh;
  ringMesh?: THREE.Mesh;
}

export function buildAnchorPiton(
  kind: 'solid' | 'crumble',
  rockColor = 0x5d6878,
  iceColor = '#8ad8ff',
): AnchorVisual {
  const group = new THREE.Group();

  if (kind === 'solid') {
    // Sculpted rocky handhold embedded in the cliff
    const holdGeo = new THREE.DodecahedronGeometry(0.95, 0);
    holdGeo.scale(1.15, 0.72, 0.75);
    const hold = new THREE.Mesh(holdGeo, flatMat(rockColor, 0.88));
    hold.castShadow = true;
    hold.receiveShadow = true;
    group.add(hold);

    // Subtle white climbing chalk smudge
    const chalk = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.44, 0),
      flatMat(0xf4f8fc, 0.95),
    );
    chalk.scale.set(1.2, 0.65, 0.35);
    chalk.position.set(0.18, 0.16, 0.52);
    group.add(chalk);

    // Hammered iron piton spike
    const piton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.12, 0.68, 5),
      flatMat(0x2f3640, 0.45, 0.78),
    );
    piton.rotation.x = Math.PI * 0.5;
    piton.position.set(0, -0.02, 0.58);
    piton.castShadow = true;
    group.add(piton);

    // Bright gold/amber reflective climbing ring for instant readability
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.085, 6, 12),
      new THREE.MeshStandardMaterial({
        color: 0xffc83b,
        emissive: 0x6b4500,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.85,
        flatShading: true,
      }),
    );
    ringMesh.position.set(0, -0.08, 0.84);
    ringMesh.castShadow = true;
    group.add(ringMesh);

    // Generous invisible pick sphere for responsive 3D raycasting
    const pickMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.75, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pickMesh.position.set(0, 0, 0.4);
    group.add(pickMesh);

    return { group, pickMesh, ringMesh };
  }

  // Crumble: translucent faceted glacial icicle cluster with fracture lines & cyan emissive
  const iceMat = new THREE.MeshStandardMaterial({
    color: iceColor,
    emissive: 0x16608a,
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.86,
    flatShading: true,
  });

  const coreGeo = new THREE.OctahedronGeometry(0.85, 0);
  coreGeo.scale(1.18, 0.9, 0.72);
  const core = new THREE.Mesh(coreGeo, iceMat);
  core.castShadow = true;
  group.add(core);

  // Hanging mini-icicles
  const icicleSpecs = [
    { x: -0.52, y: -0.58, z: 0.18, r: 0.19, h: 0.85, rz: 0.08 },
    { x: 0.06, y: -0.78, z: 0.28, r: 0.22, h: 1.12, rz: -0.04 },
    { x: 0.54, y: -0.52, z: 0.16, r: 0.16, h: 0.76, rz: -0.1 },
  ];
  for (const s of icicleSpecs) {
    const icicle = new THREE.Mesh(
      new THREE.ConeGeometry(s.r, s.h, 5),
      iceMat,
    );
    icicle.rotation.x = Math.PI;
    icicle.rotation.z = s.rz;
    icicle.position.set(s.x, s.y, s.z);
    icicle.castShadow = true;
    group.add(icicle);
  }

  // Fracture seam highlight bar
  const fracture = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.07, 0.12),
    new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.78 }),
  );
  fracture.rotation.z = -0.35;
  fracture.position.set(0, 0.08, 0.54);
  group.add(fracture);

  const pickMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.65, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pickMesh.position.set(0, 0, 0.3);
  group.add(pickMesh);

  return { group, pickMesh };
}

export function buildOutcropLedge(
  width: number,
  depth: number,
  rockColor: number | string,
  snowColor: string,
): THREE.Group {
  const g = new THREE.Group();

  // Tapered faceted rock corbel anchoring the ledge into the cliff face
  const corbelHeight = Math.max(1.2, depth * 0.85);
  const corbelGeo = new THREE.CylinderGeometry(
    width * 0.5,
    width * 0.22,
    corbelHeight,
    7,
    1,
  );
  corbelGeo.scale(1, 1, depth / Math.max(0.5, width));
  const corbelPos = corbelGeo.attributes.position;
  for (let i = 0; i < corbelPos.count; i++) {
    const vx = corbelPos.getX(i);
    const vy = corbelPos.getY(i);
    const vz = corbelPos.getZ(i);
    if (vy < corbelHeight * 0.42) {
      const jitter = (hash3(vx * 1.9, vy * 2.3, vz * 2.7) - 0.5) * 0.32;
      corbelPos.setX(i, vx * (1 + jitter * 0.4));
      corbelPos.setZ(i, vz * (1 + jitter * 0.5));
    }
  }
  corbelGeo.computeVertexNormals();

  const corbel = new THREE.Mesh(corbelGeo, flatMat(rockColor, 0.9));
  corbel.position.set(0, -corbelHeight * 0.5 - 0.14, 0);
  corbel.castShadow = true;
  corbel.receiveShadow = true;
  g.add(corbel);

  // Sculpted snow cap sitting cleanly on top of the corbel
  const capGeo = new THREE.CylinderGeometry(width * 0.52, width * 0.54, 0.42, 7);
  capGeo.scale(1, 1, (depth * 1.04) / Math.max(0.5, width));
  const cap = new THREE.Mesh(capGeo, flatMat(snowColor, 0.88));
  cap.position.set(0, -0.18, 0.04);
  cap.castShadow = true;
  cap.receiveShadow = true;
  g.add(cap);

  return g;
}

// Re-export helper so callers needing vertex-colored materials can reuse it
export { vertexColorFlatMat };

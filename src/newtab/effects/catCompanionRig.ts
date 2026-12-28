import type { CursorPetCoat, CursorPetSpecies } from '../../core/types';
import type { EffectRenderContext } from './cursorSimulators';
import { getPetSpeciesSpec, resolvePetPalette, type PetPalette, type PetSpeciesSpec } from './petSpecies';

const CAT_ELEV_RAD = (22 * Math.PI) / 180;
const CAT_SIN_EL = Math.sin(CAT_ELEV_RAD);
const CAT_COS_EL = Math.cos(CAT_ELEV_RAD);
const TAU = Math.PI * 2;

const RIG_SKULL: readonly [number, number, number] = [26, 20, 21.5];
const RIG_TAIL_N = 12;
const RIG_OUTLINE = 1.85;

const EAR_TIP_X = 15.5;
const EAR_TIP_Y = 41;
const EAR_TIP_Z = -2.5;
const EAR_H = 25;
const EAR_MELT = 2.0;

const CIRCLE_N = 48;
const CIRCLE_COS = new Float64Array(CIRCLE_N);
const CIRCLE_SIN = new Float64Array(CIRCLE_N);
for (let i = 0; i < CIRCLE_N; i++) {
  const a = (i / CIRCLE_N) * TAU;
  CIRCLE_COS[i] = Math.cos(a);
  CIRCLE_SIN[i] = Math.sin(a);
}

const MAX_BLOBS = 240;
const PART_BODY = 0;
const PART_LEG_START = 1;
const PART_TAIL = 5;
const PART_SKULL = 6;
const PART_EAR_L = 7;
const PART_EAR_R = 8;

const GRID_MAX_VAL = 30;
const GRID_PAD = 7;
const MAX_CELLS = 16384;

const TORTOISE_SCUTES: ReadonlyArray<readonly [number, number, number]> = (
  [
    [0.68, 0.0, 0.73],
    [0.0, 0.0, 1.0],
    [-0.68, 0.0, 0.73],
    [0.80, 0.50, 0.33],
    [0.29, 0.80, 0.53],
    [-0.29, 0.80, 0.53],
    [-0.80, 0.50, 0.33],
    [0.80, -0.50, 0.33],
    [0.29, -0.80, 0.53],
    [-0.29, -0.80, 0.53],
    [-0.80, -0.50, 0.33],
  ] as const
).map(([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l] as const;
});

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CatRigPose {
  root: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    pivotY: number;
    squash: number;
  };
  pelvis: { x: number; y: number; z: number; roll: number };
  chest: { x: number; y: number; z: number; roll: number };
  head: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };
  earL: { pitch: number; splay: number };
  earR: { pitch: number; splay: number };
  legFL: { x: number; y: number; z: number; curl: number };
  legFR: { x: number; y: number; z: number; curl: number };
  legBL: { x: number; y: number; z: number; curl: number };
  legBR: { x: number; y: number; z: number; curl: number };
  tail: {
    lift: number;
    side: number;
    curlUp: number;
    curlSide: number;
    wave: number;
    phase: number;
    ground: number;
  };
  eyes: {
    open: number;
    lookX: number;
    lookY: number;
    happy: number;
    dizzy: number;
    phase: number;
  };
  mouth: { open: number };
  shadow: { alpha: number; scale: number };
  throatPuff?: number;
  swim?: {
    wavePhase: number;
    waveAmp: number;
    finFlap: number;
    bank?: number;
  };
  denSubmerge?: number;
  spineWave?: {
    amp: number;
    phase: number;
  };
  prop?: {
    kind: 'bamboo' | 'yuzu' | 'tongue' | 'cheese' | 'pebble' | 'strawberry';
    amount: number;
  };
  wings?: {
    spread: number;
    flap: number;
    sweep: number;
  };
}

export type CatPalette = PetPalette;

export interface ResolvedCatRigData {
  spec: PetSpeciesSpec;
  pelvis: Vec3;
  chest: Vec3;
  mid: Vec3;
  neckCtl: Vec3;
  head: Vec3;
  snoutTip: Vec3 | null;
  throatCenter: Vec3 | null;
  vocalSacRad: number;
  horns: Array<{ pts: Vec3[]; r0: number; r1: number }>;
  beard: { base: Vec3; tip: Vec3; r0: number; r1: number } | null;
  eyeDomes: { left: Vec3; right: Vec3; radius: number } | null;
  manePts: Vec3[];
  swimSpinePts: Vec3[];
  wings: Array<{ side: 1 | -1; pts: Vec3[]; radii: number[] }>;
  headAxes: { x: Vec3; y: Vec3; z: Vec3 };
  earL: { base: Vec3; tip: Vec3 };
  earR: { base: Vec3; tip: Vec3 };
  tail: Vec3[];
  tailRadii: number[];
  legs: Array<{
    key: 'legFL' | 'legFR' | 'legBL' | 'legBR';
    isFront: boolean;
    side: 1 | -1;
    hip: Vec3;
    knee: Vec3;
    paw: Vec3;
    foot: Vec3;
    dir: Vec3;
  }>;
  upFactor: number;
  spineLen: number;
  backDir: Vec3;
  xfDir: (v: Vec3) => Vec3;
  xfVec: (v: Vec3) => Vec3;
  headPoint: (x: number, y: number, z: number) => Vec3;
}

export interface CatRenderExtras {
  swatSide: 1 | -1;
  isDoubleSwat: boolean;
  swatImpactAlpha: number;
  swatImpactProgress: number;
  shakeArcAlpha: number;
  meowMix: number;
  dizzyStarAlpha: number;
  dizzyStarPhase: number;
  speechText?: string;
  den?: {
    kind: 'pond' | 'anemone';
    open: number;
    phase: number;
    wide?: number;
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add3(a: Vec3, b: Vec3, scale = 1): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function norm3(v: Vec3, fallback: Vec3): Vec3 {
  const d = len3(v);
  return d > 1e-6 ? { x: v.x / d, y: v.y / d, z: v.z / d } : fallback;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
  };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function sampleQuad3(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const k = 1 - t;
  return {
    x: a.x * k * k + b.x * 2 * k * t + c.x * t * t,
    y: a.y * k * k + b.y * 2 * k * t + c.y * t * t,
    z: a.z * k * k + b.z * 2 * k * t + c.z * t * t,
  };
}

function rotateAxisAngle(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = dot3(v, axis) * (1 - c);
  const cr = cross3(axis, v);
  return {
    x: v.x * c + cr.x * s + axis.x * d,
    y: v.y * c + cr.y * s + axis.y * d,
    z: v.z * c + cr.z * s + axis.z * d,
  };
}

export function projectIsoPoint(p: Vec3): { x: number; y: number; depth: number } {
  return {
    x: p.x,
    y: p.z * CAT_SIN_EL - p.y * CAT_COS_EL,
    depth: p.z * CAT_COS_EL + p.y * CAT_SIN_EL,
  };
}

export function resolveFluidCatPalette(
  coat: CursorPetCoat,
  rc: EffectRenderContext,
  species: CursorPetSpecies = 'cat',
): CatPalette {
  return resolvePetPalette(species, coat, rc);
}

function createRootTransform(root: CatRigPose['root']) {
  const sq = clamp(root.squash, 0.4, 2);
  const invSq = 1 / Math.sqrt(sq);
  const piv = root.pivotY || 0;
  const cy = Math.cos(root.yaw);
  const sy = Math.sin(root.yaw);
  const cp = Math.cos(root.pitch);
  const sp = Math.sin(root.pitch);
  const cr = Math.cos(root.roll);
  const sr = Math.sin(root.roll);

  const rotate = (lx: number, ly: number, lz: number): Vec3 => {
    const rx = lx * cr - ly * sr;
    const ry = lx * sr + ly * cr;
    const py = ry * cp - lz * sp;
    const pz = ry * sp + lz * cp;
    return {
      x: rx * cy + pz * sy,
      y: py,
      z: -rx * sy + pz * cy,
    };
  };

  const tf = {
    lift: 0,
    dir: (v: Vec3) => rotate(v.x, v.y, v.z),
    vec: (v: Vec3) => rotate(v.x * invSq, v.y * sq, v.z * invSq),
    pt: (v: Vec3): Vec3 => {
      const r = rotate(v.x * invSq, v.y * sq - piv, v.z * invSq);
      return {
        x: r.x + root.x,
        y: r.y + piv + root.y + tf.lift,
        z: r.z + root.z,
      };
    },
  };
  return tf;
}

function solveTwoBoneIK(
  hip: Vec3,
  target: Vec3,
  l1: number,
  l2: number,
  poleHint: Vec3,
): { knee: Vec3; paw: Vec3 } {
  let delta = sub3(target, hip);
  let dist = len3(delta);
  const maxReach = (l1 + l2) * 0.985;
  let paw = target;
  if (dist > maxReach) {
    const ratio = Math.min(dist / maxReach, 1.7);
    l1 *= ratio;
    l2 *= ratio;
    if (dist > maxReach * 1.7) {
      paw = add3(hip, delta, (maxReach * 1.7) / dist);
      delta = sub3(paw, hip);
      dist = len3(delta);
    }
  }
  const dir = norm3(delta, v3(0, -1, 0));
  const effDist = Math.max(dist, Math.abs(l1 - l2) + 0.5);
  let bendAxis = add3(poleHint, dir, -dot3(poleHint, dir));
  if (len3(bendAxis) < 0.05) {
    bendAxis = add3(v3(0, 1, 0), dir, -dir.y);
  }
  bendAxis = norm3(bendAxis, v3(0, 1, 0));
  const cosLaw = clamp((l1 * l1 - l2 * l2 + effDist * effDist) / (2 * effDist), -l1, l1);
  const bendH = Math.sqrt(Math.max(0, l1 * l1 - cosLaw * cosLaw));
  return {
    knee: add3(add3(hip, dir, cosLaw), bendAxis, bendH),
    paw,
  };
}

function computeEarSlice(
  side: 1 | -1,
  ear: { pitch: number; splay: number },
  yOff: number,
  earSpec?: PetSpeciesSpec['ear'],
) {
  const tipX = earSpec?.tipX ?? EAR_TIP_X;
  const tipY = earSpec?.tipY ?? EAR_TIP_Y;
  const tipZ = earSpec?.tipZ ?? EAR_TIP_Z;
  const earH = earSpec?.height ?? EAR_H;
  const hScale = earH / EAR_H;
  const f = clamp(yOff / (34 * Math.max(0.65, hScale)), 0, 1);
  const sweepOut = 1 - Math.pow(1 - f, 1.9);
  const sweepIn = 1 - Math.pow(1 - f, 1.6);
  const sweepTh = 1 - Math.pow(1 - f, 1.5);
  const scale =
    earSpec?.style === 'pointed-horse'
      ? Math.max(0.55, Math.min(1.0, (earSpec?.height ?? EAR_H) / 14))
      : hScale;
  const widthScale =
    earSpec?.style === 'pointed-shiba'
      ? 1.06
      : earSpec?.style === 'pointed-wolf'
        ? 0.96
        : earSpec?.style === 'pointed-horse'
          ? 0.42 * mix(1.0, 0.72, Math.max(0, (f - 0.65) / 0.35)) * Math.min(1.0, scale)
          : 1.0;
  const o = 1 + 10.4 * Math.pow(sweepOut, 0.86) * widthScale;
  const inn = 1 + 12.5 * Math.pow(sweepIn, 0.86) * widthScale;
  const th = 1 + 9.5 * Math.pow(sweepTh, 0.86);

  const damp = smoothstep(-34 * hScale, -10 * hScale, -yOff);
  const rawX = tipX + (o - inn) * 0.5;
  const rawY = tipY - yOff;
  const rawZ = tipZ + 0.06 * yOff;
  const px = 15;
  const py = 13;
  const pz = -2;
  const a = -(ear.pitch || 0) * damp;
  const b = -(ear.splay || 0) * damp;

  let dx = rawX - px;
  let dy = rawY - py;
  let dz = rawZ - pz;
  const y1 = dy * Math.cos(a) - dz * Math.sin(a);
  dz = dy * Math.sin(a) + dz * Math.cos(a);
  dy = y1;
  const x1 = dx * Math.cos(b) - dy * Math.sin(b);
  dy = dx * Math.sin(b) + dy * Math.cos(b);
  dx = x1;

  return {
    x: side * (px + dx),
    y: py + dy,
    z: pz + dz,
    hw: (o + inn) * 0.5,
    th,
    a,
    b: side * b,
  };
}

function solveCatRig(pose: CatRigPose, speciesId: CursorPetSpecies = 'cat'): ResolvedCatRigData {
  const spec = getPetSpeciesSpec(speciesId);
  const xf = createRootTransform(pose.root);
  const pel = v3(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z);
  const ch = v3(pose.chest.x, pose.chest.y, pose.chest.z);
  const spineDelta = sub3(ch, pel);
  const spineDir = norm3(spineDelta, v3(0, 0, 1));
  const spineLen = len3(spineDelta);
  const upFactor = spec.locomotion === 'swimmer' ? 0 : smoothstep(0.05, 0.85, spineDir.y);

  const fwdFlat = norm3(v3(spineDelta.x, 0, Math.max(spineDelta.z, -6) + 9 + 6 * upFactor), v3(0, 0, 1));
  const sideFlat = v3(fwdFlat.z, 0, -fwdFlat.x);

  const makeSocket = (base: Vec3, side: 1 | -1, sx: number, sy: number, sz: number, roll: number): Vec3 => {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const lx = side * sx;
    const ly = -sy;
    const fx = lx * cr - ly * sr;
    const fy = lx * sr + ly * cr;
    return add3(add3(v3(base.x, base.y + fy, base.z), sideFlat, fx), fwdFlat, sz);
  };

  let backDir = v3(-fwdFlat.x * upFactor, 1 - upFactor, -fwdFlat.z * upFactor);
  backDir = norm3(add3(backDir, spineDir, -dot3(backDir, spineDir)), v3(0, 1, 0));
  const midLift = spec.locomotion === 'swimmer'
    ? 0.5
    : spec.id === 'cat' || spec.id === 'shiba' || spec.id === 'wolf'
      ? clamp(1.5 + (28 - spineLen) * 0.35, -2, 7)
      : clamp(0.4 + (26 - spineLen) * 0.2, -1.5, 4);
  let midLocal = add3(lerp3(pel, ch, 0.5), backDir, midLift);

  const swimWaveAmp = spec.locomotion === 'swimmer' ? (pose.swim?.waveAmp ?? 0.25) : 0;
  const swimWavePhase = spec.locomotion === 'swimmer' ? (pose.swim?.wavePhase ?? 0) : 0;
  const spineWaveAmp = spec.locomotion === 'sprawl' ? (pose.spineWave?.amp ?? 0) : 0;
  const spineWavePhase = spec.locomotion === 'sprawl' ? (pose.spineWave?.phase ?? 0) : 0;
  if (spec.locomotion === 'swimmer' && swimWaveAmp > 0.001) {
    const midWave = spec.isPredatorSwimmer ? 3.2 : 7.5;
    midLocal = add3(midLocal, sideFlat, Math.sin(swimWavePhase) * swimWaveAmp * midWave);
  } else if (spineWaveAmp > 0.001) {
    midLocal = add3(midLocal, sideFlat, -Math.sin(spineWavePhase - 1.1) * spineWaveAmp * 4.2);
  }

  const lowPt = Math.min(xf.pt(pel).y - pose.root.y, xf.pt(ch).y - pose.root.y);
  const sub = clamp(pose.denSubmerge ?? 0, 0, 1);
  // Disable ground anti-sink lift while submerged inside a pond/anemone den so Spyhop & Dabble truly plunge below water!
  xf.lift = sub > 0.1
    ? 0
    : spec.locomotion === 'swimmer'
      ? Math.max(0, 14 - lowPt)
      : Math.max(0, 8 - lowPt);

  // Head axes & pulled neck pivot
  const h = pose.head;
  const hyC = Math.cos(h.yaw);
  const hyS = Math.sin(h.yaw);
  const hpC = Math.cos(h.pitch);
  const hpS = Math.sin(h.pitch);
  const hrC = Math.cos(h.roll);
  const hrS = Math.sin(h.roll);
  const headRot = (vx: number, vy: number, vz: number): Vec3 => {
    const rx = vx * hrC - vy * hrS;
    const ry = vx * hrS + vy * hrC;
    const py = ry * hpC - vz * hpS;
    const pz = ry * hpS + vz * hpC;
    return {
      x: rx * hyC + pz * hyS,
      y: py,
      z: -rx * hyS + pz * hyC,
    };
  };

  const headAxX = xf.vec(headRot(0.8, 0, 0));
  const headAxY = xf.vec(headRot(0, 0.8, 0));
  const headAxZ = xf.vec(headRot(0, 0, 0.8));
  const headPos = xf.pt(lerp3(ch, v3(h.x, h.y, h.z), spec.headPull));
  const skullBottomY = Math.hypot(
    headAxX.y * spec.skullScale[0],
    headAxY.y * spec.skullScale[1],
    headAxZ.y * spec.skullScale[2],
  );
  headPos.y += Math.max(0, skullBottomY - (headPos.y - pose.root.y));

  const headPoint = (lx: number, ly: number, lz: number): Vec3 => ({
    x: headPos.x + headAxX.x * lx + headAxY.x * ly + headAxZ.x * lz,
    y: headPos.y + headAxX.y * lx + headAxY.y * ly + headAxZ.y * lz,
    z: headPos.z + headAxX.z * lx + headAxY.z * ly + headAxZ.z * lz,
  });

  const legs: ResolvedCatRigData['legs'] = [];
  if (spec.limb.hasLegs) {
    const solveLeg = (
      key: 'legFL' | 'legFR' | 'legBL' | 'legBR',
      side: 1 | -1,
      isFront: boolean,
      target: { x: number; y: number; z: number; curl: number },
    ) => {
      const hipW = spec.limb.hipWidth;
      const hipLocal = isFront
        ? makeSocket(ch, side, hipW, 5 + upFactor, 1 + 9.5 * upFactor, pose.chest.roll || 0)
        : makeSocket(pel, side, hipW + 0.5 + 2 * upFactor, 5 - 4 * upFactor, 2.5 * upFactor, pose.pelvis.roll || 0);
      const liftFactor = smoothstep(4, 16, target.y);
      const curl = clamp(target.curl || 0, 0, 1);
      const fwdDefault = norm3(add3(v3(0.1 * side, 0, 1), fwdFlat, 0.6), fwdFlat);
      const ankleTarget = v3(target.x, target.y + 4.6, target.z);
      const limbDir = norm3(sub3(ankleTarget, hipLocal), v3(0, -1, 0));
      const kneeCross = cross3(limbDir, sideFlat);
      const bendSign = isFront ? -1 : 1;
      const pole = add3(
        add3(
          v3(kneeCross.x * bendSign, kneeCross.y * bendSign, kneeCross.z * bendSign),
          isFront ? v3(0, 1, 0) : fwdFlat,
          0.7 * bendSign * dot3(limbDir, sideFlat) ** 2,
        ),
        sideFlat,
        (spec.limb.isWebbed ? 0.52 : 0.28) * side,
      );
      const solved = isFront
        ? solveTwoBoneIK(hipLocal, ankleTarget, spec.limb.upperLen, spec.limb.foreLen, pole)
        : solveTwoBoneIK(hipLocal, ankleTarget, spec.limb.thighLen, spec.limb.shinLen, pole);
      const shinForward = norm3(
        add3(norm3(sub3(solved.paw, solved.knee), v3(0, -1, 0)), fwdFlat, isFront ? 0.9 : 0),
        fwdDefault,
      );
      let footDir = norm3(lerp3(fwdDefault, shinForward, liftFactor * 0.85), fwdDefault);
      footDir = norm3(lerp3(footDir, v3(0, -1, -0.25), curl * 0.8), fwdDefault);
      const footPos = add3(solved.paw, footDir, spec.limb.isWebbed ? 2.4 : 1.8);
      footPos.y -= 0.2;
      legs.push({
        key,
        isFront,
        side,
        hip: xf.pt(hipLocal),
        knee: xf.pt(solved.knee),
        paw: xf.pt(solved.paw),
        foot: xf.pt(footPos),
        dir: footDir,
      });
    };
    if (!spec.limb.isBiped) {
      solveLeg('legFL', 1, true, pose.legFL);
      solveLeg('legFR', -1, true, pose.legFR);
    }
    solveLeg('legBL', 1, false, pose.legBL);
    solveLeg('legBR', -1, false, pose.legBR);
  }

  const wings: ResolvedCatRigData['wings'] = [];
  if (spec.hasWings) {
    const chWorld = xf.pt(ch);
    const midWorld = xf.pt(midLocal);
    const shoulderBase = lerp3(midWorld, chWorld, spec.id === 'penguin' ? 0.85 : 0.45);
    const wOut = xf.vec(v3(1, 0, 0));
    const wUp = xf.dir(v3(0, 1, 0));
    const wBack = xf.dir(v3(0, 0, -1));
    const wPose = pose.wings ?? { spread: 0, flap: 0, sweep: 0 };
    const spread = clamp(wPose.spread, 0, 1.25);
    const flap = clamp(wPose.flap, -1.2, 1.2);
    const sweep = clamp(wPose.sweep, -0.4, 1.2);
    const openT = clamp(spread, 0, 1);
    const shoulderOff = spec.id === 'penguin' ? 13.5 : 10.6;
    const lenMul = spec.id === 'penguin' ? 16.5 : 24.5;
    for (const side of [1, -1] as const) {
      if (spec.id === 'duck') {
        // Pitterpat duck.rs folded contour -> soar.rs broad gull-wing dihedral + forward wrist sweep so side flight reads unmistakably!
        const lenMulDuck = 40.0;
        const root = add3(add3(shoulderBase, wOut, side * mix(9.4, 11.2, openT)), wUp, mix(1.2, 6.2, openT));
        const foldOut = 2.8 + spread * lenMulDuck;
        // Keep soaring wings gracefully arched well above the back even during down-glide crossings
        const dihedralLift = 27.5 * openT;
        const flapAmp = 16.0 * openT;
        const dropY = mix(-3.6, dihedralLift, openT) + flap * flapAmp;
        const wristFwd = 10.5 * openT;
        const backShift = mix(15.5, 16.0 + sweep * 12.0, openT);
        const midPt = add3(
          add3(add3(root, wOut, side * (foldOut * 0.46)), wUp, Math.max(11.0 * openT, dropY * 0.68 + 6.0 * openT)),
          wBack,
          -wristFwd,
        );
        const tipPt = add3(add3(add3(root, wOut, side * foldOut), wUp, Math.max(16.0 * openT, dropY)), wBack, backShift);
        wings.push({
          side,
          pts: [root, midPt, tipPt],
          radii: openT > 0.35 ? [6.8, 9.2, 4.8] : [4.4, 5.2, 2.4],
        });
      } else {
        const root = add3(add3(shoulderBase, wOut, side * shoulderOff), wUp, -1.5);
        const outReach = 4.5 + spread * lenMul;
        const dropY = -12.5 * (1 - spread * 0.72) + flap * 10.5;
        const backShift = 5.0 + sweep * 9.5;
        const midPt = add3(add3(add3(root, wOut, side * (outReach * 0.50)), wUp, dropY * 0.55), wBack, backShift * 0.45);
        const tipPt = add3(add3(add3(root, wOut, side * outReach), wUp, dropY), wBack, backShift);
        wings.push({
          side,
          pts: [root, midPt, tipPt],
          radii: [5.0, 5.4, 2.8],
        });
      }
    }
  }

  // Articulated kinetic tail chain (omitted for tailless frogs; shaped fan for clownfish)
  const tailPts: Vec3[] = [];
  const tailRadii: number[] = [];
  if (spec.tail.enabled && spec.tail.len > 0) {
    const tailPose = pose.tail;
    const segLen = spec.tail.len / RIG_TAIL_N;
    const upAxis = v3(0, 1, 0);
    let tDir = v3(
      -fwdFlat.x * Math.cos(tailPose.lift),
      Math.sin(tailPose.lift),
      -fwdFlat.z * Math.cos(tailPose.lift),
    );
    let tNorm = v3(
      fwdFlat.x * Math.sin(tailPose.lift),
      Math.cos(tailPose.lift),
      fwdFlat.z * Math.sin(tailPose.lift),
    );
    tDir = xf.dir(rotateAxisAngle(tDir, upAxis, -tailPose.side));
    tNorm = xf.dir(rotateAxisAngle(tNorm, upAxis, -tailPose.side));
    const tailBackDist = spec.tail.style === 'caudal'
      ? -6
      : spec.tail.style === 'shark-crescent'
        ? -4
        : -9 - upFactor;
    const tailRootLocal = add3(
      add3(add3(pel, spineDir, tailBackDist), fwdFlat, spec.tail.style === 'shark-crescent' ? 0 : -3 - 7 * upFactor),
      backDir,
      spec.tail.style === 'caudal' || spec.tail.style === 'shark-crescent'
        ? 0
        : (spec.hasMane ? 5.5 : 3) * (1 - upFactor),
    );
    let tailRootW = xf.pt(tailRootLocal);
    if (spec.tail.style === 'shark-crescent' && swimWaveAmp > 0.001) {
      const sideW = xf.dir(sideFlat);
      tailRootW = add3(tailRootW, sideW, Math.sin(swimWavePhase) * swimWaveAmp * 2.4);
      const waveSlopeBack = (2.4 * Math.cos(swimWavePhase) * swimWaveAmp * 2.4) / Math.max(10, spineLen);
      tDir = norm3(add3(tDir, sideW, waveSlopeBack), tDir);
      tNorm = norm3(add3(tNorm, tDir, -dot3(tNorm, tDir)), tNorm);
    }
    tailPts.push(tailRootW);
    const evalTailR = (idx: number) => {
      const u = idx / RIG_TAIL_N;
      return u <= 0.5
        ? mix(spec.tail.r0, spec.tail.rMid, u * 2)
        : mix(spec.tail.rMid, spec.tail.r1, (u - 0.5) * 2);
    };
    const groundClamp = spec.locomotion === 'swimmer' ? 0 : clamp(tailPose.ground, 0, 1);
    if (groundClamp > 0) {
      tailPts[0].y = Math.max(tailPts[0].y, mix(tailPts[0].y, pose.root.y + evalTailR(0), groundClamp));
    }
    tailRadii.push(evalTailR(0));

    let prevWave = 0;
    let lastHoriz = { x: 0, z: 1 };
    {
      const dirHoriz = xf.dir(rotateAxisAngle(v3(-fwdFlat.x, 0, -fwdFlat.z), upAxis, -tailPose.side));
      const dh = Math.hypot(dirHoriz.x, dirHoriz.z);
      if (dh > 0.05) lastHoriz = { x: dirHoriz.x / dh, z: dirHoriz.z / dh };
    }

    for (let i = 1; i <= RIG_TAIL_N; i++) {
      const binorm = cross3(tNorm, tDir);
      const u = i / RIG_TAIL_N;
      const wave = (tailPose.wave || 0) * Math.sin((tailPose.phase || 0) - 3.6 * u) * (0.15 + 0.85 * u);
      const sideBend = (tailPose.curlSide || 0) / RIG_TAIL_N + (wave - prevWave);
      const pitchBend = (tailPose.curlUp || 0) / RIG_TAIL_N;
      prevWave = wave;

      const turned = norm3(add3(tDir, binorm, -Math.tan(clamp(sideBend, -1.2, 1.2))), tDir);
      const nextDir = norm3(add3(turned, tNorm, Math.sin(pitchBend) / Math.max(0.25, Math.cos(pitchBend))), tDir);
      tNorm = norm3(add3(tNorm, turned, -Math.sin(pitchBend) / Math.max(0.2, Math.cos(pitchBend))), tNorm);
      tDir = nextDir;
      tNorm = norm3(add3(tNorm, tDir, -dot3(tNorm, tDir)), tNorm);

      const prevPt = tailPts[i - 1];
      let nextPt = add3(prevPt, tDir, segLen);
      const floorR = pose.root.y + evalTailR(i);
      if (groundClamp > 0 && nextPt.y < floorR) {
        const rawPt = nextPt;
        const rawNorm = tNorm;
        const liftRatio = Math.min(1, (floorR - nextPt.y) / segLen);
        const clampedY = mix(nextPt.y, floorR, groundClamp);
        const dy = clamp(clampedY - prevPt.y, -segLen, segLen);
        const horizLen = Math.sqrt(Math.max(0.05, segLen * segLen - dy * dy));
        const bias = Math.max(0, 0.45 - (tDir.x * lastHoriz.x + tDir.z * lastHoriz.z));
        let hx = tDir.x + lastHoriz.x * bias;
        let hz = tDir.z + lastHoriz.z * bias;
        const hl = Math.hypot(hx, hz) || 1;
        hx /= hl;
        hz /= hl;
        nextPt = v3(prevPt.x + hx * horizLen, clampedY, prevPt.z + hz * horizLen);
        tDir = norm3(sub3(nextPt, prevPt), tDir);
        tNorm = norm3(add3(add3(tNorm, upAxis, 3 * liftRatio * groundClamp), tDir, -dot3(tNorm, tDir)), upAxis);
        if (groundClamp < 1) {
          nextPt = lerp3(rawPt, nextPt, groundClamp);
          tDir = norm3(sub3(nextPt, prevPt), tDir);
          tNorm = norm3(add3(lerp3(rawNorm, tNorm, groundClamp), tDir, -dot3(tNorm, tDir)), rawNorm);
        }
      }
      const hLen = Math.hypot(tDir.x, tDir.z);
      if (hLen > 0.05) {
        const mx = lastHoriz.x * (1 - hLen) + tDir.x;
        const mz = lastHoriz.z * (1 - hLen) + tDir.z;
        const ml = Math.hypot(mx, mz) || 1;
        lastHoriz = { x: mx / ml, z: mz / ml };
      }
      tailPts.push(nextPt);
      tailRadii.push(evalTailR(i));
    }
  }

  let earLAnchors: { base: Vec3; tip: Vec3 };
  let earRAnchors: { base: Vec3; tip: Vec3 };
  if (spec.ear.style.startsWith('pointed-')) {
    const earLBase = computeEarSlice(1, pose.earL, spec.ear.height, spec.ear);
    const earLTip = computeEarSlice(1, pose.earL, 0, spec.ear);
    const earRBase = computeEarSlice(-1, pose.earR, spec.ear.height, spec.ear);
    const earRTip = computeEarSlice(-1, pose.earR, 0, spec.ear);
    earLAnchors = {
      base: headPoint(earLBase.x, earLBase.y, earLBase.z),
      tip: headPoint(earLTip.x, earLTip.y, earLTip.z),
    };
    earRAnchors = {
      base: headPoint(earRBase.x, earRBase.y, earRBase.z),
      tip: headPoint(earRTip.x, earRTip.y, earRTip.z),
    };
  } else if (spec.ear.style.startsWith('side-')) {
    const droopY = spec.ear.style === 'side-sheep' ? -3.5 : spec.ear.style === 'side-cow' ? -1.5 : 1.5;
    const flapL = -(pose.earL.pitch || 0) * 6 + (pose.earL.splay || 0) * 4;
    const flapR = -(pose.earR.pitch || 0) * 6 + (pose.earR.splay || 0) * 4;
    earLAnchors = {
      base: headPoint(14.5, 9.5, -2),
      tip: headPoint(spec.ear.tipX, spec.ear.tipY + droopY + flapL, spec.ear.tipZ),
    };
    earRAnchors = {
      base: headPoint(-14.5, 9.5, -2),
      tip: headPoint(-spec.ear.tipX, spec.ear.tipY + droopY + flapR, spec.ear.tipZ),
    };
  } else if (spec.ear.style === 'bunny-long') {
    const foldL = clamp(pose.earL.pitch, -0.35, 1.25);
    const foldR = clamp(pose.earR.pitch, -0.35, 1.25);
    const splayL = clamp(pose.earL.splay, -0.35, 0.65);
    const splayR = clamp(pose.earR.splay, -0.35, 0.65);
    earLAnchors = {
      base: headPoint(8.2, 13.5, -2.5),
      tip: headPoint(
        10.5 + splayL * 11,
        mix(46.0, 20.5, smoothstep(0, 1.15, foldL)),
        mix(-4.5, -31.5, smoothstep(0, 1.15, foldL)),
      ),
    };
    earRAnchors = {
      base: headPoint(-8.2, 13.5, -2.5),
      tip: headPoint(
        -10.5 - splayR * 11,
        mix(46.0, 20.5, smoothstep(0, 1.15, foldR)),
        mix(-4.5, -31.5, smoothstep(0, 1.15, foldR)),
      ),
    };
  } else if (spec.ear.style === 'round-mouse') {
    earLAnchors = {
      base: headPoint(12.2, 12.5, -2.0),
      tip: headPoint(19.5 + pose.earL.splay * 3.0, 27.5 - pose.earL.pitch * 4.0, -5.5),
    };
    earRAnchors = {
      base: headPoint(-12.2, 12.5, -2.0),
      tip: headPoint(-19.5 - pose.earR.splay * 3.0, 27.5 - pose.earR.pitch * 4.0, -5.5),
    };
  } else if (spec.ear.style === 'axolotl-gills') {
    earLAnchors = {
      base: headPoint(17.5, 5.5, -1.5),
      tip: headPoint(28.5 + pose.earL.splay * 4.0, 12.0 + pose.earL.pitch * 3.5, -5.5),
    };
    earRAnchors = {
      base: headPoint(-17.5, 5.5, -1.5),
      tip: headPoint(-28.5 - pose.earR.splay * 4.0, 12.0 + pose.earR.pitch * 3.5, -5.5),
    };
  } else if (spec.ear.style === 'none') {
    earLAnchors = { base: headPoint(0, 10, 0), tip: headPoint(0, 18, 0) };
    earRAnchors = { base: headPoint(0, 10, 0), tip: headPoint(0, 18, 0) };
  } else if (spec.ear.style === 'round-bear') {
    earLAnchors = {
      base: headPoint(14.0, 14.5, -1.0),
      tip: headPoint(19.5 + pose.earL.splay * 2.5, 29.0 - pose.earL.pitch * 3.0, -2.2),
    };
    earRAnchors = {
      base: headPoint(-14.0, 14.5, -1.0),
      tip: headPoint(-19.5 - pose.earR.splay * 2.5, 29.0 - pose.earR.pitch * 3.0, -2.2),
    };
  } else if (spec.ear.style === 'round-capy') {
    earLAnchors = {
      base: headPoint(11.8, 12.2, -7.2),
      tip: headPoint(14.2 + pose.earL.splay * 1.5, 20.2 - pose.earL.pitch * 2.5, -10.2),
    };
    earRAnchors = {
      base: headPoint(-11.8, 12.2, -7.2),
      tip: headPoint(-14.2 - pose.earR.splay * 1.5, 20.2 - pose.earR.pitch * 2.5, -10.2),
    };
  } else if (spec.ear.style === 'gecko-ridge') {
    earLAnchors = {
      base: headPoint(11.0, 7.6, 4.2),
      tip: headPoint(12.2, 12.6, 4.6),
    };
    earRAnchors = {
      base: headPoint(-11.0, 7.6, 4.2),
      tip: headPoint(-12.2, 12.6, 4.6),
    };
  } else if (spec.ear.style === 'frog-eye-dome') {
    earLAnchors = {
      base: headPoint(14.5, 11.0, 4.0),
      tip: headPoint(16.5, 18.0, 5.0),
    };
    earRAnchors = {
      base: headPoint(-14.5, 11.0, 4.0),
      tip: headPoint(-16.5, 18.0, 5.0),
    };
  } else {
    const flap = pose.swim?.finFlap ?? 0;
    const bank = pose.swim?.bank ?? 0;
    const chWorld = xf.pt(ch);
    const finOut = xf.vec(v3(1, 0, 0));
    const finBack = xf.vec(v3(0, 0, -1));
    const finUp = xf.vec(v3(0, 1, 0));
    if (spec.isPredatorSwimmer) {
      earLAnchors = {
        base: add3(add3(chWorld, finOut, 14), finUp, -4),
        tip: add3(add3(add3(chWorld, finOut, 31), finBack, 14 + flap * 1.8), finUp, -5.5 + flap * 2.2 - bank * 7.5),
      };
      earRAnchors = {
        base: add3(add3(chWorld, finOut, -14), finUp, -4),
        tip: add3(add3(add3(chWorld, finOut, -31), finBack, 14 - flap * 1.8), finUp, -5.5 - flap * 2.2 + bank * 7.5),
      };
    } else {
      earLAnchors = {
        base: add3(add3(chWorld, finOut, 15), finUp, -3),
        tip: add3(add3(add3(chWorld, finOut, 26 + flap * 4.5), finBack, 10 + flap * 3.2), finUp, -4.5),
      };
      earRAnchors = {
        base: add3(add3(chWorld, finOut, -15), finUp, -3),
        tip: add3(add3(add3(chWorld, finOut, -26 - flap * 4.5), finBack, 10 - flap * 3.2), finUp, -4.5),
      };
    }
  }

  // Species optional appendages (snout tip, horns, beard, vocal sac, frog eye domes)
  const snoutTip = spec.snout.enabled
    ? headPoint(0, spec.snout.yOffset - 1.5, spec.snout.zOffset + spec.snout.len)
    : null;

  const horns: ResolvedCatRigData['horns'] = [];
  if (spec.hasHorns === 'goat') {
    for (const s of [1, -1] as const) {
      horns.push({
        pts: [
          headPoint(s * 8.2, 16.5, 1.5),
          headPoint(s * 10.5, 27.5, -5.5),
          headPoint(s * 13.5, 34.0, -15.5),
        ],
        r0: 3.8,
        r1: 1.7,
      });
    }
  } else if (spec.hasHorns === 'cow') {
    for (const s of [1, -1] as const) {
      horns.push({
        pts: [
          headPoint(s * 11.2, 15.5, 1.0),
          headPoint(s * 16.5, 21.5, -1.0),
          headPoint(s * 19.0, 26.8, 2.5),
        ],
        r0: 4.1,
        r1: 1.8,
      });
    }
  }

  const beard = spec.hasBeard
    ? {
        base: headPoint(0, -10.5, 21.0),
        tip: headPoint(0, -21.5, 20.5),
        r0: 4.8,
        r1: 1.7,
      }
    : null;

  const throatPuff = clamp(pose.throatPuff ?? 0, 0, 1.2);
  const throatCenter = spec.hasVocalSac ? headPoint(0, -10.5 - throatPuff * 4.5, 14.0) : null;
  const vocalSacRad = spec.hasVocalSac ? 10.2 + throatPuff * 9.8 : 0;

  const eyeDomes = spec.ear.style === 'frog-eye-dome'
    ? {
        left: headPoint(15.2, 14.0, 4.8),
        right: headPoint(-15.2, 14.0, 4.8),
        radius: 9.2,
      }
    : null;

  const neckCtlLocal = spec.hasMane
    ? add3(lerp3(ch, v3(h.x, h.y, h.z), 0.46), v3(0, 3.5, -2.0), 1)
    : add3(ch, spineDir, 6);
  const pelvisW = xf.pt(pel);
  const chestW = xf.pt(ch);
  const midW = xf.pt(midLocal);
  const manePts: Vec3[] = [];
  if (spec.hasMane) {
    const chUp = xf.dir(v3(0, 1, 0));
    const chBack = xf.dir(v3(0, 0, -1));
    const headPtFore = headPoint(0, 12.8, 7.2);
    const headPtPoll = headPoint(0, 15.2, -5.2);
    const neckBase = add3(chestW, chUp, 11.2);
    const neckMid = add3(lerp3(headPtPoll, neckBase, 0.48), chBack, 5.2);
    for (let i = 0; i <= 6; i++) {
      const u = i / 6;
      manePts.push(
        u < 0.28
          ? lerp3(headPtFore, headPtPoll, u / 0.28)
          : sampleQuad3(headPtPoll, neckMid, neckBase, (u - 0.28) / 0.72),
      );
    }
  }
  const swimSpinePts: Vec3[] = [];
  if (spec.locomotion === 'swimmer') {
    const waveScale = spec.isPredatorSwimmer ? 2.4 : 5.2;
    for (let i = 0; i <= 7; i++) {
      const u = i / 7;
      let pt = sampleQuad3(pelvisW, midW, chestW, u);
      if (swimWaveAmp > 0.001) {
        pt = add3(pt, xf.dir(sideFlat), Math.sin(swimWavePhase - u * 2.4) * swimWaveAmp * waveScale);
      }
      swimSpinePts.push(pt);
    }
  }

  return {
    spec,
    pelvis: pelvisW,
    chest: chestW,
    mid: midW,
    neckCtl: xf.pt(neckCtlLocal),
    head: headPos,
    snoutTip,
    throatCenter,
    vocalSacRad,
    horns,
    beard,
    eyeDomes,
    manePts,
    swimSpinePts,
    wings,
    headAxes: { x: headAxX, y: headAxY, z: headAxZ },
    earL: earLAnchors,
    earR: earRAnchors,
    tail: tailPts,
    tailRadii,
    legs,
    upFactor,
    spineLen,
    backDir: xf.dir(backDir),
    xfDir: xf.dir,
    xfVec: xf.vec,
    headPoint,
  };
}

interface BlobRange {
  part: number;
  start: number;
  end: number;
  rimKind: number;
}

export class CatSdfWorkspace {
  private blobCount = 0;
  private ranges: BlobRange[] = [];

  private partId = new Uint8Array(MAX_BLOBS);
  private bx = new Float64Array(MAX_BLOBS);
  private by = new Float64Array(MAX_BLOBS);
  private bDepth = new Float64Array(MAX_BLOBS);
  private worldY = new Float64Array(MAX_BLOBS);

  private m00 = new Float64Array(MAX_BLOBS);
  private m01 = new Float64Array(MAX_BLOBS);
  private m11 = new Float64Array(MAX_BLOBS);
  private m02 = new Float64Array(MAX_BLOBS);
  private m12 = new Float64Array(MAX_BLOBS);

  private inv00 = new Float64Array(MAX_BLOBS);
  private inv01 = new Float64Array(MAX_BLOBS);
  private inv11 = new Float64Array(MAX_BLOBS);
  private dzX = new Float64Array(MAX_BLOBS);
  private dzY = new Float64Array(MAX_BLOBS);
  private dzConst = new Float64Array(MAX_BLOBS);
  private boundR2 = new Float64Array(MAX_BLOBS);
  private avgR = new Float64Array(MAX_BLOBS);

  private shX = new Float64Array(MAX_BLOBS);
  private shZ = new Float64Array(MAX_BLOBS);
  private sh00 = new Float64Array(MAX_BLOBS);
  private sh01 = new Float64Array(MAX_BLOBS);
  private sh11 = new Float64Array(MAX_BLOBS);
  private shBound = new Float64Array(MAX_BLOBS);

  private hullX = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private hullY = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private hullSup = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private shSup = new Float64Array(MAX_BLOBS * CIRCLE_N);
  private edgeSup = new Float64Array(CIRCLE_N);

  private gridW = 0;
  private gridH = 0;
  private gridX0 = 0;
  private gridY0 = 0;
  private gridStep = 1.8;

  private partGrids = Array.from({ length: 9 }, () => new Float32Array(MAX_CELLS));
  private mergedGrid = new Float32Array(MAX_CELLS);
  private blurOrig = new Float32Array(MAX_CELLS);
  private blurTmp = new Float32Array(MAX_CELLS);
  private patchGridA = new Float32Array(MAX_CELLS);
  private patchGridB = new Float32Array(MAX_CELLS);
  private patchGridC = new Float32Array(MAX_CELLS);
  private patchGridD = new Float32Array(MAX_CELLS);
  private blobMinX = new Float32Array(MAX_BLOBS);
  private blobMaxX = new Float32Array(MAX_BLOBS);
  private blobMinY = new Float32Array(MAX_BLOBS);
  private blobMaxY = new Float32Array(MAX_BLOBS);
  private blobMinXPad = new Float32Array(MAX_BLOBS);
  private blobMaxXPad = new Float32Array(MAX_BLOBS);
  private tileBlobs: number[][] = [];
  private activeCells = new Int32Array(MAX_CELLS);
  private mPart = new Int8Array(MAX_CELLS);
  private mWx = new Float32Array(MAX_CELLS);
  private mWy = new Float32Array(MAX_CELLS);
  private mWz = new Float32Array(MAX_CELLS);
  private mU = new Float32Array(MAX_CELLS);
  private mV = new Float32Array(MAX_CELLS);
  private mW = new Float32Array(MAX_CELLS);
  private mN = new Float32Array(MAX_CELLS);
  private edgeTable = new Int32Array(MAX_CELLS * 2);
  private rimWeights = new Float32Array(1024);
  private rimScratch = new Float32Array(1024);
  private rimNx = new Float32Array(1024);
  private rimNy = new Float32Array(1024);

  private chestBlobIdx = 0;

  private pushCovBlob(
    part: number,
    p: Vec3,
    c00: number,
    c01: number,
    c02: number,
    c11: number,
    c12: number,
    c22: number,
    floorY: number | null,
  ): number {
    if (this.blobCount >= MAX_BLOBS) return this.blobCount - 1;
    const idx = this.blobCount++;
    if (floorY !== null) {
      const rY = Math.sqrt(Math.max(1e-4, c11));
      const hAbove = p.y - floorY;
      if (hAbove < rY) {
        const s = Math.max(0.3, hAbove / rY);
        const inv = Math.pow(s, -0.22);
        c01 *= s * inv;
        c12 *= s * inv;
        c11 *= s * s;
        c00 *= inv * inv;
        c02 *= inv * inv;
        c22 *= inv * inv;
      }
    }

    this.partId[idx] = part;
    this.worldY[idx] = p.y;
    this.bx[idx] = p.x;
    this.by[idx] = p.z * CAT_SIN_EL - p.y * CAT_COS_EL;
    this.bDepth[idx] = p.z * CAT_COS_EL + p.y * CAT_SIN_EL;

    const a00 = c00;
    const a01 = c02 * CAT_SIN_EL - c01 * CAT_COS_EL;
    const a11 = c22 * CAT_SIN_EL * CAT_SIN_EL - 2 * c12 * CAT_SIN_EL * CAT_COS_EL + c11 * CAT_COS_EL * CAT_COS_EL;
    const a02 = c02 * CAT_COS_EL + c01 * CAT_SIN_EL;
    const a12 = c22 * CAT_SIN_EL * CAT_COS_EL + c12 * (CAT_COS_EL * CAT_COS_EL - CAT_SIN_EL * CAT_SIN_EL) - c11 * CAT_SIN_EL * CAT_COS_EL;
    const a22 = c22 * CAT_COS_EL * CAT_COS_EL + 2 * c12 * CAT_SIN_EL * CAT_COS_EL + c11 * CAT_SIN_EL * CAT_SIN_EL;

    this.m00[idx] = a00;
    this.m01[idx] = a01;
    this.m11[idx] = a11;
    this.m02[idx] = a02;
    this.m12[idx] = a12;

    const det = Math.max(a00 * a11 - a01 * a01, 1e-4);
    this.inv00[idx] = a11 / det;
    this.inv01[idx] = -a01 / det;
    this.inv11[idx] = a00 / det;
    this.dzX[idx] = this.inv00[idx] * a02 + this.inv01[idx] * a12;
    this.dzY[idx] = this.inv01[idx] * a02 + this.inv11[idx] * a12;
    this.dzConst[idx] = Math.max(0, a22 - (this.dzX[idx] * a02 + this.dzY[idx] * a12));
    this.boundR2[idx] = a00 + a11 + 4.0;
    this.avgR[idx] = Math.sqrt((a00 + a11) * 0.5);

    const shDecay = Math.exp(-Math.max(0, p.y) / 34);
    const sx = 0.34 * shDecay;
    const sz = 0.13 * shDecay;
    const sd = 34 * (1 - shDecay);
    this.shX[idx] = p.x + 0.34 * sd;
    this.shZ[idx] = p.z + 0.13 * sd;
    this.sh00[idx] = c00 + 2 * sx * c01 + sx * sx * c11;
    this.sh01[idx] = c02 + sx * c12 + sz * c01 + sx * sz * c11;
    this.sh11[idx] = c22 + 2 * sz * c12 + sz * sz * c11;
    const shm = (this.sh00[idx] + this.sh11[idx]) * 0.5;
    const shd = Math.hypot((this.sh00[idx] - this.sh11[idx]) * 0.5, this.sh01[idx]);
    this.shBound[idx] = Math.sqrt(Math.max(0, part >= PART_EAR_L ? shm + shd : shm - shd));
    return idx;
  }

  private buildBlobs(rig: ResolvedCatRigData, pose: CatRigPose) {
    this.blobCount = 0;
    this.ranges.length = 0;

    const axX = rig.xfVec(v3(1, 0, 0));
    const axY = rig.xfVec(v3(0, 1, 0));
    const axZ = rig.xfVec(v3(0, 0, 1));
    const covMetric = (c0: keyof Vec3, c1: keyof Vec3) =>
      axX[c0] * axX[c1] + axY[c0] * axY[c1] + axZ[c0] * axZ[c1];
    const mm = [
      covMetric('x', 'x'),
      covMetric('x', 'y'),
      covMetric('x', 'z'),
      covMetric('y', 'y'),
      covMetric('y', 'z'),
      covMetric('z', 'z'),
    ];
    const floorY = pose.root.y;
    const pushSphere = (part: number, center: Vec3, radius: number, groundY: number | null = floorY) => {
      const r2 = radius * radius;
      return this.pushCovBlob(part, center, mm[0] * r2, mm[1] * r2, mm[2] * r2, mm[3] * r2, mm[4] * r2, mm[5] * r2, groundY);
    };
    const pushOriented = (
      part: number,
      center: Vec3,
      u0: Vec3,
      u1: Vec3,
      u2: Vec3,
      r0: number,
      r1: number,
      r2: number,
      groundY: number | null = null,
    ) => {
      const a0 = r0 * r0;
      const a1 = r1 * r1;
      const a2 = r2 * r2;
      return this.pushCovBlob(
        part,
        center,
        u0.x * u0.x * a0 + u1.x * u1.x * a1 + u2.x * u2.x * a2,
        u0.x * u0.y * a0 + u1.x * u1.y * a1 + u2.x * u2.y * a2,
        u0.x * u0.z * a0 + u1.x * u1.z * a1 + u2.x * u2.z * a2,
        u0.y * u0.y * a0 + u1.y * u1.y * a1 + u2.y * u2.y * a2,
        u0.y * u0.z * a0 + u1.y * u1.z * a1 + u2.y * u2.z * a2,
        u0.z * u0.z * a0 + u1.z * u1.z * a1 + u2.z * u2.z * a2,
        groundY,
      );
    };

    const spec = rig.spec;
    const up = rig.upFactor;
    const stretchScale = clamp(Math.pow(28 / Math.max(rig.spineLen, 8), 0.25), 0.93, 1.13);
    const rPelvis = mix(spec.bodyScale.pelvisR[0], spec.bodyScale.pelvisR[1], up) * stretchScale;
    const rMid = mix(spec.bodyScale.midR[0], spec.bodyScale.midR[1], up) * stretchScale;
    const rChest = mix(spec.bodyScale.chestR[0], spec.bodyScale.chestR[1], up) * stretchScale;
    const rNeck = mix(spec.bodyScale.neckR[0], spec.bodyScale.neckR[1], up);
    const torsoFwd = norm3(sub3(rig.chest, rig.pelvis), v3(0, 0, 1));
    const torsoSide = norm3(cross3(rig.backDir, torsoFwd), v3(1, 0, 0));

    // 1. Torso & Neck Spine (with species-specific shape tuning)
    const spineStart = this.blobCount;
    const swimGroundY = spec.locomotion === 'swimmer' ? null : floorY;
    for (let i = 0; i <= 7; i++) {
      const u = i / 7;
      let r = (1 - u) * (1 - u) * rPelvis + 2 * u * (1 - u) * rMid + u * u * rChest;
      const pt = spec.locomotion === 'swimmer' && rig.swimSpinePts[i]
        ? rig.swimSpinePts[i]
        : sampleQuad3(rig.pelvis, rig.mid, rig.chest, u);
      if (spec.id === 'frog') {
        const flattenAx = Math.max(1, r);
        pushOriented(
          PART_BODY,
          pt,
          torsoSide,
          rig.backDir,
          torsoFwd,
          flattenAx * 1.12,
          flattenAx * 0.72,
          flattenAx * 1.0,
          floorY,
        );
      } else {
        if (spec.locomotion === 'swimmer') {
          r = i === 0 ? rPelvis * 0.68 : i === 7 ? rChest * 0.92 : r;
          pushOriented(
            PART_BODY,
            pt,
            torsoSide,
            rig.backDir,
            torsoFwd,
            r * 0.76,
            r * 1.06,
            r * 1.0,
            null,
          );
        } else {
          pushSphere(PART_BODY, pt, r, swimGroundY);
        }
      }
    }
    this.chestBlobIdx = this.blobCount - 1;
    if (spec.locomotion !== 'swimmer') {
      for (let i = 1; i <= 5; i++) {
        const u = i / 5;
        const neckRad = mix(rChest, rNeck, Math.sqrt(u));
        if (spec.id === 'frog') {
          pushOriented(
            PART_BODY,
            sampleQuad3(rig.chest, rig.neckCtl, rig.head, u),
            torsoSide,
            rig.backDir,
            torsoFwd,
            neckRad * 1.1,
            neckRad * 0.74,
            neckRad,
            floorY,
          );
        } else {
          pushSphere(PART_BODY, sampleQuad3(rig.chest, rig.neckCtl, rig.head, u), neckRad);
        }
      }
    }

    // Species torso extras merged inside PART_BODY
    if (spec.hasRuff) {
      pushOriented(
        PART_BODY,
        add3(add3(rig.chest, torsoFwd, 5.5), rig.backDir, -4.5),
        torsoSide,
        rig.backDir,
        torsoFwd,
        10.5,
        10.5,
        8.5,
        floorY,
      );
    }
    if (spec.hasUdder) {
      pushSphere(PART_BODY, add3(rig.pelvis, rig.backDir, -11.5), 7.2, floorY);
    }
    if (spec.hasVocalSac && rig.throatCenter && rig.vocalSacRad > 2) {
      pushOriented(
        PART_BODY,
        rig.throatCenter,
        rig.headAxes.x,
        rig.headAxes.y,
        rig.headAxes.z,
        rig.vocalSacRad * 1.12,
        rig.vocalSacRad * 0.88,
        rig.vocalSacRad * 1.0,
        floorY,
      );
    }
    if (spec.hasFleece) {
      // Cloud wool ring clusters hugging torso, spine ridge, & shoulders so wool reads clearly from every angle
      const stations: ReadonlyArray<[number, number, number]> = [
        [0.12, 12.6, 7.8],
        [0.36, 15.0, 8.6],
        [0.62, 15.4, 8.8],
        [0.88, 13.0, 7.8],
      ];
      for (let sIdx = 0; sIdx < stations.length; sIdx++) {
        const [u, ringRad, puffR] = stations[sIdx];
        const center = sampleQuad3(rig.pelvis, rig.mid, rig.chest, u);
        for (let k = 0; k < 7; k++) {
          const ang = (k / 7) * TAU + (sIdx % 2 === 0 ? 0.15 : 0.62);
          const puffOff = add3(
            v3(rig.backDir.x * Math.cos(ang), rig.backDir.y * Math.cos(ang), rig.backDir.z * Math.cos(ang)),
            torsoSide,
            Math.sin(ang),
          );
          pushSphere(PART_BODY, add3(center, puffOff, ringRad), puffR, floorY);
        }
      }
      pushSphere(PART_BODY, add3(rig.chest, torsoFwd, 5.5), 9.4, floorY);
    }
    if (spec.hasFishFins) {
      // Rounded clownfish dorsal fins (front large + rear secondary) & anal fin
      const waveOff = (u: number) =>
        rig.spec.locomotion === 'swimmer'
          ? Math.sin((pose.swim?.wavePhase ?? 0) - u * 2.4) * (pose.swim?.waveAmp ?? 0.25) * 5.2
          : 0;
      const pushBlade = (u0: number, u1: number, dirSign: 1 | -1, h0: number, h1: number, r0: number, r1: number, steps: number) => {
        for (let s = 0; s < steps; s++) {
          const t = s / Math.max(1, steps - 1);
          const u = mix(u0, u1, t);
          const spinePt = add3(sampleQuad3(rig.pelvis, rig.mid, rig.chest, u), torsoSide, waveOff(u));
          const finC = add3(spinePt, rig.backDir, dirSign * mix(h0, h1, Math.sin(Math.PI * t) * 0.45 + 0.55));
          pushOriented(
            PART_BODY,
            finC,
            torsoSide,
            rig.backDir,
            torsoFwd,
            mix(2.3, 1.8, t),
            mix(r0, r1, t),
            mix(r0, r1, t) * 0.92,
            null,
          );
        }
      };
      pushBlade(0.46, 0.84, 1, 16.5, 22.5, 5.5, 6.2, 5);
      pushBlade(0.14, 0.40, 1, 12.5, 16.5, 4.4, 5.2, 3);
      pushBlade(0.18, 0.42, -1, 11.5, 14.5, 4.2, 4.8, 3);
    }
    if (spec.hasSharkFins) {
      const waveOff = (u: number) =>
        rig.spec.locomotion === 'swimmer'
          ? Math.sin((pose.swim?.wavePhase ?? 0) - u * 2.4) * (pose.swim?.waveAmp ?? 0.25) * 2.4
          : 0;
      const dorsalSteps = 6;
      for (let s = 0; s < dorsalSteps; s++) {
        const t = s / (dorsalSteps - 1);
        const u = mix(0.45, 0.72, 1 - t * 0.45);
        const spinePt = add3(sampleQuad3(rig.pelvis, rig.mid, rig.chest, u), torsoSide, waveOff(u));
        const finC = add3(spinePt, rig.backDir, mix(12.5, 29.0, t));
        pushOriented(
          PART_BODY,
          finC,
          torsoSide,
          rig.backDir,
          torsoFwd,
          mix(2.6, 1.4, t),
          mix(6.8, 3.0, t),
          mix(9.0, 3.4, t),
          null,
        );
      }
      // Small secondary rear dorsal fin
      const rearPt = add3(sampleQuad3(rig.pelvis, rig.mid, rig.chest, 0.14), torsoSide, waveOff(0.14));
      pushOriented(PART_BODY, add3(rearPt, rig.backDir, 12.2), torsoSide, rig.backDir, torsoFwd, 1.6, 4.2, 4.4, null);
    }
    if (spec.hasShell) {
      // Pitterpat tortoise.rs: DOME [vec3(-0.070,0,0.270), vec3(0.265,0.240,0.195)] -> width ~20.5, height ~16.5, len ~22.5
      // Plastron at z=0.205 (y ~ 16.4, r_z = 4.4 -> bottom ~ 12.0 above ground)
      const shellC = add3(lerp3(rig.pelvis, rig.chest, 0.46), rig.backDir, 5.2);
      pushOriented(PART_BODY, shellC, torsoSide, rig.backDir, torsoFwd, 20.5, 16.5, 22.8, floorY);
      const plastronC = add3(lerp3(rig.pelvis, rig.chest, 0.46), rig.backDir, -1.6);
      pushOriented(PART_BODY, plastronC, torsoSide, rig.backDir, torsoFwd, 21.8, 4.0, 24.4, floorY);
    }
    if (spec.hasMane && rig.manePts.length > 0) {
      for (let m = 0; m < rig.manePts.length; m++) {
        const u = m / Math.max(1, rig.manePts.length - 1);
        const rad = m === 0 ? 4.4 : mix(5.4, 6.2, Math.sin(u * Math.PI));
        pushSphere(PART_BODY, rig.manePts[m], rad, floorY);
      }
    }
    this.ranges.push({ part: PART_BODY, start: spineStart, end: this.blobCount - 1, rimKind: 0 });

    // 2. Biped Wings (duck / penguin inside PART_LEG_START + 0..1) + Legs & Feet (inside PART_LEG_START..+3)
    for (let wi = 0; wi < rig.wings.length && wi < 2; wi++) {
      const wg = rig.wings[wi];
      const wingPart = PART_LEG_START + wi;
      const start = this.blobCount;
      const [p0, p1, p2] = wg.pts;
      const wDir = norm3(sub3(p2, p0), torsoSide);
      const wFlat = spec.id === 'duck' ? norm3(cross3(torsoFwd, wDir), rig.backDir) : rig.backDir;
      const wWidth = spec.id === 'duck' ? norm3(cross3(wDir, wFlat), torsoFwd) : norm3(cross3(wDir, wFlat), torsoFwd);
      const segs = spec.id === 'duck' ? 6 : 5;
      for (let s = 0; s < segs; s++) {
        const u = s / (segs - 1);
        const pt = sampleQuad3(p0, p1, p2, u);
        const rRad = u < 0.5 ? mix(wg.radii[0], wg.radii[1], u * 2) : mix(wg.radii[1], wg.radii[2], (u - 0.5) * 2);
        pushOriented(
          wingPart,
          pt,
          wDir,
          wFlat,
          wWidth,
          rRad * (spec.id === 'duck' ? 1.28 : 1.12),
          rRad * (spec.id === 'duck' ? 0.56 : 0.45),
          rRad * (spec.id === 'duck' ? 1.12 : 0.96),
          floorY,
        );
      }
      this.ranges.push({ part: wingPart, start, end: this.blobCount - 1, rimKind: 4 });
    }

    for (let li = 0; li < rig.legs.length; li++) {
      const lg = rig.legs[li];
      const legPart = spec.limb.isBiped ? PART_LEG_START + 2 + li : PART_LEG_START + li;
      const hipRoot = lerp3(lg.hip, lg.isFront ? rig.chest : rig.pelvis, 0.22);
      const kneeCtrl = v3(
        lg.knee.x * 1.7 - (lg.hip.x + lg.paw.x) * 0.35,
        lg.knee.y * 1.7 - (lg.hip.y + lg.paw.y) * 0.35,
        lg.knee.z * 1.7 - (lg.hip.z + lg.paw.z) * 0.35,
      );
      const legR = lg.isFront ? spec.limb.frontR : spec.limb.hindR;
      const rTop = lg.isFront ? legR[0] : mix(legR[0], legR[0] * 1.25, up);
      const rMid = lg.isFront ? legR[1] : mix(legR[1], legR[1] * 1.18, up);
      const rPaw = legR[2];
      const start = this.blobCount;
      for (let s = 0; s <= 5; s++) {
        const u = s / 5;
        const rad = (1 - u) * (1 - u) * rTop + 2 * u * (1 - u) * rMid + u * u * rPaw;
        pushSphere(legPart, sampleQuad3(hipRoot, kneeCtrl, lg.paw, u), rad);
      }
      const fForward = rig.xfVec(lg.dir);
      const fSide = rig.xfVec(norm3(cross3(v3(0, 1, 0), lg.dir), v3(1, 0, 0)));
      const [fs0, fs1, fs2] = spec.limb.footScale;
      const f0 = fs0 * fs0;
      const f1 = fs1 * fs1 - f0;
      const f2 = fs2 * fs2 - f0;
      this.pushCovBlob(
        legPart,
        lg.foot,
        mm[0] * f0 + fForward.x * fForward.x * f1 + fSide.x * fSide.x * f2,
        mm[1] * f0 + fForward.x * fForward.y * f1 + fSide.x * fSide.y * f2,
        mm[2] * f0 + fForward.x * fForward.z * f1 + fSide.x * fSide.z * f2,
        mm[3] * f0 + fForward.y * fForward.y * f1 + fSide.y * fSide.y * f2,
        mm[4] * f0 + fForward.y * fForward.z * f1 + fSide.y * fSide.z * f2,
        mm[5] * f0 + fForward.z * fForward.z * f1 + fSide.z * fSide.z * f2,
        floorY,
      );
      if (spec.isGeckoToes) {
        const toeCenter = add3(lg.foot, fForward, 2.7);
        pushSphere(legPart, toeCenter, 2.15, floorY);
        pushSphere(legPart, add3(lg.foot, add3(fForward, fSide, 1.55), 1.8), 2.05, floorY);
        pushSphere(legPart, add3(lg.foot, add3(fForward, fSide, -1.55), 1.8), 2.05, floorY);
      }
      this.ranges.push({ part: legPart, start, end: this.blobCount - 1, rimKind: 1 });
    }

    // 3. Articulated Tail / Caudal Fin (skipped when tailless e.g. frog)
    if (rig.tail.length > 0) {
      const tailStart = this.blobCount;
      if (spec.tail.style === 'caudal') {
        for (let i = 0; i < rig.tail.length; i++) {
          const u = i / Math.max(1, rig.tail.length - 1);
          const pt = rig.tail[i];
          const prev = rig.tail[Math.max(0, i - 1)];
          const next = rig.tail[Math.min(rig.tail.length - 1, i + 1)];
          const tang = norm3(sub3(next, prev), torsoFwd);
          const sideT = norm3(cross3(rig.backDir, tang), torsoSide);
          const upT = norm3(cross3(tang, sideT), rig.backDir);
          const rVert = rig.tailRadii[i];
          const rLat = mix(3.4, 2.2, u);
          pushOriented(PART_TAIL, pt, sideT, upT, tang, rLat, rVert, mix(4.2, 5.8, u), null);
          if (u > 0.35 && i % 2 === 1) {
            const lobeSpread = mix(3.0, 6.2, u);
            pushOriented(PART_TAIL, add3(pt, upT, lobeSpread), sideT, upT, tang, rLat * 0.85, rVert * 0.65, 5.0, null);
            pushOriented(PART_TAIL, add3(pt, upT, -lobeSpread), sideT, upT, tang, rLat * 0.85, rVert * 0.65, 5.0, null);
          }
        }
      } else if (spec.tail.style === 'shark-crescent') {
        const tailN = rig.tail.length;
        const forkIdx = Math.max(1, Math.floor((tailN - 1) * 0.72));
        for (let i = 0; i <= forkIdx; i++) {
          const u = i / Math.max(1, tailN - 1);
          const pt = rig.tail[i];
          const prev = rig.tail[Math.max(0, i - 1)];
          const next = rig.tail[Math.min(tailN - 1, i + 1)];
          const tang = norm3(sub3(next, prev), torsoFwd);
          const sideT = norm3(cross3(rig.backDir, tang), torsoSide);
          const upT = norm3(cross3(tang, sideT), rig.backDir);
          const rBase = mix(rig.tailRadii[i], 3.1, u * 0.45);
          const rLat = mix(5.8, 2.1, u);
          pushOriented(PART_TAIL, pt, sideT, upT, tang, rLat, rBase, 4.6, null);
          if (i < forkIdx) {
            const p0 = rig.tail[Math.max(0, i - 1)];
            const p1 = rig.tail[i];
            const p2 = rig.tail[i + 1];
            const p3 = rig.tail[Math.min(tailN - 1, i + 2)];
            const midPt = v3(
              (9 * (p1.x + p2.x) - p0.x - p3.x) / 16,
              (9 * (p1.y + p2.y) - p0.y - p3.y) / 16,
              (9 * (p1.z + p2.z) - p0.z - p3.z) / 16,
            );
            const uMid = (i + 0.5) / Math.max(1, tailN - 1);
            const rMid = mix((rig.tailRadii[i] + rig.tailRadii[i + 1]) * 0.5, 3.1, uMid * 0.45);
            pushOriented(PART_TAIL, midPt, sideT, upT, tang, mix(5.8, 2.1, uMid), rMid, 4.4, null);
          }
        }
        this.ranges.push({ part: PART_TAIL, start: tailStart, end: this.blobCount - 1, rimKind: 1 });

        // Separate smooth crescent caudal fluke lobes so stampCapsule never zig-zags across the fork
        const forkPt = rig.tail[forkIdx];
        const fPrev = rig.tail[Math.max(0, forkIdx - 1)];
        const fNext = rig.tail[Math.min(tailN - 1, forkIdx + 1)];
        const fTang = norm3(sub3(fNext, fPrev), torsoFwd);
        const fSide = norm3(cross3(rig.backDir, fTang), torsoSide);
        const fUp = norm3(cross3(fTang, fSide), rig.backDir);

        const upperStart = this.blobCount;
        const upSteps = 6;
        for (let s = 0; s < upSteps; s++) {
          const t = s / (upSteps - 1);
          const backDist = 17.5 * Math.pow(t, 1.15);
          const upDist = 22.0 * Math.sin(t * Math.PI * 0.56);
          const lobePt = add3(add3(forkPt, fTang, backDist), fUp, upDist);
          pushOriented(PART_TAIL, lobePt, fSide, fUp, fTang, mix(2.5, 1.15, t), mix(5.4, 1.9, t), mix(5.8, 2.2, t), null);
        }
        this.ranges.push({ part: PART_TAIL, start: upperStart, end: this.blobCount - 1, rimKind: 0 });

        const lowerStart = this.blobCount;
        const loSteps = 5;
        for (let s = 0; s < loSteps; s++) {
          const t = s / (loSteps - 1);
          const backDist = 13.0 * Math.pow(t, 1.15);
          const dnDist = 14.2 * Math.sin(t * Math.PI * 0.55);
          const lobePt = add3(add3(forkPt, fTang, backDist), fUp, -dnDist);
          pushOriented(PART_TAIL, lobePt, fSide, fUp, fTang, mix(2.3, 1.15, t), mix(4.8, 1.75, t), mix(5.2, 2.0, t), null);
        }
        this.ranges.push({ part: PART_TAIL, start: lowerStart, end: this.blobCount - 1, rimKind: 0 });
      } else if (spec.tail.style === 'axolotl-paddle') {
        for (let i = 0; i < rig.tail.length; i++) {
          const u = i / Math.max(1, rig.tail.length - 1);
          const pt = rig.tail[i];
          const prev = rig.tail[Math.max(0, i - 1)];
          const next = rig.tail[Math.min(rig.tail.length - 1, i + 1)];
          const tang = norm3(sub3(next, prev), torsoFwd);
          const sideT = norm3(cross3(rig.backDir, tang), torsoSide);
          const upT = norm3(cross3(tang, sideT), rig.backDir);
          const rVert = rig.tailRadii[i] * (u > 0.15 && u < 0.88 ? 1.38 : 1.0);
          const rLat = mix(3.4, 1.8, u);
          pushOriented(PART_TAIL, pt, sideT, upT, tang, rLat, rVert, 4.6, floorY);
        }
      } else {
        for (let i = 0; i < rig.tail.length; i++) {
          pushSphere(PART_TAIL, rig.tail[i], rig.tailRadii[i], spec.locomotion === 'swimmer' ? null : floorY);
          if (i < rig.tail.length - 1) {
            const p0 = rig.tail[Math.max(0, i - 1)];
            const p1 = rig.tail[i];
            const p2 = rig.tail[i + 1];
            const p3 = rig.tail[Math.min(rig.tail.length - 1, i + 2)];
            const midPt = v3(
              (9 * (p1.x + p2.x) - p0.x - p3.x) / 16,
              (9 * (p1.y + p2.y) - p0.y - p3.y) / 16,
              (9 * (p1.z + p2.z) - p0.z - p3.z) / 16,
            );
            pushSphere(PART_TAIL, midPt, (rig.tailRadii[i] + rig.tailRadii[i + 1]) * 0.5, spec.locomotion === 'swimmer' ? null : floorY);
          }
        }
      }
      if (spec.tail.style !== 'shark-crescent') {
        this.ranges.push({ part: PART_TAIL, start: tailStart, end: this.blobCount - 1, rimKind: 1 });
      }
    }

    // 4. Sculpted Head Skull + Optional Muzzle, Cheeks, Horns, Beard, Topknot
    const skullStart = this.blobCount;
    pushOriented(
      PART_SKULL,
      rig.head,
      rig.headAxes.x,
      rig.headAxes.y,
      rig.headAxes.z,
      spec.skullScale[0],
      spec.skullScale[1],
      spec.skullScale[2],
    );
    if (spec.cheeks.enabled) {
      for (const s of [1, -1] as const) {
        pushOriented(
          PART_SKULL,
          rig.headPoint(s * spec.cheeks.x, spec.cheeks.y, spec.cheeks.z),
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          spec.cheeks.rx,
          spec.cheeks.ry,
          spec.cheeks.rz,
        );
      }
    }
    if (spec.snout.enabled) {
      const steps = 4;
      const slope = spec.snout.downSlope ?? 1.4;
      for (let k = 0; k < steps; k++) {
        const t = k / (steps - 1);
        const lz = spec.snout.zOffset + spec.snout.len * t;
        const ly = spec.snout.yOffset - t * slope;
        const rad = mix(spec.snout.r0, spec.snout.r1, t);
        const wMul = spec.billSnout && spec.snout.wideMuzzle ? mix(1.18, 1.54, t) : spec.snout.wideMuzzle ? 1.24 : 1.04;
        const hMul = spec.billSnout ? mix(0.62, 0.38, t) : spec.snout.wideMuzzle ? 0.88 : 0.92;
        pushOriented(
          PART_SKULL,
          rig.headPoint(0, ly, lz),
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          rad * wMul,
          rad * hMul,
          rad * 0.95,
        );
      }
      if (spec.snout.jawRatio && spec.snout.jawRatio > 0) {
        const jSteps = 3;
        const jr = spec.snout.jawRatio;
        for (let k = 0; k < jSteps; k++) {
          const t = k / (jSteps - 1);
          const lz = spec.snout.zOffset + 1.5 + spec.snout.len * 0.72 * t;
          const ly = spec.snout.yOffset - 4.8 - t * (slope * 0.88);
          const rad = mix(spec.snout.r0 * jr, spec.snout.r1 * jr * 0.85, t);
          pushOriented(
            PART_SKULL,
            rig.headPoint(0, ly, lz),
            rig.headAxes.x,
            rig.headAxes.y,
            rig.headAxes.z,
            rad * 0.92,
            rad * 0.78,
            rad * 0.95,
          );
        }
      }
    }
    if (spec.hasCrownTuft) {
      pushOriented(
        PART_SKULL,
        rig.headPoint(0, 19.5, -2.5),
        rig.headAxes.x,
        rig.headAxes.y,
        rig.headAxes.z,
        3.6,
        5.5,
        5.2,
      );
      pushOriented(
        PART_SKULL,
        rig.headPoint(0, 22.8, -6.5),
        rig.headAxes.x,
        rig.headAxes.y,
        rig.headAxes.z,
        2.6,
        4.2,
        4.5,
      );
    }
    for (const horn of rig.horns) {
      const segs = 6;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const pt = horn.pts.length >= 3
          ? sampleQuad3(horn.pts[0], horn.pts[1], horn.pts[2], u)
          : lerp3(horn.pts[0], horn.pts[horn.pts.length - 1], u);
        pushSphere(PART_SKULL, pt, mix(horn.r0, horn.r1, u), null);
      }
    }
    if (rig.beard) {
      for (let s = 0; s <= 3; s++) {
        const u = s / 3;
        pushSphere(PART_SKULL, lerp3(rig.beard.base, rig.beard.tip, u), mix(rig.beard.r0, rig.beard.r1, u), null);
      }
    }
    if (spec.hasFleece) {
      const topknot: ReadonlyArray<[number, number, number, number]> = [
        [0, 17.5, 4.5, 6.8],
        [7.5, 16.0, 3.0, 5.8],
        [-7.5, 16.0, 3.0, 5.8],
        [4.2, 16.8, -3.5, 6.2],
        [-4.2, 16.8, -3.5, 6.2],
      ];
      for (const [kx, ky, kz, kr] of topknot) {
        pushSphere(PART_SKULL, rig.headPoint(kx, ky, kz), kr, null);
      }
    }
    this.ranges.push({ part: PART_SKULL, start: skullStart, end: this.blobCount - 1, rimKind: 2 });

    // 5. Seamless 3D Ears / Frog Eye Domes / Fish Pectoral Fins welded into hull
    const earConfigs: Array<[number, 1 | -1, { pitch: number; splay: number }]> = [
      [PART_EAR_L, 1, pose.earL],
      [PART_EAR_R, -1, pose.earR],
    ];
    for (const [part, side, ear] of earConfigs) {
      const start = this.blobCount;
      if (spec.ear.style.startsWith('pointed-')) {
        const steps = 8;
        const earH = spec.ear.height;
        for (let d = 0; d < steps; d++) {
          const t = d / (steps - 1);
          const yOff = earH * (0.4 * t + 0.6 * t * t);
          const sl = computeEarSlice(side, ear, yOff, spec.ear);
          const ca = Math.cos(sl.a);
          const sa = Math.sin(sl.a);
          const cb = Math.cos(sl.b);
          const sb = Math.sin(sl.b);
          const earAx = (lx: number, ly: number, lz: number): Vec3 => {
            const p0 = ly * ca - lz * sa;
            const p1 = ly * sa + lz * ca;
            const q0 = lx * cb - p0 * sb;
            const q1 = lx * sb + p0 * cb;
            return v3(
              rig.headAxes.x.x * q0 + rig.headAxes.y.x * q1 + rig.headAxes.z.x * p1,
              rig.headAxes.x.y * q0 + rig.headAxes.y.y * q1 + rig.headAxes.z.y * p1,
              rig.headAxes.x.z * q0 + rig.headAxes.y.z * q1 + rig.headAxes.z.z * p1,
            );
          };
          pushOriented(
            part,
            rig.headPoint(sl.x, sl.y, sl.z),
            earAx(1, 0, 0),
            earAx(0, 1, 0),
            earAx(0, 0, 1),
            sl.hw,
            1 + 0.03 * yOff,
            sl.th,
          );
        }
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
        const earBaseIdx = this.blobCount - 1;
        pushOriented(
          PART_SKULL,
          rig.head,
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          spec.skullScale[0] * 0.995,
          spec.skullScale[1] * 0.995,
          spec.skullScale[2] * 0.995,
        );
        this.ranges.push({ part, start: earBaseIdx, end: this.blobCount - 1, rimKind: 0 });
      } else if (spec.ear.style.startsWith('side-')) {
        const anchor = side > 0 ? rig.earL : rig.earR;
        const steps = 6;
        const midCtrl = lerp3(anchor.base, anchor.tip, 0.45);
        midCtrl.y += spec.ear.style === 'side-goat' ? 2.5 : -0.8;
        const tang = norm3(sub3(anchor.tip, anchor.base), rig.headAxes.x);
        const earNormal = rig.headAxes.z;
        const earHeight = norm3(cross3(tang, earNormal), rig.headAxes.y);
        for (let d = 0; d < steps; d++) {
          const t = d / (steps - 1);
          const pt = sampleQuad3(anchor.base, midCtrl, anchor.tip, t);
          pushOriented(
            part,
            pt,
            tang,
            earHeight,
            earNormal,
            4.2,
            mix(4.6, 2.5, t),
            mix(3.4, 2.0, t),
            null,
          );
        }
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'bunny-long') {
        const anchor = side > 0 ? rig.earL : rig.earR;
        const tang = norm3(sub3(anchor.tip, anchor.base), rig.headAxes.y);
        const earFlat = rig.headAxes.z;
        const earWide = norm3(cross3(tang, earFlat), rig.headAxes.x);
        const midCtrl = add3(lerp3(anchor.base, anchor.tip, 0.52), rig.headAxes.z, -2.6);
        const steps = 6;
        for (let d = 0; d < steps; d++) {
          const t = d / (steps - 1);
          const pt = sampleQuad3(anchor.base, midCtrl, anchor.tip, t);
          const swell = 0.58 + 0.56 * Math.sin(t * Math.PI * 0.88);
          pushOriented(
            part,
            pt,
            tang,
            earWide,
            earFlat,
            5.8,
            5.2 * swell,
            2.45 * mix(1.0, 0.78, t),
            null,
          );
        }
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'round-mouse') {
        const anchor = side > 0 ? rig.earL : rig.earR;
        const discC = lerp3(anchor.base, anchor.tip, 0.62);
        const earSideAx = norm3(add3(rig.headAxes.x, rig.headAxes.z, side * -0.25), rig.headAxes.x);
        const earUpAx = norm3(add3(rig.headAxes.y, rig.headAxes.z, -0.18), rig.headAxes.y);
        const earFlatAx = norm3(cross3(earSideAx, earUpAx), rig.headAxes.z);
        pushOriented(part, discC, earSideAx, earUpAx, earFlatAx, 9.2, 8.8, 2.7, null);
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'axolotl-gills') {
        const pitchJiggle = pose.earL.pitch * 3.4;
        const spreadJiggle = pose.earL.splay * 3.2;
        const fronds: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
          [16.5, 11.5 + pitchJiggle, -1.0, 31.5 + spreadJiggle, 23.0 + pitchJiggle, -4.5],
          [17.5, 4.5 + pitchJiggle * 0.6, -1.5, 34.0 + spreadJiggle, 8.5 + pitchJiggle * 0.6, -5.5],
          [16.8, -2.5, -2.0, 30.8 + spreadJiggle, -5.2 - pitchJiggle * 0.5, -6.2],
        ];
        for (const [bx, by, bz, tx, ty, tz] of fronds) {
          const bPt = rig.headPoint(side * bx, by, bz);
          const tPt = rig.headPoint(side * tx, ty, tz);
          for (let f = 0; f < 4; f++) {
            const u = f / 3;
            pushSphere(part, lerp3(bPt, tPt, u), mix(1.9, 3.4, u), null);
          }
        }
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'none') {
        // E.g., smooth-headed duck / penguin / tortoise: intentionally leave ear grid clear
      } else if (spec.ear.style === 'round-bear' || spec.ear.style === 'round-capy') {
        const anchor = side > 0 ? rig.earL : rig.earR;
        const isBear = spec.ear.style === 'round-bear';
        const rx = isBear ? 7.4 : 4.5;
        const ry = isBear ? 7.0 : 4.4;
        const rz = isBear ? 3.8 : 2.5;
        pushOriented(
          part,
          lerp3(anchor.base, anchor.tip, 0.72),
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          rx,
          ry,
          rz,
          null,
        );
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'gecko-ridge') {
        const anchor = side > 0 ? rig.earL : rig.earR;
        pushOriented(
          part,
          lerp3(anchor.base, anchor.tip, 0.65),
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          5.0,
          4.4,
          5.0,
          null,
        );
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'frog-eye-dome' && rig.eyeDomes) {
        const domePos = side > 0 ? rig.eyeDomes.left : rig.eyeDomes.right;
        pushOriented(
          part,
          domePos,
          rig.headAxes.x,
          rig.headAxes.y,
          rig.headAxes.z,
          rig.eyeDomes.radius,
          rig.eyeDomes.radius * 0.96,
          rig.eyeDomes.radius * 0.96,
          null,
        );
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      } else if (spec.ear.style === 'fish-pectoral-fin') {
        const anchor = side > 0 ? rig.earL : rig.earR;
        const tang = norm3(sub3(anchor.tip, anchor.base), torsoSide);
        const finUp = rig.backDir;
        const finFlat = norm3(cross3(tang, finUp), torsoFwd);
        const steps = 4;
        for (let d = 0; d < steps; d++) {
          const t = d / (steps - 1);
          pushOriented(
            part,
            lerp3(anchor.base, anchor.tip, t),
            tang,
            finUp,
            finFlat,
            4.2,
            mix(4.5, 6.2, Math.sin(t * Math.PI * 0.72)),
            mix(2.6, 1.8, t),
            null,
          );
        }
        this.ranges.push({ part, start, end: this.blobCount - 1, rimKind: 3 });
      }
    }
  }

  private fillBlobHulls() {
    for (let i = 0; i < this.blobCount; i++) {
      const a00 = this.m00[i];
      const a01 = this.m01[i];
      const a11 = this.m11[i];
      const px = this.bx[i];
      const py = this.by[i];
      const off = i * CIRCLE_N;
      for (let g = 0; g < CIRCLE_N; g += 2) {
        const cx = CIRCLE_COS[g];
        const cy = CIRCLE_SIN[g];
        const gx = a00 * cx + a01 * cy;
        const gy = a01 * cx + a11 * cy;
        const w = Math.sqrt(Math.max(1e-6, gx * cx + gy * cy));
        this.hullX[off + g] = px + gx / w;
        this.hullY[off + g] = py + gy / w;
        this.hullSup[off + g] = px * cx + py * cy + w;
      }
    }
  }

  private depthAt(x: number, y: number, maskBits: number): number {
    let best = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      if ((maskBits >> this.partId[i]) & 1) continue;
      const dx = x - this.bx[i];
      const dy = y - this.by[i];
      if (dx * dx + dy * dy > this.boundR2[i]) continue;
      const q = 1 - (dx * dx * this.inv00[i] + 2 * dx * dy * this.inv01[i] + dy * dy * this.inv11[i]);
      if (q <= 0) continue;
      const d = this.bDepth[i] + this.dzX[i] * dx + this.dzY[i] * dy + Math.sqrt(q * this.dzConst[i]);
      if (d > best) best = d;
    }
    return best;
  }

  private renderDen(
    ctx: CanvasRenderingContext2D,
    den: NonNullable<CatRenderExtras['den']>,
    layer: 'back' | 'front',
  ) {
    const open = clamp(den.open, 0, 1.15);
    if (open <= 0.02) return;
    const rx = (den.wide ?? 34) * open;
    const ry = rx * CAT_SIN_EL;
    const isPond = den.kind === 'pond';
    const rim = isPond ? '#d9f3fb' : '#f6c6dc';
    const light = isPond ? '#a6ddf3' : '#d99ac4';
    const dark = isPond ? '#7dbfe8' : '#9a6fa6';
    const traceRippled = (mul: number, a0: number, a1: number) => {
      const segs = 36;
      const steps = Math.max(8, Math.round((segs * Math.abs(a1 - a0)) / TAU));
      for (let i = 0; i <= steps; i++) {
        const ang = a0 + ((a1 - a0) * i) / steps;
        const wob = 1 + 0.045 * Math.sin(ang * 5 + den.phase);
        const px = Math.cos(ang) * rx * mul * wob;
        const py = Math.sin(ang) * ry * mul * wob;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };

    ctx.save();
    if (layer === 'back') {
      ctx.globalAlpha = clamp(open * 1.15, 0, 1) * 0.96;
      if (!isPond) {
        // Pitterpat anemone den: lush soft coral/lilac rounded tentacles around the rim
        const tentN = 14;
        for (let i = 0; i < tentN; i++) {
          const ang = (i / tentN) * TAU;
          const sway = Math.sin(den.phase * 1.4 + i * 1.1) * 2.2;
          const bx = Math.cos(ang) * rx * 0.94;
          const by = Math.sin(ang) * ry * 0.94;
          const len = (11.5 + 3.0 * Math.sin(i * 2.3)) * open;
          const tx = bx + Math.cos(ang) * len * 0.65 + sway;
          const ty = by - len * 0.85 + Math.sin(ang) * len * 0.25;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo((bx + tx) * 0.5 + sway * 0.5, (by + ty) * 0.5 - 2, tx, ty);
          ctx.lineWidth = 7.4 * open;
          ctx.lineCap = 'round';
          ctx.strokeStyle = i % 2 === 0 ? '#e59ac4' : '#c988ba';
          ctx.stroke();
          ctx.lineWidth = 3.2 * open;
          ctx.strokeStyle = '#ffd6e6';
          ctx.stroke();
        }
      }

      ctx.beginPath();
      traceRippled(1.18, 0, TAU);
      ctx.closePath();
      ctx.fillStyle = rim;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = isPond ? '#6c9fc4' : '#8d5b86';
      ctx.stroke();

      ctx.beginPath();
      traceRippled(0.98, 0, TAU);
      ctx.closePath();
      const grad = typeof ctx.createLinearGradient === 'function' ? ctx.createLinearGradient(0, -ry, 0, ry) : null;
      if (grad) {
        grad.addColorStop(0, light);
        grad.addColorStop(1, dark);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = light;
      }
      ctx.fill();

      ctx.beginPath();
      traceRippled(0.62 + 0.05 * Math.sin(den.phase * 1.4), 0, TAU);
      ctx.closePath();
      ctx.strokeStyle = rim;
      ctx.globalAlpha = clamp(open, 0, 1) * 0.65;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    } else if (isPond) {
      // Flat water foam lip only (submerged lower body is clipped cleanly above the ellipse arc - zero tub/bucket!)
      ctx.globalAlpha = clamp(open, 0, 1) * 0.88;
      ctx.beginPath();
      traceRippled(1.03, 0.08, Math.PI - 0.08);
      ctx.strokeStyle = rim;
      ctx.lineWidth = 3.0;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.beginPath();
      traceRippled(0.96, 0.22, Math.PI - 0.22);
      ctx.strokeStyle = '#6aa9d4';
      ctx.globalAlpha = clamp(open, 0, 1) * 0.48;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      // Front soft anemone tentacles curling around resting clownfish
      ctx.globalAlpha = clamp(open, 0, 1) * 0.88;
      for (const ang of [0.55, 1.15, 1.98, 2.58]) {
        const bx = Math.cos(ang) * rx * 0.88;
        const by = Math.sin(ang) * ry * 0.88;
        const sway = Math.sin(den.phase * 1.4 + ang * 2.0) * 1.8;
        ctx.beginPath();
        ctx.moveTo(bx, by + 3);
        ctx.quadraticCurveTo(bx + sway, by - 4, bx + sway * 1.3, by - 8.5 * open);
        ctx.lineWidth = 6.2 * open;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#e59ac4';
        ctx.stroke();
        ctx.lineWidth = 2.8 * open;
        ctx.strokeStyle = '#ffd9e8';
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private renderShadow(ctx: CanvasRenderingContext2D, pose: CatRigPose, theme: 'light' | 'dark' = 'light') {
    const shAlpha = clamp(pose.shadow.alpha, 0, 1) * (theme === 'dark' ? 0.36 : 0.16);
    if (shAlpha <= 0.002) return;
    const sc = pose.shadow.scale ?? 1;
    const rx0 = pose.root.x;
    const rz0 = pose.root.z;
    const layers = 8;

    ctx.save();
    ctx.scale(1, CAT_SIN_EL);
    for (let i = 0; i < this.blobCount; i++) {
      const off = i * CIRCLE_N;
      const px = rx0 + (this.shX[i] - rx0) * sc;
      const pz = rz0 + (this.shZ[i] - rz0) * sc;
      const c00 = this.sh00[i] * sc * sc;
      const c01 = this.sh01[i] * sc * sc;
      const c11 = this.sh11[i] * sc * sc;
      for (let g = 0; g < CIRCLE_N; g += 4) {
        const cx = CIRCLE_COS[g];
        const cy = CIRCLE_SIN[g];
        const tx = c00 * cx + c01 * cy;
        const ty = c01 * cx + c11 * cy;
        const w = Math.sqrt(Math.max(1e-6, tx * cx + ty * cy));
        this.hullX[off + g] = px + tx / w;
        this.hullY[off + g] = pz + ty / w;
        this.hullSup[off + g] = px * cx + pz * cy + w;
        this.shSup[off + g] = w * 0.95;
      }
    }

    const layerAlpha = 1 - Math.pow(1 - shAlpha, 1 / layers);
    ctx.fillStyle = `rgba(0, 0, 0, ${layerAlpha.toFixed(5)})`;
    for (let li = 0; li < layers; li++) {
      const offVal = mix(-4.5, 4.5, li / (layers - 1));
      ctx.beginPath();
      for (const rg of this.ranges) {
        const step = rg.part >= PART_EAR_L && rg.end > rg.start
          ? rg.end - rg.start
          : rg.part === PART_TAIL
            ? 2
            : 1;
        const loopEnd = Math.max(rg.end, rg.start + 1);
        for (let b = rg.start; b < loopEnd; b += step) {
          const nxt = Math.min(b + step, rg.end);
          const offA = b * CIRCLE_N;
          const offB = nxt * CIRCLE_N;
          const va = offVal * (0.55 + Math.max(0, this.worldY[b]) / 38);
          const vb = offVal * (0.55 + Math.max(0, this.worldY[nxt]) / 38);
          if (va < -this.shBound[b] && vb < -this.shBound[nxt]) continue;
          for (let g = 0; g < CIRCLE_N; g += 4) {
            const c = CIRCLE_COS[g];
            const s = CIRCLE_SIN[g];
            const da = Math.max(va, -this.shSup[offA + g]);
            const db = Math.max(vb, -this.shSup[offB + g]);
            const pickA = this.hullSup[offA + g] + da >= this.hullSup[offB + g] + db;
            const slot = (pickA ? offA : offB) + g;
            const pad = pickA ? da : db;
            const px = this.hullX[slot] + c * pad;
            const py = this.hullY[slot] + s * pad;
            if (g === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.restore();
  }

  private setupGrid() {
    let minX = 1e9;
    let minY = 1e9;
    let maxX = -1e9;
    let maxY = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      const rx = Math.sqrt(Math.max(0.5, this.m00[i]));
      const ry = Math.sqrt(Math.max(0.5, this.m11[i]));
      if (this.bx[i] - rx < minX) minX = this.bx[i] - rx;
      if (this.bx[i] + rx > maxX) maxX = this.bx[i] + rx;
      if (this.by[i] - ry < minY) minY = this.by[i] - ry;
      if (this.by[i] + ry > maxY) maxY = this.by[i] + ry;
    }
    const spanW = maxX - minX + GRID_PAD * 2;
    const spanH = maxY - minY + GRID_PAD * 2;
    let step = 1.35;
    while (Math.ceil(spanW / step) * Math.ceil(spanH / step) > MAX_CELLS - 64) {
      step += 0.15;
    }
    this.gridStep = step;
    this.gridX0 = Math.floor((minX - GRID_PAD) / step) * step;
    this.gridY0 = Math.floor((minY - GRID_PAD) / step) * step;
    this.gridW = Math.ceil((maxX + GRID_PAD - this.gridX0) / step) + 1;
    this.gridH = Math.ceil((maxY + GRID_PAD - this.gridY0) / step) + 1;
  }

  private stampCapsule(grid: Float32Array, idxA: number, idxB: number, tipFillet: number, inset = 0) {
    const offA = idxA * CIRCLE_N;
    const offB = idxB * CIRCLE_N;
    const eSup = this.edgeSup;
    for (let g = 0; g < CIRCLE_N; g += 2) {
      eSup[g] = Math.max(this.hullSup[offA + g], this.hullSup[offB + g]) - inset;
    }
    const step = this.gridStep;
    const gx0 = this.gridX0;
    const gy0 = this.gridY0;
    const gw = this.gridW;
    const gh = this.gridH;
    const iMin = Math.max(0, Math.floor((-eSup[CIRCLE_N / 2] - GRID_PAD - gx0) / step));
    const iMax = Math.min(gw - 1, Math.ceil((eSup[0] + GRID_PAD - gx0) / step));
    const jMin = Math.max(0, Math.floor((-eSup[(CIRCLE_N * 3) / 4] - GRID_PAD - gy0) / step));
    const jMax = Math.min(gh - 1, Math.ceil((eSup[CIRCLE_N / 4] + GRID_PAD - gy0) / step));

    const eighth = CIRCLE_N / 8;
    const s0 = eSup[0];
    const s1 = eSup[eighth];
    const s2 = eSup[2 * eighth];
    const s3 = eSup[3 * eighth];
    const s4 = eSup[4 * eighth];
    const s5 = eSup[5 * eighth];
    const s6 = eSup[6 * eighth];
    const s7 = eSup[7 * eighth];

    const cx = (this.bx[idxA] + this.bx[idxB]) * 0.5;
    const cy = (this.by[idxA] + this.by[idxB]) * 0.5;
    const capRad = Math.max(
      Math.sqrt(Math.max(this.m00[idxA], this.m11[idxA]) + Math.abs(this.m01[idxA])),
      Math.sqrt(Math.max(this.m00[idxB], this.m11[idxB]) + Math.abs(this.m01[idxB])),
    ) + Math.hypot(this.bx[idxA] - this.bx[idxB], this.by[idxA] - this.by[idxB]) * 0.5 - inset;

    for (let j = jMin; j <= jMax; j++) {
      const py = gy0 + j * step;
      const dy2 = (py - cy) * (py - cy);
      for (let i = iMin; i <= iMax; i++) {
        const px = gx0 + i * step;
        const cell = j * gw + i;
        const cur = grid[cell];
        if (cur < -7) continue;
        const reach = capRad + (cur + tipFillet < GRID_PAD ? cur + tipFillet : GRID_PAD);
        if (reach < 0 || (px - cx) * (px - cx) + dy2 > reach * reach) continue;

        const d1 = (px + py) * Math.SQRT1_2;
        const d2 = (py - px) * Math.SQRT1_2;
        let bestS = px - s0;
        let bestDir = 0;
        let tS = d1 - s1;
        if (tS > bestS) { bestS = tS; bestDir = eighth; }
        tS = py - s2;
        if (tS > bestS) { bestS = tS; bestDir = 2 * eighth; }
        tS = d2 - s3;
        if (tS > bestS) { bestS = tS; bestDir = 3 * eighth; }
        tS = -px - s4;
        if (tS > bestS) { bestS = tS; bestDir = 4 * eighth; }
        tS = -d1 - s5;
        if (tS > bestS) { bestS = tS; bestDir = 5 * eighth; }
        tS = -py - s6;
        if (tS > bestS) { bestS = tS; bestDir = 6 * eighth; }
        tS = -d2 - s7;
        if (tS > bestS) { bestS = tS; bestDir = 7 * eighth; }

        if (bestS > cur + tipFillet || bestS > GRID_PAD) continue;

        let nxt = bestDir + 2;
        if (nxt === CIRCLE_N) nxt = 0;
        let sUp = px * CIRCLE_COS[nxt] + py * CIRCLE_SIN[nxt] - eSup[nxt];
        let dn = bestDir ? bestDir - 2 : CIRCLE_N - 2;
        let sDn = px * CIRCLE_COS[dn] + py * CIRCLE_SIN[dn] - eSup[dn];
        if (sUp > bestS) {
          do {
            sDn = bestS;
            bestS = sUp;
            bestDir = bestDir + 2 === CIRCLE_N ? 0 : bestDir + 2;
            nxt = bestDir + 2 === CIRCLE_N ? 0 : bestDir + 2;
            sUp = px * CIRCLE_COS[nxt] + py * CIRCLE_SIN[nxt] - eSup[nxt];
          } while (sUp > bestS);
        } else {
          while (sDn > bestS) {
            sUp = bestS;
            bestS = sDn;
            bestDir = bestDir ? bestDir - 2 : CIRCLE_N - 2;
            dn = bestDir ? bestDir - 2 : CIRCLE_N - 2;
            sDn = px * CIRCLE_COS[dn] + py * CIRCLE_SIN[dn] - eSup[dn];
          }
        }
        const denom = 2 * bestS - sDn - sUp;
        if (denom > 1e-6) {
          bestS += ((sUp - sDn) * (sUp - sDn)) / (8 * denom);
        }

        if (tipFillet > 0) {
          const pFil = Math.max(tipFillet - Math.abs(bestS - cur), 0) / tipFillet;
          grid[cell] = Math.min(bestS, cur) - (pFil * pFil * tipFillet) * 0.25;
        } else if (bestS < cur) {
          grid[cell] = bestS;
        }
      }
    }
  }

  private boxSmoothGrid(grid: Float32Array, passes: number, bbox?: [number, number, number, number]) {
    const gw = this.gridW;
    const [x0, y0, x1, y1] = bbox ?? [0, 0, gw - 1, this.gridH - 1];
    const tmp = this.blurTmp;
    for (let p = 0; p < passes; p++) {
      for (let j = y0; j <= y1; j++) {
        const rowA = j * gw + x0;
        const rowB = j * gw + x1;
        tmp[rowA] = grid[rowA];
        tmp[rowB] = grid[rowB];
        for (let i = rowA + 1; i < rowB; i++) {
          tmp[i] = (grid[i - 1] + 2 * grid[i] + grid[i + 1]) * 0.25;
        }
      }
      for (let j = y0 + 1; j < y1; j++) {
        for (let i = j * gw + x0, end = j * gw + x1; i <= end; i++) {
          grid[i] = (tmp[i - gw] + 2 * tmp[i] + tmp[i + gw]) * 0.25;
        }
      }
    }
  }

  private partBoundingCells(part: number): [number, number, number, number] {
    let minX = 1e9;
    let minY = 1e9;
    let maxX = -1e9;
    let maxY = -1e9;
    for (let i = 0; i < this.blobCount; i++) {
      if (this.partId[i] === part || (part >= PART_EAR_L && this.partId[i] === PART_SKULL)) {
        const r = this.avgR[i] * 1.5 + 4;
        if (this.bx[i] - r < minX) minX = this.bx[i] - r;
        if (this.bx[i] + r > maxX) maxX = this.bx[i] + r;
        if (this.by[i] - r < minY) minY = this.by[i] - r;
        if (this.by[i] + r > maxY) maxY = this.by[i] + r;
      }
    }
    return [
      Math.max(0, Math.floor((minX - this.gridX0) / this.gridStep)),
      Math.max(0, Math.floor((minY - this.gridY0) / this.gridStep)),
      Math.min(this.gridW - 1, Math.ceil((maxX - this.gridX0) / this.gridStep)),
      Math.min(this.gridH - 1, Math.ceil((maxY - this.gridY0) / this.gridStep)),
    ];
  }

  private composeSdf(rig: ResolvedCatRigData, pose: CatRigPose) {
    this.setupGrid();
    const cells = this.gridW * this.gridH;
    const active: boolean[] = [];

    for (const rg of this.ranges) {
      const grid = this.partGrids[rg.part];
      if (!active[rg.part]) {
        active[rg.part] = true;
        grid.fill(GRID_MAX_VAL, 0, cells);
      }
      const loopEnd = Math.max(rg.end, rg.start + 1);
      const isLegTip = rg.rimKind === 1 && rg.part !== PART_TAIL;
      for (let i = rg.start; i < loopEnd; i++) {
        this.stampCapsule(grid, i, Math.min(i + 1, rg.end), isLegTip && i === loopEnd - 1 ? 2.5 : 0);
      }
    }
    for (let p = 0; p < 9; p++) {
      if (!active[p]) {
        this.partGrids[p].fill(GRID_MAX_VAL, 0, cells);
      }
    }

    const baseFloor = pose.root.y;
    const basePelvisY = rig.spec.standingPelvisY ?? 28;
    const crouchDrop = basePelvisY - (pose.pelvis.y - baseFloor);
    const standBlend =
      rig.spec.locomotion === 'swimmer' || rig.spec.hasShell
        ? 0
        : (rig.spec.id === 'cat' || rig.spec.id === 'shiba' || rig.spec.id === 'wolf' || rig.spec.id === 'goat' || rig.spec.id === 'sheep' || rig.spec.id === 'cow')
          ? smoothstep(4, 11, crouchDrop) * (1 - smoothstep(0.2, 0.6, Math.abs(pose.root.roll)))
          : smoothstep(5, 11, crouchDrop) * 0.72 * (1 - smoothstep(0.2, 0.6, Math.abs(pose.root.roll)));

    if (standBlend > 0.02) {
      const pawEndIdx = this.ranges
        .filter((r) => r.rimKind === 1 && r.part !== PART_TAIL)
        .map((r) => ({ idx: r.end, lift: Math.max(0, this.worldY[r.end] - baseFloor - 5) }));
      for (let i = 0; i < pawEndIdx.length; i++) {
        for (let j = i + 1; j < pawEndIdx.length; j++) {
          this.stampCapsule(
            this.partGrids[PART_BODY],
            pawEndIdx[i].idx,
            pawEndIdx[j].idx,
            0,
            14 * (1 - standBlend) + 1.2 * Math.max(pawEndIdx[i].lift, pawEndIdx[j].lift),
          );
        }
        if (i < 2 && rig.upFactor > 0.05) {
          this.stampCapsule(
            this.partGrids[PART_BODY],
            this.chestBlobIdx,
            pawEndIdx[i].idx,
            0,
            14 * (1 - standBlend * rig.upFactor) + 1.2 * pawEndIdx[i].lift,
          );
        }
      }
    }

    const stepSq = this.gridStep * this.gridStep;
    const blurPasses = (rad: number) => Math.round((2 * rad * rad) / stepSq);
    for (let p = PART_LEG_START; p <= PART_LEG_START + 3; p++) {
      if (active[p]) this.boxSmoothGrid(this.partGrids[p], blurPasses(1.1), this.partBoundingCells(p));
    }

    const smin = (a: number, b: number, k: number) => {
      const h = k - Math.abs(a - b);
      return (a < b ? a : b) - (h > 0 ? (h * h) / (4 * k) : 0);
    };

    const gBody = this.partGrids[PART_BODY];
    const gSkull = this.partGrids[PART_SKULL];
    const gEarL = this.partGrids[PART_EAR_L];
    const gEarR = this.partGrids[PART_EAR_R];
    const gTail = this.partGrids[PART_TAIL];
    const maxLegK = rig.spec.hasShell
      ? 0.25
      : rig.spec.locomotion === 'hooved' ||
          rig.spec.locomotion === 'scurry' ||
          rig.spec.locomotion === 'biped-waddle' ||
          rig.spec.locomotion === 'hopper-bunny'
        ? 1.5
        : rig.spec.locomotion === 'waddle'
          ? 2.2
          : 4.5;
    const legBlendK = rig.spec.hasShell ? 0.25 : 0.4 + maxLegK * (1 - standBlend);

    for (let i = 0; i < cells; i++) {
      let bodyU = smin(gBody[i], gSkull[i], 4);
      for (let p = PART_LEG_START; p <= PART_LEG_START + 3; p++) {
        if (!active[p]) continue;
        const lm = smin(gBody[i], this.partGrids[p][i], legBlendK);
        if (lm < bodyU) bodyU = lm;
      }
      this.mergedGrid[i] = Math.min(bodyU, smin(gSkull[i], Math.min(gEarL[i], gEarR[i]), EAR_MELT));
    }

    this.blurOrig.set(this.mergedGrid.subarray(0, cells));
    const smoothMul = rig.spec.hasFleece ? 0.55 : rig.spec.locomotion === 'swimmer' ? 0.72 : 1.0;
    this.boxSmoothGrid(this.mergedGrid, Math.max(1, Math.round(blurPasses(1.7) * smoothMul)));

    const tipL = projectIsoPoint(rig.earL.tip);
    const tipR = projectIsoPoint(rig.earR.tip);
    const hasPointedTips = rig.spec.ear.style.startsWith('pointed-');
    for (let j = 0, c = 0; j < this.gridH; j++) {
      const py = this.gridY0 + j * this.gridStep;
      for (let i = 0; i < this.gridW; i++, c++) {
        if (hasPointedTips) {
          const px = this.gridX0 + i * this.gridStep;
          const d2 = Math.min(
            (px - tipL.x) * (px - tipL.x) + (py - tipL.y) * (py - tipL.y),
            (px - tipR.x) * (px - tipR.x) + (py - tipR.y) * (py - tipR.y),
          );
          if (d2 < 144) {
            this.mergedGrid[c] = mix(this.blurOrig[c], this.mergedGrid[c], smoothstep(4, 12, Math.sqrt(d2)));
          }
        }
        if (active[PART_TAIL]) {
          this.mergedGrid[c] = smin(this.mergedGrid[c], gTail[c], rig.spec.tail.style === 'caudal' ? 3.5 : 5);
        }
      }
    }
    this.boxSmoothGrid(this.mergedGrid, 1);
  }

  private extractContours(grid: Float32Array, level: number, smoothPasses: number, bbox?: [number, number, number, number]): number[][] {
    const gw = this.gridW;
    const gh = this.gridH;
    const total = gw * gh;
    const edges = this.edgeTable;
    edges.fill(-1, 0, total * 2);
    const [x0, y0, x1, y1] = bbox ?? [0, 0, gw - 1, gh - 1];

    for (let j = y0; j < y1; j++) {
      for (let g = j * gw + x0, end = j * gw + x1; g < end; g++) {
        const mask =
          (grid[g] < level ? 1 : 0) |
          (grid[g + 1] < level ? 2 : 0) |
          (grid[g + gw + 1] < level ? 4 : 0) |
          (grid[g + gw] < level ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const eTop = g * 2;
        const eRight = (g + 1) * 2 + 1;
        const eBot = (g + gw) * 2;
        const eLeft = g * 2 + 1;
        switch (mask) {
          case 1: edges[eLeft] = eTop; break;
          case 2: edges[eTop] = eRight; break;
          case 3: edges[eLeft] = eRight; break;
          case 4: edges[eRight] = eBot; break;
          case 6: edges[eTop] = eBot; break;
          case 7: edges[eLeft] = eBot; break;
          case 8: edges[eBot] = eLeft; break;
          case 9: edges[eBot] = eTop; break;
          case 11: edges[eBot] = eRight; break;
          case 12: edges[eRight] = eLeft; break;
          case 13: edges[eRight] = eTop; break;
          case 14: edges[eTop] = eLeft; break;
          case 5: edges[eLeft] = eTop; edges[eRight] = eBot; break;
          case 10: edges[eTop] = eRight; edges[eBot] = eLeft; break;
        }
      }
    }

    const loops: number[][] = [];
    for (let s = y0 * gw * 2, end = Math.min(total, (y1 + 1) * gw) * 2; s < end; s++) {
      if (edges[s] < 0) continue;
      let pts: number[] = [];
      let cur = s;
      while (cur >= 0 && edges[cur] >= 0) {
        const cell = cur >> 1;
        const vert = cur & 1;
        const vA = grid[cell];
        const vB = grid[vert ? cell + gw : cell + 1];
        const denom = vB - vA;
        const u = Math.abs(denom) > 1e-6 ? clamp((level - vA) / denom, 0, 1) : 0.5;
        const col = cell % gw;
        const row = (cell - col) / gw;
        pts.push(this.gridX0 + (col + (vert ? 0 : u)) * this.gridStep);
        pts.push(this.gridY0 + (row + (vert ? u : 0)) * this.gridStep);
        const nxt = edges[cur];
        edges[cur] = -1;
        cur = nxt;
      }
      if (pts.length >= 12) {
        for (let p = 0; p < smoothPasses; p++) {
          const n = pts.length;
          const next = new Array<number>(n);
          for (let k = 0; k < n; k++) {
            next[k] = (pts[(k - 2 + n) % n] + 2 * pts[k] + pts[(k + 2) % n]) * 0.25;
          }
          pts = next;
        }
        loops.push(pts);
      }
    }
    return loops;
  }

  private traceSmoothLoops(ctx: CanvasRenderingContext2D, loops: number[][]) {
    ctx.beginPath();
    for (const poly of loops) {
      const n = poly.length;
      ctx.moveTo((poly[n - 2] + poly[0]) * 0.5, (poly[n - 1] + poly[1]) * 0.5);
      for (let i = 0; i < n; i += 2) {
        const nxt = (i + 2) % n;
        ctx.quadraticCurveTo(poly[i], poly[i + 1], (poly[i] + poly[nxt]) * 0.5, (poly[i + 1] + poly[nxt + 1]) * 0.5);
      }
      ctx.closePath();
    }
  }

  private sampleSdfGrid(grid: Float32Array, px: number, py: number): number {
    const fi = clamp((px - this.gridX0) / this.gridStep, 0, Math.max(0, this.gridW - 1));
    const fj = clamp((py - this.gridY0) / this.gridStep, 0, Math.max(0, this.gridH - 1));
    const i0 = Math.min(Math.max(0, this.gridW - 2), Math.floor(fi));
    const j0 = Math.min(Math.max(0, this.gridH - 2), Math.floor(fj));
    const tx = fi - i0;
    const ty = fj - j0;
    const base = j0 * this.gridW + i0;
    return mix(
      mix(grid[base], grid[base + 1], tx),
      mix(grid[base + this.gridW], grid[base + this.gridW + 1], tx),
      ty,
    );
  }

  private isLightSurfaceAt(px: number, py: number, coatId: CursorPetCoat, speciesId: CursorPetSpecies = 'cat'): boolean {
    if (speciesId === 'cat') {
      if (coatId === 'tuxedo') {
        return this.sampleSdfGrid(this.patchGridA, px, py) < 0;
      }
      if (coatId === 'calico') {
        return this.sampleSdfGrid(this.patchGridA, px, py) > 0 && this.sampleSdfGrid(this.patchGridB, px, py) > 0;
      }
      return false;
    }
    if (speciesId === 'clownfish' && coatId === 'midnight') {
      return this.sampleSdfGrid(this.patchGridA, px, py) < 0;
    }
    if (speciesId === 'panda') {
      return this.sampleSdfGrid(this.patchGridB, px, py) < 0;
    }
    return false;
  }

  private drawProjectedHorns(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, palette: CatPalette) {
    if (!palette.horn || rig.horns.length === 0) return;
    ctx.save();
    for (const horn of rig.horns) {
      const steps = 8;
      const spineScr: Array<{ x: number; y: number; r: number }> = [];
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const pt = horn.pts.length >= 3
          ? sampleQuad3(horn.pts[0], horn.pts[1], horn.pts[2], u)
          : lerp3(horn.pts[0], horn.pts[horn.pts.length - 1], u);
        const scr = projectIsoPoint(pt);
        spineScr.push({ x: scr.x, y: scr.y, r: mix(horn.r0, horn.r1, u) });
      }
      const leftPts: Array<{ x: number; y: number }> = [];
      const rightPts: Array<{ x: number; y: number }> = [];
      for (let s = 0; s <= steps; s++) {
        const prev = spineScr[Math.max(0, s - 1)];
        const next = spineScr[Math.min(steps, s + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const r = spineScr[s].r + 0.6;
        leftPts.push({ x: spineScr[s].x + nx * r, y: spineScr[s].y + ny * r });
        rightPts.push({ x: spineScr[s].x - nx * r, y: spineScr[s].y - ny * r });
      }
      ctx.fillStyle = palette.horn;
      ctx.strokeStyle = palette.rim;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let s = 1; s < leftPts.length; s++) {
        ctx.lineTo(leftPts[s].x, leftPts[s].y);
      }
      for (let s = rightPts.length - 1; s >= 0; s--) {
        ctx.lineTo(rightPts[s].x, rightPts[s].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private buildMarkingSurface(rig: ResolvedCatRigData): {
    count: number;
    bbox: [number, number, number, number] | undefined;
  } {
    const gw = this.gridW;
    const gh = this.gridH;
    const step = this.gridStep;
    const gx0 = this.gridX0;
    const gy0 = this.gridY0;

    // 2D 4x4 cell tile binning shrinks sheep/cow/horse candidate blobs from ~55 to ~6-12 per pixel
    const tilesX = (gw + 3) >> 2;
    const tilesY = (gh + 3) >> 2;
    const tileCount = tilesX * tilesY;
    while (this.tileBlobs.length < tileCount) this.tileBlobs.push([]);
    for (let t = 0; t < tileCount; t++) this.tileBlobs[t].length = 0;

    const tileSpan = step * 4;
    const padFallback = 3.2;
    for (let b = 0; b < this.blobCount; b++) {
      const rx = Math.sqrt(Math.max(0.25, this.m00[b])) + 0.5;
      const ry = Math.sqrt(Math.max(0.25, this.m11[b])) + 0.5;
      const bMinX = this.bx[b] - rx;
      const bMaxX = this.bx[b] + rx;
      const bMinY = this.by[b] - ry;
      const bMaxY = this.by[b] + ry;
      this.blobMinX[b] = bMinX;
      this.blobMaxX[b] = bMaxX;
      this.blobMinY[b] = bMinY;
      this.blobMaxY[b] = bMaxY;
      this.blobMinXPad[b] = bMinX - padFallback;
      this.blobMaxXPad[b] = bMaxX + padFallback;
      const tx0 = Math.max(0, Math.floor((bMinX - padFallback - gx0) / tileSpan));
      const tx1 = Math.min(tilesX - 1, Math.floor((bMaxX + padFallback - gx0) / tileSpan));
      const ty0 = Math.max(0, Math.floor((bMinY - padFallback - gy0) / tileSpan));
      const ty1 = Math.min(tilesY - 1, Math.floor((bMaxY + padFallback - gy0) / tileSpan));
      for (let ty = ty0; ty <= ty1; ty++) {
        const baseT = ty * tilesX;
        for (let tx = tx0; tx <= tx1; tx++) {
          this.tileBlobs[baseT + tx].push(b);
        }
      }
    }

    const spineDelta = sub3(rig.chest, rig.pelvis);
    const spineLen = Math.max(1, len3(spineDelta));
    const spineFwd = norm3(spineDelta, v3(0, 0, 1));
    const torsoUp = rig.backDir;
    const torsoSide = norm3(cross3(torsoUp, spineFwd), v3(1, 0, 0));
    const neckDelta = sub3(rig.head, rig.chest);
    const neckLen = Math.max(1, len3(neckDelta));
    const neckDir = norm3(neckDelta, torsoUp);
    const neckBack = norm3(cross3(neckDir, torsoSide), torsoUp);
    const skullS = rig.spec.skullScale;
    const hxLen2 = Math.max(1e-4, dot3(rig.headAxes.x, rig.headAxes.x));
    const hyLen2 = Math.max(1e-4, dot3(rig.headAxes.y, rig.headAxes.y));
    const hzLen2 = Math.max(1e-4, dot3(rig.headAxes.z, rig.headAxes.z));
    const invHx = 1 / (hxLen2 * skullS[0]);
    const invHy = 1 / (hyLen2 * skullS[1]);
    const invHz = 1 / (hzLen2 * skullS[2]);
    const hAxX = rig.headAxes.x;
    const hAxY = rig.headAxes.y;
    const hAxZ = rig.headAxes.z;
    const pelX = rig.pelvis.x, pelY = rig.pelvis.y, pelZ = rig.pelvis.z;
    const midX = rig.mid.x, midY = rig.mid.y, midZ = rig.mid.z;
    const chX = rig.chest.x, chY = rig.chest.y, chZ = rig.chest.z;
    const hdX = rig.head.x, hdY = rig.head.y, hdZ = rig.head.z;
    const ncX = rig.neckCtl.x, ncY = rig.neckCtl.y, ncZ = rig.neckCtl.z;

    let count = 0;
    let minI = gw, minJ = gh, maxI = -1, maxJ = -1;
    const bx = this.bx, by = this.by, bDepth = this.bDepth;
    const inv00 = this.inv00, inv01 = this.inv01, inv11 = this.inv11;
    const dzX = this.dzX, dzY = this.dzY, dzConst = this.dzConst;
    const boundR2 = this.boundR2, partId = this.partId;
    const bMinXArr = this.blobMinX, bMaxXArr = this.blobMaxX;
    const bMinYArr = this.blobMinY, bMaxYArr = this.blobMaxY;
    const bMinXPadArr = this.blobMinXPad, bMaxXPadArr = this.blobMaxXPad;

    for (let j = 0; j < gh; j++) {
      const py = gy0 + j * step;
      const tRowBase = (j >> 2) * tilesX;
      const rowOff = j * gw;
      for (let i = 0; i < gw; i++) {
        const c = rowOff + i;
        if (this.mergedGrid[c] >= 1.8) continue;
        const list = this.tileBlobs[tRowBase + (i >> 2)];
        const lLen = list.length;
        if (lLen === 0) continue;
        const px = gx0 + i * step;

        let bestDepth = -1e9;
        let bestIdx = -1;
        let bestElDist2 = 1e9;
        let bestFallbackIdx = -1;
        let bestFallbackDepth = 0;

        for (let k = 0; k < lLen; k++) {
          const b = list[k];
          if (bestIdx >= 0) {
            if (px < bMinXArr[b] || px > bMaxXArr[b] || py < bMinYArr[b] || py > bMaxYArr[b]) continue;
          } else if (px < bMinXPadArr[b] || px > bMaxXPadArr[b]) {
            continue;
          }
          const dx = px - bx[b];
          const dy = py - by[b];
          if (dx * dx + dy * dy <= boundR2[b]) {
            const q = 1 - (dx * dx * inv00[b] + 2 * dx * dy * inv01[b] + dy * dy * inv11[b]);
            if (q > 0) {
              const d = bDepth[b] + dzX[b] * dx + dzY[b] * dy + Math.sqrt(q * dzConst[b]);
              if (d > bestDepth) {
                bestDepth = d;
                bestIdx = b;
              }
              continue;
            }
          }
          if (bestIdx < 0) {
            const elDist2 = dx * dx * inv00[b] + 2 * dx * dy * inv01[b] + dy * dy * inv11[b];
            if (elDist2 < bestElDist2) {
              bestElDist2 = elDist2;
              bestFallbackIdx = b;
              bestFallbackDepth = bDepth[b] + dzX[b] * dx + dzY[b] * dy;
            }
          }
        }

        if (bestIdx < 0) {
          if (bestFallbackIdx < 0) continue;
          bestIdx = bestFallbackIdx;
          bestDepth = bestFallbackDepth;
        }

        if (i < minI) minI = i;
        if (i > maxI) maxI = i;
        if (j < minJ) minJ = j;
        if (j > maxJ) maxJ = j;

        const wx = px;
        const wy = bestDepth * CAT_SIN_EL - py * CAT_COS_EL;
        const wz = bestDepth * CAT_COS_EL + py * CAT_SIN_EL;
        const part = partId[bestIdx];

        this.activeCells[count] = c;
        this.mPart[count] = part;
        this.mWx[count] = wx;
        this.mWy[count] = wy;
        this.mWz[count] = wz;

        if (part === PART_SKULL) {
          const dx = wx - hdX, dy = wy - hdY, dz = wz - hdZ;
          this.mU[count] = (dx * hAxX.x + dy * hAxX.y + dz * hAxX.z) * invHx;
          this.mV[count] = (dx * hAxY.x + dy * hAxY.y + dz * hAxY.z) * invHy;
          this.mW[count] = (dx * hAxZ.x + dy * hAxZ.y + dz * hAxZ.z) * invHz;
          this.mN[count] = 0;
        } else if (part === PART_BODY) {
          const vx = wx - pelX, vy = wy - pelY, vz = wz - pelZ;
          const tSpine = (vx * spineFwd.x + vy * spineFwd.y + vz * spineFwd.z) / spineLen;
          const tNeckRaw = ((wx - chX) * neckDir.x + (wy - chY) * neckDir.y + (wz - chZ) * neckDir.z) / neckLen;
          if (tNeckRaw > 0.08) {
            const tn = clamp(tNeckRaw, 0, 1);
            const it = 1 - tn;
            const c0 = it * it, c1 = 2 * it * tn, c2 = tn * tn;
            const ox = wx - (c0 * chX + c1 * ncX + c2 * hdX);
            const oy = wy - (c0 * chY + c1 * ncY + c2 * hdY);
            const oz = wz - (c0 * chZ + c1 * ncZ + c2 * hdZ);
            this.mU[count] = 1.0 + tn * 0.4;
            this.mN[count] = tn;
            this.mV[count] = ox * torsoSide.x + oy * torsoSide.y + oz * torsoSide.z;
            this.mW[count] = ox * neckBack.x + oy * neckBack.y + oz * neckBack.z;
          } else {
            const tc = clamp(tSpine, 0, 1);
            const it = 1 - tc;
            const c0 = it * it, c1 = 2 * it * tc, c2 = tc * tc;
            const ox = wx - (c0 * pelX + c1 * midX + c2 * chX);
            const oy = wy - (c0 * pelY + c1 * midY + c2 * chY);
            const oz = wz - (c0 * pelZ + c1 * midZ + c2 * chZ);
            this.mU[count] = tSpine;
            this.mN[count] = 0;
            this.mV[count] = ox * torsoSide.x + oy * torsoSide.y + oz * torsoSide.z;
            this.mW[count] = ox * torsoUp.x + oy * torsoUp.y + oz * torsoUp.z;
          }
        }
        count++;
      }
    }

    const bbox: [number, number, number, number] | undefined = maxI >= minI
      ? [Math.max(0, minI - 2), Math.max(0, minJ - 2), Math.min(gw - 1, maxI + 2), Math.min(gh - 1, maxJ + 2)]
      : undefined;
    return { count, bbox };
  }

  private renderSpeciesMarkings(
    ctx: CanvasRenderingContext2D,
    rig: ResolvedCatRigData,
    pose: CatRigPose,
    coatId: CursorPetCoat,
    palette: CatPalette,
  ) {
    const species = rig.spec.id;
    const isCatCoat = species === 'cat' && (coatId === 'tuxedo' || coatId === 'calico');
    if (species === 'cat' && !isCatCoat) return;

    const cells = this.gridW * this.gridH;
    const spineDelta = sub3(rig.chest, rig.pelvis);
    const spineFwd = norm3(spineDelta, v3(0, 0, 1));
    const torsoUp = rig.backDir;
    const torsoSide = norm3(cross3(torsoUp, spineFwd), v3(1, 0, 0));

    const legDirs = rig.legs.map((lg) => ({
      lg,
      shinDir: norm3(sub3(lg.paw, lg.knee), v3(0, -1, 0)),
      foreMid: lerp3(lg.knee, lg.paw, 0.56),
      ankleSpot: lerp3(lg.knee, lg.paw, 0.72),
      outerDir: norm3(
        add3(v3(0, 0, 0), torsoSide, lg.side),
        v3(lg.side, 0, 0),
      ),
    }));

    const gridA = this.patchGridA;
    const gridB = this.patchGridB;
    const gridC = this.patchGridC;
    const gridD = this.patchGridD;
    gridA.fill(8, 0, cells);
    gridB.fill(8, 0, cells);
    const isTortoise = species === 'tortoise';
    if (isTortoise) {
      gridC.fill(8, 0, cells);
      gridD.fill(8, 0, cells);
    }

    const fishNoseFwd = add3(rig.chest, spineFwd, 21);
    const fishTailBack = add3(rig.pelvis, spineFwd, -6);
    const fishSpanVec = sub3(fishNoseFwd, fishTailBack);
    const fishSpanLen = Math.max(1, len3(fishSpanVec));
    const fishAxis = norm3(fishSpanVec, spineFwd);
    const fishDx = fishNoseFwd.x - fishTailBack.x;
    const fishDy = fishNoseFwd.y - fishTailBack.y;
    const fishDz = fishNoseFwd.z - fishTailBack.z;

    const shellMid = isTortoise
      ? add3(lerp3(rig.pelvis, rig.chest, 0.46), rig.backDir, 5.2)
      : rig.mid;

    const { count: activeCount, bbox: markBbox } = this.buildMarkingSurface(rig);
    let hasA = false;
    let hasB = false;
    let hasC = false;
    let hasD = false;

    for (let a = 0; a < activeCount; a++) {
      const c = this.activeCells[a];
      const part = this.mPart[a];
      const wx = this.mWx[a];
      const wy = this.mWy[a];
      const wz = this.mWz[a];
      const mU = this.mU[a];
      const mV = this.mV[a];
      const mW = this.mW[a];
      const mN = this.mN[a];

      {

        if (species === 'cat' && coatId === 'tuxedo') {
          let whiteSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            const chinCurve = smoothstep(-0.14, -0.44, sy);
            const bridgeW = 0.145 * smoothstep(0.48, 0.02, sy);
            const halfW = mix(bridgeW, 0.80, chinCurve);
            const frontMinZ = 0.24 - 0.46 * smoothstep(-0.12, -0.52, sy);
            const baseMask = Math.max((Math.abs(sx) - halfW) * 20, (frontMinZ - sz) * 20, (sy - 0.46) * 20);
            const eyeOrbit = Math.hypot((Math.abs(sx) - 0.46) / 0.29, (sy - 0.09) / 0.30);
            whiteSdf = clamp(Math.max(baseMask, (1.06 - eyeOrbit) * 18), -6, 6);
          } else if (part === PART_BODY) {
            const tSpine = mU, tNeck = mN, sideOff = mV, dorsalOff = mW;
            if (tNeck > 0) {
              whiteSdf = clamp(Math.max(dorsalOff - 2.8, Math.abs(sideOff) - 10.8), -6, 6);
            } else {
              const shoulderW = sideOff < 0 ? 15.8 : 10.4;
              const chestDorsalLimit = mix(-3.2, 5.0, smoothstep(0.56, 1.0, tSpine));
              const chestBib = Math.max(
                dorsalOff - chestDorsalLimit,
                Math.abs(sideOff) - shoulderW,
                (0.46 - tSpine) * 18,
              );
              const bellyBib = Math.max(
                dorsalOff + 3.6,
                Math.abs(sideOff) - 10.0,
                (-0.08 - tSpine) * 16,
              );
              whiteSdf = clamp(Math.min(chestBib, bellyBib), -6, 6);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const li = part - PART_LEG_START;
            const info = legDirs[li];
            const dSock =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            if (li === 1) {
              const scx = info.foreMid.x + info.outerDir.x * 2.8;
              const scy = info.foreMid.y + info.outerDir.y * 2.8;
              const scz = info.foreMid.z + info.outerDir.z * 2.8;
              const vx = wx - scx;
              const vy = wy - scy;
              const vz = wz - scz;
              const uAlong = vx * info.shinDir.x + vy * info.shinDir.y + vz * info.shinDir.z;
              const uOut = vx * info.outerDir.x + vy * info.outerDir.y + vz * info.outerDir.z;
              const dSpot = Math.hypot(uOut / 2.8, uAlong / 5.0);
              whiteSdf = dSpot < 1 ? (1 - dSpot) * 5.0 : -4.8;
            } else if (li === 0) {
              whiteSdf = clamp(-1.7 - dSock, -5.5, 5.5);
            } else {
              whiteSdf = clamp(-4.2 - dSock, -5.5, 5.5);
            }
          }
          gridA[c] = whiteSdf;
        } else if (species === 'cat' && coatId === 'calico') {
          let gingerSdf = 6;
          let espressoSdf = 6;

          if (part === PART_EAR_L || part === PART_EAR_R) {
            espressoSdf = -4.5;
            gingerSdf = -5.5;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            const blazeHalf = mix(0.11, 0.16, smoothstep(0.55, 0.04, sy));
            const muzzleOpen = smoothstep(-0.02, -0.22, sy) * smoothstep(-0.22, 0.15, sz);
            const leftCutY = -0.32 + 0.28 * Math.max(0, sz);
            const rightCutY = -0.36 + 0.24 * Math.max(0, sz);

            if (sx < 0) {
              const gLeft = Math.max((sx + blazeHalf) * 20, (leftCutY - sy) * 20);
              const eLeft = Math.max((sx + 0.24) * 20, (leftCutY + 0.08 - sy) * 20);
              gingerSdf = Math.min(gingerSdf, gLeft);
              espressoSdf = Math.min(espressoSdf, eLeft);
            } else {
              const gRight = Math.max((blazeHalf - sx) * 20, (rightCutY - sy) * 20);
              const crownCutY = 0.18 + 0.12 * Math.max(0, sz);
              const eRightTop = Math.max((0.14 - sx) * 20, (crownCutY - sy) * 20);
              const eBack = Math.max((0.12 - sx) * 20, (sz + 0.12) * 20, (-0.18 - sy) * 20);
              gingerSdf = Math.min(gingerSdf, gRight);
              espressoSdf = Math.min(espressoSdf, Math.min(eRightTop, eBack));
            }

            if (sz < -0.22) {
              gingerSdf = Math.min(gingerSdf, Math.max((sz + 0.22) * 20, (-0.42 - sy) * 20));
              espressoSdf = Math.min(espressoSdf, Math.max((sz + 0.30) * 20, (-0.28 - sy) * 20));
            }

            if (muzzleOpen > 0.15) {
              const keepMuzzle = Math.max((Math.abs(sx) - 0.82) * 20, (sy + 0.06) * 20);
              if (keepMuzzle < 0) {
                gingerSdf = Math.max(gingerSdf, -keepMuzzle * muzzleOpen);
                espressoSdf = Math.max(espressoSdf, -keepMuzzle * muzzleOpen);
              }
            }

            const dChin = Math.hypot((sx + 0.17) / 0.22, (sy + 0.68) / 0.24, (sz - 0.62) / 0.38);
            if (dChin < 1.25) {
              gingerSdf = Math.min(gingerSdf, (dChin - 1.0) * 10);
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, tNeck = mN, sideOff = mV, dorsalOff = mW;
            if (tNeck > 0) {
              gingerSdf = Math.max(2.0 - dorsalOff, (tNeck - 0.65) * 18);
              espressoSdf = Math.max(3.4 - dorsalOff, (tNeck - 0.55) * 18);
            } else {
              const gShoulder = Math.max(
                sideOff + 2.8,
                (-9.6 - dorsalOff),
                (0.40 - tSpine) * 20,
                (tSpine - 0.90) * 20,
              );
              const saddleBellyCut = -5.5 + 3.5 * smoothstep(0.0, 0.65, tSpine);
              const eSaddle = Math.max(
                (sideOff - 6.5),
                (saddleBellyCut - dorsalOff),
                (-0.08 - tSpine) * 20,
                (tSpine - 0.70) * 20,
              );
              const gSaddleHalo = eSaddle - 2.6;

              const gRightHip = Math.max(
                (4.5 - sideOff),
                (-5.0 - dorsalOff),
                (-0.05 - tSpine) * 20,
                (tSpine - 0.44) * 20,
              );
              const eRightHip = Math.max(
                (6.2 - sideOff),
                (-2.4 - dorsalOff),
                (0.02 - tSpine) * 20,
                (tSpine - 0.34) * 20,
              );

              gingerSdf = Math.min(gShoulder, gSaddleHalo, gRightHip);
              espressoSdf = Math.min(eSaddle, eRightHip);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const li = part - PART_LEG_START;
            const info = legDirs[li];
            const dSock =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            if (li === 0) {
              const scx = info.ankleSpot.x + info.outerDir.x * 3.1;
              const scy = info.ankleSpot.y + info.outerDir.y * 3.1;
              const scz = info.ankleSpot.z + info.outerDir.z * 3.1;
              const dSpot = Math.hypot(wx - scx, wy - scy, wz - scz);
              gingerSdf = (dSpot - 3.3) * 1.6;
              espressoSdf = (dSpot - 2.1) * 1.6;
            } else if (li === 3) {
              gingerSdf = dSock + 5.0;
              espressoSdf = dSock + 6.2;
            } else if (li === 2) {
              gingerSdf = dSock + 7.2;
              espressoSdf = dSock + 8.4;
            }
          } else if (part === PART_TAIL) {
            let bestT = 0;
            let bestDist2 = 1e9;
            for (let k = 0; k < rig.tail.length; k++) {
              const tp = rig.tail[k];
              const d2 = (wx - tp.x) * (wx - tp.x) + (wy - tp.y) * (wy - tp.y) + (wz - tp.z) * (wz - tp.z);
              if (d2 < bestDist2) {
                bestDist2 = d2;
                bestT = k / Math.max(1, rig.tail.length - 1);
              }
            }
            gingerSdf = -4.5;
            espressoSdf = Math.max((0.20 - bestT) * 18, (bestT - 0.80) * 18) - 0.4;
          }

          gridA[c] = clamp(gingerSdf, -6, 6);
          gridB[c] = clamp(espressoSdf, -6, 6);
        } else if (species === 'shiba' || species === 'wolf') {
          let lightSdf = 6;
          let accSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            const cheekFlare = smoothstep(-0.35, -0.05, sz) * smoothstep(0.28, -0.18, sy);
            const cheekCutY = species === 'shiba' ? 0.08 - 0.12 * Math.abs(sx) : -0.04 - 0.16 * Math.abs(sx);
            const muzzleLight = Math.max(
              (sy - cheekCutY) * 18,
              (0.18 - sz) * 14,
              (Math.abs(sx) - (0.94 + 0.18 * cheekFlare)) * 18,
            );
            lightSdf = Math.min(lightSdf, muzzleLight);
            if (species === 'shiba') {
              const browD = Math.min(
                Math.hypot((sx - 0.36) / 0.13, (sy - 0.34) / 0.10, (sz - 0.65) / 0.42),
                Math.hypot((sx + 0.36) / 0.13, (sy - 0.34) / 0.10, (sz - 0.65) / 0.42),
              );
              if (browD < 1.35) {
                lightSdf = Math.min(lightSdf, (browD - 1.0) * 10);
              }
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, tNeck = mN, dorsalOff = mW, sideOff = mV;
            if (tNeck > 0) {
              lightSdf = Math.max(dorsalOff + 2.5, Math.abs(sideOff) - 10.5);
            } else {
              const chestBib = Math.max(dorsalOff + 1.5, (0.70 - tSpine) * 18, Math.abs(sideOff) - 11.2);
              const bellyStrip = Math.max(dorsalOff + 4.4, Math.abs(sideOff) - 9.8);
              lightSdf = Math.min(chestBib, bellyStrip);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dSock =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            lightSdf = dSock + 1.8;
          } else if (part === PART_TAIL) {
            let bestT = 0;
            let bestD2 = 1e9;
            for (let k = 0; k < rig.tail.length; k++) {
              const tp = rig.tail[k];
              const d2 = (wx - tp.x) * (wx - tp.x) + (wy - tp.y) * (wy - tp.y) + (wz - tp.z) * (wz - tp.z);
              if (d2 < bestD2) {
                bestD2 = d2;
                bestT = k / Math.max(1, rig.tail.length - 1);
              }
            }
            if (bestT > 0.72) lightSdf = -(bestT - 0.72) * 14;
            if (species === 'wolf' && bestT > 0.45 && bestT < 0.74) accSdf = -2.8;
          }
          gridA[c] = clamp(lightSdf, -6, 6);
          gridB[c] = clamp(accSdf, -6, 6);
        } else if (species === 'goat') {
          let lightSdf = 6;
          let accSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            const blaze = Math.max((Math.abs(sx) - 0.24) * 18, (0.35 - sz) * 12, (sy - 0.45) * 14);
            const snoutLight = Math.max((0.68 - sz) * 16, (sy - 0.08) * 16);
            lightSdf = Math.min(blaze, snoutLight);
            if (sy < -0.58 && sz > 0.45) {
              accSdf = Math.max((sy + 0.52) * 16, (Math.abs(sx) - 0.42) * 16);
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, dorsalOff = mW, sideOff = mV;
            lightSdf = Math.max(dorsalOff + 4.5, Math.abs(sideOff) - 9.0);
            if (coatId === 'pied') {
              const saddle = Math.max((0.15 - tSpine) * 16, (tSpine - 0.78) * 16, -2.5 - dorsalOff);
              accSdf = saddle;
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dHoof =
              (wx - info.lg.foot.x) * info.shinDir.x +
              (wy - info.lg.foot.y) * info.shinDir.y +
              (wz - info.lg.foot.z) * info.shinDir.z;
            accSdf = -1.6 - dHoof;
          } else if (part === PART_TAIL) {
            accSdf = -3.8;
          }
          gridA[c] = clamp(lightSdf, -6, 6);
          gridB[c] = clamp(accSdf, -6, 6);
        } else if (species === 'sheep') {
          let woolHiSdf = 6;
          let bareSdf = 6;
          if (part === PART_EAR_L || part === PART_EAR_R) {
            bareSdf = -5.0;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            // Keep wool topknot crown (top y > 0.46) bright wool; paint smooth forward face & muzzle bare accent
            const inTopknot = sy > 0.44 && Math.abs(sx) < 0.72 && sz < 0.55;
            if (inTopknot) {
              woolHiSdf = -(sy - 0.44) * 16;
            } else {
              bareSdf = Math.max((-0.05 - sz) * 18, (sy - 0.52) * 18);
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dLeg =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            bareSdf = -6.0 - dLeg;
          }
          gridA[c] = clamp(woolHiSdf, -6, 6);
          gridB[c] = clamp(bareSdf, -6, 6);
        } else if (species === 'cow') {
          let muzzlePinkSdf = 6;
          let spotSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            // Wide soft cow muzzle lower front
            muzzlePinkSdf = Math.max((0.68 - sz) * 18, (sy + 0.04) * 18);
            if (coatId === 'dairy' || coatId === 'strawberry') {
              const eyePatch = Math.hypot((sx - 0.42) / 0.36, (sy - 0.16) / 0.38, (sz - 0.42) / 0.52);
              if (eyePatch < 1.35) spotSdf = Math.min(spotSdf, (eyePatch - 1.0) * 12);
              const leftEarPatch = sx < -0.58 && sz < 0.35 ? -3.2 : 6;
              spotSdf = Math.min(spotSdf, leftEarPatch);
            } else if (coatId === 'caramel') {
              muzzlePinkSdf = Math.min(
                muzzlePinkSdf,
                Math.max((Math.abs(sx) - 0.22) * 16, (0.35 - sz) * 14, (sy - 0.52) * 14),
              );
            }
          } else if (part === PART_EAR_L && (coatId === 'dairy' || coatId === 'strawberry')) {
            spotSdf = -4.2;
          } else if (part === PART_BODY) {
            const tSpine = mU, dorsalOff = mW, sideOff = mV;
            if (tSpine < 0.22 && dorsalOff < -8.0 && Math.abs(sideOff) < 8.0) {
              muzzlePinkSdf = dorsalOff + 8.0;
            }
            if (coatId === 'dairy' || coatId === 'strawberry') {
              const pBack = Math.max((0.36 - tSpine) * 18, (tSpine - 0.78) * 18, (sideOff - 3.5), (-3.0 - dorsalOff));
              const pHip = Math.max((-0.05 - tSpine) * 18, (tSpine - 0.30) * 18, (3.2 - sideOff), (-2.0 - dorsalOff));
              const pChest = Math.max((0.68 - tSpine) * 18, (4.5 - Math.abs(sideOff - 8.5)) * -1, (1.0 - dorsalOff));
              spotSdf = Math.min(pBack, pHip, pChest);
            }
          } else if (part === PART_TAIL) {
            let bestT = 0;
            let bestD2 = 1e9;
            for (let k = 0; k < rig.tail.length; k++) {
              const tp = rig.tail[k];
              const d2 = (wx - tp.x) * (wx - tp.x) + (wy - tp.y) * (wy - tp.y) + (wz - tp.z) * (wz - tp.z);
              if (d2 < bestD2) {
                bestD2 = d2;
                bestT = k / Math.max(1, rig.tail.length - 1);
              }
            }
            if (bestT > 0.74) spotSdf = -(bestT - 0.74) * 18;
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dHoof =
              (wx - info.lg.foot.x) * info.shinDir.x +
              (wy - info.lg.foot.y) * info.shinDir.y +
              (wz - info.lg.foot.z) * info.shinDir.z;
            spotSdf = -1.8 - dHoof;
          }
          gridA[c] = clamp(muzzlePinkSdf, -6, 6);
          gridB[c] = clamp(spotSdf, -6, 6);
        } else if (species === 'frog') {
          let bellySdf = 6;
          let spotSdf = 6;
          if (part === PART_SKULL) {
            const sy = mV, sz = mW;
            if (sy < -0.18 && sz > 0.05) {
              bellySdf = (sy + 0.18) * 18;
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW, sideOff = mV, tSpine = mU;
            if (dorsalOff < -2.6 || (tSpine > 0.78 && dorsalOff < 1.5)) {
              bellySdf = Math.min(dorsalOff + 2.6, Math.abs(sideOff) - 16.5);
            }
            if ((coatId === 'dart' || coatId === 'mint' || coatId === 'lily') && dorsalOff > 3.2) {
              const s1 = Math.hypot((sideOff - 6.0) / 4.2, (tSpine - 0.42) / 0.18);
              const s2 = Math.hypot((sideOff + 6.8) / 3.8, (tSpine - 0.62) / 0.16);
              const s3 = Math.hypot((sideOff - 3.2) / 3.4, (tSpine - 0.22) / 0.15);
              spotSdf = (Math.min(s1, s2, s3) - 1.0) * 6.5;
            }
          }
          gridA[c] = clamp(bellySdf, -6, 6);
          gridB[c] = clamp(spotSdf, -6, 6);
        } else if (species === 'clownfish') {
          const vx = wx - fishTailBack.x;
          const vy = wy - fishTailBack.y;
          const vz = wz - fishTailBack.z;
          const tFish = (vx * fishAxis.x + vy * fishAxis.y + vz * fishAxis.z) / fishSpanLen;
          const tfc = clamp(tFish, 0, 1);
          const ox = wx - (fishTailBack.x + fishDx * tfc);
          const oy = wy - (fishTailBack.y + fishDy * tfc);
          const oz = wz - (fishTailBack.z + fishDz * tfc);
          const dorsalDist = ox * torsoUp.x + oy * torsoUp.y + oz * torsoUp.z;

          // Classic 3 clownfish vertical white bands: head cheek, mid saddle (with slight bulge), tail peduncle
          const cheekBand = Math.abs(tFish - 0.78) - 0.056;
          const midBulge = Math.max(0, 1 - Math.abs(dorsalDist) / 14) * 0.032;
          const midBand = Math.abs(tFish - (0.45 + midBulge)) - 0.088;
          const tailBand = Math.abs(tFish - 0.05) - 0.064;
          let bandSdf = Math.min(cheekBand, midBand, tailBand) * 44;
          // Exclude white bands from pectoral side fins & upper dorsal crests
          if (part === PART_EAR_L || part === PART_EAR_R) {
            bandSdf = 6;
          }
          const rimSdf = Math.min(bandSdf - 2.1, (dorsalDist > 15.5 || dorsalDist < -12.5 ? -2.4 : 6));
          gridA[c] = clamp(bandSdf, -6, 6);
          gridB[c] = clamp(rimSdf, -6, 6);
        } else if (species === 'horse') {
          let lightSdf = 6;
          let pointSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sz > 0.12 && sy > -0.62 && sy < 0.56) {
              const blazeW = mix(0.11, 0.14, smoothstep(0.45, -0.35, sy));
              lightSdf = (Math.abs(sx) - blazeW) * 16;
            }
            if (coatId === 'pinto' && sz < 0.25 && sy > -0.1) {
              pointSdf = (Math.hypot((sx - 0.18) / 0.55, (sy - 0.25) / 0.52) - 1.0) * 10;
            }
          } else if (part === PART_EAR_L || part === PART_EAR_R) {
            if (coatId === 'bay' || coatId === 'pinto') {
              pointSdf = -4.5;
            }
          } else if (part === PART_BODY) {
            for (let m = 0; m < rig.manePts.length; m++) {
              const mp = rig.manePts[m];
              const md = Math.hypot(wx - mp.x, wy - mp.y, wz - mp.z) - 6.8;
              if (md < pointSdf) pointSdf = md;
            }
            if (rig.tail.length > 0) {
              const tp0 = rig.tail[0];
              const td = Math.hypot(wx - tp0.x, wy - tp0.y, wz - tp0.z) - 5.2;
              if (td < pointSdf) pointSdf = td;
            }
            if (coatId === 'pinto') {
              const tSpine = mU, sideOff = mV, dorsalOff = mW;
              const dSaddle = Math.hypot((tSpine - 0.52) / 0.24, (dorsalOff - 2.0) / 10.5, (sideOff - 1.5) / 12.5);
              const dRump = Math.hypot((tSpine - 0.12) / 0.20, (dorsalOff - 1.5) / 10.0, (sideOff + 3.0) / 11.0);
              pointSdf = Math.min(pointSdf, (Math.min(dSaddle, dRump) - 1.0) * 8);
            }
          } else if (part === PART_TAIL) {
            pointSdf = -4.5;
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dHoof =
              (wx - info.lg.foot.x) * info.shinDir.x +
              (wy - info.lg.foot.y) * info.shinDir.y +
              (wz - info.lg.foot.z) * info.shinDir.z;
            if (coatId === 'bay' || coatId === 'moonlight') {
              pointSdf = -3.4 - dHoof;
            } else if (coatId === 'chestnut') {
              lightSdf = Math.max(dHoof + 0.8, -5.2 - dHoof);
              pointSdf = -0.6 - dHoof;
            } else if (coatId === 'palomino') {
              lightSdf = Math.max(dHoof + 1.6, -5.6 - dHoof);
            } else if (coatId === 'pinto') {
              pointSdf = -0.8 - dHoof;
            }
          }
          gridA[c] = clamp(lightSdf, -6, 6);
          gridB[c] = clamp(pointSdf, -6, 6);
        } else if (species === 'rabbit') {
          let whiteSdf = 6;
          let patchSdf = 6;
          if (part === PART_EAR_L || part === PART_EAR_R) {
            if (coatId === 'dutch') patchSdf = -5.0;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (coatId === 'dutch') {
              const blazeW = mix(0.10, 0.34, smoothstep(0.45, -0.35, sy));
              if (Math.abs(sx) > blazeW && sz > -0.65 && sy < 0.56) {
                patchSdf = -(Math.abs(sx) - blazeW) * 14;
              }
            } else if (sy < -0.26 && sz > 0.15) {
              whiteSdf = (sy + 0.26) * 14;
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, dorsalOff = mW;
            if (dorsalOff < -3.0 || (tSpine > 0.72 && dorsalOff < 1.2)) {
              whiteSdf = Math.min(dorsalOff + 3.0, -0.8);
            }
            if (coatId === 'dutch' && tSpine < 0.44) {
              patchSdf = (tSpine - 0.44) * 18;
            }
          } else if (part >= PART_LEG_START + 2 && part <= PART_LEG_START + 3 && coatId === 'dutch') {
            const info = legDirs[part - PART_LEG_START];
            const dSock =
              (wx - info.lg.foot.x) * info.shinDir.x +
              (wy - info.lg.foot.y) * info.shinDir.y +
              (wz - info.lg.foot.z) * info.shinDir.z;
            if (dSock < -2.4) patchSdf = dSock + 2.4;
          }
          gridA[c] = clamp(whiteSdf, -6, 6);
          gridB[c] = clamp(patchSdf, -6, 6);
        } else if (species === 'gecko') {
          let bellySdf = 6;
          let spotSdf = 6;
          const spotBoost = coatId === 'leopard' ? 1.0 : coatId === 'blizzard' ? 0.0 : 0.72;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sy < -0.18 && sz > 0.0) {
              bellySdf = (sy + 0.18) * 14;
            }
            if (spotBoost > 0.1 && sy > 0.12 && sz < 0.42) {
              const g1 = Math.hypot((sx - 0.22) / 0.16, (sz - 0.05) / 0.18);
              const g2 = Math.hypot((sx + 0.24) / 0.15, (sz + 0.12) / 0.16);
              const g3 = Math.hypot(sx / 0.14, (sz + 0.28) / 0.15);
              spotSdf = (Math.min(g1, g2, g3) - 1.0) * 6.5;
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, sideOff = mV, dorsalOff = mW;
            if (dorsalOff < -1.8) {
              bellySdf = dorsalOff + 1.8;
            }
            if (spotBoost > 0.1 && dorsalOff > 1.8) {
              const d1 = Math.hypot((tSpine - 0.28) / 0.12, (sideOff - 3.6) / 3.4);
              const d2 = Math.hypot((tSpine - 0.50) / 0.13, (sideOff + 3.8) / 3.4);
              const d3 = Math.hypot((tSpine - 0.72) / 0.12, (sideOff - 2.8) / 3.2);
              const d4 = Math.hypot((tSpine - 0.84) / 0.11, (sideOff + 3.2) / 3.0);
              spotSdf = (Math.min(d1, d2, d3, d4) - 1.0) * 6.2;
            }
          } else if (part === PART_TAIL && spotBoost > 0.1) {
            let bestT = 0;
            let bestD2 = 1e9;
            for (let k = 0; k < rig.tail.length; k++) {
              const tp = rig.tail[k];
              const d2 = (wx - tp.x) * (wx - tp.x) + (wy - tp.y) * (wy - tp.y) + (wz - tp.z) * (wz - tp.z);
              if (d2 < bestD2) {
                bestD2 = d2;
                bestT = k / Math.max(1, rig.tail.length - 1);
              }
            }
            if (wy > rig.pelvis.y - 2) {
              const tBand1 = Math.abs(bestT - 0.28) - 0.08;
              const tBand2 = Math.abs(bestT - 0.56) - 0.08;
              const tBand3 = Math.abs(bestT - 0.80) - 0.07;
              spotSdf = Math.min(tBand1, tBand2, tBand3) * 28;
            }
          }
          gridA[c] = clamp(bellySdf, -6, 6);
          gridB[c] = clamp(spotSdf, -6, 6);
        } else if (species === 'panda') {
          let darkSdf = 6;
          if (part === PART_EAR_L || part === PART_EAR_R || (part >= PART_LEG_START && part <= PART_LEG_START + 3)) {
            darkSdf = -5.0;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sz > 0.10) {
              for (const side of [-1, 1]) {
                const dx = sx - side * 0.48;
                const dy = sy - 0.04;
                const ca = Math.cos(side * 0.34);
                const sa = Math.sin(side * 0.34);
                const u = dx * ca - dy * sa;
                const v = dx * sa + dy * ca;
                const dPatch = (Math.hypot(u / 0.25, v / 0.29) - 1.0) * 14;
                if (dPatch < darkSdf) darkSdf = dPatch;
              }
            }
          } else if (part === PART_BODY) {
            const tSpine = mU, tNeck = mN;
            if (tNeck > 0) {
              if (tNeck < 0.44) darkSdf = (tNeck - 0.44) * 16;
            } else if (tSpine > 0.42 && tSpine < 0.96) {
              darkSdf = Math.max((0.42 - tSpine) * 20, (tSpine - 0.96) * 20);
            }
          }
          gridA[c] = 6;
          gridB[c] = clamp(darkSdf, -6, 6);
        } else if (species === 'capybara') {
          let lightSdf = 6;
          let darkSdf = 6;
          if (part === PART_EAR_L || part === PART_EAR_R) {
            darkSdf = -4.5;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sz > 0.44 && sy < 0.22 && Math.abs(sx) < 0.56) {
              darkSdf = Math.max((0.44 - sz) * 16, (sy - 0.22) * 16, (Math.abs(sx) - 0.56) * 16);
            } else if (sy < -0.32 && sz < 0.35) {
              lightSdf = (sy + 0.32) * 14;
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW;
            if (dorsalOff < -3.6) {
              lightSdf = dorsalOff + 3.6;
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dSock =
              (wx - info.lg.foot.x) * info.shinDir.x +
              (wy - info.lg.foot.y) * info.shinDir.y +
              (wz - info.lg.foot.z) * info.shinDir.z;
            darkSdf = -2.0 - dSock;
          }
          gridA[c] = clamp(lightSdf, -6, 6);
          gridB[c] = clamp(darkSdf, -6, 6);
        } else if (species === 'mouse') {
          let lightSdf = 6;
          let accentSdf = 6;
          if (part === PART_TAIL) {
            accentSdf = -4.5;
          } else if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sy < -0.18 && sz > -0.15) {
              lightSdf = (sy + 0.18) * 14;
            }
            if (coatId === 'harvest' && Math.abs(sx) < 0.20 && sz > 0.25 && sy > -0.15) {
              lightSdf = Math.min(lightSdf, (Math.abs(sx) - 0.20) * 14);
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW;
            if (dorsalOff < -2.6) {
              lightSdf = dorsalOff + 2.6;
            }
          } else if (part >= PART_LEG_START && part <= PART_LEG_START + 3) {
            const info = legDirs[part - PART_LEG_START];
            const dPaw =
              (wx - info.lg.paw.x) * info.shinDir.x +
              (wy - info.lg.paw.y) * info.shinDir.y +
              (wz - info.lg.paw.z) * info.shinDir.z;
            if (coatId === 'harvest') {
              lightSdf = -2.2 - dPaw;
            }
            accentSdf = -2.6 - dPaw;
          }
          gridA[c] = clamp(lightSdf, -6, 6);
          gridB[c] = clamp(accentSdf, -6, 6);
        } else if (species === 'duck') {
          let lightSdf = 6;
          let accentSdf = 6;
          let mallardHeadSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sz > 0.36 && sy < 0.24 && Math.abs(sx) < 0.80) {
              accentSdf = Math.max((0.36 - sz) * 18, (sy - 0.24) * 18);
            } else if (coatId === 'mallard') {
              mallardHeadSdf = -4.5;
            } else if (sy < -0.35 && sz < 0.35) {
              lightSdf = (sy + 0.35) * 14;
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW, tNeck = mN;
            if (coatId === 'mallard' && tNeck > 0.35) {
              if (tNeck > 0.60) mallardHeadSdf = -(tNeck - 0.60) * 16;
              else lightSdf = -(0.60 - tNeck) * 14;
            } else if (dorsalOff < -2.4) {
              lightSdf = dorsalOff + 2.4;
            }
          } else if (part >= PART_LEG_START + 2 && part <= PART_LEG_START + 3) {
            accentSdf = -4.8;
          }
          gridA[c] = clamp(coatId === 'mallard' && mallardHeadSdf < lightSdf ? 6 : lightSdf, -6, 6);
          gridB[c] = clamp(accentSdf, -6, 6);
          if (coatId === 'mallard' && mallardHeadSdf < 0) {
            gridA[c] = clamp(mallardHeadSdf, -6, 6);
          }
        } else if (species === 'penguin') {
          let whiteSdf = 6;
          let beakFootSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sz > 0.44 && sy < 0.18 && Math.abs(sx) < 0.44) {
              beakFootSdf = Math.max((0.44 - sz) * 18, (sy - 0.18) * 18, (Math.abs(sx) - 0.44) * 16);
            } else if (sz > 0.14 && sy < 0.44) {
              const cheekL = Math.hypot((sx - 0.28) / 0.40, (sy - 0.04) / 0.42);
              const cheekR = Math.hypot((sx + 0.28) / 0.40, (sy - 0.04) / 0.42);
              const jawW = Math.hypot(sx / 0.42, (sy + 0.35) / 0.42);
              whiteSdf = (Math.min(cheekL, cheekR, jawW) - 1.0) * 14;
            }
          } else if (part === PART_BODY) {
            const sideOff = mV, dorsalOff = mW, tSpine = mU;
            const isBellyFront = dorsalOff < 2.8 && Math.abs(sideOff) < 12.2 && tSpine > -0.15;
            if (isBellyFront) {
              whiteSdf = Math.max(dorsalOff - 2.8, Math.abs(sideOff) - 12.2);
            }
          } else if (part >= PART_LEG_START + 2 && part <= PART_LEG_START + 3) {
            beakFootSdf = -4.5;
          }
          gridA[c] = clamp(whiteSdf, -6, 6);
          gridB[c] = clamp(beakFootSdf, -6, 6);
        } else if (species === 'shark') {
          let bellySdf = 6;
          let gillSdf = 6;
          if (part === PART_SKULL) {
            const sx = mU, sy = mV, sz = mW;
            if (sy < -0.10) {
              bellySdf = (sy + 0.10) * 16;
            }
            if (sz > -0.45 && sz < 0.05 && Math.abs(sx) > 0.55 && sy > -0.25 && sy < 0.25) {
              const s1 = Math.abs(sz + 0.08) - 0.035;
              const s2 = Math.abs(sz + 0.22) - 0.035;
              const s3 = Math.abs(sz + 0.36) - 0.035;
              gillSdf = Math.min(s1, s2, s3) * 14;
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW;
            if (dorsalOff < -2.4) {
              bellySdf = dorsalOff + 2.4;
            }
          } else if (part === PART_EAR_L || part === PART_EAR_R) {
            const dUnder = wy - (rig.chest.y - 4.0);
            if (dUnder < -1.2) bellySdf = dUnder + 1.2;
          }
          gridA[c] = clamp(bellySdf, -6, 6);
          gridB[c] = clamp(gillSdf, -6, 6);
        } else if (species === 'axolotl') {
          let bellySdf = 6;
          let gillSdf = 6;
          if (part === PART_EAR_L || part === PART_EAR_R) {
            gillSdf = -4.5;
          } else if (part === PART_SKULL) {
            const sy = mV;
            if (sy < -0.22) {
              bellySdf = (sy + 0.22) * 14;
            }
          } else if (part === PART_BODY) {
            const dorsalOff = mW;
            if (dorsalOff < -2.2) {
              bellySdf = dorsalOff + 2.2;
            }
          } else if (part === PART_TAIL) {
            const dorsalOff = mW;
            if (Math.abs(dorsalOff) > 4.2) {
              gillSdf = -(Math.abs(dorsalOff) - 4.2) * 0.7;
            }
          }
          gridA[c] = clamp(bellySdf, -6, 6);
          gridB[c] = clamp(gillSdf, -6, 6);
        } else if (species === 'tortoise') {
          let plastronSdf = 6;
          let carapaceSdf = 6;
          let plateSdf = 6;
          let middleSdf = 6;
          if (part === PART_BODY) {
            const rx = wx - shellMid.x;
            const ry = wy - shellMid.y;
            const rz = wz - shellMid.z;
            const dxS = rx * torsoSide.x + ry * torsoSide.y + rz * torsoSide.z;
            const dyU = rx * rig.backDir.x + ry * rig.backDir.y + rz * rig.backDir.z;
            const dzF = rx * spineFwd.x + ry * spineFwd.y + rz * spineFwd.z;
            const atX = dzF / 22.8;
            const atY = dxS / 20.5;
            const atZ = dyU / 16.5;
            const shellDist3 = Math.hypot(atX, atY, atZ);
            const radialShell = Math.hypot(dxS / 21.5, dzF / 24.5);
            if (dyU < -4.2 && radialShell < 1.15 && dzF < 23.0) {
              plastronSdf = dyU + 4.2;
            } else if (dyU >= -3.6 && shellDist3 < 1.10 && dzF < 22.4) {
              carapaceSdf = Math.max(-3.6 - dyU, (shellDist3 - 1.10) * 18, dzF - 22.4);
              // Pitterpat model.rs Pattern::Scutes: 3D Voronoi distance gap between 11 normalized dome centers
              let f0 = 1e9;
              let f1 = 1e9;
              for (let s = 0; s < TORTOISE_SCUTES.length; s++) {
                const sc = TORTOISE_SCUTES[s];
                const dx = atX - sc[0];
                const dy = atY - sc[1];
                const dz = atZ - sc[2];
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (d < f0) {
                  f1 = f0;
                  f0 = d;
                } else if (d < f1) {
                  f1 = d;
                }
              }
              const gap = f1 - f0;
              plateSdf = Math.max(carapaceSdf + 1.1, (0.088 - gap) * 42);
              middleSdf = Math.max(plateSdf + 0.4, (f0 - 0.165) * 28);
            }
          }
          gridA[c] = clamp(plastronSdf, -6, 6);
          gridB[c] = clamp(carapaceSdf, -6, 6);
          gridC[c] = clamp(plateSdf, -6, 6);
          gridD[c] = clamp(middleSdf, -6, 6);
          if (plateSdf < 0) hasC = true;
          if (middleSdf < 0) hasD = true;
        }
        if (gridA[c] < 0) hasA = true;
        if (gridB[c] < 0) hasB = true;
      }
    }

    if (!markBbox && !isTortoise) return;

    if (species === 'cat' && coatId === 'tuxedo') {
      if (hasA && markBbox) {
        this.boxSmoothGrid(gridA, 1, markBbox);
        ctx.fillStyle = '#f8f9fa';
        this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 5, markBbox));
        ctx.fill();
      }
    } else if (species === 'cat' && coatId === 'calico') {
      if (hasA && markBbox) {
        this.boxSmoothGrid(gridA, 1, markBbox);
        ctx.fillStyle = '#d58b42';
        this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 5, markBbox));
        ctx.fill();
      }
      if (hasB && markBbox) {
        this.boxSmoothGrid(gridB, 1, markBbox);
        ctx.fillStyle = '#31241c';
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 5, markBbox));
        ctx.fill();
      }
    } else if (species === 'clownfish') {
      if (hasB && markBbox) {
        this.boxSmoothGrid(gridB, 1, markBbox);
        if (palette.finRim) {
          ctx.fillStyle = palette.finRim;
          this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
          ctx.fill();
        }
      }
      if (hasA && markBbox) {
        this.boxSmoothGrid(gridA, 1, markBbox);
        if (palette.light) {
          ctx.fillStyle = palette.light;
          this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 4, markBbox));
          ctx.fill();
        }
      }
    } else if (species === 'sheep') {
      if (hasB && markBbox && palette.accent) {
        this.boxSmoothGrid(gridB, 1, markBbox);
        ctx.fillStyle = palette.accent;
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
        ctx.fill();
      }
      if (hasA && markBbox && palette.light) {
        this.boxSmoothGrid(gridA, 1, markBbox);
        ctx.fillStyle = palette.light;
        this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 4, markBbox));
        ctx.fill();
      }
    } else if (isTortoise) {
      if (hasB && markBbox && palette.stripe) {
        this.boxSmoothGrid(gridB, 1, markBbox);
        ctx.fillStyle = palette.stripe;
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
        ctx.fill();
      }
      if (hasC && markBbox && palette.accent) {
        this.boxSmoothGrid(gridC, 1, markBbox);
        ctx.fillStyle = palette.accent;
        this.traceSmoothLoops(ctx, this.extractContours(gridC, 0, 3, markBbox));
        ctx.fill();
      }
      if (hasD && markBbox && palette.light) {
        this.boxSmoothGrid(gridD, 1, markBbox);
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = palette.light;
        this.traceSmoothLoops(ctx, this.extractContours(gridD, 0, 3, markBbox));
        ctx.fill();
        ctx.restore();
      }
      if (hasA && markBbox && palette.light) {
        this.boxSmoothGrid(gridA, 1, markBbox);
        ctx.fillStyle = palette.light;
        this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 4, markBbox));
        ctx.fill();
      }
    } else {
      if (hasA && markBbox) this.boxSmoothGrid(gridA, 1, markBbox);
      if (hasB && markBbox) this.boxSmoothGrid(gridB, 1, markBbox);
      if (hasB && markBbox && palette.accent && species !== 'frog' && species !== 'gecko') {
        ctx.fillStyle = palette.accent;
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
        ctx.fill();
      }
      const lightFill = species === 'frog' && (pose.throatPuff ?? 0) > 0.25 && palette.vocalSac
        ? palette.vocalSac
        : species === 'duck' && coatId === 'mallard' && palette.stripe
          ? palette.stripe
          : palette.light;
      if (hasA && markBbox && lightFill) {
        ctx.fillStyle = lightFill;
        this.traceSmoothLoops(ctx, this.extractContours(gridA, 0, 4, markBbox));
        ctx.fill();
      }
      if (hasB && markBbox && species === 'frog' && palette.accent) {
        ctx.fillStyle = palette.accent;
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
        ctx.fill();
      }
      if (hasB && markBbox && species === 'gecko' && (palette.stripe ?? palette.accent)) {
        ctx.fillStyle = palette.stripe ?? palette.accent ?? '#5b4331';
        this.traceSmoothLoops(ctx, this.extractContours(gridB, 0, 4, markBbox));
        ctx.fill();
      }
    }

    // Crisp vector horns for goat / cow inside silhouette clip
    this.drawProjectedHorns(ctx, rig, palette);

    // Inner pink ears on pointed, side, bunny & round-mouse ears
    if (palette.earInner && (rig.spec.ear.style.startsWith('pointed-') || rig.spec.ear.style.startsWith('side-') || rig.spec.ear.style === 'bunny-long' || rig.spec.ear.style === 'round-mouse')) {
      const fwdNorm = norm3(rig.headAxes.z, v3(0, 0, 1));
      if (fwdNorm.y * CAT_SIN_EL + fwdNorm.z * CAT_COS_EL > 0.12) {
        if (rig.spec.ear.style === 'round-mouse') {
          for (const [earSide, anchor] of [
            [1, rig.earL],
            [-1, rig.earR],
          ] as const) {
            const cScr = projectIsoPoint(lerp3(anchor.base, anchor.tip, 0.62));
            const dirScr = projectIsoPoint(anchor.tip);
            const ang = Math.atan2(dirScr.y - cScr.y, dirScr.x - cScr.x);
            ctx.save();
            ctx.translate(cScr.x, cScr.y);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.ellipse(earSide * 0, 0, 6.2, 5.4, 0, 0, TAU);
            ctx.fillStyle = palette.earInner;
            ctx.fill();
            ctx.restore();
          }
        } else if (rig.spec.ear.style === 'bunny-long') {
          for (const [earSide, earAnchor] of [
            [1, rig.earL],
            [-1, rig.earR],
          ] as const) {
            const base = projectIsoPoint(lerp3(earAnchor.base, earAnchor.tip, 0.22));
            const tip = projectIsoPoint(lerp3(earAnchor.base, earAnchor.tip, 0.84));
            const mx = (base.x + tip.x) * 0.5;
            const my = (base.y + tip.y) * 0.5;
            const ang = Math.atan2(tip.y - base.y, tip.x - base.x);
            const rx = Math.max(4.0, Math.hypot(tip.x - base.x, tip.y - base.y) * 0.44);
            ctx.save();
            ctx.translate(mx, my);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, Math.max(1.7, 2.3 + earSide * 0), 0, 0, TAU);
            ctx.fillStyle = palette.earInner;
            ctx.globalAlpha = 0.72;
            ctx.fill();
            ctx.restore();
          }
        } else if (rig.spec.ear.style.startsWith('pointed-')) {
          for (const [partBit, earSide, earPose] of [
            [PART_EAR_L, 1, pose.earL],
            [PART_EAR_R, -1, pose.earR],
          ] as const) {
            const earH = rig.spec.ear.height;
            const slBot = computeEarSlice(earSide, earPose, earH * 0.76, rig.spec.ear);
            const slMid = computeEarSlice(earSide, earPose, earH * 0.44, rig.spec.ear);
            const slTop = computeEarSlice(earSide, earPose, earH * 0.20, rig.spec.ear);
            const innerInX = slBot.hw * 0.48 * -earSide;
            const p0 = rig.headPoint(slBot.x + innerInX * 0.35, slBot.y + 1.5, slBot.z + slBot.th * 0.45);
            const p1 = rig.headPoint(slBot.x - innerInX * 0.45, slBot.y + 1.2, slBot.z + slBot.th * 0.42);
            const p2 = rig.headPoint(slMid.x - slMid.hw * 0.32 * earSide, slMid.y, slMid.z + slMid.th * 0.46);
            const p3 = rig.headPoint(slTop.x, slTop.y, slTop.z + slTop.th * 0.36);
            const p4 = rig.headPoint(slMid.x + slMid.hw * 0.22 * earSide, slMid.y, slMid.z + slMid.th * 0.46);
            const midScr = projectIsoPoint(lerp3(p0, p3, 0.45));
            const earMask = (1 << PART_SKULL) | (1 << PART_EAR_L) | (1 << PART_EAR_R);
            if (this.depthAt(midScr.x, midScr.y, earMask | (1 << partBit)) <= midScr.depth + 1.5) {
              const q0 = projectIsoPoint(p0);
              const q1 = projectIsoPoint(p1);
              const q2 = projectIsoPoint(p2);
              const q3 = projectIsoPoint(p3);
              const q4 = projectIsoPoint(p4);
              ctx.fillStyle = palette.earInner;
              ctx.beginPath();
              ctx.moveTo(q0.x, q0.y);
              ctx.quadraticCurveTo(q1.x, q1.y, q2.x, q2.y);
              ctx.quadraticCurveTo(q3.x, q3.y, q4.x, q4.y);
              ctx.closePath();
              ctx.fill();
            }
          }
        } else {
          for (const [partBit, anchor] of [
            [PART_EAR_L, rig.earL],
            [PART_EAR_R, rig.earR],
          ] as const) {
            const p0 = lerp3(anchor.base, anchor.tip, 0.24);
            const p1 = lerp3(anchor.base, anchor.tip, 0.78);
            const midScr = projectIsoPoint(lerp3(p0, p1, 0.5));
            const earMask = (1 << PART_SKULL) | (1 << PART_EAR_L) | (1 << PART_EAR_R);
            if (this.depthAt(midScr.x, midScr.y, earMask | (1 << partBit)) <= midScr.depth + 2.0) {
              const q0 = projectIsoPoint(add3(p0, rig.headAxes.y, -1.2));
              const q1 = projectIsoPoint(add3(p1, rig.headAxes.y, -0.8));
              ctx.strokeStyle = palette.earInner;
              ctx.lineWidth = 3.0;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(q0.x, q0.y);
              ctx.lineTo(q1.x, q1.y);
              ctx.stroke();
            }
          }
        }
      }
    }
  }

  private renderInteriorRims(
    ctx: CanvasRenderingContext2D,
    rig: ResolvedCatRigData,
    palette: CatPalette,
    drawScale: number,
    coatId: CursorPetCoat,
    speciesId: CursorPetSpecies = 'cat',
  ) {
    const minRimW = Math.max(0.85, 1 / Math.max(0.25, drawScale));
    const lightRibbons: number[][] = [];
    let hasDarkRim = false;
    ctx.fillStyle = palette.rim;
    ctx.beginPath();
    for (const rg of this.ranges) {
      if (!rg.rimKind) continue;
      const rk = rg.rimKind;
      const selfBit = 1 << rg.part;
      const mask = rk === 1 || rk === 4
        ? selfBit
        : rk === 2
          ? selfBit | (1 << PART_EAR_L) | (1 << PART_EAR_R)
          : selfBit | (1 << PART_SKULL);
      const sepMin = rk === 3
        ? (rig.spec.ear.style.startsWith('pointed-') ? 5 : 2.2)
        : rk === 4
          ? 0.30
          : rk === 2
            ? 0.8
            : rig.spec.hasShell || rig.spec.locomotion === 'hopper-bunny' || rig.spec.locomotion === 'hooved'
              ? 0.28
              : 0.6;
      const sepMax = rk === 3 ? (rig.spec.ear.style.startsWith('pointed-') ? 14 : 9) : rk === 2 ? 5 : 3.2;
      const earTipScreen = rk === 3 && rig.spec.ear.style.startsWith('pointed-')
        ? projectIsoPoint(rg.part === PART_EAR_L ? rig.earL.tip : rig.earR.tip)
        : null;

      for (const poly of this.extractContours(this.partGrids[rg.part], 0, 3, this.partBoundingCells(rg.part))) {
        const n = poly.length / 2;
        if (n > this.rimWeights.length) {
          this.rimWeights = new Float32Array(n);
          this.rimScratch = new Float32Array(n);
          this.rimNx = new Float32Array(n);
          this.rimNy = new Float32Array(n);
        }
        let weights = this.rimWeights;
        let scratch = this.rimScratch;
        weights.fill(0, 0, n);
        const nx = this.rimNx;
        const ny = this.rimNy;
        let anyHit = false;

        for (let k = 0; k < n; k++) {
          const prev = (k - 2 + n) % n;
          const next = (k + 2) % n;
          const dx = poly[next * 2] - poly[prev * 2];
          const dy = poly[next * 2 + 1] - poly[prev * 2 + 1];
          const dl = Math.hypot(dx, dy) || 1;
          nx[k] = dy / dl;
          ny[k] = -dx / dl;

          const px = poly[k * 2];
          const py = poly[k * 2 + 1];
          let dAccum = 0;
          let wAccum = 0;
          for (let bi = rg.start; bi <= rg.end; bi++) {
            const ox = px - this.bx[bi];
            const oy = py - this.by[bi];
            const dist = Math.sqrt(ox * ox + oy * oy) - this.avgR[bi];
            if (dist > 12) continue;
            const wt = dist > 0 ? Math.exp(-dist / 1.5) : 1;
            dAccum += wt * (this.bDepth[bi] + this.dzX[bi] * ox + this.dzY[bi] * oy);
            wAccum += wt;
          }
          if (wAccum < 1e-8) continue;
          const localD = dAccum / wAccum;
          const behindD = this.depthAt(px + nx[k] * 0.6, py + ny[k] * 0.6, mask);
          const mergedInside = -this.mergedGrid[
            clamp(Math.round((py - this.gridY0) / this.gridStep), 0, this.gridH - 1) * this.gridW +
            clamp(Math.round((px - this.gridX0) / this.gridStep), 0, this.gridW - 1)
          ];
          if (behindD > -1e8 && behindD < localD + 0.4) {
            const tipFade = earTipScreen
              ? 1 - smoothstep(7, 15, Math.hypot(px - earTipScreen.x, py - earTipScreen.y))
              : 1;
            const w = smoothstep(sepMin, sepMax, localD - behindD) * smoothstep(0.8, 2.6, mergedInside) * tipFade;
            if (w > 0) {
              weights[k] = w;
              anyHit = true;
            }
          }
        }
        if (!anyHit) continue;

        const radCells = Math.max(1, Math.round(2.6 / this.gridStep));
        const morph = (op: (a: number, b: number) => number) => {
          for (let k = 0; k < n; k++) {
            let acc = weights[k];
            for (let d = -radCells; d <= radCells; d++) {
              acc = op(acc, weights[(k + d + n) % n]);
            }
            scratch[k] = acc;
          }
          const swap = weights;
          weights = scratch;
          scratch = swap;
        };
        morph(Math.max);
        morph(Math.min);
        morph(Math.min);
        morph(Math.max);
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < n; k++) {
            let sum = 0;
            for (let d = -radCells; d <= radCells; d++) sum += weights[(k + d + n) % n];
            scratch[k] = sum / (2 * radCells + 1);
          }
          const swap = weights;
          weights = scratch;
          scratch = swap;
        }

        let zeroStart = 0;
        while (zeroStart < n && weights[zeroStart] > 0.04) zeroStart++;
        if (zeroStart === n) zeroStart = 0;
        for (let k = 0; k < n; ) {
          if (weights[(zeroStart + k) % n] <= 0.04) {
            k++;
            continue;
          }
          let m = k;
          let arcLen = 0;
          let peak = 0;
          while (m < n && weights[(zeroStart + m) % n] > 0.04) {
            const idx0 = (zeroStart + m) % n;
            const idx1 = (idx0 + 1) % n;
            arcLen += Math.hypot(poly[idx1 * 2] - poly[idx0 * 2], poly[idx1 * 2 + 1] - poly[idx0 * 2 + 1]);
            if (weights[idx0] > peak) peak = weights[idx0];
            m++;
          }
          if (arcLen > 9 && peak > 0.45) {
            const midP = (zeroStart + ((k + m) >> 1)) % n;
            const useLight =
              palette.rimLight !== null &&
              this.isLightSurfaceAt(poly[midP * 2], poly[midP * 2 + 1], coatId, speciesId);
            if (useLight) {
              const ribbon: number[] = [];
              for (let u = k; u < m; u++) {
                const p = (zeroStart + u) % n;
                ribbon.push(poly[p * 2], poly[p * 2 + 1]);
              }
              for (let u = m - 1; u >= k; u--) {
                const p = (zeroStart + u) % n;
                const t = weights[p] * minRimW;
                ribbon.push(poly[p * 2] - nx[p] * t, poly[p * 2 + 1] - ny[p] * t);
              }
              lightRibbons.push(ribbon);
            } else {
              hasDarkRim = true;
              for (let u = k; u < m; u++) {
                const p = (zeroStart + u) % n;
                if (u === k) ctx.moveTo(poly[p * 2], poly[p * 2 + 1]);
                else ctx.lineTo(poly[p * 2], poly[p * 2 + 1]);
              }
              for (let u = m - 1; u >= k; u--) {
                const p = (zeroStart + u) % n;
                const t = weights[p] * minRimW;
                ctx.lineTo(poly[p * 2] - nx[p] * t, poly[p * 2 + 1] - ny[p] * t);
              }
              ctx.closePath();
            }
          }
          k = m;
        }
      }
    }
    if (hasDarkRim) {
      ctx.fill();
    }
    if (lightRibbons.length > 0 && palette.rimLight) {
      ctx.fillStyle = palette.rimLight;
      ctx.beginPath();
      for (const ribbon of lightRibbons) {
        ctx.moveTo(ribbon[0], ribbon[1]);
        for (let r = 2; r < ribbon.length; r += 2) {
          ctx.lineTo(ribbon[r], ribbon[r + 1]);
        }
        ctx.closePath();
      }
      ctx.fill();
    }
  }

  private renderTabbyStripes(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, palette: CatPalette) {
    if (!palette.stripe) return;
    ctx.fillStyle = palette.stripe;
    ctx.beginPath();

    const drawBand = (
      sampleFn: (s: number) => { p: Vec3; n: Vec3; t: Vec3 },
      halfW: number,
      steps: number,
      depthTol: number,
    ) => {
      type SampleRec = { k: number; p: Vec3; t: Vec3; q: { x: number; y: number; depth: number }; bad: number };
      const getSample = (k: number): SampleRec => {
        const s = sampleFn(k);
        const q = projectIsoPoint(s.p);
        const face = s.n.y * CAT_SIN_EL + s.n.z * CAT_COS_EL;
        const bad = face < -0.12 ? 1 : this.depthAt(q.x, q.y, 0) > q.depth + depthTol ? 2 : 0;
        return { k, p: s.p, t: s.t, q, bad };
      };
      let seg: SampleRec[] = [];
      let clippedStart = false;
      const bisect = (okPt: SampleRec, badPt: SampleRec) => {
        let a = okPt;
        let b = badPt;
        for (let r = 0; r < 4; r++) {
          const mid = getSample((a.k + b.k) * 0.5);
          if (mid.bad) b = mid;
          else a = mid;
        }
        return { pt: a, clipEnd: b.bad === 2 };
      };
      const flush = (clipEnd: boolean) => {
        const len = seg.length;
        if (len < 2) {
          seg = [];
          return;
        }
        const arc = [0];
        for (let k = 1; k < len; k++) {
          arc.push(arc[k - 1] + Math.hypot(seg[k].q.x - seg[k - 1].q.x, seg[k].q.y - seg[k - 1].q.y));
        }
        const totalArc = arc[len - 1];
        const fade = smoothstep(halfW * 1.4, halfW * 4, totalArc);
        const tapW = halfW * 4;
        if (fade > 0.05) {
          const sideA: { x: number; y: number }[] = [];
          const sideB: { x: number; y: number }[] = [];
          for (let k = 0; k < len; k++) {
            let rad = halfW * fade * Math.pow(Math.max(0, 1 - seg[k].k * seg[k].k), 0.6);
            if (clippedStart) rad *= Math.sqrt(Math.min(1, arc[k] / tapW));
            if (clipEnd) rad *= Math.sqrt(Math.min(1, (totalArc - arc[k]) / tapW));
            sideA.push(projectIsoPoint(add3(seg[k].p, seg[k].t, rad)));
            sideB.push(projectIsoPoint(add3(seg[k].p, seg[k].t, -rad)));
          }
          sideB.reverse();
          ctx.moveTo(sideA[0].x, sideA[0].y);
          for (let k = 1; k < len; k++) {
            ctx.quadraticCurveTo(sideA[k - 1].x, sideA[k - 1].y, (sideA[k - 1].x + sideA[k].x) * 0.5, (sideA[k - 1].y + sideA[k].y) * 0.5);
          }
          ctx.lineTo(sideA[len - 1].x, sideA[len - 1].y);
          ctx.lineTo(sideB[0].x, sideB[0].y);
          for (let k = 1; k < len; k++) {
            ctx.quadraticCurveTo(sideB[k - 1].x, sideB[k - 1].y, (sideB[k - 1].x + sideB[k].x) * 0.5, (sideB[k - 1].y + sideB[k].y) * 0.5);
          }
          ctx.lineTo(sideB[len - 1].x, sideB[len - 1].y);
          ctx.closePath();
        }
        seg = [];
      };

      let prev: SampleRec | null = null;
      for (let m = 0; m <= steps; m++) {
        const cur = getSample((m / steps) * 2 - 1);
        if (cur.bad) {
          if (prev && !prev.bad) {
            const b = bisect(prev, cur);
            if (b.pt !== prev) seg.push(b.pt);
            flush(b.clipEnd);
          }
        } else {
          if (prev && prev.bad) {
            const b = bisect(cur, prev);
            clippedStart = b.clipEnd;
            if (b.pt !== cur) seg.push(b.pt);
          } else if (!prev) {
            clippedStart = false;
          }
          seg.push(cur);
        }
        prev = cur;
      }
      flush(false);
    };

    const up = rig.upFactor;
    const stretchScale = clamp(Math.pow(28 / Math.max(rig.spineLen, 8), 0.25), 0.93, 1.13);
    const makeRingSampler = (center: Vec3, tangent: Vec3, upVec: Vec3, rad: number, arcRad: number) => {
      const baseUp = norm3(add3(upVec, tangent, -dot3(upVec, tangent)), v3(0, 1, 0));
      const sideAx = cross3(tangent, baseUp);
      return (u: number) => {
        const ang = u * arcRad;
        const norm = add3(v3(baseUp.x * Math.cos(ang), baseUp.y * Math.cos(ang), baseUp.z * Math.cos(ang)), sideAx, Math.sin(ang));
        return { p: add3(center, norm, rad), n: norm, t: tangent };
      };
    };

    // Back stripes
    for (const [u, w, arc] of [[0.24, 1.9, 2.05], [0.49, 1.55, 2.1], [0.74, 1.9, 2.05]] as const) {
      const center = sampleQuad3(rig.pelvis, rig.mid, rig.chest, u);
      const tang = norm3(
        sub3(sampleQuad3(rig.pelvis, rig.mid, rig.chest, Math.min(1, u + 0.05)), sampleQuad3(rig.pelvis, rig.mid, rig.chest, Math.max(0, u - 0.05))),
        v3(0, 0, 1),
      );
      const rPel = mix(14.8, 19, up) * stretchScale;
      const rM = mix(14.4, 19, up) * stretchScale;
      const rCh = mix(14.6, 16.4, up) * stretchScale;
      const rad = (1 - u) * (1 - u) * rPel + 2 * u * (1 - u) * rM + u * u * rCh;
      drawBand(makeRingSampler(center, tang, rig.backDir, rad, arc), w, 16, 4);
    }

    // Tail rings
    for (const tu of [2.5, 4.7, 6.9, 9.1]) {
      const idx = Math.floor(tu);
      const c = lerp3(rig.tail[idx], rig.tail[idx + 1], tu - idx);
      const tg = norm3(sub3(rig.tail[idx + 1], rig.tail[idx]), v3(0, 1, 0));
      const r = mix(rig.tailRadii[idx], rig.tailRadii[idx + 1], tu - idx);
      drawBand(makeRingSampler(c, tg, v3(0, CAT_SIN_EL, CAT_COS_EL), r, 1.75), 1.25, 10, 2);
    }

    // Forehead 'M' marks
    const hx = norm3(rig.headAxes.x, v3(1, 0, 0));
    const hy = norm3(rig.headAxes.y, v3(0, 1, 0));
    const hz = norm3(rig.headAxes.z, v3(0, 0, 1));
    const evalHeadPt = (phi: number, th: number) => {
      const sx = RIG_SKULL[0] * Math.sin(phi);
      const sy = RIG_SKULL[1] * Math.cos(phi) * Math.sin(th);
      const sz = RIG_SKULL[2] * Math.cos(phi) * Math.cos(th);
      const nx = sx / (RIG_SKULL[0] * RIG_SKULL[0]);
      const ny = sy / (RIG_SKULL[1] * RIG_SKULL[1]);
      const nz = sz / (RIG_SKULL[2] * RIG_SKULL[2]);
      return {
        p: rig.headPoint(sx, sy, sz),
        n: norm3(add3(add3(v3(hx.x * nx, hx.y * nx, hx.z * nx), hy, ny), hz, nz), hz),
      };
    };
    const drawHeadLine = (p0: number, t0: number, p1: number, t1: number, w: number) => {
      drawBand((u) => {
        const k = (u + 1) * 0.5;
        const a = evalHeadPt(mix(p0, p1, k), mix(t0, t1, k));
        const b = evalHeadPt(mix(p0, p1, k + 0.03), mix(t0, t1, k + 0.03));
        return { p: a.p, n: a.n, t: norm3(cross3(sub3(b.p, a.p), a.n), hx) };
      }, w, 10, 1.2);
    };
    drawHeadLine(0, 0.65, 0, 1.45, 1.5);
    drawHeadLine(0.28, 0.68, 0.31, 1.42, 1.35);
    drawHeadLine(-0.28, 0.68, -0.31, 1.42, 1.35);
    ctx.fill();
  }

  private renderFace(ctx: CanvasRenderingContext2D, rig: ResolvedCatRigData, pose: CatRigPose, palette: CatPalette, drawScale: number) {
    const spec = rig.spec;
    const isCat = spec.id === 'cat';
    const skullS = spec.skullScale;
    const eyeSpec = spec.eye;
    const minW = Math.max(0.95 / Math.max(0.3, drawScale), 0.7);
    const makeSurfaceDecal = (az: number, el: number) => {
      const ca = Math.cos(az);
      const sa = Math.sin(az);
      const ce = Math.cos(el);
      const se = Math.sin(el);
      const baseDir = v3(sa * ce, se, ca * ce);
      const invLen = 1 / Math.sqrt(
        (baseDir.x / skullS[0]) ** 2 +
        (baseDir.y / skullS[1]) ** 2 +
        (baseDir.z / skullS[2]) ** 2,
      );
      const px = baseDir.x * invLen;
      const py = baseDir.y * invLen;
      const pz = baseDir.z * invLen;
      const normL = norm3(v3(px / (skullS[0] * skullS[0]), py / (skullS[1] * skullS[1]), pz / (skullS[2] * skullS[2])), baseDir);
      const tangU = norm3(v3(normL.z, 0, -normL.x), v3(1, 0, 0));
      const tangV = cross3(normL, tangU);

      return (u: number, v: number) => {
        let qx = px + tangU.x * u + tangV.x * v;
        let qy = py + tangU.y * u + tangV.y * v;
        let qz = pz + tangU.z * u + tangV.z * v;
        const proj = 1 / Math.sqrt(
          (qx / skullS[0]) ** 2 +
          (qy / skullS[1]) ** 2 +
          (qz / skullS[2]) ** 2,
        );
        qx *= proj;
        qy *= proj;
        qz *= proj;
        const gx = qx / (skullS[0] * skullS[0]);
        const gy = qy / (skullS[1] * skullS[1]);
        const gz = qz / (skullS[2] * skullS[2]);
        const gMag = Math.hypot(gx, gy, gz) || 1;
        const wy = rig.headAxes.x.y * gx + rig.headAxes.y.y * gy + rig.headAxes.z.y * gz;
        const wz = rig.headAxes.x.z * gx + rig.headAxes.y.z * gy + rig.headAxes.z.z * gz;
        const facing = (wy * CAT_SIN_EL + wz * CAT_COS_EL) / gMag / 0.8;
        const wp = rig.headPoint(qx, qy, qz);
        const scr = projectIsoPoint(wp);
        return {
          x: scr.x,
          y: scr.y,
          facing,
          ok: facing > 0.06 && this.depthAt(scr.x, scr.y, 1 << PART_SKULL) < scr.depth + 0.3,
        };
      };
    };

    const makePointDecal = (centerWorld: Vec3, rad: number, ignoreMask: number) => {
      const fwdN = norm3(rig.headAxes.z, v3(0, 0, 1));
      const rightN = norm3(rig.headAxes.x, v3(1, 0, 0));
      const upN = norm3(rig.headAxes.y, v3(0, 1, 0));
      return (u: number, v: number) => {
        const ptL = add3(add3(fwdN, rightN, u / Math.max(2, rad)), upN, v / Math.max(2, rad));
        const dirW = norm3(ptL, fwdN);
        const wp = add3(centerWorld, dirW, rad);
        const scr = projectIsoPoint(wp);
        const facing = (dirW.y * CAT_SIN_EL + dirW.z * CAT_COS_EL) / 0.8;
        return {
          x: scr.x,
          y: scr.y,
          facing,
          ok: facing > 0.04 && this.depthAt(scr.x, scr.y, ignoreMask) < scr.depth + 0.6,
        };
      };
    };

    type DecalPt = { x: number; y: number; facing: number; ok: boolean };
    const strokeDecal = (pts: DecalPt[], closed: boolean, baseWidth: number) => {
      const len = pts.length;
      let facSum = 0;
      let okCnt = 0;
      for (const p of pts) {
        if (p.ok) {
          facSum += p.facing;
          okCnt++;
        }
      }
      if (okCnt < 2) return;
      ctx.lineWidth = Math.max(minW, baseWidth * (0.45 + 0.55 * clamp((facSum / okCnt) * 1.15, 0, 1)));
      ctx.beginPath();
      if (closed && okCnt === len) {
        pts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      } else {
        let start = 0;
        if (closed) while (start < len && pts[start].ok) start++;
        let drawing = false;
        for (let k = 0; k < len; k++) {
          const pt = pts[(start + k) % len];
          if (pt.ok) {
            if (drawing) ctx.lineTo(pt.x, pt.y);
            else {
              ctx.moveTo(pt.x, pt.y);
              drawing = true;
            }
          } else {
            drawing = false;
          }
        }
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const rawOpen = clamp(pose.eyes.open, 0, 1.25);
    const happy = clamp(pose.eyes.happy, 0, 1);
    const dizzy = clamp(pose.eyes.dizzy, 0, 1);
    const open =
      spec.id === 'capybara' && dizzy < 0.05 && happy < 0.3 && clamp(pose.mouth.open, 0, 1.15) < 0.25 && rawOpen > 0.45
        ? 0.46
        : rawOpen;

    for (const side of [1, -1] as const) {
      const decal = spec.id === 'frog' && rig.eyeDomes
        ? makePointDecal(
            side > 0 ? rig.eyeDomes.left : rig.eyeDomes.right,
            rig.eyeDomes.radius * 0.96,
            (1 << PART_SKULL) | (1 << PART_EAR_L) | (1 << PART_EAR_R),
          )
        : makeSurfaceDecal(
            side * eyeSpec.az + clamp(pose.eyes.lookX, -1, 1) * 0.09,
            eyeSpec.el + clamp(pose.eyes.lookY, -1, 1) * 0.09,
          );
      const center = decal(0, 0);
      const fade = smoothstep(0.08, 0.26, center.facing);
      if (fade <= 0) continue;

      ctx.strokeStyle = palette.eye;
      if (dizzy > 0.5) {
        const pts: DecalPt[] = [];
        const steps = 30;
        const r = eyeSpec.r + 0.5;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const ang = t * TAU * 2.15 + pose.eyes.phase * side;
          const rad = r * (0.06 + 0.94 * t);
          pts.push(decal(Math.cos(ang) * rad * side, Math.sin(ang) * rad));
        }
        strokeDecal(pts, false, eyeSpec.w * 0.92);
        continue;
      }

      const blinkMix = Math.max(happy, 1 - smoothstep(0.3, 0.55, open));
      const rScale = eyeSpec.r * mix(1, 0.75, dizzy * 2);
      const clOpen = Math.min(open, 1);
      let topS = clOpen > 0.12 ? mix(0.3, 1, (clOpen - 0.12) / 0.88) : mix(-0.5, 0.3, clOpen / 0.12);
      let botS = mix(-0.5, -1, Math.min(1, clOpen / 0.3));
      const wince = 0.16 * smoothstep(0, 0.3, clOpen) * (1 - smoothstep(0.45, 0.95, clOpen)) * (1 - happy) * side;
      if (open > 1) {
        topS = open;
        botS = -open;
      }
      topS = mix(topS, 0.62, happy);
      botS = mix(botS, 0.62, happy);
      const eyeY = mix(mix(1.2, 0, clOpen), -2, happy);
      const pts: DecalPt[] = [];
      const steps = 26;
      for (let k = 0; k < steps; k++) {
        const ang = (k / steps) * TAU;
        const s = Math.sin(ang);
        pts.push(
          decal(
            Math.cos(ang) * rScale * mix(1, 1.04, Math.max(happy, 1 - clOpen)),
            eyeY + rScale * ((s > 0 ? topS * s : -botS * s) - (s > 0 ? wince * Math.cos(ang) * s : 0)),
          ),
        );
      }

      if (isCat) {
        if (palette.pupil && blinkMix <= 0.5) {
          const vis = pts.filter((p) => p.ok);
          if (vis.length > 5) {
            ctx.fillStyle = palette.pupil;
            ctx.beginPath();
            vis.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
            ctx.fill();
          }
        }
        if (palette.pupil && palette.nose && blinkMix <= 0.45) {
          ctx.strokeStyle = palette.pupil ?? palette.rim;
          strokeDecal(pts, true, eyeSpec.w * 1.55);
        }
        ctx.strokeStyle = palette.eye;
        strokeDecal(pts, true, eyeSpec.w * (palette.nose ? 1.2 : 1) * mix(1, 1.12, happy));
        if (blinkMix <= 0.45 && center.ok) {
          ctx.fillStyle = palette.pupil ? 'rgba(255,255,255,0.88)' : palette.eye;
          ctx.beginPath();
          ctx.arc(center.x - 1.1, center.y - 1.2, palette.pupil ? 1.15 : 0.75, 0, TAU);
          if (palette.pupil) ctx.fill();
        }
      } else {
        // Non-cat species: crisp sclera/iris fill + dark pupil (or gentle horizontal slit for goat/sheep) + glossy highlight
        const vis = pts.filter((p) => p.ok);
        if (blinkMix <= 0.5 && vis.length > 5) {
          ctx.fillStyle = palette.eye;
          ctx.beginPath();
          vis.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();

          if (palette.pupil) {
            const pPts: DecalPt[] = [];
            const pRx = eyeSpec.horizontalPupil ? rScale * 0.72 : rScale * 0.62;
            const pRy = eyeSpec.horizontalPupil ? rScale * 0.42 : rScale * 0.66;
            for (let k = 0; k < 18; k++) {
              const ang = (k / 18) * TAU;
              pPts.push(decal(Math.cos(ang) * pRx, eyeY + Math.sin(ang) * pRy));
            }
            const visP = pPts.filter((p) => p.ok);
            if (visP.length > 4) {
              ctx.fillStyle = palette.pupil;
              ctx.beginPath();
              visP.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
              ctx.closePath();
              ctx.fill();
            }
            ctx.strokeStyle = palette.pupil ?? palette.rim;
            strokeDecal(pts, true, eyeSpec.w * 0.92);
          }
          if (center.ok) {
            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.beginPath();
            ctx.arc(center.x - 1.1, center.y - 1.3, 1.25, 0, TAU);
            ctx.fill();
          }
        } else {
          ctx.strokeStyle = palette.pupil ?? palette.eye;
          strokeDecal(pts, false, eyeSpec.w * 1.15);
        }
      }
    }

    // Soft rosy pastel cheek blush (frog, sheep, goat, shiba, cow, clownfish)
    if (palette.cheekBlush) {
      ctx.fillStyle = palette.cheekBlush;
      for (const side of [1, -1] as const) {
        const cDecal = makeSurfaceDecal(side * (eyeSpec.az + 0.14), spec.id === 'frog' ? -0.14 : eyeSpec.el - 0.34);
        const cCenter = cDecal(0, 0);
        if (cCenter.facing > 0.12 && cCenter.ok) {
          ctx.beginPath();
          ctx.ellipse(cCenter.x, cCenter.y, 3.1, 1.9, 0, 0, TAU);
          ctx.fill();
        }
      }
    }

    // Nose (cat sits on skull; snouted species project onto front of snout tip)
    if (palette.nose) {
      const nDecal = rig.snoutTip
        ? makePointDecal(rig.snoutTip, spec.snout.r1 * 0.92, 1 << PART_SKULL)
        : makeSurfaceDecal(0, spec.nose.el);
      const nCenter = nDecal(0, 0);
      if (nCenter.facing > 0.08 && nCenter.ok) {
        if (spec.nose.wideCow) {
          ctx.fillStyle = palette.nose;
          for (const ns of [-1, 1] as const) {
            const np = nDecal(ns * 3.1, 0.4);
            if (np.ok) {
              ctx.beginPath();
              ctx.ellipse(np.x, np.y, 1.5, 1.05, ns * 0.25, 0, TAU);
              ctx.fill();
            }
          }
        } else {
          const noseShape: ReadonlyArray<readonly [number, number]> = [
            [0, 1.25],
            [2.35, 1.05],
            [2.65, 0.20],
            [1.35, -0.95],
            [0, -1.55],
            [-1.35, -0.95],
            [-2.65, 0.20],
            [-2.35, 1.05],
          ];
          const okNose = noseShape.map(([u, v]) => nDecal(u, v)).filter((p) => p.ok);
          if (okNose.length >= 4) {
            ctx.fillStyle = palette.nose;
            ctx.beginPath();
            okNose.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }

    // Mouth / Frog Wide Smile / Bold Shark Toothy Jaws / Calling Open Mouth
    const mOpen = clamp(pose.mouth.open, 0, 1.15);
    if (spec.id === 'shark' && mOpen > 0.08) {
      // Project curved shark mouth & both tooth rows directly in 3D head-local space and clip to the skull contour
      const fwdN = norm3(rig.headAxes.z, v3(0, 0, 1));
      const fwdDot = fwdN.y * CAT_SIN_EL + fwdN.z * CAT_COS_EL;
      const jawCenter = projectIsoPoint(rig.headPoint(0, -5.8, 16.2));
      const jawNotOccluded = this.depthAt(jawCenter.x, jawCenter.y, 1 << PART_SKULL) < jawCenter.depth + 2.5;
      if (fwdDot > -0.35 && jawNotOccluded) {
        const jawLocal = (u: number, v: number, zCurve = 0) =>
          projectIsoPoint(rig.headPoint(u, v, 17.8 - (u * u) * 0.036 + zCurve));
        const wSpan = (9.4 + 2.4 * mOpen) * spec.mouth.smileWidth * 0.66;
        const dropH = 2.8 + 5.8 * mOpen;
        const topY = -3.3;
        const botY = topY - dropH;

        const skullLoops = this.extractContours(
          this.partGrids[PART_SKULL],
          0,
          1,
          this.partBoundingCells(PART_SKULL),
        );
        ctx.save();
        if (skullLoops.length > 0 && typeof ctx.clip === 'function') {
          this.traceSmoothLoops(ctx, skullLoops);
          ctx.clip();
        }

        const upLeft = jawLocal(-wSpan, topY - 0.8);
        const upMid = jawLocal(0, topY + 0.9, 1.2);
        const upRight = jawLocal(wSpan, topY - 0.8);
        const botLeft = jawLocal(-wSpan * 0.62, botY + 1.4, -1.6);
        const botMid = jawLocal(0, botY + 0.4, -2.2);
        const botRight = jawLocal(wSpan * 0.62, botY + 1.4, -1.6);

        ctx.beginPath();
        ctx.moveTo(upLeft.x, upLeft.y);
        ctx.quadraticCurveTo(upMid.x, upMid.y, upRight.x, upRight.y);
        ctx.quadraticCurveTo(botRight.x, botRight.y, botMid.x, botMid.y);
        ctx.quadraticCurveTo(botLeft.x, botLeft.y, upLeft.x, upLeft.y);
        ctx.closePath();
        ctx.fillStyle = '#4e2436';
        ctx.fill();
        ctx.lineWidth = 1.45;
        ctx.strokeStyle = '#2d1c27';
        ctx.stroke();

        // Crisp upper row of white triangular teeth following the 3D upper jaw arch
        ctx.fillStyle = '#ffffff';
        const upCount = 5;
        for (let t = 0; t < upCount; t++) {
          const f = (t + 0.5) / upCount;
          const u = mix(-wSpan * 0.78, wSpan * 0.78, f);
          const arch = (1 - (2 * f - 1) ** 2);
          const yBase = topY - 0.8 + arch * 1.1;
          const zArch = arch * 0.9;
          const pL = jawLocal(u - 1.45, yBase + 0.2, zArch);
          const pTip = jawLocal(u, yBase - Math.min(4.8, 2.5 + mOpen * 2.0), zArch + 0.4);
          const pR = jawLocal(u + 1.45, yBase + 0.2, zArch);
          ctx.beginPath();
          ctx.moveTo(pL.x, pL.y);
          ctx.lineTo(pTip.x, pTip.y);
          ctx.lineTo(pR.x, pR.y);
          ctx.closePath();
          ctx.fill();
        }
        // Lower row of white triangular teeth anchored along the 3D lower jaw curve
        if (mOpen > 0.34) {
          const lowCount = 4;
          for (let t = 0; t < lowCount; t++) {
            const f = (t + 0.5) / lowCount;
            const u = mix(-wSpan * 0.66, wSpan * 0.66, f);
            const curve = 1 - (2 * f - 1) ** 2;
            const yBase = mix(topY - 1.4, botY + 1.2, curve);
            const zLow = -curve * 1.8;
            const pL = jawLocal(u - 1.35, yBase - 0.5, zLow);
            const pTip = jawLocal(u, yBase + Math.min(4.0, 2.0 + mOpen * 1.7), zLow + 0.3);
            const pR = jawLocal(u + 1.35, yBase - 0.5, zLow);
            ctx.beginPath();
            ctx.moveTo(pL.x, pL.y);
            ctx.lineTo(pTip.x, pTip.y);
            ctx.lineTo(pR.x, pR.y);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }
    } else {
      const mDecal = rig.snoutTip
        ? makePointDecal(add3(rig.snoutTip, rig.headAxes.y, -2.8), spec.snout.r1 * 0.85, 1 << PART_SKULL)
        : makeSurfaceDecal(0, spec.mouth.el);
      const mCenter = mDecal(0, 0);
      if (mOpen > 0.04) {
        if (mCenter.facing > 0.06) {
          const rx = mix(2.8, 7.6, Math.sqrt(Math.min(1, mOpen))) * spec.mouth.smileWidth;
          const ry = 12 * mOpen;
          const mPts: DecalPt[] = [];
          for (let k = 0; k < 20; k++) {
            const ang = (k / 20) * TAU;
            const s = Math.sin(ang);
            mPts.push(mDecal(Math.cos(ang) * rx * (s < 0 ? 1 - 0.1 * s * s : 1), 3.0 - 1.5 * mOpen + s * (s > 0 ? 2.1 * mOpen : ry)));
          }
          const okPts = mPts.filter((p) => p.ok);
          if (okPts.length >= 3) {
            ctx.fillStyle = palette.mouth;
            ctx.beginPath();
            okPts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
            ctx.fill();
          }
        }
      } else if ((spec.billSnout || !isCat) && mCenter.facing > 0.10) {
        const wHalf = 4.6 * spec.mouth.smileWidth * (spec.billSnout && spec.snout.wideMuzzle ? 1.45 : 1.0);
        const smilePts: DecalPt[] = [];
        for (let k = -4; k <= 4; k++) {
          const t = k / 4;
          smilePts.push(mDecal(t * wHalf, t * t * (spec.billSnout ? 0.5 : 1.4) - 0.4));
        }
        ctx.strokeStyle = palette.rim;
        strokeDecal(smilePts, false, spec.billSnout ? 1.55 : 1.15);
      }
    }

    if (spec.hasWhiskers) {
      const fwdN = norm3(rig.headAxes.z, v3(0, 0, 1));
      const rightN = norm3(rig.headAxes.x, v3(1, 0, 0));
      const headFwdCam = fwdN.y * CAT_SIN_EL + fwdN.z * CAT_COS_EL;
      if (headFwdCam > -0.22) {
        const snoutBase = rig.snoutTip ? lerp3(rig.headPoint(0, -1, 14), rig.snoutTip, 0.55) : rig.headPoint(0, -2, 18);
        const snoutAnchor = add3(add3(snoutBase, rig.headAxes.y, -4.8), rig.headAxes.z, 1.8);
        ctx.strokeStyle = palette.pupil ?? palette.rim;
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = 0.9;
        for (const side of [1, -1] as const) {
          const whiskN = norm3(
            v3(rightN.x * side + fwdN.x * 0.72, rightN.y * side + fwdN.y * 0.72, rightN.z * side + fwdN.z * 0.72),
            fwdN,
          );
          const whiskFacing = whiskN.y * CAT_SIN_EL + whiskN.z * CAT_COS_EL;
          if (whiskFacing < 0.06) continue;
          const originW = add3(snoutAnchor, rig.headAxes.x, side * 4.8);
          const probeW = add3(originW, whiskN, 3.0);
          const probeScr = projectIsoPoint(probeW);
          if (this.depthAt(probeScr.x, probeScr.y, 0) > probeScr.depth + 1.8) continue;
          const nearCheek = clamp(side * (rightN.y * CAT_SIN_EL + rightN.z * CAT_COS_EL), 0, 1);
          const latLen = mix(14.5, 6.2, nearCheek);
          const backLen = mix(4.2, 15.5, nearCheek);
          const midLift = 1.6 * nearCheek;
          for (const [dy, fanY] of [
            [1.2, 0.2],
            [0.0, -1.8],
            [-1.2, -3.8],
          ] as const) {
            const rootW = add3(originW, rig.headAxes.y, dy);
            const tipW = add3(
              add3(add3(rootW, rig.headAxes.x, side * latLen), rig.headAxes.z, -backLen),
              rig.headAxes.y,
              fanY + midLift,
            );
            const rootScr = projectIsoPoint(rootW);
            const tipScr = projectIsoPoint(tipW);
            ctx.beginPath();
            ctx.moveTo(rootScr.x, rootScr.y);
            ctx.lineTo(tipScr.x, tipScr.y);
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
      }
    }

    ctx.restore();
  }

  private renderSpeciesProp(
    ctx: CanvasRenderingContext2D,
    rig: ResolvedCatRigData,
    pose: CatRigPose,
  ) {
    const prop = pose.prop;
    if (!prop || prop.amount <= 0.05) return;
    const amt = clamp(prop.amount, 0, 1);
    ctx.save();
    ctx.globalAlpha = amt;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (prop.kind === 'yuzu') {
      const crownScr = projectIsoPoint(rig.headPoint(0, 17.5, 2.2));
      const r = 7.4 * (0.85 + 0.15 * amt);
      const bob = Math.sin(pose.eyes.phase * 2.1) * 0.4;
      const cx = crownScr.x;
      const cy = crownScr.y - r * 0.62 + bob;

      // White sticker border halo
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1.9, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Juicy yuzu orange body
      const grad = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.32, r * 0.15, cx, cy, r);
      grad.addColorStop(0, '#ffd466');
      grad.addColorStop(0.65, '#ff9d2e');
      grad.addColorStop(1, '#e57214');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = '#9c4e12';
      ctx.stroke();

      // Glossy highlight dot
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.34, cy - r * 0.34, r * 0.22, r * 0.14, -0.5, 0, TAU);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();

      // Crisp green citrus leaf + stem
      ctx.beginPath();
      ctx.moveTo(cx, cy - r + 0.5);
      ctx.lineTo(cx + 1.2, cy - r - 2.6);
      ctx.strokeStyle = '#5b3a1e';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx + 3.8, cy - r - 2.2, 4.2, 2.0, -0.45, 0, TAU);
      ctx.fillStyle = '#5cb848';
      ctx.fill();
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = '#2d6e22';
      ctx.stroke();
    } else if (prop.kind === 'bamboo') {
      const mouthScr = projectIsoPoint(rig.headPoint(-3.5, -8.5, 16.5));
      const pawR = rig.legs[1] ? projectIsoPoint(rig.legs[1].paw) : mouthScr;
      const cx = mix(mouthScr.x, pawR.x, 0.45) - 2;
      const cy = mix(mouthScr.y, pawR.y, 0.45) + 1;
      const nibble = Math.sin(pose.eyes.phase * 7.5) * 0.08 * amt;

      ctx.translate(cx, cy);
      ctx.rotate(-0.62 + nibble);

      // White sticker outline for stalk
      ctx.lineWidth = 7.6;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(15, 0);
      ctx.stroke();

      // Bamboo body segments
      ctx.lineWidth = 4.6;
      ctx.strokeStyle = '#62b850';
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.lineTo(14, 0);
      ctx.stroke();

      // Node rings & highlight
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#336b2c';
      for (const nx of [-7, 2, 10]) {
        ctx.beginPath();
        ctx.moveTo(nx, -2.5);
        ctx.lineTo(nx, 2.5);
        ctx.stroke();
      }
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#a8e896';
      ctx.beginPath();
      ctx.moveTo(-13, -1.0);
      ctx.lineTo(12, -1.0);
      ctx.stroke();

      // Two cute bamboo leaves
      for (const [lx, ly, rot] of [
        [10, -2.2, -0.52],
        [4, 2.0, 0.48],
      ] as const) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(4.5, 0, 5.2, 1.8, 0, 0, TAU);
        ctx.fillStyle = '#6fd058';
        ctx.fill();
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = '#2d6826';
        ctx.stroke();
        ctx.restore();
      }
    } else if (prop.kind === 'tongue') {
      const mScr = projectIsoPoint(rig.headPoint(0, -5.0, 17.5));
      if (rig.spec.id === 'gecko') {
        const eyeTarget = projectIsoPoint(rig.headPoint(-10.5, 6.0, 12.5));
        const tip = {
          x: mix(mScr.x, eyeTarget.x, amt),
          y: mix(mScr.y, eyeTarget.y, amt),
        };
        const ctrl = {
          x: tip.x + 4.0,
          y: mix(mScr.y, tip.y, 0.45),
        };
        ctx.beginPath();
        ctx.moveTo(mScr.x, mScr.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, tip.x, tip.y);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(mScr.x, mScr.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, tip.x, tip.y);
        ctx.strokeStyle = '#f26d93';
        ctx.lineWidth = 3.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 1.9, 0, TAU);
        ctx.fillStyle = '#ff9bb8';
        ctx.fill();
      } else {
        const target = projectIsoPoint(add3(rig.headPoint(0, -2.5, 22), rig.headAxes.z, 26 * amt));
        ctx.beginPath();
        ctx.moveTo(mScr.x, mScr.y);
        ctx.lineTo(target.x, target.y);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(mScr.x, mScr.y);
        ctx.lineTo(target.x, target.y);
        ctx.strokeStyle = '#f46d8c';
        ctx.lineWidth = 3.0;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(target.x, target.y, 3.0, 0, TAU);
        ctx.fillStyle = '#ff90ad';
        ctx.fill();
      }
    } else if (prop.kind === 'cheese') {
      const mouthScr = projectIsoPoint(rig.headPoint(0, -6.5, 17.5));
      const pawL = rig.legs[0] ? projectIsoPoint(rig.legs[0].paw) : mouthScr;
      const pawR = rig.legs[1] ? projectIsoPoint(rig.legs[1].paw) : mouthScr;
      const cx = (mouthScr.x + pawL.x + pawR.x) / 3;
      const cy = (mouthScr.y + pawL.y + pawR.y) / 3 + 1.5;
      const sc = 0.78 + 0.22 * amt;
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);

      const featherColor = '#3f2e1f';
      // Crisp bright highlight edge
      ctx.fillStyle = '#ffe169';
      ctx.strokeStyle = '#9c6712';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-8.5, 5.2);
      ctx.lineTo(9.0, 2.8);
      ctx.lineTo(0.8, -8.5);
      ctx.closePath();
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffd152';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = '#9c6712';
      ctx.stroke();

      ctx.fillStyle = '#b45309';
      for (const [hx, hy, hr] of [
        [-2.2, 2.2, 2.0],
        [3.2, 0.8, 1.65],
        [-0.2, -2.8, 1.4],
      ] as const) {
        ctx.beginPath();
        ctx.arc(hx, hy, hr, 0, TAU);
        ctx.fill();
      }
      void featherColor;
    } else if (prop.kind === 'pebble') {
      const offerW = lerp3(add3(rig.head, rig.headAxes.z, 10), add3(rig.chest, rig.headAxes.z, 14), 0.35);
      const chestScr = projectIsoPoint(offerW);
      const cx = chestScr.x;
      const cy = chestScr.y + 4;
      const rx = 7.4 * amt;
      const ry = 5.0 * amt;

      ctx.beginPath();
      ctx.ellipse(cx, cy, rx + 2.2, ry + 2.2, -0.18, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, -0.18, 0, TAU);
      ctx.fillStyle = '#8fa4b8';
      ctx.fill();
      ctx.lineWidth = 1.35;
      ctx.strokeStyle = '#334155';
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx - 1.8, cy - 1.3, rx * 0.38, ry * 0.28, -0.25, 0, TAU);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();
    } else if (prop.kind === 'strawberry') {
      const mScr = projectIsoPoint(rig.headPoint(0, -4.5, 18.5));
      const nibble = Math.sin(pose.eyes.phase * 5.0) * 0.08 * amt;
      const cx = mScr.x + 2;
      const cy = mScr.y + 3.5;
      ctx.translate(cx, cy);
      ctx.scale(0.85 + 0.15 * amt, 0.85 + 0.15 * amt);
      ctx.rotate(nibble);

      ctx.beginPath();
      ctx.moveTo(0, 7.2);
      ctx.bezierCurveTo(-7.2, 4.2, -6.8, -4.8, 0, -5.2);
      ctx.bezierCurveTo(6.8, -4.8, 7.2, 4.2, 0, 7.2);
      ctx.closePath();
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ef4460';
      ctx.fill();
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = '#9f1239';
      ctx.stroke();

      // Tiny pale strawberry seeds
      ctx.fillStyle = '#fde68a';
      for (const [sx, sy] of [
        [-2.2, -1.2],
        [2.0, -0.8],
        [-1.0, 2.0],
        [1.8, 2.2],
        [0, 4.0],
      ] as const) {
        ctx.beginPath();
        ctx.arc(sx, sy, 0.65, 0, TAU);
        ctx.fill();
      }

      // Fresh green calyx crown leaves
      ctx.fillStyle = '#4ade80';
      ctx.strokeStyle = '#166534';
      ctx.lineWidth = 0.8;
      for (const ang of [-0.55, 0, 0.55]) {
        ctx.save();
        ctx.translate(0, -4.8);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.ellipse(0, -1.8, 1.8, 3.2, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  render(
    rc: EffectRenderContext,
    x: number,
    y: number,
    rigScale: number,
    pose: CatRigPose,
    coatId: CursorPetCoat,
    extras: CatRenderExtras,
    speciesId: CursorPetSpecies = 'cat',
  ): Vec3 {
    const palette = resolveFluidCatPalette(coatId, rc, speciesId);
    const rig = solveCatRig(pose, speciesId);
    this.buildBlobs(rig, pose);

    const ctx = rc.ctx;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(x, y);
    ctx.scale(rigScale, rigScale);

    // 1. Ground Shadow under feet + optional Pitterpat Pond / Anemone Den (runs BEFORE fillBlobHulls)
    if (extras.den) {
      this.renderDen(ctx, extras.den, 'back');
    } else if (speciesId === 'shark' && rc.effectiveTheme === 'dark' && (pose.root.y <= -2 || Math.abs(pose.root.roll) > 0.14)) {
      // Subtle cool seabed caustic tint underneath resting shark on dark theme so it feels grounded
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 5, 52, 13.5, 0, 0, TAU);
      const seaGrad = typeof ctx.createRadialGradient === 'function'
        ? ctx.createRadialGradient(0, 5, 6, 0, 5, 52)
        : null;
      if (seaGrad) {
        seaGrad.addColorStop(0, 'rgba(148, 210, 248, 0.34)');
        seaGrad.addColorStop(0.55, 'rgba(105, 175, 224, 0.18)');
        seaGrad.addColorStop(1, 'rgba(96, 165, 210, 0)');
        ctx.fillStyle = seaGrad;
      } else {
        ctx.fillStyle = 'rgba(148, 210, 248, 0.24)';
      }
      ctx.fill();
      ctx.restore();
    }
    this.renderShadow(ctx, pose, rc.effectiveTheme);

    const renderPawImpact = (layer: 'back' | 'front') => {
      if (extras.swatImpactAlpha <= 0.01) return;
      const fwd = rig.xfDir({ x: 0, y: 0, z: 1 });
      const drawFront = fwd.z > 0.1;
      if ((layer === 'front') !== drawFront) return;
      const frontL = rig.legs[0];
      const frontR = rig.legs[1];
      const anchor = extras.isDoubleSwat && frontL && frontR
        ? lerp3(frontL.foot, frontR.foot, 0.5)
        : (extras.swatSide > 0 ? frontL : frontR)?.foot;
      if (!anchor) return;
      const b = extras.swatImpactAlpha;
      const rootY = pose.root.y;
      const innerR = (extras.isDoubleSwat ? 17 : 11) + (1 - b) * 7;
      const rayLen = (3 + 5 * b) * (extras.isDoubleSwat ? 1.15 : 1);
      const heading = Math.atan2(fwd.x, fwd.z);
      ctx.save();
      ctx.globalAlpha = clamp(b * 1.8, 0, 1);
      ctx.lineCap = 'round';
      for (const pass of [0, 1] as const) {
        ctx.beginPath();
        for (let d = -2; d <= 2; d++) {
          const ang = heading + d * 0.62;
          const segScale = d & 1 ? 0.6 : 1;
          const sx = Math.sin(ang);
          const cz = Math.cos(ang);
          ctx.moveTo(anchor.x + sx * innerR, (anchor.z + cz * innerR) * CAT_SIN_EL - rootY * CAT_COS_EL);
          ctx.lineTo(
            anchor.x + sx * (innerR + rayLen * segScale),
            (anchor.z + cz * (innerR + rayLen * segScale)) * CAT_SIN_EL - rootY * CAT_COS_EL,
          );
        }
        ctx.strokeStyle = pass === 0 ? '#f6f6f3' : '#2b2b2b';
        ctx.lineWidth = pass === 0 ? 3.2 : 2.0;
        ctx.stroke();
      }
      ctx.restore();
    };

    renderPawImpact('back');

    // 2. Compute 3D ellipsoid support hulls & smooth-blended SDF across body, legs, skull, ears, tail
    this.fillBlobHulls();
    this.composeSdf(rig, pose);

    const pondSubmergeClip =
      extras.den?.kind === 'pond' && (pose.denSubmerge ?? 0) > 0.12 && typeof ctx.clip === 'function';
    if (pondSubmergeClip && extras.den) {
      const denOpen = clamp(extras.den.open, 0, 1.15);
      const rxP = (extras.den.wide ?? 34) * denOpen * 1.05;
      const ryP = rxP * CAT_SIN_EL;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-220, -240);
      ctx.lineTo(220, -240);
      ctx.lineTo(220, ryP * 0.48);
      ctx.quadraticCurveTo(0, ryP * 1.42, -220, ryP * 0.48);
      ctx.closePath();
      ctx.clip();
    }

    // 3. Light-mode ultra-subtle paper boundary
    if (rc.effectiveTheme === 'light') {
      ctx.fillStyle = '#c7cbd3';
      this.traceSmoothLoops(ctx, this.extractContours(this.mergedGrid, RIG_OUTLINE + 0.55, 6));
      ctx.fill();
    }

    // 4. Unified Vinyl Sticker White Contour
    ctx.fillStyle = '#f6f6f3';
    this.traceSmoothLoops(ctx, this.extractContours(this.mergedGrid, RIG_OUTLINE, 6));
    ctx.fill();

    // 5. Solid Continuous Coat Base Fill (+ crisp outline on light/duck coats so white wings never vanish into border)
    const furContours = this.extractContours(this.mergedGrid, 0, 1);
    ctx.fillStyle = palette.fur;
    this.traceSmoothLoops(ctx, furContours);
    ctx.fill();
    if (speciesId === 'duck' || (palette.furRgb[0] > 235 && palette.furRgb[1] > 230 && palette.furRgb[2] > 225)) {
      ctx.strokeStyle = palette.rim;
      ctx.lineWidth = Math.max(1.15, 1.3 / Math.max(0.3, rigScale));
      ctx.globalAlpha = speciesId === 'duck' ? 0.62 : 0.34;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 6. Clipped Coat Markings / Pattern / Horns / Stripes / Clownfish Bands
    if (speciesId !== 'cat' || coatId === 'tuxedo' || coatId === 'calico') {
      ctx.save();
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      this.renderSpeciesMarkings(ctx, rig, pose, coatId, palette);
      ctx.restore();
    } else if (palette.stripe) {
      ctx.save();
      if (typeof ctx.clip === 'function') {
        ctx.clip();
      }
      this.renderTabbyStripes(ctx, rig, palette);
      ctx.restore();
    }

    // 7. 3D Projected Eyes + Nose + Mouth + Subtle Depth Overlap Rim + Props
    this.renderFace(ctx, rig, pose, palette, rigScale);
    this.renderInteriorRims(ctx, rig, palette, rigScale, coatId, speciesId);
    this.renderSpeciesProp(ctx, rig, pose);
    if (pondSubmergeClip) {
      ctx.restore();
    }
    if (extras.den && (pose.denSubmerge ?? 0) > 0.08) {
      this.renderDen(ctx, extras.den, 'front');
    }

    // 8. World/Screen Interaction & Motion FX anchored in Rig Space
    const waistScr = projectIsoPoint(rig.mid);
    renderPawImpact('front');

    // Gentle Shake Wiggle Arcs
    if (extras.shakeArcAlpha > 0.15) {
      ctx.save();
      ctx.globalAlpha = extras.shakeArcAlpha;
      ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(51, 65, 85, 0.72)' : 'rgba(241, 245, 249, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (const side of [-1, 1] as const) {
        const a0 = side > 0 ? -0.5 : Math.PI - 0.5;
        ctx.beginPath();
        ctx.arc(waistScr.x + side * 30, waistScr.y - 6, 8.5, a0, a0 + 1.0, false);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Orbiting Dizzy Stars above Head
    if (extras.dizzyStarAlpha > 0.05) {
      const headScr = projectIsoPoint(rig.head);
      ctx.save();
      ctx.globalAlpha = extras.dizzyStarAlpha;
      ctx.fillStyle = palette.eye;
      for (let i = 0; i < 3; i++) {
        const ang = extras.dizzyStarPhase + (i * TAU) / 3;
        const sx = headScr.x + Math.cos(ang) * 23;
        const sy = headScr.y - 24 + Math.sin(ang) * 6.5;
        const sr = 5.4;
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
        ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Playful Speech Comic Thought Bubble cleanly above head/ears with dynamic label width
    if (extras.meowMix > 0.12) {
      const speechLabel = extras?.speechText ?? rig.spec.speechLabel;
      const headScr = projectIsoPoint(rig.head);
      const earLT = projectIsoPoint(rig.earL.tip);
      const earRT = projectIsoPoint(rig.earR.tip);
      const yuzuClear = pose.prop?.kind === 'yuzu' && pose.prop.amount > 0.2 ? 12 : 0;
      const shellClear = rig.spec.hasShell ? 14 : 0;
      const bubbleClear = speciesId === 'axolotl' ? 16 : 0;
      const topClearY = Math.min(headScr.y - 26 - yuzuClear - shellClear - bubbleClear, earLT.y, earRT.y) - 6;
      const pop = 0.78 + 0.22 * extras.meowMix;
      const fontSize = Math.round(16 * pop);
      ctx.save();
      ctx.globalAlpha = clamp(extras.meowMix * 1.15, 0, 1) * Math.max(0.85, rc.alphaFactor);
      ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      const measuredW = typeof ctx.measureText === 'function' ? ctx.measureText(speechLabel).width : 0;
      const pillRx = Math.max(46 * pop, (measuredW > 0 ? measuredW * 0.5 : speechLabel.length * 5.6 * pop) + 14 * pop);
      const pillRy = 14.5 * pop;

      const viewMinX = (8 - x) / rigScale + pillRx;
      const viewMaxX = (rc.width - 8 - x) / rigScale - pillRx;
      const viewMinY = (8 - y) / rigScale + pillRy;
      const bx = clamp(headScr.x - 10, viewMinX, Math.max(viewMinX, viewMaxX));
      const by = Math.max(viewMinY, topClearY - 24 * pop - extras.meowMix * 4);
      const dot1Y = by + pillRy + 4.5 * pop;
      const dot2Y = dot1Y + 7.5 * pop;
      const dotX = mix(headScr.x, bx, 0.55);

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 2.2;

      ctx.beginPath();
      ctx.ellipse(lerp3(v3(headScr.x, 0, 0), v3(dotX, 0, 0), 0.35).x, dot2Y, 2.5 * pop, 2.1 * pop, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(dotX, dot1Y, 3.8 * pop, 3.0 * pop, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // Superellipse cloud pill (taller corners than pure ellipse so letters never kiss border)
      ctx.beginPath();
      const segs = 40;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = bx + Math.sign(ca) * Math.pow(Math.abs(ca), 0.78) * pillRx;
        const py = by + Math.sign(sa) * Math.pow(Math.abs(sa), 0.84) * pillRy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#18181b';
      ctx.fillText(speechLabel, bx, by + 0.6);
      ctx.restore();
    }

    ctx.restore();
    return rig.head;
  }
}

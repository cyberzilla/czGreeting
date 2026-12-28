import {
  resolvePetCoatForSpecies,
  type CursorPetCoat,
  type CursorPetSpecies,
} from '../../core/types';
import type { EffectRenderContext, Rgb } from './cursorSimulators';

export interface PetPalette {
  fur: string;
  furRgb: Rgb;
  rim: string;
  rimLight: string | null;
  eye: string;
  pupil: string | null;
  stripe: string | null;
  earInner: string | null;
  nose: string | null;
  mouth: string;
  light: string | null;
  accent: string | null;
  horn: string | null;
  cheekBlush: string | null;
  vocalSac: string | null;
  finRim: string | null;
}

export type PetEarStyle =
  | 'pointed-cat'
  | 'pointed-shiba'
  | 'pointed-wolf'
  | 'side-goat'
  | 'side-sheep'
  | 'side-cow'
  | 'frog-eye-dome'
  | 'fish-pectoral-fin';

export type PetLocomotionKind = 'quadruped' | 'hopper' | 'swimmer';

export interface PetSpeciesSpec {
  id: CursorPetSpecies;
  locomotion: PetLocomotionKind;
  speechLabel: string;
  skullScale: readonly [number, number, number];
  headPull: number;
  bodyScale: {
    pelvisR: [number, number];
    midR: [number, number];
    chestR: [number, number];
    neckR: [number, number];
  };
  limb: {
    hasLegs: boolean;
    thighLen: number;
    shinLen: number;
    upperLen: number;
    foreLen: number;
    frontR: [number, number, number];
    hindR: [number, number, number];
    footScale: [number, number, number];
    hipWidth: number;
    isWebbed: boolean;
    isHoof: boolean;
  };
  tail: {
    enabled: boolean;
    len: number;
    r0: number;
    rMid: number;
    r1: number;
    restLiftDeg: number;
    restCurlUpDeg: number;
    restSideDeg: number;
    style: 'cat' | 'shiba' | 'wolf' | 'goat' | 'sheep' | 'cow' | 'caudal';
  };
  ear: {
    style: PetEarStyle;
    tipX: number;
    tipY: number;
    tipZ: number;
    height: number;
  };
  snout: {
    enabled: boolean;
    zOffset: number;
    yOffset: number;
    len: number;
    r0: number;
    r1: number;
    wideMuzzle?: boolean;
  };
  cheeks: {
    enabled: boolean;
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
  };
  hasRuff: boolean;
  hasHorns: 'none' | 'goat' | 'cow';
  hasBeard: boolean;
  hasFleece: boolean;
  hasUdder: boolean;
  hasVocalSac: boolean;
  hasFishFins: boolean;
  eye: {
    az: number;
    el: number;
    r: number;
    w: number;
    horizontalPupil?: boolean;
  };
  nose: {
    el: number;
    wideCow?: boolean;
  };
  mouth: {
    el: number;
    smileWidth: number;
  };
  strideReachMul: number;
  speedMul: number;
}

export const PET_SPECIES_SPECS: Record<CursorPetSpecies, PetSpeciesSpec> = {
  cat: {
    id: 'cat',
    locomotion: 'quadruped',
    speechLabel: 'MEOW!',
    skullScale: [26, 20, 21.5],
    headPull: 0.85,
    bodyScale: {
      pelvisR: [14.8, 19.0],
      midR: [14.4, 19.0],
      chestR: [14.6, 16.4],
      neckR: [10.6, 12.6],
    },
    limb: {
      hasLegs: true,
      thighLen: 11.5,
      shinLen: 11.0,
      upperLen: 10.5,
      foreLen: 10.5,
      frontR: [7.4, 6.4, 5.1],
      hindR: [8.6, 7.2, 5.1],
      footScale: [4.5, 7.0, 5.2],
      hipWidth: 8.8,
      isWebbed: false,
      isHoof: false,
    },
    tail: {
      enabled: true,
      len: 52,
      r0: 4.5,
      rMid: 3.1,
      r1: 1.7,
      restLiftDeg: 40,
      restCurlUpDeg: 62,
      restSideDeg: 0,
      style: 'cat',
    },
    ear: {
      style: 'pointed-cat',
      tipX: 15.5,
      tipY: 41,
      tipZ: -2.5,
      height: 25,
    },
    snout: { enabled: false, zOffset: 16, yOffset: -3, len: 8, r0: 7, r1: 5 },
    cheeks: { enabled: false, x: 14, y: -4, z: 3, rx: 10, ry: 9, rz: 9 },
    hasRuff: false,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.485, el: 0.12, r: 5.6, w: 1.5 },
    nose: { el: -0.15 },
    mouth: { el: -0.3, smileWidth: 1 },
    strideReachMul: 1.0,
    speedMul: 1.0,
  },

  shiba: {
    id: 'shiba',
    locomotion: 'quadruped',
    speechLabel: 'WOOF!',
    skullScale: [25.5, 20.5, 21.5],
    headPull: 0.86,
    bodyScale: {
      pelvisR: [14.5, 18.0],
      midR: [14.2, 18.2],
      chestR: [15.4, 17.2],
      neckR: [12.0, 13.6],
    },
    limb: {
      hasLegs: true,
      thighLen: 12.0,
      shinLen: 11.4,
      upperLen: 11.0,
      foreLen: 11.0,
      frontR: [7.6, 6.2, 4.9],
      hindR: [9.0, 7.0, 4.9],
      footScale: [4.6, 7.1, 5.2],
      hipWidth: 8.6,
      isWebbed: false,
      isHoof: false,
    },
    tail: {
      enabled: true,
      len: 44,
      r0: 5.2,
      rMid: 6.4,
      r1: 3.4,
      restLiftDeg: 88,
      restCurlUpDeg: 145,
      restSideDeg: 16,
      style: 'shiba',
    },
    ear: {
      style: 'pointed-shiba',
      tipX: 16.5,
      tipY: 38.5,
      tipZ: -1.5,
      height: 22,
    },
    snout: { enabled: true, zOffset: 17.5, yOffset: -4.2, len: 11.5, r0: 8.4, r1: 5.4 },
    cheeks: { enabled: true, x: 14.5, y: -5.2, z: 3.0, rx: 11.2, ry: 9.8, rz: 9.6 },
    hasRuff: true,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.49, el: 0.08, r: 4.9, w: 1.5 },
    nose: { el: -0.14 },
    mouth: { el: -0.28, smileWidth: 1.05 },
    strideReachMul: 1.02,
    speedMul: 1.05,
  },

  wolf: {
    id: 'wolf',
    locomotion: 'quadruped',
    speechLabel: 'AWOO!',
    skullScale: [24.2, 19.6, 21.8],
    headPull: 0.88,
    bodyScale: {
      pelvisR: [14.0, 17.0],
      midR: [13.2, 16.2],
      chestR: [16.2, 18.0],
      neckR: [12.8, 14.5],
    },
    limb: {
      hasLegs: true,
      thighLen: 12.8,
      shinLen: 12.2,
      upperLen: 11.8,
      foreLen: 11.8,
      frontR: [7.5, 5.9, 4.9],
      hindR: [9.2, 6.8, 4.9],
      footScale: [4.7, 7.5, 5.4],
      hipWidth: 8.5,
      isWebbed: false,
      isHoof: false,
    },
    tail: {
      enabled: true,
      len: 58,
      r0: 5.0,
      rMid: 8.0,
      r1: 2.8,
      restLiftDeg: -22,
      restCurlUpDeg: 28,
      restSideDeg: 8,
      style: 'wolf',
    },
    ear: {
      style: 'pointed-wolf',
      tipX: 15.2,
      tipY: 43,
      tipZ: -2.0,
      height: 26,
    },
    snout: { enabled: true, zOffset: 18.5, yOffset: -3.6, len: 16.5, r0: 8.2, r1: 4.9 },
    cheeks: { enabled: true, x: 14.5, y: -4.2, z: 1.5, rx: 10.6, ry: 9.2, rz: 8.8 },
    hasRuff: true,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.47, el: 0.08, r: 4.8, w: 1.5 },
    nose: { el: -0.14 },
    mouth: { el: -0.27, smileWidth: 1.0 },
    strideReachMul: 1.08,
    speedMul: 1.12,
  },

  goat: {
    id: 'goat',
    locomotion: 'quadruped',
    speechLabel: 'MAA!',
    skullScale: [19.5, 19.2, 20.5],
    headPull: 0.88,
    bodyScale: {
      pelvisR: [14.2, 16.8],
      midR: [14.6, 17.4],
      chestR: [15.0, 17.2],
      neckR: [10.6, 12.2],
    },
    limb: {
      hasLegs: true,
      thighLen: 12.2,
      shinLen: 11.8,
      upperLen: 11.4,
      foreLen: 11.4,
      frontR: [6.8, 5.0, 4.4],
      hindR: [8.4, 5.6, 4.4],
      footScale: [4.2, 5.8, 4.5],
      hipWidth: 8.2,
      isWebbed: false,
      isHoof: true,
    },
    tail: {
      enabled: true,
      len: 20,
      r0: 4.6,
      rMid: 3.8,
      r1: 2.3,
      restLiftDeg: 58,
      restCurlUpDeg: 18,
      restSideDeg: 0,
      style: 'goat',
    },
    ear: {
      style: 'side-goat',
      tipX: 29,
      tipY: 16,
      tipZ: -1.5,
      height: 15,
    },
    snout: { enabled: true, zOffset: 16.0, yOffset: -3.2, len: 14.0, r0: 8.2, r1: 5.8 },
    cheeks: { enabled: false, x: 12, y: -4, z: 2, rx: 8, ry: 8, rz: 8 },
    hasRuff: false,
    hasHorns: 'goat',
    hasBeard: true,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.64, el: 0.1, r: 4.7, w: 1.5, horizontalPupil: true },
    nose: { el: -0.18 },
    mouth: { el: -0.32, smileWidth: 1.0 },
    strideReachMul: 0.98,
    speedMul: 1.0,
  },

  sheep: {
    id: 'sheep',
    locomotion: 'quadruped',
    speechLabel: 'BAA!',
    skullScale: [19.0, 18.8, 19.6],
    headPull: 0.86,
    bodyScale: {
      pelvisR: [15.4, 17.8],
      midR: [16.5, 18.8],
      chestR: [15.8, 18.0],
      neckR: [11.6, 13.0],
    },
    limb: {
      hasLegs: true,
      thighLen: 11.4,
      shinLen: 11.0,
      upperLen: 10.6,
      foreLen: 10.6,
      frontR: [6.8, 4.9, 4.3],
      hindR: [8.2, 5.4, 4.3],
      footScale: [4.2, 5.6, 4.4],
      hipWidth: 8.5,
      isWebbed: false,
      isHoof: true,
    },
    tail: {
      enabled: true,
      len: 14,
      r0: 5.5,
      rMid: 5.8,
      r1: 4.5,
      restLiftDeg: -14,
      restCurlUpDeg: -12,
      restSideDeg: 0,
      style: 'sheep',
    },
    ear: {
      style: 'side-sheep',
      tipX: 28,
      tipY: 11,
      tipZ: -2.0,
      height: 15,
    },
    snout: { enabled: true, zOffset: 15.0, yOffset: -3.8, len: 11.0, r0: 8.6, r1: 6.4 },
    cheeks: { enabled: false, x: 12, y: -4, z: 2, rx: 8, ry: 8, rz: 8 },
    hasRuff: false,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: true,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.65, el: 0.08, r: 4.6, w: 1.45, horizontalPupil: true },
    nose: { el: -0.19 },
    mouth: { el: -0.32, smileWidth: 0.95 },
    strideReachMul: 0.92,
    speedMul: 0.92,
  },

  cow: {
    id: 'cow',
    locomotion: 'quadruped',
    speechLabel: 'MOO!',
    skullScale: [21.5, 19.8, 21.0],
    headPull: 0.87,
    bodyScale: {
      pelvisR: [16.5, 19.0],
      midR: [17.4, 19.8],
      chestR: [17.0, 19.2],
      neckR: [12.8, 14.2],
    },
    limb: {
      hasLegs: true,
      thighLen: 12.2,
      shinLen: 11.8,
      upperLen: 11.4,
      foreLen: 11.4,
      frontR: [7.8, 5.8, 5.0],
      hindR: [9.4, 6.4, 5.0],
      footScale: [4.8, 6.4, 5.0],
      hipWidth: 9.4,
      isWebbed: false,
      isHoof: true,
    },
    tail: {
      enabled: true,
      len: 46,
      r0: 3.1,
      rMid: 2.3,
      r1: 4.2,
      restLiftDeg: -56,
      restCurlUpDeg: -14,
      restSideDeg: 6,
      style: 'cow',
    },
    ear: {
      style: 'side-cow',
      tipX: 30,
      tipY: 14,
      tipZ: -2.0,
      height: 16,
    },
    snout: { enabled: true, zOffset: 16.5, yOffset: -5.4, len: 12.5, r0: 11.2, r1: 11.0, wideMuzzle: true },
    cheeks: { enabled: false, x: 12, y: -4, z: 2, rx: 8, ry: 8, rz: 8 },
    hasRuff: false,
    hasHorns: 'cow',
    hasBeard: false,
    hasFleece: false,
    hasUdder: true,
    hasVocalSac: false,
    hasFishFins: false,
    eye: { az: 0.68, el: 0.14, r: 4.7, w: 1.5 },
    nose: { el: -0.2, wideCow: true },
    mouth: { el: -0.4, smileWidth: 1.15 },
    strideReachMul: 0.94,
    speedMul: 0.88,
  },

  frog: {
    id: 'frog',
    locomotion: 'hopper',
    speechLabel: 'RIBBIT!',
    skullScale: [28.0, 15.2, 23.8],
    headPull: 0.72,
    bodyScale: {
      pelvisR: [15.5, 16.8],
      midR: [19.2, 20.0],
      chestR: [17.4, 18.2],
      neckR: [15.8, 16.2],
    },
    limb: {
      hasLegs: true,
      thighLen: 10.5,
      shinLen: 10.0,
      upperLen: 9.2,
      foreLen: 9.0,
      frontR: [5.4, 4.4, 4.2],
      hindR: [8.8, 5.4, 4.2],
      footScale: [6.8, 8.2, 3.2],
      hipWidth: 12.2,
      isWebbed: true,
      isHoof: false,
    },
    tail: {
      enabled: false,
      len: 0,
      r0: 1,
      rMid: 1,
      r1: 1,
      restLiftDeg: 0,
      restCurlUpDeg: 0,
      restSideDeg: 0,
      style: 'cat',
    },
    ear: {
      style: 'frog-eye-dome',
      tipX: 16.5,
      tipY: 22.0,
      tipZ: 2.5,
      height: 11,
    },
    snout: { enabled: false, zOffset: 16, yOffset: -3, len: 8, r0: 7, r1: 5 },
    cheeks: { enabled: false, x: 12, y: -4, z: 2, rx: 8, ry: 8, rz: 8 },
    hasRuff: false,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: true,
    hasFishFins: false,
    eye: { az: 0.72, el: 0.56, r: 6.2, w: 1.55 },
    nose: { el: -0.05 },
    mouth: { el: -0.22, smileWidth: 1.45 },
    strideReachMul: 0.96,
    speedMul: 0.94,
  },

  clownfish: {
    id: 'clownfish',
    locomotion: 'swimmer',
    speechLabel: 'BLUB!',
    skullScale: [19.8, 22.0, 23.0],
    headPull: 0.85,
    bodyScale: {
      pelvisR: [10.5, 11.2],
      midR: [17.8, 18.2],
      chestR: [20.5, 20.8],
      neckR: [18.5, 19.0],
    },
    limb: {
      hasLegs: false,
      thighLen: 10,
      shinLen: 10,
      upperLen: 10,
      foreLen: 10,
      frontR: [4, 3, 2],
      hindR: [4, 3, 2],
      footScale: [3, 4, 3],
      hipWidth: 8,
      isWebbed: false,
      isHoof: false,
    },
    tail: {
      enabled: true,
      len: 28,
      r0: 6.6,
      rMid: 10.8,
      r1: 11.2,
      restLiftDeg: 0,
      restCurlUpDeg: 0,
      restSideDeg: 0,
      style: 'caudal',
    },
    ear: {
      style: 'fish-pectoral-fin',
      tipX: 25,
      tipY: 16,
      tipZ: 2,
      height: 15,
    },
    snout: { enabled: false, zOffset: 16, yOffset: -3, len: 8, r0: 7, r1: 5 },
    cheeks: { enabled: false, x: 12, y: -4, z: 2, rx: 8, ry: 8, rz: 8 },
    hasRuff: false,
    hasHorns: 'none',
    hasBeard: false,
    hasFleece: false,
    hasUdder: false,
    hasVocalSac: false,
    hasFishFins: true,
    eye: { az: 0.78, el: 0.14, r: 5.0, w: 1.55 },
    nose: { el: -0.05 },
    mouth: { el: -0.24, smileWidth: 1.2 },
    strideReachMul: 1.0,
    speedMul: 1.08,
  },
};

export function getPetSpeciesSpec(species?: CursorPetSpecies): PetSpeciesSpec {
  return PET_SPECIES_SPECS[species ?? 'cat'] ?? PET_SPECIES_SPECS.cat;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgbaStr(rgb: Rgb, alpha = 1): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
}

export function resolvePetPalette(
  species: CursorPetSpecies,
  rawCoat: CursorPetCoat,
  rc: EffectRenderContext,
): PetPalette {
  const coat = resolvePetCoatForSpecies(species, rawCoat);

  if (species === 'cat') {
    if (coat === 'tuxedo') {
      return {
        fur: '#14151a',
        furRgb: [20, 21, 26],
        rim: '#434753',
        rimLight: '#c4cad4',
        eye: '#b6cb69',
        pupil: '#111216',
        stripe: null,
        earInner: null,
        nose: '#f2979d',
        mouth: '#a8414e',
        light: '#f8f9fa',
        accent: null,
        horn: null,
        cheekBlush: null,
        vocalSac: null,
        finRim: null,
      };
    }
    if (coat === 'calico') {
      return {
        fur: '#faf8f4',
        furRgb: [250, 248, 244],
        rim: '#594538',
        rimLight: '#d0c8be',
        eye: '#f09a16',
        pupil: '#18100a',
        stripe: null,
        earInner: '#dfb2a0',
        nose: '#ec8c91',
        mouth: '#9e3a46',
        light: '#d58b42',
        accent: '#31241c',
        horn: null,
        cheekBlush: null,
        vocalSac: null,
        finRim: null,
      };
    }
    if (coat === 'orange') {
      return {
        fur: '#ee8e35',
        furRgb: [238, 142, 53],
        rim: '#b4520f',
        rimLight: null,
        eye: '#fff3d6',
        pupil: '#1d0d04',
        stripe: '#c55f14',
        earInner: '#f7b89c',
        nose: null,
        mouth: '#6b1420',
        light: null,
        accent: null,
        horn: null,
        cheekBlush: null,
        vocalSac: null,
        finRim: null,
      };
    }
    if (coat === 'accent') {
      const furRgb = mixRgb(rc.rgb, [15, 19, 30], 0.16);
      const rimRgb = mixRgb(furRgb, [10, 12, 20], 0.48);
      const stripeRgb = mixRgb(furRgb, [8, 10, 18], 0.56);
      return {
        fur: rgbaStr(furRgb, 1),
        furRgb,
        rim: rgbaStr(rimRgb, 0.7),
        rimLight: null,
        eye: rgbaStr(rc.hiRgb, 1),
        pupil: null,
        stripe: rgbaStr(stripeRgb, 0.8),
        earInner: null,
        nose: null,
        mouth: '#7f1d1d',
        light: null,
        accent: null,
        horn: null,
        cheekBlush: null,
        vocalSac: null,
        finRim: null,
      };
    }
    return {
      fur: '#050505',
      furRgb: [5, 5, 5],
      rim: '#414141',
      rimLight: null,
      eye: '#eab73c',
      pupil: null,
      stripe: null,
      earInner: null,
      nose: null,
      mouth: '#a32a38',
      light: null,
      accent: null,
      horn: null,
      cheekBlush: null,
      vocalSac: null,
      finRim: null,
    };
  }

  if (coat === 'accent') {
    const furRgb = mixRgb(rc.rgb, [245, 248, 255], 0.12);
    const rimRgb = mixRgb(furRgb, [18, 20, 32], 0.46);
    return {
      fur: rgbaStr(furRgb, 1),
      furRgb,
      rim: rgbaStr(rimRgb, 0.75),
      rimLight: '#d8dee9',
      eye: '#fff8ea',
      pupil: '#1d1e26',
      stripe: null,
      earInner: '#f7c1b8',
      nose: '#342c38',
      mouth: '#a33a4a',
      light: '#fff9ef',
      accent: rgbaStr(mixRgb(furRgb, [24, 24, 34], 0.42), 1),
      horn: '#f4e6d4',
      cheekBlush: 'rgba(244, 143, 157, 0.55)',
      vocalSac: '#fff8dc',
      finRim: rgbaStr(mixRgb(furRgb, [15, 16, 26], 0.52), 1),
    };
  }

  switch (species) {
    case 'shiba': {
      const presets: Record<string, PetPalette> = {
        toast: {
          fur: '#e89b5a',
          furRgb: [232, 155, 90],
          rim: '#a65c28',
          rimLight: '#dfd2c0',
          eye: '#352218',
          pupil: '#180d07',
          stripe: null,
          earInner: '#f5beae',
          nose: '#2d1c16',
          mouth: '#b44854',
          light: '#fff7ea',
          accent: '#cc7a3d',
          horn: null,
          cheekBlush: 'rgba(245, 138, 138, 0.42)',
          vocalSac: null,
          finRim: null,
        },
        sesame: {
          fur: '#7d7284',
          furRgb: [125, 114, 132],
          rim: '#4b4152',
          rimLight: '#dcd2c6',
          eye: '#352218',
          pupil: '#140c09',
          stripe: null,
          earInner: '#e7b4ac',
          nose: '#2a222c',
          mouth: '#a84250',
          light: '#fcf2e3',
          accent: '#e5a468',
          horn: null,
          cheekBlush: 'rgba(242, 148, 145, 0.35)',
          vocalSac: null,
          finRim: null,
        },
        cream: {
          fur: '#f7e5c6',
          furRgb: [247, 229, 198],
          rim: '#c09c6e',
          rimLight: '#d8cbb8',
          eye: '#3d281c',
          pupil: '#1a0e08',
          stripe: null,
          earInner: '#f8c6ba',
          nose: '#3a2722',
          mouth: '#b34c58',
          light: '#fffdf7',
          accent: '#e4bd87',
          horn: null,
          cheekBlush: 'rgba(248, 152, 148, 0.45)',
          vocalSac: null,
          finRim: null,
        },
        mochi: {
          fur: '#f4c0bb',
          furRgb: [244, 192, 187],
          rim: '#bd7c7b',
          rimLight: '#e3d0ce',
          eye: '#3b2429',
          pupil: '#1b0d11',
          stripe: null,
          earInner: '#ffdcd6',
          nose: '#5a363c',
          mouth: '#b84b5c',
          light: '#fff7f5',
          accent: '#df9c99',
          horn: null,
          cheekBlush: 'rgba(242, 128, 140, 0.48)',
          vocalSac: null,
          finRim: null,
        },
      };
      return presets[coat] ?? presets.toast;
    }

    case 'wolf': {
      const presets: Record<string, PetPalette> = {
        timber: {
          fur: '#9ea7c2',
          furRgb: [158, 167, 194],
          rim: '#59617d',
          rimLight: '#d2d7e2',
          eye: '#f0b849',
          pupil: '#1c1d28',
          stripe: null,
          earInner: '#d8c1cb',
          nose: '#2a2d3d',
          mouth: '#9d3f4d',
          light: '#f7f8fc',
          accent: '#6d7798',
          horn: null,
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
        snow: {
          fur: '#eef2fa',
          furRgb: [238, 242, 250],
          rim: '#a6b2cd',
          rimLight: '#d5dce9',
          eye: '#60a5fa',
          pupil: '#182438',
          stripe: null,
          earInner: '#f1ccd6',
          nose: '#3a4154',
          mouth: '#a24354',
          light: '#ffffff',
          accent: '#c4cde4',
          horn: null,
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
        dusk: {
          fur: '#8880af',
          furRgb: [136, 128, 175],
          rim: '#4f4875',
          rimLight: '#d4cde2',
          eye: '#fbcf68',
          pupil: '#1c162b',
          stripe: null,
          earInner: '#d9b5ca',
          nose: '#2a223b',
          mouth: '#9e3e52',
          light: '#f4effb',
          accent: '#635c8d',
          horn: null,
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
        sand: {
          fur: '#e5c49b',
          furRgb: [229, 196, 155],
          rim: '#9d7952',
          rimLight: '#dcd1c2',
          eye: '#d98a2b',
          pupil: '#23160a',
          stripe: null,
          earInner: '#f2c1af',
          nose: '#3b291c',
          mouth: '#a04248',
          light: '#fff8ec',
          accent: '#ba946b',
          horn: null,
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
      };
      return presets[coat] ?? presets.timber;
    }

    case 'goat': {
      const presets: Record<string, PetPalette> = {
        alpine: {
          fur: '#fdf4e4',
          furRgb: [253, 244, 228],
          rim: '#8d7564',
          rimLight: '#d6ccc0',
          eye: '#f3d17a',
          pupil: '#281d18',
          stripe: null,
          earInner: '#f4beaa',
          nose: '#d99890',
          mouth: '#9e474f',
          light: '#ffffff',
          accent: '#6f554a',
          horn: '#cfb095',
          cheekBlush: 'rgba(244, 154, 148, 0.38)',
          vocalSac: null,
          finRim: null,
        },
        toffee: {
          fur: '#d8a179',
          furRgb: [216, 161, 121],
          rim: '#8e5d40',
          rimLight: '#dcd0c2',
          eye: '#f5d988',
          pupil: '#231712',
          stripe: null,
          earInner: '#f3bfa9',
          nose: '#c87e7a',
          mouth: '#963f48',
          light: '#fff4e3',
          accent: '#61433c',
          horn: '#cfb29b',
          cheekBlush: 'rgba(244, 148, 142, 0.38)',
          vocalSac: null,
          finRim: null,
        },
        pied: {
          fur: '#fbf4ea',
          furRgb: [251, 244, 234],
          rim: '#7c6254',
          rimLight: '#d5cbc0',
          eye: '#f2ce78',
          pupil: '#261a14',
          stripe: null,
          earInner: '#f1b9a6',
          nose: '#cc8a84',
          mouth: '#98414b',
          light: '#ffffff',
          accent: '#7d5948',
          horn: '#ccb098',
          cheekBlush: 'rgba(244, 148, 142, 0.35)',
          vocalSac: null,
          finRim: null,
        },
        slate: {
          fur: '#9ba0b6',
          furRgb: [155, 160, 182],
          rim: '#595f76',
          rimLight: '#d0d3df',
          eye: '#f3d88c',
          pupil: '#1c1d28',
          stripe: null,
          earInner: '#dcb3bc',
          nose: '#7b6c7a',
          mouth: '#90404c',
          light: '#f1f3f9',
          accent: '#4d5168',
          horn: '#cfbeaf',
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
      };
      return presets[coat] ?? presets.alpine;
    }

    case 'sheep': {
      const presets: Record<string, PetPalette> = {
        cloud: {
          fur: '#fff7ea',
          furRgb: [255, 247, 234],
          rim: '#ccb5a4',
          rimLight: '#d8cdc2',
          eye: '#f7ead6',
          pupil: '#241c1a',
          stripe: null,
          earInner: '#f0b8ab',
          nose: '#8b6462',
          mouth: '#9a4950',
          light: '#fffdf7',
          accent: '#b48d7e',
          horn: null,
          cheekBlush: 'rgba(245, 152, 156, 0.45)',
          vocalSac: null,
          finRim: null,
        },
        suffolk: {
          fur: '#fff5e4',
          furRgb: [255, 245, 228],
          rim: '#c8b29f',
          rimLight: '#d8cdc2',
          eye: '#f5e4d2',
          pupil: '#1e1824',
          stripe: null,
          earInner: '#8a7692',
          nose: '#3a3040',
          mouth: '#8a3f4e',
          light: '#fffcf5',
          accent: '#5c4d63',
          horn: null,
          cheekBlush: 'rgba(232, 146, 162, 0.32)',
          vocalSac: null,
          finRim: null,
        },
        cocoa: {
          fur: '#c79e88',
          furRgb: [199, 158, 136],
          rim: '#8c6654',
          rimLight: '#d6c7bc',
          eye: '#faebd8',
          pupil: '#231612',
          stripe: null,
          earInner: '#e4b3a3',
          nose: '#4e3530',
          mouth: '#8a3c44',
          light: '#f5dbc6',
          accent: '#73534a',
          horn: null,
          cheekBlush: 'rgba(242, 145, 142, 0.40)',
          vocalSac: null,
          finRim: null,
        },
        blush: {
          fur: '#ffd1de',
          furRgb: [255, 209, 222],
          rim: '#d48fa4',
          rimLight: '#e6cad3',
          eye: '#fff4f6',
          pupil: '#2e1d27',
          stripe: null,
          earInner: '#f8b9cb',
          nose: '#945d72',
          mouth: '#a8445c',
          light: '#fff1f5',
          accent: '#c2839b',
          horn: null,
          cheekBlush: 'rgba(245, 128, 156, 0.45)',
          vocalSac: null,
          finRim: null,
        },
      };
      return presets[coat] ?? presets.cloud;
    }

    case 'cow': {
      const presets: Record<string, PetPalette> = {
        dairy: {
          fur: '#fffbf5',
          furRgb: [255, 251, 245],
          rim: '#8e8094',
          rimLight: '#d6ced6',
          eye: '#f9f2eb',
          pupil: '#211c26',
          stripe: null,
          earInner: '#f6b8c0',
          nose: '#c47582',
          mouth: '#9d414e',
          light: '#ffc3ca',
          accent: '#54475c',
          horn: '#e0b878',
          cheekBlush: 'rgba(246, 155, 166, 0.42)',
          vocalSac: null,
          finRim: null,
        },
        caramel: {
          fur: '#e6b88d',
          furRgb: [230, 184, 141],
          rim: '#9d6e4c',
          rimLight: '#dfd0c0',
          eye: '#fff5e6',
          pupil: '#241712',
          stripe: null,
          earInner: '#f6c2b4',
          nose: '#c97e78',
          mouth: '#9a4048',
          light: '#fde4d2',
          accent: '#8a5d4c',
          horn: '#e3be86',
          cheekBlush: 'rgba(246, 156, 150, 0.40)',
          vocalSac: null,
          finRim: null,
        },
        strawberry: {
          fur: '#fff8f2',
          furRgb: [255, 248, 242],
          rim: '#b58e86',
          rimLight: '#dfcfcb',
          eye: '#fff2ef',
          pupil: '#2a181c',
          stripe: null,
          earInner: '#f8bcc0',
          nose: '#cf7c82',
          mouth: '#a2414d',
          light: '#ffc7cb',
          accent: '#d68c78',
          horn: '#e5bc82',
          cheekBlush: 'rgba(248, 152, 156, 0.44)',
          vocalSac: null,
          finRim: null,
        },
        highland: {
          fur: '#e49d6e',
          furRgb: [228, 157, 110],
          rim: '#9c5d3b',
          rimLight: '#dfd0c2',
          eye: '#fff3e2',
          pupil: '#26160e',
          stripe: null,
          earInner: '#f6bfa8',
          nose: '#bf7268',
          mouth: '#953b42',
          light: '#fad3bd',
          accent: '#9c5d45',
          horn: '#e3be88',
          cheekBlush: null,
          vocalSac: null,
          finRim: null,
        },
      };
      return presets[coat] ?? presets.dairy;
    }

    case 'frog': {
      const presets: Record<string, PetPalette> = {
        lily: {
          fur: '#94cf73',
          furRgb: [148, 207, 115],
          rim: '#599241',
          rimLight: '#d8e3bf',
          eye: '#fff8dc',
          pupil: '#1d2d14',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#c2545d',
          light: '#fbfadc',
          accent: '#6fa857',
          horn: null,
          cheekBlush: 'rgba(246, 150, 154, 0.56)',
          vocalSac: '#fcf7ca',
          finRim: null,
        },
        dart: {
          fur: '#7ea9ed',
          furRgb: [126, 169, 237],
          rim: '#4465a6',
          rimLight: '#cddaf0',
          eye: '#fef3c7',
          pupil: '#16203a',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#a8475a',
          light: '#dcebff',
          accent: '#495f9c',
          horn: null,
          cheekBlush: 'rgba(248, 178, 128, 0.55)',
          vocalSac: '#e8f1ff',
          finRim: null,
        },
        peach: {
          fur: '#f9ba96',
          furRgb: [249, 186, 150],
          rim: '#c47958',
          rimLight: '#e5d4c8',
          eye: '#fff7ea',
          pupil: '#2e1a15',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#bd525e',
          light: '#fff3e4',
          accent: '#e28f70',
          horn: null,
          cheekBlush: 'rgba(242, 126, 134, 0.52)',
          vocalSac: '#fff5e4',
          finRim: null,
        },
        mint: {
          fur: '#a8e2c8',
          furRgb: [168, 226, 200],
          rim: '#5fa488',
          rimLight: '#cde3d9',
          eye: '#fffdf2',
          pupil: '#172b23',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#be5460',
          light: '#f4fff8',
          accent: '#76bfa0',
          horn: null,
          cheekBlush: 'rgba(246, 152, 156, 0.52)',
          vocalSac: '#f6fff8',
          finRim: null,
        },
      };
      return presets[coat] ?? presets.lily;
    }

    case 'clownfish': {
      const presets: Record<string, PetPalette> = {
        coral: {
          fur: '#ff9658',
          furRgb: [255, 150, 88],
          rim: '#bd5a2b',
          rimLight: '#dce0e6',
          eye: '#fffef7',
          pupil: '#221726',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#b44858',
          light: '#ffffff',
          accent: '#ffc498',
          horn: null,
          cheekBlush: 'rgba(255, 122, 128, 0.45)',
          vocalSac: null,
          finRim: '#4a3a4e',
        },
        maroon: {
          fur: '#d27783',
          furRgb: [210, 119, 131],
          rim: '#8a4452',
          rimLight: '#e0d3d5',
          eye: '#fffaf0',
          pupil: '#24141d',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#943248',
          light: '#fff9ee',
          accent: '#eeafb2',
          horn: null,
          cheekBlush: 'rgba(244, 138, 150, 0.40)',
          vocalSac: null,
          finRim: '#5a384a',
        },
        midnight: {
          fur: '#524b69',
          furRgb: [82, 75, 105],
          rim: '#2d283d',
          rimLight: '#d2d4df',
          eye: '#fffdf5',
          pupil: '#181422',
          stripe: null,
          earInner: null,
          nose: null,
          mouth: '#a64254',
          light: '#ffffff',
          accent: '#f5a874',
          horn: null,
          cheekBlush: null,
          vocalSac: null,
          finRim: '#262133',
        },
      };
      return presets[coat] ?? presets.coral;
    }
  }
}

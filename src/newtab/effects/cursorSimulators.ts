import type { CursorPetCoat, CursorPetSpecies } from '../../core/types';
import {
  type CatRenderExtras,
  type CatRigPose,
  CatSdfWorkspace,
} from './catCompanionRig';
import { buildTaperedRibbonGeometry, clampNumber } from './cursorStyles';
import { getPetSpeciesSpec } from './petSpecies';

export type Rgb = [number, number, number];

export interface EffectRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  now: number;
  dtMs: number;
  dt: number;
  pointerX: number;
  pointerY: number;
  pointerInside: boolean;
  pointerDown: boolean;
  hoveringInteractive: boolean;
  scale: number;
  alphaFactor: number;
  rgb: Rgb;
  hiRgb: Rgb;
  effectiveTheme: 'light' | 'dark';
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clampNumber(alpha, 0, 1).toFixed(3)})`;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clampNumber(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

export function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerRadius: number,
) {
  const inner = outerRadius * 0.36;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerRadius : inner;
    const angle = (i * Math.PI) / 4;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function complementaryCoolRgb(rgb: Rgb): Rgb {
  // Rotate channel mix gently toward cool cyan/violet without harsh clamping
  return [
    Math.round(rgb[0] * 0.45 + rgb[2] * 0.55),
    Math.round(rgb[1] * 0.65 + rgb[2] * 0.35),
    Math.round(Math.min(255, rgb[2] * 0.55 + 115)),
  ];
}

/* -------------------------------------------------------------------------- */
/* 1. PIXEL TRAIL GRID                                                        */
/* -------------------------------------------------------------------------- */

interface PixelCell {
  gx: number;
  gy: number;
  heat: number;
}

export class PixelTrailEngine {
  private cells = new Map<string, PixelCell>();
  private lastGx: number | null = null;
  private lastGy: number | null = null;

  reset() {
    this.cells.clear();
    this.lastGx = null;
    this.lastGy = null;
  }

  onMove(x: number, y: number, scale: number) {
    const step = Math.max(5, Math.round(9 * scale));
    const gx = Math.floor(x / step);
    const gy = Math.floor(y / step);
    if (this.lastGx === null || this.lastGy === null) {
      this.cells.set(`${gx},${gy}`, { gx, gy, heat: 1 });
      this.lastGx = gx;
      this.lastGy = gy;
      return;
    }

    const dx = Math.abs(gx - this.lastGx);
    const dy = Math.abs(gy - this.lastGy);
    const sx = this.lastGx < gx ? 1 : -1;
    const sy = this.lastGy < gy ? 1 : -1;
    let err = dx - dy;
    let cx = this.lastGx;
    let cy = this.lastGy;
    let guard = 0;

    while (guard < 80) {
      this.cells.set(`${cx},${cy}`, { gx: cx, gy: cy, heat: 1 });
      if (cx === gx && cy === gy) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
      guard += 1;
    }
    this.lastGx = gx;
    this.lastGy = gy;
  }

  render(rc: EffectRenderContext): boolean {
    const step = Math.max(5, Math.round(9 * rc.scale));
    const size = Math.max(3, step - 1);
    const decay = Math.pow(0.92, rc.dt);

    // Subtle localized micro-grid patch right around active pointer
    if (rc.pointerInside) {
      const cgx = Math.floor(rc.pointerX / step);
      const cgy = Math.floor(rc.pointerY / step);
      const patchRadius = 4;
      const gridColor = rc.effectiveTheme === 'light' ? 'rgba(15,23,42,' : 'rgba(255,255,255,';
      for (let ox = -patchRadius; ox <= patchRadius; ox++) {
        for (let oy = -patchRadius; oy <= patchRadius; oy++) {
          const dist = Math.hypot(ox, oy);
          if (dist > patchRadius + 0.4) continue;
          const a = (1 - dist / (patchRadius + 0.5)) * 0.14 * rc.alphaFactor;
          rc.ctx.strokeStyle = `${gridColor}${a.toFixed(3)})`;
          rc.ctx.lineWidth = 1;
          rc.ctx.strokeRect((cgx + ox) * step + 0.5, (cgy + oy) * step + 0.5, size - 1, size - 1);
        }
      }
    }

    for (const [key, cell] of this.cells) {
      const color = cell.heat > 0.65 ? mixRgb(rc.rgb, rc.hiRgb, (cell.heat - 0.65) / 0.35) : rc.rgb;
      rc.ctx.fillStyle = rgba(color, cell.heat * 0.88 * rc.alphaFactor);
      rc.ctx.fillRect(cell.gx * step, cell.gy * step, size, size);
      cell.heat *= decay;
      if (cell.heat < 0.025) {
        this.cells.delete(key);
      }
    }

    return this.cells.size > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 2. TEXT FLAG TICKER                                                        */
/* -------------------------------------------------------------------------- */

interface PathSample {
  x: number;
  y: number;
  time: number;
  dist: number;
}

export class TextFlagEngine {
  private samples: PathSample[] = [];
  private totalDist = 0;

  reset() {
    this.samples.length = 0;
    this.totalDist = 0;
  }

  onMove(x: number, y: number, now: number) {
    const last = this.samples[0];
    if (!last) {
      this.samples.unshift({ x, y, time: now, dist: 0 });
      return;
    }
    const d = Math.hypot(x - last.x, y - last.y);
    if (d < 4) return;
    const steps = Math.min(8, Math.ceil(d / 6));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = last.x + (x - last.x) * t;
      const sy = last.y + (y - last.y) * t;
      const prev = this.samples[0];
      const seg = Math.hypot(sx - prev.x, sy - prev.y);
      this.totalDist += seg;
      this.samples.unshift({ x: sx, y: sy, time: now, dist: this.totalDist });
    }
    if (this.samples.length > 96) {
      this.samples.length = 96;
    }
  }

  render(rc: EffectRenderContext, rawText: string): boolean {
    const holdMs = 1550;
    while (
      this.samples.length > 0 &&
      rc.now - this.samples[this.samples.length - 1].time > holdMs
    ) {
      this.samples.pop();
    }
    if (this.samples.length < 3) return this.samples.length > 0;

    const head = this.samples[0];
    const tail = this.samples[this.samples.length - 1];

    rc.ctx.save();
    // Subtle continuous curved baseline rule
    rc.ctx.beginPath();
    rc.ctx.moveTo(this.samples[0].x, this.samples[0].y);
    for (let i = 1; i < this.samples.length; i++) {
      rc.ctx.lineTo(this.samples[i].x, this.samples[i].y);
    }
    rc.ctx.strokeStyle = rgba(rc.hiRgb, 0.24 * rc.alphaFactor);
    rc.ctx.lineWidth = 1;
    rc.ctx.stroke();

    const label = `${(rawText.trim() || 'czGreeting').toUpperCase()} / `;
    const fontSize = Math.round(clampNumber(12 * rc.scale, 10, 20));
    const charStep = fontSize * 0.72;
    const maxTapeArc = Math.min(340 * rc.scale, Math.max(0, head.dist - tail.dist));
    const glyphCount = Math.floor(maxTapeArc / charStep);
    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [244, 244, 246];

    rc.ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    rc.ctx.textAlign = 'center';
    rc.ctx.textBaseline = 'bottom';

    let idxCursor = 0;
    for (let g = 0; g < glyphCount && g < 44; g++) {
      const targetArc = head.dist - (g * charStep + 14 * rc.scale);
      while (
        idxCursor + 1 < this.samples.length &&
        this.samples[idxCursor + 1].dist > targetArc
      ) {
        idxCursor += 1;
      }
      const p0 = this.samples[idxCursor];
      const p1 = this.samples[Math.min(this.samples.length - 1, idxCursor + 1)];
      if (!p0 || !p1) break;
      const span = Math.max(0.001, p0.dist - p1.dist);
      const frac = clampNumber((p0.dist - targetArc) / span, 0, 1);
      const gx = p0.x + (p1.x - p0.x) * frac;
      const gy = p0.y + (p1.y - p0.y) * frac;

      let angle = Math.atan2(p0.y - p1.y, p0.x - p1.x);
      // Keep characters strictly upright regardless of drag direction
      if (angle > Math.PI * 0.5 || angle < -Math.PI * 0.5) {
        angle += Math.PI;
      }

      const ageFade = clampNumber(1 - (rc.now - p0.time) / holdMs, 0, 1);
      const tailFade = clampNumber(1 - g / Math.max(1, glyphCount), 0, 1);
      const alpha = Math.min(ageFade, 0.35 + tailFade * 0.65) * rc.alphaFactor;
      const ch = label[g % label.length];
      if (ch !== ' ') {
        const glyphColor = g < 3 ? mixRgb(rc.rgb, neutralColor, g / 3) : neutralColor;
        rc.ctx.save();
        rc.ctx.translate(gx, gy);
        rc.ctx.rotate(angle);
        rc.ctx.fillStyle = rgba(glyphColor, alpha);
        rc.ctx.fillText(ch, 0, -4 * rc.scale);
        rc.ctx.restore();
      }
    }

    rc.ctx.restore();
    return this.samples.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 3. DOT CHAIN & DISTANCE RULER                                              */
/* -------------------------------------------------------------------------- */

interface ChainDot {
  x: number;
  y: number;
  time: number;
  nx: number;
  ny: number;
  tickLabel: string | null;
}

export class DotChainEngine {
  private dots: ChainDot[] = [];
  private lastX: number | null = null;
  private lastY: number | null = null;
  private accumDist = 0;
  private totalPx = 0;
  private nextTickPx = 100;

  reset() {
    this.dots.length = 0;
    this.lastX = null;
    this.lastY = null;
    this.accumDist = 0;
    this.totalPx = 0;
    this.nextTickPx = 100;
  }

  onMove(x: number, y: number, now: number, scale: number) {
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const spacing = Math.max(5, 7 * scale);
    const inv = 1 / dist;
    const ux = dx * inv;
    const uy = dy * inv;
    const nx = -uy;
    const ny = ux;

    let walked = 0;
    while (walked + (spacing - this.accumDist) <= dist) {
      walked += spacing - this.accumDist;
      this.accumDist = 0;
      const px = this.lastX + ux * walked;
      const py = this.lastY + uy * walked;
      this.totalPx += spacing;
      let tickLabel: string | null = null;
      if (this.totalPx >= this.nextTickPx) {
        tickLabel = `${Math.round(this.nextTickPx / 100) * 100}`;
        this.nextTickPx += 100;
      }
      this.dots.push({ x: px, y: py, time: now, nx, ny, tickLabel });
      if (this.dots.length > 72) {
        this.dots.shift();
      }
    }
    this.accumDist += dist - walked;
    this.lastX = x;
    this.lastY = y;
  }

  render(rc: EffectRenderContext): boolean {
    const fadeMs = 1200;
    while (this.dots.length > 0 && rc.now - this.dots[0].time > fadeMs) {
      this.dots.shift();
    }

    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [255, 255, 255];
    rc.ctx.save();

    for (const d of this.dots) {
      const life = 1 - (rc.now - d.time) / fadeMs;
      const a = life * rc.alphaFactor;
      if (d.tickLabel) {
        rc.ctx.strokeStyle = rgba(rc.rgb, a * 0.9);
        rc.ctx.lineWidth = 1.3;
        rc.ctx.beginPath();
        rc.ctx.moveTo(d.x - d.nx * 5 * rc.scale, d.y - d.ny * 5 * rc.scale);
        rc.ctx.lineTo(d.x + d.nx * 5 * rc.scale, d.y + d.ny * 5 * rc.scale);
        rc.ctx.stroke();

        rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
        rc.ctx.fillStyle = rgba(neutralColor, a * 0.8);
        rc.ctx.fillText(d.tickLabel, d.x + d.nx * 10 * rc.scale, d.y + d.ny * 10 * rc.scale + 3);
      } else {
        rc.ctx.beginPath();
        rc.ctx.arc(d.x, d.y, 1.7 * rc.scale, 0, Math.PI * 2);
        rc.ctx.fillStyle = rgba(neutralColor, a * 0.88);
        rc.ctx.fill();
      }
    }

    if (rc.pointerInside) {
      // Custom signal tip dot + distance readout
      rc.ctx.beginPath();
      rc.ctx.arc(rc.pointerX, rc.pointerY, 3.8 * rc.scale, 0, Math.PI * 2);
      rc.ctx.fillStyle = rgba(rc.rgb, 0.95 * rc.alphaFactor);
      rc.ctx.fill();

      rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
      rc.ctx.fillStyle = rgba(neutralColor, 0.85 * rc.alphaFactor);
      rc.ctx.fillText(
        `${Math.round(this.totalPx)} px`,
        rc.pointerX + 10 * rc.scale,
        rc.pointerY - 8 * rc.scale,
      );
    }

    rc.ctx.restore();
    return this.dots.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 4. CODE TEXT HEAT MATRIX                                                   */
/* -------------------------------------------------------------------------- */

interface HeatGlyphCell {
  gx: number;
  gy: number;
  heat: number;
  seed: number;
}

const HEAT_DENSE_CHARS = '{}[]?/+*#=&%';
const HEAT_SPARSE_CHARS = '.,:;-`';

export class TextHeatEngine {
  private cells = new Map<string, HeatGlyphCell>();

  reset() {
    this.cells.clear();
  }

  onMove(x: number, y: number, scale: number) {
    const cellPx = Math.round(clampNumber(14 * scale, 11, 22));
    const reach = 96 * scale;
    const radCells = Math.ceil(reach / cellPx);
    const cgx = Math.floor(x / cellPx);
    const cgy = Math.floor(y / cellPx);

    for (let ox = -radCells; ox <= radCells; ox++) {
      for (let oy = -radCells; oy <= radCells; oy++) {
        const gx = cgx + ox;
        const gy = cgy + oy;
        const cx = (gx + 0.5) * cellPx;
        const cy = (gy + 0.5) * cellPx;
        const d = Math.hypot(cx - x, cy - y);
        if (d > reach) continue;
        const gain = Math.pow(1 - d / reach, 1.7);
        const key = `${gx},${gy}`;
        const prev = this.cells.get(key);
        const heat = Math.min(1, Math.max(prev ? prev.heat : 0, gain));
        this.cells.set(key, {
          gx,
          gy,
          heat,
          seed: prev ? prev.seed : Math.abs((gx * 73856093) ^ (gy * 19349663)),
        });
      }
    }
  }

  render(rc: EffectRenderContext): boolean {
    const cellPx = Math.round(clampNumber(14 * rc.scale, 11, 22));
    const decay = Math.pow(0.935, rc.dt);
    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [51, 65, 85] : [186, 194, 208];

    rc.ctx.save();
    rc.ctx.font = `600 ${Math.round(cellPx * 0.85)}px ui-monospace, SFMono-Regular, monospace`;
    rc.ctx.textAlign = 'center';
    rc.ctx.textBaseline = 'middle';

    for (const [key, cell] of this.cells) {
      const ch =
        cell.heat > 0.45
          ? HEAT_DENSE_CHARS[(cell.seed + Math.floor(cell.heat * 7)) % HEAT_DENSE_CHARS.length]
          : HEAT_SPARSE_CHARS[(cell.seed + Math.floor(cell.heat * 5)) % HEAT_SPARSE_CHARS.length];
      const color =
        cell.heat > 0.55
          ? mixRgb(neutralColor, rc.rgb, (cell.heat - 0.55) / 0.45)
          : neutralColor;
      rc.ctx.fillStyle = rgba(color, cell.heat * 0.9 * rc.alphaFactor);
      rc.ctx.fillText(ch, (cell.gx + 0.5) * cellPx, (cell.gy + 0.5) * cellPx);

      cell.heat *= decay;
      if (cell.heat < 0.035) {
        this.cells.delete(key);
      }
    }

    if (rc.pointerInside) {
      const text = `x ${String(Math.round(rc.pointerX)).padStart(4, '0')} y ${String(Math.round(rc.pointerY)).padStart(4, '0')}`;
      rc.ctx.font = `600 10px ui-monospace, SFMono-Regular, monospace`;
      const boxW = rc.ctx.measureText(text).width + 12;
      const bx = rc.pointerX - boxW * 0.5;
      const by = rc.pointerY - 11;
      rc.ctx.fillStyle = rc.effectiveTheme === 'light' ? 'rgba(255,255,255,0.88)' : 'rgba(13,17,26,0.88)';
      rc.ctx.fillRect(bx, by, boxW, 20);
      rc.ctx.strokeStyle = rgba(rc.rgb, 0.75 * rc.alphaFactor);
      rc.ctx.lineWidth = 1;
      rc.ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, 19);
      rc.ctx.fillStyle = rgba(rc.rgb, 0.95 * rc.alphaFactor);
      rc.ctx.fillText(text, rc.pointerX, by + 10.5);
    }

    rc.ctx.restore();
    return this.cells.size > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 5. COMPASS NEEDLE FIELD                                                    */
/* -------------------------------------------------------------------------- */

export class CompassFieldEngine {
  private angles = new Map<string, number>();

  reset() {
    this.angles.clear();
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) {
      return false;
    }

    const gap = Math.round(clampNumber(34 * rc.scale, 24, 52));
    const reach = 210 * rc.scale;
    const outerReach = reach * 1.45;
    const needleLen = 6 * rc.scale;
    const ease = 1 - Math.pow(0.86, rc.dt);

    const minGx = Math.floor((rc.pointerX - outerReach) / gap);
    const maxGx = Math.ceil((rc.pointerX + outerReach) / gap);
    const minGy = Math.floor((rc.pointerY - outerReach) / gap);
    const maxGy = Math.ceil((rc.pointerY + outerReach) / gap);
    const quietColor: Rgb = rc.effectiveTheme === 'light' ? [51, 65, 85] : [203, 213, 225];

    let maxDelta = 0;
    rc.ctx.save();
    rc.ctx.lineCap = 'round';
    rc.ctx.lineWidth = 1.3;

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const cx = gx * gap;
        const cy = gy * gap;
        const dx = rc.pointerX - cx;
        const dy = rc.pointerY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > outerReach || dist < 1) continue;

        const targetAngle = Math.atan2(dy, dx);
        const key = `${gx},${gy}`;
        const prevAngle = this.angles.get(key) ?? targetAngle;
        let diff = targetAngle - prevAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const angle = prevAngle + diff * ease;
        this.angles.set(key, angle);
        maxDelta = Math.max(maxDelta, Math.abs(diff));

        const prox = clampNumber(1 - dist / outerReach, 0, 1);
        const signal = dist < reach * 0.42 ? Math.pow(1 - dist / (reach * 0.42), 1.4) : 0;
        const color = signal > 0 ? mixRgb(quietColor, rc.rgb, signal) : quietColor;
        const alpha = (0.14 + prox * 0.45 + signal * 0.4) * rc.alphaFactor;

        const hx = Math.cos(angle) * needleLen;
        const hy = Math.sin(angle) * needleLen;
        rc.ctx.strokeStyle = rgba(color, alpha);
        rc.ctx.beginPath();
        rc.ctx.moveTo(cx - hx, cy - hy);
        rc.ctx.lineTo(cx + hx, cy + hy);
        rc.ctx.stroke();
      }
    }

    if (this.angles.size > 480) {
      this.angles.clear();
    }

    rc.ctx.restore();
    return maxDelta > 0.015;
  }
}

/* -------------------------------------------------------------------------- */
/* 6. CLICK CALIBRATION BURST                                                 */
/* -------------------------------------------------------------------------- */

export interface ClickBurstItem {
  x: number;
  y: number;
  startTime: number;
  label: string;
}

export function renderClickBursts(bursts: ClickBurstItem[], rc: EffectRenderContext): boolean {
  if (bursts.length === 0) return false;
  const duration = 700;
  const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [255, 255, 255];

  rc.ctx.save();
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    const progress = (rc.now - b.startTime) / duration;
    if (progress >= 1) {
      bursts.splice(i, 1);
      continue;
    }

    const ease = 1 - Math.pow(1 - progress, 3);
    const fade = Math.pow(1 - progress, 1.35) * rc.alphaFactor;
    const maxR = 64 * rc.scale;
    const innerR = (10 + ease * 36) * rc.scale;
    const outerR = Math.min(maxR, innerR + (18 - ease * 10) * rc.scale);

    // 36 calibration measurement ticks
    const tickCount = 36;
    rc.ctx.strokeStyle = rgba(rc.rgb, 0.9 * fade);
    rc.ctx.lineWidth = 1.3;
    rc.ctx.beginPath();
    for (let t = 0; t < tickCount; t++) {
      const a = (t / tickCount) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      rc.ctx.moveTo(b.x + cos * innerR, b.y + sin * innerR);
      rc.ctx.lineTo(b.x + cos * outerR, b.y + sin * outerR);
    }
    rc.ctx.stroke();

    // Thin concentric ring
    rc.ctx.beginPath();
    rc.ctx.arc(b.x, b.y, outerR * 0.85, 0, Math.PI * 2);
    rc.ctx.strokeStyle = rgba(neutralColor, 0.4 * fade);
    rc.ctx.lineWidth = 1;
    rc.ctx.stroke();

    // Fine center + crosshair
    const ch = 6 * rc.scale;
    rc.ctx.beginPath();
    rc.ctx.moveTo(b.x - ch, b.y);
    rc.ctx.lineTo(b.x + ch, b.y);
    rc.ctx.moveTo(b.x, b.y - ch);
    rc.ctx.lineTo(b.x, b.y + ch);
    rc.ctx.strokeStyle = rgba(neutralColor, 0.72 * fade);
    rc.ctx.stroke();

    // Coordinates readout
    rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
    rc.ctx.fillStyle = rgba(neutralColor, 0.82 * fade);
    rc.ctx.fillText(b.label, b.x + outerR * 0.72, b.y - outerR * 0.65);
  }
  rc.ctx.restore();
  return bursts.length > 0;
}

/* -------------------------------------------------------------------------- */
/* 7. LIQUID GLASS LENS (DOM backdrop-filter + Canvas Specular Rim)           */
/* -------------------------------------------------------------------------- */

export class LiquidGlassEngine {
  private lx = -999;
  private ly = -999;
  private vx = 0;
  private vy = 0;

  reset(lensEl: HTMLDivElement | null) {
    this.lx = -999;
    this.ly = -999;
    this.vx = 0;
    this.vy = 0;
    if (lensEl) lensEl.style.opacity = '0';
  }

  render(rc: EffectRenderContext, lensEl: HTMLDivElement | null): boolean {
    if (!rc.pointerInside) {
      if (lensEl) lensEl.style.opacity = '0';
      return false;
    }
    if (this.lx < -500) {
      this.lx = rc.pointerX;
      this.ly = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.78, rc.dt);
    const nx = this.lx + (rc.pointerX - this.lx) * follow;
    const ny = this.ly + (rc.pointerY - this.ly) * follow;
    this.vx = nx - this.lx;
    this.vy = ny - this.ly;
    this.lx = nx;
    this.ly = ny;

    const sizePx = Math.round(clampNumber(108 * rc.scale, 64, 210));
    const half = sizePx * 0.5;
    const speed = Math.hypot(this.vx, this.vy);
    const stretch = Math.min(0.14, speed * 0.004);
    const moveAngle = speed > 0.2 ? Math.atan2(this.vy, this.vx) : 0;

    if (lensEl) {
      lensEl.style.width = `${sizePx}px`;
      lensEl.style.height = `${sizePx}px`;
      lensEl.style.opacity = String(rc.alphaFactor);
      lensEl.style.transform = `translate3d(${(this.lx - half).toFixed(1)}px, ${(this.ly - half).toFixed(1)}px, 0) rotate(${moveAngle.toFixed(3)}rad) scale(${(1 + stretch).toFixed(3)}, ${(1 - stretch * 0.65).toFixed(3)})`;
    }

    // Draw subtle prismatic edge highlight & inner crisp rim on canvas
    rc.ctx.save();
    rc.ctx.translate(this.lx, this.ly);
    rc.ctx.rotate(moveAngle);
    rc.ctx.scale(1 + stretch, 1 - stretch * 0.65);

    const r = half - 1;
    // Chromatic edge rim
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, r, 0, Math.PI * 2);
    rc.ctx.lineWidth = 1.6;
    rc.ctx.strokeStyle = rgba(rc.hiRgb, 0.55 * rc.alphaFactor);
    rc.ctx.stroke();

    rc.ctx.beginPath();
    rc.ctx.arc(-0.8, 0.4, r - 1.2, 0, Math.PI * 2);
    rc.ctx.lineWidth = 1;
    rc.ctx.strokeStyle = rgba(rc.rgb, 0.35 * rc.alphaFactor);
    rc.ctx.stroke();

    // Top specular crescent
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, r * 0.84, -Math.PI * 0.78, -Math.PI * 0.22);
    rc.ctx.lineWidth = 2;
    rc.ctx.lineCap = 'round';
    rc.ctx.strokeStyle = rgba([255, 255, 255], 0.48 * rc.alphaFactor);
    rc.ctx.stroke();

    rc.ctx.restore();
    return Math.abs(rc.pointerX - this.lx) > 0.2 || Math.abs(rc.pointerY - this.ly) > 0.2;
  }
}

/* -------------------------------------------------------------------------- */
/* 8. VELOCITY SQUISH LIQUID CHROME DROP                                      */
/* -------------------------------------------------------------------------- */

export class VelocitySquishEngine {
  private px = -999;
  private py = -999;
  private vx = 0;
  private vy = 0;
  private linkShrink = 1;

  reset() {
    this.px = -999;
    this.py = -999;
    this.vx = 0;
    this.vy = 0;
    this.linkShrink = 1;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.px < -500) {
      this.px = rc.pointerX;
      this.py = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.8, rc.dt);
    const nx = this.px + (rc.pointerX - this.px) * follow;
    const ny = this.py + (rc.pointerY - this.py) * follow;
    const instVx = (nx - this.px) / Math.max(0.25, rc.dt);
    const instVy = (ny - this.py) / Math.max(0.25, rc.dt);
    const velSmooth = 1 - Math.pow(0.7, rc.dt);
    this.vx += (instVx - this.vx) * velSmooth;
    this.vy += (instVy - this.vy) * velSmooth;
    this.px = nx;
    this.py = ny;

    const targetShrink = rc.pointerDown ? 0.65 : rc.hoveringInteractive ? 0.72 : 1;
    this.linkShrink += (targetShrink - this.linkShrink) * (1 - Math.pow(0.75, rc.dt));

    const speed = Math.hypot(this.vx, this.vy);
    const angle = speed > 0.2 ? Math.atan2(this.vy, this.vx) : 0;
    const baseR = 14 * rc.scale * this.linkShrink;
    const stretch = clampNumber(speed * 0.045, 0, 1.35);
    const noseR = baseR * (1 - Math.min(0.22, stretch * 0.14));
    const tailLen = baseR * (1.05 + stretch * 1.45);

    rc.ctx.save();
    rc.ctx.translate(this.px, this.py);
    rc.ctx.rotate(angle);

    // Aerodynamic teardrop profile: blunt rounded nose leading (+X), tapered cone tail (-X)
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, noseR, -Math.PI * 0.5, Math.PI * 0.5, false);
    rc.ctx.bezierCurveTo(-noseR * 0.45, noseR * 0.98, -tailLen * 0.65, noseR * 0.22, -tailLen, 0);
    rc.ctx.bezierCurveTo(-tailLen * 0.65, -noseR * 0.22, -noseR * 0.45, -noseR * 0.98, 0, -noseR);
    rc.ctx.closePath();

    // Soft ambient shadow under droplet
    rc.ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
    rc.ctx.shadowBlur = 10 * rc.scale;
    rc.ctx.shadowOffsetY = 3 * rc.scale;

    // World-oriented liquid chrome environment reflection
    const grad = rc.ctx.createLinearGradient(0, -noseR, 0, noseR);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, '#cbd5e1');
    grad.addColorStop(0.5, '#334155');
    grad.addColorStop(0.68, '#0f172a');
    grad.addColorStop(0.86, `rgb(${rc.hiRgb[0]}, ${rc.hiRgb[1]}, ${rc.hiRgb[2]})`);
    grad.addColorStop(1, '#e2e8f0');

    rc.ctx.globalAlpha = rc.alphaFactor;
    rc.ctx.fillStyle = grad;
    rc.ctx.fill();

    // Rim highlight + specular gleam
    rc.ctx.shadowColor = 'transparent';
    rc.ctx.lineWidth = 1.1;
    rc.ctx.strokeStyle = rgba([255, 255, 255], 0.55);
    rc.ctx.stroke();

    rc.ctx.beginPath();
    rc.ctx.ellipse(noseR * 0.16, -noseR * 0.42, noseR * 0.44, noseR * 0.18, -0.15, 0, Math.PI * 2);
    rc.ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    rc.ctx.fill();

    rc.ctx.restore();
    return speed > 0.08 || Math.abs(rc.pointerX - this.px) > 0.2 || Math.abs(rc.pointerY - this.py) > 0.2;
  }
}

/* -------------------------------------------------------------------------- */
/* 9. LIQUID MERCURY INK STROKE                                               */
/* -------------------------------------------------------------------------- */

export class InkStrokeEngine {
  private nodes: { x: number; y: number }[] = [];

  reset() {
    this.nodes.length = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    const NODE_COUNT = 32;
    if (this.nodes.length !== NODE_COUNT) {
      this.nodes = Array.from({ length: NODE_COUNT }, () => ({ x: rc.pointerX, y: rc.pointerY }));
    }

    const headEase = 1 - Math.pow(0.24, rc.dt);
    this.nodes[0].x += (rc.pointerX - this.nodes[0].x) * headEase;
    this.nodes[0].y += (rc.pointerY - this.nodes[0].y) * headEase;

    const followEase = 1 - Math.pow(0.58, rc.dt);
    let maxSpan = Math.hypot(rc.pointerX - this.nodes[0].x, rc.pointerY - this.nodes[0].y);
    for (let i = 1; i < NODE_COUNT; i++) {
      const prev = this.nodes[i - 1];
      const cur = this.nodes[i];
      cur.x += (prev.x - cur.x) * followEase;
      cur.y += (prev.y - cur.y) * followEase;
      maxSpan = Math.max(maxSpan, Math.hypot(prev.x - cur.x, prev.y - cur.y));
    }

    if (maxSpan < 0.25) return false;

    const headHalf = 10 * rc.scale;
    const bodyGeom = buildTaperedRibbonGeometry(this.nodes, headHalf);
    const grooveGeom = buildTaperedRibbonGeometry(this.nodes, headHalf * 0.44);
    const glintGeom = buildTaperedRibbonGeometry(this.nodes, headHalf * 0.22);
    if (!bodyGeom) return false;

    const fillGeom = (
      geom: { left: { x: number; y: number }[]; right: { x: number; y: number }[] },
      fill: string | CanvasGradient,
    ) => {
      rc.ctx.beginPath();
      rc.ctx.moveTo(geom.left[0].x, geom.left[0].y);
      for (let i = 1; i < geom.left.length; i++) rc.ctx.lineTo(geom.left[i].x, geom.left[i].y);
      for (let i = geom.right.length - 1; i >= 0; i--) rc.ctx.lineTo(geom.right[i].x, geom.right[i].y);
      rc.ctx.closePath();
      rc.ctx.fillStyle = fill;
      rc.ctx.fill();
    };

    const head = this.nodes[0];
    const tail = this.nodes[NODE_COUNT - 1];

    rc.ctx.save();
    rc.ctx.globalCompositeOperation = 'source-over';
    rc.ctx.globalAlpha = rc.alphaFactor;

    const silverGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
    silverGrad.addColorStop(0, '#f1f5f9');
    silverGrad.addColorStop(0.55, '#cbd5e1');
    silverGrad.addColorStop(1, '#64748b');
    fillGeom(bodyGeom, silverGrad);

    if (grooveGeom) {
      const grooveGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
      grooveGrad.addColorStop(0, '#334155');
      grooveGrad.addColorStop(0.7, '#475569');
      grooveGrad.addColorStop(1, 'rgba(51,65,85,0.2)');
      fillGeom(grooveGeom, grooveGrad);
    }

    if (glintGeom) {
      const phase = (rc.now * 0.0018) % 1;
      const gStart = Math.max(0.05, phase - 0.16);
      const gEnd = Math.min(0.95, phase + 0.16);
      const shineGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
      shineGrad.addColorStop(0, 'rgba(255,255,255,0.55)');
      shineGrad.addColorStop(gStart, 'rgba(255,255,255,0.25)');
      shineGrad.addColorStop(phase, '#ffffff');
      shineGrad.addColorStop(gEnd, 'rgba(255,255,255,0.18)');
      shineGrad.addColorStop(1, 'rgba(255,255,255,0)');
      fillGeom(glintGeom, shineGrad);
    }

    rc.ctx.restore();
    return true;
  }
}

/* -------------------------------------------------------------------------- */
/* 10. CURL SMOKE PLUMES                                                      */
/* -------------------------------------------------------------------------- */

interface SmokePlume {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  seed: number;
}

export class SmokeEngine {
  private plumes: SmokePlume[] = [];
  private lastX: number | null = null;
  private lastY: number | null = null;
  private sprite: HTMLCanvasElement | null = null;
  private spriteKey = '';

  reset() {
    this.plumes.length = 0;
    this.lastX = null;
    this.lastY = null;
  }

  private getPlumeSprite(hiRgb: Rgb, coolRgb: Rgb): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = `${hiRgb.join(',')}|${coolRgb.join(',')}`;
    if (this.sprite && this.spriteKey === key) return this.sprite;

    const c = this.sprite ?? document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    let g: CanvasRenderingContext2D | null = null;
    try {
      g = c.getContext('2d');
    } catch {
      g = null;
    }
    if (!g) return null;

    g.clearRect(0, 0, 96, 96);
    const grad = g.createRadialGradient(48, 48, 2, 48, 48, 48);
    grad.addColorStop(0, rgba(hiRgb, 0.34));
    grad.addColorStop(0.42, rgba(coolRgb, 0.16));
    grad.addColorStop(1, rgba(coolRgb, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(48, 48, 48, 0, Math.PI * 2);
    g.fill();

    this.sprite = c;
    this.spriteKey = key;
    return c;
  }

  onMove(x: number, y: number, scale: number) {
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;

    const count = Math.min(5, Math.max(1, Math.floor(dist / 10)));
    for (let i = 0; i < count; i++) {
      if (this.plumes.length >= 96) this.plumes.shift();
      const t = (i + 1) / count;
      this.plumes.push({
        x: this.lastX + dx * t + (Math.random() - 0.5) * 4,
        y: this.lastY + dy * t + (Math.random() - 0.5) * 4,
        vx: dx * 0.45 + (Math.random() - 0.5) * 16,
        vy: dy * 0.45 - 12 - Math.random() * 14,
        radius: (12 + Math.random() * 11) * scale,
        life: 0,
        maxLife: 1900 + Math.random() * 1100,
        seed: Math.random() * 100,
      });
    }
    this.lastX = x;
    this.lastY = y;
  }

  render(rc: EffectRenderContext): boolean {
    if (this.plumes.length === 0) return false;
    const warmCore = mixRgb(rc.hiRgb, [246, 226, 196], 0.4);
    const coolMist: Rgb = rc.effectiveTheme === 'light' ? [100, 116, 139] : [180, 184, 191];
    const sprite = this.getPlumeSprite(warmCore, coolMist);

    rc.ctx.save();
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const p = this.plumes[i];
      p.life += rc.dtMs;
      if (p.life >= p.maxLife) {
        this.plumes.splice(i, 1);
        continue;
      }

      const sec = rc.dtMs / 1000;
      const progress = p.life / p.maxLife;
      // Analytical curl swirl displacement
      const curlX = Math.sin(p.y * 0.018 + p.seed + rc.now * 0.0014) * 28;
      const curlY = Math.cos(p.x * 0.018 + p.seed - rc.now * 0.0011) * 14 - 22;
      p.vx = p.vx * Math.pow(0.95, rc.dt) + curlX * sec;
      p.vy = p.vy * Math.pow(0.96, rc.dt) + curlY * sec;
      p.x += p.vx * sec;
      p.y += p.vy * sec;
      p.radius += 14 * rc.scale * sec;

      const alpha = Math.sin((1 - progress) * Math.PI) * 0.85 * rc.alphaFactor;
      if (sprite && typeof rc.ctx.drawImage === 'function') {
        rc.ctx.globalAlpha = clampNumber(alpha, 0, 1);
        const d = p.radius * 2;
        rc.ctx.drawImage(sprite, p.x - p.radius, p.y - p.radius, d, d);
      } else {
        rc.ctx.beginPath();
        rc.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        rc.ctx.fillStyle = rgba(warmCore, alpha * 0.35);
        rc.ctx.fill();
      }
    }
    rc.ctx.restore();
    return this.plumes.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 11. GHOST ARROWS                                                           */
/* -------------------------------------------------------------------------- */

interface GhostSample {
  x: number;
  y: number;
  time: number;
}

function drawVectorArrowShape(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 24;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 15.5 * s, y + 12.2 * s);
  ctx.lineTo(x + 8.6 * s, y + 12.8 * s);
  ctx.lineTo(x + 12.2 * s, y + 20.6 * s);
  ctx.lineTo(x + 9.4 * s, y + 21.9 * s);
  ctx.lineTo(x + 5.7 * s, y + 14.0 * s);
  ctx.lineTo(x + 0.5 * s, y + 17.8 * s);
  ctx.closePath();
}

export class GhostArrowsEngine {
  private hx = -999;
  private hy = -999;
  private ghosts: GhostSample[] = [];
  private lastSampleTime = 0;

  reset() {
    this.hx = -999;
    this.hy = -999;
    this.ghosts.length = 0;
    this.lastSampleTime = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.hx < -500) {
      this.hx = rc.pointerX;
      this.hy = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.5, rc.dt);
    this.hx += (rc.pointerX - this.hx) * follow;
    this.hy += (rc.pointerY - this.hy) * follow;

    if (rc.now - this.lastSampleTime >= 44) {
      this.ghosts.unshift({ x: this.hx, y: this.hy, time: rc.now });
      if (this.ghosts.length > 7) this.ghosts.length = 7;
      this.lastSampleTime = rc.now;
    }

    const exposureLife = 360;
    while (this.ghosts.length > 1 && rc.now - this.ghosts[this.ghosts.length - 1].time > exposureLife) {
      this.ghosts.pop();
    }

    const arrowSize = 24 * rc.scale;
    const silver: Rgb = rc.effectiveTheme === 'light' ? [30, 41, 59] : [241, 242, 244];

    rc.ctx.save();
    // Connecting faint filament streak across ghosts
    if (this.ghosts.length >= 2) {
      rc.ctx.beginPath();
      rc.ctx.moveTo(this.hx + 4 * rc.scale, this.hy + 6 * rc.scale);
      for (const g of this.ghosts) {
        rc.ctx.lineTo(g.x + 4 * rc.scale, g.y + 6 * rc.scale);
      }
      const tail = this.ghosts[this.ghosts.length - 1];
      const grad = rc.ctx.createLinearGradient(this.hx, this.hy, tail.x, tail.y);
      grad.addColorStop(0, rgba(silver, 0.35 * rc.alphaFactor));
      grad.addColorStop(1, rgba(rc.rgb, 0));
      rc.ctx.strokeStyle = grad;
      rc.ctx.lineWidth = 1.6 * rc.scale;
      rc.ctx.stroke();
    }

    // Older ghost arrows warmed toward accent color & progressively translucent
    for (let i = this.ghosts.length - 1; i >= 1; i--) {
      const g = this.ghosts[i];
      const t = i / this.ghosts.length;
      const age = clampNumber(1 - (rc.now - g.time) / exposureLife, 0, 1);
      const color = mixRgb(silver, rc.rgb, 0.25 + t * 0.75);
      rc.ctx.save();
      rc.ctx.shadowColor = rgba(rc.rgb, 0.45 * age * rc.alphaFactor);
      rc.ctx.shadowBlur = (2 + i * 1.4) * rc.scale;
      drawVectorArrowShape(rc.ctx, g.x, g.y, arrowSize);
      rc.ctx.fillStyle = rgba(color, (1 - t) * 0.5 * age * rc.alphaFactor);
      rc.ctx.fill();
      rc.ctx.restore();
    }

    // Crisp lead arrow
    drawVectorArrowShape(rc.ctx, this.hx, this.hy, arrowSize);
    rc.ctx.fillStyle = rgba(silver, 0.96 * rc.alphaFactor);
    rc.ctx.fill();
    rc.ctx.lineWidth = 1.1;
    rc.ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.75)';
    rc.ctx.stroke();

    rc.ctx.restore();
    return (
      this.ghosts.length > 1 ||
      Math.hypot(rc.pointerX - this.hx, rc.pointerY - this.hy) > 0.25
    );
  }
}

/* -------------------------------------------------------------------------- */
/* 12. ORIGAMI PAPER PLANE (BANKING GLIDER)                                   */
/* -------------------------------------------------------------------------- */

export class PaperPlaneEngine {
  private px = -999;
  private py = -999;
  private heading = -0.35;
  private bank = 0;

  reset() {
    this.px = -999;
    this.py = -999;
    this.heading = -0.35;
    this.bank = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.px < -500) {
      this.px = rc.pointerX - 24;
      this.py = rc.pointerY + 18;
    }

    const wandOffset = 6 * rc.scale;
    const tx = rc.pointerX + Math.cos(rc.now * 0.0022) * wandOffset;
    const ty = rc.pointerY + Math.sin(rc.now * 0.0031) * wandOffset;
    const dx = tx - this.px;
    const dy = ty - this.py;
    const dist = Math.hypot(dx, dy);

    const follow = 1 - Math.pow(0.91, rc.dt);
    this.px += dx * follow;
    this.py += dy * follow;

    if (dist > 4) {
      const desired = Math.atan2(dy, dx);
      let diff = desired - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turn = diff * (1 - Math.pow(0.84, rc.dt));
      this.heading += turn;
      this.bank += (clampNumber(turn * 9, -1.25, 1.25) - this.bank) * (1 - Math.pow(0.82, rc.dt));
    } else {
      this.bank *= Math.pow(0.88, rc.dt);
    }

    const s = 18 * rc.scale;
    const rollScale = Math.max(0.18, Math.abs(Math.cos(this.bank)));
    const wingTopColor = rc.rgb;
    const foldColor = mixRgb(rc.hiRgb, [244, 234, 216], 0.5);
    const darkShadowColor = mixRgb(rc.rgb, [30, 41, 59], 0.45);

    rc.ctx.save();
    rc.ctx.translate(this.px, this.py);
    rc.ctx.rotate(this.heading);
    rc.ctx.scale(1, rollScale);
    rc.ctx.globalAlpha = rc.alphaFactor;

    // Upper left wing
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, -s * 0.72);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(wingTopColor, 0.95);
    rc.ctx.fill();

    // Lower right wing
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, s * 0.72);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(mixRgb(wingTopColor, foldColor, 0.25), 0.95);
    rc.ctx.fill();

    // Center cream origami crease
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.lineTo(-s * 0.65, s * 0.26);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(foldColor, 0.96);
    rc.ctx.fill();

    // Crisp outline
    rc.ctx.strokeStyle = rgba(darkShadowColor, 0.85);
    rc.ctx.lineWidth = 1.15;
    rc.ctx.lineJoin = 'round';
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, -s * 0.72);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.lineTo(-s * 0.65, s * 0.26);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.lineTo(-s * 0.9, s * 0.72);
    rc.ctx.closePath();
    rc.ctx.stroke();

    rc.ctx.restore();
    return dist > 2.5 || Math.abs(this.bank) > 0.02;
  }
}

/* -------------------------------------------------------------------------- */
/* 13. INK FLUID VORTICES (2D EULERIAN FLUID SOLVER)                          */
/* -------------------------------------------------------------------------- */

/**
 * Computes an isotropic (square-cell) simulation grid so offscreen fluid/wave
 * effects never stretch or squash into ellipses when the browser resizes or shrinks.
 */
function computeSquareGridGeometry(
  width: number,
  height: number,
  targetCells: number,
  minCellPx: number,
  maxCellPx: number,
  minCols: number,
  minRows: number,
  maxDim: number,
): { cols: number; rows: number; cellPx: number } {
  const safeW = Math.max(64, Number.isFinite(width) ? width : 1280);
  const safeH = Math.max(64, Number.isFinite(height) ? height : 720);
  const area = safeW * safeH;
  const cellPx = clampNumber(Math.sqrt(area / targetCells), minCellPx, maxCellPx);
  let cols = Math.max(minCols, Math.round(safeW / cellPx));
  let rows = Math.max(minRows, Math.round(safeH / cellPx));
  if (cols > maxDim || rows > maxDim) {
    const downScale = maxDim / Math.max(cols, rows);
    cols = Math.max(minCols, Math.round(cols * downScale));
    rows = Math.max(minRows, Math.round(rows * downScale));
  }
  const effectiveCellPx = (safeW / cols + safeH / rows) * 0.5;
  return { cols, rows, cellPx: effectiveCellPx };
}

function resampleGridBilinear(
  src: Float32Array,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
): Float32Array<ArrayBuffer> {
  const dst = new Float32Array(newW * newH);
  if (oldW < 2 || oldH < 2 || newW < 2 || newH < 2) return dst;
  for (let y = 0; y < newH; y++) {
    const sy = (y / (newH - 1)) * (oldH - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(oldH - 1, y0 + 1);
    const ty = sy - y0;
    for (let x = 0; x < newW; x++) {
      const sx = (x / (newW - 1)) * (oldW - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(oldW - 1, x0 + 1);
      const tx = sx - x0;
      const i00 = y0 * oldW + x0;
      const i10 = y0 * oldW + x1;
      const i01 = y1 * oldW + x0;
      const i11 = y1 * oldW + x1;
      const top = src[i00] * (1 - tx) + src[i10] * tx;
      const bot = src[i01] * (1 - tx) + src[i11] * tx;
      dst[y * newW + x] = top * (1 - ty) + bot * ty;
    }
  }
  return dst;
}

export class InkFluidEngine {
  private cols = 88;
  private rows = 52;
  private n = 88 * 52;
  private cellPx = 20;
  private u = new Float32Array(this.n);
  private v = new Float32Array(this.n);
  private uPrev = new Float32Array(this.n);
  private vPrev = new Float32Array(this.n);
  private p = new Float32Array(this.n);
  private div = new Float32Array(this.n);
  private curl = new Float32Array(this.n);
  private dye = new Float32Array(this.n);
  private dyePrev = new Float32Array(this.n);
  private dyeHue = new Float32Array(this.n);
  private offCanvas: HTMLCanvasElement | null = null;
  private offCtx: CanvasRenderingContext2D | null = null;
  private imgData: ImageData | null = null;
  private lastX: number | null = null;
  private lastY: number | null = null;
  private hasEnergy = false;

  reset() {
    this.u.fill(0);
    this.v.fill(0);
    this.dye.fill(0);
    this.dyeHue.fill(0);
    this.lastX = null;
    this.lastY = null;
    this.hasEnergy = false;
  }

  private syncGrid(width: number, height: number) {
    const geom = computeSquareGridGeometry(width, height, 4600, 9, 24, 20, 16, 140);
    this.cellPx = geom.cellPx;
    if (geom.cols === this.cols && geom.rows === this.rows) return;

    const oldW = this.cols;
    const oldH = this.rows;
    const nextW = geom.cols;
    const nextH = geom.rows;
    const nextN = nextW * nextH;

    if (this.hasEnergy) {
      this.u = resampleGridBilinear(this.u, oldW, oldH, nextW, nextH);
      this.v = resampleGridBilinear(this.v, oldW, oldH, nextW, nextH);
      this.dye = resampleGridBilinear(this.dye, oldW, oldH, nextW, nextH);
      this.dyeHue = resampleGridBilinear(this.dyeHue, oldW, oldH, nextW, nextH);
    } else {
      this.u = new Float32Array(nextN);
      this.v = new Float32Array(nextN);
      this.dye = new Float32Array(nextN);
      this.dyeHue = new Float32Array(nextN);
    }
    this.uPrev = new Float32Array(nextN);
    this.vPrev = new Float32Array(nextN);
    this.p = new Float32Array(nextN);
    this.div = new Float32Array(nextN);
    this.curl = new Float32Array(nextN);
    this.dyePrev = new Float32Array(nextN);
    this.cols = nextW;
    this.rows = nextH;
    this.n = nextN;

    if (this.offCanvas) {
      this.offCanvas.width = nextW;
      this.offCanvas.height = nextH;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(nextW, nextH);
      }
    }
  }

  private ensureSurface(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.offCanvas) {
      this.offCanvas = document.createElement('canvas');
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      try {
        this.offCtx = this.offCanvas.getContext('2d');
      } catch {
        this.offCtx = null;
      }
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    } else if (this.offCanvas.width !== this.cols || this.offCanvas.height !== this.rows) {
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    }
    return this.offCtx;
  }

  onMove(x: number, y: number, width: number, height: number, now: number, scale: number) {
    if (width <= 0 || height <= 0) return;
    this.syncGrid(width, height);
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    this.lastX = x;
    this.lastY = y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const gx = Math.floor((x / width) * (this.cols - 2)) + 1;
    const gy = Math.floor((y / height) * (this.rows - 2)) + 1;
    const rad = Math.max(1, Math.round((46 * scale) / Math.max(8, this.cellPx)));
    const cellSpeedGain = clampNumber(20 / Math.max(8, this.cellPx), 0.75, 1.5);
    const force = clampNumber(dist * 0.28 * cellSpeedGain, 0.5, 16);
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;
    const hueMix = 0.5 + 0.5 * Math.sin(now * 0.0018);

    for (let oy = -rad; oy <= rad; oy++) {
      const py = gy + oy;
      if (py <= 0 || py >= this.rows - 1) continue;
      for (let ox = -rad; ox <= rad; ox++) {
        const px = gx + ox;
        if (px <= 0 || px >= this.cols - 1) continue;
        const d2 = ox * ox + oy * oy;
        const falloff = Math.exp(-d2 / Math.max(0.8, rad * rad * 0.55));
        const idx = py * this.cols + px;
        this.u[idx] += fx * falloff;
        this.v[idx] += fy * falloff;
        this.dye[idx] = Math.min(1.6, this.dye[idx] + falloff * 0.92);
        this.dyeHue[idx] = hueMix;
      }
    }
    this.hasEnergy = true;
  }

  private advect(field: Float32Array, prev: Float32Array, u: Float32Array, v: Float32Array, dtStep: number, damp: number) {
    const w = this.cols;
    const h = this.rows;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const sx = clampNumber(x - dtStep * u[i], 0.5, w - 1.5);
        const sy = clampNumber(y - dtStep * v[i], 0.5, h - 1.5);
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const tx = sx - x0;
        const ty = sy - y0;
        const i00 = y0 * w + x0;
        const i10 = i00 + 1;
        const i01 = i00 + w;
        const i11 = i01 + 1;
        const a = prev[i00] * (1 - tx) + prev[i10] * tx;
        const b = prev[i01] * (1 - tx) + prev[i11] * tx;
        field[i] = (a * (1 - ty) + b * ty) * damp;
      }
    }
  }

  render(rc: EffectRenderContext): boolean {
    if (!this.hasEnergy) return false;
    this.syncGrid(rc.width, rc.height);
    const w = this.cols;
    const h = this.rows;
    const dtStep = clampNumber(rc.dt * 0.65, 0.25, 1.3);

    // Vorticity confinement ("Swirl" curl eddies)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.curl[i] = (this.v[i + 1] - this.v[i - 1] - (this.u[i + w] - this.u[i - w])) * 0.5;
      }
    }
    const swirlStrength = 0.28 * dtStep;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const dx = Math.abs(this.curl[i + 1]) - Math.abs(this.curl[i - 1]);
        const dy = Math.abs(this.curl[i + w]) - Math.abs(this.curl[i - w]);
        const len = Math.hypot(dx, dy) + 1e-5;
        this.u[i] += (dy / len) * this.curl[i] * swirlStrength;
        this.v[i] -= (dx / len) * this.curl[i] * swirlStrength;
      }
    }

    // Divergence & Poisson pressure solve
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.div[i] = -0.5 * (this.u[i + 1] - this.u[i - 1] + this.v[i + w] - this.v[i - w]);
        this.p[i] = 0;
      }
    }
    for (let iter = 0; iter < 5; iter++) {
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          this.p[i] = (this.div[i] + this.p[i - 1] + this.p[i + 1] + this.p[i - w] + this.p[i + w]) * 0.25;
        }
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.u[i] -= 0.5 * (this.p[i + 1] - this.p[i - 1]);
        this.v[i] -= 0.5 * (this.p[i + w] - this.p[i - w]);
      }
    }

    this.uPrev.set(this.u);
    this.vPrev.set(this.v);
    this.advect(this.u, this.uPrev, this.uPrev, this.vPrev, dtStep, 0.97);
    this.advect(this.v, this.vPrev, this.uPrev, this.vPrev, dtStep, 0.97);

    this.dyePrev.set(this.dye);
    this.advect(this.dye, this.dyePrev, this.u, this.v, dtStep, Math.pow(0.972, rc.dt));

    let peakDye = 0;
    const altColor = complementaryCoolRgb(rc.rgb);
    const offCtx = this.ensureSurface();

    if (offCtx && this.offCanvas && this.imgData) {
      const data = this.imgData.data;
      for (let i = 0; i < this.n; i++) {
        const val = clampNumber(this.dye[i], 0, 1);
        if (val > peakDye) peakDye = val;
        const mix = this.dyeHue[i];
        const base = mixRgb(rc.rgb, altColor, mix);
        const lit = val > 0.65 ? mixRgb(base, rc.hiRgb, (val - 0.65) / 0.35) : base;
        const off = i * 4;
        data[off] = lit[0];
        data[off + 1] = lit[1];
        data[off + 2] = lit[2];
        data[off + 3] = Math.round(val * 225 * rc.alphaFactor);
      }
      offCtx.putImageData(this.imgData, 0, 0);
      rc.ctx.save();
      rc.ctx.imageSmoothingEnabled = true;
      if (typeof rc.ctx.drawImage === 'function') {
        rc.ctx.drawImage(this.offCanvas, 0, 0, rc.width, rc.height);
      }
      rc.ctx.restore();
    } else {
      peakDye = 0;
    }

    this.hasEnergy = peakDye > 0.015;
    if (!this.hasEnergy) this.reset();
    return this.hasEnergy;
  }
}

/* -------------------------------------------------------------------------- */
/* 14. WATER SHOCKWAVE CAUSTICS (2D WAVE HEIGHTFIELD)                         */
/* -------------------------------------------------------------------------- */

export class ShockwaveEngine {
  private cols = 152;
  private rows = 92;
  private n = 152 * 92;
  private cellPx = 12;
  private prev = new Float32Array(this.n);
  private curr = new Float32Array(this.n);
  private next = new Float32Array(this.n);
  private offCanvas: HTMLCanvasElement | null = null;
  private offCtx: CanvasRenderingContext2D | null = null;
  private imgData: ImageData | null = null;
  private hasEnergy = false;

  reset() {
    this.prev.fill(0);
    this.curr.fill(0);
    this.next.fill(0);
    this.hasEnergy = false;
  }

  private syncGrid(width: number, height: number) {
    const geom = computeSquareGridGeometry(width, height, 14000, 6, 15, 28, 22, 220);
    this.cellPx = geom.cellPx;
    if (geom.cols === this.cols && geom.rows === this.rows) return;

    const oldW = this.cols;
    const oldH = this.rows;
    const nextW = geom.cols;
    const nextH = geom.rows;
    const nextN = nextW * nextH;

    if (this.hasEnergy) {
      this.prev = resampleGridBilinear(this.prev, oldW, oldH, nextW, nextH);
      this.curr = resampleGridBilinear(this.curr, oldW, oldH, nextW, nextH);
    } else {
      this.prev = new Float32Array(nextN);
      this.curr = new Float32Array(nextN);
    }
    this.next = new Float32Array(nextN);
    this.cols = nextW;
    this.rows = nextH;
    this.n = nextN;

    if (this.offCanvas) {
      this.offCanvas.width = nextW;
      this.offCanvas.height = nextH;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(nextW, nextH);
      }
    }
  }

  private ensureSurface(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.offCanvas) {
      this.offCanvas = document.createElement('canvas');
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      try {
        this.offCtx = this.offCanvas.getContext('2d');
      } catch {
        this.offCtx = null;
      }
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    } else if (this.offCanvas.width !== this.cols || this.offCanvas.height !== this.rows) {
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    }
    return this.offCtx;
  }

  impulse(x: number, y: number, width: number, height: number, strength: number, scale: number) {
    if (width <= 0 || height <= 0) return;
    this.syncGrid(width, height);
    const gx = Math.floor((x / width) * (this.cols - 2)) + 1;
    const gy = Math.floor((y / height) * (this.rows - 2)) + 1;
    const rad = Math.max(2, Math.round((31 * scale) / Math.max(5, this.cellPx)));

    for (let oy = -rad; oy <= rad; oy++) {
      const py = gy + oy;
      if (py <= 1 || py >= this.rows - 2) continue;
      for (let ox = -rad; ox <= rad; ox++) {
        const px = gx + ox;
        if (px <= 1 || px >= this.cols - 2) continue;
        const d = Math.hypot(ox, oy);
        if (d > rad) continue;
        const factor = Math.cos((d / rad) * Math.PI * 0.5);
        this.curr[py * this.cols + px] += strength * factor;
      }
    }
    this.hasEnergy = true;
  }

  render(rc: EffectRenderContext): boolean {
    this.syncGrid(rc.width, rc.height);
    if (rc.pointerInside && rc.pointerDown) {
      this.impulse(rc.pointerX, rc.pointerY, rc.width, rc.height, 0.25 * rc.dt, rc.scale);
    }
    if (!this.hasEnergy) return false;

    const w = this.cols;
    const h = this.rows;
    const damp = 0.968;
    let peak = 0;

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const val =
          ((this.curr[i - 1] + this.curr[i + 1] + this.curr[i - w] + this.curr[i + w]) * 0.5 -
            this.prev[i]) *
          damp;
        const clamped = clampNumber(val, -2.5, 2.5);
        this.next[i] = clamped;
        const absV = Math.abs(clamped);
        if (absV > peak) peak = absV;
      }
    }

    const tmp = this.prev;
    this.prev = this.curr;
    this.curr = this.next;
    this.next = tmp;

    const causticTint = mixRgb(rc.hiRgb, [143, 194, 255], 0.45);
    const offCtx = this.ensureSurface();

    if (offCtx && this.offCanvas && this.imgData) {
      const data = this.imgData.data;
      data.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const dx = this.curr[i + 1] - this.curr[i - 1];
          const dy = this.curr[i + w] - this.curr[i - w];
          // Top directional 90-deg specular lighting + crest highlight
          const crest = clampNumber(-dy * 1.45 + Math.abs(dx) * 0.55 + this.curr[i] * 0.45, 0, 1);
          if (crest < 0.03) continue;
          const lit = crest > 0.55 ? mixRgb(causticTint, [255, 255, 255], (crest - 0.55) / 0.45) : causticTint;
          const off = i * 4;
          data[off] = lit[0];
          data[off + 1] = lit[1];
          data[off + 2] = lit[2];
          data[off + 3] = Math.round(crest * 220 * rc.alphaFactor);
        }
      }
      offCtx.putImageData(this.imgData, 0, 0);
      rc.ctx.save();
      rc.ctx.imageSmoothingEnabled = true;
      if (typeof rc.ctx.drawImage === 'function') {
        rc.ctx.drawImage(this.offCanvas, 0, 0, rc.width, rc.height);
      }
      rc.ctx.restore();
    }

    this.hasEnergy = peak > 0.008;
    if (!this.hasEnergy) this.reset();
    return this.hasEnergy;
  }
}

/* -------------------------------------------------------------------------- */
/* 15. INTERACTIVE CAT COMPANION (2.5D SDF FLUID + TWO-BONE IK RIG)           */
/* -------------------------------------------------------------------------- */

interface CatFloatFx {
  kind: 'z' | 'heart' | 'spark' | 'bubble' | 'dust' | 'note' | 'bang' | 'ripple' | 'droplet';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

const CAT_ELEV_RAD = (22 * Math.PI) / 180;
const CAT_SIN_EL = Math.sin(CAT_ELEV_RAD);
const CAT_DEG = Math.PI / 180;
const CAT_TAU = Math.PI * 2;

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= CAT_TAU;
  while (r < -Math.PI) r += CAT_TAU;
  return r;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = clampNumber((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function pulseBump(x: number, center: number, width: number): number {
  const d = Math.abs(x - center) / Math.max(1e-5, width);
  return d >= 1 ? 0 : (1 + Math.cos(d * Math.PI)) * 0.5;
}

function makeDefaultCatPose(): CatRigPose {
  return {
    root: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, pivotY: 0, squash: 1 },
    pelvis: { x: 0, y: 28, z: -16.5, roll: 0 },
    chest: { x: 0, y: 29.5, z: 14, roll: 0 },
    head: { x: 0, y: 53, z: 23, yaw: 0, pitch: 0, roll: 0 },
    earL: { pitch: 0, splay: 0 },
    earR: { pitch: 0, splay: 0 },
    legFL: { x: 8.6, y: 0, z: 17, curl: 0 },
    legFR: { x: -8.6, y: 0, z: 17, curl: 0 },
    legBL: { x: 8.6, y: 0, z: -17, curl: 0 },
    legBR: { x: -8.6, y: 0, z: -17, curl: 0 },
    tail: {
      lift: 50 * CAT_DEG,
      side: 0,
      curlUp: 55 * CAT_DEG,
      curlSide: 0,
      wave: 0,
      phase: 0,
      ground: 1,
    },
    eyes: { open: 1, lookX: 0, lookY: 0, happy: 0, dizzy: 0, phase: 0 },
    mouth: { open: 0 },
    shadow: { alpha: 1, scale: 1 },
  };
}

function makeDefaultPoseForSpecies(speciesId: CursorPetSpecies): CatRigPose {
  const p = makeDefaultCatPose();
  if (speciesId === 'cat') return p;
  if (speciesId === 'shiba') {
    p.tail.lift = 74 * CAT_DEG;
    p.tail.curlUp = 114 * CAT_DEG;
    p.tail.side = 5 * CAT_DEG;
    p.tail.curlSide = 6 * CAT_DEG;
    p.tail.ground = 0;
    p.head.y = 53.5;
    return p;
  }
  if (speciesId === 'wolf') {
    p.pelvis.y = 33.2;
    p.chest.y = 35.5;
    p.head.y = 58.2;
    p.tail.lift = -22 * CAT_DEG;
    p.tail.curlUp = 28 * CAT_DEG;
    p.tail.side = 8 * CAT_DEG;
    return p;
  }
  if (speciesId === 'goat') {
    p.pelvis.y = 32.0;
    p.chest.y = 33.1;
    p.head.y = 55.6;
    p.tail.lift = 58 * CAT_DEG;
    p.tail.curlUp = 18 * CAT_DEG;
    p.tail.ground = 0;
    return p;
  }
  if (speciesId === 'sheep') {
    p.tail.lift = -14 * CAT_DEG;
    p.tail.curlUp = -12 * CAT_DEG;
    p.tail.ground = 0;
    return p;
  }
  if (speciesId === 'cow') {
    p.pelvis.y = 29;
    p.chest.y = 30.5;
    p.head.y = 53.5;
    p.tail.lift = -56 * CAT_DEG;
    p.tail.curlUp = -14 * CAT_DEG;
    p.tail.side = 6 * CAT_DEG;
    return p;
  }
  if (speciesId === 'frog') {
    p.pelvis = { x: 0, y: 17.5, z: -12, roll: 0 };
    p.chest = { x: 0, y: 21.5, z: 8.5, roll: 0 };
    p.head = { x: 0, y: 31.0, z: 16.5, yaw: 0, pitch: -4 * CAT_DEG, roll: 0 };
    p.legFL = { x: 11.8, y: 0, z: 16.5, curl: 0 };
    p.legFR = { x: -11.8, y: 0, z: 16.5, curl: 0 };
    p.legBL = { x: 15.5, y: 0, z: -9.5, curl: 0.1 };
    p.legBR = { x: -15.5, y: 0, z: -9.5, curl: 0.1 };
    p.tail = { lift: 0, side: 0, curlUp: 0, curlSide: 0, wave: 0, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'clownfish') {
    p.pelvis = { x: 0, y: 20, z: -18, roll: 0 };
    p.chest = { x: 0, y: 20, z: 10, roll: 0 };
    p.head = { x: 0, y: 21, z: 22, yaw: 0, pitch: 0, roll: 0 };
    p.tail = { lift: 0, side: 0, curlUp: 0, curlSide: 0, wave: 0.25, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'horse') {
    p.pelvis = { x: 0, y: 37.6, z: -18.5, roll: 0 };
    p.chest = { x: 0, y: 39.2, z: 14.5, roll: 0 };
    p.head = { x: 0, y: 65.2, z: 24.5, yaw: 0, pitch: 0.14, roll: 0 };
    p.legFL = { x: 8.6, y: 0, z: 14.5, curl: 0 };
    p.legFR = { x: -8.6, y: 0, z: 14.5, curl: 0 };
    p.legBL = { x: 9.2, y: 0, z: -19.5, curl: 0 };
    p.legBR = { x: -9.2, y: 0, z: -19.5, curl: 0 };
    p.tail = { lift: -64 * CAT_DEG, side: 10 * CAT_DEG, curlUp: -16 * CAT_DEG, curlSide: 0, wave: 0.08, phase: 0, ground: 0.25 };
    return p;
  }
  if (speciesId === 'rabbit') {
    p.pelvis = { x: 0, y: 22.0, z: -12.5, roll: 0 };
    p.chest = { x: 0, y: 24.0, z: 11.5, roll: 0 };
    p.head = { x: 0, y: 42.5, z: 18.5, yaw: 0, pitch: 0, roll: 0 };
    p.earL = { pitch: -0.04, splay: 0.14 };
    p.earR = { pitch: -0.04, splay: 0.14 };
    p.legFL = { x: 7.4, y: 0, z: 13.5, curl: 0 };
    p.legFR = { x: -7.4, y: 0, z: 13.5, curl: 0 };
    p.legBL = { x: 10.6, y: 0, z: -4.5, curl: 0 };
    p.legBR = { x: -10.6, y: 0, z: -4.5, curl: 0 };
    p.tail = { lift: 32 * CAT_DEG, side: 14 * CAT_DEG, curlUp: 16 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'gecko') {
    p.pelvis = { x: 0, y: 13.0, z: -14.5, roll: 0 };
    p.chest = { x: 0, y: 14.0, z: 11.0, roll: 0 };
    p.head = { x: 0, y: 24.5, z: 22.0, yaw: 0, pitch: 0.04, roll: 0 };
    p.legFL = { x: 17.5, y: 0, z: 14.5, curl: 0 };
    p.legFR = { x: -17.5, y: 0, z: 14.5, curl: 0 };
    p.legBL = { x: 17.5, y: 0, z: -14.5, curl: 0 };
    p.legBR = { x: -17.5, y: 0, z: -14.5, curl: 0 };
    p.tail = { lift: 6 * CAT_DEG, side: 22 * CAT_DEG, curlUp: 14 * CAT_DEG, curlSide: 0, wave: 0.18, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'panda') {
    p.pelvis = { x: 0, y: 26.5, z: -14.0, roll: 0 };
    p.chest = { x: 0, y: 29.0, z: 13.5, roll: 0 };
    p.head = { x: 0, y: 49.0, z: 21.5, yaw: 0, pitch: 0, roll: 0 };
    p.legFL = { x: 11.5, y: 0, z: 14.5, curl: 0 };
    p.legFR = { x: -11.5, y: 0, z: 14.5, curl: 0 };
    p.legBL = { x: 12.2, y: 0, z: -11.0, curl: 0 };
    p.legBR = { x: -12.2, y: 0, z: -11.0, curl: 0 };
    p.tail = { lift: -10 * CAT_DEG, side: 0, curlUp: 5 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'capybara') {
    p.pelvis = { x: 0, y: 25.5, z: -14.5, roll: 0 };
    p.chest = { x: 0, y: 27.5, z: 14.0, roll: 0 };
    p.head = { x: 0, y: 44.5, z: 21.5, yaw: 0, pitch: 0.02, roll: 0 };
    p.legFL = { x: 10.2, y: 0, z: 14.0, curl: 0 };
    p.legFR = { x: -10.2, y: 0, z: 14.0, curl: 0 };
    p.legBL = { x: 10.8, y: 0, z: -14.5, curl: 0 };
    p.legBR = { x: -10.8, y: 0, z: -14.5, curl: 0 };
    p.tail = { lift: 0, side: 0, curlUp: 0, curlSide: 0, wave: 0, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'mouse') {
    p.pelvis = { x: 0, y: 18.5, z: -10.5, roll: 0 };
    p.chest = { x: 0, y: 19.8, z: 9.0, roll: 0 };
    p.head = { x: 0, y: 34.0, z: 16.5, yaw: 0, pitch: 0.04, roll: 0 };
    p.earL = { pitch: -0.08, splay: 0.14 };
    p.earR = { pitch: -0.08, splay: 0.14 };
    p.legFL = { x: 6.2, y: 0, z: 10.2, curl: 0 };
    p.legFR = { x: -6.2, y: 0, z: 10.2, curl: 0 };
    p.legBL = { x: 8.8, y: 0, z: -5.5, curl: 0 };
    p.legBR = { x: -8.8, y: 0, z: -5.5, curl: 0 };
    p.tail = { lift: 8 * CAT_DEG, side: 48 * CAT_DEG, curlUp: 10 * CAT_DEG, curlSide: 42 * CAT_DEG, wave: 0, phase: 0, ground: 1 };
    return p;
  }
  if (speciesId === 'duck') {
    p.pelvis = { x: 0, y: 21.5, z: -11.0, roll: 0 };
    p.chest = { x: 0, y: 25.0, z: 9.5, roll: 0 };
    p.head = { x: 0, y: 49.0, z: 14.5, yaw: 0, pitch: 0, roll: 0 };
    p.legFL = { x: 10, y: 14, z: 6, curl: 0 };
    p.legFR = { x: -10, y: 14, z: 6, curl: 0 };
    p.legBL = { x: 8.2, y: 0, z: 2.4, curl: 0 };
    p.legBR = { x: -8.2, y: 0, z: 2.4, curl: 0 };
    p.tail = { lift: 32 * CAT_DEG, side: 0, curlUp: 18 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 0 };
    p.wings = { spread: 0, flap: 0, sweep: 0 };
    return p;
  }
  if (speciesId === 'penguin') {
    p.pelvis = { x: 0, y: 13.5, z: -5.5, roll: 0 };
    p.chest = { x: 0, y: 29.0, z: 1.8, roll: 0 };
    p.head = { x: 0, y: 42.5, z: 4.8, yaw: 0, pitch: 0, roll: 0 };
    p.legFL = { x: 10, y: 22, z: 3, curl: 0 };
    p.legFR = { x: -10, y: 22, z: 3, curl: 0 };
    p.legBL = { x: 6.8, y: 0, z: 2.2, curl: 0 };
    p.legBR = { x: -6.8, y: 0, z: 2.2, curl: 0 };
    p.tail = { lift: -26 * CAT_DEG, side: 0, curlUp: -10 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 1 };
    p.wings = { spread: 0.20, flap: -0.15, sweep: 0.08 };
    return p;
  }
  if (speciesId === 'shark') {
    p.pelvis = { x: 0, y: 17.5, z: -20.5, roll: 0 };
    p.chest = { x: 0, y: 17.5, z: 13.0, roll: 0 };
    p.head = { x: 0, y: 18.0, z: 26.5, yaw: 0, pitch: 0, roll: 0 };
    p.tail = { lift: 2 * CAT_DEG, side: 10 * CAT_DEG, curlUp: 0, curlSide: 0, wave: 0.36, phase: 0, ground: 0 };
    return p;
  }
  if (speciesId === 'axolotl') {
    p.pelvis = { x: 0, y: 14.5, z: -16.2, roll: 0 };
    p.chest = { x: 0, y: 15.5, z: 12.2, roll: 0 };
    p.head = { x: 0, y: 19.5, z: 23.0, yaw: 0, pitch: -0.04, roll: 0 };
    p.legFL = { x: 17.5, y: 0, z: 14.5, curl: 0 };
    p.legFR = { x: -17.5, y: 0, z: 14.5, curl: 0 };
    p.legBL = { x: 17.8, y: 0, z: -15.0, curl: 0 };
    p.legBR = { x: -17.8, y: 0, z: -15.0, curl: 0 };
    p.tail = { lift: 2 * CAT_DEG, side: 34 * CAT_DEG, curlUp: 2 * CAT_DEG, curlSide: 32 * CAT_DEG, wave: 0.22, phase: 0, ground: 1 };
    return p;
  }
  if (speciesId === 'tortoise') {
    p.pelvis = { x: 0, y: 18.4, z: -15.5, roll: 0 };
    p.chest = { x: 0, y: 19.2, z: 11.5, roll: 0 };
    p.head = { x: 0, y: 34.5, z: 25.5, yaw: 0, pitch: 0.04, roll: 0 };
    p.legFL = { x: 17.5, y: 0, z: 13.0, curl: 0 };
    p.legFR = { x: -17.5, y: 0, z: 13.0, curl: 0 };
    p.legBL = { x: 17.0, y: 0, z: -16.5, curl: 0 };
    p.legBR = { x: -17.0, y: 0, z: -16.5, curl: 0 };
    p.tail = { lift: -16 * CAT_DEG, side: 0, curlUp: 0, curlSide: 0, wave: 0, phase: 0, ground: 1 };
    return p;
  }
  return p;
}

function buildBunnyHopPose(cycle: number, isRun: boolean): CatRigPose {
  const p = makeDefaultPoseForSpecies('rabbit');
  const u = ((cycle % 1) + 1) % 1;
  const hop = u > 0.14 && u < 0.80 ? Math.pow(Math.sin(((u - 0.14) / 0.66) * Math.PI), 0.82) : 0;
  const crouch = u <= 0.14 ? Math.sin((u / 0.14) * Math.PI * 0.5) : 0;
  const land = u >= 0.80 ? Math.sin(((u - 0.80) / 0.20) * Math.PI) : 0;
  p.root.y += (isRun ? 20 : 12) * hop;
  p.root.squash = 1 - 0.10 * land - 0.06 * crouch + 0.08 * hop;
  p.pelvis.y += 3.2 * hop - 1.8 * crouch;
  p.chest.y += 5.2 * hop - 0.8 * crouch;
  p.head.y += 3.8 * hop;
  p.head.pitch = -0.22 * hop + 0.12 * land;
  const earSweep = 0.58 * hop + 0.22 * Math.sin(u * CAT_TAU);
  p.earL = { pitch: earSweep, splay: 0.16 + 0.12 * hop };
  p.earR = { pitch: earSweep, splay: 0.16 + 0.12 * hop };
  const reach = isRun ? 10.5 : 7.0;
  p.legFL = { x: 6.8, y: Math.max(0, 6.5 * hop), z: 12.8 + reach * hop, curl: 0.32 * hop };
  p.legFR = { x: -6.8, y: Math.max(0, 6.5 * hop), z: 12.8 + reach * hop, curl: 0.32 * hop };
  p.legBL = { x: 8.6, y: Math.max(0, 5.5 * hop), z: -8.5 + (14.5 * hop - 4.0 * crouch), curl: 0.45 * hop };
  p.legBR = { x: -8.6, y: Math.max(0, 5.5 * hop), z: -8.5 + (14.5 * hop - 4.0 * crouch), curl: 0.45 * hop };
  p.shadow.scale = 1 - 0.24 * hop;
  p.shadow.alpha = 1 - 0.28 * hop;
  return p;
}

function buildGeckoCrawlPose(
  cycle: number,
  isRun: boolean,
  speciesId: 'gecko' | 'axolotl' = 'gecko',
): CatRigPose {
  const p = makeDefaultPoseForSpecies(speciesId);
  const a = cycle * CAT_TAU;
  const diag = Math.sin(a);
  const isAx = speciesId === 'axolotl';
  const strideZ = isRun ? 7.2 : 5.2;
  const liftY = isAx ? (isRun ? 3.5 : 2.2) : isRun ? 4.8 : 3.4;
  const bxF = isAx ? 15.2 : 17.6;
  const bxB = isAx ? 15.5 : 17.8;
  p.legFL = { x: bxF, y: Math.max(0, diag) * liftY, z: 15.0 + diag * strideZ, curl: 0 };
  p.legBR = { x: -bxB, y: Math.max(0, diag) * liftY, z: -13.2 + diag * strideZ, curl: 0 };
  p.legFR = { x: -bxF, y: Math.max(0, -diag) * liftY, z: 15.0 - diag * strideZ, curl: 0 };
  p.legBL = { x: bxB, y: Math.max(0, -diag) * liftY, z: -13.2 - diag * strideZ, curl: 0 };
  if (isAx) {
    p.root.y += 3.5 + 1.2 * Math.sin(a * 0.5);
    p.earL = { pitch: Math.sin(a) * 0.32, splay: 0.15 * Math.cos(a) };
    p.earR = { pitch: Math.sin(a) * 0.32, splay: 0.15 * Math.cos(a) };
  }
  p.head.yaw = diag * (isRun ? 0.16 : 0.11);
  p.tail.side = 18 * CAT_DEG + Math.sin(a - 1.1) * (isRun ? 0.52 : 0.36);
  p.tail.curlSide = Math.cos(a - 1.2) * (isRun ? 0.44 : 0.30);
  return p;
}

function buildMouseScurryPose(cycle: number, isRun: boolean): CatRigPose {
  const p = makeDefaultPoseForSpecies('mouse');
  const a = cycle * CAT_TAU;
  if (isRun) {
    const hop = Math.sin(a);
    const front = Math.sin(a + 0.35);
    const back = Math.sin(a + Math.PI + 0.2);
    p.root.y += Math.max(0, hop) * 6.5;
    p.chest.y += hop * 1.4;
    p.head.pitch = 0.08 + hop * 0.10;
    p.earL = { pitch: 0.24, splay: 0.12 };
    p.earR = { pitch: 0.24, splay: 0.12 };
    p.legFL = { x: 6.5, y: Math.max(0, front) * 5.2, z: 10.5 + front * 7.8, curl: Math.max(0, front) * 0.3 };
    p.legFR = { x: -6.5, y: Math.max(0, -front) * 4.2, z: 10.5 - front * 5.8, curl: Math.max(0, -front) * 0.25 };
    p.legBL = { x: 8.0, y: Math.max(0, back) * 5.2, z: -8.5 + back * 7.2, curl: Math.max(0, back) * 0.35 };
    p.legBR = { x: -8.0, y: Math.max(0, -back) * 4.4, z: -8.5 - back * 5.5, curl: Math.max(0, -back) * 0.3 };
    p.tail.side = Math.sin(a) * 0.38;
  } else {
    const d = Math.sin(a);
    p.legFL = { x: 7.2, y: Math.max(0, d) * 3.8, z: 11.5 + d * 5.2, curl: 0 };
    p.legBR = { x: -8.6, y: Math.max(0, d) * 3.8, z: -10.5 + d * 5.2, curl: 0 };
    p.legFR = { x: -7.2, y: Math.max(0, -d) * 3.8, z: 11.5 - d * 5.2, curl: 0 };
    p.legBL = { x: 8.6, y: Math.max(0, -d) * 3.8, z: -10.5 - d * 5.2, curl: 0 };
    p.tail.side = 22 * CAT_DEG + Math.sin(a) * 0.26;
  }
  return p;
}

function buildBipedWaddlePose(cycle: number, isRun: boolean, speciesId: 'duck' | 'penguin'): CatRigPose {
  const p = makeDefaultPoseForSpecies(speciesId);
  const a = cycle * CAT_TAU;
  const sway = Math.sin(a);
  if (speciesId === 'duck' && isRun) {
    // Fallback flight pose (actual flight height/wings/bank are smoothly driven by the glider controller)
    const flap = Math.sin(a * 2.2);
    p.root.y += 38 + 2.8 * Math.sin(a);
    p.root.pitch = 0.08;
    p.pelvis.z = -12.0;
    p.chest.z = 11.0;
    p.head = { x: 0, y: 42.5, z: 21.0, yaw: 0, pitch: -0.10, roll: 0 };
    p.legBL = { x: 6.0, y: 9.5, z: -23.5, curl: 0.25 };
    p.legBR = { x: -6.0, y: 9.5, z: -23.5, curl: 0.25 };
    p.wings = {
      spread: 1.05,
      flap: flap * 0.72,
      sweep: 0.16,
    };
    p.tail.lift = 14 * CAT_DEG;
    p.shadow.scale = 0.58;
    p.shadow.alpha = 0.52;
    return p;
  }
  if (speciesId === 'penguin' && isRun) {
    // Signature penguin belly toboggan slide (keep bright head & white face mask clear)
    p.pelvis = { x: 0, y: 12.2, z: -13.0, roll: 0 };
    p.chest = { x: 0, y: 15.5, z: 11.5, roll: 0 };
    p.head = { x: 0, y: 23.0, z: 23.5, yaw: 0, pitch: -0.14, roll: 0 };
    p.legBL = { x: 6.8, y: 4.0 + Math.abs(Math.sin(a * 2)) * 2.5, z: -22.5, curl: 0.7 };
    p.legBR = { x: -6.8, y: 4.0 + Math.abs(Math.cos(a * 2)) * 2.5, z: -22.5, curl: 0.7 };
    p.wings = { spread: 0.65, flap: Math.sin(a * 2) * 0.45, sweep: 0.78 };
    p.root.roll = Math.sin(a) * 0.14;
    return p;
  }
  const strideZ = 5.4;
  const liftY = 4.4;
  const bx = 6.8;
  p.legBL = { x: bx, y: Math.max(0, sway) * liftY, z: 1.8 + sway * strideZ, curl: Math.max(0, sway) * 0.25 };
  p.legBR = { x: -bx, y: Math.max(0, -sway) * liftY, z: 1.8 - sway * strideZ, curl: Math.max(0, -sway) * 0.25 };
  p.root.roll = sway * (speciesId === 'penguin' ? 0.20 : 0.14);
  p.root.y += Math.abs(sway) * 1.8;
  p.head.roll = -sway * 0.10;
  if (speciesId === 'duck') {
    p.wings = {
      spread: 0,
      flap: Math.sin(a) * 0.08,
      sweep: 0,
    };
    p.tail.side = sway * 0.38;
  } else {
    p.wings = {
      spread: 0.38,
      flap: Math.sin(a) * 0.32,
      sweep: 0.12,
    };
  }
  return p;
}

function buildTortoisePlodPose(cycle: number): CatRigPose {
  const p = makeDefaultPoseForSpecies('tortoise');
  const a = cycle * CAT_TAU;
  const diag = Math.sin(a);
  const strideZ = 4.5;
  const liftY = 3.8;
  p.legFL = { x: 17.5, y: Math.max(0, diag) * liftY, z: 13.0 + diag * strideZ, curl: 0 };
  p.legBR = { x: -17.0, y: Math.max(0, diag) * liftY, z: -16.5 + diag * strideZ, curl: 0 };
  p.legFR = { x: -17.5, y: Math.max(0, -diag) * liftY, z: 13.0 - diag * strideZ, curl: 0 };
  p.legBL = { x: 17.0, y: Math.max(0, -diag) * liftY, z: -16.5 - diag * strideZ, curl: 0 };
  p.head.z = 25.5 + Math.cos(a * 2) * 0.8;
  return p;
}

function buildWaddlePose(cycle: number, isRun: boolean, speciesId: 'panda' | 'capybara'): CatRigPose {
  const p = makeDefaultPoseForSpecies(speciesId);
  const a = cycle * CAT_TAU;
  const sway = Math.sin(a);
  const strideZ = isRun ? 7.8 : 5.2;
  const liftY = isRun ? 6.4 : 4.0;
  const isPanda = speciesId === 'panda';
  const bx = isPanda ? 11.2 : 10.6;
  const dA = Math.sin(a);
  p.legFL = { x: bx, y: Math.max(0, dA) * liftY, z: 15.2 + dA * strideZ, curl: Math.max(0, dA) * 0.22 };
  p.legBR = { x: -bx, y: Math.max(0, dA) * liftY, z: -14.0 + dA * strideZ, curl: Math.max(0, dA) * 0.22 };
  p.legFR = { x: -bx, y: Math.max(0, -dA) * liftY, z: 15.2 - dA * strideZ, curl: Math.max(0, -dA) * 0.22 };
  p.legBL = { x: bx, y: Math.max(0, -dA) * liftY, z: -14.0 - dA * strideZ, curl: Math.max(0, -dA) * 0.22 };
  p.root.y += Math.abs(sway) * (isRun ? (isPanda ? 4.2 : 2.2) : 1.5);
  p.root.roll = sway * (isPanda ? (isRun ? 0.12 : 0.09) : 0.06);
  p.pelvis.roll = sway * (isPanda ? 0.10 : 0.05);
  p.chest.roll = -sway * (isPanda ? 0.08 : 0.04);
  p.head.yaw = sway * (isPanda ? 0.08 : 0.03);
  if (isPanda) {
    p.earL.pitch = -0.05 * Math.abs(sway);
    p.earR.pitch = -0.05 * Math.abs(sway);
  }
  return p;
}

function buildHoovedGaitPose(cycle: number, isRun: boolean, speciesId: CursorPetSpecies): CatRigPose {
  const p = makeDefaultPoseForSpecies(speciesId);
  const a = cycle * CAT_TAU;
  const isHorse = speciesId === 'horse';
  const isCow = speciesId === 'cow';
  if (isRun) {
    const bound = Math.sin(a);
    const fl = Math.sin(a + 0.15);
    const fr = Math.sin(a + 0.75);
    const bl = Math.sin(a + Math.PI + 0.1);
    const br = Math.sin(a + Math.PI + 0.65);
    const stride = isHorse ? 14.5 : isCow ? 9.5 : 12.0;
    const lift = isHorse ? 12.5 : isCow ? 7.5 : 10.5;
    p.root.y += Math.max(0, bound) * (isHorse ? 8.5 : isCow ? 4.0 : 9.0);
    p.chest.y += bound * (isHorse ? 2.4 : 1.4);
    p.pelvis.y -= bound * (isHorse ? 2.0 : 1.2);
    if (isHorse) {
      p.head.y += Math.sin(a - 0.55) * 3.0;
      p.head.pitch = 0.16 + Math.sin(a - 0.2) * 0.16;
      p.tail.lift = (-40 + Math.sin(a) * 6) * CAT_DEG;
      p.tail.curlUp = (-34 + Math.cos(a) * 8) * CAT_DEG;
      p.tail.ground = 0.18;
    } else {
      p.head.pitch = 0.04 + Math.sin(a) * 0.08;
    }
    const baseFLz = p.legFL.z;
    const baseBLz = p.legBL.z;
    p.legFL = { x: p.legFL.x, y: Math.max(0, fl) * lift, z: baseFLz + fl * stride, curl: Math.max(0, fl) * (isHorse ? 0.55 : 0.35) };
    p.legFR = { x: p.legFR.x, y: Math.max(0, fr) * lift, z: baseFLz + fr * stride, curl: Math.max(0, fr) * (isHorse ? 0.55 : 0.35) };
    p.legBL = { x: p.legBL.x, y: Math.max(0, bl) * (lift * 0.88), z: baseBLz + bl * (stride * 0.92), curl: Math.max(0, bl) * 0.32 };
    p.legBR = { x: p.legBR.x, y: Math.max(0, br) * (lift * 0.88), z: baseBLz + br * (stride * 0.92), curl: Math.max(0, br) * 0.32 };
  } else {
    const diag = Math.sin(a);
    const stride = isHorse ? 10.5 : isCow ? 7.2 : 8.5;
    const lift = isHorse ? 8.2 : isCow ? 5.0 : 6.8;
    const baseFLz = p.legFL.z;
    const baseBLz = p.legBL.z;
    p.legFL = { x: p.legFL.x, y: Math.max(0, diag) * lift, z: baseFLz + diag * stride, curl: Math.max(0, diag) * (isHorse ? 0.36 : 0.20) };
    p.legBR = { x: p.legBR.x, y: Math.max(0, diag) * lift, z: baseBLz + diag * stride, curl: Math.max(0, diag) * 0.20 };
    p.legFR = { x: p.legFR.x, y: Math.max(0, -diag) * lift, z: baseFLz - diag * stride, curl: Math.max(0, -diag) * (isHorse ? 0.36 : 0.20) };
    p.legBL = { x: p.legBL.x, y: Math.max(0, -diag) * lift, z: baseBLz - diag * stride, curl: Math.max(0, -diag) * 0.20 };
    if (isHorse) {
      p.head.y += Math.abs(diag) * 1.4;
      p.head.pitch = 0.04 + Math.sin(a * 2) * 0.06;
      p.tail.side = 8 * CAT_DEG + Math.sin(a) * 0.14;
    }
  }
  return p;
}

function shouldSpinForIdleAction(speciesId: CursorPetSpecies, action: CatIdleAction): boolean {
  if (action !== 'chase-tail') return false;
  return (
    speciesId === 'cat' ||
    speciesId === 'shiba' ||
    speciesId === 'wolf' ||
    speciesId === 'clownfish' ||
    speciesId === 'rabbit' ||
    speciesId === 'mouse' ||
    speciesId === 'shark' ||
    speciesId === 'tortoise'
  );
}

function resolveIdleSpeechText(
  speciesId: CursorPetSpecies,
  activeIdle: CatIdleAction,
  isSwatting: boolean,
  swatKind: CatClickKind,
): string | undefined {
  if (isSwatting) {
    if (speciesId === 'rabbit') return swatKind === 'both' ? 'BINKY!' : 'THUMP!';
    if (speciesId === 'horse') return 'NEIGH!';
    if (speciesId === 'frog') return 'ZAP!';
    if (speciesId === 'gecko') return 'LICK!';
    if (speciesId === 'capybara') return 'OH!';
    if (speciesId === 'goat') return 'BUTT!';
    if (speciesId === 'sheep') return 'BAA!';
    if (speciesId === 'cow') return 'MOO!';
    if (speciesId === 'mouse') return swatKind === 'both' ? 'SPIN!' : 'WASH!';
    if (speciesId === 'duck') return swatKind === 'both' ? 'FLAP!' : 'PECK!';
    if (speciesId === 'penguin') return swatKind === 'both' ? 'HAPPY!' : 'SLIDE!';
    if (speciesId === 'shark') return swatKind === 'both' ? 'BREACH!' : 'CHOMP!';
    if (speciesId === 'axolotl') return swatKind === 'both' ? 'STAR!' : 'BOOP!';
    if (speciesId === 'tortoise') return swatKind === 'both' ? 'PEEK!' : 'HIDE!';
  }
  if (speciesId === 'panda') return activeIdle === 'meow' ? 'ACHOO!' : 'MUNCH!';
  if (speciesId === 'gecko') return activeIdle === 'chase-tail' ? 'LICK!' : 'CHIRP!';
  if (speciesId === 'rabbit') return activeIdle === 'chase-tail' ? 'BINKY!' : 'SQUEAK!';
  if (speciesId === 'horse') return 'NEIGH!';
  if (speciesId === 'capybara') return activeIdle === 'chase-tail' ? 'ZEN...' : 'CHILL...';
  if (speciesId === 'goat') return activeIdle === 'chase-tail' ? 'STIFF!' : 'BLEAT!';
  if (speciesId === 'mouse') return activeIdle === 'chase-tail' ? 'NIBBLE!' : 'SQUEAK!';
  if (speciesId === 'duck') {
    if (activeIdle === 'chase-tail') return 'DABBLE!';
    if (activeIdle === 'shake') return 'WAGGLE!';
    if (activeIdle === 'stretch') return 'PREEN!';
    return 'QUACK!';
  }
  if (speciesId === 'penguin') return activeIdle === 'chase-tail' ? 'PEBBLE!' : 'NOOT!';
  if (speciesId === 'shark') {
    if (activeIdle === 'chase-tail') return 'CIRCLE!';
    if (activeIdle === 'shake') return 'PEEK!';
    if (activeIdle === 'stretch') return 'BOOP!';
    return 'SMILE!';
  }
  if (speciesId === 'clownfish') {
    if (activeIdle === 'shake') return 'PEEK!';
    if (activeIdle === 'stretch') return 'FAN!';
    return 'BLUB!';
  }
  if (speciesId === 'axolotl') return activeIdle === 'chase-tail' ? 'WAVE!' : 'BURP!';
  if (speciesId === 'tortoise') return activeIdle === 'chase-tail' ? 'SPIN!' : 'MUNCH!';
  return undefined;
}

function buildFrogHopPose(cycle: number): CatRigPose {
  let q = cycle % 1;
  if (q < 0) q += 1;
  const p = makeDefaultPoseForSpecies('frog');
  if (q < 0.22) {
    const c = Math.sin((q / 0.22) * Math.PI * 0.5);
    p.root.squash = 1 - 0.12 * c;
    p.pelvis.y = 14.5 - 2.0 * c;
    p.chest.y = 19.0 - 2.0 * c;
    p.head.pitch = 6 * CAT_DEG * c;
    return p;
  }
  if (q < 0.80) {
    const u = (q - 0.22) / 0.58;
    const arc = Math.sin(Math.PI * u);
    const cosArc = Math.cos(Math.PI * u);
    p.root.y = 22 * arc;
    p.root.pitch = -18 * CAT_DEG * cosArc;
    p.root.squash = 1 + 0.10 * arc;
    p.legFL = { x: 10.5, y: 5 * arc, z: 16.5 + 9 * arc, curl: 0.25 * arc };
    p.legFR = { x: -10.5, y: 5 * arc, z: 16.5 + 9 * arc, curl: 0.25 * arc };
    p.legBL = { x: 14.5, y: 6 * arc, z: -8.5 - 15 * arc, curl: 0.35 * arc };
    p.legBR = { x: -14.5, y: 6 * arc, z: -8.5 - 15 * arc, curl: 0.35 * arc };
    p.shadow.scale = 1 - 0.22 * arc;
    p.shadow.alpha = 1 - 0.28 * arc;
    return p;
  }
  const landU = (q - 0.80) / 0.20;
  p.root.squash = 1 - 0.10 * Math.sin(Math.PI * landU);
  return p;
}

function blendCatPose(a: CatRigPose, b: CatRigPose, t: number): CatRigPose {
  const k = clampNumber(t, 0, 1);
  if (k <= 0) return a;
  if (k >= 1) return b;
  const lerpVal = (v0: number, v1: number) => v0 + (v1 - v0) * k;
  const lerpAng = (v0: number, v1: number) => v0 + wrapAngle(v1 - v0) * k;
  return {
    root: {
      x: lerpVal(a.root.x, b.root.x),
      y: lerpVal(a.root.y, b.root.y),
      z: lerpVal(a.root.z, b.root.z),
      yaw: lerpAng(a.root.yaw, b.root.yaw),
      pitch: lerpVal(a.root.pitch, b.root.pitch),
      roll: lerpVal(a.root.roll, b.root.roll),
      pivotY: lerpVal(a.root.pivotY, b.root.pivotY),
      squash: lerpVal(a.root.squash, b.root.squash),
    },
    pelvis: {
      x: lerpVal(a.pelvis.x, b.pelvis.x),
      y: lerpVal(a.pelvis.y, b.pelvis.y),
      z: lerpVal(a.pelvis.z, b.pelvis.z),
      roll: lerpVal(a.pelvis.roll, b.pelvis.roll),
    },
    chest: {
      x: lerpVal(a.chest.x, b.chest.x),
      y: lerpVal(a.chest.y, b.chest.y),
      z: lerpVal(a.chest.z, b.chest.z),
      roll: lerpVal(a.chest.roll, b.chest.roll),
    },
    head: {
      x: lerpVal(a.head.x, b.head.x),
      y: lerpVal(a.head.y, b.head.y),
      z: lerpVal(a.head.z, b.head.z),
      yaw: lerpAng(a.head.yaw, b.head.yaw),
      pitch: lerpVal(a.head.pitch, b.head.pitch),
      roll: lerpVal(a.head.roll, b.head.roll),
    },
    earL: {
      pitch: lerpVal(a.earL.pitch, b.earL.pitch),
      splay: lerpVal(a.earL.splay, b.earL.splay),
    },
    earR: {
      pitch: lerpVal(a.earR.pitch, b.earR.pitch),
      splay: lerpVal(a.earR.splay, b.earR.splay),
    },
    legFL: {
      x: lerpVal(a.legFL.x, b.legFL.x),
      y: lerpVal(a.legFL.y, b.legFL.y),
      z: lerpVal(a.legFL.z, b.legFL.z),
      curl: lerpVal(a.legFL.curl, b.legFL.curl),
    },
    legFR: {
      x: lerpVal(a.legFR.x, b.legFR.x),
      y: lerpVal(a.legFR.y, b.legFR.y),
      z: lerpVal(a.legFR.z, b.legFR.z),
      curl: lerpVal(a.legFR.curl, b.legFR.curl),
    },
    legBL: {
      x: lerpVal(a.legBL.x, b.legBL.x),
      y: lerpVal(a.legBL.y, b.legBL.y),
      z: lerpVal(a.legBL.z, b.legBL.z),
      curl: lerpVal(a.legBL.curl, b.legBL.curl),
    },
    legBR: {
      x: lerpVal(a.legBR.x, b.legBR.x),
      y: lerpVal(a.legBR.y, b.legBR.y),
      z: lerpVal(a.legBR.z, b.legBR.z),
      curl: lerpVal(a.legBR.curl, b.legBR.curl),
    },
    tail: {
      lift: lerpVal(a.tail.lift, b.tail.lift),
      side: lerpVal(a.tail.side, b.tail.side),
      curlUp: lerpVal(a.tail.curlUp, b.tail.curlUp),
      curlSide: lerpVal(a.tail.curlSide, b.tail.curlSide),
      wave: lerpVal(a.tail.wave, b.tail.wave),
      phase: lerpVal(a.tail.phase, b.tail.phase),
      ground: lerpVal(a.tail.ground, b.tail.ground),
    },
    eyes: {
      open: lerpVal(a.eyes.open, b.eyes.open),
      lookX: lerpVal(a.eyes.lookX, b.eyes.lookX),
      lookY: lerpVal(a.eyes.lookY, b.eyes.lookY),
      happy: lerpVal(a.eyes.happy, b.eyes.happy),
      dizzy: lerpVal(a.eyes.dizzy, b.eyes.dizzy),
      phase: lerpVal(a.eyes.phase, b.eyes.phase),
    },
    mouth: {
      open: lerpVal(a.mouth.open, b.mouth.open),
    },
    shadow: {
      alpha: lerpVal(a.shadow.alpha, b.shadow.alpha),
      scale: lerpVal(a.shadow.scale, b.shadow.scale),
    },
    ...(a.wings || b.wings
      ? {
          wings: {
            spread: lerpVal(a.wings?.spread ?? 0.16, b.wings?.spread ?? 0.16),
            flap: lerpVal(a.wings?.flap ?? 0, b.wings?.flap ?? 0),
            sweep: lerpVal(a.wings?.sweep ?? 0.12, b.wings?.sweep ?? 0.12),
          },
        }
      : {}),
  };
}

function sampleGaitFoot(phase: number, stride: number, duty: number, lift: number) {
  let q = phase % 1;
  if (q < 0) q += 1;
  const half = (stride * duty) / 2;
  if (q < duty) {
    return { z: half - stride * q, y: 0, curl: 0, swing: 0 };
  }
  const u = (q - duty) / (1 - duty);
  const slope = -stride * (1 - duty);
  const u2 = u * u;
  const u3 = u2 * u;
  const z =
    (2 * u3 - 3 * u2 + 1) * -half +
    (u3 - 2 * u2 + u) * slope +
    (3 * u2 - 2 * u3) * half +
    (u3 - u2) * slope;
  const y = lift * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.85)), 1.25);
  const curl = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 2);
  return { z, y, curl, swing: Math.sin(Math.PI * u) };
}

function buildWalkPose(cycle: number): CatRigPose {
  const p = makeDefaultCatPose();
  const offsets: Record<'legFL' | 'legFR' | 'legBL' | 'legBR', number> = {
    legBL: 0,
    legFL: 0.25,
    legBR: 0.5,
    legFR: 0.75,
  };
  for (const key of ['legFL', 'legFR', 'legBL', 'legBR'] as const) {
    const isFront = key[3] === 'F';
    const side = key[4] === 'L' ? 1 : -1;
    const g = sampleGaitFoot(cycle - offsets[key], 40, 0.62, isFront ? 10.5 : 9);
    p[key].z += g.z;
    p[key].y = g.y;
    p[key].curl = 0.8 * g.curl;
    p[key].x = side * (8.6 - 1.4 * g.swing);
  }
  const tau = CAT_TAU;
  p.pelvis.y = 27.4 + 1.3 * Math.cos(2 * tau * cycle - 0.62);
  p.chest.y = 29 + 1.3 * Math.cos(2 * tau * cycle - 1.12);
  p.pelvis.x = 1.6 * Math.cos(tau * cycle - 0.31);
  p.chest.x = 1.4 * Math.cos(tau * cycle - 0.56);
  p.pelvis.roll = 6 * CAT_DEG * Math.cos(tau * cycle - 0.31);
  p.chest.roll = 5 * CAT_DEG * Math.cos(tau * cycle - 0.56);
  p.head.y = 52 + 1.2 * Math.cos(2 * tau * cycle - 1.28);
  p.head.z = 24.5 + 0.8 * Math.cos(2 * tau * cycle - 0.3);
  p.head.x = 1.0 * Math.cos(tau * cycle - 0.62);
  p.head.pitch = 3 * CAT_DEG + 2.2 * CAT_DEG * Math.cos(2 * tau * cycle - 0.2);
  p.head.roll = -2 * CAT_DEG * Math.cos(tau * cycle - 0.6);
  p.earL.pitch = p.earR.pitch = 5 * CAT_DEG + 3 * CAT_DEG * Math.cos(2 * tau * cycle - 0.45);
  // Calm stroll tail: high graceful curved '?' shape gently swaying
  p.tail.lift = 48 * CAT_DEG + 4 * CAT_DEG * Math.cos(tau * cycle - 0.8);
  p.tail.curlUp = 62 * CAT_DEG + 9 * CAT_DEG * Math.cos(tau * cycle - 1.05);
  p.tail.side = 12 * CAT_DEG * Math.cos(tau * cycle - 0.45);
  p.tail.curlSide = 30 * CAT_DEG * Math.cos(tau * cycle - 0.68);
  return p;
}

function buildGallopPose(cycle: number): CatRigPose {
  const p = makeDefaultCatPose();
  const offsets: Record<'legFL' | 'legFR' | 'legBL' | 'legBR', number> = {
    legBL: 0,
    legBR: 0.07,
    legFR: 0.43,
    legFL: 0.51,
  };
  const tau = CAT_TAU;
  const flex = Math.cos(tau * (cycle - 0.36));
  const air = 0.5 + 0.5 * Math.cos(2 * tau * (cycle - 0.37));

  for (const key of ['legFL', 'legFR', 'legBL', 'legBR'] as const) {
    const isFront = key[3] === 'F';
    const side = key[4] === 'L' ? 1 : -1;
    const g = sampleGaitFoot(cycle - offsets[key], 100, 0.27, isFront ? 13 : 12);
    p[key].z = (isFront ? 22 : -16) + g.z;
    p[key].y = g.y;
    p[key].curl = 0.9 * g.curl;
    p[key].x = side * (isFront ? 7.5 : 9);
  }
  p.pelvis.y = 26 + 4 * air + 4.5 * Math.cos(tau * (cycle - 0.86));
  p.chest.y = 27 + 4 * air + 4 * Math.cos(tau * (cycle - 0.3));
  p.pelvis.z = -16 - 4.5 * flex;
  p.chest.z = 14 + 5 * flex;
  p.head.y = 47 + 4 * air + 2.6 * flex;
  p.head.z = 27 + 5 * flex;
  p.head.pitch = 7 * CAT_DEG - 6 * CAT_DEG * Math.cos(tau * (cycle - 0.42));
  p.earL.pitch = p.earR.pitch = 18 * CAT_DEG + 7 * CAT_DEG * Math.cos(tau * (cycle - 0.62));
  p.earL.splay = p.earR.splay = 6 * CAT_DEG;
  // Running gallop tail: lower whip + traveling S-wave driven by speed & turn inertia
  p.tail.lift = 20 * CAT_DEG + 13 * CAT_DEG * Math.cos(tau * (cycle - 0.16));
  p.tail.curlUp = 12 * CAT_DEG + 28 * CAT_DEG * Math.cos(tau * (cycle - 0.42));
  p.tail.side = 5 * CAT_DEG * Math.sin(tau * cycle);
  p.tail.curlSide = 10 * CAT_DEG * Math.sin(tau * (cycle - 0.15));
  p.tail.wave = 0.1;
  p.tail.phase = -tau * cycle;
  p.shadow.scale = 1 - 0.1 * air;
  p.shadow.alpha = 1 - 0.15 * air;
  return p;
}

type CatLegKey = 'legFL' | 'legFR' | 'legBL' | 'legBR';

const GALLOP_METRICS = (() => {
  const keys: readonly CatLegKey[] = ['legFL', 'legFR', 'legBL', 'legBR'];
  const minZ: Record<CatLegKey, number> = { legFL: 1e9, legFR: 1e9, legBL: 1e9, legBR: 1e9 };
  const maxZ: Record<CatLegKey, number> = { legFL: -1e9, legFR: -1e9, legBL: -1e9, legBR: -1e9 };
  const allAir: boolean[] = [];
  for (let i = 0; i < 72; i++) {
    const p = buildGallopPose(i / 72);
    let lowestY = 1e9;
    for (const k of keys) {
      lowestY = Math.min(lowestY, p[k].y);
      minZ[k] = Math.min(minZ[k], p[k].z);
      maxZ[k] = Math.max(maxZ[k], p[k].z);
    }
    allAir.push(lowestY > 0.4);
  }
  const mid: Record<CatLegKey, number> = {
    legFL: (minZ.legFL + maxZ.legFL) * 0.5,
    legFR: (minZ.legFR + maxZ.legFR) * 0.5,
    legBL: (minZ.legBL + maxZ.legBL) * 0.5,
    legBR: (minZ.legBR + maxZ.legBR) * 0.5,
  };
  const air: number[] = [];
  for (let i = 0; i < 72; i++) {
    if (!allAir[i]) {
      air.push(-1);
      continue;
    }
    let prev = 0;
    let next = 0;
    while (prev < 72 && allAir[(i - prev - 1 + 72) % 72]) prev++;
    while (next < 72 && allAir[(i + next + 1) % 72]) next++;
    air.push((prev + 0.5) / (prev + next + 1));
  }
  return { mid, air };
})();

function sampleGallopAir(cycle: number): number {
  let q = cycle % 1;
  if (q < 0) q += 1;
  return GALLOP_METRICS.air[Math.floor(q * 72) % 72] ?? -1;
}

const PAW_HIT_PHASE = 0.4;
const PAW_SLAM_Z = 40;
const PAW_SLAM_X = 5;

type CatPoseKey =
  | 'root'
  | 'pelvis'
  | 'chest'
  | 'head'
  | 'earL'
  | 'earR'
  | 'legFL'
  | 'legFR'
  | 'legBL'
  | 'legBR'
  | 'tail'
  | 'eyes'
  | 'shadow';

interface PawKeyframe {
  t: number;
  hit?: boolean;
  pose: CatRigPose;
}

function cloneCatPose(p: CatRigPose): CatRigPose {
  return {
    root: { ...p.root },
    pelvis: { ...p.pelvis },
    chest: { ...p.chest },
    head: { ...p.head },
    earL: { ...p.earL },
    earR: { ...p.earR },
    legFL: { ...p.legFL },
    legFR: { ...p.legFR },
    legBL: { ...p.legBL },
    legBR: { ...p.legBR },
    tail: { ...p.tail },
    eyes: { ...p.eyes },
    mouth: { ...p.mouth },
    shadow: { ...p.shadow },
    ...(p.wings ? { wings: { ...p.wings } } : {}),
  };
}

function mergeCatPose(base: CatRigPose, patch: Partial<Record<CatPoseKey, Record<string, number>>>): CatRigPose {
  const out = cloneCatPose(base);
  for (const key of Object.keys(patch) as CatPoseKey[]) {
    const p = patch[key];
    if (p) {
      Object.assign(out[key], p);
    }
  }
  return out;
}

function compileHermiteClip(
  frames: PawKeyframe[],
  leads: Partial<Record<CatPoseKey, number>> = { tail: 0.07, earL: 0.03, earR: 0.03 },
): (t: number) => CatRigPose {
  const count = frames.length;
  const times = frames.map((f) => f.t);
  const groups: readonly CatPoseKey[] = [
    'root',
    'pelvis',
    'chest',
    'head',
    'earL',
    'earR',
    'legFL',
    'legFR',
    'legBL',
    'legBR',
    'tail',
    'eyes',
    'shadow',
  ];
  type Channel = { v: number[]; mi: number[]; mo: number[] };
  const tracks: Record<string, Record<string, Channel>> = {};

  for (const g of groups) {
    tracks[g] = {};
    for (const prop of Object.keys(frames[0].pose[g])) {
      const vals = frames.map((f) => (f.pose[g] as Record<string, number>)[prop]);
      const slopes: number[] = [];
      const mi = new Array<number>(count).fill(0);
      const mo = new Array<number>(count).fill(0);
      for (let i = 0; i < count - 1; i++) {
        slopes.push((vals[i + 1] - vals[i]) / (times[i + 1] - times[i]));
      }
      for (let i = 1; i < count - 1; i++) {
        if (frames[i].hit) {
          mi[i] = 2 * slopes[i - 1];
          mo[i] = 0;
          continue;
        }
        if (slopes[i - 1] * slopes[i] > 0) {
          const dt0 = times[i] - times[i - 1];
          const dt1 = times[i + 1] - times[i];
          const w0 = 2 * dt1 + dt0;
          const w1 = dt1 + 2 * dt0;
          const tangent = (w0 + w1) / (w0 / slopes[i - 1] + w1 / slopes[i]);
          mi[i] = tangent;
          mo[i] = tangent;
        }
      }
      tracks[g][prop] = { v: vals, mi, mo };
    }
  }

  const evalCh = (ch: Channel, rawT: number): number => {
    let seg = 0;
    while (seg < count - 2 && rawT >= times[seg + 1]) seg++;
    const span = times[seg + 1] - times[seg];
    const u = clampNumber((rawT - times[seg]) / span, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * ch.v[seg] +
      (u3 - 2 * u2 + u) * span * ch.mo[seg] +
      (3 * u2 - 2 * u3) * ch.v[seg + 1] +
      (u3 - u2) * span * ch.mi[seg + 1]
    );
  };

  return (t: number) => {
    const out = cloneCatPose(frames[0].pose);
    for (const g of groups) {
      const lead = leads[g] ?? 0;
      const gt = lead > 0 ? clampNumber(t - lead * smoothstep01(0, 3 * lead, t) * (1 - smoothstep01(1 - 3 * lead, 1, t)), 0, 1) : clampNumber(t, 0, 1);
      for (const prop of Object.keys(tracks[g])) {
        (out[g] as Record<string, number>)[prop] = evalCh(tracks[g][prop], gt);
      }
    }
    return out;
  };
}

function mirrorCatPoseLR(p: CatRigPose): CatRigPose {
  const out = cloneCatPose(p);
  const tmpEar = out.earL;
  out.earL = out.earR;
  out.earR = tmpEar;
  const tmpFront = out.legFL;
  out.legFL = out.legFR;
  out.legFR = tmpFront;
  const tmpBack = out.legBL;
  out.legBL = out.legBR;
  out.legBR = tmpBack;
  const flipProps = ['x', 'yaw', 'roll', 'side', 'curlSide', 'lookX'] as const;
  for (const key of Object.keys(out) as Array<keyof CatRigPose>) {
    const group = out[key] as Record<string, number>;
    for (const fp of flipProps) {
      if (fp in group) {
        group[fp] = -group[fp] || 0;
      }
    }
  }
  return out;
}

const PAW_CLIP_BASE = makeDefaultCatPose();

const evalPawLeftClipPair = (() => {
  const buildSide = (angled: boolean) => {
    const windup = angled
      ? mergeCatPose(PAW_CLIP_BASE, {
          root: { yaw: 24 * CAT_DEG },
          pelvis: { x: 0, y: 21, z: -13 },
          chest: { x: -4, y: 36, z: 7, roll: 10 * CAT_DEG },
          head: { x: -9, y: 57, z: 14, yaw: 2 * CAT_DEG, pitch: 2 * CAT_DEG, roll: -16 * CAT_DEG },
          legFL: { x: 38, y: 55, z: 10, curl: 0.1 },
          legFR: { z: 16 },
          earL: { pitch: 10 * CAT_DEG },
          earR: { pitch: 10 * CAT_DEG },
          tail: { side: -10 * CAT_DEG, curlSide: -24 * CAT_DEG },
        })
      : mergeCatPose(PAW_CLIP_BASE, {
          root: { yaw: 0 },
          pelvis: { x: 0, y: 21, z: -15 },
          chest: { x: -4, y: 36, z: 2, roll: 10 * CAT_DEG },
          head: { x: -9, y: 57, z: 6, yaw: 4 * CAT_DEG, pitch: 2 * CAT_DEG, roll: -14 * CAT_DEG },
          legFL: { x: 27, y: 47, z: 26, curl: 0.15 },
          legFR: { z: 16 },
          earL: { pitch: 10 * CAT_DEG },
          earR: { pitch: 10 * CAT_DEG },
          tail: { side: -10 * CAT_DEG, curlSide: -24 * CAT_DEG },
        });

    const hitPose = mergeCatPose(PAW_CLIP_BASE, {
      pelvis: { x: 0, y: 26.5, z: -12 },
      chest: { x: 2, y: 20.5, z: 18, roll: 7 * CAT_DEG },
      head: { x: 0, y: 39, z: 25, yaw: 6 * CAT_DEG, pitch: 14 * CAT_DEG, roll: 5 * CAT_DEG },
      legFL: { x: PAW_SLAM_X, y: 0, z: PAW_SLAM_Z, curl: 0 },
      legFR: { z: 16 },
      earL: { pitch: 24 * CAT_DEG, splay: 6 * CAT_DEG },
      earR: { pitch: 24 * CAT_DEG, splay: 6 * CAT_DEG },
      tail: { lift: 60 * CAT_DEG, side: 4 * CAT_DEG, curlSide: 4 * CAT_DEG },
    });

    const holdPose = mergeCatPose(hitPose, {
      chest: { y: 19.8 },
      head: { y: 38 },
      legFL: { z: PAW_SLAM_Z + 0.6 },
    });

    const recoverPose = mergeCatPose(PAW_CLIP_BASE, {
      chest: { y: 28, z: 14.5 },
      head: { y: 50, z: 23.5, pitch: 4 * CAT_DEG },
      legFL: { x: 9, y: 7, z: 25, curl: 0.5 },
    });

    return compileHermiteClip([
      { t: 0, pose: PAW_CLIP_BASE },
      { t: 0.24, pose: windup },
      { t: PAW_HIT_PHASE, hit: true, pose: hitPose },
      { t: 0.55, pose: holdPose },
      { t: 0.76, pose: recoverPose },
      { t: 1, pose: PAW_CLIP_BASE },
    ]);
  };

  const angledClip = buildSide(true);
  const straightClip = buildSide(false);
  return (q: number, angleMix: number) => blendCatPose(straightClip(q), angledClip(q), angleMix);
})();

const evalPawBothClip = (() => {
  const withFront = (bodyPatch: Partial<Record<CatPoseKey, Record<string, number>>>, front: { x: number; y: number; z: number; curl: number }) =>
    mergeCatPose(PAW_CLIP_BASE, {
      ...bodyPatch,
      legFL: { ...front },
      legFR: { ...front, x: -front.x },
    });

  const crouch = withFront(
    {
      pelvis: { y: 22, z: -15 },
      chest: { y: 25, z: 9 },
      head: { x: 0, y: 46, z: 19, pitch: 6 * CAT_DEG },
      earL: { pitch: 8 * CAT_DEG },
      earR: { pitch: 8 * CAT_DEG },
    },
    { x: 11, y: 4, z: 19, curl: 0.5 },
  );

  const pounce = withFront(
    {
      pelvis: { x: 0, y: 21, z: -13 },
      chest: { x: 0, y: 43, z: 0 },
      head: { x: 0, y: 65, z: 6, yaw: 0, pitch: -4 * CAT_DEG, roll: 0 },
      earL: { pitch: 10 * CAT_DEG, splay: 8 * CAT_DEG },
      earR: { pitch: 10 * CAT_DEG, splay: 8 * CAT_DEG },
      tail: { lift: 25 * CAT_DEG, curlUp: 50 * CAT_DEG, side: 0, curlSide: 0 },
      eyes: { open: 1.12 },
    },
    { x: 39, y: 58, z: 9, curl: 0.1 },
  );

  const slam = withFront(
    {
      pelvis: { x: 0, y: 28, z: -11 },
      chest: { x: 0, y: 19.5, z: 18 },
      head: { x: 0, y: 37, z: 26, yaw: 0, pitch: 16 * CAT_DEG, roll: 0 },
      earL: { pitch: 28 * CAT_DEG, splay: 10 * CAT_DEG },
      earR: { pitch: 28 * CAT_DEG, splay: 10 * CAT_DEG },
      tail: { lift: 72 * CAT_DEG, side: 0, curlSide: 0 },
    },
    { x: 7.5, y: 0, z: PAW_SLAM_Z, curl: 0 },
  );

  const hold = mergeCatPose(slam, {
    chest: { y: 18.6 },
    head: { y: 35.5 },
  });

  const recover = withFront(
    {
      chest: { y: 28, z: 14.5 },
      head: { x: 0, y: 50, z: 23.5, pitch: 4 * CAT_DEG },
    },
    { x: 9.5, y: 6, z: 25, curl: 0.5 },
  );

  return compileHermiteClip([
    { t: 0, pose: PAW_CLIP_BASE },
    { t: 0.07, pose: crouch },
    { t: 0.27, pose: pounce },
    { t: PAW_HIT_PHASE, hit: true, pose: slam },
    { t: 0.56, pose: hold },
    { t: 0.78, pose: recover },
    { t: 1, pose: PAW_CLIP_BASE },
  ]);
})();

function samplePawSlamPose(kind: CatClickKind, q: number, facingYaw: number): CatRigPose {
  if (kind === 'both') {
    const out = evalPawBothClip(q);
    const yawTwist = -38 * CAT_DEG * Math.sin(facingYaw) * smoothstep01(0.04, 0.24, q) * (1 - smoothstep01(0.28, PAW_HIT_PHASE, q));
    out.root.yaw += yawTwist;
    const cy = Math.cos(yawTwist);
    const sy = Math.sin(yawTwist);
    for (const k of ['legBL', 'legBR'] as const) {
      const lx = out[k].x;
      const lz = out[k].z;
      out[k].x = lx * cy - lz * sy;
      out[k].z = lz * cy + lx * sy;
    }
    return out;
  }

  const side: 1 | -1 = kind === 'right' ? -1 : 1;
  const angleMix = Math.max(
    clampNumber(-side * Math.sin(facingYaw), -0.6, 0.6),
    clampNumber(-Math.cos(facingYaw), -0.1, 0.6),
  );
  const out = evalPawLeftClipPair(q, angleMix);
  const cy = Math.cos(out.root.yaw);
  const sy = Math.sin(out.root.yaw);
  for (const k of ['legFR', 'legBL', 'legBR'] as const) {
    const lx = out[k].x;
    const lz = out[k].z;
    out[k].x = lx * cy - lz * sy;
    out[k].z = lz * cy + lx * sy;
  }
  return side > 0 ? out : mirrorCatPoseLR(out);
}

const LIE_DOWN_SIT_AT = 0.38;
const LIE_DOWN_DURATION_SEC = 2.05;
const CAT_REACH_RIG = PAW_SLAM_Z + 1.8;
const CAT_PERSP_WEIGHT = Math.pow(CAT_SIN_EL, 0.62);
const CAT_LEG_KEYS: readonly CatLegKey[] = ['legFL', 'legFR', 'legBL', 'legBR'];
const CAT_PARTNER_LEG: Record<CatLegKey, CatLegKey> = {
  legFL: 'legFR',
  legFR: 'legFL',
  legBL: 'legBR',
  legBR: 'legBL',
};

interface FootPinState {
  x: number;
  z: number;
  y: number;
  rx: number;
  rz: number;
  h: number;
  curl: number;
  step: {
    u: number;
    dur: number;
    x: number;
    z: number;
    tx: number | null;
    tz: number | null;
    h: number;
  } | null;
  down: boolean;
}

const POSE_ANGLE_CHANNELS = new Set([
  'root.yaw',
  'root.pitch',
  'root.roll',
  'head.yaw',
  'tail.phase',
]);

const POSE_FLAT_MAP: ReadonlyArray<{
  group: keyof CatRigPose;
  prop: string;
  isAngle: boolean;
  isTail: boolean;
}> = (() => {
  const sample = makeDefaultCatPose();
  const skip = new Set(['eyes.phase']);
  const entries: Array<{ group: keyof CatRigPose; prop: string; isAngle: boolean; isTail: boolean }> = [];
  for (const group of Object.keys(sample) as Array<keyof CatRigPose>) {
    const obj = sample[group] as Record<string, number>;
    for (const prop of Object.keys(obj)) {
      const id = `${String(group)}.${prop}`;
      if (skip.has(id)) continue;
      entries.push({
        group,
        prop,
        isAngle: POSE_ANGLE_CHANNELS.has(id),
        isTail: group === 'tail',
      });
    }
  }
  return entries;
})();

function readPoseVector(pose: CatRigPose, out: Float64Array): Float64Array {
  for (let i = 0; i < POSE_FLAT_MAP.length; i++) {
    const m = POSE_FLAT_MAP[i];
    out[i] = (pose[m.group] as Record<string, number>)[m.prop];
  }
  return out;
}

function writePoseVector(vec: Float64Array, pose: CatRigPose) {
  for (let i = 0; i < POSE_FLAT_MAP.length; i++) {
    const m = POSE_FLAT_MAP[i];
    (pose[m.group] as Record<string, number>)[m.prop] = vec[i];
  }
}

function quinticBlendCoeffs(dur: number, t: number): readonly [number, number] {
  const u = Math.min(1, Math.max(0, t / Math.max(1e-4, dur)));
  const u3 = u * u * u;
  const u4 = u3 * u;
  const u5 = u4 * u;
  return [1 - 10 * u3 + 15 * u4 - 6 * u5, (u - 6 * u3 + 8 * u4 - 3 * u5) * dur];
}

function findClosestGaitPhase(
  mode: 'walk' | 'run',
  feet: Partial<Record<CatLegKey, FootPinState>>,
  rootX: number,
  rootZ: number,
  yaw: number,
): number {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  let bestPhase = 0;
  let bestErr = 1e9;
  const buildFn = mode === 'run' ? buildGallopPose : buildWalkPose;
  for (let i = 0; i < 24; i++) {
    const q = i / 24;
    const refPose = buildFn(q);
    let err = 0;
    for (const k of CAT_LEG_KEYS) {
      const f = feet[k];
      if (!f) return 0;
      const dx = f.x - rootX;
      const dz = f.z - rootZ;
      const localZ = dx * sy + dz * cy;
      err += (localZ - refPose[k].z) ** 2 + 2 * (f.y - refPose[k].y) ** 2;
    }
    if (err < bestErr) {
      bestErr = err;
      bestPhase = q;
    }
  }
  return bestPhase;
}

const CAT_SIT_POSE = mergeCatPose(PAW_CLIP_BASE, {
  pelvis: { x: 0, y: 14, z: -6, roll: 0 },
  chest: { x: 0, y: 33, z: 3.5, roll: 0 },
  head: { x: 0, y: 62.5, z: 12, yaw: 0.47, pitch: -0.04, roll: 0.15 },
  legFL: { x: 7.5, y: 0, z: 18, curl: 0 },
  legFR: { x: -7.5, y: 0, z: 18, curl: 0 },
  legBL: { x: 16, y: 0, z: 8, curl: 0 },
  legBR: { x: -16, y: 0, z: 8, curl: 0 },
  tail: { lift: 0, side: 2.35, curlUp: 0, curlSide: -2.1, ground: 1 },
});

const CAT_SLEEP_POSE = mergeCatPose(PAW_CLIP_BASE, {
  pelvis: { x: 6, y: 12, z: -15, roll: 0 },
  chest: { x: -2, y: 12, z: 5, roll: 0 },
  head: { x: 4, y: 14, z: 22, yaw: 52 * CAT_DEG, pitch: 10 * CAT_DEG, roll: 14 * CAT_DEG },
  earL: { pitch: 8 * CAT_DEG, splay: 6 * CAT_DEG },
  earR: { pitch: 8 * CAT_DEG, splay: 4 * CAT_DEG },
  legFL: { x: 13, y: 0, z: 9, curl: 1 },
  legFR: { x: -4, y: 0, z: 16, curl: 1 },
  legBL: { x: 17, y: 0, z: 1, curl: 0.6 },
  legBR: { x: -9, y: 0, z: -10, curl: 0.6 },
  tail: { lift: -10 * CAT_DEG, side: 84 * CAT_DEG, curlUp: 0, curlSide: 140 * CAT_DEG, ground: 1 },
  eyes: { open: 0 },
  shadow: { scale: 1.05 },
});

const evalCatLieDownBase = (() => {
  const fSit = mergeCatPose(CAT_SIT_POSE, {
    eyes: { open: 1 },
    head: { pitch: 3 * CAT_DEG },
  });
  const fSitSettles = mergeCatPose(fSit, {
    head: { y: 61 },
  });
  const fCrouch = mergeCatPose(CAT_SIT_POSE, {
    pelvis: { y: 11, z: -12 },
    chest: { y: 12, z: 6 },
    head: { y: 32, z: 16, pitch: 6 * CAT_DEG, yaw: 8 * CAT_DEG },
    legFL: { x: 8, z: 24 },
    legFR: { x: -8, z: 24 },
    legBL: { x: 13, z: -5 },
    legBR: { x: -12, z: -6 },
    tail: { side: 112 * CAT_DEG, curlSide: 0 },
    eyes: { open: 0.78 },
  });
  const fCurl = mergeCatPose(CAT_SLEEP_POSE, {
    pelvis: { y: 13 },
    chest: { y: 13 },
    head: { y: 22, x: 5, z: 21, yaw: 36 * CAT_DEG, roll: 5 * CAT_DEG, pitch: 2 * CAT_DEG },
    legFL: { z: 19, curl: 0.6 },
    legFR: { z: 19, curl: 0.6 },
    tail: { curlSide: 100 * CAT_DEG },
    eyes: { open: 0.08 },
  });
  const fSquash = mergeCatPose(CAT_SLEEP_POSE, {
    root: { squash: 0.95 },
    head: { y: 13.2 },
  });

  return compileHermiteClip(
    [
      { t: 0, pose: PAW_CLIP_BASE },
      { t: 0.26, pose: fSit },
      { t: 0.36, pose: fSitSettles },
      { t: 0.58, pose: fCrouch },
      { t: 0.78, pose: fCurl },
      { t: 0.9, pose: fSquash },
      { t: 1, pose: CAT_SLEEP_POSE },
    ],
    { tail: 0.05, earL: 0.03, earR: 0.03, head: 0.02 },
  );
})();

function sampleCatLieDownPose(phase: number): CatRigPose {
  const q = clampNumber(phase, 0, 1);
  const p = evalCatLieDownBase(q);
  p.eyes.open *= 1 - pulseBump(q, 0.33, 0.045);
  p.legBL.y += 3.5 * pulseBump(q, 0.12, 0.07);
  p.legBR.y += 3.5 * pulseBump(q, 0.19, 0.07);
  p.legFL.y += 3.0 * pulseBump(q, 0.43, 0.05);
  p.legFR.y += 3.0 * pulseBump(q, 0.5, 0.05);
  return p;
}

function pickRestFacingYaw(
  curYaw: number,
  pointerX: number,
  pointerY: number,
  scale: number,
  width: number,
  height: number,
): number {
  const q0 = -1.35;
  const q1 = -0.5;
  const stopDist = 34 * scale;
  const penalty = (ang: number): number => {
    const ux = pointerX - stopDist * Math.sin(ang);
    const uy = pointerY - stopDist * Math.cos(ang) * CAT_SIN_EL;
    const edgeX = Math.max(0, 20 * scale - ux, ux - (width - 20 * scale));
    const edgeY = uy > 60 * scale && uy < height ? 0 : 50;
    return 0.06 * edgeX + edgeY;
  };
  const t = wrapAngle(curYaw);
  if (t > q0 && t < q1 && penalty(t) <= 0) {
    return t;
  }
  let bestYaw = t;
  let bestCost = 1e9;
  for (let i = -20; i <= 20; i++) {
    const cand = (i * Math.PI) / 20;
    const clamped = clampNumber(cand, q0 + 0.25, q1 - 0.25);
    const cost = Math.abs(wrapAngle(cand - t)) + 3 * Math.abs(wrapAngle(cand - clamped)) + penalty(cand);
    if (cost < bestCost) {
      bestCost = cost;
      bestYaw = cand;
    }
  }
  return bestYaw;
}

export type CatClickKind = 'left' | 'right' | 'both';
export type CatIdleAction = 'none' | 'chase-tail' | 'meow' | 'shake' | 'stretch';

export class CatCompanionEngine {
  private sdf = new CatSdfWorkspace();
  private currentSpecies: CursorPetSpecies = 'cat';
  private cx = -999;
  private cy = -999;
  private vx = 0;
  private vy = 0;
  private yaw = 0.45;
  private desiredYaw = 0.45;
  private yawVel = 0;
  private yawSpinDir = 0;
  private prevYaw = 0.45;
  private headYaw = 0.45;
  private headPitch = 0;
  private headRoll = 0;
  private gazeX = 0;
  private gazeY = 0;

  private gaitMode: 'idle' | 'walk' | 'run' = 'idle';
  private walkOffHold = 0;
  private runOnHold = 0;
  private stridePhase = 0;
  private effRigSpeed = 0;
  private airFactor = 0;
  private pointerSpeed = 0;
  private runBlend = 0;
  private sleepBlend = 0;
  private dizzyBlend = 0;
  private dragBlend = 0;
  private happyBlend = 0;
  private wakeHopUntil = 0;
  private swatActive = false;
  private swatPhase = 0;
  private swatHit = false;
  private swatHitX = 0;
  private swatHitY = 0;
  private swatQueue: CatClickKind[] = [];
  private swatKind: CatClickKind = 'left';
  private swatTargetX = 0;
  private swatTargetY = 0;
  private swatSide: 1 | -1 = 1;
  private scrollUntil = 0;
  private scrollAccum = 0;
  private scrollRate = 0;
  private scrollDir: 1 | -1 = 1;
  private rollActive = false;
  private rollPhase = 0;
  private rollVel = 0;
  private rollSum = 0;
  private rollBlend = 0;
  private rollYawTarget: number | null = null;
  private inertiaVx = 0;
  private inertiaVz = 0;
  private inertiaTx = 0;
  private inertiaTz = 0;
  private inertiaAx = 0;
  private inertiaAz = 0;
  private tailTurnX = 0;
  private tailTurnV = 0;
  private inertiaWeight = 0;
  private runBounce = 0;
  private dizzyUntil = 0;
  private happyUntil = 0;
  private idleAction: CatIdleAction = 'none';
  private lastIdleAction: CatIdleAction = 'none';
  private idleActionStart = 0;
  private idleActionUntil = 0;
  private idleActionDir: 1 | -1 = 1;
  private idleSeqStage: 'settled' | 'random' | 'turning' | 'sitting' | 'lying' | 'sleeping' = 'settled';
  private quietSince = 0;
  private sleepStartedAt = 0;
  private restAnchorX = -999;
  private restAnchorY = -999;
  private faceTurnTarget: number | null = null;
  private lieDownActive = false;
  private lieDownPhase = LIE_DOWN_SIT_AT;
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private lastSleepZAt = 0;
  private lastHappyFxAt = 0;
  private lastSwimBubbleAt = 0;
  private lastWakeRippleAt = 0;
  private lastIdleGlyphAt = 0;
  private earTwitchUntil = 0;
  private nextEarTwitchAt = 0;
  private swatSplashIn = false;

  // Pitterpat swim.rs hydrodynamic state
  private swimBank = 0;
  private swimNose = 0;
  private swimEffort = 0.16;
  private swimPhase = 0;
  private swimSleek = 0;
  private swimKicking = true;
  private swimPrevSpeed = 0;

  // Pitterpat glide.rs / soar.rs flight controller (duck)
  private gliderUp = false;
  private gliderAloft = 0;
  private gliderHeight = 0;
  private gliderClimb = 0;
  private gliderBank = 0;
  private gliderNose = 0;
  private gliderEffort = 0;
  private gliderPhase = 0;
  private gliderWorking = true;
  private gliderAge = 0;
  private gliderPrevSpeed = 0;

  private feet: Partial<Record<CatLegKey, FootPinState>> = {};
  private poseShown = new Float64Array(POSE_FLAT_MAP.length);
  private posePrev = new Float64Array(POSE_FLAT_MAP.length);
  private poseTarget = new Float64Array(POSE_FLAT_MAP.length);
  private poseDelta = new Float64Array(POSE_FLAT_MAP.length);
  private poseVel = new Float64Array(POSE_FLAT_MAP.length);
  private posePrevDt = 1 / 60;
  private poseInit = false;
  private poseTrans: { dur: number; t: number; fresh: boolean } | null = null;

  private lastMoveX: number | null = null;
  private lastMoveY: number | null = null;
  private prevStepDx = 0;
  private prevStepDy = 0;
  private lastMoveAt = 0;
  private shakeEnergy = 0;

  private floatFx: CatFloatFx[] = [];

  private triggerPoseTransition(dur: number) {
    if (!this.poseInit || dur <= 0.005) return;
    this.poseTrans = { dur, t: 0, fresh: true };
  }

  private resetFeet() {
    this.feet = {};
  }

  reset() {
    this.cx = -999;
    this.cy = -999;
    this.vx = 0;
    this.vy = 0;
    this.yaw = 0.45;
    this.desiredYaw = 0.45;
    this.yawVel = 0;
    this.yawSpinDir = 0;
    this.prevYaw = 0.45;
    this.headYaw = 0.45;
    this.headPitch = 0;
    this.headRoll = 0;
    this.gazeX = 0;
    this.gazeY = 0;
    this.gaitMode = 'idle';
    this.walkOffHold = 0;
    this.runOnHold = 0;
    this.stridePhase = 0;
    this.effRigSpeed = 0;
    this.airFactor = 0;
    this.pointerSpeed = 0;
    this.runBlend = 0;
    this.sleepBlend = 0;
    this.dizzyBlend = 0;
    this.dragBlend = 0;
    this.happyBlend = 0;
    this.wakeHopUntil = 0;
    this.swatActive = false;
    this.swatPhase = 0;
    this.swatHit = false;
    this.swatQueue.length = 0;
    this.swatKind = 'left';
    this.scrollUntil = 0;
    this.scrollAccum = 0;
    this.scrollRate = 0;
    this.scrollDir = 1;
    this.rollActive = false;
    this.rollPhase = 0;
    this.rollVel = 0;
    this.rollSum = 0;
    this.rollBlend = 0;
    this.rollYawTarget = null;
    this.inertiaVx = 0;
    this.inertiaVz = 0;
    this.inertiaTx = 0;
    this.inertiaTz = 0;
    this.inertiaAx = 0;
    this.inertiaAz = 0;
    this.tailTurnX = 0;
    this.tailTurnV = 0;
    this.inertiaWeight = 0;
    this.runBounce = 0;
    this.dizzyUntil = 0;
    this.happyUntil = 0;
    this.idleAction = 'none';
    this.lastIdleAction = 'none';
    this.idleActionStart = 0;
    this.idleActionUntil = 0;
    this.idleActionDir = 1;
    this.idleSeqStage = 'settled';
    this.quietSince = 0;
    this.sleepStartedAt = 0;
    this.restAnchorX = -999;
    this.restAnchorY = -999;
    this.faceTurnTarget = null;
    this.lieDownActive = false;
    this.lieDownPhase = LIE_DOWN_SIT_AT;
    this.nextBlinkAt = 0;
    this.blinkUntil = 0;
    this.lastSleepZAt = 0;
    this.lastHappyFxAt = 0;
    this.lastSwimBubbleAt = 0;
    this.lastWakeRippleAt = 0;
    this.lastIdleGlyphAt = 0;
    this.earTwitchUntil = 0;
    this.nextEarTwitchAt = 0;
    this.swatSplashIn = false;
    this.swimBank = 0;
    this.swimNose = 0;
    this.swimEffort = 0.16;
    this.swimPhase = 0;
    this.swimSleek = 0;
    this.swimKicking = true;
    this.swimPrevSpeed = 0;
    this.gliderUp = false;
    this.gliderAloft = 0;
    this.gliderHeight = 0;
    this.gliderClimb = 0;
    this.gliderBank = 0;
    this.gliderNose = 0;
    this.gliderEffort = 0;
    this.gliderPhase = 0;
    this.gliderWorking = true;
    this.gliderAge = 0;
    this.gliderPrevSpeed = 0;
    this.resetFeet();
    this.poseInit = false;
    this.poseTrans = null;
    this.posePrevDt = 1 / 60;
    this.lastMoveX = null;
    this.lastMoveY = null;
    this.prevStepDx = 0;
    this.prevStepDy = 0;
    this.lastMoveAt = 0;
    this.shakeEnergy = 0;
    this.floatFx.length = 0;
  }

  private spawnFx(kind: CatFloatFx['kind'], x: number, y: number, vx: number, vy: number, maxLife: number, size: number) {
    if (this.floatFx.length >= 44) this.floatFx.shift();
    this.floatFx.push({ kind, x, y, vx, vy, life: 0, maxLife, size });
  }

  private spawnSplashBurst(x: number, y: number, scale: number, includeBubbles: boolean, count = 6) {
    this.spawnFx('ripple', x, y, 0, 0, 680, 18 * scale);
    for (let i = 0; i < count; i++) {
      const spread = ((i / Math.max(1, count - 1)) - 0.5) * 2;
      this.spawnFx(
        'droplet',
        x + spread * 14 * scale,
        y - 4 * scale,
        spread * (52 + Math.random() * 28) * scale,
        -(92 + Math.random() * 48) * scale,
        560,
        (3.2 + Math.random() * 1.4) * scale,
      );
    }
    if (includeBubbles) {
      for (let i = 0; i < 4; i++) {
        this.spawnFx(
          'bubble',
          x + (i - 1.5) * 10 * scale,
          y - 6 * scale - (i % 2) * 5 * scale,
          (Math.random() - 0.5) * 24 * scale,
          -(34 + Math.random() * 22) * scale,
          920,
          (3.6 + Math.random() * 2.0) * scale,
        );
      }
    }
  }

  private spawnDustPuffs(x: number, y: number, scale: number, count = 3) {
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * CAT_TAU + Math.random() * 0.6;
      this.spawnFx(
        'dust',
        x + Math.cos(ang) * 12 * scale,
        y - 2 * scale + Math.sin(ang) * 4 * scale,
        Math.cos(ang) * (24 + Math.random() * 16) * scale,
        -(12 + Math.random() * 14) * scale,
        520,
        (5.5 + Math.random() * 2.8) * scale,
      );
    }
  }

  private clearIdleAction() {
    this.idleAction = 'none';
    this.idleActionUntil = 0;
  }

  private interruptRest(now: number, resetQuiet = true) {
    const wasResting =
      this.idleSeqStage === 'sleeping' ||
      this.idleSeqStage === 'lying' ||
      this.idleSeqStage === 'sitting' ||
      this.idleSeqStage === 'turning' ||
      this.sleepBlend > 0.25 ||
      this.lieDownActive;
    const prevStage = this.idleSeqStage;
    this.faceTurnTarget = null;
    this.lieDownActive = false;
    this.lieDownPhase = 0;
    if (prevStage !== 'settled' || wasResting) {
      this.idleSeqStage = 'settled';
      this.sleepBlend = 0;
      this.restAnchorX = -999;
      this.restAnchorY = -999;
      this.triggerPoseTransition(0.22);
    }
    if (resetQuiet) {
      this.quietSince = now;
    }
  }

  private triggerIdleAction(now: number, action?: Exclude<CatIdleAction, 'none'>) {
    const candidates: ReadonlyArray<Exclude<CatIdleAction, 'none'>> = [
      'chase-tail',
      'meow',
      'shake',
      'stretch',
    ];
    let chosen: Exclude<CatIdleAction, 'none'>;
    if (action) {
      chosen = action;
    } else {
      const pool = candidates.filter((c) => c !== this.lastIdleAction);
      chosen = pool[Math.floor(Math.random() * pool.length)] ?? 'meow';
    }
    if ((this.sleepBlend > 0.35 || this.lieDownActive || this.idleSeqStage === 'sleeping') && now >= this.wakeHopUntil) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    this.interruptRest(now, true);
    this.idleSeqStage = 'random';
    this.idleAction = chosen;
    this.lastIdleAction = chosen;
    this.idleActionStart = now;
    const isSpecialTrick =
      this.currentSpecies === 'shark' || this.currentSpecies === 'duck' || this.currentSpecies === 'clownfish';
    const duration = chosen === 'chase-tail'
      ? (isSpecialTrick ? 2200 : 1350)
      : chosen === 'stretch'
        ? (isSpecialTrick ? 2100 : 1200)
        : chosen === 'meow'
          ? (isSpecialTrick ? 1550 : 1150)
          : (isSpecialTrick ? 1950 : 1100);
    this.idleActionUntil = now + duration;
    this.idleActionDir = Math.random() >= 0.5 ? 1 : -1;
    this.lastIdleGlyphAt = 0;
    if (this.currentSpecies === 'duck' && chosen === 'chase-tail' && this.cx > -500) {
      this.spawnSplashBurst(this.cx, this.cy, 0.85, true, 5);
    } else if (this.currentSpecies === 'shark' && chosen === 'shake' && this.cx > -500) {
      this.spawnFx('ripple', this.cx, this.cy, 0, 0, 740, 20);
    }
    this.triggerPoseTransition(0.2);
  }

  onMove(x: number, y: number, now: number, scale: number) {
    const prevWasSleeping =
      this.sleepBlend > 0.35 ||
      this.lieDownActive ||
      this.idleSeqStage === 'sleeping' ||
      this.idleSeqStage === 'lying';

    if (this.lastMoveX !== null && this.lastMoveY !== null) {
      const dx = x - this.lastMoveX;
      const dy = y - this.lastMoveY;
      const dist = Math.hypot(dx, dy);
      const wakeAnchorDist = this.restAnchorX > -500 ? Math.hypot(x - this.restAnchorX, y - this.restAnchorY) : dist;
      const elapsed = Math.max(1, now - this.lastMoveAt);
      const movedEnough = dist > 4 * scale || (prevWasSleeping && wakeAnchorDist > 5 * scale);
      if (movedEnough) {
        if (prevWasSleeping && now >= this.wakeHopUntil) {
          this.wakeHopUntil = now + 260;
        }
        this.clearIdleAction();
        this.interruptRest(now, true);
      }
      if (elapsed < 350) {
        const instSpeed = (dist / Math.max(12, elapsed)) * 1000;
        this.pointerSpeed = this.pointerSpeed * 0.55 + Math.min(instSpeed, 1400 * scale) * 0.45;
      } else {
        this.pointerSpeed *= 0.35;
      }

      if (dist > 14 && elapsed < 140 && (this.prevStepDx !== 0 || this.prevStepDy !== 0)) {
        const prevMag = Math.hypot(this.prevStepDx, this.prevStepDy);
        if (prevMag > 10) {
          const cosTheta = (dx * this.prevStepDx + dy * this.prevStepDy) / (dist * prevMag);
          if (cosTheta < -0.35) {
            this.shakeEnergy += clampNumber(dist / 36, 0.7, 1.6);
            if (this.shakeEnergy >= 3.8 && now >= this.dizzyUntil) {
              this.dizzyUntil = now + 980;
              this.shakeEnergy = 0;
              const fxY = (this.cy > -500 ? this.cy : y) - 24 * scale;
              const fxX = this.cx > -500 ? this.cx : x;
              this.spawnFx('spark', fxX, fxY, -20 * scale, -32 * scale, 520, 4.2 * scale);
              this.spawnFx('spark', fxX, fxY, 20 * scale, -34 * scale, 520, 4.2 * scale);
            }
          }
        }
      }

      if (this.cx > -500 && dist > 1.5 && dist < 24 && now > this.dizzyUntil) {
        const dCat = Math.hypot(x - this.cx, y - (this.cy - 14 * scale));
        if (dCat < 28 * scale) {
          this.happyUntil = now + 850;
          if (now - this.lastHappyFxAt > 420) {
            this.lastHappyFxAt = now;
            this.spawnFx(
              'heart',
              this.cx + (Math.random() - 0.5) * 10 * scale,
              this.cy - 28 * scale,
              (Math.random() - 0.5) * 10,
              -24 * scale,
              900,
              6.5 * scale,
            );
          }
        }
      }

      if (dist > 4) {
        this.prevStepDx = dx;
        this.prevStepDy = dy;
      }
    }

    this.lastMoveX = x;
    this.lastMoveY = y;
    this.lastMoveAt = now;
  }

  private getEffectiveIdleEligibility(
    speed: number,
    rigVx: number,
    rigVz: number,
    isDizzy: boolean,
    isSwatting: boolean,
    isRolling: boolean,
    isHappy: boolean,
    pointerDown: boolean,
    scale: number,
  ): boolean {
    return (
      speed <= 16 * scale &&
      this.gaitMode === 'idle' &&
      Math.hypot(rigVx, rigVz * CAT_PERSP_WEIGHT) < 12 &&
      !isDizzy &&
      !isSwatting &&
      !isRolling &&
      !isHappy &&
      !pointerDown
    );
  }

  onClick(x: number, y: number, now: number, _scale: number, kind: CatClickKind = 'left') {
    this.clearIdleAction();
    this.interruptRest(now, true);
    if (this.sleepBlend > 0.35) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    if (this.gaitMode !== 'idle') {
      this.gaitMode = 'idle';
      this.stridePhase = 0;
    }
    this.scrollUntil = 0;
    this.rollActive = false;
    this.rollPhase = 0;
    this.rollVel = 0;
    this.rollSum = 0;
    this.rollBlend = 0;
    this.rollYawTarget = null;

    this.swatTargetX = x;
    this.swatTargetY = y;
    this.swatSplashIn = false;

    const fxX = this.cx > -500 ? this.cx : x;
    const fxY = this.cy > -500 ? this.cy : y;
    if (this.currentSpecies === 'clownfish') {
      for (let i = 0; i < 3; i++) {
        this.spawnFx(
          'bubble',
          fxX + (i - 1) * 9,
          fxY - 14 - i * 4,
          (Math.random() - 0.5) * 18,
          -28 - i * 8,
          950,
          4.2 + (i % 2) * 1.4,
        );
      }
      if (kind === 'both') {
        this.spawnFx('spark', fxX, fxY - 24, 0, -28, 520, 6.0);
      }
    } else if (this.currentSpecies === 'shark') {
      if (kind === 'both') {
        // Breach leap splash burst (pond + spray droplets; minimal bubbles so silhouette stays crisp)
        this.spawnSplashBurst(fxX, fxY, _scale, false, 7);
        this.spawnFx('bubble', fxX - 18 * _scale, fxY - 8 * _scale, -12 * _scale, -26 * _scale, 820, 3.6 * _scale);
        this.spawnFx('bubble', fxX + 20 * _scale, fxY - 6 * _scale, 14 * _scale, -22 * _scale, 760, 3.2 * _scale);
      } else {
        // Torpedo lunge bite impact (crisp splash droplets + bold wake ripple + amber spark at jaws)
        this.spawnFx('ripple', fxX, fxY + 2 * _scale, 0, 0, 620, 18 * _scale);
        this.spawnFx('droplet', fxX + Math.sin(this.yaw) * 18 * _scale, fxY - 10 * _scale, Math.sin(this.yaw) * 52 * _scale, -74 * _scale, 520, 4.2 * _scale);
        this.spawnFx('droplet', fxX + Math.sin(this.yaw) * 10 * _scale, fxY - 12 * _scale, -Math.sin(this.yaw) * 34 * _scale, -68 * _scale, 500, 3.8 * _scale);
        this.spawnFx('droplet', fxX + Math.sin(this.yaw) * 24 * _scale, fxY - 14 * _scale, Math.sin(this.yaw) * 28 * _scale, -86 * _scale, 540, 3.4 * _scale);
        this.spawnFx('spark', fxX + Math.sin(this.yaw) * 28 * _scale, fxY - 18 * _scale, 0, -10 * _scale, 520, 8.2 * _scale);
      }
    } else if (this.currentSpecies === 'duck') {
      if (kind === 'both') {
        this.spawnDustPuffs(fxX, fxY, _scale, 3);
        this.spawnFx('spark', fxX, fxY - 30 * _scale, 0, -18 * _scale, 520, 6.2 * _scale);
      } else {
        this.spawnFx('spark', fxX + Math.sin(this.yaw) * 22 * _scale, fxY - 6 * _scale, Math.sin(this.yaw) * 14 * _scale, -18 * _scale, 460, 7.2 * _scale);
      }
    }

    if (!this.swatActive) {
      this.swatActive = true;
      this.swatKind = kind;
      this.swatPhase = 0;
      this.swatHit = false;
      this.swatSide = kind === 'right' ? -1 : 1;
      this.swatQueue.length = 0;
      this.triggerPoseTransition(0.13);
      return;
    }

    if (this.swatQueue.length < 3) {
      this.swatQueue.push(kind);
    } else {
      this.swatQueue[2] = kind;
    }
  }

  onScroll(deltaX: number, deltaY: number, now: number, _scale: number) {
    const primaryDelta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (!Number.isFinite(primaryDelta) || Math.abs(primaryDelta) < 0.5) {
      return;
    }
    this.clearIdleAction();
    this.interruptRest(now, true);
    if (this.sleepBlend > 0.35 && now >= this.wakeHopUntil) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    this.swatActive = false;
    this.swatQueue.length = 0;
    this.scrollDir = primaryDelta >= 0 ? 1 : -1;
    this.scrollAccum += Math.abs(primaryDelta);
    this.scrollUntil = now + 160;
  }

  private drawFloatFx(ctx: CanvasRenderingContext2D, alphaFactor: number, rgb: Rgb, _hiRgb: Rgb) {
    if (this.floatFx.length === 0) return;
    ctx.save();
    for (const fx of this.floatFx) {
      const p = clampNumber(fx.life / fx.maxLife, 0, 1);
      const a = Math.sin((1 - p) * Math.PI * 0.85) * alphaFactor;
      if (fx.kind === 'z') {
        const fontSize = Math.round(fx.size * (0.85 + p * 0.45));
        ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2.2, fontSize * 0.22);
        ctx.strokeStyle = rgba([30, 41, 59], a * 0.92);
        const ch = p > 0.45 ? 'Z' : 'z';
        if (typeof ctx.strokeText === 'function') {
          ctx.strokeText(ch, fx.x, fx.y);
        }
        ctx.fillStyle = rgba([232, 242, 255], a * 0.98);
        ctx.fillText(ch, fx.x, fx.y);
      } else if (fx.kind === 'heart') {
        const r = fx.size * (0.7 + p * 0.3);
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y + r * 0.35);
        ctx.bezierCurveTo(fx.x - r, fx.y - r * 0.25, fx.x - r * 0.5, fx.y - r, fx.x, fx.y - r * 0.35);
        ctx.bezierCurveTo(fx.x + r * 0.5, fx.y - r, fx.x + r, fx.y - r * 0.25, fx.x, fx.y + r * 0.35);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = rgba([74, 52, 82], a * 0.82);
        ctx.stroke();
        ctx.fillStyle = rgba([255, 148, 178], a * 0.96);
        ctx.fill();
      } else if (fx.kind === 'bubble') {
        const r = fx.size * (0.72 + 0.35 * p);
        ctx.strokeStyle = rgba([108, 159, 196], a * 0.95);
        ctx.fillStyle = rgba([224, 246, 255], a * 0.44);
        ctx.lineWidth = Math.max(1.3, r * 0.26);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = rgba([255, 255, 255], a * 0.92);
        ctx.beginPath();
        ctx.arc(fx.x - r * 0.32, fx.y - r * 0.32, Math.max(0.9, r * 0.24), 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'dust') {
        // Multi-lobe radial-gradient soft dust puff cloud (no hard circles or donuts!)
        const r = fx.size * (0.95 + 0.65 * p);
        const da = (1 - p) * (1 - p) * 0.72 * alphaFactor;
        const drawLobe = (ox: number, oy: number, lr: number) => {
          const lx = fx.x + ox * r;
          const ly = fx.y + oy * r;
          const g = typeof ctx.createRadialGradient === 'function'
            ? ctx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr)
            : null;
          if (g) {
            g.addColorStop(0, rgba([244, 236, 224], da));
            g.addColorStop(0.65, rgba([210, 196, 178], da * 0.55));
            g.addColorStop(1, rgba([210, 196, 178], 0));
            ctx.fillStyle = g;
          } else {
            ctx.fillStyle = rgba([226, 214, 198], da * 0.65);
          }
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();
        };
        drawLobe(0, 0, r * 1.1);
        drawLobe(-0.55, 0.18, r * 0.78);
        drawLobe(0.58, 0.10, r * 0.72);
      } else if (fx.kind === 'note') {
        // Crisp vivid emerald-green eighth note (no purple/lavender tint!)
        const r = fx.size * (0.82 + 0.25 * p);
        ctx.strokeStyle = rgba([6, 95, 70], a * 0.96);
        ctx.fillStyle = rgba([52, 211, 153], a * 0.98);
        ctx.lineWidth = 1.9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.ellipse(fx.x - r * 0.28, fx.y + r * 0.35, r * 0.50, r * 0.36, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fx.x + r * 0.16, fx.y + r * 0.24);
        ctx.lineTo(fx.x + r * 0.16, fx.y - r * 0.85);
        ctx.quadraticCurveTo(fx.x + r * 0.82, fx.y - r * 0.65, fx.x + r * 0.64, fx.y - r * 0.14);
        ctx.stroke();
      } else if (fx.kind === 'bang') {
        const r = fx.size * (0.8 + 0.25 * Math.sin(p * Math.PI));
        ctx.font = `900 ${Math.round(r * 1.9)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = rgba([74, 52, 82], a * 0.92);
        if (typeof ctx.strokeText === 'function') {
          ctx.strokeText('!', fx.x, fx.y);
        }
        ctx.fillStyle = rgba([255, 213, 138], a * 0.98);
        ctx.fillText('!', fx.x, fx.y);
      } else if (fx.kind === 'ripple') {
        // Soft tapering water wake ring (no oversized bright lasso loops!)
        const rx = fx.size * (0.45 + p * 0.85);
        const ry = rx * CAT_SIN_EL;
        const ra = Math.pow(1 - p, 1.55) * 0.60 * alphaFactor;
        ctx.strokeStyle = rgba([198, 236, 249], ra);
        ctx.lineWidth = Math.max(0.9, (1 - p) * 2.1);
        ctx.beginPath();
        ctx.ellipse(fx.x, fx.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.kind === 'droplet') {
        const r = fx.size * (1 - p * 0.35);
        ctx.fillStyle = rgba([166, 221, 243], a * 0.95);
        ctx.strokeStyle = rgba([108, 159, 196], a * 0.85);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, Math.max(0.8, r), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(mixRgb(rgb, [255, 222, 102], 0.78), a * 0.98);
        drawFourPointStar(ctx, fx.x, fx.y, fx.size * (1 - p * 0.32));
      }
    }
    ctx.restore();
  }

  render(rc: EffectRenderContext, coatId: CursorPetCoat, speciesId: CursorPetSpecies = 'cat'): boolean {
    if (!rc.pointerInside && this.floatFx.length === 0) {
      return false;
    }

    if (speciesId !== this.currentSpecies) {
      this.currentSpecies = speciesId;
      this.resetFeet();
      this.triggerPoseTransition(0.2);
    }
    const spec = getPetSpeciesSpec(speciesId);

    const sec = rc.dtMs / 1000;
    const rigScale = 0.54 * rc.scale;
    const minX = 28 * rc.scale;
    const maxX = Math.max(minX + 1, rc.width - 28 * rc.scale);
    const minY = 42 * rc.scale;
    const maxY = Math.max(minY + 1, rc.height - 14 * rc.scale);

    if (rc.pointerInside && this.cx < -500) {
      this.cx = clampNumber(rc.pointerX - 26 * rc.scale, minX, maxX);
      this.cy = clampNumber(rc.pointerY - 12 * rc.scale, minY, maxY);
      this.yaw = Math.atan2(rc.pointerX - this.cx, (rc.pointerY - this.cy) / Math.max(0.45, CAT_SIN_EL));
      this.desiredYaw = this.yaw;
      this.yawVel = 0;
      this.yawSpinDir = 0;
      this.prevYaw = this.yaw;
      this.headYaw = 0;
      this.resetFeet();
      this.quietSince = rc.now;
      this.nextBlinkAt = rc.now + 2200;
      this.nextEarTwitchAt = rc.now + 1700;
    } else if (this.cx > -500) {
      this.cx = clampNumber(this.cx, minX, maxX);
      this.cy = clampNumber(this.cy, minY, maxY);
    }

    for (let i = this.floatFx.length - 1; i >= 0; i--) {
      const fx = this.floatFx[i];
      fx.life += rc.dtMs;
      if (fx.life >= fx.maxLife) {
        this.floatFx.splice(i, 1);
        continue;
      }
      fx.x += fx.vx * sec;
      fx.y += fx.vy * sec;
      if (fx.kind === 'droplet') {
        fx.vy += 290 * sec;
      } else if (fx.kind === 'dust') {
        fx.vx *= Math.pow(0.88, rc.dt);
        fx.vy *= Math.pow(0.92, rc.dt);
      }
    }

    if (!rc.pointerInside || this.cx < -500) {
      this.drawFloatFx(rc.ctx, rc.alphaFactor, rc.rgb, rc.hiRgb);
      return this.floatFx.length > 0;
    }

    this.shakeEnergy *= Math.pow(0.9, rc.dt);

    if (rc.now >= this.nextBlinkAt) {
      this.blinkUntil = rc.now + 135;
      this.nextBlinkAt = rc.now + 2400 + Math.random() * 2400;
    }
    if (rc.now >= this.nextEarTwitchAt) {
      this.earTwitchUntil = rc.now + 220;
      this.nextEarTwitchAt = rc.now + 2200 + Math.random() * 2600;
    }

    if (sec > 0) {
      this.scrollRate += (this.scrollAccum / Math.max(0.008, sec) - this.scrollRate) * (1 - Math.exp(-sec / 0.14));
      this.scrollAccum = 0;
    }
    const scrollWheelActive = rc.now < this.scrollUntil;
    if (scrollWheelActive && !this.rollActive && rc.now >= this.dizzyUntil) {
      this.rollActive = true;
      this.rollPhase = 0;
      this.rollVel = 0;
      this.rollSum = 0;
      this.triggerPoseTransition(0.15);
      if (Math.hypot(this.vx, this.vy) < 20 * rc.scale && Math.hypot(rc.pointerX - this.cx, rc.pointerY - this.cy) <= 34 * rc.scale) {
        this.rollYawTarget = (65 * CAT_DEG) * (Math.sin(this.yaw) >= 0 ? 1 : -1);
      }
    }
    if (this.rollActive) {
      const pxBlend = smoothstep01(250, 4500, this.scrollRate);
      const activeRate = 1.15 + (3.0 - 1.15) * pxBlend;
      const finishRate = Math.max(Math.abs(this.rollVel), 3.3);
      const targetVel = scrollWheelActive
        ? this.scrollDir * activeRate
        : (Math.sign(this.rollVel) || this.scrollDir) * finishRate;
      this.rollVel += (targetVel - this.rollVel) * (1 - Math.exp(-sec / 0.07));
      const prevRel = this.rollPhase - 0.9;
      this.rollPhase += this.rollVel * sec;
      this.rollSum += Math.abs(this.rollVel) * sec;
      const nextRel = this.rollPhase - 0.9;
      const crossedUp = Math.floor(prevRel) !== Math.floor(nextRel);
      if (!scrollWheelActive && crossedUp && this.rollSum > 0.6) {
        this.rollPhase = 0.9;
        this.rollVel = 0;
        this.rollActive = false;
        this.triggerPoseTransition(0.26);
      }
      this.rollBlend += (1 - this.rollBlend) * (1 - Math.exp(-sec / 0.045));
    } else if (this.rollBlend > 0.004) {
      this.rollBlend += (0 - this.rollBlend) * (1 - Math.exp(-sec / 0.075));
      if (this.rollBlend <= 0.004) {
        this.rollBlend = 0;
        this.rollPhase = 0;
      }
    } else {
      this.rollBlend = 0;
      this.rollPhase = 0;
    }

    const isRolling = this.rollActive || this.rollBlend > 0.015;
    if (this.swatActive && !isRolling && rc.now >= this.dizzyUntil) {
      const clipDurSec = this.swatKind === 'both' ? 0.52 : 0.42;
      const chainBoost = this.swatQueue.length > 0 ? 1.7 : 1;
      const phaseRate = (this.swatPhase < PAW_HIT_PHASE ? chainBoost : chainBoost * 1.25) / clipDurSec;
      this.swatPhase += sec * phaseRate;
      if (this.swatPhase >= PAW_HIT_PHASE && !this.swatHit) {
        this.swatHit = true;
        this.swatHitX = this.cx;
        this.swatHitY = this.cy;
      }
      if (this.swatQueue.length > 0 && this.swatHit && this.swatPhase > PAW_HIT_PHASE + 0.08) {
        const nextKind = this.swatQueue.shift()!;
        this.swatKind = nextKind;
        this.swatSide = nextKind === 'right' ? -1 : 1;
        this.swatPhase = 0.1;
        this.swatHit = false;
      }
      if (this.swatPhase >= 1) {
        this.swatActive = false;
        this.swatPhase = 0;
        this.swatHit = false;
      }
    } else if (isRolling) {
      this.swatActive = false;
      this.swatQueue.length = 0;
    }

    const isDizzy = rc.now < this.dizzyUntil && !isRolling;
    const isSwatting = this.swatActive && !isRolling && !isDizzy;
    const isHappy = rc.now < this.happyUntil && !isRolling;

    const directDx = rc.pointerX - this.cx;
    const directDy = rc.pointerY - this.cy;
    const directDist = Math.hypot(directDx, directDy);

    const reachPx = CAT_REACH_RIG * rigScale;
    const stopDist = Math.max(22 * rc.scale, reachPx);
    this.pointerSpeed *= Math.pow(directDist > stopDist ? 0.93 : 0.80, rc.dt);

    const normPointerFast = clampNumber((this.pointerSpeed - 185 * rc.scale) / Math.max(1, 320 * rc.scale), 0, 1);
    const distUrgency = clampNumber((directDist - 155 * rc.scale) / Math.max(1, 145 * rc.scale), 0, 1);
    const sprintIntent = Math.max(normPointerFast, distUrgency);

    const prevCx = this.cx;
    const prevCy = this.cy;

    if (!isDizzy && directDist > stopDist) {
      this.clearIdleAction();
      if (this.idleSeqStage === 'sleeping' || this.idleSeqStage === 'lying') {
        if (rc.now >= this.wakeHopUntil) {
          this.wakeHopUntil = rc.now + 260;
        }
      }
      this.interruptRest(rc.now, true);
      const chaseExcess = directDist - stopDist;
      const pointerDrive = clampNumber((this.pointerSpeed - 140 * rc.scale) / Math.max(1, 280 * rc.scale), 0, 1);
      const distDrive = smoothstep01(72 * rc.scale, 180 * rc.scale, chaseExcess);
      const sprintDrive = Math.max(pointerDrive, distDrive);
      const walkApproachSpeed = clampNumber(56 * rc.scale + chaseExcess * 0.42, 56 * rc.scale, 86 * rc.scale);
      const runSpeed = (180 + 235 * sprintDrive) * rc.scale;
      const speedCap = walkApproachSpeed + (runSpeed - walkApproachSpeed) * smoothstep01(0.14, 0.58, sprintDrive);
      const pull = Math.min(speedCap, Math.max(56 * rc.scale, chaseExcess * 5.5));
      const inv = 1 / directDist;
      const desiredVx = directDx * inv * pull;
      const desiredVy = directDy * inv * pull;
      if (spec.locomotion === 'swimmer') {
        // Pitterpat swim.rs hydrodynamic thrust, coast & lateral slip
        const isPred = spec.isPredatorSwimmer === true;
        const maxSpd = (isPred ? 320 : 265) * rc.scale;
        const thrust = (isPred ? 560 : 660) * rc.scale;
        const slipRate = isPred ? 5.0 : 6.0;
        const alongX = Math.sin(this.yaw);
        const alongY = Math.cos(this.yaw) * CAT_SIN_EL;
        const alongLen = Math.hypot(alongX, alongY) || 1;
        const ux = alongX / alongLen;
        const uy = alongY / alongLen;
        const aheadSpd = this.vx * ux + this.vy * uy;
        const slipX = this.vx - ux * aheadSpd;
        const slipY = this.vy - uy * aheadSpd;
        const courseAng = Math.atan2(directDx, directDy / Math.max(0.45, CAT_SIN_EL));
        const align = Math.pow(Math.max(0, Math.cos(wrapAngle(courseAng - this.yaw))), 1.25);
        const goalSpd = Math.min(maxSpd, Math.max(72 * rc.scale, chaseExcess * 3.4)) * align;
        if (aheadSpd > goalSpd * 1.03) this.swimKicking = false;
        else if (aheadSpd < goalSpd * 0.86) this.swimKicking = true;
        const nextAhead = goalSpd > aheadSpd
          ? Math.min(goalSpd * 1.04, aheadSpd + (this.swimKicking ? thrust : 0) * sec)
          : goalSpd + (aheadSpd - goalSpd) * Math.exp(-sec * (isPred ? 1.5 : 2.2));
        const slipDecay = Math.exp(-sec * slipRate);
        this.vx = ux * nextAhead + slipX * slipDecay;
        this.vy = uy * nextAhead + slipY * slipDecay;
      } else {
        const steer = 1 - Math.exp(-sec / 0.055);
        this.vx += (desiredVx - this.vx) * steer;
        this.vy += (desiredVy - this.vy) * steer;
      }
    } else if (spec.locomotion === 'swimmer') {
      // Swimmers glide softly from cruising speeds, then settle crisply into hover near stop
      const curSpd = Math.hypot(this.vx, this.vy);
      const baseStopRate = spec.isPredatorSwimmer ? 3.4 : 4.2;
      const stopRate = curSpd < 52 * rc.scale ? 12.0 : baseStopRate;
      const glideBrake = Math.exp(-sec * stopRate);
      this.vx *= glideBrake;
      this.vy *= glideBrake;
      if (Math.hypot(this.vx, this.vy) < 3.5 * rc.scale) {
        this.vx = 0;
        this.vy = 0;
      }
    } else {
      const brake = Math.exp(-sec / 0.032);
      this.vx *= brake;
      this.vy *= brake;
    }

    // Shark CIRCLE trick gently orbits in place around pointer without fleeing past stopDist & cancelling itself!
    if (speciesId === 'shark' && this.idleAction === 'chase-tail' && this.idleSeqStage === 'random') {
      const orbitR = Math.min(13, stopDist * 0.55) * rc.scale;
      this.cx = clampNumber(rc.pointerX + Math.cos(this.yaw) * orbitR, minX, maxX);
      this.cy = clampNumber(rc.pointerY + Math.sin(this.yaw) * orbitR * CAT_SIN_EL, minY, maxY);
      this.vx = 0;
      this.vy = 0;
    }

    if (this.faceTurnTarget !== null && this.idleSeqStage !== 'turning' && !isDizzy && !isSwatting && !isRolling && directDist <= stopDist) {
      const orbitDx = rc.pointerX - stopDist * Math.sin(this.yaw) - this.cx;
      const orbitDy = (rc.pointerY - stopDist * Math.cos(this.yaw) * CAT_SIN_EL) - this.cy;
      const orbD = Math.hypot(orbitDx, orbitDy / Math.max(0.25, CAT_SIN_EL));
      if (orbD > 1e-4) {
        const maxStepPx = 700 * rigScale * sec;
        const k = Math.min(1, maxStepPx / orbD);
        this.cx = clampNumber(this.cx + orbitDx * k, minX, maxX);
        this.cy = clampNumber(this.cy + orbitDy * k, minY, maxY);
      }
    } else {
      this.cx = clampNumber(this.cx + this.vx * sec, minX, maxX);
      this.cy = clampNumber(this.cy + this.vy * sec, minY, maxY);
    }

    const actualVx = sec > 0.0005 ? (this.cx - prevCx) / sec : this.vx;
    const actualVy = sec > 0.0005 ? (this.cy - prevCy) / sec : this.vy;
    const speed = Math.hypot(this.vx, this.vy);
    const rigVx = actualVx / Math.max(0.1, rigScale);
    const rigVz = actualVy / Math.max(0.1, rigScale * CAT_SIN_EL);

    // Idle State Machine: chase/run/walk -> settled -> random action -> turn -> sit -> lieDown -> sleep (final)
    const sharkCircleActive = speciesId === 'shark' && this.idleAction === 'chase-tail' && this.idleSeqStage === 'random';
    const isIdleEligible = sharkCircleActive || this.getEffectiveIdleEligibility(
      speed,
      rigVx,
      rigVz,
      isDizzy,
      isSwatting,
      isRolling,
      isHappy,
      rc.pointerDown,
      rc.scale,
    );

    if (!isIdleEligible) {
      if (this.idleAction !== 'none') {
        this.clearIdleAction();
        this.triggerPoseTransition(0.2);
      }
      if (isDizzy || isSwatting || isRolling || rc.pointerDown) {
        this.interruptRest(rc.now, true);
      }
    } else if (this.idleSeqStage === 'settled') {
      if (rc.now - this.quietSince >= 500) {
        this.triggerIdleAction(rc.now);
      }
    } else if (this.idleSeqStage === 'random') {
      if (this.idleAction !== 'none' && rc.now >= this.idleActionUntil) {
        this.idleAction = 'none';
        this.idleActionUntil = 0;
        const targetFace = pickRestFacingYaw(this.yaw, rc.pointerX, rc.pointerY, rc.scale, rc.width, rc.height);
        if (Math.abs(wrapAngle(targetFace - this.yaw)) > 0.14) {
          this.faceTurnTarget = targetFace;
          this.idleSeqStage = 'turning';
          this.triggerPoseTransition(0.22);
        } else {
          this.idleSeqStage = 'sitting';
          this.lieDownActive = true;
          this.lieDownPhase = 0;
          this.triggerPoseTransition(0.18);
        }
      }
    } else if (this.idleSeqStage === 'turning') {
      if (this.faceTurnTarget === null) {
        this.idleSeqStage = 'sitting';
        this.lieDownActive = true;
        this.lieDownPhase = 0;
        this.triggerPoseTransition(0.18);
      }
    } else if (this.idleSeqStage === 'sitting' || this.idleSeqStage === 'lying') {
      if (!this.lieDownActive) {
        this.lieDownActive = true;
        this.lieDownPhase = 0;
        this.triggerPoseTransition(0.18);
      }
      this.lieDownPhase = clampNumber(this.lieDownPhase + sec / LIE_DOWN_DURATION_SEC, 0, 1);
      if (this.lieDownPhase >= 1) {
        this.lieDownPhase = 1;
        this.lieDownActive = false;
        this.sleepBlend = 1;
        this.idleSeqStage = 'sleeping';
        this.sleepStartedAt = rc.now;
        this.restAnchorX = rc.pointerX;
        this.restAnchorY = rc.pointerY;
        this.triggerPoseTransition(0.08);
      } else if (this.lieDownPhase >= LIE_DOWN_SIT_AT && this.idleSeqStage !== 'lying') {
        this.idleSeqStage = 'lying';
      }
    }

    const activeIdle = this.idleAction;
    const smoothBell = (inEnd: number, outStart: number, p: number): number =>
      smoothstep01(0, inEnd, p) * (1 - smoothstep01(outStart, 1, p));
    const idleActionP = activeIdle !== 'none'
      ? clampNumber((rc.now - this.idleActionStart) / Math.max(1, this.idleActionUntil - this.idleActionStart), 0, 1)
      : 0;
    const chaseTailMix = activeIdle === 'chase-tail' ? smoothBell(0.18, 0.72, idleActionP) : 0;
    const meowMix = activeIdle === 'meow' ? smoothBell(0.16, 0.70, idleActionP) : 0;
    const shakeIdleMix = activeIdle === 'shake'
      ? smoothstep01(0, 0.16, idleActionP) * (1 - smoothstep01(0.55, 0.88, idleActionP))
      : 0;
    const stretchIdleMix = activeIdle === 'stretch'
      ? smoothstep01(0, 0.18, idleActionP) * (1 - smoothstep01(0.55, 0.88, idleActionP))
      : 0;

    // 2.5D Desired Heading + Reference Second-Order Critically Damped Yaw Spring (turnFreq = 21, turnMax = 17)
    const dirDxRig = directDx / Math.max(0.1, rigScale);
    const dirDzRig = directDy / Math.max(0.1, rigScale * CAT_SIN_EL);
    const effPtrSpdRig = Math.hypot(rigVx, rigVz * CAT_PERSP_WEIGHT);
    const leadSec = (0.045 + (0.115 - 0.045) * smoothstep01(150, 420, effPtrSpdRig)) * (1 - this.rollBlend);
    const leadX = dirDxRig + rigVx * leadSec;
    const leadZ = dirDzRig + rigVz * leadSec;
    const isIdleSpinner = shouldSpinForIdleAction(speciesId, activeIdle);
    const shouldYawSpin = chaseTailMix > 0.02 && isIdleSpinner;

    if (shouldYawSpin) {
      const spinVel = this.idleActionDir * (speciesId === 'rabbit' ? 4.8 : 5.6) * chaseTailMix;
      this.yaw = wrapAngle(this.yaw + spinVel * sec);
      this.desiredYaw = this.yaw;
      this.yawVel = spinVel;
      this.faceTurnTarget = null;
      this.rollYawTarget = null;
    } else if (isSwatting) {
      const clickDx = this.swatTargetX - this.cx;
      const clickDy = this.swatTargetY - this.cy;
      if (Math.hypot(clickDx, clickDy) > 2 * rc.scale) {
        this.desiredYaw = Math.atan2(clickDx, clickDy / Math.max(0.45, CAT_SIN_EL));
      }
      this.faceTurnTarget = null;
      this.rollYawTarget = null;
    } else if (this.rollYawTarget !== null) {
      const maxRollStep = ((260 * CAT_DEG) / Math.max(0.45, rc.scale)) * sec;
      const dYaw = wrapAngle(this.rollYawTarget - this.desiredYaw);
      this.desiredYaw = wrapAngle(this.desiredYaw + clampNumber(dYaw, -maxRollStep, maxRollStep));
      if (Math.abs(wrapAngle(this.rollYawTarget - this.yaw)) < 0.03 && !this.rollActive && this.rollBlend < 0.05) {
        this.rollYawTarget = null;
      }
    } else if (this.faceTurnTarget !== null) {
      const remYaw = wrapAngle(this.faceTurnTarget - this.yaw);
      const dDesired = wrapAngle(this.faceTurnTarget - this.desiredYaw);
      const maxFaceStep = clampNumber(0.55 + Math.abs(remYaw) * 3.1, 0.55, 3.8) * sec;
      this.desiredYaw = wrapAngle(this.desiredYaw + clampNumber(dDesired, -maxFaceStep, maxFaceStep));
      let turningFeetBusy = false;
      for (const k of CAT_LEG_KEYS) {
        if (this.feet[k]?.step) {
          turningFeetBusy = true;
          break;
        }
      }
      if (Math.abs(remYaw) < 0.03 && Math.abs(this.yawVel) < 0.55 && !turningFeetBusy) {
        this.desiredYaw = this.faceTurnTarget;
        this.effRigSpeed = 0;
        this.faceTurnTarget = null;
        if (this.idleSeqStage === 'turning') {
          this.idleSeqStage = 'sitting';
          this.lieDownActive = true;
          this.lieDownPhase = 0;
          this.triggerPoseTransition(0.18);
        }
      }
    } else if (
      this.idleSeqStage !== 'sitting' &&
      this.idleSeqStage !== 'lying' &&
      this.idleSeqStage !== 'sleeping' &&
      (this.gaitMode !== 'idle' ||
        Math.hypot(leadX, leadZ) > (0.45 + (0.2 - 0.45) * smoothstep01(150, 420, effPtrSpdRig)) * CAT_REACH_RIG)
    ) {
      if (directDist > stopDist * 0.45 || speed > 12 * rc.scale) {
        this.desiredYaw = Math.atan2(leadX, leadZ);
      }
    }

    if (!shouldYawSpin) {
      const yawSub = Math.min(10, Math.max(1, Math.ceil(sec / 0.005)));
      const yh = sec / yawSub;
      for (let yi = 0; yi < yawSub; yi++) {
        let qErr = wrapAngle(this.desiredYaw - this.yaw);
        if (Math.abs(qErr) > 2.6 && this.yawSpinDir === 0) {
          this.yawSpinDir = Math.sin(this.yaw) > 0 ? -1 : 1;
        }
        if (Math.abs(qErr) > 2.4 && this.yawSpinDir !== 0 && Math.sign(qErr) !== this.yawSpinDir) {
          qErr += CAT_TAU * this.yawSpinDir;
        } else {
          this.yawSpinDir = Math.abs(qErr) > 0.6 ? Math.sign(qErr) : 0;
        }
        const turnAccel = 21 * 21 * qErr - 2 * 21 * this.yawVel;
        this.yawVel = clampNumber(this.yawVel + turnAccel * yh, -17, 17);
        this.yaw = wrapAngle(this.yaw + this.yawVel * yh);
      }
    }

    // Forward/lateral locomotion projection + reference gait state machine (walkOn=20 / walkOff=9 / runOn=185 / runOff=130)
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = Math.sin(this.yaw);
    const fwdRigSpd = rigVx * sinYaw + rigVz * cosYaw;
    const latRigSpd = 0.45 * (rigVx * cosYaw - rigVz * sinYaw);
    const bodyRigMag = Math.hypot(rigVx, rigVz);
    const rawGroundRigSpeed = this.idleSeqStage === 'turning' || this.faceTurnTarget !== null
      ? 0
      : Math.hypot(fwdRigSpd, latRigSpd);
    this.effRigSpeed += (rawGroundRigSpeed - this.effRigSpeed) * (1 - Math.exp(-sec / 0.045));
    const speedMetric = this.effRigSpeed * Math.hypot(sinYaw, cosYaw * CAT_PERSP_WEIGHT);

    const inGaitOwner = !isDizzy && !isSwatting && !isRolling && !this.lieDownActive && this.sleepBlend < 0.25 && chaseTailMix < 0.02 && this.idleSeqStage !== 'turning' && this.idleSeqStage !== 'sitting' && this.idleSeqStage !== 'sleeping' && this.idleSeqStage !== 'lying';
    if (inGaitOwner) {
      const prevMode = this.gaitMode;
      const runEnterSpeed = spec.hasFlight ? 152 : 215;
      const runExitSpeed = spec.hasFlight ? 105 : 175;
      const sprintBypass = spec.hasFlight && (directDist > 92 * rc.scale || sprintIntent > 0.45);
      this.walkOffHold = speedMetric < 22 ? this.walkOffHold + sec : 0;
      if (this.gaitMode === 'run') {
        if (speedMetric < runExitSpeed && !sprintBypass) {
          this.gaitMode = speedMetric < 22 ? 'idle' : 'walk';
        }
      } else if (speedMetric > runEnterSpeed || (sprintIntent > 0.65 && speedMetric > 145) || (sprintBypass && speedMetric > 62)) {
        this.runOnHold += sec;
        const holdReq = spec.hasFlight ? 0.02 : 0.07 * (1 - smoothstep01(215, 300, speedMetric));
        if (this.runOnHold > holdReq || sprintIntent > 0.72 || sprintBypass) {
          this.gaitMode = 'run';
        }
      } else if (this.gaitMode === 'walk') {
        if (this.walkOffHold > 0.02) {
          this.gaitMode = 'idle';
        }
      } else if (speedMetric > 22 && this.faceTurnTarget === null) {
        this.gaitMode = 'walk';
      }
      if (speedMetric <= runEnterSpeed && sprintIntent <= 0.65 && !sprintBypass) {
        this.runOnHold = 0;
      }
      if (this.gaitMode !== prevMode) {
        const rootRigX = this.cx / Math.max(0.1, rigScale);
        const rootRigZ = this.cy / Math.max(0.1, rigScale * CAT_SIN_EL);
        if (this.gaitMode === 'idle') {
          this.stridePhase = 0;
          this.triggerPoseTransition(0.21);
        } else {
          this.stridePhase = findClosestGaitPhase(this.gaitMode, this.feet, rootRigX, rootRigZ, this.yaw);
          this.triggerPoseTransition(prevMode === 'idle' ? 0.16 : 0.14);
        }
      }
    } else if (this.gaitMode !== 'idle') {
      this.gaitMode = 'idle';
      this.stridePhase = 0;
      this.triggerPoseTransition(0.21);
    }

    const isMoving = (this.gaitMode !== 'idle' || speed > 16 * rc.scale) && this.idleSeqStage !== 'turning';
    if (isMoving) {
      this.interruptRest(rc.now, true);
    }

    const targetRunBlend = this.gaitMode === 'run'
      ? 1
      : this.gaitMode === 'walk'
        ? clampNumber(Math.max(sprintIntent * 0.35, (speedMetric - 165) / 75), 0, 0.55)
        : 0;
    const runEase = targetRunBlend > this.runBlend
      ? 1 - Math.pow(0.76, rc.dt)
      : 1 - Math.pow(0.86, rc.dt);
    this.runBlend += (targetRunBlend - this.runBlend) * runEase;
    const runBlend = this.runBlend;

    // Advance gait cycle briskly matched to speed (never enter slow motion during approach or sharp turns)
    let strideStretch = 1;
    let targetRunBounce = 0;
    this.airFactor = 0;
    if (shouldYawSpin) {
      this.stridePhase = (this.stridePhase + sec * 2.4 * chaseTailMix) % 1;
    } else if (this.gaitMode !== 'idle') {
      const isRunMode = this.gaitMode === 'run';
      const gaitStride = isRunMode ? 100 : 40;
      const baseRate = isRunMode ? 4.6 : 3.5;
      const easeDenom = isRunMode ? 2.9 : 2.4;
      const maxStretch = 1.32 + (1.8 - 1.32) * Math.pow(cosYaw, 4);
      strideStretch = clampNumber(this.effRigSpeed / (gaitStride * easeDenom), 1, maxStretch);
      const turnFloor = Math.abs(this.yawVel) * 0.14;
      const rawRate = (Math.abs(fwdRigSpd) > 0.4 * bodyRigMag ? fwdRigSpd : Math.sign(fwdRigSpd) * Math.min(24, bodyRigMag)) / (gaitStride * strideStretch);
      let cycRate = Math.abs(rawRate) < turnFloor ? turnFloor : rawRate;
      const maxCycRate = baseRate * 1.02;
      this.airFactor = isRunMode ? smoothstep01(1, 1.25, Math.abs(cycRate) / maxCycRate) : 0;
      if (isRunMode && this.airFactor > 0) {
        const boostRatio = clampNumber(Math.abs(cycRate) / maxCycRate, 1, 4);
        const airU = sampleGallopAir(this.stridePhase);
        cycRate = Math.sign(cycRate) * (
          airU >= 0
            ? maxCycRate + (2.7 - maxCycRate) * smoothstep01(1, 2, boostRatio)
            : maxCycRate * (1 + (1.45 - 1) * smoothstep01(1, 2, boostRatio))
        );
        if (airU >= 0) {
          targetRunBounce = Math.sin(Math.PI * airU) * 9 * smoothstep01(1, 2.4, boostRatio);
        }
      } else {
        cycRate = clampNumber(cycRate, -maxCycRate, maxCycRate);
      }
      if (isRunMode && Math.abs(cycRate) < 2.6) {
        cycRate = cycRate < -0.3 ? cycRate : 2.6;
      } else if (!isRunMode && Math.abs(cycRate) < 2.15 && (directDist > stopDist || speed > 22 * rc.scale)) {
        cycRate = cycRate < -0.3 ? cycRate : 2.15;
      }
      this.stridePhase = (((this.stridePhase + cycRate * sec) % 1) + 1) % 1;
    }
    this.runBounce += (targetRunBounce - this.runBounce) * (1 - Math.exp(-sec / 0.03));

    const yawVelStep = sec > 0.0005 ? wrapAngle(this.yaw - this.prevYaw) / sec : 0;
    this.prevYaw = this.yaw;
    const wantInertia = this.rollActive || this.dizzyBlend > 0.3 ? 0 : (this.lieDownActive || this.idleSeqStage === 'sitting' || this.idleSeqStage === 'lying' || this.idleSeqStage === 'sleeping') ? 0.25 : 1;
    this.inertiaWeight += (wantInertia - this.inertiaWeight) * (1 - Math.exp(-sec / 0.09));
    const subSteps = Math.min(8, Math.max(1, Math.ceil(sec / 0.008)));
    const h = sec / subSteps;
    const vFollow = 1 - Math.exp(-h / 0.03);
    for (let sIdx = 0; sIdx < subSteps; sIdx++) {
      this.inertiaVx += (rigVx - this.inertiaVx) * vFollow;
      this.inertiaVz += (rigVz - this.inertiaVz) * vFollow;
      this.inertiaAx += ((this.inertiaVx - this.inertiaTx) * 300 - this.inertiaAx * 17) * h;
      this.inertiaAz += ((this.inertiaVz - this.inertiaTz) * 300 - this.inertiaAz * 17) * h;
      this.inertiaTx += this.inertiaAx * h;
      this.inertiaTz += this.inertiaAz * h;
      const clampedYawVel = clampNumber(yawVelStep, -9, 9);
      this.tailTurnV += ((clampedYawVel * 0.075 - this.tailTurnX) * 210 - this.tailTurnV * 13) * h;
      this.tailTurnX += this.tailTurnV * h;
    }

    const wantSleep = this.idleSeqStage === 'sleeping' ? 1 : 0;
    if (wantSleep === 0) {
      this.sleepBlend = 0;
    } else {
      const sleepEase = isSwatting || isRolling ? 1 - Math.exp(-sec / 0.045) : 1 - Math.exp(-sec / 0.075);
      this.sleepBlend += (wantSleep - this.sleepBlend) * sleepEase;
    }
    const wantDizzy = isDizzy ? 1 : 0;
    this.dizzyBlend = wantDizzy === 0 && this.dizzyBlend < 0.08 ? 0 : this.dizzyBlend + (wantDizzy - this.dizzyBlend) * (1 - Math.exp(-sec / 0.048));
    const specialIdleOwn = speciesId === 'shark' || speciesId === 'duck' || speciesId === 'clownfish';
    const wantDrag = ((rc.pointerDown && isMoving && !isSwatting && !isRolling && !isDizzy) || (!specialIdleOwn && stretchIdleMix > 0.01)) ? 1 : 0;
    const dragTarget = wantDrag ? Math.max(rc.pointerDown && isMoving ? 1 : 0, specialIdleOwn ? 0 : stretchIdleMix) : 0;
    this.dragBlend = dragTarget === 0 && this.dragBlend < 0.02 ? 0 : this.dragBlend + (dragTarget - this.dragBlend) * (1 - Math.exp(-sec / 0.036));
    const wantHappy = ((isHappy && !isMoving && !isSwatting && !isDizzy) || (!specialIdleOwn && shakeIdleMix > 0.01)) ? 1 : 0;
    const happyTarget = wantHappy ? Math.max(isHappy && !isMoving ? 1 : 0, specialIdleOwn ? 0 : shakeIdleMix) : 0;
    this.happyBlend = happyTarget === 0 && this.happyBlend < 0.02 ? 0 : this.happyBlend + (happyTarget - this.happyBlend) * (1 - Math.exp(-sec / 0.036));

    if (this.sleepBlend > 0.65 && rc.now - this.lastSleepZAt > 860) {
      this.lastSleepZAt = rc.now;
      this.spawnFx(
        'z',
        this.cx + Math.sin(this.yaw) * 8 * rc.scale,
        this.cy - 20 * rc.scale,
        7 * rc.scale,
        -19 * rc.scale,
        1400,
        9.5 * rc.scale,
      );
      this.spawnFx(
        'z',
        this.cx + Math.sin(this.yaw) * 8 * rc.scale + 11 * rc.scale,
        this.cy - 30 * rc.scale,
        6 * rc.scale,
        -15 * rc.scale,
        1150,
        6.5 * rc.scale,
      );
    }

    // Head tracking & eye gaze
    const aimYaw = directDist > 8 ? Math.atan2(directDx, directDy / Math.max(0.45, CAT_SIN_EL)) : this.yaw;
    const relAimYaw = clampNumber(wrapAngle(aimYaw - this.yaw), -0.95, 0.95);
    const swatP = isSwatting ? clampNumber(this.swatPhase, 0, 1) : 0;
    const isDoubleSwat = isSwatting && this.swatKind === 'both';

    const headEase = 1 - Math.pow(0.75, rc.dt);
    const tgtHeadYaw = relAimYaw * (1 - runBlend * 0.55) * (1 - this.rollBlend);
    const tgtHeadPitch = clampNumber(-directDy * 0.0022, -0.35, 0.28);
    const tgtHeadRoll = -tgtHeadYaw * 0.16;
    this.headYaw += (tgtHeadYaw - this.headYaw) * headEase;
    this.headPitch += (tgtHeadPitch - this.headPitch) * headEase;
    this.headRoll += (tgtHeadRoll - this.headRoll) * headEase;
    const tgtGazeX = chaseTailMix > 0.05
      ? clampNumber(this.idleActionDir * 0.9, -1, 1)
      : clampNumber(wrapAngle(aimYaw - (this.yaw + this.headYaw)) * 1.4, -1, 1);
    const tgtGazeY = clampNumber(-directDy * 0.003, -0.7, 0.7);
    this.gazeX += (tgtGazeX - this.gazeX) * headEase;
    this.gazeY += (tgtGazeY - this.gazeY) * headEase;

    const isSwimmer = spec.locomotion === 'swimmer';
    const isPredatorSwimmer = spec.isPredatorSwimmer === true;
    const isHopper = spec.locomotion === 'hopper';
    const isBunnyHopper = spec.locomotion === 'hopper-bunny';
    const isSprawler = spec.locomotion === 'sprawl';
    const isWaddler = spec.locomotion === 'waddle';
    const isHooved = spec.locomotion === 'hooved' || spec.limb.isHoof;
    const isBiped = spec.limb.isBiped === true;
    const isScurry = spec.locomotion === 'scurry';
    const isPlod = spec.locomotion === 'plod';

    // Update Pitterpat swim.rs bank, nose pitch, sleekness, effort & tail phase
    if (isSwimmer) {
      const spdNorm = clampNumber(speed / Math.max(1, (isPredatorSwimmer ? 300 : 250) * rc.scale), 0, 1.4);
      const gained = clampNumber((speed - this.swimPrevSpeed) / Math.max(0.008, sec * rc.scale), -480, 480);
      this.swimPrevSpeed = speed;
      this.swimSleek += (Math.min(1, spdNorm) - this.swimSleek) * (1 - Math.exp(-sec * 14));
      const targetEffort = clampNumber(
        0.16 + 0.74 * spdNorm + 0.0005 * Math.max(0, gained) + 0.05 * Math.abs(this.yawVel),
        0.16,
        1.15,
      );
      this.swimEffort += (targetEffort - this.swimEffort) * (1 - Math.exp(-sec * 6));
      this.swimPhase = (this.swimPhase + (isPredatorSwimmer ? 2.0 : 2.6) * (0.34 + 0.66 * this.swimEffort) * sec) % 64;
      const targetBank = clampNumber(Math.atan((this.yawVel * (speed / Math.max(1, 140 * rc.scale)) * 0.42) / 1.8), -0.58, 0.58);
      this.swimBank += (targetBank - this.swimBank) * (1 - Math.exp(-sec * 9));
      const targetNose = clampNumber(gained * 0.00042, -0.16, 0.16);
      this.swimNose += (targetNose - this.swimNose) * (1 - Math.exp(-sec * 8));

      // Shark dorsal wake ripple ring when cruising briskly (or circling)
      const sharkWaking = isPredatorSwimmer && (this.gaitMode !== 'idle' || (chaseTailMix > 0.25 && activeIdle === 'chase-tail'));
      if (sharkWaking && rc.now - this.lastWakeRippleAt > (this.gaitMode === 'run' ? 280 : 380)) {
        this.lastWakeRippleAt = rc.now;
        this.spawnFx('ripple', this.cx - Math.sin(this.yaw) * 14 * rc.scale, this.cy + 2 * rc.scale, 0, 0, 520, 11 * rc.scale);
      }
    }

    // Update Pitterpat glide.rs / soar.rs flight controller for Duck
    if (spec.hasFlight) {
      const flightFromPx = 115 * rc.scale;
      const wantsFlight =
        !isDizzy &&
        !isSwatting &&
        !isRolling &&
        !this.lieDownActive &&
        this.sleepBlend < 0.2 &&
        chaseTailMix < 0.05 &&
        this.gaitMode !== 'idle' &&
        (directDist > flightFromPx || this.gaitMode === 'run' || sprintIntent > 0.55);
      if (!this.gliderUp && wantsFlight) {
        this.gliderUp = true;
        this.gliderAge = 0;
        this.gliderWorking = true;
        this.gliderEffort = 1;
        this.spawnDustPuffs(this.cx, this.cy, rc.scale, 3);
      } else if (this.gliderUp && !wantsFlight && directDist <= stopDist * 1.45) {
        this.gliderUp = false;
      }

      if (this.gliderUp || this.gliderAloft > 0.01) {
        const toAloft = this.gliderUp ? 1 : 0;
        this.gliderAloft += (toAloft - this.gliderAloft) * (1 - Math.exp(-sec * (this.gliderUp ? 12 : 8.5)));
        this.gliderAge += sec;
        const leftPx = Math.max(0, directDist - stopDist);
        const flareDist = 85 * rc.scale;
        const near = clampNumber(leftPx / Math.max(1, flareDist), 0, 1);
        const maxH = 38;
        const goalH = this.gliderUp ? maxH * near * (2 - near) : 0;
        const landing = !this.gliderUp || near < 0.99;
        if (this.gliderHeight < goalH - 3 || this.gliderAge < 0.35) this.gliderWorking = true;
        else if (this.gliderHeight > goalH + 3) this.gliderWorking = false;

        // Smooth climb that reaches cruise swiftly (~0.1s) without instant teleporting
        const climbTarget = landing
          ? clampNumber((goalH - this.gliderHeight) * 9.5, -180, 320)
          : this.gliderWorking
            ? clampNumber((goalH + 5 - this.gliderHeight) * 11.0, 20, 340)
            : -24;
        this.gliderClimb += (climbTarget - this.gliderClimb) * (1 - Math.exp(-sec * 16));
        this.gliderHeight = Math.max(0, this.gliderHeight + this.gliderClimb * sec);

        const gained = clampNumber((speed - this.gliderPrevSpeed) / Math.max(0.008, sec * rc.scale), -500, 500);
        this.gliderPrevSpeed = speed;
        const effortGoal = this.gliderWorking || landing ? clampNumber(0.45 + Math.max(0, this.gliderClimb) * 0.003 + Math.max(0, gained) * 0.001, 0.35, 1.0) : 0.0;
        this.gliderEffort += (effortGoal - this.gliderEffort) * (1 - Math.exp(-sec * 9));
        this.gliderPhase = (this.gliderPhase + 5.6 * (0.55 + 0.45 * this.gliderEffort) * sec) % 64;
        const targetBank = clampNumber(Math.atan((this.yawVel * (speed / Math.max(1, 150 * rc.scale)) * 0.35) / 1.8), -0.62, 0.62);
        this.gliderBank += (targetBank - this.gliderBank) * (1 - Math.exp(-sec * 10));
        const flarePitch = landing ? 0.32 * (1 - near) : 0;
        const targetNose = clampNumber(this.gliderClimb * 0.0012 + flarePitch - gained * 0.0003, -0.35, 0.42);
        this.gliderNose += (targetNose - this.gliderNose) * (1 - Math.exp(-sec * 10));

        if (!this.gliderUp && this.gliderHeight < 0.8 && this.gliderAloft < 0.04) {
          this.gliderHeight = 0;
          this.gliderAloft = 0;
          this.gliderClimb = 0;
          this.gliderEffort = 0;
          this.gliderBank = 0;
          this.gliderNose = 0;
        }
      }
    }

    if (isSwimmer && !isPredatorSwimmer && rc.now - this.lastSwimBubbleAt > (this.gaitMode !== 'idle' ? 520 : 1450)) {
      this.lastSwimBubbleAt = rc.now;
      this.spawnFx(
        'bubble',
        this.cx + Math.sin(this.yaw) * 10 * rc.scale + (Math.random() - 0.5) * 6 * rc.scale,
        this.cy - 12 * rc.scale,
        (Math.random() - 0.5) * 10 * rc.scale,
        -22 * rc.scale,
        1100,
        (3.4 + Math.random() * 1.8) * rc.scale,
      );
    }

    // 1) Base Rest Pose + Subtle Life
    const basePose = makeDefaultPoseForSpecies(speciesId);
    const idleCycle = (rc.now * 0.00038) % 1;
    const breath = 0.5 - 0.5 * Math.cos(2 * CAT_TAU * idleCycle);
    basePose.chest.y += 0.9 * breath;
    basePose.pelvis.y += 0.5 * breath;
    basePose.head.y += 1.4 * (0.5 - 0.5 * Math.cos(2 * CAT_TAU * idleCycle - 0.16));
    basePose.head.x += 0.9 * Math.sin(CAT_TAU * idleCycle);
    basePose.head.yaw = this.headYaw;
    basePose.head.pitch = this.headPitch;
    basePose.head.roll = this.headRoll;
    if (isPredatorSwimmer) {
      // Heavy pelagic predator patrol sway (stops cleanly during sleep)
      if (this.sleepBlend < 0.25 && !this.lieDownActive) {
        const patrolT = this.swimPhase * CAT_TAU * 0.45;
        basePose.tail.side += 16 * CAT_DEG * Math.sin(patrolT);
        basePose.tail.curlSide += 22 * CAT_DEG * Math.sin(patrolT - 0.65);
        basePose.root.roll = 0.06 * Math.sin(patrolT * 0.5);
      }
    } else if (isSwimmer) {
      const hoverT = this.swimPhase * CAT_TAU * 0.65;
      basePose.root.y += 1.8 * Math.sin(hoverT);
      basePose.tail.side += 12 * CAT_DEG * Math.sin(hoverT * 1.35);
      basePose.tail.curlSide += 16 * CAT_DEG * Math.sin(hoverT * 1.35 - 0.4);
    } else if (spec.tail.enabled) {
      const wagScale = speciesId === 'shiba' ? 1.3 : speciesId === 'cow' ? 0.65 : 1.0;
      basePose.tail.side += 14 * wagScale * CAT_DEG * Math.sin(CAT_TAU * idleCycle);
      basePose.tail.curlSide += 30 * wagScale * CAT_DEG * Math.sin(CAT_TAU * (idleCycle - 0.14));
      basePose.tail.curlUp += 8 * CAT_DEG * Math.sin(2 * CAT_TAU * (idleCycle - 0.1));
    }
    if (rc.now < this.earTwitchUntil && spec.ear.style !== 'frog-eye-dome' && spec.ear.style !== 'fish-pectoral-fin') {
      const ep = 1 - (this.earTwitchUntil - rc.now) / 220;
      const eAmp = pulseBump(ep, 0.5, 0.45);
      basePose.earL.splay += 24 * CAT_DEG * eAmp;
      basePose.earL.pitch += 14 * CAT_DEG * eAmp;
    }

    let pose = cloneCatPose(basePose);

    // 2) Full-Amplitude Locomotion Pose (Walk/Gallop for Quadrupeds, Hop for Frog, Sinusoid Swim / Pelagic Cruise)
    const moveStrength = this.gaitMode !== 'idle' ? 1 : 0;
    if (moveStrength > 0) {
      if (isHopper) {
        pose = buildFrogHopPose(this.stridePhase);
      } else if (isPredatorSwimmer) {
        const swimT = this.swimPhase * CAT_TAU;
        const speedBias = clampNumber(this.swimSleek, 0.25, 1.0);
        pose = makeDefaultPoseForSpecies(speciesId);
        pose.root.roll = clampNumber(-this.swimBank, -0.58, 0.58);
        pose.root.pitch = clampNumber(-this.swimNose, -0.18, 0.18);
        pose.tail.side = (0.36 + 0.22 * speedBias) * Math.sin(swimT);
        pose.tail.curlSide = (0.48 + 0.26 * speedBias) * Math.sin(swimT - 0.65);
        pose.head.yaw = clampNumber(this.headYaw * 0.85 - 0.05 * Math.sin(swimT), -0.9, 0.9);
      } else if (isSwimmer) {
        const swimT = this.swimPhase * CAT_TAU;
        const speedBias = clampNumber(this.swimSleek, 0.3, 1.0);
        pose = makeDefaultPoseForSpecies(speciesId);
        pose.root.y += 2.2 * Math.sin(swimT * 0.5);
        pose.root.roll = clampNumber(-this.swimBank * 0.65, -0.38, 0.38);
        pose.tail.side = (0.34 + 0.16 * speedBias) * Math.sin(swimT);
        pose.tail.curlSide = (0.42 + 0.18 * speedBias) * Math.sin(swimT - 0.65);
        pose.head.yaw = clampNumber(this.headYaw * 0.7 - 0.09 * Math.sin(swimT), -0.9, 0.9);
      } else {
        if (speciesId === 'cat' || speciesId === 'shiba' || speciesId === 'wolf') {
          const baseCycle = this.gaitMode === 'run' ? buildGallopPose(this.stridePhase) : buildWalkPose(this.stridePhase);
          if (strideStretch > 1.005) {
            if (this.gaitMode === 'run') {
              for (const key of CAT_LEG_KEYS) {
                baseCycle[key].z = GALLOP_METRICS.mid[key] + (baseCycle[key].z - GALLOP_METRICS.mid[key]) * strideStretch;
              }
            } else {
              for (const key of CAT_LEG_KEYS) {
                const restZ = PAW_CLIP_BASE[key].z;
                baseCycle[key].z = restZ + (baseCycle[key].z - restZ) * strideStretch;
              }
            }
          }
          if (speciesId === 'shiba') {
            baseCycle.tail.lift = 70 * CAT_DEG + 5 * CAT_DEG * Math.sin(this.stridePhase * CAT_TAU);
            baseCycle.tail.curlUp = 96 * CAT_DEG + 8 * CAT_DEG * Math.cos(this.stridePhase * CAT_TAU);
            baseCycle.tail.side = 5 * CAT_DEG * Math.sin(this.stridePhase * CAT_TAU);
            baseCycle.tail.curlSide = 6 * CAT_DEG * Math.sin(this.stridePhase * CAT_TAU);
            baseCycle.tail.ground = 0;
          } else if (speciesId !== 'cat') {
            const liftBlend = speciesId === 'wolf' ? 0.65 : 0.25;
            const curlBlend = 0.35;
            baseCycle.tail.lift = basePose.tail.lift + (baseCycle.tail.lift - basePose.tail.lift) * liftBlend;
            baseCycle.tail.curlUp = basePose.tail.curlUp + (baseCycle.tail.curlUp - basePose.tail.curlUp) * curlBlend;
            baseCycle.tail.side += basePose.tail.side;
            baseCycle.tail.curlSide += basePose.tail.curlSide;
          }
          pose = baseCycle;
        } else if (isBunnyHopper) {
          pose = buildBunnyHopPose(this.stridePhase, this.gaitMode === 'run');
        } else if (isSprawler) {
          pose = buildGeckoCrawlPose(
            this.stridePhase,
            this.gaitMode === 'run',
            speciesId === 'axolotl' ? 'axolotl' : 'gecko',
          );
        } else if (isScurry) {
          pose = buildMouseScurryPose(this.stridePhase, this.gaitMode === 'run');
        } else if (isBiped) {
          if (speciesId === 'duck') {
            pose = buildBipedWaddlePose(this.stridePhase, false, 'duck');
          } else {
            pose = buildBipedWaddlePose(this.stridePhase, this.gaitMode === 'run', 'penguin');
          }
        } else if (isPlod) {
          pose = buildTortoisePlodPose(this.stridePhase);
        } else if (isWaddler) {
          pose = buildWaddlePose(this.stridePhase, this.gaitMode === 'run', speciesId === 'capybara' ? 'capybara' : 'panda');
        } else if (isHooved) {
          pose = buildHoovedGaitPose(this.stridePhase, this.gaitMode === 'run', speciesId);
        } else {
          pose = this.gaitMode === 'run' ? buildGallopPose(this.stridePhase) : buildWalkPose(this.stridePhase);
        }
      }
    }

    const buildSpeciesSleepPose = (): CatRigPose => {
      if (speciesId === 'cat') return cloneCatPose(CAT_SLEEP_POSE);
      const sp = makeDefaultPoseForSpecies(speciesId);
      sp.eyes.open = 0;
      if (speciesId === 'frog') {
        sp.root.squash = 0.78;
        sp.root.y = -2;
        sp.pelvis = { x: 0, y: 10.5, z: -12, roll: 0 };
        sp.chest = { x: 0, y: 13.5, z: 8, roll: 0 };
        sp.head = { x: 0, y: 20.5, z: 16, yaw: 0, pitch: 4 * CAT_DEG, roll: 0 };
        sp.legFL = { x: 11.5, y: 0, z: 12, curl: 0.7 };
        sp.legFR = { x: -11.5, y: 0, z: 12, curl: 0.7 };
        sp.legBL = { x: 13.5, y: 0, z: -8, curl: 0.85 };
        sp.legBR = { x: -13.5, y: 0, z: -8, curl: 0.85 };
        return sp;
      }
      if (speciesId === 'clownfish') {
        sp.root.y = -4;
        sp.root.roll = -0.28;
        sp.tail.side = 0.28;
        sp.tail.curlSide = 0.35;
        return sp;
      }
      if (speciesId === 'horse') {
        sp.pelvis.y = 35.5;
        sp.chest.y = 37.2;
        sp.head = { x: 0, y: 45.0, z: 27.5, yaw: -0.10, pitch: 0.44, roll: 0 };
        sp.earL = { pitch: 0.12, splay: 0.34 };
        sp.earR = { pitch: 0.12, splay: 0.34 };
        sp.legBR = { x: -9.2, y: 2.0, z: -17.0, curl: 0.32 };
        sp.eyes.open = 0;
        sp.shadow.scale = 1.02;
        return sp;
      }
      if (speciesId === 'rabbit') {
        sp.pelvis = { x: 0, y: 15.0, z: -10.5, roll: 0 };
        sp.chest = { x: 0, y: 16.0, z: 9.5, roll: 0 };
        sp.head = { x: 0, y: 19.5, z: 16.0, yaw: -0.12, pitch: 0.16, roll: 0 };
        sp.earL = { pitch: 0.96, splay: 0.22 };
        sp.earR = { pitch: 0.96, splay: 0.22 };
        sp.legFL = { x: 6.5, y: 0, z: 8.0, curl: 0.95 };
        sp.legFR = { x: -6.5, y: 0, z: 8.0, curl: 0.95 };
        sp.legBL = { x: 8.0, y: 0, z: -6.5, curl: 0.95 };
        sp.legBR = { x: -8.0, y: 0, z: -6.5, curl: 0.95 };
        sp.tail = { lift: 32 * CAT_DEG, side: 20 * CAT_DEG, curlUp: 16 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 0 };
        sp.eyes.open = 0;
        sp.shadow.scale = 1.06;
        return sp;
      }
      if (speciesId === 'gecko') {
        sp.pelvis = { x: 0, y: 11.2, z: -12.5, roll: 0 };
        sp.chest = { x: 0, y: 12.0, z: 11.2, roll: 0 };
        sp.head = { x: 0, y: 13.5, z: 21.0, yaw: -0.18, pitch: 0.12, roll: 0.06 };
        sp.tail = { lift: 0, side: 64 * CAT_DEG, curlUp: 8 * CAT_DEG, curlSide: 58 * CAT_DEG, wave: 0, phase: 0, ground: 1 };
        sp.eyes.open = 0;
        sp.shadow.scale = 1.05;
        return sp;
      }
      if (speciesId === 'panda') {
        sp.pelvis = { x: 0, y: 15.5, z: -13.0, roll: 0 };
        sp.chest = { x: 0, y: 16.5, z: 12.0, roll: 0 };
        sp.head = { x: 0, y: 23.5, z: 20.5, yaw: -0.10, pitch: 0.24, roll: 0 };
        sp.legFL = { x: 11.5, y: 0, z: 19.5, curl: 0.45 };
        sp.legFR = { x: -11.5, y: 0, z: 19.5, curl: 0.45 };
        sp.legBL = { x: 12.0, y: 0, z: -17.5, curl: 0.35 };
        sp.legBR = { x: -12.0, y: 0, z: -17.5, curl: 0.35 };
        sp.eyes.open = 0;
        sp.shadow.scale = 1.08;
        return sp;
      }
      if (speciesId === 'capybara') {
        sp.pelvis = { x: 0, y: 14.5, z: -13.0, roll: 0 };
        sp.chest = { x: 0, y: 15.5, z: 12.0, roll: 0 };
        sp.head = { x: 0, y: 22.5, z: 20.0, yaw: 0, pitch: 0.06, roll: 0 };
        sp.legFL = { x: 9.5, y: 0, z: 11.0, curl: 0.9 };
        sp.legFR = { x: -9.5, y: 0, z: 11.0, curl: 0.9 };
        sp.legBL = { x: 9.5, y: 0, z: -10.5, curl: 0.9 };
        sp.legBR = { x: -9.5, y: 0, z: -10.5, curl: 0.9 };
        sp.eyes.open = 0;
        sp.shadow.scale = 1.08;
        return sp;
      }
      if (speciesId === 'mouse') {
        sp.pelvis = { x: 0, y: 13.5, z: -8.8, roll: 0 };
        sp.chest = { x: 0, y: 14.5, z: 7.5, roll: 0 };
        sp.head = { x: 0, y: 18.8, z: 14.5, yaw: -0.25, pitch: 0.14, roll: 0.08 };
        sp.earL = { pitch: 0.35, splay: 0.25 };
        sp.earR = { pitch: 0.35, splay: 0.25 };
        sp.legFL = { x: 5.5, y: 0, z: 6.0, curl: 0.95 };
        sp.legFR = { x: -5.5, y: 0, z: 6.0, curl: 0.95 };
        sp.legBL = { x: 6.8, y: 0, z: -6.0, curl: 0.95 };
        sp.legBR = { x: -6.8, y: 0, z: -6.0, curl: 0.95 };
        sp.tail = { lift: 2 * CAT_DEG, side: 72 * CAT_DEG, curlUp: 0, curlSide: 105 * CAT_DEG, wave: 0, phase: 0, ground: 1 };
        sp.shadow.scale = 0.95;
        return sp;
      }
      if (speciesId === 'duck') {
        // Pitterpat duck.rs nest posture: settled low, feet tucked cleanly, bill rested gently on folded wing
        sp.pelvis = { x: 0, y: 14.2, z: -9.5, roll: 0 };
        sp.chest = { x: 0, y: 17.5, z: 8.5, roll: 0 };
        sp.head = { x: 0, y: 26.0, z: 6.5, yaw: -1.62, pitch: 0.34, roll: 0.16 };
        sp.wings = { spread: 0, flap: 0, sweep: 0 };
        sp.legBL = { x: 5.5, y: 2.0, z: 0, curl: 0.95 };
        sp.legBR = { x: -5.5, y: 2.0, z: 0, curl: 0.95 };
        sp.shadow.scale = 1.04;
        return sp;
      }
      if (speciesId === 'penguin') {
        sp.pelvis = { x: 0, y: 13.2, z: -5.5, roll: 0 };
        sp.chest = { x: 0, y: 28.0, z: 1.5, roll: 0 };
        sp.head = { x: 0, y: 39.5, z: 6.5, yaw: 0, pitch: 0.36, roll: 0 };
        sp.wings = { spread: 0.12, flap: -0.25, sweep: 0.05 };
        return sp;
      }
      if (speciesId === 'shark') {
        // Pitterpat shark.rs Nap: resting flat on the bottom tilted slightly sideways, tail curved calm
        sp.root.y = -4.0;
        sp.root.pitch = 0.0;
        sp.root.roll = -0.16;
        sp.tail.side = -24 * CAT_DEG;
        sp.tail.curlSide = -16 * CAT_DEG;
        sp.shadow.scale = 1.08;
        sp.shadow.alpha = 1.0;
        return sp;
      }
      if (speciesId === 'axolotl') {
        sp.pelvis = { x: 0, y: 11.8, z: -12.5, roll: 0 };
        sp.chest = { x: 0, y: 12.8, z: 10.5, roll: 0 };
        sp.head = { x: 0, y: 14.8, z: 20.8, yaw: -0.12, pitch: 0.08, roll: 0 };
        sp.earL = { pitch: -0.35, splay: 0.1 };
        sp.earR = { pitch: -0.35, splay: 0.1 };
        sp.tail.side = 42 * CAT_DEG;
        sp.tail.curlSide = 25 * CAT_DEG;
        sp.tail.ground = 1;
        return sp;
      }
      if (speciesId === 'tortoise') {
        sp.pelvis = { x: 0, y: 17.5, z: -11.5, roll: 0 };
        sp.chest = { x: 0, y: 18.0, z: 11.0, roll: 0 };
        sp.head = { x: 0, y: 20.0, z: 18.5, yaw: 0, pitch: 0.14, roll: 0 };
        sp.legFL = { x: 11.2, y: 0, z: 11.5, curl: 0.9 };
        sp.legFR = { x: -11.2, y: 0, z: 11.5, curl: 0.9 };
        sp.legBL = { x: 11.2, y: 0, z: -10.5, curl: 0.9 };
        sp.legBR = { x: -11.2, y: 0, z: -10.5, curl: 0.9 };
        sp.shadow.scale = 1.06;
        return sp;
      }
      sp.pelvis = { x: 0, y: 14.5, z: -13, roll: speciesId === 'shiba' ? 0.22 : 0 };
      sp.chest = { x: 0, y: 16.5, z: 10, roll: speciesId === 'shiba' ? 0.16 : 0 };
      sp.head = {
        x: 0,
        y: 25.5,
        z: 19,
        yaw: speciesId === 'wolf' ? -0.58 : -0.15,
        pitch: 16 * CAT_DEG,
        roll: speciesId === 'goat' ? -0.14 : 0.08,
      };
      sp.legFL = { x: 8.5, y: 0, z: 14, curl: 0.92 };
      sp.legFR = { x: -8.5, y: 0, z: 14, curl: 0.92 };
      sp.legBL = { x: 9.2, y: 0, z: -10, curl: 0.95 };
      sp.legBR = { x: -9.2, y: 0, z: -10, curl: 0.95 };
      if (speciesId === 'wolf') {
        sp.tail.lift = -5 * CAT_DEG;
        sp.tail.side = 52 * CAT_DEG;
        sp.tail.curlSide = 88 * CAT_DEG;
        sp.tail.ground = 1;
      }
      return sp;
    };

    // 2b) Pitterpat soar.rs Continuous Duck Flight Overlay (smooth climb/glide/bank/landing flare!)
    if (spec.hasFlight && this.gliderAloft > 0.01 && !isSwatting && !isRolling && !isDizzy && chaseTailMix < 0.05) {
      const a = this.gliderAloft;
      const frac = this.gliderPhase % 1;
      const down = 0.42;
      const stroke = frac < down ? Math.cos((Math.PI * frac) / down) : -Math.cos((Math.PI * (frac - down)) / (1 - down));
      const rising = frac >= down;
      const fold = rising ? 0.14 * (1 - Math.abs(stroke)) : 0;
      const landing = smoothstep01(0, 1, 1 - this.gliderHeight / 22) * smoothstep01(-120, 40, -this.gliderClimb);
      const bob = -2.4 * stroke * this.gliderEffort;
      pose.root.y += (this.gliderHeight + bob) * a;
      pose.root.pitch = pose.root.pitch + (0.06 - this.gliderNose - pose.root.pitch) * a;
      pose.root.roll = pose.root.roll + (-this.gliderBank - pose.root.roll) * a;
      pose.head.pitch -= this.gliderNose * 0.35 * a;
      pose.wings = {
        spread: (1.18 - fold * this.gliderEffort) * a,
        flap: (0.14 + stroke * (0.28 + 0.56 * this.gliderEffort) * Math.min(1, this.gliderEffort)) * a,
        sweep: (0.18 + 0.08 * fold) * a,
      };
      const footBackZ = -21.5 + landing * 24.0;
      const footUpY = 8.5 * (1 - landing);
      pose.legBL = { x: 6.0, y: footUpY * a + pose.legBL.y * (1 - a), z: footBackZ * a + pose.legBL.z * (1 - a), curl: 0.35 * a };
      pose.legBR = { x: -6.0, y: footUpY * a + pose.legBR.y * (1 - a), z: footBackZ * a + pose.legBR.z * (1 - a), curl: 0.35 * a };
      pose.tail.lift = pose.tail.lift + (12 * CAT_DEG - pose.tail.lift) * a;
      pose.shadow.scale *= 1 - 0.38 * clampNumber(this.gliderHeight / 38, 0, 1);
      pose.shadow.alpha *= 1 - 0.48 * clampNumber(this.gliderHeight / 38, 0, 1);
    }

    // 3b) Continuous Hermite Sit -> Knead -> Curl -> Sleep Transition (or species curl settle)
    if (this.lieDownActive) {
      if (speciesId === 'cat') {
        const liePose = sampleCatLieDownPose(this.lieDownPhase);
        const lookBlend = 1 - smoothstep01(0, 0.52, this.lieDownPhase);
        liePose.head.yaw = wrapAngle(liePose.head.yaw + wrapAngle(this.headYaw - liePose.head.yaw) * lookBlend);
        liePose.head.pitch += this.headPitch * lookBlend;
        liePose.head.roll += this.headRoll * lookBlend;
        const lieEnterBlend = smoothstep01(0, 0.14, this.lieDownPhase);
        pose = blendCatPose(basePose, liePose, lieEnterBlend);
      } else {
        const targetSleep = buildSpeciesSleepPose();
        const settleP = smoothstep01(0, 0.92, this.lieDownPhase);
        pose = blendCatPose(basePose, targetSleep, settleP);
      }
    }

    // 4) Rest / Sleep Pose (phase-locked breathing starts seamlessly from curl finish)
    if (this.sleepBlend > 0.01 && !this.lieDownActive) {
      const sleepPose = buildSpeciesSleepPose();
      const sleepElapsed = Math.max(0, rc.now - this.sleepStartedAt);
      const sBreath = 0.5 - 0.5 * Math.cos(sleepElapsed * 0.0024);
      const sBreathDelayed = 0.5 - 0.5 * Math.cos(Math.max(0, sleepElapsed * 0.0024 - 0.08));
      sleepPose.root.squash *= 1 + 0.035 * sBreath;
      sleepPose.chest.y += 1.3 * sBreath;
      sleepPose.pelvis.y += 1.0 * sBreath;
      sleepPose.head.y += 0.7 * sBreathDelayed;
      pose = blendCatPose(pose, sleepPose, this.sleepBlend);
    }

    // 5) Drag Play-Bow / Shiba Sploot / Frog Leg-Stretch / Clownfish Peek
    if (this.dragBlend > 0.01) {
      const stretchPose = makeDefaultPoseForSpecies(speciesId);
      if (speciesId === 'shiba') {
        stretchPose.pelvis = { x: 0, y: 15, z: -16, roll: 0 };
        stretchPose.chest = { x: 0, y: 17, z: 10, roll: 0 };
        stretchPose.head = { x: 0, y: 31, z: 22, yaw: this.headYaw * 0.4, pitch: -4 * CAT_DEG, roll: 0 };
        stretchPose.legFL = { x: 10, y: 0, z: 27, curl: 0 };
        stretchPose.legFR = { x: -10, y: 0, z: 27, curl: 0 };
        stretchPose.legBL = { x: 10, y: 0, z: -30, curl: 0 };
        stretchPose.legBR = { x: -10, y: 0, z: -30, curl: 0 };
        stretchPose.tail.side = 28 * CAT_DEG * Math.sin(rc.now * 0.012);
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'frog') {
        stretchPose.root.squash = 0.88;
        stretchPose.legBL = { x: 20, y: 0, z: -26, curl: 0 };
        stretchPose.head.roll = -10 * CAT_DEG;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'clownfish') {
        const peekWave = Math.sin(rc.now * 0.008);
        stretchPose.head.yaw = 0.45 * peekWave;
        stretchPose.root.roll = -0.18 * peekWave;
        stretchPose.tail.side = -0.25 * peekWave;
      } else if (speciesId === 'gecko') {
        stretchPose.root.squash = 0.90;
        stretchPose.tail.side = 42 * CAT_DEG * Math.sin(rc.now * 0.01);
        stretchPose.head.roll = 0.14;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'rabbit') {
        stretchPose.chest.y += 6.5;
        stretchPose.head.y += 7.5;
        stretchPose.earL.pitch = -0.12;
        stretchPose.earR.pitch = -0.12;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'panda' || speciesId === 'capybara') {
        stretchPose.chest.y -= 2.5;
        stretchPose.head.y += 1.5;
        stretchPose.legFL.z += 5.5;
        stretchPose.legFR.z += 5.5;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'horse' || speciesId === 'cow' || speciesId === 'goat' || speciesId === 'sheep') {
        stretchPose.chest.y -= 5.0;
        stretchPose.head.y -= 3.5;
        stretchPose.head.pitch = -0.14;
        stretchPose.legFL.z += 7.5;
        stretchPose.legFR.z += 7.5;
        stretchPose.eyes.happy = 0.85;
      } else if (speciesId === 'mouse') {
        stretchPose.pelvis.y -= 2.0;
        stretchPose.chest.y += 6.5;
        stretchPose.head.y += 8.5;
        stretchPose.head.pitch = -0.24;
        stretchPose.legFL = { x: 5.5, y: 10, z: 13, curl: 0.6 };
        stretchPose.legFR = { x: -5.5, y: 10, z: 13, curl: 0.6 };
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'duck') {
        // Pitterpat Grip::Flap: lively flapping wings, pitched back, paddling webbed feet
        const busy = 0.72 + 0.28 * Math.sin(rc.now * 0.004);
        const fl = Math.sin(rc.now * 0.028);
        stretchPose.root.y += 14.0;
        stretchPose.root.pitch = -0.32;
        stretchPose.legBL = { x: 5.8, y: 4.5 + 4.0 * Math.max(0, fl), z: -8.0 + 4.5 * fl, curl: 0.65 };
        stretchPose.legBR = { x: -5.8, y: 4.5 + 4.0 * Math.max(0, -fl), z: -8.0 - 4.5 * fl, curl: 0.65 };
        stretchPose.wings = { spread: 1.02 * busy, flap: fl * 0.85 * busy, sweep: 0.16 };
        stretchPose.shadow.scale = 0.74;
        stretchPose.shadow.alpha = 0.56;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'penguin') {
        const fl = Math.sin(rc.now * 0.025);
        stretchPose.wings = { spread: 0.85, flap: fl * 0.75, sweep: 0.1 };
        stretchPose.root.roll = Math.sin(rc.now * 0.012) * 0.12;
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'shark') {
        // Pitterpat Grip::Wriggle: powerful twisting tail lash + pectoral sweep + snapping jaws
        const w = Math.sin(rc.now * 0.015);
        stretchPose.root.pitch = -0.18;
        stretchPose.root.roll = 0.22 * Math.sin(rc.now * 0.015 - 0.5);
        stretchPose.tail.side = 0.58 * w;
        stretchPose.tail.curlSide = 0.68 * Math.sin(rc.now * 0.015 - 0.7);
        stretchPose.head.yaw = -0.26 * w;
        stretchPose.mouth.open = 0.45 + 0.35 * Math.max(0, Math.sin(rc.now * 0.009));
      } else if (speciesId === 'axolotl') {
        // Drift like a floating starfish!
        stretchPose.root.y += 10.5;
        stretchPose.legFL = { x: 18.5, y: 5.5, z: 17.5, curl: 0 };
        stretchPose.legFR = { x: -18.5, y: 5.5, z: 17.5, curl: 0 };
        stretchPose.legBL = { x: 18.8, y: 4.5, z: -16.0, curl: 0 };
        stretchPose.legBR = { x: -18.8, y: 4.5, z: -16.0, curl: 0 };
        stretchPose.eyes.happy = 1;
      } else if (speciesId === 'tortoise') {
        // Playful shell stretch & neck crane
        stretchPose.head.z += 5.5;
        stretchPose.head.y += 4.5;
        stretchPose.head.pitch = -0.22;
        stretchPose.eyes.happy = 0.9;
      } else {
        stretchPose.pelvis = { x: 0, y: 32, z: -18, roll: 0 };
        stretchPose.chest = { x: 0, y: 13, z: 7, roll: 0 };
        stretchPose.head = { x: 0, y: 27, z: 21, yaw: this.headYaw * 0.4, pitch: -8 * CAT_DEG, roll: 0 };
        stretchPose.legFL = { x: 11, y: 0, z: 38, curl: 0 };
        stretchPose.legFR = { x: -11, y: 0, z: 38, curl: 0 };
        stretchPose.legBL = { x: 11, y: 0, z: -18, curl: 0 };
        stretchPose.legBR = { x: -11, y: 0, z: -18, curl: 0 };
        stretchPose.earL = { pitch: 13 * CAT_DEG, splay: 10 * CAT_DEG };
        stretchPose.earR = { pitch: 13 * CAT_DEG, splay: 10 * CAT_DEG };
        stretchPose.tail.lift = 88 * CAT_DEG;
        stretchPose.tail.curlUp = 55 * CAT_DEG;
      }
      pose = blendCatPose(pose, stretchPose, this.dragBlend);
    }

    // 6) Spontaneous Idle Tricks (per-species signature behaviors)
    if (chaseTailMix > 0.01) {
      if (speciesId === 'goat') {
        // Myotonic Fainting Goat trick: clean 90-deg side tip-over with crisp stiff legs
        const faintPose = makeDefaultPoseForSpecies('goat');
        faintPose.root.roll = -1.42;
        faintPose.root.pivotY = 18;
        faintPose.root.y = 4;
        faintPose.head.yaw = 0.25;
        faintPose.head.roll = 0.12;
        faintPose.legFL = { x: 8, y: 12, z: 24, curl: 0.15 };
        faintPose.legFR = { x: -8, y: 14, z: 24, curl: 0.15 };
        faintPose.legBL = { x: 8, y: 12, z: -22, curl: 0.15 };
        faintPose.legBR = { x: -8, y: 14, z: -22, curl: 0.15 };
        faintPose.eyes.open = 0;
        faintPose.mouth.open = 0.4;
        pose = blendCatPose(pose, faintPose, chaseTailMix);
      } else if (speciesId === 'sheep') {
        // Joyful Spring-Lamb Spronk!
        const spronk = Math.abs(Math.sin(idleActionP * Math.PI * 2.5));
        pose.root.y += 16 * spronk * chaseTailMix;
        pose.legFL.curl = 0.65 * spronk * chaseTailMix;
        pose.legFR.curl = 0.65 * spronk * chaseTailMix;
        pose.legBL.curl = 0.65 * spronk * chaseTailMix;
        pose.legBR.curl = 0.65 * spronk * chaseTailMix;
        pose.eyes.happy = chaseTailMix;
      } else if (speciesId === 'frog') {
        const hopP = (idleActionP * 2) % 1;
        pose = blendCatPose(pose, buildFrogHopPose(hopP), chaseTailMix);
        pose.eyes.happy = chaseTailMix;
      } else if (speciesId === 'clownfish') {
        const sw = Math.sin(rc.now * 0.025);
        pose.tail.side = 0.52 * sw * chaseTailMix;
        pose.tail.curlSide = 0.58 * Math.sin(rc.now * 0.025 - 0.5) * chaseTailMix;
        pose.root.roll = -0.24 * chaseTailMix;
        pose.eyes.happy = chaseTailMix;
      } else if (speciesId === 'cow') {
        pose.head.yaw = this.idleActionDir * 52 * CAT_DEG * chaseTailMix;
        pose.tail.side = 48 * CAT_DEG * Math.sin(rc.now * 0.015) * chaseTailMix;
        pose.tail.lift = 20 * CAT_DEG * chaseTailMix;
      } else if (speciesId === 'horse') {
        const rear = smoothBell(0.12, 0.85, chaseTailMix);
        pose.pelvis.y -= 2.2 * rear;
        pose.chest.y += 11.5 * rear;
        pose.chest.z -= 6.5 * rear;
        pose.head.y += 13.5 * rear;
        pose.head.z -= 7.5 * rear;
        pose.head.pitch -= 0.42 * rear;
        pose.legFL.y += 20.5 * rear;
        pose.legFR.y += 18.0 * rear;
        pose.legFL.curl = 0.65 * rear;
        pose.legFR.curl = 0.58 * rear;
        pose.tail.lift += 26 * CAT_DEG * rear;
        pose.tail.side = 28 * CAT_DEG * Math.sin(rc.now * 0.018) * chaseTailMix;
      } else if (speciesId === 'rabbit') {
        const binky = Math.sin(Math.min(1, chaseTailMix * 1.15) * Math.PI);
        pose.root.y += 19 * binky;
        pose.chest.y += 5 * binky;
        pose.head.roll = this.idleActionDir * 0.22 * binky;
        pose.earL = { pitch: 0.38 * binky, splay: 0.45 * binky };
        pose.earR = { pitch: 0.38 * binky, splay: 0.45 * binky };
        pose.eyes.happy = chaseTailMix;
      } else if (speciesId === 'gecko') {
        pose.head.roll = 0.26 * chaseTailMix;
        pose.head.yaw = -0.22 * chaseTailMix;
        pose.eyes.happy = chaseTailMix * 0.8;
        pose.tail.side = (22 + 34 * Math.sin(rc.now * 0.012)) * CAT_DEG * chaseTailMix;
      } else if (speciesId === 'panda') {
        pose.pelvis.y -= 3.2 * chaseTailMix;
        pose.chest.y += 2.2 * chaseTailMix;
        pose.head.y += 1.5 * chaseTailMix;
        pose.head.pitch = 0.14 * chaseTailMix;
        pose.legFL.y += 7.5 * chaseTailMix;
        pose.legFR.y += 8.0 * chaseTailMix;
        pose.legFL.z -= 2.0 * chaseTailMix;
        pose.legFR.z -= 2.0 * chaseTailMix;
        pose.eyes.happy = chaseTailMix * 0.9;
        pose.mouth.open = (0.35 + 0.35 * Math.sin(rc.now * 0.018)) * chaseTailMix;
      } else if (speciesId === 'capybara') {
        pose.pelvis.y -= 2.5 * chaseTailMix;
        pose.chest.y -= 1.8 * chaseTailMix;
        pose.head.pitch = 0.08 * chaseTailMix;
        pose.eyes.happy = 0.95 * chaseTailMix;
        pose.earL.splay = 0.22 * Math.sin(rc.now * 0.014) * chaseTailMix;
        pose.earR.splay = -0.22 * Math.sin(rc.now * 0.014) * chaseTailMix;
      } else if (speciesId === 'mouse') {
        pose.pelvis.y -= 0.8 * chaseTailMix;
        pose.chest.y += 7.2 * chaseTailMix;
        pose.head.y += 8.2 * chaseTailMix;
        pose.head.pitch = 0.08 * chaseTailMix;
        pose.legFL.x = pose.legFL.x + (4.2 - pose.legFL.x) * chaseTailMix;
        pose.legFR.x = pose.legFR.x + (-4.2 - pose.legFR.x) * chaseTailMix;
        pose.legFL.y += 10.5 * chaseTailMix;
        pose.legFR.y += 10.5 * chaseTailMix;
        pose.legFL.z += 4.2 * chaseTailMix;
        pose.legFR.z += 4.2 * chaseTailMix;
        pose.tail.side = (48 + 38 * Math.sin(rc.now * 0.01)) * CAT_DEG;
        pose.tail.curlSide = 52 * CAT_DEG;
        pose.eyes.happy = 0.92 * chaseTailMix;
        pose.mouth.open = (0.3 + 0.3 * Math.sin(rc.now * 0.025)) * chaseTailMix;
      } else if (speciesId === 'duck') {
        // Pitterpat duck.rs DABBLE: truly upside-down plunge INTO flat pond - head hidden under water, bright orange webbed feet kicking HIGH above rump!
        const dab = smoothBell(0.10, 0.90, idleActionP);
        pose.denSubmerge = 0.96 * dab;
        pose.root.pitch = 2.68 * dab;
        pose.root.pivotY = 20;
        pose.root.y = 7.5 * dab;
        pose.legBL = { x: 11.6, y: -12.5 + 4.8 * Math.sin(rc.now * 0.026), z: -15.5 + 6.2 * Math.sin(rc.now * 0.026), curl: 0.0 };
        pose.legBR = { x: -11.6, y: -12.5 - 4.8 * Math.sin(rc.now * 0.026), z: -15.5 - 6.2 * Math.sin(rc.now * 0.026), curl: 0.0 };
        pose.tail.lift = 42 * CAT_DEG * dab;
        pose.tail.side = Math.sin(rc.now * 0.025) * 0.65 * dab;
        pose.wings = { spread: 0, flap: 0, sweep: 0 };
        if (dab > 0.55 && rc.now - this.lastIdleGlyphAt > 300) {
          this.lastIdleGlyphAt = rc.now;
          const sideOff = Math.random() > 0.5 ? 28 : -28;
          this.spawnFx('bubble', this.cx + sideOff * rc.scale, this.cy - 4 * rc.scale, (sideOff > 0 ? 10 : -10) * rc.scale, -30 * rc.scale, 950, 5.2 * rc.scale);
          this.spawnFx('ripple', this.cx, this.cy + 2 * rc.scale, 0, 0, 620, 18 * rc.scale);
        }
      } else if (speciesId === 'penguin') {
        // Polite bow holding a smooth pebble gift!
        const bow = smoothBell(0.12, 0.88, idleActionP);
        pose.chest.z += 4.5 * bow;
        pose.chest.y -= 4.2 * bow;
        pose.head.z += 6.0 * bow;
        pose.head.y -= 6.5 * bow;
        pose.head.pitch += 0.48 * bow;
        pose.wings = { spread: 0.52 * bow, flap: -0.2 * bow, sweep: 0.45 * bow };
        pose.eyes.happy = bow;
      } else if (speciesId === 'shark') {
        // Pitterpat shark.rs CIRCLE: sweeping banked orbit with curved spine & wake ripples
        pose.root.roll = -0.38 * chaseTailMix;
        pose.tail.side = -0.45 * chaseTailMix + 0.25 * Math.sin(rc.now * 0.014) * chaseTailMix;
        pose.tail.curlSide = -0.58 * chaseTailMix;
        pose.mouth.open = Math.max(pose.mouth.open, 0.42 * chaseTailMix);
      } else if (speciesId === 'axolotl') {
        // Float upright & wave front hand joyfully!
        pose.chest.y += 6.5 * chaseTailMix;
        pose.head.y += 7.5 * chaseTailMix;
        pose.head.roll = Math.sin(rc.now * 0.012) * 0.16 * chaseTailMix;
        pose.legFL.y += 12.5 * chaseTailMix + Math.sin(rc.now * 0.022) * 3.5 * chaseTailMix;
        pose.legFL.x = pose.legFL.x + (12.5 - pose.legFL.x) * chaseTailMix;
        pose.earL.pitch = Math.sin(rc.now * 0.028) * 0.45 * chaseTailMix;
        pose.earR.pitch = Math.sin(rc.now * 0.028) * 0.45 * chaseTailMix;
        pose.eyes.happy = chaseTailMix;
      } else if (speciesId === 'tortoise') {
        // Withdraw limbs & head cleanly inside domed shell and spin!
        const tuckPose = makeDefaultPoseForSpecies('tortoise');
        tuckPose.pelvis.y = 17.5;
        tuckPose.chest.y = 18.0;
        tuckPose.head = { x: 0, y: 18.5, z: 6.5, yaw: 0, pitch: 0.25, roll: 0 };
        tuckPose.legFL = { x: 6.5, y: 4.5, z: 6.5, curl: 1 };
        tuckPose.legFR = { x: -6.5, y: 4.5, z: 6.5, curl: 1 };
        tuckPose.legBL = { x: 6.5, y: 4.5, z: -6.0, curl: 1 };
        tuckPose.legBR = { x: -6.5, y: 4.5, z: -6.0, curl: 1 };
        tuckPose.eyes.open = 0;
        pose = blendCatPose(pose, tuckPose, Math.min(1, chaseTailMix * 1.4));
      } else {
        const chasePose = buildWalkPose(this.stridePhase);
        chasePose.pelvis.x = this.idleActionDir * 5.0;
        chasePose.pelvis.z = -12;
        chasePose.head.yaw = this.idleActionDir * 68 * CAT_DEG;
        chasePose.head.pitch = 12 * CAT_DEG;
        chasePose.head.roll = -this.idleActionDir * 14 * CAT_DEG;
        chasePose.tail.lift = speciesId === 'shiba' ? 88 * CAT_DEG : 24 * CAT_DEG;
        chasePose.tail.side = this.idleActionDir * 68 * CAT_DEG;
        chasePose.tail.curlSide = this.idleActionDir * 85 * CAT_DEG;
        chasePose.tail.curlUp = speciesId === 'shiba' ? 140 * CAT_DEG : 15 * CAT_DEG;
        pose = blendCatPose(pose, chasePose, chaseTailMix);
      }
    } else if (meowMix > 0.01) {
      pose.chest.y += (isSwimmer ? 1.5 : 3.2) * meowMix;
      pose.pelvis.y += (isSwimmer ? 0.5 : 1.4) * meowMix;
      pose.head.y += (isSwimmer ? 1.5 : 2.6) * meowMix;
      if (speciesId === 'wolf') {
        pose.head.pitch -= 54 * CAT_DEG * meowMix;
        pose.chest.y += 3.5 * meowMix;
        pose.earL.pitch = -18 * CAT_DEG * meowMix;
        pose.earR.pitch = -18 * CAT_DEG * meowMix;
      } else if (speciesId === 'panda') {
        if (idleActionP < 0.45) {
          const inh = smoothstep01(0.10, 0.44, idleActionP);
          pose.head.pitch -= 0.48 * inh;
          pose.head.y += 3.2 * inh;
          pose.chest.y += 2.5 * inh;
          pose.eyes.open = Math.max(0.2, 1 - 0.8 * inh);
        } else {
          const snz = smoothBell(0.45, 0.88, idleActionP);
          pose.head.pitch += 0.56 * snz;
          pose.head.y -= 4.5 * snz;
          pose.chest.y -= 3.2 * snz;
          pose.earL.splay += 0.42 * snz;
          pose.earR.splay += 0.42 * snz;
          pose.mouth.open = Math.max(pose.mouth.open, 0.85 * snz);
        }
      } else if (speciesId === 'rabbit') {
        pose.pelvis.y -= 1.8 * meowMix;
        pose.chest.y += 7.5 * meowMix;
        pose.head.y += 8.8 * meowMix;
        pose.head.pitch -= 0.16 * meowMix;
        pose.legFL.y += 11.5 * meowMix;
        pose.legFR.y += 11.5 * meowMix;
        pose.earL = { pitch: -0.15 * meowMix, splay: 0.08 };
        pose.earR = { pitch: -0.15 * meowMix, splay: 0.08 };
      } else if (speciesId === 'mouse') {
        // Stand tall skyward sniffing + squeaking!
        pose.chest.y += 8.5 * meowMix;
        pose.head.y += 10.2 * meowMix;
        pose.head.pitch -= 0.36 * meowMix;
        pose.legFL.y += 12.0 * meowMix;
        pose.legFR.y += 12.0 * meowMix;
        pose.earL = { pitch: -0.22 * meowMix, splay: 0.2 };
        pose.earR = { pitch: -0.22 * meowMix, splay: 0.2 };
      } else if (speciesId === 'duck') {
        // Pitterpat duck.rs QUACK: rhythmic opening bill + gentle wing pop + Note glyph clear of speech pill
        const say = Math.max(0, Math.sin(idleActionP * CAT_TAU * 2.2)) * meowMix;
        pose.head.pitch -= 0.24 * say;
        pose.wings = { spread: 0.34 * say, flap: 0.14 * say, sweep: 0.08 };
        pose.mouth.open = Math.max(pose.mouth.open, 0.92 * say);
        if (say > 0.72 && rc.now - this.lastIdleGlyphAt > 380) {
          this.lastIdleGlyphAt = rc.now;
          this.spawnFx('note', this.cx + 38 * rc.scale, this.cy - 22 * rc.scale, 16 * rc.scale, -18 * rc.scale, 900, 7.2 * rc.scale);
        }
      } else if (speciesId === 'penguin') {
        // Classic skyward NOOT call with spread flippers!
        pose.head.pitch -= 0.76 * meowMix;
        pose.chest.y += 3.0 * meowMix;
        pose.wings = { spread: 0.85 * meowMix, flap: 0.35 * meowMix, sweep: 0.15 };
        pose.mouth.open = Math.max(pose.mouth.open, 0.88 * meowMix);
      } else if (speciesId === 'shark') {
        // Pitterpat shark.rs SMILE: clear upward tilt showing crisp 2-row toothy grin!
        pose.root.pitch = -0.34 * meowMix;
        pose.head.pitch = -0.30 * meowMix;
        pose.head.roll += 0.18 * meowMix;
        pose.mouth.open = Math.max(pose.mouth.open, 0.92 * meowMix);
      } else if (speciesId === 'axolotl') {
        pose.head.pitch -= 0.22 * meowMix;
        pose.earL.pitch = Math.sin(rc.now * 0.03) * 0.48 * meowMix;
        pose.earR.pitch = Math.sin(rc.now * 0.03) * 0.48 * meowMix;
        pose.mouth.open = Math.max(pose.mouth.open, 0.85 * meowMix);
      } else if (speciesId === 'tortoise') {
        // Settle slightly lower and crane neck forward to munch strawberry, keeping legs clearly visible!
        pose.pelvis.y = pose.pelvis.y + (16.5 - pose.pelvis.y) * meowMix;
        pose.chest.y = pose.chest.y + (17.0 - pose.chest.y) * meowMix;
        pose.head.y = pose.head.y + (22.5 - pose.head.y) * meowMix;
        pose.head.z += 4.5 * meowMix;
        pose.mouth.open = (0.35 + 0.35 * Math.sin(rc.now * 0.02)) * meowMix;
      } else {
        pose.head.pitch -= 16 * CAT_DEG * meowMix;
        pose.head.roll += this.idleActionDir * 10 * CAT_DEG * meowMix;
      }
      if (spec.tail.enabled && !isSwimmer) {
        pose.tail.lift += 16 * CAT_DEG * meowMix;
        pose.tail.curlUp += 14 * CAT_DEG * meowMix;
      }
      pose.mouth.open = Math.max(pose.mouth.open, smoothBell(0.12, 0.68, idleActionP) * 0.95);
      if (idleActionP < 0.78 && speciesId !== 'panda' && speciesId !== 'shark') {
        pose.eyes.happy = Math.max(pose.eyes.happy, meowMix * 0.85);
      }
    }

    if (activeIdle === 'shake' && shakeIdleMix > 0.01 && (speciesId === 'shark' || speciesId === 'duck' || speciesId === 'clownfish')) {
      if (speciesId === 'shark') {
        // Pitterpat shark.rs PEEK (clean straight vertical spyhop emerging out of flat pond!)
        pose.denSubmerge = 0.96 * shakeIdleMix;
        pose.root.y = -18 * shakeIdleMix;
        pose.root.pitch = -1.32 * shakeIdleMix;
        pose.root.pivotY = 18;
        pose.head.pitch = 1.18 * shakeIdleMix;
        pose.head.yaw = 0.45 * Math.sin(idleActionP * CAT_TAU * 1.1) * shakeIdleMix;
        pose.tail.side = 0;
        pose.tail.curlSide = 0;
        if (rc.now - this.lastIdleGlyphAt > 560) {
          this.lastIdleGlyphAt = rc.now;
          this.spawnFx('ripple', this.cx, this.cy + 2 * rc.scale, 0, 0, 560, 14 * rc.scale);
        }
      } else if (speciesId === 'duck') {
        // Pitterpat duck.rs WAGGLE: lean forward, glance sharply back over shoulder, wag tail!
        pose.root.pitch += 0.24 * shakeIdleMix;
        pose.head.yaw = -1.78 * shakeIdleMix;
        pose.head.pitch -= 0.12 * shakeIdleMix;
        pose.head.roll = 0.18 * shakeIdleMix;
        pose.tail.side = 0.88 * Math.sin(rc.now * 0.036) * shakeIdleMix;
        pose.tail.lift += 22 * CAT_DEG * shakeIdleMix;
        pose.mouth.open = 0.42 * shakeIdleMix;
        pose.eyes.happy = shakeIdleMix;
      } else {
        // Pitterpat clownfish.rs PEEK: looks both ways
        const look = Math.sin(idleActionP * CAT_TAU);
        pose.root.yaw = 0.62 * look * shakeIdleMix;
        pose.head.yaw = 0.35 * look * shakeIdleMix;
        pose.root.y += 4.5 * shakeIdleMix;
      }
    } else if (activeIdle === 'stretch' && stretchIdleMix > 0.01 && (speciesId === 'shark' || speciesId === 'duck' || speciesId === 'clownfish')) {
      if (speciesId === 'shark') {
        // Pitterpat shark.rs BOOP: gentle closed-mouth nose-up approach asking for a boop
        pose.root.pitch = -0.34 * stretchIdleMix;
        pose.head.pitch = -0.22 * stretchIdleMix;
        pose.chest.z += 5.5 * stretchIdleMix;
        pose.head.z += 8.0 * stretchIdleMix;
        pose.mouth.open = 0;
        pose.tail.side = 0.24 * Math.sin(rc.now * 0.01) * stretchIdleMix;
      } else if (speciesId === 'duck') {
        // Pitterpat duck.rs PREEN: shake wings first then turn head neatly sideways onto lifted wing
        if (idleActionP < 0.42) {
          const sh = Math.sin((idleActionP / 0.42) * Math.PI);
          pose.root.roll = 0.24 * Math.sin(rc.now * 0.036) * sh;
          pose.wings = { spread: 0.45 * sh, flap: 0.22 * Math.sin(rc.now * 0.036) * sh, sweep: 0.12 };
          pose.tail.side = 0.55 * Math.sin(rc.now * 0.036) * sh;
        } else {
          const pr = smoothBell(0.42, 0.94, idleActionP);
          pose.root.squash = 1 - 0.06 * pr;
          pose.head.yaw = -1.35 * pr;
          pose.head.x = 12.5 * pr;
          pose.head.y = 43.0 + 6.0 * (1 - pr);
          pose.head.pitch = (0.30 + 0.08 * Math.sin(rc.now * 0.02)) * pr;
          pose.head.z = 14.5 - 7.5 * pr;
          pose.wings = { spread: 0.56 * pr, flap: 0.16 * pr, sweep: 0.24 };
        }
      } else {
        // Pitterpat clownfish.rs FAN: nose-down fanning eggs over anemone
        pose.root.pitch = 0.42 * stretchIdleMix;
        pose.root.y -= 3.5 * stretchIdleMix;
        pose.tail.side = 0.24 * Math.sin(rc.now * 0.024) * stretchIdleMix;
        pose.denSubmerge = 0.25 * stretchIdleMix;
      }
    }

    if (this.happyBlend > 0.01 && !isSwatting && !(activeIdle === 'shake' && (speciesId === 'shark' || speciesId === 'duck' || speciesId === 'clownfish'))) {
      const happyPose = makeDefaultPoseForSpecies(speciesId);
      const wig = Math.sin(rc.now * 0.036);
      if (isPredatorSwimmer) {
        // Heavy slow whole-body shark wag (1.7 Hz, distinct from fast cute clownfish wiggle!)
        const hWig = Math.sin(rc.now * 0.0108);
        happyPose.root.roll = clampNumber(hWig * 0.16, -0.22, 0.22);
        happyPose.tail.side = 0.48 * hWig;
        happyPose.tail.curlSide = 0.58 * Math.sin(rc.now * 0.0108 - 0.5);
        happyPose.head.pitch = -0.10;
        happyPose.mouth.open = 0.48;
      } else if (isSwimmer) {
        happyPose.root.y += 4 * Math.abs(Math.sin(rc.now * 0.016));
        happyPose.tail.side = 0.45 * wig;
        happyPose.tail.curlSide = 0.55 * wig;
      } else if (speciesId === 'frog' || speciesId === 'rabbit') {
        happyPose.root.y += 12 * Math.abs(Math.sin(rc.now * 0.014));
        happyPose.head.roll = wig * 0.16;
      } else if (speciesId === 'gecko') {
        happyPose.root.roll = wig * 0.12;
        happyPose.head.roll = wig * 0.18;
        happyPose.tail.side = 35 * CAT_DEG * wig;
      } else if (speciesId === 'horse' || speciesId === 'cow' || speciesId === 'goat' || speciesId === 'sheep') {
        happyPose.root.y += 6 * Math.abs(Math.sin(rc.now * 0.015));
        happyPose.head.roll = wig * 0.15;
        happyPose.earL.splay = 0.25;
        happyPose.earR.splay = 0.25;
      } else if (speciesId === 'panda' || speciesId === 'capybara') {
        happyPose.root.roll = wig * 0.10;
        happyPose.head.roll = wig * 0.14;
        happyPose.chest.y += 2.5;
      } else if (speciesId === 'duck') {
        // Pitterpat duck.rs Dance on the ground: alternating webbed foot taps, side sway & fluttering wings!
        const beat = Math.sin(rc.now * 0.0072);
        const hop2 = Math.sin(rc.now * 0.0144);
        happyPose.root.roll = 0.17 * beat;
        happyPose.head.roll = -0.20 * beat;
        happyPose.tail.side = 0.52 * hop2;
        happyPose.legBL.y = 6.2 * Math.max(0, -beat);
        happyPose.legBR.y = 6.2 * Math.max(0, beat);
        happyPose.wings = { spread: 0.45 + 0.20 * hop2, flap: 0.22 * hop2, sweep: 0.12 };
        happyPose.mouth.open = 0.35;
        if (rc.now - this.lastIdleGlyphAt > 620) {
          this.lastIdleGlyphAt = rc.now;
          this.spawnFx('note', this.cx + 10 * rc.scale, this.cy - 32 * rc.scale, 10 * rc.scale, -24 * rc.scale, 860, 7.0 * rc.scale);
        }
      } else if (speciesId === 'penguin') {
        happyPose.root.roll = wig * 0.18;
        happyPose.root.y += 7.5 * Math.abs(Math.sin(rc.now * 0.015));
        happyPose.wings = { spread: 0.82, flap: wig * 0.65, sweep: 0.15 };
        happyPose.mouth.open = 0.4;
      } else if (speciesId === 'mouse') {
        happyPose.root.y += 9.5 * Math.abs(Math.sin(rc.now * 0.018));
        happyPose.chest.y += 6.5;
        happyPose.head.y += 7.5;
        happyPose.legFL = { x: 6, y: 12, z: 12, curl: 0.4 };
        happyPose.legFR = { x: -6, y: 12, z: 12, curl: 0.4 };
      } else if (speciesId === 'axolotl') {
        happyPose.root.y += 7.5;
        happyPose.earL.pitch = wig * 0.45;
        happyPose.earR.pitch = wig * 0.45;
        happyPose.tail.side = wig * 0.45;
      } else if (speciesId === 'tortoise') {
        happyPose.root.roll = wig * 0.09;
        happyPose.head.z += 3.5;
        happyPose.tail.side = wig * 0.4;
      } else {
        happyPose.pelvis = { x: wig * 1.8, y: 18, z: -9, roll: wig * 0.08 };
        happyPose.chest = { x: wig * 2.2, y: 34, z: 5, roll: wig * 0.12 };
        happyPose.head = { x: wig * 2.0, y: 54, z: 14, yaw: 0, pitch: -4 * CAT_DEG, roll: wig * 0.16 };
        happyPose.legFL = { x: 9, y: 20, z: 12, curl: 0.4 };
        happyPose.legFR = { x: -9, y: 20, z: 12, curl: 0.4 };
        happyPose.legBL = { x: 9, y: 0, z: -6, curl: 0 };
        happyPose.legBR = { x: -9, y: 0, z: -6, curl: 0 };
      }
      if (!isPredatorSwimmer) {
        happyPose.eyes.happy = 1;
      }
      pose = blendCatPose(pose, happyPose, this.happyBlend);
    }

    // 7) Click Interactions (per-species authentic actions; cat unchanged)
    if (isSwatting) {
      if (isPredatorSwimmer) {
        if (this.swatKind === 'both') {
          // Pitterpat shark.rs Mood::Play Breach Leap high out of water pond (banked corkscrew twist, NO upside-down dot mouth!)
          const leap = Math.sin(Math.PI * swatP);
          pose.root.y += 48 * leap;
          pose.root.pitch = -0.88 * Math.sin(clampNumber(swatP / 0.48, 0, 1) * Math.PI * 0.5) + 1.50 * smoothstep01(0.40, 0.88, swatP);
          pose.root.roll = 0.72 * Math.sin(swatP * CAT_TAU);
          pose.mouth.open = Math.max(pose.mouth.open, 0.62 * leap);
          pose.tail.side = 0.44 * Math.sin(swatP * CAT_TAU * 1.4);
          pose.tail.curlSide = 0.52 * Math.sin(swatP * CAT_TAU * 1.4 - 0.5);
          pose.shadow.scale *= 1 - 0.40 * leap;
          pose.shadow.alpha *= 1 - 0.48 * leap;
          if (swatP >= 0.82 && !this.swatSplashIn) {
            this.swatSplashIn = true;
            this.spawnSplashBurst(this.cx, this.cy, rc.scale * 1.05, false, 6);
          }
        } else {
          // Fast Predator Torpedo Lunge Bite (straight thrust, crisp upper+lower teeth!)
          const lunge = Math.sin(Math.PI * swatP);
          pose.root.pitch = -0.10 * lunge;
          pose.chest.z += 12.0 * lunge;
          pose.pelvis.z += 12.0 * lunge;
          pose.head.z += 14.0 * lunge;
          pose.head.pitch = -0.16 * lunge;
          pose.mouth.open = Math.max(pose.mouth.open, 1.12 * lunge);
          pose.tail.side = 0.06 * Math.sin(swatP * CAT_TAU);
          pose.tail.curlSide = 0.10 * Math.sin(swatP * CAT_TAU - 0.5);
        }
      } else if (isSwimmer) {
        const dartS = Math.sin(Math.PI * swatP);
        pose.chest.z += 6.5 * dartS;
        pose.pelvis.z += 6.5 * dartS;
        pose.head.z += 7.5 * dartS;
        pose.root.pitch = -12 * CAT_DEG * dartS;
        pose.tail.side = 0.48 * Math.sin(swatP * CAT_TAU * 2.5);
        pose.tail.curlSide = 0.62 * Math.sin(swatP * CAT_TAU * 2.5 - 0.6);
      } else if (speciesId === 'mouse') {
        const sit = Math.sin(Math.PI * swatP);
        pose.chest.y += 7.5 * sit;
        pose.head.y += 8.2 * sit;
        const rub = Math.sin(swatP * CAT_TAU * 2.0);
        pose.legFL = { x: 4.5, y: 12.5 * sit + rub * 2.0, z: 12.5, curl: 0.45 };
        pose.legFR = { x: -4.5, y: 12.5 * sit - rub * 2.0, z: 12.5, curl: 0.45 };
        pose.eyes.happy = sit;
      } else if (speciesId === 'duck') {
        if (this.swatKind === 'both') {
          // Pitterpat duck.rs Mood::Play: Flap into the air!
          const hop = Math.sin(Math.PI * swatP);
          pose.root.y += 34.0 * hop;
          pose.root.pitch = -0.18 * hop;
          pose.wings = { spread: 1.06 * Math.min(1, hop * 1.4), flap: Math.sin(swatP * CAT_TAU * 3.0) * 0.85, sweep: 0.16 };
          pose.legBL = { x: 5.8, y: 7.0 * hop, z: -14.0 * hop, curl: 0.72 * hop };
          pose.legBR = { x: -5.8, y: 7.0 * hop, z: -14.0 * hop, curl: 0.72 * hop };
          pose.mouth.open = Math.max(pose.mouth.open, 0.85 * hop);
          pose.shadow.scale *= 1 - 0.34 * hop;
          pose.shadow.alpha *= 1 - 0.45 * hop;
        } else {
          // Pitterpat Tap::Peck: snappy deeper forward peck bob + quick wing pop
          const peck = Math.sin(Math.PI * swatP);
          pose.root.pitch += 0.34 * peck;
          pose.head.pitch += 0.68 * peck;
          pose.head.z += 7.5 * peck;
          pose.wings = { spread: 0.38 * peck, flap: 0.25 * peck, sweep: 0.08 };
          pose.mouth.open = Math.max(pose.mouth.open, 0.72 * peck);
        }
      } else if (speciesId === 'penguin') {
        if (this.swatKind === 'both') {
          const hop = Math.abs(Math.sin(swatP * CAT_TAU));
          pose.root.y += 9.5 * hop;
          pose.root.roll = Math.sin(swatP * CAT_TAU * 2.0) * 0.22;
          pose.wings = { spread: 0.9, flap: Math.sin(swatP * CAT_TAU * 3) * 0.75, sweep: 0.1 };
          pose.eyes.happy = 1;
        } else {
          // Belly slide burst!
          const slide = Math.sin(Math.PI * swatP);
          pose = blendCatPose(pose, buildBipedWaddlePose(swatP * 2, true, 'penguin'), slide);
          pose.eyes.happy = slide;
        }
      } else if (speciesId === 'axolotl') {
        const pop = Math.sin(Math.PI * swatP);
        if (this.swatKind === 'both') {
          pose.root.y += 12.0 * pop;
          pose.legFL = { x: 18.5, y: 6 * pop, z: 17.5, curl: 0 };
          pose.legFR = { x: -18.5, y: 6 * pop, z: 17.5, curl: 0 };
          pose.legBL = { x: 18.8, y: 5 * pop, z: -16.0, curl: 0 };
          pose.legBR = { x: -18.8, y: 5 * pop, z: -16.0, curl: 0 };
          pose.eyes.happy = pop;
        } else {
          pose.head.pitch -= 0.22 * pop;
          pose.mouth.open = Math.max(pose.mouth.open, 0.82 * pop);
          pose.earL.pitch = Math.sin(swatP * CAT_TAU * 2.5) * 0.45;
          pose.earR.pitch = Math.sin(swatP * CAT_TAU * 2.5) * 0.45;
          pose.eyes.happy = 0.85 * pop;
        }
      } else if (speciesId === 'tortoise') {
        if (this.swatKind === 'both') {
          const crane = Math.sin(Math.PI * swatP);
          pose.head.z += 7.5 * crane;
          pose.head.y += 6.2 * crane;
          pose.head.pitch -= 0.28 * crane;
          pose.eyes.happy = crane;
        } else {
          const hide = Math.sin(Math.PI * swatP);
          const tucked = makeDefaultPoseForSpecies('tortoise');
          tucked.pelvis.y = 17.5;
          tucked.chest.y = 18.0;
          tucked.head = { x: 0, y: 18.5, z: 6.5, yaw: 0, pitch: 0.25, roll: 0 };
          tucked.legFL = { x: 6.5, y: 4.5, z: 6.5, curl: 1 };
          tucked.legFR = { x: -6.5, y: 4.5, z: 6.5, curl: 1 };
          tucked.legBL = { x: 6.5, y: 4.5, z: -6.0, curl: 1 };
          tucked.legBR = { x: -6.5, y: 4.5, z: -6.0, curl: 1 };
          tucked.eyes.open = 0;
          pose = blendCatPose(pose, tucked, hide);
        }
      } else if (speciesId === 'horse') {
        if (this.swatKind === 'both') {
          const rear = Math.sin(Math.PI * swatP);
          pose.pelvis.y -= 2.5 * rear;
          pose.chest.y += 12.0 * rear;
          pose.chest.z -= 7.0 * rear;
          pose.head.y += 14.0 * rear;
          pose.head.z -= 8.0 * rear;
          pose.head.pitch -= 0.44 * rear;
          pose.legFL.y += 22.0 * rear;
          pose.legFR.y += 19.5 * rear;
          pose.legFL.curl = 0.68 * rear;
          pose.legFR.curl = 0.60 * rear;
        } else {
          const lift = swatP < 0.48 ? Math.sin((swatP / 0.48) * Math.PI) : 0;
          const legKey: CatLegKey = this.swatSide > 0 ? 'legFL' : 'legFR';
          pose[legKey].y += 15.0 * lift;
          pose[legKey].z += 4.5 * lift;
          pose[legKey].curl = 0.52 * lift;
          pose.head.pitch -= 0.14 * Math.sin(Math.PI * swatP);
          pose.mouth.open = Math.max(pose.mouth.open, 0.5 * Math.sin(Math.PI * swatP));
        }
      } else if (speciesId === 'goat' || speciesId === 'sheep') {
        const lunge = Math.sin(Math.PI * swatP);
        pose.chest.y -= 4.2 * lunge;
        pose.head.pitch += 0.44 * lunge;
        pose.head.z += 5.5 * lunge;
        pose.chest.z += 4.0 * lunge;
        pose.legFL.z += 3.5 * lunge;
        pose.legFR.z += 3.5 * lunge;
      } else if (speciesId === 'cow') {
        const lift = swatP < 0.50 ? Math.sin((swatP / 0.50) * Math.PI) : 0;
        const legKey: CatLegKey = this.swatSide > 0 ? 'legFL' : 'legFR';
        pose[legKey].y += 10.5 * lift;
        pose[legKey].curl = 0.35 * lift;
        pose.head.pitch += 0.20 * Math.sin(swatP * CAT_TAU);
      } else if (speciesId === 'rabbit') {
        if (this.swatKind === 'both') {
          const binky = Math.sin(Math.PI * swatP);
          pose.root.y += 20 * binky;
          pose.root.yaw = wrapAngle(pose.root.yaw + 0.72 * Math.sin(swatP * CAT_TAU));
          pose.earL = { pitch: 0.4 * binky, splay: 0.45 * binky };
          pose.earR = { pitch: 0.4 * binky, splay: 0.45 * binky };
          pose.eyes.happy = binky;
        } else {
          const thumpUp = swatP < 0.48 ? Math.sin((swatP / 0.48) * Math.PI) : 0;
          const hindKey: CatLegKey = this.swatSide > 0 ? 'legBL' : 'legBR';
          pose[hindKey].y += 13.5 * thumpUp;
          pose[hindKey].z -= 3.5 * thumpUp;
          pose.root.squash = swatP >= 0.48 && swatP < 0.72 ? 0.88 : 1;
          pose.earL.pitch = -0.18;
          pose.earR.pitch = -0.18;
        }
      } else if (speciesId === 'frog') {
        const lunge = Math.sin(Math.PI * swatP);
        pose.root.y += 13.0 * lunge;
        pose.chest.z += 5.5 * lunge;
        pose.head.z += 6.5 * lunge;
        pose.eyes.open = 1.15;
        pose.mouth.open = 0.88 * lunge;
      } else if (speciesId === 'gecko') {
        const pounce = Math.sin(Math.PI * swatP);
        pose.root.y += 6.5 * pounce;
        pose.head.z += 4.5 * pounce;
        pose.head.roll += 0.24 * pounce;
        pose.eyes.happy = 0.75 * pounce;
      } else if (speciesId === 'capybara') {
        const pop = Math.sin(Math.PI * swatP);
        pose.root.y += 4.5 * pop;
        pose.eyes.open = 1.18;
        pose.earL.splay = Math.sin(swatP * CAT_TAU * 3) * 0.42;
        pose.earR.splay = -Math.sin(swatP * CAT_TAU * 3) * 0.42;
      } else if (speciesId === 'panda') {
        const bat = Math.sin(Math.PI * swatP);
        const legKey: CatLegKey = this.swatSide > 0 ? 'legFL' : 'legFR';
        pose.chest.y += 4.2 * bat;
        pose.head.y += 3.0 * bat;
        pose[legKey].y += 19.5 * bat;
        pose[legKey].z += 6.5 * bat;
        pose[legKey].curl = 0.35 * bat;
        pose.eyes.open = Math.max(pose.eyes.open, 1.05);
      } else {
        const swatPose = samplePawSlamPose(this.swatKind, swatP, this.yaw);
        const clickEn = smoothstep01(0, 0.1, swatP) * (1 - smoothstep01(0.76, 1, swatP));
        const activeKeys: readonly CatLegKey[] = isDoubleSwat
          ? ['legFL', 'legFR']
          : this.swatSide > 0
            ? ['legFL']
            : ['legFR'];
        const movAtten = moveStrength > 0.3 ? moveStrength : 0;
        pose.root.yaw = wrapAngle(pose.root.yaw + swatPose.root.yaw);
        for (const k of ['pelvis', 'chest', 'head', 'earL', 'earR', 'tail', 'eyes'] as const) {
          if (k === 'eyes') {
            pose.eyes.open = Math.max(pose.eyes.open, swatPose.eyes.open);
            continue;
          }
          if (k === 'tail' && speciesId !== 'cat') continue;
          const att = k === 'pelvis' ? 1 - 0.55 * movAtten : k === 'chest' ? 1 - 0.3 * movAtten : 1 - 0.15 * movAtten;
          const baseG = PAW_CLIP_BASE[k] as Record<string, number>;
          const targetG = swatPose[k] as Record<string, number>;
          const dstG = pose[k] as Record<string, number>;
          for (const prop of Object.keys(targetG)) {
            dstG[prop] += (targetG[prop] - baseG[prop]) * att;
          }
        }
        for (const k of ['legFL', 'legFR', 'legBL', 'legBR'] as const) {
          const targetL = swatPose[k];
          if (activeKeys.includes(k)) {
            const hitEnv = smoothstep01(0.12, PAW_HIT_PHASE, swatP) * (1 - smoothstep01(0.56, 0.86, swatP));
            let pawX = pose[k].x + (targetL.x - pose[k].x) * clickEn;
            let pawY = pose[k].y + (targetL.y - pose[k].y) * clickEn;
            let pawZ = pose[k].z + (targetL.z - pose[k].z) * clickEn;
            const pawCurl = pose[k].curl + (targetL.curl - pose[k].curl) * clickEn;
            if (hitEnv > 0.01) {
              const aimAnchorX = this.swatHit ? this.swatHitX : this.cx;
              const aimAnchorY = this.swatHit ? this.swatHitY : this.cy;
              const rigDx = (this.swatTargetX - aimAnchorX) / Math.max(0.1, rigScale);
              const rigDz = (this.swatTargetY - aimAnchorY) / Math.max(0.1, rigScale * CAT_SIN_EL);
              const cy = Math.cos(this.yaw);
              const sy = Math.sin(this.yaw);
              const hitX = isDoubleSwat ? 0 : this.swatSide * PAW_SLAM_X;
              const hitZ = PAW_SLAM_Z + 1.8;
              let reachX = rigDx - (hitX * cy + hitZ * sy);
              let reachZ = rigDz - (-hitX * sy + hitZ * cy);
              const reachD = Math.hypot(reachX, reachZ);
              if (reachD > 8) {
                reachX *= 8 / reachD;
                reachZ *= 8 / reachD;
              }
              const locX = (reachX * cy - reachZ * sy) * hitEnv;
              const locZ = (reachX * sy + reachZ * cy) * hitEnv;
              pawX += locX;
              pawZ += locZ;
              const leanW = 0.25 / activeKeys.length;
              pose.chest.x += locX * leanW;
              pose.chest.z += locZ * leanW;
            }
            pose[k] = { x: pawX, y: pawY, z: pawZ, curl: pawCurl };
          } else if (movAtten < 0.99) {
            const baseL = PAW_CLIP_BASE[k];
            const w = 1 - movAtten;
            pose[k].x += (targetL.x - baseL.x) * w;
            pose[k].y += (targetL.y - baseL.y) * w;
            pose[k].z += (targetL.z - baseL.z) * w;
            pose[k].curl += (targetL.curl - baseL.curl) * w;
          }
        }
      }
    }

    // 8) Shake Hard Belly-Up Dizzy Pose (swimmers reel sideways without cat belly-up legs!)
    if (this.dizzyBlend > 0.01) {
      const wob = Math.sin(rc.now * 0.022);
      if (isHooved || speciesId === 'capybara' || isBiped || isPlod || isSwimmer) {
        const reelPose = makeDefaultPoseForSpecies(speciesId);
        const sway = Math.sin(rc.now * 0.014);
        reelPose.root.roll = sway * (isPlod ? 0.22 : isSwimmer ? 0.46 : 0.38);
        reelPose.root.pitch = isSwimmer ? Math.cos(rc.now * 0.012) * 0.18 : 0;
        reelPose.head.roll = -sway * 0.42;
        reelPose.head.yaw = Math.cos(rc.now * 0.012) * 0.36;
        reelPose.earL.splay = 0.35;
        reelPose.earR.splay = 0.35;
        if (isBiped) {
          reelPose.wings = { spread: 0.48, flap: sway * 0.25, sweep: 0.1 };
        }
        if (isPlod) {
          reelPose.head = { x: 0, y: 14.5, z: 12.0, yaw: 0, pitch: 0.12, roll: -sway * 0.25 };
        }
        reelPose.eyes.dizzy = 1;
        reelPose.eyes.phase = rc.now * 0.014;
        pose = blendCatPose(pose, reelPose, this.dizzyBlend);
      } else {
        const dizzyPose = makeDefaultCatPose();
        dizzyPose.pelvis = { x: wob * 2, y: 15, z: -16, roll: Math.PI };
        dizzyPose.chest = { x: -wob * 2, y: 16, z: 12, roll: Math.PI };
        dizzyPose.head = { x: wob * 2, y: 23, z: 25, yaw: 0, pitch: -42 * CAT_DEG, roll: Math.PI + wob * 0.15 };
        dizzyPose.legFL = { x: 10 + wob * 2, y: 38, z: 12, curl: 0.45 };
        dizzyPose.legFR = { x: -10 - wob * 2, y: 38, z: 12, curl: 0.45 };
        dizzyPose.legBL = { x: 11 - wob * 2, y: 36, z: -15, curl: 0.45 };
        dizzyPose.legBR = { x: -11 + wob * 2, y: 36, z: -15, curl: 0.45 };
        dizzyPose.tail = { lift: -12 * CAT_DEG, side: 40 * CAT_DEG, curlUp: 0, curlSide: 90 * CAT_DEG, wave: 0, phase: 0, ground: 1 };
        dizzyPose.eyes.dizzy = 1;
        dizzyPose.eyes.phase = rc.now * 0.014;
        pose = blendCatPose(pose, dizzyPose, this.dizzyBlend);
      }
    }

    // 8b) Second-Order Dash/Turn Inertia & Centrifugal Tail Whip + Airborne Gallop Bounce
    const wIn = this.inertiaWeight * (1 - this.rollBlend);
    if (wIn > 0.01) {
      const sinYaw = Math.sin(this.yaw);
      const dLagX = this.inertiaTx - this.inertiaVx;
      const dLagZ = this.inertiaTz - this.inertiaVz;
      const fwdLag = 6 * Math.tanh(((dLagX * sinYaw + dLagZ * cosYaw) * 0.02) / 6) * wIn;
      const sideLag = 4 * Math.tanh(((dLagX * cosYaw - dLagZ * sinYaw) * 0.016) / 4) * wIn;
      pose.pelvis.z += fwdLag * 0.4;
      pose.chest.z += fwdLag * 0.8;
      pose.head.z += fwdLag * 1.35;
      pose.head.y -= Math.abs(fwdLag) * 0.3;
      pose.chest.y -= Math.abs(fwdLag) * 0.15;
      pose.head.pitch += fwdLag * 0.022;
      pose.pelvis.x += sideLag * 0.3;
      pose.chest.x += sideLag * 0.6;
      pose.head.x += sideLag * 1.1;
      pose.head.roll -= sideLag * 0.02;
      pose.earL.pitch += Math.max(0, -fwdLag) * 0.02;
      pose.earR.pitch += Math.max(0, -fwdLag) * 0.02;
      const tailTurn = 0.75 * Math.tanh(this.tailTurnX / 0.75) * wIn;
      pose.tail.side -= tailTurn * 0.6;
      pose.tail.curlSide -= tailTurn * 1.5;
      pose.tail.curlUp += 0.3 * Math.tanh((fwdLag * 0.05) / 0.3);
    }
    const wakeHopLift = rc.now < this.wakeHopUntil
      ? Math.sin(clampNumber((this.wakeHopUntil - rc.now) / 260, 0, 1) * Math.PI) * 11
      : 0;
    const totalBounce = this.runBounce + wakeHopLift;
    if (totalBounce > 0.05 && this.rollBlend < 0.5) {
      const bAmt = totalBounce * (1 - this.rollBlend);
      pose.root.y += bAmt;
      pose.shadow.scale *= Math.max(0.55, 1 - 0.012 * bAmt);
      pose.shadow.alpha *= Math.max(0.45, 1 - 0.015 * bAmt);
    }

    // 9) Scroll 3D Somersault Roll Ball + Belly-Tucked Tail + Dynamic Ears
    if (this.rollBlend > 0.004) {
      const c = CAT_TAU * this.rollPhase;
      const a = Math.pow(0.5 + 0.5 * Math.cos(c - 130 * CAT_DEG), 1.5);
      if (isSwimmer || isSprawler) {
        pose.root.roll = wrapAngle(pose.root.roll + wrapAngle(c) * this.rollBlend);
        pose.root.y += 5.5 * Math.sin(clampNumber(this.rollBlend, 0, 1) * Math.PI * 0.5);
      } else if (isPlod) {
        // Tortoise tucks inside shell and spins swiftly in-place along ground!
        const tuckPose = makeDefaultPoseForSpecies('tortoise');
        tuckPose.pelvis.y = 17.5;
        tuckPose.chest.y = 18.0;
        tuckPose.head = { x: 0, y: 18.5, z: 6.5, yaw: 0, pitch: 0.25, roll: 0 };
        tuckPose.legFL = { x: 6.5, y: 4.5, z: 6.5, curl: 1 };
        tuckPose.legFR = { x: -6.5, y: 4.5, z: 6.5, curl: 1 };
        tuckPose.legBL = { x: 6.5, y: 4.5, z: -6.0, curl: 1 };
        tuckPose.legBR = { x: -6.5, y: 4.5, z: -6.0, curl: 1 };
        pose = blendCatPose(pose, tuckPose, this.rollBlend);
        pose.root.yaw = wrapAngle(pose.root.yaw + wrapAngle(c) * this.rollBlend);
      } else if (isBiped) {
        // Duck & penguin perform a cheerful wing-spread aerial hop-spin on scroll!
        pose.root.y += 14 * Math.sin(clampNumber(this.rollBlend, 0, 1) * Math.PI * 0.5);
        pose.root.yaw = wrapAngle(pose.root.yaw + wrapAngle(c) * this.rollBlend);
        pose.wings = { spread: 0.92, flap: Math.sin(c * 2) * 0.58, sweep: 0.14 };
      } else {
        const ballPose = makeDefaultCatPose();
        ballPose.pelvis = { x: 0, y: 18, z: -10, roll: 0 };
        ballPose.chest = { x: 0, y: 26, z: 0, roll: 0 };
        ballPose.head = { x: 0, y: 21, z: 14, yaw: 0, pitch: 32 * CAT_DEG, roll: 0 };
        ballPose.legFL = { x: 7, y: 3, z: 6, curl: 1 };
        ballPose.legFR = { x: -7, y: 3, z: 6, curl: 1 };
        ballPose.legBL = { x: 9, y: 2, z: -2, curl: 1 };
        ballPose.legBR = { x: -9, y: 2, z: -2, curl: 1 };
        ballPose.tail = { lift: -115 * CAT_DEG, side: 0, curlUp: -120 * CAT_DEG, curlSide: 0, wave: 0, phase: 0, ground: 0 };
        ballPose.earL = { pitch: (10 + 85 * a) * CAT_DEG, splay: 0 };
        ballPose.earR = { pitch: (10 + 85 * a) * CAT_DEG, splay: 0 };
        ballPose.shadow.scale = 1 - 0.06 * a;
        pose = blendCatPose(pose, ballPose, this.rollBlend);
        pose.root.pivotY = pose.root.pivotY + (22 - pose.root.pivotY) * this.rollBlend;
        pose.root.pitch = wrapAngle(c) * this.rollBlend;
        pose.root.y += 2 * a * this.rollBlend;
      }
    }

    // 9b) Reference Quintic Hermite Velocity-Matched Pose Transition (lV with 1.6x tail lag)
    readPoseVector(pose, this.poseTarget);
    if (!this.poseInit) {
      this.poseShown.set(this.poseTarget);
      this.posePrev.set(this.poseTarget);
      this.poseInit = true;
    } else if (this.poseTrans) {
      if (this.poseTrans.fresh) {
        this.poseTrans.fresh = false;
        const safePrevDt = Math.max(0.004, this.posePrevDt);
        for (let i = 0; i < POSE_FLAT_MAP.length; i++) {
          let d = this.poseShown[i] - this.poseTarget[i];
          let v = this.poseShown[i] - this.posePrev[i];
          if (POSE_FLAT_MAP[i].isAngle) {
            d = wrapAngle(d);
            v = wrapAngle(v);
          }
          v /= safePrevDt;
          const cap = (3 * Math.abs(d)) / Math.max(0.01, this.poseTrans.dur);
          this.poseDelta[i] = d;
          this.poseVel[i] = Math.sign(v) * Math.min(Math.abs(v), v * d > 0 ? cap * 0.5 : cap);
        }
      }
      this.poseTrans.t += sec;
      const bodyCoeffs = quinticBlendCoeffs(this.poseTrans.dur, this.poseTrans.t);
      const tailCoeffs = quinticBlendCoeffs(this.poseTrans.dur * 1.6, this.poseTrans.t);
      for (let i = 0; i < POSE_FLAT_MAP.length; i++) {
        const k = POSE_FLAT_MAP[i].isTail ? tailCoeffs : bodyCoeffs;
        this.poseTarget[i] += this.poseDelta[i] * k[0] + this.poseVel[i] * k[1];
      }
      writePoseVector(this.poseTarget, pose);
      for (const legKey of CAT_LEG_KEYS) {
        pose[legKey].curl = clampNumber(pose[legKey].curl, 0, 1);
        if (!pose.root.roll) {
          pose[legKey].y = Math.max(0, pose[legKey].y);
        }
      }
      if (this.poseTrans.t >= this.poseTrans.dur * 1.6) {
        this.poseTrans = null;
      }
    }
    this.posePrev.set(this.poseShown);
    this.poseShown.set(this.poseTarget);
    if (sec > 0.0005) {
      this.posePrevDt = sec;
    }

    // 9c) Reference World-Space Foot Pinning & Corrective Alternating Stepping (X()) — legged pets only
    const pinSkipLegs = new Set<CatLegKey>();
    if (isSwatting) {
      if (speciesId === 'rabbit' && this.swatKind !== 'both') {
        pinSkipLegs.add(this.swatSide > 0 ? 'legBL' : 'legBR');
      } else if (isBiped) {
        pinSkipLegs.add('legBL');
        pinSkipLegs.add('legBR');
      } else if (speciesId === 'goat' || speciesId === 'sheep' || (speciesId === 'horse' && this.swatKind === 'both') || speciesId === 'frog' || speciesId === 'gecko' || speciesId === 'mouse' || speciesId === 'axolotl' || speciesId === 'tortoise') {
        pinSkipLegs.add('legFL');
        pinSkipLegs.add('legFR');
      } else if (isDoubleSwat) {
        pinSkipLegs.add('legFL');
        pinSkipLegs.add('legFR');
      } else {
        pinSkipLegs.add(this.swatSide > 0 ? 'legFL' : 'legFR');
      }
    } else if (this.dragBlend > 0.15) {
      pinSkipLegs.add('legFL');
      pinSkipLegs.add('legFR');
    }

    const pinSurfaceAllowed =
      spec.limb.hasLegs &&
      !isHopper &&
      !(isBunnyHopper && this.gaitMode !== 'idle') &&
      !(speciesId === 'rabbit' && isSwatting && this.swatKind === 'both') &&
      !(speciesId === 'rabbit' && activeIdle === 'chase-tail' && chaseTailMix > 0.1) &&
      !(isBiped && (this.gaitMode === 'run' || isSwatting || chaseTailMix > 0.05 || this.happyBlend > 0.2 || (spec.hasFlight && this.gliderAloft > 0.05))) &&
      !(isPlod && (isSwatting || chaseTailMix > 0.05)) &&
      !(speciesId === 'mouse' && (isSwatting || activeIdle === 'chase-tail' || activeIdle === 'meow')) &&
      !this.lieDownActive &&
      this.sleepBlend < 0.25 &&
      this.rollBlend < 0.15 &&
      this.dizzyBlend < 0.2 &&
      chaseTailMix < 0.03 &&
      this.happyBlend < 0.2 &&
      this.runBounce <= 1.2 &&
      Math.abs(pose.root.roll) < 0.25 &&
      Math.abs(pose.root.pitch) < 0.25;

    const totalYawForFeet = wrapAngle(this.yaw + pose.root.yaw);
    const fCos = Math.cos(totalYawForFeet);
    const fSin = Math.sin(totalYawForFeet);
    const rootRigX = this.cx / Math.max(0.1, rigScale) + pose.root.x;
    const rootRigZ = this.cy / Math.max(0.1, rigScale * CAT_SIN_EL) + pose.root.z;
    const turnSpeedMag = Math.hypot(rigVx, rigVz * CAT_PERSP_WEIGHT) + Math.abs(this.yawVel) * 20;
    const stepDur = clampNumber(0.17 - turnSpeedMag * 2e-4, 0.09, 0.17);
    const slowSettling = this.effRigSpeed < 14 && Math.abs(this.yawVel) < 0.6;
    const turnInPlace = this.gaitMode === 'idle' && (Math.abs(this.yawVel) > 0.25 || this.idleSeqStage === 'turning');
    const finishingTurn =
      this.idleSeqStage === 'turning' &&
      this.faceTurnTarget !== null &&
      Math.abs(wrapAngle(this.faceTurnTarget - this.yaw)) < 0.18;
    const stepThresh = slowSettling && this.gaitMode === 'idle'
      ? 2.2
      : finishingTurn
        ? 1.6
        : turnInPlace
          ? 4.4
          : 9;
    const urgentThresh = 17 * (this.gaitMode === 'run' ? 1.4 : 1);

    let activeStepCount = 0;
    for (const k of CAT_LEG_KEYS) {
      if (this.feet[k]?.step) activeStepCount++;
    }

    const stepCandidates: Array<[number, CatLegKey, FootPinState]> = [];
    for (const k of CAT_LEG_KEYS) {
      const lp = pose[k];
      const bx = rootRigX + lp.x * fCos + lp.z * fSin;
      const bz = rootRigZ - lp.x * fSin + lp.z * fCos;
      let st = this.feet[k];
      if (!st) {
        st = { x: bx, z: bz, y: lp.y, rx: 0, rz: 0, h: 0, curl: lp.curl, step: null, down: true };
        this.feet[k] = st;
      }
      if (!pinSurfaceAllowed || lp.y > 0.9 || pinSkipLegs.has(k)) {
        st.step = null;
        st.down = false;
        const decay = Math.exp(-sec / (pinSkipLegs.has(k) ? 0.03 : !pinSurfaceAllowed ? 0.05 : 0.04));
        st.rx *= decay;
        st.rz *= decay;
        st.h *= decay;
        st.curl = lp.curl;
      } else if (st.step) {
        const sp = st.step;
        sp.u = Math.min(1, sp.u + sec / sp.dur);
        const su = smoothstep01(0, 1, sp.u);
        const leadW = sp.tx === null ? 1 : 1 - smoothstep01(0.35, 0.7, sp.u);
        const predX = bx + clampNumber(rigVx * sp.dur * 0.6, -14, 14);
        const predZ = bz + clampNumber(rigVz * sp.dur * 0.6, -14, 14);
        sp.tx = leadW === 1 || sp.tx === null ? predX : sp.tx + (predX - sp.tx) * leadW;
        sp.tz = leadW === 1 || sp.tz === null ? predZ : sp.tz + (predZ - sp.tz) * leadW;
        st.rx = (sp.x + (sp.tx - sp.x) * su) - bx;
        st.rz = (sp.z + (sp.tz - sp.z) * su) - bz;
        const liftSin = Math.sin(Math.PI * sp.u);
        st.h = sp.h * liftSin;
        st.curl = Math.max(lp.curl, 0.5 * liftSin);
        if (sp.u >= 1) {
          st.step = null;
          st.down = true;
          st.h = 0;
        }
      } else {
        if (st.down) {
          st.rx = st.x - bx;
          st.rz = st.z - bz;
        } else {
          st.down = true;
        }
        st.h *= Math.exp(-sec / 0.03);
        st.curl = lp.curl;
        if (this.airFactor > 0 && this.gaitMode !== 'idle') {
          const decayAir = Math.exp((-sec / 0.05) * this.airFactor);
          st.rx *= decayAir;
          st.rz *= decayAir;
        }
        stepCandidates.push([Math.hypot(st.rx, st.rz * CAT_PERSP_WEIGHT), k, st]);
      }

      if (pinSurfaceAllowed && !pinSkipLegs.has(k)) {
        const wx = bx + st.rx;
        const wz = bz + st.rz;
        st.x = wx;
        st.z = wz;
        st.y = lp.y + st.h;
        if (st.step || lp.y <= 0.9) {
          const dx = wx - rootRigX;
          const dz = wz - rootRigZ;
          lp.x = dx * fCos - dz * fSin;
          lp.z = dx * fSin + dz * fCos;
          lp.y = st.y;
          lp.curl = st.curl;
        }
      } else {
        st.x = bx + st.rx;
        st.z = bz + st.rz;
        st.y = lp.y;
      }
    }

    stepCandidates.sort((a, b) => b[0] - a[0]);
    for (const [err, legKey, st] of stepCandidates) {
      const partnerStep = this.feet[CAT_PARTNER_LEG[legKey]]?.step;
      if (err > urgentThresh || (err > stepThresh && activeStepCount < 2 && !partnerStep)) {
        st.step = {
          u: 0,
          dur: err > urgentThresh ? stepDur * 0.75 : stepDur,
          x: st.x,
          z: st.z,
          tx: null,
          tz: null,
          h: clampNumber(3 + err * 0.35, 3, 9),
        };
        activeStepCount++;
      }
    }

    // Attach non-interpolated species kinematics (frog throat puff, swimmer sinusoid, gecko S-wave, props) & final world yaw
    if (spec.hasVocalSac) {
      const idleThroat = 0.14 + 0.10 * Math.sin(rc.now * 0.0052);
      pose.throatPuff = Math.max(idleThroat, meowMix * 1.05);
    }
    if (isSwimmer) {
      const fastFactor = this.gaitMode !== 'idle' || isSwatting ? 1 : 0.35;
      pose.swim = isPredatorSwimmer
        ? {
            wavePhase: this.swimPhase * CAT_TAU,
            waveAmp: this.sleepBlend > 0.4 ? 0.04 : 0.22 + 0.56 * this.swimEffort * fastFactor,
            finFlap: this.sleepBlend > 0.4 ? 0 : Math.sin(this.swimPhase * CAT_TAU * 0.6),
            bank: this.swimBank,
          }
        : {
            wavePhase: this.swimPhase * CAT_TAU,
            waveAmp: this.sleepBlend > 0.4 ? 0.06 : 0.25 + 0.55 * fastFactor,
            finFlap: this.sleepBlend > 0.4 ? 0 : Math.sin(this.swimPhase * CAT_TAU * 1.4),
            bank: this.swimBank * 0.6,
          };
    }
    if (isSprawler) {
      const sprawlAmp =
        this.idleSeqStage === 'sleeping'
          ? 0.08
          : this.gaitMode === 'run'
            ? 1.05
            : this.gaitMode === 'walk'
              ? 0.78
              : chaseTailMix > 0.05
                ? 0.65 * chaseTailMix
                : 0.18;
      const sprawlPhase =
        this.gaitMode !== 'idle' ? this.stridePhase * CAT_TAU : rc.now * 0.0055;
      pose.spineWave = { amp: sprawlAmp, phase: sprawlPhase };
    }
    if (speciesId === 'panda' && chaseTailMix > 0.05) {
      pose.prop = { kind: 'bamboo', amount: chaseTailMix };
    } else if (speciesId === 'mouse' && chaseTailMix > 0.05) {
      pose.prop = { kind: 'cheese', amount: chaseTailMix };
    } else if (speciesId === 'penguin' && chaseTailMix > 0.05) {
      pose.prop = { kind: 'pebble', amount: chaseTailMix };
    } else if (speciesId === 'tortoise' && meowMix > 0.05) {
      pose.prop = { kind: 'strawberry', amount: meowMix };
    } else if (speciesId === 'capybara') {
      const rollFade = clampNumber(1 - this.rollBlend * 1.4, 0, 1);
      const dizzyFade = clampNumber(1 - this.dizzyBlend * 1.4, 0, 1);
      const calmFactor =
        chaseTailMix > 0.1 || this.idleSeqStage === 'sitting' || this.idleSeqStage === 'lying' || this.idleSeqStage === 'sleeping'
          ? 1.0
          : this.gaitMode === 'run'
            ? 0.25
            : 0.92;
      const yuzuAmt = calmFactor * rollFade * dizzyFade;
      if (yuzuAmt > 0.05) {
        pose.prop = { kind: 'yuzu', amount: yuzuAmt };
      }
    } else if (speciesId === 'gecko' && chaseTailMix > 0.08) {
      const lickAmt = Math.sin(clampNumber((chaseTailMix - 0.08) / 0.85, 0, 1) * Math.PI);
      if (lickAmt > 0.05) {
        pose.prop = { kind: 'tongue', amount: lickAmt };
      }
    } else if (speciesId === 'frog' && isSwatting) {
      const zapAmt = Math.sin(swatP * Math.PI);
      if (zapAmt > 0.05) {
        pose.prop = { kind: 'tongue', amount: zapAmt };
      }
    } else if (speciesId === 'gecko' && isSwatting && swatP > 0.22 && swatP < 0.78) {
      pose.prop = { kind: 'tongue', amount: Math.sin(((swatP - 0.22) / 0.56) * Math.PI) };
    }

    if (speciesId === 'axolotl' && meowMix > 0.35 && rc.now - this.lastSwimBubbleAt > 240) {
      this.lastSwimBubbleAt = rc.now;
      this.spawnFx(
        'bubble',
        this.cx + (Math.random() - 0.5) * 8 * rc.scale,
        this.cy - 18 * rc.scale,
        (Math.random() - 0.5) * 12 * rc.scale,
        -24 * rc.scale,
        900,
        3.8 * rc.scale,
      );
    }

    pose.root.yaw = totalYawForFeet;
    if (rc.now < this.blinkUntil && pose.eyes.happy < 0.3 && pose.eyes.dizzy < 0.3) {
      pose.eyes.open = 0;
    }
    pose.eyes.lookX = this.gazeX;
    pose.eyes.lookY = this.gazeY;

    const swatImpactActive = !isSwimmer && !isBiped && isSwatting && swatP >= PAW_HIT_PHASE;
    const impP = swatImpactActive ? clampNumber((swatP - PAW_HIT_PHASE) / 0.36, 0, 1) : 0;
    const impAlpha = swatImpactActive ? Math.pow(clampNumber(1 - impP, 0, 1), 1.4) : 0;

    const speechMixForSpecies =
      speciesId === 'panda' ||
      speciesId === 'gecko' ||
      speciesId === 'rabbit' ||
      speciesId === 'horse' ||
      speciesId === 'capybara' ||
      speciesId === 'goat' ||
      speciesId === 'mouse' ||
      speciesId === 'duck' ||
      speciesId === 'penguin' ||
      speciesId === 'shark' ||
      speciesId === 'clownfish' ||
      speciesId === 'axolotl' ||
      speciesId === 'tortoise'
        ? Math.max(
            meowMix,
            chaseTailMix > 0.35 ? (chaseTailMix - 0.35) / 0.65 : 0,
            (speciesId === 'shark' || speciesId === 'duck' || speciesId === 'clownfish')
              ? Math.max(
                  shakeIdleMix > 0.3 ? (shakeIdleMix - 0.3) / 0.7 : 0,
                  stretchIdleMix > 0.3 ? (stretchIdleMix - 0.3) / 0.7 : 0,
                )
              : 0,
            isSwatting ? Math.sin(swatP * Math.PI) * 0.9 : 0,
          )
        : meowMix;
    const specialSpeechMix = speechMixForSpecies;
    const speechText = resolveIdleSpeechText(speciesId, activeIdle, isSwatting, this.swatKind);

    let denOverlay: CatRenderExtras['den'];
    if (speciesId === 'duck' && chaseTailMix > 0.06) {
      denOverlay = { kind: 'pond', open: Math.min(1.05, chaseTailMix * 1.35), phase: rc.now * 0.004, wide: 35 };
    } else if (speciesId === 'shark') {
      if (isSwatting && this.swatKind === 'both') {
        denOverlay = { kind: 'pond', open: Math.sin(Math.PI * swatP), phase: rc.now * 0.006, wide: 40 };
      } else if (activeIdle === 'shake' && shakeIdleMix > 0.06) {
        denOverlay = { kind: 'pond', open: Math.min(1.05, shakeIdleMix * 1.3), phase: rc.now * 0.0042, wide: 38 };
      }
    } else if (speciesId === 'clownfish' && (this.sleepBlend > 0.25 || (activeIdle === 'stretch' && stretchIdleMix > 0.1))) {
      const openAmt = Math.max(this.sleepBlend * 0.95, stretchIdleMix);
      denOverlay = { kind: 'anemone', open: openAmt, phase: rc.now * 0.003, wide: 32 };
    }

    const extras: CatRenderExtras = {
      swatSide: this.swatSide,
      isDoubleSwat,
      swatImpactAlpha: impAlpha,
      swatImpactProgress: impP,
      shakeArcAlpha: this.happyBlend > 0.2 && speciesId !== 'shark' && speciesId !== 'duck' ? 0.72 * this.happyBlend : 0,
      meowMix: specialSpeechMix,
      dizzyStarAlpha: this.dizzyBlend > 0.35 ? clampNumber(this.dizzyBlend * 1.1, 0, 1) : 0,
      dizzyStarPhase: rc.now * 0.008,
      speechText,
      den: denOverlay,
    };

    this.sdf.render(rc, this.cx, this.cy, rigScale, pose, coatId, extras, speciesId);
    this.drawFloatFx(rc.ctx, Math.max(0.65, rc.alphaFactor), rc.rgb, rc.hiRgb);
    return true;
  }
}

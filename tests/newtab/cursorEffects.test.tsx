import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_SETTINGS,
  isValidCursorSettings,
  isValidSettings,
  normalizeCursorSettings,
} from '../../src/core/storage';
import { DEFAULT_QUICK_LINKS } from '../../src/newtab/quickLinks';
import { SettingsDrawer } from '../../src/newtab/settings/SettingsDrawer';
import { WebNotesOverlay } from '../../src/content/WebNotesOverlay';
import { CursorEffectsLayer } from '../../src/newtab/effects/CursorEffectsLayer';
import {
  CURSOR_STYLE_OPTIONS,
  CURSOR_SVG_PRESETS,
  buildCursorSvgAsset,
  buildCustomCursorCssText,
  buildTaperedRibbonGeometry,
  resolveCursorColor,
} from '../../src/newtab/effects/cursorStyles';
import {
  CatCompanionEngine,
  InkFluidEngine,
  ShockwaveEngine,
  type EffectRenderContext,
} from '../../src/newtab/effects/cursorSimulators';

describe('Cursor Effects Engine, Settings Controls, SVG Pointers, and Website Toggle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.getElementById('czw-custom-cursor-css')?.remove();
  });

  it('validates and normalizes CursorSettings safely with full backwards compatibility', () => {
    expect(isValidCursorSettings(DEFAULT_CURSOR_SETTINGS)).toBe(true);
    expect(isValidSettings(DEFAULT_SETTINGS)).toBe(true);

    // Existing v2 settings without `cursor` field remain valid
    const legacyV2 = { ...DEFAULT_SETTINGS };
    delete (legacyV2 as { cursor?: unknown }).cursor;
    expect(isValidSettings(legacyV2)).toBe(true);

    const normalized = normalizeCursorSettings({
      style: 'invalid-style',
      petCoat: 'invalid-coat',
      colorMode: 'custom',
      customColor: 'not-hex',
      size: 999,
      intensity: 5,
      clickRipple: 'bad',
      applyOnWebsites: true,
    });
    expect(normalized.style).toBe('default');
    expect(normalized.petSpecies).toBe('cat');
    expect(normalized.petCoat).toBe('black');
    expect(normalized.customColor).toBe(DEFAULT_CURSOR_SETTINGS.customColor);
    expect(normalized.size).toBe(DEFAULT_CURSOR_SETTINGS.size);
    expect(normalized.intensity).toBe(DEFAULT_CURSOR_SETTINGS.intensity);
    expect(normalized.applyOnWebsites).toBe(true);

    // Invalid species resets to cat while valid species normalizes its default coat
    const shibaNorm = normalizeCursorSettings({
      ...DEFAULT_CURSOR_SETTINGS,
      petSpecies: 'shiba',
      petCoat: 'tuxedo',
    });
    expect(shibaNorm.petSpecies).toBe('shiba');
    expect(shibaNorm.petCoat).toBe('toast');

    const frogNorm = normalizeCursorSettings({
      ...DEFAULT_CURSOR_SETTINGS,
      petSpecies: 'frog',
      petCoat: 'dart',
    });
    expect(frogNorm.petSpecies).toBe('frog');
    expect(frogNorm.petCoat).toBe('dart');

    for (const [species, validCoat, defaultCoat] of [
      ['horse', 'pinto', 'chestnut'],
      ['rabbit', 'dutch', 'oat'],
      ['gecko', 'tangerine', 'leopard'],
      ['panda', 'qinling', 'bamboo'],
      ['capybara', 'honey', 'river'],
      ['mouse', 'blueberry', 'field'],
      ['duck', 'mallard', 'duckling'],
      ['penguin', 'adelie', 'chick'],
      ['shark', 'blue', 'great-white'],
      ['axolotl', 'wild', 'blossom'],
      ['tortoise', 'honey', 'meadow'],
    ] as const) {
      const ok = normalizeCursorSettings({
        ...DEFAULT_CURSOR_SETTINGS,
        petSpecies: species,
        petCoat: validCoat,
      });
      expect(ok.petSpecies).toBe(species);
      expect(ok.petCoat).toBe(validCoat);

      const fallback = normalizeCursorSettings({
        ...DEFAULT_CURSOR_SETTINGS,
        petSpecies: species,
        petCoat: 'nonexistent',
      });
      expect(fallback.petSpecies).toBe(species);
      expect(fallback.petCoat).toBe(defaultCoat);
    }

    const badSpeciesNorm = normalizeCursorSettings({
      ...DEFAULT_CURSOR_SETTINGS,
      petSpecies: 'dragon',
      petCoat: 'invalid',
    });
    expect(badSpeciesNorm.petSpecies).toBe('cat');
    expect(badSpeciesNorm.petCoat).toBe('black');
  });

  it('builds safe custom SVG data URLs within Chromium size limits for every preset', () => {
    for (const preset of CURSOR_SVG_PRESETS) {
      const asset = buildCursorSvgAsset(preset, '#38bdf8', 150, 'dark');
      expect(asset.sizePx).toBeGreaterThanOrEqual(20);
      expect(asset.sizePx).toBeLessThanOrEqual(44);
      expect(asset.dataUrl).toMatch(/^data:image\/svg\+xml,/);
      expect(decodeURIComponent(asset.dataUrl)).toContain('#38bdf8');
      const css = buildCustomCursorCssText(asset);
      expect(css).toContain('cursor: url(');
      expect(css).toContain('cursor: text !important;');
    }

    expect(
      resolveCursorColor(
        { ...DEFAULT_CURSOR_SETTINGS, colorMode: 'custom', customColor: '#10b981' },
        '#f59e0b',
      ),
    ).toBe('#10b981');
    expect(resolveCursorColor(DEFAULT_CURSOR_SETTINGS, '#f59e0b')).toBe('#f59e0b');
  });

  it('renders canvas effects cleanly across New Tab & Web scopes and cleans up SVG stylesheet', () => {
    const { container, rerender, unmount } = render(
      <CursorEffectsLayer
        cursor={DEFAULT_CURSOR_SETTINGS}
        accentColor="#f59e0b"
        effectiveTheme="dark"
        scope="newtab"
      />,
    );
    expect(container.querySelector('.cz-cursor-canvas')).toBeNull();

    for (const styleId of CURSOR_STYLE_OPTIONS.filter((s) => s !== 'default' && s !== 'svg-pointer')) {
      rerender(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: styleId }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="newtab"
        />,
      );
      const canvas = container.querySelector('canvas.cz-cursor-canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('data-cursor-style', styleId);
      expect(canvas).toHaveStyle({ pointerEvents: 'none' });
    }

    // Website scope stays off unless applyOnWebsites is enabled
    rerender(
      <CursorEffectsLayer
        cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'spring-ring', applyOnWebsites: false }}
        accentColor="#f59e0b"
        effectiveTheme="dark"
        scope="web"
      />,
    );
    expect(container.querySelector('.cz-cursor-canvas')).toBeNull();

    // Enabling applyOnWebsites activates cursor layer in web overlay
    rerender(
      <CursorEffectsLayer
        cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'stardust', applyOnWebsites: true }}
        accentColor="#38bdf8"
        effectiveTheme="dark"
        scope="web"
      />,
    );
    expect(container.querySelector('canvas.cz-cursor-canvas')).toHaveAttribute(
      'data-cursor-scope',
      'web',
    );

    // SVG pointer injects CSS and removes it cleanly when switched off or unmounted
    rerender(
      <CursorEffectsLayer
        cursor={{
          ...DEFAULT_CURSOR_SETTINGS,
          style: 'svg-pointer',
          svgPreset: 'neo-reticle',
          clickRipple: false,
          applyOnWebsites: true,
        }}
        accentColor="#10b981"
        effectiveTheme="dark"
        scope="web"
        includeShadowStyle={true}
      />,
    );
    expect(container.querySelector('canvas.cz-cursor-canvas')).toBeNull();
    expect(container.querySelector('style[data-czw-cursor-shadow="true"]')?.textContent).toContain(
      'data:image/svg+xml',
    );
    const adoptedAfterMount = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] })
      .adoptedStyleSheets;
    const styleElAfterMount = document.getElementById('czw-custom-cursor-css');
    if (styleElAfterMount) {
      expect(styleElAfterMount.textContent).toContain('data:image/svg+xml');
    } else {
      expect(adoptedAfterMount?.length ?? 0).toBeGreaterThan(0);
    }

    unmount();
    expect(document.getElementById('czw-custom-cursor-css')).toBeNull();
    if (!styleElAfterMount && Array.isArray(adoptedAfterMount)) {
      const adoptedAfterUnmount = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] })
        .adoptedStyleSheets;
      expect(adoptedAfterUnmount?.length ?? 0).toBe(0);
    }
  });

  it('exposes all cursor styles and the apply-on-websites toggle in SettingsDrawer', () => {
    const onUpdateSettings = vi.fn();
    const { rerender } = render(
      <SettingsDrawer
        open
        settings={{ ...DEFAULT_SETTINGS, locale: 'en' }}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const styleSelect = screen.getByLabelText(/^cursor effect$/i) as HTMLSelectElement;
    expect(Array.from(styleSelect.options).map((o) => o.value)).toEqual(
      Array.from(CURSOR_STYLE_OPTIONS),
    );

    fireEvent.change(styleSelect, { target: { value: 'silk-ribbon' } });
    const afterStyle = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterStyle.cursor.style).toBe('silk-ribbon');

    rerender(
      <SettingsDrawer
        open
        settings={afterStyle}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const webToggle = screen.getByRole('checkbox', {
      name: /apply cursor effects on all websites/i,
    });
    fireEvent.click(webToggle);
    const afterWeb = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterWeb.cursor.applyOnWebsites).toBe(true);

    // Switching to Custom SVG Pointer reveals preset selector & preview
    fireEvent.change(screen.getByLabelText(/^cursor effect$/i), {
      target: { value: 'svg-pointer' },
    });
    const afterSvg = onUpdateSettings.mock.calls.at(-1)?.[0];
    rerender(
      <SettingsDrawer
        open
        settings={afterSvg}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/pointer shape/i)).toBeInTheDocument();

    // Switching to Text Flag Ticker exposes flag text input
    fireEvent.change(screen.getByLabelText(/^cursor effect$/i), {
      target: { value: 'text-flag' },
    });
    const afterFlag = onUpdateSettings.mock.calls.at(-1)?.[0];
    rerender(
      <SettingsDrawer
        open
        settings={afterFlag}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const flagInput = screen.getByLabelText(/ticker flag text/i);
    fireEvent.change(flagInput, { target: { value: 'HORIZONX' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.flagText).toBe('HORIZONX');

    // Switching to Cat Companion exposes Cat Coat Style selector
    fireEvent.change(screen.getByLabelText(/^cursor effect$/i), {
      target: { value: 'cat-companion' },
    });
    const afterCat = onUpdateSettings.mock.calls.at(-1)?.[0];
    rerender(
      <SettingsDrawer
        open
        settings={afterCat}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const coatSelect = screen.getByLabelText(/cat coat style/i) as HTMLSelectElement;
    fireEvent.change(coatSelect, { target: { value: 'tuxedo' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.petCoat).toBe('tuxedo');
    fireEvent.change(coatSelect, { target: { value: 'calico' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.petCoat).toBe('calico');
    fireEvent.change(coatSelect, { target: { value: 'orange' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.petCoat).toBe('orange');

    // Switching species dynamically updates available coats and resets incompatible coat cleanly
    const speciesSelect = screen.getByLabelText(/pet animal/i) as HTMLSelectElement;
    fireEvent.change(speciesSelect, { target: { value: 'clownfish' } });
    const afterFish = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterFish.cursor.petSpecies).toBe('clownfish');
    expect(afterFish.cursor.petCoat).toBe('coral');
    rerender(
      <SettingsDrawer
        open
        settings={afterFish}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const fishCoatSelect = screen.getByLabelText(/coat \/ color style/i) as HTMLSelectElement;
    fireEvent.change(fishCoatSelect, { target: { value: 'midnight' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.petCoat).toBe('midnight');

    fireEvent.change(speciesSelect, { target: { value: 'capybara' } });
    const afterCapy = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterCapy.cursor.petSpecies).toBe('capybara');
    expect(afterCapy.cursor.petCoat).toBe('river');
    rerender(
      <SettingsDrawer
        open
        settings={afterCapy}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText(/coat \/ color style/i), {
      target: { value: 'honey' },
    });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].cursor.petCoat).toBe('honey');
  });

  it('activates WebNotesOverlay cursor layer only when applyOnWebsites is enabled', () => {
    const disabled = render(
      <WebNotesOverlay
        pageUrl="https://example.com/"
        initialNotesState={{ version: 2, notes: [] }}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          cursor: { ...DEFAULT_CURSOR_SETTINGS, style: 'aura-glow', applyOnWebsites: false },
        }}
      />,
    );
    expect(disabled.container.querySelector('.cz-cursor-canvas')).toBeNull();

    const enabled = render(
      <WebNotesOverlay
        pageUrl="https://example.com/"
        initialNotesState={{ version: 2, notes: [] }}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          cursor: { ...DEFAULT_CURSOR_SETTINGS, style: 'aura-glow', applyOnWebsites: true },
        }}
      />,
    );
    expect(enabled.container.querySelector('canvas.cz-cursor-canvas')).toHaveAttribute(
      'data-cursor-style',
      'aura-glow',
    );
  });

  it('draws all 20 canvas cursor styles cleanly on pointer events without errors', () => {
    const geom = buildTaperedRibbonGeometry(
      [
        { x: 100, y: 100 },
        { x: 75, y: 105 },
        { x: 45, y: 120 },
        { x: 20, y: 150 },
      ],
      8,
    );
    expect(geom).not.toBeNull();
    expect(geom!.left.length).toBeGreaterThan(6);
    expect(geom!.right.length).toBe(geom!.left.length);
    const tailGap = Math.hypot(
      geom!.left[geom!.left.length - 1].x - geom!.right[geom!.right.length - 1].x,
      geom!.left[geom!.left.length - 1].y - geom!.right[geom!.right.length - 1].y,
    );
    expect(tailGap).toBeLessThan(0.5);

    const ctxStub = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 84 })),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      setLineDash: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      putImageData: vi.fn(),
      createImageData: vi.fn((w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })),
      createRadialGradient: vi.fn(() => ({
        addColorStop: vi.fn(),
      })),
      createLinearGradient: vi.fn(() => ({
        addColorStop: vi.fn(),
      })),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
    };
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;

    const rafQueue: FrameRequestCallback[] = [];
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctxStub,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    window.cancelAnimationFrame = vi.fn(() => {
      rafQueue.length = 0;
    });

    try {
      const canvasStyles = CURSOR_STYLE_OPTIONS.filter(
        (s) => s !== 'default' && s !== 'svg-pointer',
      );
      expect(canvasStyles.length).toBe(20);

      for (const styleId of canvasStyles) {
        rafQueue.length = 0;
        const mounted = render(
          <CursorEffectsLayer
            cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: styleId }}
            accentColor="#f59e0b"
            effectiveTheme="dark"
            scope="newtab"
          />,
        );
        if (styleId === 'liquid-glass') {
          expect(mounted.container.querySelector('.cz-cursor-liquid-lens')).toBeInTheDocument();
        }
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 50 }));
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 140, clientY: 160 }));
        window.dispatchEvent(new MouseEvent('pointerdown', { clientX: 140, clientY: 160 }));
        for (let frameIdx = 0; frameIdx < 2 && rafQueue.length > 0; frameIdx++) {
          const nextFrame = rafQueue.shift();
          nextFrame?.(performance.now() + (frameIdx + 1) * 16);
        }
        mounted.unmount();
      }

      expect(ctxStub.clearRect).toHaveBeenCalled();
      expect(ctxStub.arc).toHaveBeenCalled();
      expect(ctxStub.stroke).toHaveBeenCalled();
      expect(ctxStub.fillRect).toHaveBeenCalled();
      expect(ctxStub.fillText).toHaveBeenCalled();
      expect(ctxStub.putImageData).toHaveBeenCalled();
      expect(ctxStub.drawImage).toHaveBeenCalled();
      expect(ctxStub.createRadialGradient).toHaveBeenCalled();
      expect(ctxStub.createLinearGradient).toHaveBeenCalled();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('aligns website canvas dimensions and click coordinates to rendered canvas rect instead of window.innerWidth', () => {
    const arcSpy = vi.fn();
    const setTransformSpy = vi.fn();
    const ctxStub = {
      clearRect: vi.fn(),
      setTransform: setTransformSpy,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: arcSpy,
      ellipse: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      putImageData: vi.fn(),
      createImageData: vi.fn((w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origGetRect = HTMLCanvasElement.prototype.getBoundingClientRect;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    const origInnerWidth = window.innerWidth;
    const origInnerHeight = window.innerHeight;
    const origDpr = window.devicePixelRatio;
    const origResizeObserver = globalThis.ResizeObserver;

    const rafQueue: FrameRequestCallback[] = [];
    let currentRect = { left: 12, top: 8, width: 1349, height: 768 };
    const observerCallbacks: ResizeObserverCallback[] = [];
    const disconnectSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallbacks.push(cb);
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctxStub,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(
      () =>
        ({
          ...currentRect,
          right: currentRect.left + currentRect.width,
          bottom: currentRect.top + currentRect.height,
          x: currentRect.left,
          y: currentRect.top,
          toJSON: () => currentRect,
        }) as DOMRect,
    );
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    window.cancelAnimationFrame = vi.fn(() => {
      rafQueue.length = 0;
    });
    Object.defineProperty(window, 'innerWidth', { value: 1366, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
    Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true });
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { container, unmount } = render(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'ripple', applyOnWebsites: true }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="web"
        />,
      );

      const canvas = container.querySelector('canvas.cz-cursor-canvas') as HTMLCanvasElement;
      expect(canvas).toBeInTheDocument();
      // Uses rendered CSS box width (1349px without scrollbar), not window.innerWidth (1366px)
      expect(canvas.width).toBe(Math.round(1349 * 1.25));
      expect(canvas.height).toBe(Math.round(768 * 1.25));
      expect(setTransformSpy).toHaveBeenCalledWith(
        Math.round(1349 * 1.25) / 1349,
        0,
        0,
        Math.round(768 * 1.25) / 768,
        0,
        0,
      );

      // Simulate direct pointerdown without a preceding pointermove
      window.dispatchEvent(new MouseEvent('pointerdown', { clientX: 612, clientY: 308 }));
      const nextFrame = rafQueue.shift();
      nextFrame?.(performance.now() + 24);

      expect(arcSpy).toHaveBeenCalled();
      const matchedCenteredRipple = arcSpy.mock.calls.some(
        ([cx, cy]) => cx === 600 && cy === 300,
      );
      expect(matchedCenteredRipple).toBe(true);

      // Simulate dynamic scrollbar change caught by ResizeObserver
      currentRect = { left: 0, top: 0, width: 1330, height: 750 };
      for (const cb of observerCallbacks) {
        cb([], {} as ResizeObserver);
      }
      expect(canvas.width).toBe(Math.round(1330 * 1.25));
      expect(canvas.height).toBe(Math.round(750 * 1.25));

      unmount();
      expect(disconnectSpy).toHaveBeenCalled();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.getBoundingClientRect = origGetRect;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
      Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: origInnerHeight, configurable: true });
      Object.defineProperty(window, 'devicePixelRatio', { value: origDpr, configurable: true });
      globalThis.ResizeObserver = origResizeObserver;
    }
  });

  it('keeps square isotropic cells for InkFluid and Shockwave when browser shrinks to wide/flat or narrow/tall viewports', () => {
    const drawImageCalls: Array<{ w: number; h: number; dstW: number; dstH: number }> = [];
    const makeCtx = () =>
      ({
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        putImageData: vi.fn(),
        createImageData: vi.fn((w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        })),
        drawImage: vi.fn((img: HTMLCanvasElement, _dx: number, _dy: number, dw: number, dh: number) => {
          drawImageCalls.push({ w: img.width, h: img.height, dstW: dw, dstH: dh });
        }),
        imageSmoothingEnabled: true,
      }) as unknown as CanvasRenderingContext2D;

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => makeCtx()) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const ctx = makeCtx();
      const baseRc = (width: number, height: number): EffectRenderContext => ({
        ctx,
        width,
        height,
        now: 1000,
        dtMs: 16,
        dt: 1,
        pointerX: width * 0.5,
        pointerY: height * 0.5,
        pointerInside: true,
        pointerDown: false,
        hoveringInteractive: false,
        scale: 1,
        alphaFactor: 1,
        rgb: [245, 158, 11],
        hiRgb: [255, 224, 178],
        effectiveTheme: 'dark',
      });

      // Short wide window (1280x360) and narrow tall window (420x760)
      const fluid = new InkFluidEngine();
      fluid.onMove(600, 180, 1280, 360, 100, 1);
      fluid.onMove(640, 200, 1280, 360, 116, 1);
      expect(fluid.render(baseRc(1280, 360))).toBe(true);
      const wideFluidDraw = drawImageCalls.pop()!;
      expect((wideFluidDraw.w / wideFluidDraw.h) / (1280 / 360)).toBeGreaterThan(0.92);
      expect((wideFluidDraw.w / wideFluidDraw.h) / (1280 / 360)).toBeLessThan(1.08);

      // Resizing mid-fluid preserves active energy & re-adapts grid to narrow portrait
      expect(fluid.render(baseRc(420, 760))).toBe(true);
      const tallFluidDraw = drawImageCalls.pop()!;
      expect((tallFluidDraw.w / tallFluidDraw.h) / (420 / 760)).toBeGreaterThan(0.92);
      expect((tallFluidDraw.w / tallFluidDraw.h) / (420 / 760)).toBeLessThan(1.08);

      const wave = new ShockwaveEngine();
      wave.impulse(640, 180, 1280, 360, 1.75, 1);
      expect(wave.render(baseRc(1280, 360))).toBe(true);
      const wideWaveDraw = drawImageCalls.pop()!;
      expect((wideWaveDraw.w / wideWaveDraw.h) / (1280 / 360)).toBeGreaterThan(0.92);
      expect((wideWaveDraw.w / wideWaveDraw.h) / (1280 / 360)).toBeLessThan(1.08);

      expect(wave.render(baseRc(420, 760))).toBe(true);
      const tallWaveDraw = drawImageCalls.pop()!;
      expect((tallWaveDraw.w / tallWaveDraw.h) / (420 / 760)).toBeGreaterThan(0.92);
      expect((tallWaveDraw.w / tallWaveDraw.h) / (420 / 760)).toBeLessThan(1.08);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it('resyncs canvas backing buffer and transform during tick/pointermove if browser shrinks without waiting for ResizeObserver', () => {
    const setTransformSpy = vi.fn();
    const ctxStub = {
      clearRect: vi.fn(),
      setTransform: setTransformSpy,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      setLineDash: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      putImageData: vi.fn(),
      createImageData: vi.fn((w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origGetRect = HTMLCanvasElement.prototype.getBoundingClientRect;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    const origDpr = window.devicePixelRatio;
    const rafQueue: FrameRequestCallback[] = [];
    let currentRect = { left: 0, top: 0, width: 1280, height: 800 };

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctxStub,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(
      () =>
        ({
          ...currentRect,
          right: currentRect.width,
          bottom: currentRect.height,
          x: 0,
          y: 0,
          toJSON: () => currentRect,
        }) as DOMRect,
    );
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    window.cancelAnimationFrame = vi.fn(() => {
      rafQueue.length = 0;
    });
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });

    try {
      const { container, unmount } = render(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'spring-ring' }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="newtab"
        />,
      );
      const canvas = container.querySelector('canvas.cz-cursor-canvas') as HTMLCanvasElement;
      expect(canvas).toHaveStyle({ maxWidth: 'none', maxHeight: 'none', aspectRatio: 'auto' });

      // Pointer enters & moves inside large viewport
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400, clientY: 300 }));
      expect(canvas.width).toBe(1280);
      expect(canvas.height).toBe(800);

      // Browser shrinks vertically while pointerInside === true, even before ResizeObserver fires
      currentRect = { left: 0, top: 0, width: 960, height: 340 };
      Object.defineProperty(window, 'devicePixelRatio', { value: 0.75, configurable: true });
      const nextFrame = rafQueue.shift();
      nextFrame?.(performance.now() + 16);

      expect(canvas.width).toBe(Math.round(960 * 0.75));
      expect(canvas.height).toBe(Math.round(340 * 0.75));
      expect(setTransformSpy).toHaveBeenLastCalledWith(
        Math.round(960 * 0.75) / 960,
        0,
        0,
        Math.round(340 * 0.75) / 340,
        0,
        0,
      );
      unmount();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.getBoundingClientRect = origGetRect;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
      Object.defineProperty(window, 'devicePixelRatio', { value: origDpr, configurable: true });
    }
  });

  it('animates CatCompanionEngine through chase, swat click, dizzy shake, and idle sleep without stretching', () => {
    const fillTextSpy = vi.fn();
    const scaleSpy = vi.fn();
    const arcSpy = vi.fn();
    const fillAlphas: number[] = [];
    const fillStylesSeen: string[] = [];
    const fillSpy = vi.fn(() => {
      fillAlphas.push(Number(ctxStub.globalAlpha));
      fillStylesSeen.push(String(ctxStub.fillStyle));
    });
    const ctxStub = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: fillTextSpy,
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: arcSpy,
      ellipse: vi.fn(),
      setLineDash: vi.fn(),
      clip: vi.fn(),
      fill: fillSpy,
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(() => {
        ctxStub.globalAlpha = 1;
      }),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: scaleSpy,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    const cat = new CatCompanionEngine();
    const makeRc = (overrides: Partial<EffectRenderContext>): EffectRenderContext => ({
      ctx: ctxStub,
      width: 1280,
      height: 720,
      now: 1000,
      dtMs: 16,
      dt: 1,
      pointerX: 300,
      pointerY: 220,
      pointerInside: true,
      pointerDown: false,
      hoveringInteractive: false,
      scale: 1,
      alphaFactor: 0.45,
      rgb: [245, 158, 11],
      hiRgb: [255, 224, 178],
      effectiveTheme: 'dark',
      ...overrides,
    });

    // Spawn and chase cursor across frames — cat body & sticker must stay 100% opaque even when alphaFactor < 1
    cat.onMove(300, 220, 1000, 1);
    expect(cat.render(makeRc({ now: 1016, pointerX: 520, pointerY: 280 }), 'orange')).toBe(true);
    expect(arcSpy).toHaveBeenCalled();
    expect(fillAlphas.length).toBeGreaterThan(0);
    expect(fillAlphas.every((a) => a === 1)).toBe(true);

    // Left click raises left paw briefly (q~0.24) then slams flat onto floor (q~0.40..0.55) with 5 floor impact ticks
    const strokeSpy = ctxStub.stroke as ReturnType<typeof vi.fn>;
    strokeSpy.mockClear();
    cat.onClick(520, 280, 1040, 1, 'left');
    // Wind-up (~100ms -> q~0.24)
    expect(cat.render(makeRc({ now: 1140, dtMs: 100, dt: 6, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    // Floor press impact (~+100ms -> q~0.49)
    expect(cat.render(makeRc({ now: 1240, dtMs: 100, dt: 6, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    expect(strokeSpy).toHaveBeenCalled();

    // Right click mirrors onto right front paw pressing flat into floor + radial floor ticks
    const ellipseSpy = ctxStub.ellipse as ReturnType<typeof vi.fn>;
    strokeSpy.mockClear();
    cat.onClick(520, 280, 1520, 1, 'right');
    // Peak floor slam phase (~200ms of 420ms -> q~0.48) draws 5 floor impact rays around right paw
    expect(cat.render(makeRc({ now: 1720, dtMs: 200, dt: 12, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    const hasRightImpactTicks = strokeSpy.mock.calls.length >= 2;
    expect(hasRightImpactTicks).toBe(true);

    // Middle click pounces briefly (~0.27) then slams BOTH front paws onto the floor (0.40..0.56) with 5 wide floor impact ticks
    ellipseSpy.mockClear();
    strokeSpy.mockClear();
    cat.onClick(520, 280, 2000, 1, 'both');
    // Brief pounce windup (~140ms of 520ms -> q~0.27)
    expect(cat.render(makeRc({ now: 2140, dtMs: 140, dt: 8.5, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    // Double-paw floor slam (+110ms -> q~0.50) draws white + dark 5-ray floor burst (no circular waist ring ellipse)
    expect(cat.render(makeRc({ now: 2250, dtMs: 110, dt: 6.5, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    expect(strokeSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    const hasShockEllipse = ellipseSpy.mock.calls.some(
      ([_cx, _cy, rx, ry]) => rx > 10 && Math.abs(ry / rx - Math.sin((22 * Math.PI) / 180)) < 0.05,
    );
    expect(hasShockEllipse).toBe(false);

    // Finish click recovery before roll test
    let rollNow = 2550;
    cat.render(makeRc({ now: rollNow, dtMs: 300, dt: 18, pointerX: 520, pointerY: 280 }), 'black');

    // Scroll triggers 3D somersault roll (compact ball + 3/4 profile steer, zero comic spin rings) and finishes upright cleanly
    arcSpy.mockClear();
    cat.onScroll(0, 140, rollNow, 1);
    for (let s = 0; s < 14; s++) {
      rollNow += 16;
      expect(cat.render(makeRc({ now: rollNow, dtMs: 16, dt: 1, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    }
    const rollInternals = cat as unknown as {
      rollActive: boolean;
      rollBlend: number;
      rollPhase: number;
      yaw: number;
    };
    expect(rollInternals.rollActive).toBe(true);
    expect(rollInternals.rollBlend).toBeGreaterThan(0.7);
    expect(rollInternals.rollPhase).toBeGreaterThan(0.1);
    expect(Math.abs(Math.sin(rollInternals.yaw))).toBeGreaterThan(0.8);
    expect(arcSpy.mock.calls.some(([, , r]) => r > 18)).toBe(false);
    for (let s = 0; s < 55; s++) {
      rollNow += 16;
      expect(cat.render(makeRc({ now: rollNow, dtMs: 16, dt: 1, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    }
    expect(rollInternals.rollActive).toBe(false);
    expect(rollInternals.rollBlend).toBeLessThan(0.05);
    // Reverse scroll triggers backward flip without non-finite transforms
    cat.onScroll(0, -140, rollNow + 16, 1);
    for (let s = 0; s < 12; s++) {
      rollNow += 16;
      expect(cat.render(makeRc({ now: rollNow + 16, dtMs: 16, dt: 1, pointerX: 520, pointerY: 280 }), 'black')).toBe(true);
    }
    expect(rollInternals.rollPhase).toBeLessThan(0);

    // Dragging while button held engages stretched play-bow pose without errors
    cat.onMove(420, 260, 3100, 1);
    expect(cat.render(makeRc({ now: 3116, pointerX: 420, pointerY: 260, pointerDown: true }), 'black')).toBe(true);

    // Gentle hover wiggle triggers happy pose + side wiggle brackets
    cat.onMove(425, 250, 3160, 1);
    cat.onMove(428, 252, 3180, 1);
    expect(cat.render(makeRc({ now: 3190, pointerX: 428, pointerY: 252 }), 'black')).toBe(true);

    // Rapid back-and-forth reversals trigger belly-up dizzy pose + 3 orbiting stars
    let t = 3200;
    for (let i = 0; i < 8; i++) {
      t += 32;
      cat.onMove(i % 2 === 0 ? 400 : 560, 280, t, 1);
    }
    expect(cat.render(makeRc({ now: t + 16, pointerX: 560, pointerY: 280 }), 'accent')).toBe(true);
    expect(cat.render(makeRc({ now: t + 180, dtMs: 32, dt: 2, pointerX: 560, pointerY: 280 }), 'black')).toBe(true);

    // Idle sleep transition after 4s
    let simNow = t + 32;
    for (let step = 0; step < 30; step++) {
      simNow += 200;
      cat.render(makeRc({ now: simNow, dtMs: 200, dt: 12, pointerX: 560, pointerY: 280 }), 'black');
    }
    const zDrawn = fillTextSpy.mock.calls.some(([txt]) => txt === 'z' || txt === 'Z');
    expect(zDrawn).toBe(true);

    // Viewport shrink clamps cat safely without NaN/non-positive scaling
    expect(cat.render(makeRc({ width: 320, height: 240, now: t + 8000, pointerX: 160, pointerY: 120 }), 'black')).toBe(true);
    for (const [sx, sy] of scaleSpy.mock.calls) {
      expect(Number.isFinite(sx)).toBe(true);
      expect(Number.isFinite(sy)).toBe(true);
    }

    // Walking straight away from camera (moving up, yaw ~ PI):
    // 1) must NOT draw chest bib or bell on the cat's back
    // 2) must NOT stroke a closed circular rim seam at the tail base (only open rim from idx 3..tip)
    const strokeStylesWhenAway: string[] = [];
    const origStroke = ctxStub.stroke;
    ctxStub.stroke = vi.fn(() => {
      strokeStylesWhenAway.push(String(ctxStub.strokeStyle));
      return (origStroke as () => void)();
    });
    const awayCat = new CatCompanionEngine();
    awayCat.onMove(400, 520, 100, 1);
    awayCat.render(makeRc({ now: 116, pointerX: 400, pointerY: 520, rgb: [12, 34, 56] }), 'black');
    for (let f = 1; f <= 30; f++) {
      const now = 116 + f * 24;
      awayCat.onMove(400, 40, now, 1);
      if (f === 18) {
        fillStylesSeen.length = 0;
        strokeStylesWhenAway.length = 0;
        arcSpy.mockClear();
      }
      awayCat.render(
        makeRc({
          now,
          dtMs: 24,
          dt: 24 / 16.667,
          pointerX: 400,
          pointerY: 40,
          rgb: [12, 34, 56],
        }),
        'black',
      );
    }
    expect(fillStylesSeen.length).toBeGreaterThan(0);
    expect(fillStylesSeen.some((s) => s.includes('12, 34, 56'))).toBe(false);
    // SDF black coat & white sticker contour remain solid without accent collar/chest paint
    expect(fillStylesSeen.some((s) => s === '#050505')).toBe(true);

    // Side-profile horizontal walk (yaw ~ PI/2): rump, waist, chest, neck, skull, and ears fuse seamlessly
    const sideCat = new CatCompanionEngine();
    sideCat.onMove(120, 340, 100, 1);
    sideCat.render(makeRc({ now: 116, pointerX: 120, pointerY: 340 }), 'black');
    const curveSpy = ctxStub.quadraticCurveTo as ReturnType<typeof vi.fn>;
    curveSpy.mockClear();
    for (let f = 1; f <= 20; f++) {
      const now = 116 + f * 20;
      sideCat.onMove(760, 340, now, 1);
      expect(
        sideCat.render(makeRc({ now, dtMs: 20, dt: 20 / 16.667, pointerX: 760, pointerY: 340 }), 'black'),
      ).toBe(true);
    }
    expect(curveSpy.mock.calls.length).toBeGreaterThan(40);
    for (const [cx, cy, x, y] of curveSpy.mock.calls) {
      expect(Number.isFinite(cx)).toBe(true);
      expect(Number.isFinite(cy)).toBe(true);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }

    // Tuxedo (bicolor black & white, olive eyes, pink nose) & Calico (white, espresso, ginger, amber eyes)
    expect(normalizeCursorSettings({ ...DEFAULT_CURSOR_SETTINGS, petCoat: 'tuxedo' }).petCoat).toBe('tuxedo');
    expect(normalizeCursorSettings({ ...DEFAULT_CURSOR_SETTINGS, petCoat: 'calico' }).petCoat).toBe('calico');

    for (const [coatId, expectedFills] of [
      ['tuxedo', ['#14151a', '#f8f9fa', '#f2979d']],
      ['calico', ['#faf8f4', '#d58b42', '#31241c', '#ec8c91']],
    ] as const) {
      const coatCat = new CatCompanionEngine();
      coatCat.onMove(320, 320, 100, 1);
      coatCat.render(makeRc({ now: 116, pointerX: 320, pointerY: 320 }), coatId);
      fillStylesSeen.length = 0;
      fillAlphas.length = 0;
      curveSpy.mockClear();
      // Front-facing sit + side walk frames to exercise neck, bib, face mask, socks, saddle, and tail patterns
      for (let f = 1; f <= 16; f++) {
        const t = 116 + f * 32;
        const px = f <= 6 ? 320 : 320 + (f - 6) * 28;
        const py = f <= 6 ? 320 : 320;
        if (f > 6) coatCat.onMove(px, py, t, 1);
        expect(coatCat.render(makeRc({ now: t, dtMs: 32, dt: 2, pointerX: px, pointerY: py }), coatId)).toBe(true);
      }
      for (const expectedHex of expectedFills) {
        expect(fillStylesSeen.some((s) => s === expectedHex)).toBe(true);
      }
      expect(fillAlphas.every((a) => a === 1)).toBe(true);
      for (const [cx, cy, x, y] of curveSpy.mock.calls) {
        expect(Number.isFinite(cx)).toBe(true);
        expect(Number.isFinite(cy)).toBe(true);
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      }
    }

    // Slow mouse stroll vs fast feline gallop must stay distinct cleanly
    const gaitCat = new CatCompanionEngine();
    gaitCat.onMove(100, 320, 100, 1);
    gaitCat.render(makeRc({ now: 116, pointerX: 100, pointerY: 320 }), 'black');
    for (let f = 1; f <= 12; f++) {
      const now = 116 + f * 32;
      gaitCat.onMove(100 + f * 2.5, 320, now, 1);
      gaitCat.render(makeRc({ now, dtMs: 32, dt: 2, pointerX: 100 + f * 2.5, pointerY: 320 }), 'black');
    }
    const slowSpeed = Math.hypot((gaitCat as unknown as { vx: number; vy: number }).vx, (gaitCat as unknown as { vx: number; vy: number }).vy);
    const slowRunBlend = (gaitCat as unknown as { runBlend: number }).runBlend;

    for (let f = 1; f <= 14; f++) {
      const now = 520 + f * 16;
      const targetX = 130 + f * 48;
      gaitCat.onMove(targetX, 320, now, 1);
      gaitCat.render(makeRc({ now, dtMs: 16, dt: 1, pointerX: targetX, pointerY: 320 }), 'black');
    }
    const fastSpeed = Math.hypot((gaitCat as unknown as { vx: number; vy: number }).vx, (gaitCat as unknown as { vx: number; vy: number }).vy);
    const fastRunBlend = (gaitCat as unknown as { runBlend: number }).runBlend;
    expect(slowRunBlend).toBeLessThan(0.25);
    expect(fastRunBlend).toBeGreaterThan(0.5);
    expect(fastSpeed).toBeGreaterThan(slowSpeed * 2);
    // Turning during rapid sprint engages inertial tail whip physics without fake dust particles
    arcSpy.mockClear();
    for (let f = 1; f <= 8; f++) {
      const turnNow = 820 + f * 16;
      const targetX = 800 + f * 24;
      const targetY = 320 + f * 38;
      gaitCat.onMove(targetX, targetY, turnNow, 1);
      gaitCat.render(makeRc({ now: turnNow, dtMs: 16, dt: 1, pointerX: targetX, pointerY: targetY }), 'black');
    }
    const fastTailState = gaitCat as unknown as { tailTurnX: number; floatFx: unknown[] };
    expect(Math.abs(fastTailState.tailTurnX)).toBeGreaterThan(0.02);
    expect(fastTailState.floatFx.length).toBe(0);

    // Turning 180 deg must step alternate paws synchronously rather than sliding/freezing on fixed feet
    const turnCat = new CatCompanionEngine();
    turnCat.onMove(300, 300, 100, 1);
    turnCat.render(makeRc({ now: 116, pointerX: 300, pointerY: 300 }), 'black');
    for (let f = 1; f <= 12; f++) {
      const now = 116 + f * 24;
      const px = 300 + f * 5;
      turnCat.onMove(px, 300, now, 1);
      turnCat.render(makeRc({ now, dtMs: 24, dt: 1.44, pointerX: px, pointerY: 300 }), 'black');
    }
    const steppedDuringTurn = new Set<string>();
    for (let f = 1; f <= 20; f++) {
      const now = 404 + f * 24;
      const px = 360 - f * 8;
      turnCat.onMove(px, 300, now, 1);
      turnCat.render(makeRc({ now, dtMs: 24, dt: 1.44, pointerX: px, pointerY: 300 }), 'black');
      const feetMap = (turnCat as unknown as { feet: Record<string, { step: unknown; y: number }> }).feet;
      for (const legKey of ['legFL', 'legFR', 'legBL', 'legBR']) {
        if (feetMap[legKey]?.step || feetMap[legKey]?.y > 0.6) {
          steppedDuringTurn.add(legKey);
        }
      }
    }
    expect(steppedDuringTurn.size).toBeGreaterThanOrEqual(2);

    // Exact stationary sequence: random -> turn -> sit/lieDown -> sleep (final until mouse moves again)
    // With smooth pose & yaw continuity across every stage transition (no snap/pop on boundaries)
    const idleCat = new CatCompanionEngine();
    idleCat.onMove(480, 320, 100, 1);
    idleCat.render(makeRc({ now: 116, pointerX: 480, pointerY: 320 }), 'black');
    const seenIdleActions = new Set<string>();
    const seenStages: string[] = [];
    let sawPreSleepTurn = false;
    let sawLieDownKnead = false;
    let maxRandomToTurnJump = 0;
    let maxTurnToSitJump = 0;
    let maxTurnYawRateDeg = 0;
    let prevStageLoop = 'settled';
    let prevPoseVec: number[] | null = null;
    let prevLoopYaw: number | null = null;
    let idleClock = 116;
    for (let step = 0; step < 36; step++) {
      idleClock += 180;
      idleCat.render(makeRc({ now: idleClock, dtMs: 180, dt: 180 / 16.667, pointerX: 480, pointerY: 320 }), 'black');
      const idleInternals = idleCat as unknown as {
        idleAction: string;
        idleSeqStage: string;
        faceTurnTarget: number | null;
        lieDownActive: boolean;
        poseShown: Float64Array;
        yaw: number;
      };
      const curStage = idleInternals.idleSeqStage;
      const curPoseVec = Array.from(idleInternals.poseShown);
      if (prevPoseVec && prevLoopYaw !== null) {
        let frameMaxBody = 0;
        for (let idx = 0; idx < 38; idx++) {
          if (idx === 3 || idx === 4 || idx === 5 || idx === 14 || idx === 38) continue;
          frameMaxBody = Math.max(frameMaxBody, Math.abs(curPoseVec[idx] - prevPoseVec[idx]));
        }
        if (prevStageLoop === 'random' && curStage === 'turning') {
          maxRandomToTurnJump = Math.max(maxRandomToTurnJump, frameMaxBody);
        } else if (prevStageLoop === 'turning' && (curStage === 'sitting' || curStage === 'lying')) {
          maxTurnToSitJump = Math.max(maxTurnToSitJump, frameMaxBody);
        }
        if (curStage === 'turning') {
          const dYawDeg = Math.abs(Math.atan2(Math.sin(idleInternals.yaw - prevLoopYaw), Math.cos(idleInternals.yaw - prevLoopYaw))) * (180 / Math.PI);
          maxTurnYawRateDeg = Math.max(maxTurnYawRateDeg, dYawDeg);
        }
      }
      prevStageLoop = curStage;
      prevPoseVec = curPoseVec;
      prevLoopYaw = idleInternals.yaw;

      if (idleInternals.faceTurnTarget !== null) {
        sawPreSleepTurn = true;
      }
      if (idleInternals.lieDownActive) {
        sawLieDownKnead = true;
      }
      if (idleInternals.idleAction !== 'none') {
        seenIdleActions.add(idleInternals.idleAction);
      }
      if (seenStages[seenStages.length - 1] !== curStage) {
        seenStages.push(curStage);
      }
    }
    expect(seenIdleActions.size).toBe(1);
    expect(sawPreSleepTurn).toBe(true);
    expect(sawLieDownKnead).toBe(true);
    expect(maxRandomToTurnJump).toBeLessThan(8);
    expect(maxTurnToSitJump).toBeLessThan(8);
    expect(maxTurnYawRateDeg).toBeLessThan(50);
    const randomIdx = seenStages.indexOf('random');
    const turnIdx = seenStages.indexOf('turning');
    const lyingIdx = seenStages.indexOf('lying');
    const sleepIdx = seenStages.indexOf('sleeping');
    expect(randomIdx).toBeGreaterThanOrEqual(0);
    expect(turnIdx).toBeGreaterThan(randomIdx);
    expect(lyingIdx).toBeGreaterThan(turnIdx);
    expect(sleepIdx).toBeGreaterThan(lyingIdx);
    // Remains asleep when stationary and does not trigger another random idle while asleep
    expect(seenStages[seenStages.length - 1]).toBe('sleeping');

    // Moving the mouse wakes the sleeping cat cleanly and runs -> walks without slow-motion dip
    idleClock += 32;
    idleCat.onMove(840, 260, idleClock, 1);
    idleCat.render(makeRc({ now: idleClock, dtMs: 32, dt: 32 / 16.667, pointerX: 840, pointerY: 260 }), 'black');
    const afterWake = idleCat as unknown as { idleSeqStage: string; wakeHopUntil: number };
    expect(afterWake.idleSeqStage).toBe('settled');
    expect(afterWake.wakeHopUntil).toBeGreaterThanOrEqual(idleClock);

    const chaseGaits: string[] = [];
    const chaseSpeedsWhenFar: number[] = [];
    for (let step = 0; step < 90; step++) {
      idleClock += 32;
      idleCat.render(makeRc({ now: idleClock, dtMs: 32, dt: 32 / 16.667, pointerX: 840, pointerY: 260 }), 'black');
      const chasing = idleCat as unknown as {
        gaitMode: string;
        vx: number;
        vy: number;
        cx: number;
        cy: number;
      };
      chaseGaits.push(chasing.gaitMode);
      const remDist = Math.hypot(840 - chasing.cx, 260 - chasing.cy);
      if (remDist > 42 && step >= 2) {
        chaseSpeedsWhenFar.push(Math.hypot(chasing.vx, chasing.vy));
      }
    }
    expect(chaseGaits).toContain('run');
    expect(chaseGaits).toContain('walk');
    expect(Math.min(...chaseSpeedsWhenFar)).toBeGreaterThan(52);

    for (let step = 0; step < 36; step++) {
      idleClock += 180;
      idleCat.render(makeRc({ now: idleClock, dtMs: 180, dt: 180 / 16.667, pointerX: 840, pointerY: 260 }), 'black');
      const idleInternals = idleCat as unknown as { idleAction: string };
      if (idleInternals.idleAction !== 'none') {
        seenIdleActions.add(idleInternals.idleAction);
      }
    }
    expect(seenIdleActions.size).toBeGreaterThanOrEqual(2);

    // Explicitly verify 'meow' emits MEOW! bubble strictly above head/ears with clearance and 'chase-tail' rotates body yaw cleanly
    fillTextSpy.mockClear();
    const moveToRef = ctxStub.moveTo as ReturnType<typeof vi.fn>;
    moveToRef.mockClear();
    const triggerFn = (idleCat as unknown as { triggerIdleAction: (now: number, action: string) => void }).triggerIdleAction.bind(idleCat);
    triggerFn(idleClock + 20, 'meow');
    for (let m = 1; m <= 12; m++) {
      idleCat.render(makeRc({ now: idleClock + 20 + m * 24, dtMs: 24, dt: 24 / 16.667, pointerX: 840, pointerY: 260 }), 'black');
    }
    const meowCalls = fillTextSpy.mock.calls.filter(([txt]) => txt === 'MEOW!');
    const meowCall = meowCalls[meowCalls.length - 1];
    expect(meowCall).toBeDefined();
    // Bubble y inside rig transform is cleanly high above head center (-50) & ear tips (-85)
    expect(Number(meowCall?.[2])).toBeLessThan(-100);

    const yawBeforeSpin = (idleCat as unknown as { yaw: number }).yaw;
    triggerFn(idleClock + 500, 'chase-tail');
    let spinDelta = 0;
    let prevSpinYaw = yawBeforeSpin;
    for (let s = 1; s <= 12; s++) {
      idleCat.render(makeRc({ now: idleClock + 500 + s * 40, dtMs: 40, dt: 2.4, pointerX: 840, pointerY: 260 }), 'black');
      const curYaw = (idleCat as unknown as { yaw: number }).yaw;
      spinDelta += Math.abs(Math.atan2(Math.sin(curYaw - prevSpinYaw), Math.cos(curYaw - prevSpinYaw)));
      prevSpinYaw = curYaw;
    }
    expect(spinDelta).toBeGreaterThan(0.8);

    triggerFn(idleClock + 1500, 'shake');
    idleCat.render(makeRc({ now: idleClock + 1850, dtMs: 16, dt: 1, pointerX: 840, pointerY: 260 }), 'black');
    expect((idleCat as unknown as { happyBlend: number }).happyBlend).toBeGreaterThan(0.2);

    triggerFn(idleClock + 2200, 'stretch');
    idleCat.render(makeRc({ now: idleClock + 2600, dtMs: 16, dt: 1, pointerX: 840, pointerY: 260 }), 'black');
    expect((idleCat as unknown as { dragBlend: number }).dragBlend).toBeGreaterThan(0.2);
  }, 15000);

  it('routes left/right/middle clicks and non-zoom wheel scroll to cat-companion passively without blocking defaults', () => {
    const moveToSpy = vi.fn();
    const lineToSpy = vi.fn();
    const arcSpy = vi.fn();
    const ellipseSpy = vi.fn();
    const ctxStub: Record<string, unknown> = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: moveToSpy,
      lineTo: lineToSpy,
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: arcSpy,
      ellipse: ellipseSpy,
      fill: vi.fn(),
      stroke: vi.fn(),
      clip: vi.fn(),
      setLineDash: vi.fn(),
      fillText: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origGetRect = HTMLCanvasElement.prototype.getBoundingClientRect;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    const rafQueue: FrameRequestCallback[] = [];

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctxStub,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(
      () =>
        ({
          left: 0,
          top: 0,
          width: 1000,
          height: 700,
          right: 1000,
          bottom: 700,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect,
    );
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    window.cancelAnimationFrame = vi.fn(() => {
      rafQueue.length = 0;
    });

    let fakeNow = 10000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);

    try {
      const { unmount } = render(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'cat-companion', petCoat: 'black', applyOnWebsites: true }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="web"
        />,
      );

      // Move first so cat initializes cleanly
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300, clientY: 260 }));
      fakeNow += 16;
      rafQueue.shift()?.(fakeNow);

      // Right-click (button 2) and middle-click (button 1) must NOT call preventDefault
      fakeNow += 30;
      const rightEvt = new MouseEvent('pointerdown', { clientX: 340, clientY: 280, button: 2, cancelable: true });
      const middleEvt = new MouseEvent('pointerdown', { clientX: 340, clientY: 280, button: 1, cancelable: true });
      window.dispatchEvent(rightEvt);
      expect(rightEvt.defaultPrevented).toBe(false);
      fakeNow += 220;
      rafQueue.shift()?.(fakeNow);

      const strokeSpy = ctxStub.stroke as ReturnType<typeof vi.fn>;
      strokeSpy.mockClear();
      fakeNow += 100;
      window.dispatchEvent(middleEvt);
      expect(middleEvt.defaultPrevented).toBe(false);
      // Advance into floor slam impact phase of middle-click double slam (+240ms of 520ms -> q~0.47)
      fakeNow += 240;
      rafQueue.shift()?.(fakeNow);
      expect(strokeSpy).toHaveBeenCalled();

      // Wheel scroll schedules somersault spin passively without blocking page scroll or drawing comic spin rings
      arcSpy.mockClear();
      moveToSpy.mockClear();
      fakeNow += 200;
      const wheelEvt = new WheelEvent('wheel', { clientX: 340, clientY: 280, deltaY: 140, cancelable: true });
      window.dispatchEvent(wheelEvt);
      expect(wheelEvt.defaultPrevented).toBe(false);
      expect(rafQueue.length).toBeGreaterThan(0);
      for (let i = 1; i <= 8; i++) {
        fakeNow += 16;
        rafQueue.shift()?.(fakeNow);
      }
      expect(moveToSpy.mock.calls.length).toBeGreaterThan(0);
      expect(
        arcSpy.mock.calls.some(([, , r, start, end]) => r > 18 && Math.abs((end as number) - (start as number)) < Math.PI),
      ).toBe(false);

      // Pinch-zoom wheel (ctrlKey) must also remain non-blocking
      const zoomWheel = new WheelEvent('wheel', { clientX: 340, clientY: 280, deltaY: -80, ctrlKey: true, cancelable: true });
      window.dispatchEvent(zoomWheel);
      expect(zoomWheel.defaultPrevented).toBe(false);

      unmount();
    } finally {
      perfSpy.mockRestore();
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.getBoundingClientRect = origGetRect;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('renders and animates all 18 adopted Pitterpat pet species cleanly with species-faithful actions and props', () => {
    const fillStylesSeen: string[] = [];
    const strokeStylesSeen: string[] = [];
    const fillTextSeen: string[] = [];
    const ctxStub = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
      fillText: vi.fn((text: string) => {
        fillTextSeen.push(text);
      }),
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    Object.defineProperty(ctxStub, 'fillStyle', {
      get: () => '#000',
      set: (val: unknown) => {
        if (typeof val === 'string') fillStylesSeen.push(val);
      },
    });
    Object.defineProperty(ctxStub, 'strokeStyle', {
      get: () => '#000',
      set: (val: unknown) => {
        if (typeof val === 'string') strokeStylesSeen.push(val);
      },
    });

    const makeRc = (now: number, pointerX = 320, pointerY = 260) => ({
      ctx: ctxStub,
      width: 1000,
      height: 700,
      now,
      dtMs: 16,
      dt: 1,
      pointerX,
      pointerY,
      pointerInside: true,
      pointerDown: false,
      hoveringInteractive: false,
      scale: 1,
      alphaFactor: 1,
      rgb: [56, 189, 248] as [number, number, number],
      hiRgb: [255, 255, 255] as [number, number, number],
      effectiveTheme: 'dark' as const,
    });

    const cases = [
      { species: 'shiba', coat: 'toast', meowSpeech: 'WOOF!', trickSpeech: null, spinsOnTrick: true, expectedFills: ['#e89b5a', '#fff7ea'] },
      { species: 'wolf', coat: 'timber', meowSpeech: 'AWOO!', trickSpeech: null, spinsOnTrick: true, expectedFills: ['#9ea7c2', '#f7f8fc'] },
      { species: 'goat', coat: 'alpine', meowSpeech: 'BLEAT!', trickSpeech: 'STIFF!', spinsOnTrick: false, expectedFills: ['#fdf4e4', '#cfb095'] },
      { species: 'sheep', coat: 'suffolk', meowSpeech: 'BAA!', trickSpeech: null, spinsOnTrick: false, expectedFills: ['#fff5e4', '#5c4d63'] },
      { species: 'cow', coat: 'dairy', meowSpeech: 'MOO!', trickSpeech: null, spinsOnTrick: false, expectedFills: ['#fffbf5', '#54475c', '#ffc3ca'] },
      { species: 'frog', coat: 'lily', meowSpeech: 'RIBBIT!', trickSpeech: null, spinsOnTrick: false, expectedFills: ['#94cf73', '#fbfadc'] },
      { species: 'clownfish', coat: 'coral', meowSpeech: 'BLUB!', trickSpeech: null, spinsOnTrick: true, expectedFills: ['#ff9658', '#ffffff', '#4a3a4e'] },
      { species: 'horse', coat: 'chestnut', meowSpeech: 'NEIGH!', trickSpeech: 'NEIGH!', spinsOnTrick: false, expectedFills: ['#b6694a', '#633322', '#fff5e8'] },
      { species: 'rabbit', coat: 'oat', meowSpeech: 'SQUEAK!', trickSpeech: 'BINKY!', spinsOnTrick: true, expectedFills: ['#efe3d1', '#ee8d98'] },
      { species: 'gecko', coat: 'leopard', meowSpeech: 'CHIRP!', trickSpeech: 'LICK!', spinsOnTrick: false, expectedFills: ['#f4d36c', '#5b4331'] },
      { species: 'panda', coat: 'bamboo', meowSpeech: 'ACHOO!', trickSpeech: 'MUNCH!', spinsOnTrick: false, expectedFills: ['#fcfaf5', '#282630'] },
      { species: 'capybara', coat: 'river', meowSpeech: 'CHILL...', trickSpeech: 'ZEN...', spinsOnTrick: false, expectedFills: ['#bc8d67', '#5cb848'] },
      { species: 'mouse', coat: 'field', meowSpeech: 'SQUEAK!', trickSpeech: 'NIBBLE!', spinsOnTrick: true, expectedFills: ['#c9bfc6', '#f7b2bc'] },
      { species: 'duck', coat: 'duckling', meowSpeech: 'QUACK!', trickSpeech: 'DABBLE!', spinsOnTrick: false, expectedFills: ['#ffd96a', '#f58c38'] },
      { species: 'penguin', coat: 'adelie', meowSpeech: 'NOOT!', trickSpeech: 'PEBBLE!', spinsOnTrick: false, expectedFills: ['#5c6688', '#ffffff', '#f7a468'] },
      { species: 'shark', coat: 'great-white', meowSpeech: 'SMILE!', trickSpeech: 'CIRCLE!', spinsOnTrick: true, expectedFills: ['#9eb0c4', '#ffffff'] },
      { species: 'axolotl', coat: 'blossom', meowSpeech: 'BURP!', trickSpeech: 'WAVE!', spinsOnTrick: false, expectedFills: ['#ffd3dc', '#f06e96'] },
      { species: 'tortoise', coat: 'meadow', meowSpeech: 'MUNCH!', trickSpeech: 'SPIN!', spinsOnTrick: true, expectedFills: ['#ebe0ab', '#69996d'] },
    ] as const;

    const engine = new CatCompanionEngine();
    for (const tc of cases) {
      engine.reset();
      fillStylesSeen.length = 0;
      strokeStylesSeen.length = 0;
      fillTextSeen.length = 0;

      // 1. Settle & verify stationary speech idle action
      let simNow = 100;
      engine.onMove(320, 260, simNow, 1);
      for (let settle = 0; settle < 10; settle++) {
        simNow += 48;
        expect(engine.render({ ...makeRc(simNow, 320, 260), dtMs: 48, dt: 3 }, tc.coat, tc.species)).toBe(true);
      }

      simNow += 32;
      (engine as unknown as { triggerIdleAction: (now: number, action: string) => void }).triggerIdleAction(
        simNow,
        'meow',
      );
      for (let mStep = 0; mStep < 6; mStep++) {
        simNow += 80;
        expect(engine.render({ ...makeRc(simNow, 320, 260), dtMs: 80, dt: 5 }, tc.coat, tc.species)).toBe(true);
      }
      expect(fillTextSeen).toContain(tc.meowSpeech);

      // 2. Chase cursor gait movement (hooved, bunny hop, gecko sprawl, panda/capy waddle, swim, duck airborne flight!)
      for (let f = 1; f <= 4; f++) {
        simNow += 64;
        const px = 320 + f * 20;
        engine.onMove(px, 260, simNow, 1);
        expect(engine.render({ ...makeRc(simNow, px, 260), dtMs: 64, dt: 4 }, tc.coat, tc.species)).toBe(true);
      }

      if (tc.species === 'duck') {
        const duckInternals = engine as unknown as {
          gaitMode: string;
          poseShown: Float32Array;
        };
        engine.onMove(840, 260, simNow + 16, 1);
        for (let f = 1; f <= 10; f++) {
          simNow += 18;
          expect(engine.render({ ...makeRc(simNow, 840, 260), dtMs: 18, dt: 1.1 }, tc.coat, tc.species)).toBe(true);
        }
        expect(duckInternals.gaitMode).toBe('run');
        // POSE_FLAT_MAP index 1 is root.y (duck glides smoothly airborne above ground)
        expect(duckInternals.poseShown[1]).toBeGreaterThan(25);
      }

      // 3. Click interaction (left click + middle 'both' click)
      simNow += 48;
      engine.onClick(400, 260, simNow, 1, 'left');
      for (let cStep = 0; cStep < 3; cStep++) {
        simNow += 120;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 120, dt: 7.5 }, tc.coat, tc.species)).toBe(true);
      }
      if (tc.species === 'rabbit') {
        expect(fillTextSeen).toContain('THUMP!');
        simNow += 120;
        engine.onClick(400, 260, simNow, 1, 'both');
        simNow += 200;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 120, dt: 7.5 }, tc.coat, tc.species)).toBe(true);
        expect(fillTextSeen).toContain('BINKY!');
      } else if (tc.species === 'frog') {
        expect(strokeStylesSeen).toContain('#f46d8c');
      } else if (tc.species === 'duck') {
        expect(fillTextSeen).toContain('PECK!');
        simNow += 120;
        engine.onClick(400, 260, simNow, 1, 'both');
        simNow += 200;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 120, dt: 7.5 }, tc.coat, tc.species)).toBe(true);
        expect(fillTextSeen).toContain('FLAP!');
      } else if (tc.species === 'shark') {
        // Pelagic shark opens jaws revealing sharp white teeth on lunge bite and never emits idle clownfish bubbles!
        expect(fillTextSeen).toContain('CHOMP!');
        expect(fillStylesSeen).toContain('#ffffff');
        const sharkInternals = engine as unknown as { floatFx: Array<{ kind: string }> };
        expect(sharkInternals.floatFx.some((fx) => fx.kind === 'bubble')).toBe(false);
        simNow += 120;
        engine.onClick(400, 260, simNow, 1, 'both');
        simNow += 200;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 120, dt: 7.5 }, tc.coat, tc.species)).toBe(true);
        expect(fillTextSeen).toContain('BREACH!');
      } else if (tc.species === 'horse') {
        const horseInternals = engine as unknown as { poseShown: Float32Array };
        // POSE_FLAT_MAP index 9 is pelvis.y, index 13 is chest.y (exact Pitterpat standing leg clearance)
        expect(horseInternals.poseShown[9]).toBeGreaterThan(33);
        expect(horseInternals.poseShown[13]).toBeGreaterThan(35);
      } else if (tc.species === 'tortoise') {
        const tortInternals = engine as unknown as { poseShown: Float32Array };
        // Exact Pitterpat shell clearance so short sturdy pillar legs stand cleanly below plastron
        expect(tortInternals.poseShown[9]).toBeGreaterThan(16.5);
      }

      for (const expectedColor of tc.expectedFills) {
        expect(fillStylesSeen).toContain(expectedColor);
      }

      // 4. Signature idle trick: settle at pointer, then verify yaw only spins on rotational animals
      for (let s = 0; s < 16; s++) {
        simNow += 48;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 48, dt: 3 }, tc.coat, tc.species)).toBe(true);
      }
      let prevYaw = (engine as unknown as { yaw: number }).yaw;
      let yawTravel = 0;
      (engine as unknown as { triggerIdleAction: (now: number, action: string) => void }).triggerIdleAction(
        simNow,
        'chase-tail',
      );
      for (let tStep = 0; tStep < 6; tStep++) {
        simNow += 110;
        expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 110, dt: 6.5 }, tc.coat, tc.species)).toBe(true);
        const curYaw = (engine as unknown as { yaw: number }).yaw;
        yawTravel += Math.abs(Math.atan2(Math.sin(curYaw - prevYaw), Math.cos(curYaw - prevYaw)));
        prevYaw = curYaw;
      }
      if (tc.spinsOnTrick) {
        expect(yawTravel).toBeGreaterThan(0.5);
      } else {
        expect(yawTravel).toBeLessThan(0.2);
      }
      if (tc.trickSpeech) {
        expect(fillTextSeen).toContain(tc.trickSpeech);
      }
      if (tc.species === 'panda') {
        expect(strokeStylesSeen).toContain('#62b850');
      } else if (tc.species === 'gecko') {
        expect(strokeStylesSeen).toContain('#f26d93');
      } else if (tc.species === 'shark') {
        expect(fillTextSeen).toContain('SMILE!');
        // Shark idle 'stretch' triggers closed-mouth BOOP (never polluted by dragBlend Grip::Wriggle!)
        simNow += 120;
        (engine as unknown as { triggerIdleAction: (now: number, action: string) => void }).triggerIdleAction(
          simNow,
          'stretch',
        );
        for (let bStep = 0; bStep < 6; bStep++) {
          simNow += 110;
          expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 110, dt: 6.5 }, tc.coat, tc.species)).toBe(true);
        }
        expect(fillTextSeen).toContain('BOOP!');
        expect((engine as unknown as { dragBlend: number }).dragBlend).toBeLessThan(0.05);
      } else if (tc.species === 'duck') {
        expect((engine as unknown as { poseShown: Float64Array }).poseShown[4]).toBeGreaterThan(1.8);
      } else if (tc.species === 'mouse') {
        expect(fillStylesSeen).toContain('#ffd152');
      } else if (tc.species === 'penguin') {
        expect(fillStylesSeen).toContain('#8fa4b8');
      } else if (tc.species === 'tortoise') {
        expect(fillStylesSeen).toContain('#ef4460');
      }

      // 5. Scroll wheel axial barrel roll check for swimmers, gecko, axolotl & tortoise shell spin
      if (tc.species === 'gecko' || tc.species === 'clownfish' || tc.species === 'shark' || tc.species === 'axolotl' || tc.species === 'tortoise') {
        simNow += 200;
        engine.onScroll(0, 140, simNow, 1);
        for (let rStep = 0; rStep < 4; rStep++) {
          simNow += 60;
          expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 60, dt: 3.75 }, tc.coat, tc.species)).toBe(true);
        }
        const rollInternals = engine as unknown as { rollActive: boolean; rollBlend: number };
        expect(rollInternals.rollActive).toBe(true);
        expect(rollInternals.rollBlend).toBeGreaterThan(0.3);
      }

      // 6. Sleep state
      simNow += 2500;
      expect(engine.render({ ...makeRc(simNow, 400, 260), dtMs: 120, dt: 7.5 }, tc.coat, tc.species)).toBe(true);
    }
  }, 20000);

  it('culls mouse whiskers when facing away and keeps shark teeth hidden from rear while rendering tortoise Voronoi scutes', () => {
    const captureRender = (
      species: 'mouse' | 'shark' | 'tortoise',
      coat: 'field' | 'great-white' | 'meadow',
      yaw: number,
      mouthOpen = 0,
    ) => {
      const linesDrawn: Array<{ strokeStyle: string; width: number }> = [];
      const fillsDrawn: string[] = [];
      let curStroke = '';
      let curFill = '';
      let curLineWidth = 1;
      let moveToCount = 0;
      let lineToCount = 0;
      const mockCtx = new Proxy(
        {
          save: () => {},
          restore: () => {},
          translate: () => {},
          scale: () => {},
          rotate: () => {},
          beginPath: () => {},
          closePath: () => {},
          moveTo: () => { moveToCount++; },
          lineTo: () => { lineToCount++; },
          quadraticCurveTo: () => {},
          arc: () => {},
          ellipse: () => {},
          clip: () => {},
          fill: () => { fillsDrawn.push(curFill); },
          stroke: () => { linesDrawn.push({ strokeStyle: curStroke, width: curLineWidth }); },
          fillText: () => {},
          strokeText: () => {},
          measureText: (t: string) => ({ width: t.length * 7 }),
          createRadialGradient: () => ({ addColorStop: () => {} }),
          get strokeStyle() { return curStroke; },
          set strokeStyle(v: string) { curStroke = v; },
          get fillStyle() { return curFill; },
          set fillStyle(v: string) { curFill = v; },
          get lineWidth() { return curLineWidth; },
          set lineWidth(v: number) { curLineWidth = v; },
        },
        {
          get: (target, prop) => (prop in target ? (target as Record<PropertyKey, unknown>)[prop] : () => {}),
          set: (target, prop, value) => {
            (target as Record<PropertyKey, unknown>)[prop] = value;
            return true;
          },
        },
      ) as unknown as CanvasRenderingContext2D;

      const engine = new CatCompanionEngine() as unknown as {
        onMove: (x: number, y: number, now: number, s: number) => void;
        render: (rc: EffectRenderContext, coat: string, species: string) => boolean;
        sdf: {
          ranges: Array<{ part: number; start: number; end: number; rimKind: number }>;
          render: (
            rc: EffectRenderContext,
            x: number,
            y: number,
            s: number,
            pose: { root: { yaw: number; y: number }; mouth: { open: number } },
            coat: string,
            extras: Record<string, unknown>,
            species: string,
          ) => unknown;
        };
      };
      const rc: EffectRenderContext = {
        ctx: mockCtx,
        width: 800,
        height: 600,
        now: 1000,
        dtMs: 16,
        dt: 1,
        pointerX: 400,
        pointerY: 300,
        pointerInside: true,
        pointerDown: false,
        hoveringInteractive: false,
        scale: 1,
        alphaFactor: 1,
        rgb: [56, 189, 248],
        hiRgb: [255, 255, 255],
        effectiveTheme: 'light',
      };
      let capturedPose: { root: { yaw: number; y: number }; mouth: { open: number } } | null = null;
      const origRender = engine.sdf.render.bind(engine.sdf);
      engine.sdf.render = (...args) => {
        capturedPose = args[4];
        return origRender(...args);
      };
      engine.onMove(400, 300, 900, 1);
      engine.render(rc, coat, species);

      linesDrawn.length = 0;
      fillsDrawn.length = 0;
      moveToCount = 0;
      lineToCount = 0;
      capturedPose!.root.yaw = yaw;
      capturedPose!.mouth.open = mouthOpen;
      origRender(
        rc,
        400,
        300,
        1,
        capturedPose!,
        coat,
        {
          swatImpactAlpha: 0,
          swatSide: 1,
          isDoubleSwat: false,
          shakeArcAlpha: 0,
          dizzyStarAlpha: 0,
          dizzyStarPhase: 0,
          meowMix: 0,
          sleepZMix: 0,
          sleepPhase: 0,
          loadRingAlpha: 0,
          loadRingPhase: 0,
        },
        species,
      );
      return {
        linesDrawn,
        fillsDrawn,
        moveToCount,
        lineToCount,
        tailRanges: engine.sdf.ranges.filter((r) => r.part === 5).length,
      };
    };

    // Mouse: dark whisker strokes (width 1.25) appear in front 3/4 view and vanish when turned away
    const mouseFront = captureRender('mouse', 'field', -0.55);
    const mouseRear = captureRender('mouse', 'field', Math.PI - 0.15);
    const frontWhiskers = mouseFront.linesDrawn.filter((l) => l.width === 1.25);
    const rearWhiskers = mouseRear.linesDrawn.filter((l) => l.width === 1.25);
    expect(frontWhiskers.length).toBeGreaterThanOrEqual(3);
    expect(rearWhiskers.length).toBe(0);

    // Shark: 3 smooth tail ranges (peduncle + upper fluke + lower fluke), teeth hidden from rear
    const sharkFront = captureRender('shark', 'great-white', -0.4, 0.9);
    const sharkRear = captureRender('shark', 'great-white', 2.35, 0.9);
    expect(sharkFront.tailRanges).toBe(3);
    expect(sharkFront.fillsDrawn).toContain('#4e2436');
    expect(sharkFront.fillsDrawn).toContain('#ffffff');
    expect(sharkRear.fillsDrawn).not.toContain('#4e2436');

    // Tortoise: Voronoi scute layers fill seams (#69996d) + plates (#b4d68c) + highlights (#ebe0ab) with zero wireframe hex stroke (width 1.65)
    const tortoise = captureRender('tortoise', 'meadow', -0.78);
    expect(tortoise.fillsDrawn).toContain('#69996d');
    expect(tortoise.fillsDrawn).toContain('#b4d68c');
    expect(tortoise.fillsDrawn).toContain('#ebe0ab');
    expect(tortoise.linesDrawn.some((l) => l.strokeStyle === '#b4d68c' && l.width === 1.65)).toBe(false);
  });
});

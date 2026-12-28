export type Locale = 'id' | 'en' | 'ar';

export function getDefaultQuotesUrlForLocale(locale: Locale): string {
  return `https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/${locale}-quotes.json`;
}

const QURANIC_QUOTES_REPO_PATH = '/cyberzilla/QuranicQuotes';

export function isQuranicQuotesUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '');
    const lowerPath = path.toLowerCase();
    if (
      (host === 'github.com' || host === 'www.github.com') &&
      (lowerPath === QURANIC_QUOTES_REPO_PATH.toLowerCase() ||
        lowerPath === `${QURANIC_QUOTES_REPO_PATH.toLowerCase()}.git` ||
        /^\/cyberzilla\/quranicquotes\/(?:blob|raw)\/main\/(?:en|id|ar)-quotes\.json$/i.test(path))
    ) {
      return true;
    }
    if (
      host === 'cyberzilla.github.io' &&
      (lowerPath === '/quranicquotes' ||
        /^\/quranicquotes\/(?:en|id|ar)-quotes\.json$/i.test(path))
    ) {
      return true;
    }
    if (
      host === 'raw.githubusercontent.com' &&
      /^\/cyberzilla\/QuranicQuotes\/(?:refs\/heads\/)?main\/(en|id|ar)-quotes\.json$/i.test(path)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function resolveQuotesEndpointUrl(rawUrl: string, locale: Locale): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (isQuranicQuotesUrl(trimmed)) {
    return getDefaultQuotesUrlForLocale(locale);
  }
  return trimmed;
}

export const DEFAULT_QUOTES_URL = getDefaultQuotesUrlForLocale('en');

export type ThemeMode = 'auto' | 'light' | 'dark';

export type FontPresetId = 'sans' | 'editorial' | 'rounded' | 'mono' | 'custom';

export type CursorEffectStyle =
  | 'default'
  | 'spring-ring'
  | 'aura-glow'
  | 'silk-ribbon'
  | 'stardust'
  | 'ripple'
  | 'svg-pointer'
  | 'pixel-trail'
  | 'text-flag'
  | 'dot-chain'
  | 'text-heat'
  | 'compass-field'
  | 'click-burst'
  | 'liquid-glass'
  | 'velocity-squish'
  | 'ink-stroke'
  | 'smoke'
  | 'ghost-arrows'
  | 'paper-plane'
  | 'ink-fluid'
  | 'shockwave'
  | 'cat-companion';

export type CursorSvgPreset = 'aurora-arrow' | 'neo-reticle' | 'spark-cross' | 'ink-nib';

export const VALID_CURSOR_PET_SPECIES = [
  'cat',
  'shiba',
  'wolf',
  'goat',
  'sheep',
  'cow',
  'frog',
  'clownfish',
  'horse',
  'rabbit',
  'gecko',
  'panda',
  'capybara',
  'mouse',
  'duck',
  'penguin',
  'shark',
  'axolotl',
  'tortoise',
] as const;

export type CursorPetSpecies = (typeof VALID_CURSOR_PET_SPECIES)[number];

export function isValidCursorPetSpecies(value: unknown): value is CursorPetSpecies {
  return (
    typeof value === 'string' &&
    (VALID_CURSOR_PET_SPECIES as readonly string[]).includes(value)
  );
}

export const VALID_CURSOR_PET_COATS = [
  'black',
  'tuxedo',
  'calico',
  'orange',
  'toast',
  'sesame',
  'cream',
  'mochi',
  'timber',
  'snow',
  'dusk',
  'sand',
  'alpine',
  'toffee',
  'pied',
  'slate',
  'cloud',
  'suffolk',
  'cocoa',
  'blush',
  'dairy',
  'caramel',
  'strawberry',
  'highland',
  'lily',
  'dart',
  'peach',
  'mint',
  'coral',
  'maroon',
  'midnight',
  'chestnut',
  'bay',
  'palomino',
  'pinto',
  'moonlight',
  'oat',
  'dutch',
  'rose',
  'leopard',
  'tangerine',
  'blizzard',
  'berry',
  'bamboo',
  'qinling',
  'sakura',
  'river',
  'honey',
  'mauve',
  'field',
  'fawn',
  'harvest',
  'blueberry',
  'duckling',
  'pond',
  'mallard',
  'chick',
  'adelie',
  'fairy',
  'great-white',
  'blue',
  'lemon',
  'blossom',
  'wild',
  'golden',
  'lagoon',
  'lavender',
  'meadow',
  'peony',
  'accent',
] as const;

export type CursorPetCoat = (typeof VALID_CURSOR_PET_COATS)[number];

export const CURSOR_PET_COATS_BY_SPECIES: Record<CursorPetSpecies, readonly CursorPetCoat[]> = {
  cat: ['black', 'tuxedo', 'calico', 'orange', 'accent'],
  shiba: ['toast', 'sesame', 'cream', 'mochi', 'accent'],
  wolf: ['timber', 'snow', 'dusk', 'sand', 'accent'],
  goat: ['alpine', 'toffee', 'pied', 'slate', 'accent'],
  sheep: ['cloud', 'suffolk', 'cocoa', 'blush', 'accent'],
  cow: ['dairy', 'caramel', 'strawberry', 'highland', 'accent'],
  frog: ['lily', 'dart', 'peach', 'mint', 'accent'],
  clownfish: ['coral', 'maroon', 'midnight', 'accent'],
  horse: ['chestnut', 'bay', 'palomino', 'pinto', 'moonlight', 'accent'],
  rabbit: ['oat', 'snow', 'cocoa', 'dutch', 'rose', 'accent'],
  gecko: ['leopard', 'tangerine', 'blizzard', 'mint', 'berry', 'accent'],
  panda: ['bamboo', 'qinling', 'sakura', 'accent'],
  capybara: ['river', 'honey', 'mauve', 'accent'],
  mouse: ['field', 'snow', 'fawn', 'harvest', 'blueberry', 'accent'],
  duck: ['duckling', 'pond', 'mallard', 'accent'],
  penguin: ['chick', 'adelie', 'fairy', 'accent'],
  shark: ['great-white', 'blue', 'lemon', 'rose', 'accent'],
  axolotl: ['blossom', 'wild', 'golden', 'lagoon', 'lavender', 'accent'],
  tortoise: ['meadow', 'honey', 'slate', 'peony', 'accent'],
};

export function getPetCoatsForSpecies(species: CursorPetSpecies): readonly CursorPetCoat[] {
  return CURSOR_PET_COATS_BY_SPECIES[species] ?? CURSOR_PET_COATS_BY_SPECIES.cat;
}

export function getDefaultCoatForSpecies(species: CursorPetSpecies): CursorPetCoat {
  return getPetCoatsForSpecies(species)[0] ?? 'black';
}

export function resolvePetCoatForSpecies(species: CursorPetSpecies, coat: unknown): CursorPetCoat {
  const validList = getPetCoatsForSpecies(species);
  if (typeof coat === 'string' && (validList as readonly string[]).includes(coat)) {
    return coat as CursorPetCoat;
  }
  return getDefaultCoatForSpecies(species);
}

export function isValidCursorPetCoat(value: unknown): value is CursorPetCoat {
  return (
    typeof value === 'string' &&
    (VALID_CURSOR_PET_COATS as readonly string[]).includes(value)
  );
}

export interface CursorSettings {
  style: CursorEffectStyle;
  svgPreset: CursorSvgPreset;
  petSpecies?: CursorPetSpecies;
  petCoat?: CursorPetCoat;
  flagText?: string;
  colorMode: 'accent' | 'custom';
  customColor: string;
  size: number;
  intensity: number;
  clickRipple: boolean;
  applyOnWebsites: boolean;
}

export type UnsplashCollection =
  | 'all'
  | 'nature'
  | 'minimal'
  | 'mountains'
  | 'ocean'
  | 'night'
  | 'architecture';

export type BackgroundRotation = 'tab' | 'hour' | 'day' | 'pause';

export type QuoteRotation = 'tab' | 'hour' | 'day';

export interface AppSettings {
  version: 2;
  locale: Locale;
  themeMode: ThemeMode;
  tab: {
    title: string;
    faviconKind: 'default' | 'emoji' | 'url';
    faviconEmoji: string;
    faviconUrl: string;
  };
  appearance: {
    fontPreset: FontPresetId;
    customFontFamily: string;
    accentColor: string;
    clockScale: number;
    textShadow: number;
    glassOpacity: number;
    glassBlur: number;
    animationsEnabled: boolean;
    hideSettingsButton: boolean;
  };
  layout: {
    maxWidthPx: number;
    verticalAlign: 'top' | 'center' | 'bottom';
    elementGapPx: number;
  };
  background: {
    kind: 'preset' | 'unsplash' | 'url' | 'local';
    presetId: string;
    unsplashCollection: UnsplashCollection;
    unsplashAccessKey: string;
    unsplashQuery: string;
    unsplashIndex: number;
    rotation: BackgroundRotation;
    customUrl: string;
    blurPx: number;
    dimPercent: number;
    motionEnabled: boolean;
    parallaxStrength: number;
    showCredit: boolean;
    localRevision?: number;
  };
  clock: {
    enabled: boolean;
    style: 'digital' | 'analog';
    hour24: boolean;
    showSeconds: boolean;
    showDate: boolean;
    dateFormat: 'full' | 'short' | 'numeric';
    showGreeting: boolean;
    customGreeting: string;
    userName: string;
    timezone: string;
  };
  search: {
    enabled: boolean;
    engineId: string;
    customUrlTemplate: string;
    openInNewTab: boolean;
    placeholderOverride: string;
  };
  quickLinks: {
    enabled: boolean;
    columns: number;
    tileShape: 'squircle' | 'circle' | 'rounded' | 'square';
    tileSize: 'sm' | 'md' | 'lg';
    showLabels: boolean;
    openInNewTab: boolean;
    faviconProxy: boolean;
  };
  weather: {
    enabled: boolean;
    unit: 'C' | 'F';
    city: string;
    lat: number | null;
    lon: number | null;
  };
  quotes: {
    enabled: boolean;
    source: 'curated' | 'custom' | 'url';
    customQuotesText: string;
    remoteUrl: string;
    rotation: QuoteRotation;
    showAuthor: boolean;
  };
  widgets: {
    notesEnabled: boolean;
    webNotesEnabled?: boolean;
    pomodoroEnabled: boolean;
    quotesEnabled: boolean;
  };
  hub: {
    shortcutVisible: boolean;
    shortcutPosition: 'bottom-left' | 'bottom-right';
  };
  cursor?: CursorSettings;
  customCss: string;
}

export interface ChromeStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface StorageAdapter {
  get<T>(key: string, fallback: T, validate?: (value: unknown) => value is T): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

import { detectContainerKind, resolveIngredientIconKey, resolveProductPhotoUrl } from './domain';
import type { BarcodeLookupResult, CatalogEntry, InventoryCategory } from './types';

const LOCAL_CATALOG_KEY = 'sparkueche_local_catalog_v1';

export const PHOTO_SOURCE_LABELS: Record<string, string> = {
  catalog: 'Dein Katalog',
  manual: 'Eigenes Foto',
  barcode: 'Barcode',
  offer: 'Angebot',
  offer_db: 'Angebot',
  openfoodfacts: 'Open Food Facts',
  openbeautyfacts: 'Open Beauty Facts',
  openproductsfacts: 'Open Products Facts',
  studio: 'Studio-Foto',
  searxng: 'SearXNG',
  none: 'Neu anlegen',
};

export function formatPhotoSourceLabel(source: string | undefined): string {
  if (!source) return 'Katalog';
  return PHOTO_SOURCE_LABELS[source.toLowerCase()] ?? source;
}

export function normalizeEan(raw: string | undefined | null): string {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  return digits.length >= 8 && digits.length <= 14 ? digits : '';
}

const SEED_CATALOG: CatalogEntry[] = [
  {
    id: 'cat-seed-1',
    ean: '8801043015653',
    name: 'Nongshim Shin Ramyun',
    brand: 'Nongshim',
    quantityLabel: '120 g',
    category: 'Asia / Spezial',
    packaging: 'bag',
    store: 'Go Asia',
    defaultShelfLifeDays: 300,
    imageUrl: '/product-photos/ramen_pack.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 4,
    iconKey: 'pasta',
  },
  {
    id: 'cat-seed-2',
    ean: '8853662056173',
    name: 'Flying Goose Sriracha Chilisauce',
    brand: 'Flying Goose',
    quantityLabel: '455 ml',
    category: 'Asia / Spezial',
    packaging: 'bottle',
    store: 'Go Asia',
    defaultShelfLifeDays: 365,
    imageUrl: '/product-photos/sriracha_bottle.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 3,
    iconKey: 'bottle',
  },
  {
    id: 'cat-seed-3',
    ean: '8715035110106',
    name: 'Kikkoman Sojasauce natürlich gebraut',
    brand: 'Kikkoman',
    quantityLabel: '250 ml',
    category: 'Asia / Spezial',
    packaging: 'bottle',
    store: 'Go Asia',
    defaultShelfLifeDays: 540,
    imageUrl: '/product-photos/soy_sauce_bottle.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 6,
    iconKey: 'sauce_bottle',
  },
  {
    id: 'cat-seed-4',
    ean: '8801052041148',
    name: 'Jongga Mat Kimchi',
    brand: 'Jongga',
    quantityLabel: '500 g',
    category: 'Asia / Spezial',
    packaging: 'jar',
    store: 'Go Asia',
    defaultShelfLifeDays: 60,
    imageUrl: '/product-photos/kimchi_jar.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 2,
    iconKey: 'greens',
  },
  {
    id: 'cat-seed-5',
    ean: '7394376616501',
    name: 'Oatly Haferdrink Barista Edition',
    brand: 'Oatly',
    quantityLabel: '1 l',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    packaging: 'carton',
    store: 'Rewe',
    defaultShelfLifeDays: 120,
    imageUrl: '/product-photos/oat_milk_carton.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 5,
    iconKey: 'milk',
  },
  {
    id: 'cat-seed-6',
    ean: '4337256142311',
    name: 'San Fabio Tomatenmark 3-fach',
    brand: 'San Fabio',
    quantityLabel: '200 g',
    category: 'Trocken & Konserven',
    packaging: 'tube',
    store: 'Penny',
    defaultShelfLifeDays: 240,
    imageUrl: '/product-photos/tomato_paste_tube.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 4,
    iconKey: 'tomato_paste',
  },
  {
    id: 'cat-seed-7',
    ean: '4002971264004',
    name: 'Kerrygold Original Irische Butter',
    brand: 'Kerrygold',
    quantityLabel: '250 g',
    category: 'Kühlung (Milch/Fleisch/Tofu)',
    packaging: 'block',
    store: 'Lidl',
    defaultShelfLifeDays: 35,
    imageUrl: '/product-photos/butter_block.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 3,
    iconKey: 'butter',
  },
  {
    id: 'cat-seed-8',
    ean: '8005110000150',
    name: 'Mutti Polpa gehackte Tomaten',
    brand: 'Mutti',
    quantityLabel: '400 g',
    category: 'Trocken & Konserven',
    packaging: 'can',
    store: 'Edeka',
    defaultShelfLifeDays: 540,
    imageUrl: '/product-photos/tomato_can.jpg',
    imageSource: 'catalog',
    verified: true,
    useCount: 5,
    iconKey: 'tomato_can',
  },
];

let _catalogPersistEnabled = true;
let _memoryCatalog: CatalogEntry[] | null = null;

function isServerDocumentMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('meta[name="sparkueche-mode"]')?.getAttribute('content') === 'server';
}

export function setCatalogLocalPersistEnabled(enabled: boolean): void {
  _catalogPersistEnabled = enabled;
  if (!enabled && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(LOCAL_CATALOG_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function loadLocalCatalog(): CatalogEntry[] {
  if (typeof window === 'undefined') return [...SEED_CATALOG];
  if (isServerDocumentMode() || !_catalogPersistEnabled) {
    if (!_memoryCatalog) {
      _memoryCatalog = [...SEED_CATALOG];
    }
    return [..._memoryCatalog];
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_CATALOG_KEY);
    if (!raw) {
      window.localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(SEED_CATALOG));
      return [...SEED_CATALOG];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as CatalogEntry[];
    }
  } catch {
    // Ignore storage read errors in preview mode
  }
  return [...SEED_CATALOG];
}

function saveLocalCatalog(entries: CatalogEntry[]): void {
  const sliced = entries.slice(0, 400);
  _memoryCatalog = sliced;
  if (typeof window === 'undefined' || isServerDocumentMode() || !_catalogPersistEnabled) return;
  try {
    window.localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(sliced));
  } catch {
    // Ignore quota errors
  }
}

export function searchLocalCatalog(query = ''): CatalogEntry[] {
  const entries = loadLocalCatalog();
  const q = query.trim().toLowerCase();
  const ean = normalizeEan(query);
  if (!q) return entries;
  return entries.filter((entry) => {
    if (ean && entry.ean === ean) return true;
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.brand.toLowerCase().includes(q) ||
      entry.ean.includes(q) ||
      entry.store.toLowerCase().includes(q)
    );
  });
}

export function lookupLocalBarcode(rawEan: string): BarcodeLookupResult {
  const ean = normalizeEan(rawEan);
  if (!ean) {
    throw new Error('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben oder scannen.');
  }
  const hit = loadLocalCatalog().find((entry) => entry.ean === ean);
  if (hit) {
    return {
      found: true,
      ean,
      source: 'catalog',
      catalogId: hit.id,
      name: hit.name,
      brand: hit.brand,
      quantity: hit.quantityLabel,
      category: hit.category,
      packaging: hit.packaging,
      store: hit.store,
      shelfLifeDays: hit.defaultShelfLifeDays,
      imageUrl: hit.imageUrl || resolveProductPhotoUrl(hit.name, hit.iconKey, hit.quantityLabel),
      verified: hit.verified,
      iconKey: hit.iconKey || resolveIngredientIconKey(hit.name),
    };
  }
  return {
    found: false,
    ean,
    source: 'none',
    catalogId: null,
    name: '',
    brand: '',
    quantity: '',
    category: 'Trocken & Konserven',
    packaging: '',
    store: '',
    shelfLifeDays: 14,
    imageUrl: '',
    verified: false,
    iconKey: 'generic',
  };
}

export function upsertLocalCatalogEntry(payload: {
  ean?: string;
  name: string;
  brand?: string;
  quantityLabel?: string;
  category?: InventoryCategory;
  packaging?: string;
  store?: string;
  defaultShelfLifeDays?: number;
  imageUrl?: string;
  imageSource?: string;
  verified?: boolean;
}): CatalogEntry {
  const cleanName = payload.name.trim().slice(0, 140);
  if (!cleanName) {
    throw new Error('Produktname darf nicht leer sein.');
  }
  const cleanEan = normalizeEan(payload.ean);
  const now = new Date().toISOString();
  const entries = loadLocalCatalog();
  const idx = entries.findIndex(
    (e) => (cleanEan && e.ean === cleanEan) || e.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  const iconKey = resolveIngredientIconKey(cleanName);
  const pkg = payload.packaging || detectContainerKind(`${cleanName} ${payload.quantityLabel || ''}`, true);

  if (idx >= 0) {
    const prev = entries[idx];
    const updated: CatalogEntry = {
      ...prev,
      ean: cleanEan || prev.ean,
      name: cleanName,
      brand: payload.brand?.trim() || prev.brand,
      quantityLabel: payload.quantityLabel?.trim() || prev.quantityLabel,
      category: payload.category || prev.category,
      packaging: pkg || prev.packaging,
      store: payload.store?.trim() ?? prev.store,
      defaultShelfLifeDays: Math.max(1, Math.min(1825, Number(payload.defaultShelfLifeDays || prev.defaultShelfLifeDays || 14))),
      imageUrl: payload.imageUrl !== undefined ? payload.imageUrl : prev.imageUrl,
      imageSource: payload.imageUrl ? payload.imageSource || 'manual' : prev.imageSource,
      verified: payload.verified ?? true,
      useCount: prev.useCount + 1,
      iconKey,
      updatedAt: now,
    };
    const next = [updated, ...entries.filter((_, i) => i !== idx)];
    saveLocalCatalog(next);
    return updated;
  }

  const created: CatalogEntry = {
    id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ean: cleanEan,
    name: cleanName,
    brand: payload.brand?.trim() || '',
    quantityLabel: payload.quantityLabel?.trim() || '',
    category: payload.category || 'Trocken & Konserven',
    packaging: pkg,
    store: payload.store?.trim() || '',
    defaultShelfLifeDays: Math.max(1, Math.min(1825, Number(payload.defaultShelfLifeDays || 14))),
    imageUrl: payload.imageUrl || undefined,
    imageSource: payload.imageSource || 'manual',
    verified: payload.verified ?? true,
    useCount: 1,
    iconKey,
    createdAt: now,
    updatedAt: now,
  };
  saveLocalCatalog([created, ...entries]);
  return created;
}

export function deleteLocalCatalogEntry(entryId: string): void {
  saveLocalCatalog(loadLocalCatalog().filter((e) => e.id !== entryId));
}

export function findLocalCatalogMatch(name: string, ean?: string): CatalogEntry | null {
  const entries = loadLocalCatalog();
  const cleanEan = normalizeEan(ean);
  if (cleanEan) {
    const byEan = entries.find((e) => e.ean === cleanEan);
    if (byEan) return byEan;
  }
  const low = name.trim().toLowerCase();
  if (!low) return null;
  return entries.find((e) => e.name.trim().toLowerCase() === low) ?? null;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Datei konnte nicht gelesen werden.'));
      }
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

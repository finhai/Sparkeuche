import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { DEFAULT_STORES, INVENTORY_CATEGORIES } from '../lib/domain';
import { isRealMobilePhoneDevice } from '../lib/deviceCapabilities';
import { recognizeProductFromPhoto, type ProductPhotoCandidate } from '../lib/productPhotoRecognizer';
import type {
  BarcodeLookupResult,
  InventoryCategory,
  InventoryItem,
  ShoppingPriority,
  WeeklyOffer,
} from '../lib/types';

interface ProductPhotoShoppingModalProps {
  open: boolean;
  /** Camera capture button is enabled exclusively on real mobile phones. */
  allowCamera?: boolean;
  storeOptions?: string[];
  inventory?: InventoryItem[];
  offers?: WeeklyOffer[];
  onLookupBarcode?: (ean: string) => Promise<BarcodeLookupResult>;
  onAddToShoppingList: (
    item: string,
    store: string,
    extra?: {
      category?: InventoryCategory;
      priority?: ShoppingPriority;
      note?: string;
      offerPrice?: number;
    }
  ) => void;
  onClose: () => void;
}

const QUICK_HOUSEHOLD_SAMPLES: Array<{ name: string; category: InventoryCategory }> = [
  { name: 'Küchenrolle', category: 'Haushalt & Drogerie' },
  { name: 'Spülmaschinentabs', category: 'Haushalt & Drogerie' },
  { name: 'Toilettenpapier', category: 'Haushalt & Drogerie' },
  { name: 'Spülmittel', category: 'Haushalt & Drogerie' },
  { name: 'Milch', category: 'Kühlung (Milch/Fleisch/Tofu)' },
  { name: 'Kaffee', category: 'Getränke' },
];

export const ProductPhotoShoppingModal: React.FC<ProductPhotoShoppingModalProps> = ({
  open,
  allowCamera = isRealMobilePhoneDevice(),
  storeOptions = DEFAULT_STORES,
  inventory = [],
  offers = [],
  onLookupBarcode,
  onAddToShoppingList,
  onClose,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [candidate, setCandidate] = useState<ProductPhotoCandidate | null>(null);
  const [itemName, setItemName] = useState('');
  const [store, setStore] = useState(storeOptions[0] ?? 'Beliebig');
  const [category, setCategory] = useState<InventoryCategory>('Haushalt & Drogerie');
  const [urgent, setUrgent] = useState(true);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!open) {
      setBusy(false);
      setStatusMsg('');
      setCandidate(null);
      setItemName('');
      setUrgent(true);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
    }
  }, [open]);

  if (!open) return null;

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setStatusMsg('Erkenne Produkt …');
    try {
      const res = await recognizeProductFromPhoto(file, {
        inventory,
        offers,
        onLookupBarcode,
        onStatus: setStatusMsg,
      });
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return res.previewUrl;
      });
      setCandidate(res.candidate);
      setItemName(
        res.candidate.name === 'Produkt (bitte ergänzen)' ? '' : res.candidate.name
      );
      setCategory(res.candidate.category);
      if (res.candidate.suggestedStore) {
        setStore(res.candidate.suggestedStore);
      }
      setStatusMsg('');
    } catch {
      setStatusMsg('Foto konnte nicht ausgewertet werden — bitte Artikelname kurz eintippen.');
    } finally {
      setBusy(false);
    }
  }

  function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    const clean = itemName.trim();
    if (!clean) return;
    onAddToShoppingList(clean, store || 'Beliebig', {
      category,
      priority: urgent ? 'hoch' : 'normal',
      note: candidate?.matchedSource === 'barcode'
        ? `Produktfoto (EAN ${candidate.ean})`
        : 'Produktfoto-Erkennung',
      offerPrice: candidate?.offerPrice,
    });
    onClose();
  }

  const sourceBadge =
    candidate?.matchedSource === 'barcode'
      ? 'Barcode erkannt ✓'
      : candidate?.matchedSource === 'lexicon'
        ? 'Packung erkannt ✓'
        : candidate?.matchedSource === 'inventory'
          ? 'Aus deinem Vorrat erkannt ✓'
          : candidate?.matchedSource === 'offer'
            ? 'Aktuelles Angebot erkannt'
            : 'Bitte prüfen / anpassen';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Produkt per Foto auf die Einkaufsliste setzen"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 p-4 space-y-3.5 shadow-2xl max-h-[90svh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-medium text-[#F5EFF3] inline-flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#DE6B9C]" />
              Leeres Produkt fotografieren
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5">
              z. B. letzte Küchenrolle oder leere Spülmaschinentabs-Packung — lokal erkannt und direkt auf die Liste.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="min-w-[36px] min-h-[36px] rounded-lg bg-[#241B28] text-[#CFC1CB] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {allowCamera && (
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected(f);
            }}
          />
        )}
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void handleFileSelected(f);
          }}
        />

        {allowCamera ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[46px] px-3 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" />
              Foto aufnehmen
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => galleryInputRef.current?.click()}
              className="min-h-[46px] px-3 rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
            >
              <ImagePlus className="w-4 h-4 text-[#DE6B9C]" />
              Bild wählen
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => galleryInputRef.current?.click()}
              className="w-full min-h-[46px] px-3 rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
            >
              <ImagePlus className="w-4 h-4 text-[#DE6B9C]" />
              Produktbild vom PC wählen
            </button>
            <p className="text-[11px] text-[#A896A3] text-center">
              Live-Kamera ist nur auf dem Handy aktiv.
            </p>
          </div>
        )}

        {busy && (
          <div className="rounded-xl bg-[#241B28] border border-[#C94B82]/40 px-3 py-2.5 flex items-center gap-2 text-xs text-[#F5EFF3]">
            <Loader2 className="w-4 h-4 animate-spin text-[#DE6B9C]" />
            <span>{statusMsg || 'Analysiere Produktfoto …'}</span>
          </div>
        )}

        {!busy && statusMsg && (
          <p className="text-xs text-[#E4B45C]">{statusMsg}</p>
        )}

        {previewUrl && (
          <div className="rounded-xl bg-[#161119] border border-[#F5EFF3]/10 p-2.5 flex items-center gap-3">
            <img
              src={previewUrl}
              alt="Aufgenommenes Produkt"
              className="w-16 h-16 rounded-lg object-cover border border-[#F5EFF3]/10 shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-0.5 text-xs">
              {candidate && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                    candidate.confidence === 'high' ? 'text-[#6EC494]' : 'text-[#E4B45C]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  {sourceBadge}
                </span>
              )}
              {candidate?.rawSnippet && (
                <p className="text-[11px] text-[#A896A3] truncate">
                  Erkannt: „{candidate.rawSnippet}“
                </p>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleConfirm} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="photo-shop-name" className="text-[11px] font-medium text-[#CFC1CB]">
              Artikel für Einkaufsliste
            </label>
            <input
              id="photo-shop-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="z. B. Küchenrolle, Spülmaschinentabs …"
              className="w-full min-h-[42px] rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
            <div className="flex flex-wrap gap-1 pt-1">
              {QUICK_HOUSEHOLD_SAMPLES.map((sample) => (
                <button
                  key={sample.name}
                  type="button"
                  onClick={() => {
                    setItemName(sample.name);
                    setCategory(sample.category);
                  }}
                  className="px-2 py-1 rounded-md bg-[#241B28] border border-[#F5EFF3]/10 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  {sample.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="photo-shop-store" className="text-[11px] font-medium text-[#CFC1CB] block mb-1">
                Markt
              </label>
              <select
                id="photo-shop-store"
                value={store}
                onChange={(e) => setStore(e.target.value)}
                className="w-full min-h-[38px] rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
              >
                {storeOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="Beliebig">Beliebig</option>
              </select>
            </div>
            <div>
              <label htmlFor="photo-shop-cat" className="text-[11px] font-medium text-[#CFC1CB] block mb-1">
                Kategorie
              </label>
              <select
                id="photo-shop-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as InventoryCategory)}
                className="w-full min-h-[38px] rounded-xl bg-[#241B28] border border-[#F5EFF3]/15 px-2.5 text-xs text-[#F5EFF3]"
              >
                {INVENTORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#CFC1CB]">
            <input
              type="checkbox"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              className="accent-[#E4B45C]"
            />
            <span>Als „Dringend“ markieren (leer / nachkaufen)</span>
          </label>

          <button
            type="submit"
            disabled={!itemName.trim() || busy}
            className="w-full min-h-[44px] rounded-xl bg-[#6EC494] hover:bg-[#5eb685] disabled:opacity-50 text-xs font-bold text-[#140F17] inline-flex items-center justify-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            Auf Einkaufsliste setzen
          </button>
        </form>
      </div>
    </div>
  );
};

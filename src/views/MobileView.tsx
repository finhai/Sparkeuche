import React, { useMemo, useState } from 'react';
import { Camera, CheckCircle2, ShoppingCart, Utensils } from 'lucide-react';
import { ProductGlyph } from '../components/ProductGlyph';
import { DEFAULT_STORES, formatEur, resolveIngredientIconKey, storeMatches } from '../lib/domain';
import { SAMPLE_SCANS } from '../lib/seedData';
import type { PlannedRecipe, ShoppingItem, StagedScanEntry } from '../lib/types';

interface MobileViewProps {
  inboxCount: number;
  shoppingList: ShoppingItem[];
  activePlanned: PlannedRecipe | null;
  checkedSteps: Record<string, boolean>;
  onStageScan: (entry: StagedScanEntry, taskLabel: string) => void;
  onToggleShopping: (id: string) => void;
  onToggleStep: (key: string) => void;
  onMarkCooked: (planned: PlannedRecipe) => void;
  selectedStores?: string[];
  serverMode?: boolean;
  onUploadScanFiles?: (scanType: 'receipt' | 'product' | 'flyer', files: File[], store?: string) => Promise<void>;
}

export const MobileView: React.FC<MobileViewProps> = ({
  inboxCount,
  shoppingList,
  activePlanned,
  checkedSteps,
  onStageScan,
  onToggleShopping,
  onToggleStep,
  onMarkCooked,
  selectedStores,
  serverMode = false,
  onUploadScanFiles,
}) => {
  const storeOptions = useMemo(
    () => (selectedStores && selectedStores.length > 0 ? selectedStores : DEFAULT_STORES),
    [selectedStores]
  );
  const [section, setSection] = useState<'scan' | 'shop' | 'cook'>('scan');
  const [scanType, setScanType] = useState<'receipt' | 'product' | 'flyer'>('receipt');
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, ShoppingItem[]>();
    for (const it of shoppingList) {
      const list = map.get(it.store || 'Beliebig') ?? [];
      list.push(it);
      map.set(it.store || 'Beliebig', list);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = storeOptions.findIndex((s) => storeMatches(a[0], s));
      const ib = storeOptions.findIndex((s) => storeMatches(b[0], s));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a[0].localeCompare(b[0], 'de');
    });
  }, [shoppingList, storeOptions]);

  const openShopping = shoppingList.filter((i) => !i.checked).length;

  function triggerScan(fileName?: string, preview?: string) {
    const entry = SAMPLE_SCANS[scanType]();
    if (fileName) entry.sourceLabel = fileName;
    if (preview) entry.previewDataUrl = preview;
    const label =
      scanType === 'receipt'
        ? 'Kassenbon-Scan'
        : scanType === 'product'
          ? 'Produktfoto-Scan'
          : 'Prospekt-Scan';
    onStageScan(entry, label);
    setNotice(`Gespeichert — ${inboxCount + 1} Eintrag/Einträge warten in der Inbox.`);
  }

  return (
    <div className="max-w-md mx-auto space-y-4">
      <nav
        aria-label="Handy-Modus Bereiche"
        className="grid grid-cols-3 gap-1 rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-1"
      >
        <button
          type="button"
          onClick={() => setSection('scan')}
          aria-pressed={section === 'scan'}
          className={`h-11 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
            section === 'scan' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
          }`}
        >
          <Camera className="w-4 h-4" />
          Scannen
        </button>
        <button
          type="button"
          onClick={() => setSection('shop')}
          aria-pressed={section === 'shop'}
          className={`h-11 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
            section === 'shop' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          Einkauf ({openShopping})
        </button>
        <button
          type="button"
          onClick={() => setSection('cook')}
          aria-pressed={section === 'cook'}
          className={`h-11 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
            section === 'cook' ? 'bg-[#6D214F] text-[#F5EFF3]' : 'text-[#CFC1CB]'
          }`}
        >
          <Utensils className="w-4 h-4" />
          Kochen
        </button>
      </nav>

      {notice && (
        <p role="status" className="text-xs text-[#6EC494] px-1">
          {notice}
        </p>
      )}

      {section === 'scan' && (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-4">
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['receipt', 'Kassenbon'],
                ['product', 'Produkte'],
                ['flyer', 'Prospekt'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScanType(k)}
                aria-pressed={scanType === k}
                className={`h-10 rounded-lg border text-xs font-medium ${
                  scanType === k
                    ? 'border-[#C94B82] bg-[#6D214F]/35 text-[#F5EFF3]'
                    : 'border-[#F5EFF3]/10 bg-[#241B28] text-[#CFC1CB]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className={`w-full h-12 rounded-xl bg-[#C94B82] hover:bg-[#d65a90] text-sm font-semibold text-[#F5EFF3] flex items-center justify-center gap-2 cursor-pointer ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
            <Camera className="w-4 h-4" />
            {uploading ? 'Wird lokal ausgewertet …' : 'Rückkamera öffnen'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              disabled={uploading}
              className="sr-only"
              onChange={async (e) => {
                const list = e.target.files;
                if (!list || list.length === 0) return;
                const picked = Array.from(list);
                e.currentTarget.value = '';
                if (onUploadScanFiles) {
                  setUploading(true);
                  setNotice('Upload läuft — lokale Auswertung gestartet …');
                  try {
                    await onUploadScanFiles(scanType, picked, storeOptions[0] ?? DEFAULT_STORES[0]);
                    setNotice('Gespeichert — Eintrag wartet in der Inbox.');
                  } catch (err) {
                    setNotice(err instanceof Error ? err.message : 'Scan fehlgeschlagen.');
                  } finally {
                    setUploading(false);
                  }
                  return;
                }
                const f = picked[0];
                const reader = new FileReader();
                reader.onload = () =>
                  triggerScan(f.name, typeof reader.result === 'string' ? reader.result : undefined);
                reader.readAsDataURL(f);
              }}
            />
          </label>

          {!serverMode && (
            <button
              type="button"
              onClick={() => triggerScan()}
              className="w-full h-11 rounded-xl bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#F5EFF3]"
            >
              Beispiel-Scan in Inbox legen
            </button>
          )}

          <p className="text-xs text-[#A896A3]">
            Aktuell in der gemeinsamen Inbox: <span className="text-[#F5EFF3]">{inboxCount}</span>. Für lange Bons einfach mehrere leicht überlappende Aufnahmen wählen.
          </p>
        </div>
      )}

      {section === 'shop' && (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-4">
          {grouped.length === 0 ? (
            <p className="text-sm text-[#CFC1CB] text-center py-6">Einkaufsliste ist leer.</p>
          ) : (
            grouped.map(([store, rows]) => (
              <div key={store} className="space-y-2">
                <h2 className="text-xs font-semibold text-[#DE6B9C]">{store}</h2>
                <ul className="divide-y divide-[#F5EFF3]/[0.07]">
                  {rows.map((row) => (
                    <li key={row.id} className="py-2.5">
                      <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={row.checked}
                            onChange={() => onToggleShopping(row.id)}
                            className="w-5 h-5 accent-[#C94B82] shrink-0"
                          />
                          <ProductGlyph
                            iconKey={row.iconKey || resolveIngredientIconKey(row.item)}
                            customImageDataUrl={row.imageUrl}
                            label={row.item}
                            size="xs"
                            zoomable
                          />
                          <span className={`truncate ${row.checked ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}`}>
                            {row.item}
                          </span>
                        </span>
                        {row.offerPrice !== undefined && row.offerPrice > 0 && (
                          <span className="text-xs tabular-nums text-[#A896A3] shrink-0">
                            {formatEur(row.offerPrice)}
                          </span>
                        )}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'cook' && (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4 space-y-4">
          {!activePlanned ? (
            <p className="text-sm text-[#CFC1CB] text-center py-6">
              Kein aktives Rezept geplant.
            </p>
          ) : (
            <>
              <div>
                <h2 className="font-serif text-xl text-[#F5EFF3]">{activePlanned.recipe.title}</h2>
                <p className="text-xs text-[#A896A3] mt-0.5">
                  {activePlanned.recipe.prepTime} · {activePlanned.recipe.servings} Portionen
                </p>
              </div>
              <ol className="space-y-3">
                {activePlanned.recipe.steps.map((step, idx) => {
                  const key = `${activePlanned.id}-${idx}`;
                  const done = Boolean(checkedSteps[key]);
                  return (
                    <li key={key}>
                      <label className="flex items-start gap-3 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => onToggleStep(key)}
                          className="mt-1 w-4 h-4 accent-[#C94B82] shrink-0"
                        />
                        <span className={done ? 'line-through text-[#A896A3]' : 'text-[#F5EFF3]'}>
                          {idx + 1}. {step}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ol>
              <button
                type="button"
                onClick={() => {
                  onMarkCooked(activePlanned);
                  setNotice(`„${activePlanned.recipe.title}“ abgehakt und Vorrat aktualisiert.`);
                }}
                className="w-full h-11 rounded-xl bg-[#C94B82] text-sm font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                Als gekocht markieren
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

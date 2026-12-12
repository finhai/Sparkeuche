import React, { useState } from 'react';
import { Camera, Check, Trash2, Upload } from 'lucide-react';
import { ProductGlyph } from '../components/ProductGlyph';
import {
  DEFAULT_STORES,
  detectContainerKind,
  formatEur,
  getPackagingLabel,
  resolveIngredientIconKey,
} from '../lib/domain';
import { SAMPLE_SCANS } from '../lib/seedData';
import type { StagedScanEntry } from '../lib/types';

interface InboxTabProps {
  entries: StagedScanEntry[];
  onStageScan: (entry: StagedScanEntry, taskLabel: string) => void;
  onCommitScan: (entry: StagedScanEntry) => void;
  onDiscardScan: (id: string) => void;
  visionModel: string;
  selectedStores?: string[];
  serverMode?: boolean;
  onUploadScanFiles?: (scanType: 'receipt' | 'product' | 'flyer', files: File[], store: string) => Promise<void>;
}

export const InboxTab: React.FC<InboxTabProps> = ({
  entries,
  onStageScan,
  onCommitScan,
  onDiscardScan,
  visionModel,
  selectedStores,
  serverMode = false,
  onUploadScanFiles,
}) => {
  const storeOptions = selectedStores && selectedStores.length > 0 ? selectedStores : DEFAULT_STORES;
  const [scanType, setScanType] = useState<'receipt' | 'product' | 'flyer'>('receipt');
  const [store, setStore] = useState<string>(storeOptions[0]);
  const effectiveStore = storeOptions.includes(store) ? store : storeOptions[0];
  const [feedback, setFeedback] = useState('');
  const [uploading, setUploading] = useState(false);

  const typeLabel =
    scanType === 'receipt'
      ? 'Kassenbon-Scan'
      : scanType === 'product'
        ? 'Produktfoto-Scan'
        : 'Prospekt-Scan';

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (onUploadScanFiles) {
      setUploading(true);
      setFeedback(`${typeLabel} wird lokal mit ${visionModel} ausgewertet …`);
      try {
        await onUploadScanFiles(scanType, Array.from(files), effectiveStore);
        setFeedback(`${typeLabel} abgeschlossen — bitte unten prüfen und übernehmen.`);
      } catch (err) {
        setFeedback(err instanceof Error ? err.message : 'Scan fehlgeschlagen.');
      } finally {
        setUploading(false);
      }
      return;
    }
    const file = files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const sample = SAMPLE_SCANS[scanType]();
      const entry: StagedScanEntry = {
        ...sample,
        sourceLabel:
          scanType === 'flyer'
            ? `Prospekt ${effectiveStore} · ${file.name}`
            : `${file.name}${files.length > 1 ? ` (+${files.length - 1} weitere)` : ''}`,
        previewDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
      };
      onStageScan(entry, typeLabel);
      setFeedback(`„${entry.sourceLabel}“ wurde in die Scan-Inbox eingereiht.`);
    };
    reader.readAsDataURL(file);
  }

  function handleSampleScan() {
    const sample = SAMPLE_SCANS[scanType]();
    if (scanType === 'flyer') {
      sample.sourceLabel = `Prospekt ${effectiveStore} (Beispiel KW 50)`;
      sample.offers = sample.offers.map((o) => ({ ...o, store: effectiveStore }));
    }
    onStageScan(sample, typeLabel);
    setFeedback(`Beispiel-Scan „${sample.sourceLabel}“ über die FIFO-Warteschlange hinzugefügt.`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
          Inbox &amp; Scan
        </h1>
        <p className="mt-1 text-sm text-[#CFC1CB]">
          Kassenbons (auch mehrere überlappende Aufnahmen), Produktfotos mit Bounding-Box-Zuschnitt und Prospektseiten prüfen, bevor sie in Vorrat oder Budget landen.
        </p>
      </div>

      {/* Upload Panel */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center rounded-lg bg-[#140F17] p-1 border border-[#F5EFF3]/10"
            role="group"
            aria-label="Scan-Art wählen"
          >
            {(
              [
                ['receipt', 'Kassenbon'],
                ['product', 'Produktfoto'],
                ['flyer', 'Prospekt'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setScanType(key)}
                aria-pressed={scanType === key}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  scanType === key
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {scanType === 'flyer' && (
            <div className="flex items-center gap-2">
              <label htmlFor="flyer-store" className="text-xs text-[#CFC1CB]">
                Markt
              </label>
              <select
                id="flyer-store"
                value={effectiveStore}
                onChange={(e) => setStore(e.target.value)}
                className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
              >
                {storeOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-dashed border-[#C94B82]/40 bg-[#161119] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Camera className="w-5 h-5 text-[#DE6B9C] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium text-[#F5EFF3]">
                {typeLabel} aufnehmen oder Datei wählen
              </p>
              <p className="text-xs text-[#A896A3] mt-0.5">
                PNG, JPG, WEBP oder HEIC · Zielmodell auf dem Heimserver: {visionModel}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] cursor-pointer ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
              <Upload className="w-4 h-4" />
              {uploading ? 'Analysiere …' : 'Fotos wählen'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                disabled={uploading}
                className="sr-only"
                onChange={(e) => {
                  void handleFileUpload(e.target.files);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            {!serverMode && (
              <button
                type="button"
                onClick={handleSampleScan}
                className="h-10 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
              >
                Beispiel-Scan einreihen
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <p className="text-xs text-[#6EC494]" role="status">
            {feedback}
          </p>
        )}
      </section>

      {/* Staged Inbox */}
      <section className="space-y-3" aria-label="Offene Einträge in der Scan-Inbox">
        <h2 className="text-sm font-semibold text-[#F5EFF3]">
          Offen zur Prüfung ({entries.length})
        </h2>

        {entries.length === 0 ? (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
            Die Scan-Inbox ist leer. Alle erkannten Einkäufe wurden bereits übernommen.
          </div>
        ) : (
          entries.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/12 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#F5EFF3]">{entry.sourceLabel}</h3>
                  <p className="text-xs text-[#A896A3] mt-0.5 tabular-nums">
                    {entry.scanType === 'receipt'
                      ? 'Kassenbon'
                      : entry.scanType === 'product'
                        ? 'Produktfoto'
                        : 'Prospekt'}
                    {' · '}
                    {entry.createdAt}
                    {entry.scanType === 'receipt' && (
                      <>
                        {' · '}
                        Kochen {formatEur(entry.cookingTotalEur)} · Snacks {formatEur(entry.snacksTotalEur)}
                        {entry.otherFoodTotalEur > 0 && ` · Sonstiges ${formatEur(entry.otherFoodTotalEur)}`}
                      </>
                    )}
                  </p>
                  {entry.excludedNote && (
                    <p className="text-xs text-[#E4B45C] mt-1">{entry.excludedNote}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onCommitScan(entry);
                      setFeedback(`„${entry.sourceLabel}“ wurde erfolgreich übernommen.`);
                    }}
                    className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    In {entry.scanType === 'flyer' ? 'Angebote' : 'Vorrat & Budget'} übernehmen
                  </button>
                  <button
                    type="button"
                    onClick={() => onDiscardScan(entry.id)}
                    aria-label={`${entry.sourceLabel} verwerfen`}
                    className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#E66A6A]/50 text-xs text-[#CFC1CB] hover:text-[#E66A6A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Verwerfen
                  </button>
                </div>
              </div>

              {entry.previewDataUrl && (
                <img
                  src={entry.previewDataUrl}
                  alt={`Vorschau ${entry.sourceLabel}`}
                  referrerPolicy="no-referrer"
                  className="max-h-40 rounded-lg border border-[#F5EFF3]/10 object-contain bg-[#140F17] p-1"
                />
              )}

              {entry.scanType === 'flyer' ? (
                <ul className="divide-y divide-[#F5EFF3]/[0.06] text-sm">
                  {entry.offers.map((off, idx) => {
                    const pkgLabel = getPackagingLabel(detectContainerKind(`${off.product} ${off.unit}`, true));
                    return (
                      <li key={idx} className="py-2 flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProductGlyph
                            iconKey={off.iconKey || resolveIngredientIconKey(off.product)}
                            customImageDataUrl={off.imageUrl}
                            label={off.product}
                            amount={off.unit}
                            size="xs"
                            zoomable
                          />
                          <span className="text-[#F5EFF3] truncate">
                            {off.product}{' '}
                            <span className="text-xs text-[#A896A3]">
                              {off.unit ? `· ${off.unit}` : ''}
                              {pkgLabel ? ` · ${pkgLabel}` : ''}
                            </span>
                          </span>
                        </div>
                        <span className="tabular-nums font-medium text-[#DE6B9C] shrink-0">
                          {formatEur(off.price)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <ul className="divide-y divide-[#F5EFF3]/[0.06] text-sm">
                  {entry.items.map((it, idx) => {
                    const pkgLabel = getPackagingLabel(detectContainerKind(`${it.name} ${it.amount}`, true));
                    return (
                      <li key={idx} className="py-2 flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProductGlyph
                            iconKey={resolveIngredientIconKey(it.name)}
                            label={it.name}
                            amount={it.amount}
                            size="xs"
                            zoomable
                          />
                          <div className="min-w-0">
                            <span className="text-[#F5EFF3] font-medium">{it.name}</span>
                            <span className="text-xs text-[#A896A3]">
                              {' · '}
                              {it.quantity} × {it.amount} · {it.category}
                              {pkgLabel ? ` · ${pkgLabel}` : ''}
                              {it.isOpened ? ' · angebrochen erkannt' : ''}
                            </span>
                          </div>
                        </div>
                        {it.priceEur > 0 && (
                          <span className="text-xs tabular-nums text-[#CFC1CB] shrink-0">
                            {formatEur(it.priceEur)}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>
          ))
        )}
      </section>
    </div>
  );
};

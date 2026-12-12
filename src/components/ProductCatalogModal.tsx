import React, { useCallback, useEffect, useState } from 'react';
import { BookMarked, Camera, Plus, ScanBarcode, Search, Trash2, X } from 'lucide-react';
import { formatPhotoSourceLabel } from '../lib/localCatalog';
import type { CatalogEntry } from '../lib/types';
import { ProductGlyph } from './ProductGlyph';

interface ProductCatalogModalProps {
  open: boolean;
  onClose: () => void;
  onListCatalog: (query: string) => Promise<CatalogEntry[]>;
  onUploadCatalogPhoto: (entryId: string, file: File) => Promise<CatalogEntry>;
  onDeleteCatalogEntry: (entryId: string) => Promise<void>;
  onOpenBarcodeAdd?: () => void;
  onAddEntryToInventory: (entry: CatalogEntry) => void;
}

export const ProductCatalogModal: React.FC<ProductCatalogModalProps> = ({
  open,
  onClose,
  onListCatalog,
  onUploadCatalogPhoto,
  onDeleteCatalogEntry,
  onOpenBarcodeAdd,
  onAddEntryToInventory,
}) => {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);

  const loadEntries = useCallback(
    async (q: string) => {
      setLoading(true);
      setError('');
      try {
        const list = await onListCatalog(q);
        setEntries(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Produktkatalog konnte nicht geladen werden.');
      } finally {
        setLoading(false);
      }
    },
    [onListCatalog]
  );

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void loadEntries(query);
    }, query ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [open, query, loadEntries]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  async function handleReplacePhoto(entry: CatalogEntry, file: File | undefined) {
    if (!file) return;
    setBusyId(entry.id);
    setError('');
    try {
      const updated = await onUploadCatalogPhoto(entry.id, file);
      setEntries((prev) => prev.map((it) => (it.id === entry.id ? updated : it)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Foto-Upload fehlgeschlagen.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(entry: CatalogEntry) {
    setBusyId(entry.id);
    setError('');
    try {
      await onDeleteCatalogEntry(entry.id);
      setEntries((prev) => prev.filter((it) => it.id !== entry.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eintrag konnte nicht gelöscht werden.');
    } finally {
      setBusyId(null);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-2xl bg-[#1D1620] border border-[#F5EFF3]/15 shadow-2xl overflow-hidden my-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#F5EFF3]/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookMarked className="w-5 h-5 text-[#DE6B9C] shrink-0" />
            <div className="min-w-0">
              <h2 id="catalog-modal-title" className="text-base font-semibold text-[#F5EFF3] truncate">
                Eigener Produktkatalog ({entries.length})
              </h2>
              <p className="text-xs text-[#A896A3]">
                Jedes bestätigte Foto, jeder Upload und jeder Barcode-Scan wird dauerhaft für den nächsten Einkauf gespeichert.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenBarcodeAdd && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBarcodeAdd();
                }}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                Per Barcode hinzufügen
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Produktkatalog schließen"
              className="w-8 h-8 rounded-lg border border-[#F5EFF3]/12 inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="catalog-search-input" className="sr-only">
              Produktkatalog durchsuchen
            </label>
            <input
              id="catalog-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nach Produkt, Marke, Markt oder EAN suchen …"
              className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 pl-9 pr-3 text-xs text-[#F5EFF3]"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#E66A6A]">
              {error}
            </p>
          )}

          <div className="max-h-[58vh] overflow-y-auto pr-1">
            {loading ? (
              <p className="text-xs text-[#CFC1CB] py-8 text-center">Lade Produktkatalog …</p>
            ) : entries.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-[#CFC1CB]">
                  {query ? 'Keine passenden Einträge im Katalog.' : 'Noch keine Produkte gespeichert.'}
                </p>
                <p className="text-xs text-[#A896A3]">
                  Scanne einen Barcode oder bestätige ein Produktfoto im Vorrat — es landet automatisch hier.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#F5EFF3]/[0.07] rounded-xl bg-[#17121A] border border-[#F5EFF3]/10">
                {entries.map((entry) => {
                  const isBusy = busyId === entry.id;
                  const justAdded = addedId === entry.id;
                  return (
                    <li key={entry.id} className="px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <ProductGlyph
                          iconKey={entry.iconKey}
                          customImageDataUrl={entry.imageUrl}
                          label={entry.name}
                          amount={entry.quantityLabel}
                          size="sm"
                          zoomable
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#F5EFF3] truncate">{entry.name}</p>
                          <p className="text-[11px] text-[#A896A3] truncate tabular-nums">
                            {[
                              entry.brand,
                              entry.quantityLabel,
                              entry.store,
                              entry.category,
                              entry.ean ? `EAN ${entry.ean}` : '',
                              formatPhotoSourceLabel(entry.imageSource),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onAddEntryToInventory(entry);
                            setAddedId(entry.id);
                            window.setTimeout(() => {
                              setAddedId((cur) => (cur === entry.id ? null : cur));
                            }, 1600);
                          }}
                          className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#6EC494]/50 text-[11px] font-medium text-[#F5EFF3]"
                          title="Direkt einmal in den Vorrat legen"
                        >
                          <Plus className="w-3 h-3 text-[#6EC494]" />
                          {justAdded ? 'Hinzugefügt' : 'In Vorrat'}
                        </button>
                        <label
                          className={`h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-[11px] font-medium text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer ${
                            isBusy ? 'opacity-50 pointer-events-none' : ''
                          }`}
                          title="Neues Foto aus Datei wählen"
                        >
                          <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
                          Datei
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isBusy}
                            className="sr-only"
                            onChange={(e) => {
                              void handleReplacePhoto(entry, e.target.files?.[0]);
                              e.currentTarget.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(entry)}
                          aria-label={`${entry.name} aus dem Katalog entfernen`}
                          title="Aus Katalog entfernen"
                          className="w-8 h-8 rounded-lg border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#E66A6A] disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

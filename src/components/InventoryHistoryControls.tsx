import React, { useEffect, useRef, useState } from 'react';
import { Check, History, Redo2, RotateCcw, Trash2, Undo2, X } from 'lucide-react';
import {
  formatHistoryRelativeTime,
  type InventoryHistoryEntry,
  type InventoryHistoryKind,
  type InventoryHistoryState,
} from '../lib/inventoryHistory';

interface InventoryHistoryControlsProps {
  history: InventoryHistoryState;
  onUndo: () => void;
  onRedo: () => void;
  onJumpToPast?: (pastIndex: number) => void;
  onJumpToFuture?: (futureIndex: number) => void;
  onClearHistory?: () => void;
  compact?: boolean;
  align?: 'left' | 'right';
}

function kindDotClass(kind: InventoryHistoryKind): string {
  switch (kind) {
    case 'delete':
      return 'bg-[#E66A6A]';
    case 'add':
    case 'restore':
      return 'bg-[#6EC494]';
    case 'consume':
      return 'bg-[#E4B45C]';
    case 'bulk':
      return 'bg-[#C94B82]';
    default:
      return 'bg-[#DE6B9C]';
  }
}

function kindLabel(kind: InventoryHistoryKind): string {
  switch (kind) {
    case 'delete':
      return 'Gelöscht';
    case 'add':
      return 'Neu';
    case 'consume':
      return 'Entnommen';
    case 'bulk':
      return 'Mehrfach';
    case 'restore':
      return 'Wiederherg.';
    default:
      return 'Geändert';
  }
}

export const InventoryHistoryControls: React.FC<InventoryHistoryControlsProps> = ({
  history,
  onUndo,
  onRedo,
  onJumpToPast,
  onJumpToFuture,
  onClearHistory,
  compact = false,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const totalCount = history.past.length + history.future.length;
  const nextUndoEntry: InventoryHistoryEntry | null = canUndo ? history.past[history.past.length - 1] : null;
  const nextRedoEntry: InventoryHistoryEntry | null = canRedo ? history.future[0] : null;

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const btnSizeClass = compact ? 'h-9 px-2.5 text-xs' : 'h-9 px-3 text-xs';
  const reversedPast = history.past
    .map((entry, idx) => ({ entry, idx }))
    .reverse();

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <div
        className="inline-flex items-center rounded-lg bg-[#1D1620] border border-[#F5EFF3]/12 overflow-hidden"
        role="group"
        aria-label="Vorrats-Verlauf steuern"
      >
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={
            nextUndoEntry
              ? `Rückgängig (Strg+Z): ${nextUndoEntry.label}`
              : 'Keine Änderung zum Rückgängigmachen'
          }
          aria-label={
            nextUndoEntry
              ? `Rückgängig: ${nextUndoEntry.label} (${history.past.length} Schritte)`
              : 'Rückgängig'
          }
          className={`${btnSizeClass} inline-flex items-center gap-1.5 font-medium transition-colors ${
            canUndo
              ? 'text-[#F5EFF3] hover:bg-[#241B28]'
              : 'text-[#7F6E7B] opacity-55 cursor-not-allowed'
          }`}
        >
          <Undo2 className={`w-3.5 h-3.5 shrink-0 ${canUndo ? 'text-[#DE6B9C]' : ''}`} />
          {!compact && <span>Rückgängig</span>}
          {canUndo && (
            <span className="tabular-nums text-[10px] px-1 py-0.5 rounded bg-[#6D214F]/55 text-[#F5EFF3] leading-none">
              {history.past.length}
            </span>
          )}
        </button>

        <span className="w-px h-5 bg-[#F5EFF3]/10" aria-hidden="true" />

        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title={
            nextRedoEntry
              ? `Wiederholen (Strg+Y): ${nextRedoEntry.label}`
              : 'Keine Änderung zum Wiederholen'
          }
          aria-label={
            nextRedoEntry
              ? `Wiederholen: ${nextRedoEntry.label} (${history.future.length} Schritte)`
              : 'Wiederholen'
          }
          className={`${btnSizeClass} inline-flex items-center gap-1.5 font-medium transition-colors ${
            canRedo
              ? 'text-[#F5EFF3] hover:bg-[#241B28]'
              : 'text-[#7F6E7B] opacity-55 cursor-not-allowed'
          }`}
        >
          <Redo2 className={`w-3.5 h-3.5 shrink-0 ${canRedo ? 'text-[#6EC494]' : ''}`} />
          {!compact && <span className="hidden xl:inline">Wiederholen</span>}
          {canRedo && (
            <span className="tabular-nums text-[10px] px-1 py-0.5 rounded bg-[#6EC494]/20 text-[#6EC494] leading-none">
              {history.future.length}
            </span>
          )}
        </button>

        <span className="w-px h-5 bg-[#F5EFF3]/10" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`Änderungsverlauf öffnen (${totalCount} Einträge)`}
          title="Vorrats-Verlauf anzeigen & zu jedem Schritt springen"
          className={`h-9 ${compact ? 'px-2' : 'px-2.5'} inline-flex items-center gap-1 text-xs font-medium transition-colors ${
            open
              ? 'bg-[#6D214F]/55 text-[#F5EFF3]'
              : totalCount > 0
                ? 'text-[#CFC1CB] hover:bg-[#241B28] hover:text-[#F5EFF3]'
                : 'text-[#7F6E7B] hover:bg-[#241B28]'
          }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Vorrats-Verlauf"
          className={`absolute top-full mt-2 z-50 w-[min(92vw,360px)] rounded-xl bg-[#1D1620] border border-[#C94B82]/40 shadow-2xl overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="px-3.5 py-2.5 bg-[#161119] border-b border-[#F5EFF3]/10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F5EFF3]">Vorrats-Verlauf</p>
              <p className="text-[11px] text-[#A896A3] tabular-nums">
                {history.past.length} rückgängig · {history.future.length} wiederholbar
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Verlauf schließen"
              className="w-7 h-7 rounded-md hover:bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#F5EFF3]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-[#F5EFF3]/[0.06]">
            {totalCount === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#A896A3]">
                Noch keine Änderungen im Verlauf. Löschen, Entnehmen oder Bearbeiten von Artikeln lässt sich hier jederzeit rückgängig machen oder wiederholen.
              </div>
            ) : (
              <>
                {history.future.length > 0 && (
                  <div className="p-1.5 space-y-1 bg-[#18121B]">
                    <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[#6EC494]">
                      Wiederholen (zurückgenommen)
                    </p>
                    {history.future
                      .map((entry, idx) => ({ entry, idx }))
                      .reverse()
                      .map(({ entry, idx }) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            if (onJumpToFuture) {
                              onJumpToFuture(idx);
                            } else {
                              onRedo();
                            }
                            setOpen(false);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#241B28] flex items-start gap-2 transition-colors"
                        >
                          <Redo2 className="w-3.5 h-3.5 text-[#6EC494] shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[#CFC1CB] truncate">{entry.label}</p>
                            <p className="text-[10px] text-[#A896A3] tabular-nums">
                              Bis hier wiederholen ({idx + 1} {idx === 0 ? 'Schritt' : 'Schritte'}) ·{' '}
                              {formatHistoryRelativeTime(entry.timestamp)}
                            </p>
                          </div>
                        </button>
                      ))}
                  </div>
                )}

                <div className="px-3.5 py-1.5 bg-[#241B28]/60 flex items-center gap-2 text-[11px] font-medium text-[#F5EFF3]">
                  <Check className="w-3 h-3 text-[#6EC494] shrink-0" />
                  <span>Aktueller Stand</span>
                </div>

                {reversedPast.length > 0 && (
                  <div className="p-1.5 space-y-1">
                    <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[#DE6B9C]">
                      Rückgängig machen
                    </p>
                    {reversedPast.map(({ entry, idx }, revPos) => {
                      const stepsBack = revPos + 1;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            if (onJumpToPast) {
                              onJumpToPast(idx);
                            } else {
                              onUndo();
                            }
                            setOpen(false);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#241B28] flex items-start gap-2 transition-colors"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${kindDotClass(entry.kind)}`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[#F5EFF3] truncate">{entry.label}</p>
                            <p className="text-[10px] text-[#A896A3] tabular-nums">
                              {kindLabel(entry.kind)} · {formatHistoryRelativeTime(entry.timestamp)} ·{' '}
                              {stepsBack === 1 ? '1 Schritt zurück' : `${stepsBack} Schritte zurück`}
                            </p>
                          </div>
                          <RotateCcw className="w-3 h-3 text-[#A896A3] shrink-0 mt-1" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="px-3.5 py-2 bg-[#161119] border-t border-[#F5EFF3]/10 flex items-center justify-between gap-2 text-[11px] text-[#A896A3]">
            <span className="truncate">Strg+Z / Strg+Y</span>
            {onClearHistory && totalCount > 0 && (
              confirmClear ? (
                <div className="inline-flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                      setOpen(false);
                    }}
                    className="px-2 py-0.5 rounded bg-[#E66A6A]/20 border border-[#E66A6A]/45 text-[#F5B5B5] font-medium"
                  >
                    Wirklich leeren
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-1.5 py-0.5 text-[#A896A3] hover:text-[#F5EFF3]"
                  >
                    Abbruch
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 text-[#A896A3] hover:text-[#E66A6A] shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Leeren</span>
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { Check, Copy, Smartphone, Trash2 } from 'lucide-react';
import { DisplayOptionsMenu } from '../components/DisplayOptionsMenu';
import { ProductGlyph } from '../components/ProductGlyph';
import { SortControl, type SortOption } from '../components/SortControl';
import { DEFAULT_DISPLAY_PREFERENCES } from '../lib/catalogs';
import {
  detectContainerKind,
  formatEur,
  getPackagingLabel,
  resolveIngredientIconKey,
} from '../lib/domain';
import type { DisplayPreferences, SortDirection, StagedScanEntry } from '../lib/types';

type EntrySortKey = 'createdAt' | 'scanType' | 'sourceLabel' | 'count' | 'total';
type LineSortKey = 'name' | 'price' | 'category' | 'quantity' | 'shelfLife';

const ENTRY_SORT_OPTIONS: Array<SortOption<EntrySortKey>> = [
  { value: 'createdAt', label: 'Datum' },
  { value: 'scanType', label: 'Typ' },
  { value: 'sourceLabel', label: 'Quelle' },
  { value: 'count', label: 'Positionen' },
  { value: 'total', label: 'Summe' },
];

const LINE_SORT_OPTIONS: Array<SortOption<LineSortKey>> = [
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Preis' },
  { value: 'category', label: 'Kategorie' },
  { value: 'quantity', label: 'Menge' },
  { value: 'shelfLife', label: 'Haltbarkeit' },
];

const FLYER_SORT_OPTIONS: Array<SortOption<'name' | 'price' | 'category'>> = [
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Preis' },
  { value: 'category', label: 'Kategorie' },
];

function entryCount(entry: StagedScanEntry): number {
  return entry.scanType === 'flyer' ? entry.offers.length : entry.items.length;
}

function entryTotal(entry: StagedScanEntry): number {
  if (entry.scanType === 'flyer') {
    return entry.offers.reduce((sum, o) => sum + o.price, 0);
  }
  return entry.cookingTotalEur + entry.snacksTotalEur + entry.otherFoodTotalEur;
}

interface InboxTabProps {
  entries: StagedScanEntry[];
  onCommitScan: (entry: StagedScanEntry) => void;
  onDiscardScan: (id: string) => void;
  onSwitchToMobile?: () => void;
  visionModel: string;
  display?: DisplayPreferences;
  onChangeDisplay?: (next: DisplayPreferences) => void;
}

export const InboxTab: React.FC<InboxTabProps> = ({
  entries,
  onCommitScan,
  onDiscardScan,
  onSwitchToMobile,
  visionModel,
  display = DEFAULT_DISPLAY_PREFERENCES,
  onChangeDisplay,
}) => {
  const vis = display.inbox;
  const [copiedLink, setCopiedLink] = useState(false);
  const [feedback, setFeedback] = useState('');

  const [entrySort, setEntrySort] = useState<EntrySortKey>('createdAt');
  const [entrySortDir, setEntrySortDir] = useState<SortDirection>('desc');
  const [lineSort, setLineSort] = useState<LineSortKey>('name');
  const [lineSortDir, setLineSortDir] = useState<SortDirection>('asc');

  const sortedEntries = useMemo(() => {
    const factor = entrySortDir === 'asc' ? 1 : -1;
    return [...entries].sort((a, b) => {
      let cmp = 0;
      switch (entrySort) {
        case 'scanType':
          cmp = a.scanType.localeCompare(b.scanType, 'de');
          break;
        case 'sourceLabel':
          cmp = a.sourceLabel.localeCompare(b.sourceLabel, 'de');
          break;
        case 'count':
          cmp = entryCount(a) - entryCount(b);
          break;
        case 'total':
          cmp = entryTotal(a) - entryTotal(b);
          break;
        case 'createdAt':
        default:
          cmp = a.createdAt.localeCompare(b.createdAt);
          break;
      }
      return cmp * factor || b.createdAt.localeCompare(a.createdAt);
    });
  }, [entries, entrySort, entrySortDir]);

  async function handleCopyMobileLink() {
    if (typeof window === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?view=mobile`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard unavailable on plain non-focused contexts
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Inbox
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB]">
            Hier prüfst und bestätigst du Aufnahmen vom Handy, bevor sie in Vorrat, Angebote oder Budget wandern.
          </p>
        </div>
        {onChangeDisplay && (
          <DisplayOptionsMenu section="inbox" display={display} onChangeDisplay={onChangeDisplay} />
        )}
      </div>

      {/* Phone-Only Capture Guidance */}
      <section className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#6D214F]/35 border border-[#C94B82]/35 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-[#DE6B9C]" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-[#F5EFF3]">
              Fotos &amp; Scans direkt am Handy aufnehmen
            </h2>
            <p className="text-xs text-[#CFC1CB] max-w-2xl leading-relaxed">
              Die Kamera steht gezielt im Handy-Modus bereit — einfach hochkant mit einer Hand fotografieren.
              Ob <span className="text-[#F5EFF3]">Kassenbon</span>, <span className="text-[#F5EFF3]">Vorrat &amp; Kühlschrank</span>,{' '}
              <span className="text-[#F5EFF3]">Prospekt</span>, <span className="text-[#F5EFF3]">Barcode</span> oder etwas anderes:
              SparKüche erkennt den Typ automatisch (<span className="text-[#F5EFF3]">{visionModel}</span>) und legt alles hier zur Kontrolle ab.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSwitchToMobile && (
            <button
              type="button"
              onClick={onSwitchToMobile}
              className="h-9 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Handy-Modus öffnen
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyMobileLink()}
            className="h-9 px-3 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/50 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-[#6EC494]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Link kopiert' : 'Handy-Link kopieren'}
          </button>
        </div>
      </section>

      {feedback && (
        <p className="text-xs text-[#6EC494]" role="status">
          {feedback}
        </p>
      )}

      {/* Staged Inbox */}
      <section className="space-y-3" aria-label="Offene Einträge in der Scan-Inbox">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5EFF3]">
            Offen zur Prüfung ({entries.length})
          </h2>
          {entries.length > 1 && (
            <SortControl
              id="inbox-entry-sort"
              label="Scans sortieren"
              options={ENTRY_SORT_OPTIONS}
              value={entrySort}
              direction={entrySortDir}
              onChangeValue={(next) => {
                setEntrySort(next);
                setEntrySortDir(next === 'sourceLabel' || next === 'scanType' ? 'asc' : 'desc');
              }}
              onToggleDirection={() => setEntrySortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          )}
        </div>

        {sortedEntries.length === 0 ? (
          <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
            Die Inbox ist leer. Neue Fotos von Kassenbons, Vorrat oder Prospekten vom Handy erscheinen automatisch hier.
          </div>
        ) : (
          sortedEntries.map((entry) => {
            const factor = lineSortDir === 'asc' ? 1 : -1;
            const flyerSortKey = lineSort === 'price' || lineSort === 'category' ? lineSort : 'name';
            const sortedOffers =
              entry.scanType === 'flyer'
                ? [...entry.offers].sort((a, b) => {
                    let cmp = 0;
                    if (flyerSortKey === 'price') cmp = a.price - b.price;
                    else if (flyerSortKey === 'category') cmp = a.offerCategory.localeCompare(b.offerCategory, 'de');
                    else cmp = a.product.localeCompare(b.product, 'de');
                    return cmp * factor;
                  })
                : [];
            const sortedItems =
              entry.scanType !== 'flyer'
                ? [...entry.items].sort((a, b) => {
                    let cmp = 0;
                    if (lineSort === 'price') cmp = a.priceEur - b.priceEur;
                    else if (lineSort === 'category') cmp = a.category.localeCompare(b.category, 'de');
                    else if (lineSort === 'quantity') cmp = a.quantity - b.quantity;
                    else if (lineSort === 'shelfLife') cmp = a.shelfLifeDays - b.shelfLifeDays;
                    else cmp = a.name.localeCompare(b.name, 'de');
                    return cmp * factor;
                  })
                : [];

            return (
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
                      {' · '}
                      {entryCount(entry)} Positionen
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
                  <div className="flex flex-wrap items-center gap-2">
                    {entryCount(entry) > 1 && (
                      <SortControl
                        id={`inbox-lines-${entry.id}`}
                        label={`Positionen in ${entry.sourceLabel} sortieren`}
                        options={entry.scanType === 'flyer' ? FLYER_SORT_OPTIONS : LINE_SORT_OPTIONS}
                        value={entry.scanType === 'flyer' ? flyerSortKey : lineSort}
                        direction={lineSortDir}
                        onChangeValue={(next) => setLineSort(next)}
                        onToggleDirection={() => setLineSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      />
                    )}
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
                    {sortedOffers.map((off, idx) => {
                      const pkgLabel = vis.showPackaging
                        ? getPackagingLabel(detectContainerKind(`${off.product} ${off.unit}`, true))
                        : '';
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
                                {vis.showCategory ? ` · ${off.offerCategory}` : ''}
                                {pkgLabel ? ` · ${pkgLabel}` : ''}
                              </span>
                            </span>
                          </div>
                          {vis.showPrice && (
                            <span className="tabular-nums font-medium text-[#DE6B9C] shrink-0">
                              {formatEur(off.price)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <ul className="divide-y divide-[#F5EFF3]/[0.06] text-sm">
                    {sortedItems.map((it, idx) => {
                      const pkgLabel = vis.showPackaging
                        ? getPackagingLabel(detectContainerKind(`${it.name} ${it.amount}`, true))
                        : '';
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
                                {it.quantity} × {it.amount}
                                {vis.showCategory ? ` · ${it.category}` : ''}
                                {pkgLabel ? ` · ${pkgLabel}` : ''}
                                {vis.showOpenedFlag && it.isOpened ? (
                                  <span className="text-[#E4B45C]"> · angebrochen erkannt</span>
                                ) : null}
                              </span>
                            </div>
                          </div>
                          {vis.showPrice && it.priceEur > 0 && (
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
            );
          })
        )}
      </section>
    </div>
  );
};

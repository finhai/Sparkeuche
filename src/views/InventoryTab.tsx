import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, ImageDown, ImagePlus, Minus, Pencil, Plus, Search, Trash2, Unlock, X } from 'lucide-react';
import { ProductGlyph } from '../components/ProductGlyph';
import {
  FILL_LEVEL_TAGS,
  INVENTORY_CATEGORIES,
  PACKAGING_OPTIONS,
  URGENCY_STATUSES,
  applyInventoryCleanup,
  applyPackagingTagToName,
  buildPhotoCandidatesForQuery,
  computeExpiresAt,
  deductNumericAmount,
  detectContainerKind,
  detectKnownBrands,
  formatExpiryLabel,
  getPackagingLabel,
  normalizeAmountWithFillTag,
  previewInventoryCleanup,
  resolveIngredientIconKey,
  statusFromExpiry,
} from '../lib/domain';
import { REFERENCE_TODAY_ISO } from '../lib/seedData';
import type {
  ArchivedReceipt,
  InventoryCategory,
  InventoryItem,
  InventorySortKey,
  InventoryViewStyle,
  PackagingKind,
  PhotoCandidate,
  UrgencyStatus,
} from '../lib/types';

interface InventoryTabProps {
  items: InventoryItem[];
  viewStyle: InventoryViewStyle;
  receipts: ArchivedReceipt[];
  onChangeView: (view: InventoryViewStyle) => void;
  onUpdateItems: (updater: (prev: InventoryItem[]) => InventoryItem[]) => void;
  onEnrichImages?: () => Promise<string>;
  onFetchPhotoCandidates?: (itemId: string, query: string, packaging: PackagingKind) => Promise<PhotoCandidate[]>;
  onPickPhotoCandidate?: (itemId: string, imageUrl: string) => Promise<string>;
  onUploadPhoto?: (itemId: string, file: File) => Promise<string>;
}

const SORT_LABELS: Record<InventorySortKey, string> = {
  urgency: 'Dringlichkeit',
  expiry_asc: 'MHD aufsteigend',
  expiry_desc: 'MHD absteigend',
  name_asc: 'Name A → Z',
  name_desc: 'Name Z → A',
  category: 'Kategorie',
  newest: 'Neueste zuerst',
  quantity: 'Menge absteigend',
};

const URGENCY_DOT: Record<UrgencyStatus, string> = {
  'Kritisch (1-2 Tage)': 'bg-[#E66A6A]',
  'Bald (diese Woche)': 'bg-[#E4B45C]',
  'Vorrat (haltbar)': 'bg-[#6EC494]',
};

const URGENCY_ORDER: Record<UrgencyStatus, number> = {
  'Kritisch (1-2 Tage)': 0,
  'Bald (diese Woche)': 1,
  'Vorrat (haltbar)': 2,
};

export const InventoryTab: React.FC<InventoryTabProps> = ({
  items,
  viewStyle,
  receipts,
  onChangeView,
  onUpdateItems,
  onEnrichImages,
  onFetchPhotoCandidates,
  onPickPhotoCandidate,
  onUploadPhoto,
}) => {
  const [newName, setNewName] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newAmount, setNewAmount] = useState('');
  const [newCategory, setNewCategory] = useState<InventoryCategory>('Trocken & Konserven');
  const [newPackaging, setNewPackaging] = useState<PackagingKind>('auto');
  const [newDays, setNewDays] = useState('14');
  const [formError, setFormError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Alle' | UrgencyStatus>('Alle');
  const [catFilter, setCatFilter] = useState<'Alle' | InventoryCategory>('Alle');
  const [sortBy, setSortBy] = useState<InventorySortKey>('urgency');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmountDraft, setEditAmountDraft] = useState('');
  const [editExpiryDraft, setEditExpiryDraft] = useState('');
  const [editPackagingDraft, setEditPackagingDraft] = useState<PackagingKind>('auto');
  const [tableDraft, setTableDraft] = useState<Record<string, Partial<InventoryItem>>>({});
  const [cleanupFeedback, setCleanupFeedback] = useState('');
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');

  const auditSectionRef = useRef<HTMLElement | null>(null);

  const unverifiedItems = useMemo(
    () =>
      items.filter(
        (it) => !it.photoVerified && (detectKnownBrands(it.name).length > 0 || !it.iconKey)
      ),
    [items]
  );
  const [auditTargetId, setAuditTargetId] = useState<string | null>(null);
  const [manualAuditItemId, setManualAuditItemId] = useState<string | null>(null);
  const manualAuditItem = manualAuditItemId
    ? items.find((i) => i.id === manualAuditItemId) ?? null
    : null;
  const activeAuditItem =
    manualAuditItem ??
    unverifiedItems.find((i) => i.id === auditTargetId) ??
    unverifiedItems[0] ??
    null;
  const [auditQuery, setAuditQuery] = useState('');
  const [auditPackaging, setAuditPackaging] = useState<PackagingKind>('auto');
  const [showCandidatesFor, setShowCandidatesFor] = useState<string | null>(null);
  const [remoteCandidates, setRemoteCandidates] = useState<PhotoCandidate[] | null>(null);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidateError, setCandidateError] = useState('');
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const effectiveAuditQuery =
    activeAuditItem && showCandidatesFor === activeAuditItem.id && auditQuery.trim()
      ? auditQuery
      : activeAuditItem?.name ?? '';

  const loadCandidatesFor = useCallback(
    async (item: InventoryItem, queryText: string, pkg: PackagingKind) => {
      if (!onFetchPhotoCandidates) {
        setRemoteCandidates(null);
        setCandidateError('');
        return;
      }
      setCandidatesLoading(true);
      setCandidateError('');
      try {
        const list = await onFetchPhotoCandidates(item.id, queryText.trim() || item.name, pkg);
        setRemoteCandidates(list);
      } catch (err) {
        setRemoteCandidates([]);
        setCandidateError(err instanceof Error ? err.message : 'Kandidaten konnten nicht geladen werden.');
      } finally {
        setCandidatesLoading(false);
      }
    },
    [onFetchPhotoCandidates]
  );

  useEffect(() => {
    if (!onFetchPhotoCandidates || !activeAuditItem || showCandidatesFor !== activeAuditItem.id) {
      setRemoteCandidates(null);
      setCandidateError('');
    }
  }, [onFetchPhotoCandidates, activeAuditItem, showCandidatesFor]);

  const localAuditCandidates = useMemo(
    () =>
      !onFetchPhotoCandidates && activeAuditItem && showCandidatesFor === activeAuditItem.id
        ? buildPhotoCandidatesForQuery(effectiveAuditQuery, auditPackaging)
        : [],
    [onFetchPhotoCandidates, activeAuditItem, showCandidatesFor, effectiveAuditQuery, auditPackaging]
  );

  const auditCandidates = onFetchPhotoCandidates ? (remoteCandidates ?? []) : localAuditCandidates;

  const cleanup = useMemo(() => previewInventoryCleanup(items), [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((it) => {
      if (q && !it.name.toLowerCase().includes(q) && !it.category.toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter !== 'Alle' && it.status !== statusFilter) return false;
      if (catFilter !== 'Alle' && it.category !== catFilter) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'urgency':
          return (
            URGENCY_ORDER[a.status] - URGENCY_ORDER[b.status] ||
            a.expiresAt.localeCompare(b.expiresAt) ||
            a.name.localeCompare(b.name, 'de')
          );
        case 'expiry_asc':
          return a.expiresAt.localeCompare(b.expiresAt) || a.name.localeCompare(b.name, 'de');
        case 'expiry_desc':
          return b.expiresAt.localeCompare(a.expiresAt) || a.name.localeCompare(b.name, 'de');
        case 'name_asc':
          return a.name.localeCompare(b.name, 'de');
        case 'name_desc':
          return b.name.localeCompare(a.name, 'de');
        case 'category':
          return a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de');
        case 'quantity':
          return b.quantity - a.quantity || a.name.localeCompare(b.name, 'de');
        case 'newest':
        default:
          return b.addedAt.localeCompare(a.addedAt) || b.id.localeCompare(a.id);
      }
    });
  }, [items, search, statusFilter, catFilter, sortBy]);

  const counts = useMemo(() => {
    let urgent = 0;
    let soon = 0;
    for (const it of items) {
      if (it.status === 'Kritisch (1-2 Tage)') urgent += 1;
      else if (it.status === 'Bald (diese Woche)') soon += 1;
    }
    return { total: items.length, urgent, soon };
  }, [items]);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const rawClean = newName.trim().replace(/\s+/g, ' ');
    if (!rawClean) {
      setFormError('Bitte gib einen Produktnamen ein.');
      return;
    }
    const cleanName = newPackaging !== 'auto' ? applyPackagingTagToName(rawClean, newPackaging) : rawClean;
    const qty = Math.max(0.1, Number.parseFloat(newQty.replace(',', '.')) || 1);
    const days = Math.max(1, Math.min(730, Number.parseInt(newDays, 10) || 14));
    const expiresAt = computeExpiresAt(days, new Date(`${REFERENCE_TODAY_ISO}T12:00:00Z`));
    const status = statusFromExpiry(expiresAt, REFERENCE_TODAY_ISO);
    const hasBrand = detectKnownBrands(cleanName).length > 0;

    const entry: InventoryItem = {
      id: `inv-${Date.now()}`,
      name: cleanName,
      quantity: Math.round(qty * 100) / 100,
      amount: normalizeAmountWithFillTag(newAmount),
      category: newCategory,
      status,
      shelfLifeDays: days,
      expiresAt,
      iconKey: resolveIngredientIconKey(cleanName),
      photoVerified: !hasBrand,
      addedAt: REFERENCE_TODAY_ISO,
    };
    onUpdateItems((prev) => [entry, ...prev]);
    setNewName('');
    setNewQty('1');
    setNewAmount('');
    setNewPackaging('auto');
    setNewDays('14');
    setFormError('');
  }

  function handleConsumeOne(item: InventoryItem) {
    onUpdateItems((prev) =>
      prev.flatMap((it) => {
        if (it.id !== item.id) return [it];
        const nextQty = Math.round((it.quantity - 1) * 100) / 100;
        return nextQty <= 0 ? [] : [{ ...it, quantity: nextQty }];
      })
    );
  }

  function handleMarkOpened(item: InventoryItem) {
    const shortExp = computeExpiresAt(4, new Date(`${REFERENCE_TODAY_ISO}T12:00:00Z`));
    const nextExp = item.expiresAt && item.expiresAt < shortExp ? item.expiresAt : shortExp;
    const nextAmt = normalizeAmountWithFillTag(item.amount, '¾ voll');
    onUpdateItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? { ...it, amount: nextAmt, expiresAt: nextExp, status: statusFromExpiry(nextExp, REFERENCE_TODAY_ISO) }
          : it
      )
    );
  }

  function openEditor(item: InventoryItem) {
    if (editingId === item.id) {
      setEditingId(null);
      return;
    }
    setEditingId(item.id);
    setEditAmountDraft(item.amount);
    setEditExpiryDraft(item.expiresAt);
    const explicit = detectContainerKind(item.name, false) as PackagingKind | '';
    setEditPackagingDraft(explicit || 'auto');
  }

  function openPhotoPickerForItem(item: InventoryItem) {
    const explicit = (detectContainerKind(item.name, false) as PackagingKind | '') || 'auto';
    setManualAuditItemId(item.id);
    setAuditTargetId(item.id);
    setAuditQuery(item.name);
    setAuditPackaging(explicit);
    setShowCandidatesFor(item.id);
    void loadCandidatesFor(item, item.name, explicit);
    setTimeout(() => {
      auditSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  }

  function patchItem(id: string, patch: Partial<InventoryItem>) {
    onUpdateItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const merged = { ...it, ...patch };
        if (patch.name !== undefined && patch.iconKey === undefined) {
          merged.iconKey = resolveIngredientIconKey(patch.name);
        }
        if (patch.amount !== undefined) {
          merged.amount = normalizeAmountWithFillTag(patch.amount);
        }
        if (patch.expiresAt !== undefined && patch.expiresAt.length >= 10) {
          merged.status = statusFromExpiry(patch.expiresAt, REFERENCE_TODAY_ISO);
        }
        return merged;
      })
    );
  }

  async function handleAuditUpload(item: InventoryItem, file: File | undefined) {
    if (!file) return;
    if (onUploadPhoto) {
      setUploadingPhoto(true);
      setCandidateError('');
      try {
        const nextUrl = await onUploadPhoto(item.id, file);
        onUpdateItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, customImageDataUrl: nextUrl, photoVerified: true } : it))
        );
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
      } catch (err) {
        setCandidateError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
      } finally {
        setUploadingPhoto(false);
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchItem(item.id, { customImageDataUrl: reader.result, photoVerified: true });
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handlePickCandidate(item: InventoryItem, cand: PhotoCandidate) {
    if (onPickPhotoCandidate && cand.imageUrl) {
      setPickingId(cand.id);
      setCandidateError('');
      try {
        const nextUrl = await onPickPhotoCandidate(item.id, cand.imageUrl);
        onUpdateItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, customImageDataUrl: nextUrl, photoVerified: true } : it))
        );
        setShowCandidatesFor(null);
        setManualAuditItemId(null);
      } catch (err) {
        setCandidateError(err instanceof Error ? err.message : 'Bild konnte nicht übernommen werden.');
      } finally {
        setPickingId(null);
      }
      return;
    }
    patchItem(item.id, {
      iconKey: cand.iconKey,
      customImageDataUrl: cand.imageUrl,
      photoVerified: true,
    });
    setShowCandidatesFor(null);
    setManualAuditItemId(null);
  }

  function handleSaveTableEdits() {
    const ids = Object.keys(tableDraft);
    if (ids.length === 0) return;
    onUpdateItems((prev) =>
      prev.map((it) => {
        const draft = tableDraft[it.id];
        if (!draft) return it;
        const nextAmt = draft.amount !== undefined ? normalizeAmountWithFillTag(draft.amount) : it.amount;
        const nextExp = draft.expiresAt ?? it.expiresAt;
        return {
          ...it,
          ...draft,
          amount: nextAmt,
          status: statusFromExpiry(nextExp, REFERENCE_TODAY_ISO),
        };
      })
    );
    setTableDraft({});
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#F5EFF3]">
            Vorrat
          </h1>
          <p className="mt-1 text-sm text-[#CFC1CB] tabular-nums">
            {counts.total} Artikel ·{' '}
            <span className="text-[#E66A6A] font-medium">{counts.urgent} kritisch</span> ·{' '}
            <span className="text-[#E4B45C] font-medium">{counts.soon} diese Woche</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onEnrichImages && (
            <button
              type="button"
              disabled={enriching}
              onClick={async () => {
                setEnriching(true);
                setEnrichMsg('Lade fehlende Produktbilder …');
                try {
                  const summary = await onEnrichImages();
                  setEnrichMsg(summary);
                } catch (err) {
                  setEnrichMsg(err instanceof Error ? err.message : 'Bildersuche fehlgeschlagen.');
                } finally {
                  setEnriching(false);
                }
              }}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
            >
              <ImageDown className="w-3.5 h-3.5 text-[#DE6B9C]" />
              {enriching ? 'Lade …' : 'Bilder nachladen'}
            </button>
          )}
          <div
            className="inline-flex items-center rounded-lg bg-[#1D1620] p-1 border border-[#F5EFF3]/10"
            role="group"
            aria-label="Vorratsansicht"
          >
            {(
              [
                ['photos', 'Mini-Fotos'],
                ['compact', 'Ohne Fotos'],
                ['table', 'Tabelle'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeView(key)}
                aria-pressed={viewStyle === key}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  viewStyle === key
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : 'text-[#CFC1CB] hover:text-[#F5EFF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {enrichMsg && (
        <p role="status" className="text-xs text-[#6EC494]">
          {enrichMsg}
        </p>
      )}

      {/* Quick Manual Add */}
      <form
        onSubmit={handleAdd}
        noValidate
        className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-4"
        aria-label="Neuen Artikel zum Vorrat hinzufügen"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6 lg:col-span-3">
            <label htmlFor="add-name" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Produkt
            </label>
            <input
              id="add-name"
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="z. B. Tomatenmark oder Kichererbsen"
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
            />
          </div>
          <div className="grid grid-cols-2 sm:col-span-6 lg:col-span-2 gap-2.5">
            <div>
              <label htmlFor="add-qty" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Anzahl
              </label>
              <input
                id="add-qty"
                type="number"
                step="0.5"
                min="0.1"
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="add-amount" className="block text-xs font-medium text-[#CFC1CB] mb-1">
                Menge
              </label>
              <input
                id="add-amount"
                type="text"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                placeholder="200 g"
                className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
              />
            </div>
          </div>
          <div className="sm:col-span-4 lg:col-span-2">
            <label htmlFor="add-cat" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Kategorie
            </label>
            <select
              id="add-cat"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as InventoryCategory)}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {INVENTORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4 lg:col-span-2">
            <label htmlFor="add-packaging" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Verpackung
            </label>
            <select
              id="add-packaging"
              value={newPackaging}
              onChange={(e) => setNewPackaging(e.target.value as PackagingKind)}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-sm text-[#F5EFF3]"
            >
              {PACKAGING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="add-days" className="block text-xs font-medium text-[#CFC1CB] mb-1">
              Tage
            </label>
            <input
              id="add-days"
              type="number"
              min="1"
              max="730"
              value={newDays}
              onChange={(e) => setNewDays(e.target.value)}
              className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-sm text-[#F5EFF3] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <button
              type="submit"
              className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-[#F5EFF3] text-sm font-semibold px-3 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Hinzufügen
            </button>
          </div>
        </div>
        {formError && (
          <p role="alert" className="mt-2 text-xs text-[#E66A6A]">
            {formError}
          </p>
        )}
      </form>

      {/* Surfaced Photo Audit Queue (directly above list, never hidden in collapsed expander) */}
      {activeAuditItem && (
        <section
          ref={auditSectionRef}
          aria-label="Foto-Prüfung für Markenartikel"
          className="rounded-xl bg-[#1D1620] border border-[#C94B82]/35 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ProductGlyph
                iconKey={activeAuditItem.iconKey}
                customImageDataUrl={activeAuditItem.customImageDataUrl}
                label={activeAuditItem.name}
                amount={activeAuditItem.amount}
                size="sm"
                zoomable
              />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#F5EFF3]">
                  {manualAuditItem
                    ? `Foto ändern — ${activeAuditItem.name}`
                    : `Foto-Prüfung (${unverifiedItems.length} offen) — ${activeAuditItem.name}`}
                </h2>
                <p className="text-xs text-[#CFC1CB]">
                  {(() => {
                    const lbl = getPackagingLabel(
                      detectContainerKind(`${activeAuditItem.name} ${activeAuditItem.amount}`, true)
                    );
                    return lbl
                      ? `Erkannte Verpackung: ${lbl} · Marken- & Verpackungsabgleich verhindert Fehlzuordnungen.`
                      : 'Verpackungs- und Markenabgleich schützt vor Fehlzuordnungen (z. B. Tube statt Dose).';
                  })()}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const isOpen = showCandidatesFor === activeAuditItem.id;
                  if (isOpen) {
                    setShowCandidatesFor(null);
                    return;
                  }
                  const explicit = (detectContainerKind(activeAuditItem.name, false) as PackagingKind | '') || 'auto';
                  setAuditQuery(activeAuditItem.name);
                  setAuditPackaging(explicit);
                  setShowCandidatesFor(activeAuditItem.id);
                  void loadCandidatesFor(activeAuditItem, activeAuditItem.name, explicit);
                }}
                className="h-9 px-3 rounded-lg border border-[#F5EFF3]/15 bg-[#241B28] hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3]"
              >
                {showCandidatesFor === activeAuditItem.id ? 'Kandidaten ausblenden' : 'Kandidaten prüfen'}
              </button>
              <button
                type="button"
                onClick={() => {
                  patchItem(activeAuditItem.id, { photoVerified: true });
                  setShowCandidatesFor(null);
                  setAuditTargetId(null);
                  setManualAuditItemId(null);
                }}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3]"
              >
                <Check className="w-3.5 h-3.5" />
                Aktuelles Foto passt
              </button>
              {manualAuditItem ? (
                <button
                  type="button"
                  onClick={() => {
                    setManualAuditItemId(null);
                    setShowCandidatesFor(null);
                  }}
                  aria-label="Foto-Auswahl schließen"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                unverifiedItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = unverifiedItems.findIndex((i) => i.id === activeAuditItem.id);
                      const next = unverifiedItems[(idx + 1) % unverifiedItems.length];
                      setAuditTargetId(next.id);
                      setAuditQuery(next.name);
                      setAuditPackaging((detectContainerKind(next.name, false) as PackagingKind | '') || 'auto');
                      setShowCandidatesFor(null);
                    }}
                    className="h-9 px-2.5 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                  >
                    Nächster
                  </button>
                )
              )}
            </div>
          </div>

          {showCandidatesFor === activeAuditItem.id && (
            <div className="pt-3 border-t border-[#F5EFF3]/10 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="audit-search" className="sr-only">
                  Suchbegriff verfeinern
                </label>
                <input
                  id="audit-search"
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onFetchPhotoCandidates) {
                      e.preventDefault();
                      void loadCandidatesFor(activeAuditItem, auditQuery, auditPackaging);
                    }
                  }}
                  className="flex-1 min-w-[180px] h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-3 text-xs text-[#F5EFF3]"
                  placeholder="Suchbegriff verfeinern …"
                />
                <label htmlFor="audit-packaging" className="sr-only">
                  Verpackungsart für Fotosuche
                </label>
                <select
                  id="audit-packaging"
                  value={auditPackaging}
                  onChange={(e) => {
                    const nextPkg = e.target.value as PackagingKind;
                    setAuditPackaging(nextPkg);
                    if (onFetchPhotoCandidates) {
                      void loadCandidatesFor(activeAuditItem, auditQuery, nextPkg);
                    }
                  }}
                  className="h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                >
                  {PACKAGING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'auto' ? 'Verpackung: Auto' : opt.label}
                    </option>
                  ))}
                </select>
                {onFetchPhotoCandidates && (
                  <button
                    type="button"
                    disabled={candidatesLoading}
                    onClick={() => void loadCandidatesFor(activeAuditItem, auditQuery, auditPackaging)}
                    className="h-9 px-3 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3]"
                  >
                    {candidatesLoading ? 'Suche …' : 'Suchen'}
                  </button>
                )}
                <label className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/50 text-xs font-medium text-[#F5EFF3] cursor-pointer ${uploadingPhoto ? 'opacity-60 pointer-events-none' : ''}`}>
                  <ImagePlus className="w-3.5 h-3.5 text-[#DE6B9C]" />
                  {uploadingPhoto ? 'Lädt …' : 'Eigenes Foto'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    className="sr-only"
                    onChange={(e) => {
                      void handleAuditUpload(activeAuditItem, e.target.files?.[0]);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
              {candidateError && (
                <p role="alert" className="text-xs text-[#E66A6A]">
                  {candidateError}
                </p>
              )}
              {candidatesLoading ? (
                <p className="text-xs text-[#CFC1CB] py-2">
                  Lade HD-Produktfotos aus Angeboten, OpenFoodFacts DE und SearXNG …
                </p>
              ) : auditCandidates.length === 0 ? (
                <p className="text-xs text-[#A896A3] py-2">
                  Keine passenden Treffer — Suchbegriff oder Verpackungsart anpassen oder eigenes Foto hochladen.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {auditCandidates.map((cand) => (
                    <div
                      key={cand.id}
                      className={`rounded-lg p-3 border flex flex-col justify-between gap-2.5 ${
                        cand.autoVerify
                          ? 'bg-[#241B28] border-[#6EC494]/40'
                          : 'bg-[#17121A] border-[#F5EFF3]/10'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <ProductGlyph
                          iconKey={cand.iconKey}
                          customImageDataUrl={cand.imageUrl}
                          size="md"
                          label={cand.title}
                          amount={cand.quantity}
                          zoomable
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#F5EFF3] leading-snug">
                            {cand.brand ? `${cand.brand} · ` : ''}
                            {cand.title}
                          </p>
                          <p className="mt-1 text-[11px] text-[#A896A3] tabular-nums">
                            {cand.packagingLabel || cand.packaging || 'offen'}{' '}
                            {cand.quantity ? `· ${cand.quantity}` : ''} · Score{' '}
                            <span
                              className={
                                cand.autoVerify
                                  ? 'text-[#6EC494] font-semibold'
                                  : cand.brandConflict || cand.containerConflict
                                    ? 'text-[#E66A6A] font-semibold'
                                    : 'text-[#CFC1CB]'
                              }
                            >
                              {cand.score.toFixed(2)}
                            </span>
                          </p>
                          {cand.reasons.length > 0 && (
                            <p className="mt-1 text-[11px] text-[#E66A6A]">{cand.reasons.join(' · ')}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={pickingId !== null}
                        onClick={() => void handlePickCandidate(activeAuditItem, cand)}
                        className="h-8 w-full rounded-md border border-[#F5EFF3]/15 hover:border-[#C94B82]/60 disabled:opacity-60 text-xs font-medium text-[#F5EFF3]"
                      >
                        {pickingId === cand.id ? 'Speichere …' : 'Übernehmen'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Duplicate & Normalization Cleanup Banner */}
      {(cleanup.normalizedCount > 0 || cleanup.mergeRemoveCount > 0) && (
        <div className="rounded-xl bg-[#1D1620] border border-[#E4B45C]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[#F5EFF3]">
            Aufräumvorschlag:{' '}
            <span className="tabular-nums font-medium">{cleanup.normalizedCount}</span>{' '}
            {cleanup.normalizedCount === 1 ? 'Mengenangabe' : 'Mengenangaben'} normalisieren ·{' '}
            <span className="tabular-nums font-medium">{cleanup.mergeRemoveCount}</span>{' '}
            {cleanup.mergeRemoveCount === 1 ? 'exaktes Duplikat' : 'exakte Duplikate'} zusammenführen
          </div>
          <button
            type="button"
            onClick={() => {
              onUpdateItems((prev) => applyInventoryCleanup(prev));
              setCleanupFeedback(
                `${cleanup.normalizedCount} normalisiert, ${cleanup.mergeRemoveCount} ${
                  cleanup.mergeRemoveCount === 1 ? 'Duplikat' : 'Duplikate'
                } zusammengeführt.`
              );
            }}
            className="h-9 px-3.5 rounded-lg bg-[#241B28] border border-[#E4B45C]/45 hover:bg-[#2E2233] text-xs font-semibold text-[#F5EFF3]"
          >
            Jetzt bereinigen
          </button>
        </div>
      )}
      {cleanupFeedback && (
        <p className="text-xs text-[#6EC494]" role="status">
          {cleanupFeedback}
        </p>
      )}

      {/* Filters & Sort */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-5 relative">
          <Search className="w-4 h-4 text-[#A896A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="inv-search" className="sr-only">
            Vorrat durchsuchen
          </label>
          <input
            id="inv-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Suchen nach Name oder Kategorie …"
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 text-sm text-[#F5EFF3] placeholder:text-[#A896A3]"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="inv-status-filter" className="sr-only">
            Nach Dringlichkeit filtern
          </label>
          <select
            id="inv-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Alle' | UrgencyStatus)}
            className="w-full h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-sm text-[#F5EFF3]"
          >
            <option value="Alle">Alle Dringlichkeiten</option>
            {URGENCY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="inv-cat-filter" className="sr-only">
            Nach Kategorie filtern
          </label>
          <select
            id="inv-cat-filter"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'Alle' | InventoryCategory)}
            className="w-full h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-sm text-[#F5EFF3]"
          >
            <option value="Alle">Alle Kategorien</option>
            {INVENTORY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="inv-sort" className="sr-only">
            Sortierung
          </label>
          <select
            id="inv-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as InventorySortKey)}
            className="w-full h-10 rounded-lg bg-[#1D1620] border border-[#F5EFF3]/10 px-2.5 text-sm text-[#F5EFF3]"
          >
            {(Object.entries(SORT_LABELS) as Array<[InventorySortKey, string]>).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main List / Table */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 p-8 text-center text-sm text-[#CFC1CB]">
          Keine Artikel für die aktuelle Filterauswahl gefunden.
        </div>
      ) : viewStyle === 'table' ? (
        <div className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F5EFF3]/10 text-xs text-[#A896A3] bg-[#18121B]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Produkt</th>
                  <th className="py-2.5 px-3 font-medium w-24">Anzahl</th>
                  <th className="py-2.5 px-3 font-medium w-40">Menge / Stand</th>
                  <th className="py-2.5 px-3 font-medium w-48">Kategorie</th>
                  <th className="py-2.5 px-3 font-medium w-36">MHD</th>
                  <th className="py-2.5 px-3 font-medium w-16 text-right">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5EFF3]/[0.07]">
                {filteredItems.map((it) => {
                  const d = tableDraft[it.id] ?? {};
                  return (
                    <tr key={it.id} className="hover:bg-[#F5EFF3]/[0.02]">
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Name von ${it.name}`}
                          value={d.name ?? it.name}
                          onChange={(e) =>
                            setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], name: e.target.value } }))
                          }
                          className="w-full bg-transparent text-[#F5EFF3] border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          step="0.5"
                          min="0.1"
                          aria-label={`Anzahl von ${it.name}`}
                          value={d.quantity ?? it.quantity}
                          onChange={(e) =>
                            setTableDraft((prev) => ({
                              ...prev,
                              [it.id]: { ...prev[it.id], quantity: Math.max(0.1, Number(e.target.value) || 1) },
                            }))
                          }
                          className="w-20 bg-transparent text-[#F5EFF3] tabular-nums border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Menge von ${it.name}`}
                          value={d.amount ?? it.amount}
                          onChange={(e) =>
                            setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], amount: e.target.value } }))
                          }
                          className="w-full bg-transparent text-[#CFC1CB] border-b border-transparent focus:border-[#C94B82] focus:outline-none py-0.5"
                        />
                      </td>
                      <td className="py-2 px-3 text-xs text-[#CFC1CB]">{it.category}</td>
                      <td className="py-2 px-3">
                        <input
                          type="date"
                          aria-label={`Mindesthaltbarkeitsdatum von ${it.name}`}
                          value={(d.expiresAt ?? it.expiresAt).slice(0, 10)}
                          onChange={(e) =>
                            setTableDraft((prev) => ({ ...prev, [it.id]: { ...prev[it.id], expiresAt: e.target.value } }))
                          }
                          className="bg-transparent text-xs text-[#CFC1CB] tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          aria-label={`${it.name} löschen`}
                          onClick={() => onUpdateItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="p-1.5 text-[#A896A3] hover:text-[#E66A6A]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {Object.keys(tableDraft).length > 0 && (
            <div className="px-4 py-3 border-t border-[#F5EFF3]/10 bg-[#18121B] flex items-center justify-between">
              <span className="text-xs text-[#CFC1CB]">
                {Object.keys(tableDraft).length} Zeile(n) geändert
              </span>
              <button
                type="button"
                onClick={handleSaveTableEdits}
                className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
              >
                Änderungen speichern
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 divide-y divide-[#F5EFF3]/[0.07]">
          {filteredItems.map((item) => {
            const exp = formatExpiryLabel(item.expiresAt, REFERENCE_TODAY_ISO);
            const isEditing = editingId === item.id;
            const expColor =
              exp.tone === 'urgent'
                ? 'text-[#E66A6A]'
                : exp.tone === 'soon'
                  ? 'text-[#E4B45C]'
                  : 'text-[#A896A3]';

            const pkgLabel = getPackagingLabel(detectContainerKind(`${item.name} ${item.amount}`, true));
            return (
              <li key={item.id} className="px-4 py-2.5">
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {viewStyle === 'photos' && (
                      <ProductGlyph
                        iconKey={item.iconKey}
                        customImageDataUrl={item.customImageDataUrl}
                        label={item.name}
                        amount={item.amount}
                        size="sm"
                        zoomable
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${URGENCY_DOT[item.status]}`}
                          title={item.status}
                        />
                        <span className="text-sm font-medium text-[#F5EFF3] truncate">
                          {item.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#CFC1CB] tabular-nums truncate">
                        {item.amount ? `${item.quantity} × ${item.amount}` : `${item.quantity} Stk.`}
                        <span aria-hidden="true"> · </span>
                        <span className="text-[#A896A3]">{item.category}</span>
                        {pkgLabel && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#DE6B9C]/90">{pkgLabel}</span>
                          </>
                        )}
                        <span aria-hidden="true"> · </span>
                        <span className={expColor}>{exp.text}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleConsumeOne(item)}
                      aria-label={`Eine Einheit von ${item.name} verbrauchen`}
                      title="1 Einheit verbrauchen"
                      className="w-8 h-8 rounded-lg border border-[#F5EFF3]/10 hover:border-[#C94B82]/50 bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#F5EFF3]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMarkOpened(item)}
                      aria-label={`${item.name} als geöffnet markieren`}
                      title="Als geöffnet markieren"
                      className="w-8 h-8 rounded-lg border border-[#F5EFF3]/10 hover:border-[#E4B45C]/50 bg-[#241B28] inline-flex items-center justify-center text-[#CFC1CB] hover:text-[#E4B45C]"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(item)}
                      aria-expanded={isEditing}
                      aria-label={`${item.name} bearbeiten`}
                      title="Menge & Reststand bearbeiten"
                      className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center ${
                        isEditing
                          ? 'border-[#C94B82] bg-[#6D214F]/40 text-[#F5EFF3]'
                          : 'border-[#F5EFF3]/10 hover:border-[#C94B82]/50 bg-[#241B28] text-[#CFC1CB] hover:text-[#F5EFF3]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateItems((prev) => prev.filter((x) => x.id !== item.id))}
                      aria-label={`${item.name} löschen`}
                      title="Löschen"
                      className="w-8 h-8 rounded-lg border border-[#F5EFF3]/10 hover:border-[#E66A6A]/50 bg-[#241B28] inline-flex items-center justify-center text-[#A896A3] hover:text-[#E66A6A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-3 p-3 rounded-lg bg-[#161119] border border-[#F5EFF3]/10 space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {[50, 100, 250].map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            const updated = deductNumericAmount(item.amount, g, 'g');
                            patchItem(item.id, { amount: updated });
                            setEditAmountDraft(updated);
                          }}
                          className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/60 text-xs text-[#F5EFF3] tabular-nums"
                        >
                          −{g} g
                        </button>
                      ))}
                      {FILL_LEVEL_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const updated = normalizeAmountWithFillTag(item.amount, tag);
                            patchItem(item.id, { amount: updated });
                            setEditAmountDraft(updated);
                          }}
                          className="h-8 px-2.5 rounded-md bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/60 text-xs text-[#CFC1CB] hover:text-[#F5EFF3]"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="flex-1 min-w-[150px]">
                        <label htmlFor={`edit-amt-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                          Menge / Füllstand
                        </label>
                        <input
                          id={`edit-amt-${item.id}`}
                          type="text"
                          value={editAmountDraft}
                          onChange={(e) => setEditAmountDraft(e.target.value)}
                          className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3]"
                        />
                      </div>
                      <div className="w-36">
                        <label htmlFor={`edit-pkg-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                          Verpackung
                        </label>
                        <select
                          id={`edit-pkg-${item.id}`}
                          value={editPackagingDraft}
                          onChange={(e) => setEditPackagingDraft(e.target.value as PackagingKind)}
                          className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                        >
                          {PACKAGING_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="w-36">
                        <label htmlFor={`edit-exp-${item.id}`} className="block text-[11px] text-[#A896A3] mb-1">
                          Haltbar bis
                        </label>
                        <input
                          id={`edit-exp-${item.id}`}
                          type="date"
                          value={editExpiryDraft.slice(0, 10)}
                          onChange={(e) => setEditExpiryDraft(e.target.value)}
                          className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2.5 text-xs text-[#F5EFF3] tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => openPhotoPickerForItem(item)}
                        className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/15 hover:border-[#C94B82]/55 text-xs font-medium text-[#F5EFF3]"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#DE6B9C]" />
                        Foto ändern
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextName = applyPackagingTagToName(item.name, editPackagingDraft);
                          patchItem(item.id, {
                            ...(nextName !== item.name ? { name: nextName, iconKey: resolveIngredientIconKey(nextName) } : {}),
                            amount: editAmountDraft,
                            expiresAt: editExpiryDraft,
                          });
                          setEditingId(null);
                        }}
                        className="h-9 px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3]"
                      >
                        Speichern
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {cleanup.duplicateGroups.length > 0 && (
        <details className="rounded-xl bg-[#1D1620] border border-[#F5EFF3]/10 px-4 py-3 text-sm text-[#CFC1CB]">
          <summary className="font-medium text-[#F5EFF3]">
            Doppelte Produktnamen mit archivierten Kassenbons abgleichen ({cleanup.duplicateGroups.length})
          </summary>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            {cleanup.duplicateGroups.map((grp) => {
              const name = grp[0].name;
              const hits = receipts
                .filter((r) => r.items.some((ri) => ri.name.toLowerCase().includes(name.toLowerCase())))
                .map((r) => `${r.sourceLabel} (${r.scannedAt})`);
              return (
                <li key={name}>
                  <span className="text-[#F5EFF3] font-medium">{name}</span> ({grp.length} Einträge) — Bons:{' '}
                  {hits.length > 0 ? hits.join(', ') : 'kein Treffer'}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
};

import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  CalendarDays,
  Check,
  ChefHat,
  Eye,
  Flame,
  Home,
  MapPin,
  Palette,
  PiggyBank,
  Search,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Store,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { api, type ReweMarketOption } from '../lib/api';
import {
  DEFAULT_PRIVACY_PREFERENCES,
} from '../lib/analytics';
import {
  DIETARY_TAG_OPTIONS,
  DISPLAY_PRESETS,
  PREFERRED_FOOD_GROUPS,
  QUICK_CUISINES,
  QUICK_STORES,
  SKILL_LEVEL_OPTIONS,
  SPICE_LEVEL_OPTIONS,
  THEME_OPTIONS,
} from '../lib/catalogs';
import {
  BUDGET_CATEGORIES,
  DEFAULT_OFFER_EXCLUSIONS,
  DIET_OPTIONS,
  OFFER_EXCLUSION_PRESETS,
  detectAldiRegion,
  formatLocationHint,
} from '../lib/domain';
import {
  COOKING_RHYTHM_LABELS,
  DEFAULT_STOCK_UP_STRATEGY,
  DEFAULT_STORAGE_PROFILE,
  STORAGE_TIER_LABELS,
} from '../lib/plannerLogic';
import type {
  BudgetCategory,
  CookingRhythm,
  DisplayDensity,
  MobileStartTab,
  OfferExclusionGroupKey,
  PhotoMode,
  ScopeMode,
  SkillLevel,
  SpiceLevel,
  StockUpMode,
  ThemeId,
  UserPreferences,
} from '../lib/types';

export interface IntroSetupSavePayload {
  preferencesPatch: Partial<UserPreferences>;
  equipmentPatch: Record<string, boolean>;
  budgetLimits: Record<BudgetCategory, number>;
}

interface IntroSetupModalProps {
  open: boolean;
  preferences: UserPreferences;
  equipment: Record<string, boolean>;
  budgetLimits: Record<BudgetCategory, number>;
  initialStep?: number;
  onPreviewTheme: (theme: ThemeId) => void;
  onComplete: (payload: IntroSetupSavePayload) => void;
  onSkip: () => void;
}

const STEP_META = [
  { id: 'welcome', title: 'Kurz erklärt: Was ist SparKüche?', short: 'Start', icon: Sparkles },
  { id: 'theme', title: 'Design & Ansicht', short: 'Design', icon: Palette },
  { id: 'location', title: 'Standort & Märkte', short: 'Märkte', icon: MapPin },
  { id: 'taste', title: 'Ernährung & Stil', short: 'Küche', icon: Utensils },
  { id: 'storage', title: 'Geräte & Vorrat', short: 'Vorrat', icon: Box },
  { id: 'budget', title: 'Budget & Privatsphäre', short: 'Budget', icon: PiggyBank },
] as const;

const QUICK_EQUIPMENT_ITEMS = [
  'Backofen',
  'Induktionskochfeld',
  'Mikrowelle',
  'Heißluftfritteuse (Airfryer)',
  'Reiskocher',
  'Wok',
  'Pürierstab/Standmixer',
  'Auflaufform',
  'Küchenwaage',
  'Großer Tiefkühler',
  'Frischhaltedosen / Meal-Prep-Boxen',
  'Schnellkochtopf / Instant Pot',
] as const;

const QUICK_EXCLUSION_GROUPS: OfferExclusionGroupKey[] = [
  'pets',
  'baby',
  'alcohol_tobacco',
  'meat_poultry',
  'fish_seafood',
  'sweets_snacks',
  'soft_drinks_energy',
];

export const IntroSetupModal: React.FC<IntroSetupModalProps> = memo(({
  open,
  preferences,
  equipment,
  budgetLimits,
  initialStep = 0,
  onPreviewTheme,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState(initialStep);
  const stepperNavRef = useRef<HTMLElement | null>(null);

  // Step 1: Design & Display
  const [theme, setTheme] = useState<ThemeId>(preferences.theme ?? 'bordeaux');
  const [density, setDensity] = useState<DisplayDensity>(preferences.display?.density ?? 'standard');
  const [photoMode, setPhotoMode] = useState<PhotoMode>(preferences.photoMode ?? 'all');
  const [mobileStartTab, setMobileStartTab] = useState<MobileStartTab>(
    preferences.mobileStartTab ?? 'shopping'
  );

  // Step 2: Location & Stores
  const [postalCode, setPostalCode] = useState(preferences.postalCode || '85635');
  const [city, setCity] = useState(preferences.city || '');
  const [nearbyAreas, setNearbyAreas] = useState(preferences.nearbyAreas || '');
  const [radiusKm, setRadiusKm] = useState(preferences.radiusKm || 10);
  const [reweMarketId, setReweMarketId] = useState(preferences.reweMarketId || '');
  const [reweMarkets, setReweMarkets] = useState<ReweMarketOption[]>([]);
  const [plzBusy, setPlzBusy] = useState(false);
  const [plzMsg, setPlzMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedStores, setSelectedStores] = useState<string[]>(
    preferences.selectedStores.length > 0 ? preferences.selectedStores : ['Penny', 'Aldi Süd', 'Rewe', 'Lidl']
  );
  const [defaultShoppingStore, setDefaultShoppingStore] = useState(
    preferences.defaultShoppingStore ?? ''
  );
  const [includeSnacksInOffers, setIncludeSnacksInOffers] = useState(
    preferences.includeSnacksInOffers
  );
  const [includeNonFoodInOffers, setIncludeNonFoodInOffers] = useState(
    preferences.includeNonFoodInOffers
  );
  const [excludedGroups, setExcludedGroups] = useState<OfferExclusionGroupKey[]>(
    preferences.offerExclusions?.excludedGroups ?? DEFAULT_OFFER_EXCLUSIONS.excludedGroups
  );

  // Step 3: Diet, Taste & Adaptive Learning
  const [diet, setDiet] = useState(preferences.diet);
  const [dietaryTags, setDietaryTags] = useState<string[]>(preferences.dietaryTags ?? []);
  const [cuisines, setCuisines] = useState<string[]>(preferences.cuisines ?? []);
  const [preferredFoods, setPreferredFoods] = useState<string[]>(preferences.preferredFoods ?? []);
  const [spiceLevel, setSpiceLevel] = useState<SpiceLevel>(preferences.spiceLevel ?? 'mittel');
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(preferences.skillLevel ?? 'alltag');
  const [cookingRhythm, setCookingRhythm] = useState<CookingRhythm>(
    preferences.cookingRhythm ?? 'batch'
  );
  const [servings, setServings] = useState(preferences.servings || 1);
  const [maxPrepMinutes, setMaxPrepMinutes] = useState(preferences.maxPrepMinutes || 30);
  const [weekendMaxPrepMinutes, setWeekendMaxPrepMinutes] = useState(
    preferences.weekendMaxPrepMinutes ?? 60
  );
  const [dislikes, setDislikes] = useState(preferences.dislikes || '');
  const [adaptivePromptsEnabled, setAdaptivePromptsEnabled] = useState(
    preferences.adaptivePromptsEnabled !== false
  );

  // Step 4: Kitchen Equipment & Storage
  const [equipDraft, setEquipDraft] = useState<Record<string, boolean>>(() => ({ ...equipment }));
  const [storageProfile, setStorageProfile] = useState(
    preferences.storageProfile ?? DEFAULT_STORAGE_PROFILE
  );
  const [stockUpMode, setStockUpMode] = useState<StockUpMode>(
    preferences.stockUpStrategy?.mode ?? DEFAULT_STOCK_UP_STRATEGY.mode
  );

  // Step 5: Budget & Privacy
  const [limitsDraft, setLimitsDraft] = useState<Record<BudgetCategory, number>>(() => ({
    ...budgetLimits,
  }));
  const [monthlySavingsGoalEur, setMonthlySavingsGoalEur] = useState(
    preferences.monthlySavingsGoalEur ?? 65
  );
  const [maskAmountsOnHome, setMaskAmountsOnHome] = useState(
    preferences.privacy?.maskAmountsOnHome ?? DEFAULT_PRIVACY_PREFERENCES.maskAmountsOnHome
  );
  const [localOnlyStrict, setLocalOnlyStrict] = useState(
    preferences.privacy?.localOnlyStrict ?? DEFAULT_PRIVACY_PREFERENCES.localOnlyStrict
  );
  const [defaultScope, setDefaultScope] = useState<ScopeMode>(
    preferences.privacy?.defaultScope ?? DEFAULT_PRIVACY_PREFERENCES.defaultScope
  );
  const [notifyExpiry, setNotifyExpiry] = useState(
    Boolean(preferences.expiryNotifications?.enabled)
  );

  useEffect(() => {
    if (open) {
      setStep(initialStep);
      setTheme(preferences.theme ?? 'bordeaux');
      setDensity(preferences.display?.density ?? 'standard');
      setPhotoMode(preferences.photoMode ?? 'all');
      setMobileStartTab(preferences.mobileStartTab ?? 'shopping');
    }
  }, [open, initialStep, preferences.theme, preferences.display?.density, preferences.photoMode, preferences.mobileStartTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip]);

  useEffect(() => {
    if (!open) return;
    const activeBtn = stepperNavRef.current?.querySelector<HTMLElement>('[aria-current="step"]');
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [open, step]);

  if (!open) return null;

  const detectedAldi = detectAldiRegion(postalCode);
  const toggleItem = (list: string[], value: string, minLen = 0) => {
    const exists = list.includes(value);
    const next = exists ? list.filter((x) => x !== value) : [...list, value];
    return next.length >= minLen ? next : list;
  };

  function handleSelectTheme(nextTheme: ThemeId) {
    setTheme(nextTheme);
    onPreviewTheme(nextTheme);
  }

  async function handleLookupPlz() {
    const cleanPlz = postalCode.trim();
    if (!/^\d{5}$/.test(cleanPlz)) {
      setPlzMsg({ ok: false, text: 'Bitte eine gültige 5-stellige deutsche PLZ eingeben.' });
      return;
    }
    setPlzMsg(null);
    if (localOnlyStrict) {
      const region = detectAldiRegion(cleanPlz);
      setSelectedStores((prev) =>
        Array.from(new Set(prev.map((s) => (s === 'Aldi Süd' || s === 'Aldi Nord' ? region : s))))
      );
      setPlzMsg({ ok: true, text: `Region lokal erkannt: ${region} (strikter Lokalmodus aktiv).` });
      return;
    }
    setPlzBusy(true);
    try {
      const res = await api.lookupLocation(cleanPlz);
      const nextCity = res.city || city;
      setCity(nextCity);
      setReweMarkets(res.reweMarkets || []);
      setSelectedStores((prev) =>
        Array.from(new Set(prev.map((s) => (s === 'Aldi Süd' || s === 'Aldi Nord' ? res.aldiRegion : s))))
      );
      setPlzMsg({
        ok: true,
        text: `${res.postalCode} ${nextCity}${res.state ? ` (${res.state})` : ''} · ${res.aldiRegion}`,
      });
    } catch {
      const region = detectAldiRegion(cleanPlz);
      setSelectedStores((prev) =>
        Array.from(new Set(prev.map((s) => (s === 'Aldi Süd' || s === 'Aldi Nord' ? region : s))))
      );
      setPlzMsg({ ok: true, text: `${region} lokal erkannt.` });
    } finally {
      setPlzBusy(false);
    }
  }

  function handleFinish() {
    const cleanPlz = postalCode.trim() || '85635';
    const region = detectAldiRegion(cleanPlz);
    const adjustedStores = selectedStores.map((s) =>
      s === 'Aldi Süd' || s === 'Aldi Nord' ? region : s
    );
    const uniqueStores = Array.from(new Set(adjustedStores));

    onComplete({
      preferencesPatch: {
        theme,
        onboardingCompleted: true,
        display: structuredClone(DISPLAY_PRESETS[density]),
        photoMode,
        mobileStartTab,
        postalCode: cleanPlz,
        city: city.trim(),
        nearbyAreas: nearbyAreas.trim(),
        radiusKm: Math.max(1, Math.min(50, radiusKm || 10)),
        reweMarketId: reweMarketId.trim(),
        aldiRegion: region,
        locationHint: formatLocationHint(cleanPlz, city.trim(), nearbyAreas.trim(), region),
        selectedStores: uniqueStores,
        defaultShoppingStore,
        includeSnacksInOffers,
        includeNonFoodInOffers,
        offerExclusions: {
          excludedGroups,
          excludedKeywords: preferences.offerExclusions?.excludedKeywords ?? [],
        },
        diet,
        dietaryTags,
        cuisines,
        preferredFoods,
        spiceLevel,
        skillLevel,
        cookingRhythm,
        servings: Math.max(1, Math.min(8, servings || 1)),
        maxPrepMinutes: Math.max(10, Math.min(180, maxPrepMinutes || 30)),
        weekendMaxPrepMinutes: Math.max(15, Math.min(240, weekendMaxPrepMinutes || 60)),
        dislikes: dislikes.trim(),
        adaptivePromptsEnabled,
        storageProfile,
        stockUpStrategy: {
          ...(preferences.stockUpStrategy ?? DEFAULT_STOCK_UP_STRATEGY),
          mode: stockUpMode,
        },
        monthlySavingsGoalEur: Math.max(0, monthlySavingsGoalEur || 0),
        privacy: {
          ...DEFAULT_PRIVACY_PREFERENCES,
          ...(preferences.privacy ?? {}),
          maskAmountsOnHome,
          localOnlyStrict,
          excludeExternalImageEnrichment: localOnlyStrict,
          defaultScope,
        },
        expiryNotifications: {
          enabled: notifyExpiry,
          notifyCritical: true,
          notifySoon: true,
          notifyThaw: true,
          lastNotifiedDate: preferences.expiryNotifications?.lastNotifiedDate,
        },
      },
      equipmentPatch: equipDraft,
      budgetLimits: limitsDraft,
    });
  }

  const activeStepMeta = STEP_META[step] ?? STEP_META[0];
  const isLastStep = step === STEP_META.length - 1;

  const progressPct = Math.round(((step + 1) / STEP_META.length) * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-setup-title"
      className="fixed inset-0 z-50 bg-[#120F14]/92 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-5 overflow-hidden"
    >
      <div className="w-full max-w-3xl rounded-t-2xl sm:rounded-2xl bg-[#1D1620] border border-[#C94B82]/40 border-b-0 sm:border-b shadow-2xl overflow-hidden h-[94dvh] sm:h-auto sm:max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-[#F5EFF3]/10 bg-[#161119] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#DE6B9C] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {step === 0
                  ? 'Willkommen · Kurze Einführung'
                  : `Ersteinrichtung · Schritt ${step} von ${STEP_META.length - 1}`}
              </span>
            </p>
            <h2
              id="intro-setup-title"
              className="font-serif text-lg sm:text-2xl font-medium text-[#F5EFF3] mt-0.5 leading-snug"
            >
              {step === 0 ? 'Schön, dass du bei SparKüche bist!' : 'Mach SparKüche zu deiner Küche'}
            </h2>
            <p className="text-xs text-[#A896A3] mt-0.5 leading-relaxed">
              {step === 0
                ? 'Alle Bereiche kurz erklärt — danach richtest du in etwa einer Minute das Wichtigste ein.'
                : 'Design, Standort, Geschmack & Budget einmal festlegen — später jederzeit änderbar.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Einrichtung überspringen"
            className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-0 sm:px-2.5 rounded-lg border border-[#F5EFF3]/12 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] hover:border-[#C94B82]/40 inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">Später</span>
          </button>
        </div>

        {/* Slim Progress Fill */}
        <div className="h-1 w-full bg-[#120F14] shrink-0" aria-hidden="true">
          <div
            className="h-full bg-[#C94B82] transition-all duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Stepper Bar */}
        <nav
          ref={stepperNavRef}
          aria-label="Schritte der Ersteinrichtung"
          className="px-4 sm:px-5 py-2 border-b border-[#F5EFF3]/[0.08] bg-[#18121B] flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory scroll-smooth shrink-0"
        >
          {STEP_META.map((meta, idx) => {
            const Icon = meta.icon;
            const current = idx === step;
            const done = idx < step;
            return (
              <button
                key={meta.id}
                type="button"
                aria-current={current ? 'step' : undefined}
                onClick={() => setStep(idx)}
                className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 snap-start transition-colors cursor-pointer ${
                  current
                    ? 'bg-[#6D214F] text-[#F5EFF3]'
                    : done
                      ? 'bg-[#6EC494]/15 text-[#6EC494] border border-[#6EC494]/30'
                      : 'text-[#A896A3] hover:text-[#F5EFF3] bg-[#241B28]/60'
                }`}
              >
                {done ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Icon className="w-3.5 h-3.5 shrink-0" />}
                <span>{idx === 0 ? meta.short : `${idx}. ${meta.short}`}</span>
              </button>
            );
          })}
        </nav>

        {/* Step Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 sm:space-y-5 flex-1 min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F5EFF3]">
            <activeStepMeta.icon className="w-4 h-4 text-[#DE6B9C] shrink-0" />
            <span className="truncate">{activeStepMeta.title}</span>
          </div>

          {/* STEP 0: Updated Overview of Finished Areas 1–6 + Household & PWA */}
          {step === 0 && (
            <div className="space-y-3.5 sm:space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#6EC494]">
                    <Home className="w-4 h-4 shrink-0" />
                    <span>1. Heute als Start</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Heutige Gerichte direkt starten, fehlende Zutaten per „+ Liste“ ergänzen und dringende Vorräte rechtzeitig retten.
                  </p>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#DE6B9C]">
                    <Box className="w-4 h-4 shrink-0" />
                    <span>2. Vorrat &amp; Scannen</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Haltbarkeit &amp; geöffnete Packungen im Blick. Lange Kassenbons (mehrere Teilfotos) &amp; Barcodes per Handy scannen — mit Rückgängig/Wiederholen.
                  </p>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#E4B45C]">
                    <ShoppingCart className="w-4 h-4 shrink-0" />
                    <span>3. Plan &amp; Einkauf</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Abwechslungsreiche Wochenpläne, gruppierte Angebote mit App-Preis-Tags (z.&nbsp;B. Lidl Plus) &amp; „Ohne App“-Filter sowie Abteilungs-Checkliste.
                  </p>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#B8C4F0]">
                    <Flame className="w-4 h-4 shrink-0" />
                    <span>4. Kochen &amp; Timer</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Schritt-für-Schritt-Kochmodus mit Multi-Timer, Handy-PiP-Ansicht, Wake-Lock und Umschalter zwischen Metrisch &amp; Imperial.
                  </p>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F5EFF3]">
                    <CalendarDays className="w-4 h-4 text-[#DE6B9C] shrink-0" />
                    <span>5. Budget &amp; Kalender</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Monats- &amp; Quartals-Ausgaben plus Ersparnis im Blick. Optionaler Google-Kalender-Sync direkt in deinen Kalender — ohne App-Push-Flut.
                  </p>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#90C2F0]">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>6. Haushalt &amp; Geräte</span>
                  </div>
                  <p className="text-xs text-[#CFC1CB] leading-relaxed">
                    Paare/WGs nutzen ein gemeinsames Konto &amp; koppeln Handys per QR-Code (<strong className="text-[#F5EFF3]">Haushalt / Privat</strong> umschaltbar). Getrennte Freunde nutzen je eine eigene Einladung.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div className="rounded-xl bg-[#6D214F]/20 border border-[#C94B82]/35 p-3 text-xs text-[#CFC1CB] flex items-start gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#DE6B9C] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-[#F5EFF3]">Als App aufs Handy speichern</p>
                    <p className="text-[11px] leading-relaxed">
                      <strong className="text-[#F5EFF3]">iPhone (Safari):</strong> Teilen → „Zum Home-Bildschirm“.{' '}
                      <strong className="text-[#F5EFF3]">Android (Chrome):</strong> Menü (⋮) → „App installieren“.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-[#161119] border border-[#B8C4F0]/25 p-3 text-xs text-[#CFC1CB] flex items-start gap-2.5">
                  <ChefHat className="w-4 h-4 text-[#B8C4F0] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-[#F5EFF3]">Privat &amp; sicher eingerichtet</p>
                    <p className="text-[11px] leading-relaxed">
                      Dein Benutzername &amp; Passwort bleiben privat. Unter <strong className="text-[#F5EFF3]">Einstellungen → Sicherheit</strong> kannst du jederzeit 2FA aktivieren.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 1: Theme, Density, Photos, Mobile Start */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-medium text-[#CFC1CB] mb-2">
                  1. Farbthema wählen (Vorschau sofort sichtbar)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {THEME_OPTIONS.map((t) => {
                    const selected = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectTheme(t.id)}
                        aria-pressed={selected}
                        className={`rounded-xl border p-3 text-left transition-colors flex items-center gap-3 ${
                          selected
                            ? 'border-[#C94B82] bg-[#6D214F]/25'
                            : 'border-[#F5EFF3]/12 bg-[#18121B] hover:border-[#C94B82]/50'
                        }`}
                      >
                        <span
                          className="w-10 h-10 rounded-lg border border-black/20 shrink-0 flex items-center justify-center"
                          style={{ backgroundColor: t.baseHex }}
                        >
                          <span
                            className="w-5 h-5 rounded-full border border-white/20"
                            style={{ backgroundColor: t.accentHex }}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#F5EFF3] flex items-center justify-between">
                            <span>{t.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-[#DE6B9C]" />}
                          </p>
                          <p className="text-[11px] text-[#A896A3] truncate">{t.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Informationsdichte
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'minimal', label: 'Minimal' },
                        { id: 'standard', label: 'Standard' },
                        { id: 'detailed', label: 'Alle Details' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDensity(d.id)}
                        className={`h-8 px-3 rounded-lg text-xs font-medium ${
                          density === d.id
                            ? 'bg-[#6D214F] text-[#F5EFF3]'
                            : 'bg-[#241B28] text-[#CFC1CB] border border-[#F5EFF3]/10'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-[#F5EFF3]">Produktbilder-Modus</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'Fotos + Studio' },
                        { id: 'real_only', label: 'Nur echte Fotos' },
                        { id: 'icons_only', label: 'Nur Symbole' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPhotoMode(m.id)}
                        className={`h-8 px-3 rounded-lg text-xs font-medium ${
                          photoMode === m.id
                            ? 'bg-[#6D214F] text-[#F5EFF3]'
                            : 'bg-[#241B28] text-[#CFC1CB] border border-[#F5EFF3]/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#F5EFF3]">Handy-Startansicht beim Öffnen unterwegs</p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'shopping', label: 'Einkaufsliste' },
                      { id: 'inventory', label: 'Vorrat' },
                      { id: 'cook', label: 'Kochen' },
                      { id: 'camera', label: 'Kamera & Scan' },
                    ] as Array<{ id: MobileStartTab; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMobileStartTab(opt.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium ${
                        mobileStartTab === opt.id
                          ? 'bg-[#6D214F] text-[#F5EFF3]'
                          : 'bg-[#241B28] text-[#CFC1CB] border border-[#F5EFF3]/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Location & Stores */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 sm:gap-3 items-end">
                <label className="col-span-1 sm:col-span-2 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">PLZ</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                    placeholder="85635"
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <div className="col-span-1 sm:col-span-2">
                  <button
                    type="button"
                    disabled={plzBusy}
                    onClick={() => void handleLookupPlz()}
                    className="w-full h-10 px-2.5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] disabled:opacity-60 text-xs font-semibold text-[#F5EFF3] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span className="whitespace-nowrap">{plzBusy ? 'Prüfe …' : 'PLZ prüfen'}</span>
                  </button>
                </div>
                <label className="col-span-2 sm:col-span-4 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Ort / Stadtteil</span>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="z. B. München / Brunnthal"
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-sm text-[#F5EFF3]"
                  />
                </label>
                <label className="col-span-1 sm:col-span-2 space-y-1 text-xs">
                  <span className="text-[#CFC1CB]">Umkreis (km)</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={radiusKm}
                    onChange={(e) => setRadiusKm(Number(e.target.value) || 10)}
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-sm text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <div className="col-span-1 sm:col-span-2 flex items-end">
                  <div className="w-full h-10 rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 px-2.5 flex items-center justify-center text-xs font-medium text-[#6EC494] whitespace-nowrap">
                    {detectedAldi}
                  </div>
                </div>
              </div>

              {plzMsg && (
                <p role="status" className={`text-xs ${plzMsg.ok ? 'text-[#6EC494]' : 'text-[#E66A6A]'}`}>
                  {plzMsg.text}
                </p>
              )}

              {reweMarkets.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-[#CFC1CB]">Gefundene REWE-Märkte (optional auswählen):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {reweMarkets.map((m) => (
                      <button
                        key={m.marketId}
                        type="button"
                        onClick={() => setReweMarketId(m.marketId)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] text-left transition-colors ${
                          reweMarketId === m.marketId
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#241B28] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {m.name || 'REWE'} ({m.marketId}){m.street ? ` · ${m.street}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Nachbarorte (optional, für bessere Prospektsuche)</span>
                <input
                  type="text"
                  value={nearbyAreas}
                  onChange={(e) => setNearbyAreas(e.target.value)}
                  placeholder="z. B. Ottobrunn, Unterhaching"
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3]"
                />
              </label>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5">
                    <Store className="w-3.5 h-3.5 text-[#DE6B9C]" />
                    Deine bevorzugten Supermärkte ({selectedStores.length} aktiv)
                  </span>
                  <select
                    aria-label="Standard-Markt"
                    value={defaultShoppingStore}
                    onChange={(e) => setDefaultShoppingStore(e.target.value)}
                    className="h-8 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 px-2 text-xs text-[#F5EFF3]"
                  >
                    <option value="">Standard: Automatisch</option>
                    {selectedStores.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_STORES.map((store) => {
                    const active = selectedStores.includes(store);
                    return (
                      <button
                        key={store}
                        type="button"
                        onClick={() => setSelectedStores((prev) => toggleItem(prev, store, 1))}
                        aria-pressed={active}
                        className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#18121B] border-[#F5EFF3]/12 text-[#CFC1CB] hover:text-[#F5EFF3]'
                        }`}
                      >
                        {store}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-2 text-[#CFC1CB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSnacksInOffers}
                      onChange={(e) => setIncludeSnacksInOffers(e.target.checked)}
                      className="accent-[#C94B82]"
                    />
                    Snacks &amp; Getränke in Angeboten zeigen
                  </label>
                  <label className="inline-flex items-center gap-2 text-[#CFC1CB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeNonFoodInOffers}
                      onChange={(e) => setIncludeNonFoodInOffers(e.target.checked)}
                      className="accent-[#C94B82]"
                    />
                    Haushalt &amp; Drogerie (Non-Food) zeigen
                  </label>
                </div>
                <div>
                  <p className="text-[11px] text-[#A896A3] mb-1.5">Angebots-Themen dauerhaft ausblenden:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_EXCLUSION_GROUPS.map((gKey) => {
                      const preset = OFFER_EXCLUSION_PRESETS.find((p) => p.key === gKey);
                      if (!preset) return null;
                      const active = excludedGroups.includes(gKey);
                      return (
                        <button
                          key={gKey}
                          type="button"
                          onClick={() =>
                            setExcludedGroups((prev) =>
                              prev.includes(gKey) ? prev.filter((x) => x !== gKey) : [...prev, gKey]
                            )
                          }
                          className={`h-7 px-2.5 rounded-md text-[11px] border ${
                            active
                              ? 'bg-[#E66A6A]/15 border-[#E66A6A]/45 text-[#F5B5B5]'
                              : 'bg-[#241B28] border-[#F5EFF3]/10 text-[#CFC1CB]'
                          }`}
                        >
                          {active ? '✕ ' : ''}{preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Diet, Taste, Cooking Rhythm & Adaptive Learning */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Ernährungsform</span>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    {DIET_OPTIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Schärfegrad</span>
                  <select
                    value={spiceLevel}
                    onChange={(e) => setSpiceLevel(e.target.value as SpiceLevel)}
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    {SPICE_LEVEL_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Kocherfahrung</span>
                  <select
                    value={skillLevel}
                    onChange={(e) => setSkillLevel(e.target.value as SkillLevel)}
                    className="w-full h-10 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    {SKILL_LEVEL_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                <label className="space-y-1 col-span-2">
                  <span className="text-[#CFC1CB]">Kochrhythmus</span>
                  <select
                    value={cookingRhythm}
                    onChange={(e) => setCookingRhythm(e.target.value as CookingRhythm)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    {(Object.keys(COOKING_RHYTHM_LABELS) as CookingRhythm[]).map((r) => (
                      <option key={r} value={r}>{COOKING_RHYTHM_LABELS[r].label}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Standard-Portionen</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={servings}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      if (!Number.isNaN(parsed)) setServings(Math.max(1, Math.min(12, parsed)));
                    }}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3] tabular-nums"
                  />
                  <span className="block text-[10px] text-[#A896A3]">
                    Standard für Wochenplan
                  </span>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Max. Min (Werktag)</span>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    step={5}
                    value={maxPrepMinutes}
                    onChange={(e) => setMaxPrepMinutes(Number(e.target.value) || 30)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3] tabular-nums"
                  />
                </label>
              </div>

              <div>
                <p className="text-xs font-medium text-[#CFC1CB] mb-1.5">Lieblingsküchen &amp; Stil</p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_CUISINES.map((c) => {
                    const active = cuisines.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCuisines((prev) => toggleItem(prev, c))}
                        className={`h-7 px-2.5 rounded-lg text-xs border ${
                          active
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#18121B] border-[#F5EFF3]/12 text-[#CFC1CB]'
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#CFC1CB] mb-1.5">Unverträglichkeiten &amp; Ernährungs-Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {DIETARY_TAG_OPTIONS.slice(0, 12).map((tag) => {
                    const active = dietaryTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setDietaryTags((prev) => toggleItem(prev, tag))}
                        className={`h-7 px-2.5 rounded-md text-[11px] border ${
                          active
                            ? 'bg-[#6D214F] border-[#C94B82] text-[#F5EFF3]'
                            : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#CFC1CB] mb-1.5">Gerne im Vorrat / auf dem Teller</p>
                <div className="flex flex-wrap gap-1.5">
                  {PREFERRED_FOOD_GROUPS.flatMap((g) => g.items.slice(0, 4)).map((food) => {
                    const active = preferredFoods.includes(food);
                    return (
                      <button
                        key={food}
                        type="button"
                        onClick={() => setPreferredFoods((prev) => toggleItem(prev, food))}
                        className={`h-7 px-2.5 rounded-md text-[11px] border ${
                          active
                            ? 'bg-[#6EC494]/20 border-[#6EC494]/50 text-[#6EC494]'
                            : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        {food}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Abneigungen / No-Gos (kommagetrennt)</span>
                  <input
                    type="text"
                    value={dislikes}
                    onChange={(e) => setDislikes(e.target.value)}
                    placeholder="z. B. Koriander, Oliven, Rosinen"
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Max. Kochzeit Wochenende (Min.)</span>
                  <input
                    type="number"
                    min={15}
                    max={240}
                    step={5}
                    value={weekendMaxPrepMinutes}
                    onChange={(e) => setWeekendMaxPrepMinutes(Number(e.target.value) || 60)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
              </div>

              <label className="rounded-xl bg-[#18121B] border border-[#F5EFF3]/10 p-3 flex items-start justify-between gap-3 cursor-pointer text-xs">
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Mitlernende Vorlieben aktivieren</p>
                  <p className="text-[11px] text-[#A896A3] mt-0.5">
                    SparKüche merkt sich lokal, was du oft kochst oder tauschst, und schlägt Änderungen erst nach Rückfrage vor.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={adaptivePromptsEnabled}
                  onChange={(e) => setAdaptivePromptsEnabled(e.target.checked)}
                  className="mt-0.5 accent-[#C94B82] shrink-0"
                />
              </label>
            </div>
          )}

          {/* STEP 4: Equipment & Storage Strategy */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-[#CFC1CB] mb-2">
                  Verfügbare Küchengeräte (filtert Rezepte automatisch)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {QUICK_EQUIPMENT_ITEMS.map((item) => {
                    const active = Boolean(equipDraft[item]);
                    return (
                      <label
                        key={item}
                        className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 cursor-pointer ${
                          active
                            ? 'bg-[#6D214F]/25 border-[#C94B82]/50 text-[#F5EFF3]'
                            : 'bg-[#18121B] border-[#F5EFF3]/10 text-[#CFC1CB]'
                        }`}
                      >
                        <span className="truncate">{item}</span>
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() =>
                            setEquipDraft((prev) => ({ ...prev, [item]: !prev[item] }))
                          }
                          className="accent-[#C94B82]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Vorratsschrank</span>
                  <select
                    value={storageProfile.dry}
                    onChange={(e) =>
                      setStorageProfile((prev) => ({
                        ...prev,
                        dry: e.target.value as 'small' | 'medium' | 'large',
                      }))
                    }
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    <option value="small">Klein</option>
                    <option value="medium">Mittel</option>
                    <option value="large">Groß</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Kühlschrank</span>
                  <select
                    value={storageProfile.fridge}
                    onChange={(e) =>
                      setStorageProfile((prev) => ({
                        ...prev,
                        fridge: e.target.value as 'small' | 'medium' | 'large',
                      }))
                    }
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    <option value="small">Klein</option>
                    <option value="medium">Mittel</option>
                    <option value="large">Groß</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Gefrierfach</span>
                  <select
                    value={storageProfile.freezer}
                    onChange={(e) =>
                      setStorageProfile((prev) => ({
                        ...prev,
                        freezer: e.target.value as keyof typeof STORAGE_TIER_LABELS,
                      }))
                    }
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    {(Object.keys(STORAGE_TIER_LABELS) as Array<keyof typeof STORAGE_TIER_LABELS>).map((k) => (
                      <option key={k} value={k}>{STORAGE_TIER_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-[#CFC1CB]">Angebots-Vorratstrategie im Wochenplan</span>
                <select
                  value={stockUpMode}
                  onChange={(e) => setStockUpMode(e.target.value as StockUpMode)}
                  className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                >
                  <option value="balanced">Ausgewogen (empfohlen)</option>
                  <option value="aggressive_dry">Stark auf Trockenvorrat bei guten Rabatten</option>
                  <option value="minimal">Zurückhaltend (nur direkter Bedarf)</option>
                  <option value="off">Aus (nie auf Vorrat kaufen)</option>
                </select>
              </label>
            </div>
          )}

          {/* STEP 5: Budget & Privacy */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {BUDGET_CATEGORIES.map((cat) => (
                  <label key={cat} className="space-y-1">
                    <span className="text-[#CFC1CB]">{cat} (€/Monat)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      step={5}
                      value={limitsDraft[cat] ?? 0}
                      onChange={(e) =>
                        setLimitsDraft((prev) => ({
                          ...prev,
                          [cat]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3] tabular-nums"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Monatliches Sparziel (€)</span>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step={5}
                    value={monthlySavingsGoalEur}
                    onChange={(e) => setMonthlySavingsGoalEur(Number(e.target.value) || 0)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-3 text-xs text-[#F5EFF3] tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#CFC1CB]">Standard-Bereich (Haushalt / Privat)</span>
                  <select
                    value={defaultScope}
                    onChange={(e) => setDefaultScope(e.target.value as ScopeMode)}
                    className="w-full h-9 rounded-lg bg-[#241B28] border border-[#F5EFF3]/14 px-2.5 text-[#F5EFF3]"
                  >
                    <option value="household">Haushalt (geteilt)</option>
                    <option value="private">Privat</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 flex items-start justify-between gap-2 cursor-pointer">
                  <div>
                    <p className="font-semibold text-[#F5EFF3]">Diskret-Modus auf Startseite</p>
                    <p className="text-[11px] text-[#A896A3]">Euro-Beträge als „••• €“ verbergen.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={maskAmountsOnHome}
                    onChange={(e) => setMaskAmountsOnHome(e.target.checked)}
                    className="mt-0.5 accent-[#C94B82]"
                  />
                </label>

                <label className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 flex items-start justify-between gap-2 cursor-pointer">
                  <div>
                    <p className="font-semibold text-[#F5EFF3]">Strikter Lokal-Bildmodus</p>
                    <p className="text-[11px] text-[#A896A3]">Nur lokale Studio-Fotos, kein OpenFoodFacts-Abruf.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={localOnlyStrict}
                    onChange={(e) => setLocalOnlyStrict(e.target.checked)}
                    className="mt-0.5 accent-[#C94B82]"
                  />
                </label>
              </div>

              <label className="rounded-lg bg-[#18121B] border border-[#F5EFF3]/10 p-3 flex items-start justify-between gap-2 cursor-pointer text-xs">
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Tägliche Ablauf- &amp; Auftau-Hinweise</p>
                  <p className="text-[11px] text-[#A896A3]">Erinnert im Browser an kritische MHD-Artikel &amp; Gefrier-Reste.</p>
                </div>
                <input
                  type="checkbox"
                  checked={notifyExpiry}
                  onChange={(e) => setNotifyExpiry(e.target.checked)}
                  className="mt-0.5 accent-[#C94B82]"
                />
              </label>

              <div className="rounded-xl bg-[#6D214F]/20 border border-[#C94B82]/35 p-3.5 text-xs text-[#CFC1CB] flex items-center gap-3">
                <ChefHat className="w-5 h-5 text-[#DE6B9C] shrink-0" />
                <div>
                  <p className="font-semibold text-[#F5EFF3]">Alles bereit!</p>
                  <p className="text-[11px] text-[#CFC1CB] mt-0.5">
                    {postalCode} {city || 'Standort'} · {selectedStores.length} Märkte · {THEME_OPTIONS.find((t) => t.id === theme)?.label} · Monatsbudget {limitsDraft['Kochen & Grundnahrungsmittel']} €
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5 border-t border-[#F5EFF3]/10 bg-[#161119] flex items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => (step > 0 ? setStep((s) => s - 1) : onSkip())}
            className="h-10 px-3.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 text-xs font-medium text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {step > 0 ? (
              <>
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Zurück</span>
              </>
            ) : (
              <span>Direkt starten</span>
            )}
          </button>

          <div className="flex items-center gap-2 min-w-0">
            {!isLastStep ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEP_META.length - 1, s + 1))}
                className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <span>{step === 0 ? 'Kurz einrichten' : 'Weiter'}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="h-10 px-4 sm:px-5 rounded-lg bg-[#6D214F] hover:bg-[#82285f] text-xs font-semibold text-[#F5EFF3] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Abschließen</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

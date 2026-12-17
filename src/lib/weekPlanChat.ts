import { prepareOptimizedPlanContext, validateProposedPlanDays } from './plannerContext';
import { DEFAULT_MEAL_SLOTS, DEFAULT_WORK_SCHEDULE } from './plannerLogic';
import {
  generateGuidedMealPlan,
  replanSingleDay,
} from './smartPlanner';
import { isItemUrgentOrCriticalFood } from './stock';
import type {
  CalendarDayEntry,
  CookedComponent,
  ExcludedRule,
  InventoryItem,
  MealPlan,
  MealPlanChatMessage,
  MealPlanDay,
  StapleRule,
  UserPreferences,
  WeeklyOffer,
} from './types';

export interface WeekPlanChatReply {
  reply: string;
  followUpChips: string[];
  weekSummary?: string;
  proposedDays?: MealPlanDay[];
  shoppingSuggestions?: Array<{ item: string; store?: string; note?: string }>;
  usedLocalFallback?: boolean;
}

export interface WeekPlanChatContextInput {
  todayIso: string;
  mealPlan: MealPlan;
  inventory: InventoryItem[];
  offers: WeeklyOffer[];
  preferences: UserPreferences;
  excludedRules: ExcludedRule[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  stapleRules?: StapleRule[];
  equipment?: Record<string, boolean>;
}

function buildSmartLocalPlanFallback(
  userMessage: string,
  history: MealPlanChatMessage[],
  ctx: WeekPlanChatContextInput
): WeekPlanChatReply {
  const low = userMessage.toLowerCase();
  const urgentItems = ctx.inventory.filter((i) => isItemUrgentOrCriticalFood(i));
  const urgentNames = urgentItems.slice(0, 6).map((i) => i.name);

  const wantsProposal =
    history.length >= 1 ||
    /(plan|vorschlag|entwurf|woche|kochen|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|schnell|vorrat|rest|günstig|vegetar|vegan|asia)/i.test(
      low
    );

  if (history.length === 0 && !/(entwurf|plan|vorschlag|mach mal|erstell|generier)/i.test(low)) {
    const urgentHint =
      urgentNames.length > 0
        ? `Im Vorrat sollten bald weg: ${urgentNames.slice(0, 4).join(', ')}. `
        : '';
    return {
      reply: `${urgentHint}Wie sieht deine Woche zeitlich aus — an welchen Tagen möchtest du schnell kochen (< 25 Min.), wo darf vorgekocht werden, und gibt es Tage ohne Kochen?`,
      followUpChips: [
        'Mo–Do schnell (< 25 Min.), Fr–So entspannt',
        'Dringende Vorräte zuerst verbrauchen',
        'Vorkochen für 2–3 Tage (Meal-Prep)',
        'Kompletten Entwurf für alle 7 Tage zeigen',
      ],
      usedLocalFallback: true,
    };
  }

  const maxMinutesHint = /schnell|20|25|wenig zeit|unter der woche/i.test(low) ? 25 : ctx.preferences.maxPrepMinutes || 35;
  const calByDate = new Map(ctx.calendarDays.map((d) => [d.dateIso, d]));

  const weekdayMentions: Array<[number, RegExp]> = [
    [0, /\bmontag\b/i],
    [1, /\bdienstag\b/i],
    [2, /\bmittwoch\b/i],
    [3, /\bdonnerstag\b/i],
    [4, /\bfreitag\b/i],
    [5, /\bsamstag\b/i],
    [6, /\bsonntag\b/i],
  ];
  const mentionedIndices = weekdayMentions.filter(([, rx]) => rx.test(low)).map(([idx]) => idx);
  const targetIndices =
    mentionedIndices.length > 0 && !wantsProposal
      ? mentionedIndices
      : mentionedIndices.length > 0 && /nur|tausche|ändere|ersetz/i.test(low)
        ? mentionedIndices
        : ctx.mealPlan.days.map((_, idx) => idx);

  const effectivePreferences: UserPreferences = {
    ...ctx.preferences,
    maxPrepMinutes: Math.min(ctx.preferences.maxPrepMinutes || 35, maxMinutesHint),
    strictBudgetEnforcement: /budget|günstig|sparen|eng/i.test(low)
      ? true
      : ctx.preferences.strictBudgetEnforcement,
  };

  if (targetIndices.length === ctx.mealPlan.days.length && ctx.mealPlan.days.length >= 3) {
    const hasMeals = ctx.mealPlan.days.some((d) => Boolean(d.mealTitle) || (d.slots?.length ?? 0) > 0);
    const existingFirstIso = ctx.mealPlan.days[0]?.dateIso;
    const startIso =
      hasMeals && existingFirstIso && existingFirstIso >= ctx.todayIso
        ? existingFirstIso
        : ctx.todayIso;
    const generated = generateGuidedMealPlan({
      startDateIso: startIso,
      planDaysCount: ctx.mealPlan.days.length,
      planBudgetEur: ctx.mealPlan.planBudgetEur ?? 45,
      slotConfigs: ctx.preferences.mealSlots ?? DEFAULT_MEAL_SLOTS,
      workSchedule: ctx.preferences.workSchedule ?? DEFAULT_WORK_SCHEDULE,
      calendarDays: ctx.calendarDays,
      inventory: ctx.inventory,
      offers: ctx.offers,
      preferences: effectivePreferences,
      excludedRules: ctx.excludedRules,
      cookedComponents: ctx.cookedComponents,
      stapleRules: ctx.stapleRules,
      equipment: ctx.equipment,
      todayIso: ctx.todayIso,
    });
    return {
      reply: `Ich habe einen kompletten ${generated.days.length}-Tage-Plan mit Frühstück, Mittag & Abendessen auf Basis deiner Vorräte, Angebote und Lieblingsmärkte erstellt (${generated.estimatedTotalEur.toFixed(2).replace('.', ',')} €).`,
      followUpChips: [
        'Entwurf so übernehmen',
        'Montag & Dienstag noch schneller (< 15 Min)',
        'Budget enger halten',
        'Mehr asiatische Gerichte einplanen',
      ],
      weekSummary: generated.weekSummary,
      proposedDays: generated.days,
      usedLocalFallback: true,
    };
  }

  let workingPlan = ctx.mealPlan;
  const proposedDays: MealPlanDay[] = [];
  for (const idx of targetIndices) {
    const baseDay = workingPlan.days[idx];
    if (!baseDay) continue;
    const cal = calByDate.get(baseDay.dateIso);
    if (cal?.skipStorageConsumption || cal?.dayMode === 'away' || cal?.dayMode === 'eating_out') {
      proposedDays.push({
        ...baseDay,
        mealTitle: '',
        prepTime: '',
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
        slots: [],
        note: cal.note || 'Auswärts / kein Kochen geplant',
      });
      continue;
    }

    const res = replanSingleDay({
      mealPlan: workingPlan,
      dayIndex: idx,
      extraAvoidTitle: baseDay.mealTitle,
      inventory: ctx.inventory,
      offers: ctx.offers,
      preferences: effectivePreferences,
      equipment: ctx.equipment,
      excludedRules: ctx.excludedRules,
      calendarDays: ctx.calendarDays,
      cookedComponents: ctx.cookedComponents,
      stapleRules: ctx.stapleRules,
      todayIso: ctx.todayIso,
    });
    workingPlan = res.mealPlan;
    if (res.replacedDay) {
      proposedDays.push(res.replacedDay);
    }
  }

  return {
    reply:
      proposedDays.length === 1
        ? `Ich habe für ${proposedDays[0].day} „${proposedDays[0].mealTitle}“ (${proposedDays[0].prepTime}) vorbereitet — nutzt ${proposedDays[0].usedFromPantry.slice(0, 3).join(', ') || 'deinen Vorrat'}. Soll ich das so übernehmen oder etwas anderes suchen?`
        : `Hier ist ein erster Vorschlag für ${proposedDays.length} Tage passend zu deinen Vorräten${urgentNames.length > 0 ? ` (${urgentNames.slice(0, 3).join(', ')})` : ''}. Welche Tage sollen wir noch anpassen?`,
    followUpChips: [
      'Entwurf so übernehmen',
      'Montag & Dienstag noch schneller (< 20 Min)',
      'Freitag vegetarisch oder Reste-Tag',
      'Mehr asiatische Gerichte einplanen',
    ],
    weekSummary: `Abgestimmter Wochenentwurf mit Fokus auf vorhandene Vorräte (${proposedDays.filter((d) => d.mealTitle).length} Kochtage).`,
    proposedDays: validateProposedPlanDays(proposedDays, ctx),
    usedLocalFallback: true,
  };
}

let cachedLocalLlmAvailable: boolean | null = null;

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

export function shouldUseConversationalLlm(message: string, historyLength: number): boolean {
  const low = message.trim().toLowerCase();
  if (!low) return false;
  // Clear structured week/day replan commands are handled faster & deterministically without an LLM
  const structuredCommand =
    /(entwurf|plan|vorschlag|wochenplan|woche|übernehm|uebernehm|mach mal|erstell|generier|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|schneller|wenig zeit|<\s*\d+\s*min|budget|günstig|sparen|eng|vorrat|rest|tausche|ersetz|änder|aender|vorkoch|meal-?prep)/i;
  if (structuredCommand.test(low)) return false;
  // First short non-question turns can also be answered deterministically without spinning up an LLM
  if (historyLength === 0 && !low.includes('?')) return false;
  // Open-ended conversational cooking/planning questions may optionally consult local Ollama if running
  return /(\?|warum|wieso|wie könnte|wie kann|idee|tipp|empfehl|kombinier|was passt|alternative)/i.test(
    low
  );
}

async function isLocalOllamaChatAvailable(): Promise<boolean> {
  if (cachedLocalLlmAvailable !== null) {
    return cachedLocalLlmAvailable;
  }
  try {
    const res = await fetch('/api/llm/status', {
      cache: 'no-store',
      signal: createTimeoutSignal(4500),
    });
    if (!res.ok) {
      cachedLocalLlmAvailable = false;
      return false;
    }
    const status = (await res.json()) as { localLlmAvailable?: boolean; provider?: string };
    const available = Boolean(status.localLlmAvailable && status.provider === 'ollama-local');
    cachedLocalLlmAvailable = available;
    return available;
  } catch {
    cachedLocalLlmAvailable = false;
    return false;
  }
}

export async function sendWeekPlanChatMessage(
  message: string,
  history: MealPlanChatMessage[],
  ctx: WeekPlanChatContextInput
): Promise<WeekPlanChatReply> {
  if (!shouldUseConversationalLlm(message, history.length)) {
    return buildSmartLocalPlanFallback(message, history, ctx);
  }

  const localLlmReady = await isLocalOllamaChatAvailable();
  if (!localLlmReady) {
    return buildSmartLocalPlanFallback(message, history, ctx);
  }

  const optimized = prepareOptimizedPlanContext({ ...ctx, userWish: message });

  try {
    const res = await fetch('/api/meal-plan/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: createTimeoutSignal(25000),
      body: JSON.stringify({
        message,
        history: history.slice(-10).map((m) => ({ role: m.role, text: m.text })),
        context: {
          todayIso: ctx.todayIso,
          mealPlan: {
            weekKey: ctx.mealPlan.weekKey,
            estimatedTotalEur: ctx.mealPlan.estimatedTotalEur,
            days: ctx.mealPlan.days.map((d) => ({
              day: d.day,
              dateIso: d.dateIso,
              scheduleType: d.scheduleType,
              mealTitle: d.mealTitle,
              slotsSummary: (d.slots ?? []).map((s) => `${s.label}:${s.title}`).join(' | '),
            })),
          },
          inventory: optimized.urgentInventory,
          offers: optimized.relevantOffers,
          preScoredIdeas: optimized.preScoredIdeas,
          enabledSlots: optimized.enabledSlots,
          favoritePlaces: optimized.favoritePlaces,
          lockedCalendarDays: optimized.lockedCalendarDays,
          preferences: {
            diet: ctx.preferences.diet,
            servings: ctx.preferences.servings,
            maxPrepMinutes: ctx.preferences.maxPrepMinutes,
            weekendMaxPrepMinutes: ctx.preferences.weekendMaxPrepMinutes,
            cuisines: ctx.preferences.cuisines,
            cookingStyles: ctx.preferences.cookingStyles,
            preferredFoods: ctx.preferences.preferredFoods,
            dislikes: ctx.preferences.dislikes,
            cookingRhythm: ctx.preferences.cookingRhythm,
            planLeftovers: ctx.preferences.planLeftovers,
            selectedStores: ctx.preferences.selectedStores,
            dietaryTags: optimized.dietaryTags,
            favoriteDairyMilk: optimized.favoriteDairyMilk,
            favoriteCheeses: optimized.favoriteCheeses,
            occasionRules: optimized.occasionRules,
          },
          excludedItems: optimized.activeExclusions,
          calendarDays: ctx.calendarDays.map((c) => ({
            dateIso: c.dateIso,
            dayMode: c.dayMode,
            dayScheduleType: c.dayScheduleType,
            servings: c.servings,
            skipStorageConsumption: c.skipStorageConsumption,
            plannedTitle: c.plannedTitle,
            note: c.note,
          })),
          cookedComponents: optimized.availableComponents,
        },
      }),
    });
    if (!res.ok) {
      return buildSmartLocalPlanFallback(message, history, ctx);
    }
    const data = (await res.json()) as Partial<WeekPlanChatReply>;
    if (!data || typeof data.reply !== 'string') {
      return buildSmartLocalPlanFallback(message, history, ctx);
    }
    const validatedDays =
      Array.isArray(data.proposedDays) && data.proposedDays.length > 0
        ? validateProposedPlanDays(data.proposedDays, ctx)
        : undefined;
    return {
      reply: data.reply,
      followUpChips: Array.isArray(data.followUpChips) ? data.followUpChips.slice(0, 4) : [],
      weekSummary: typeof data.weekSummary === 'string' ? data.weekSummary : undefined,
      proposedDays: validatedDays,
      shoppingSuggestions: Array.isArray(data.shoppingSuggestions) ? data.shoppingSuggestions : undefined,
      usedLocalFallback: false,
    };
  } catch {
    return buildSmartLocalPlanFallback(message, history, ctx);
  }
}

export function mergeProposedDaysIntoMealPlan(
  currentPlan: MealPlan,
  proposedDays: MealPlanDay[],
  weekSummary?: string
): MealPlan {
  const nextDays = [...currentPlan.days];
  for (const prop of proposedDays) {
    const idxByDate = nextDays.findIndex((d) => d.dateIso && prop.dateIso && d.dateIso === prop.dateIso);
    const idxByDay = nextDays.findIndex(
      (d) => d.day.toLowerCase() === (prop.day || '').trim().toLowerCase()
    );
    const targetIdx = idxByDate >= 0 ? idxByDate : idxByDay;
    if (targetIdx >= 0) {
      const existing = nextDays[targetIdx];
      nextDays[targetIdx] = {
        day: existing.day || prop.day,
        dateIso: existing.dateIso || prop.dateIso,
        scheduleType: prop.scheduleType ?? existing.scheduleType,
        mealTitle: prop.mealTitle ?? '',
        prepTime: prop.prepTime ?? '',
        servings: Math.max(1, Number(prop.servings) || existing.servings || 1),
        estimatedCostEur: Math.max(0, Number(prop.estimatedCostEur) || 0),
        storeHint: prop.storeHint ?? '',
        usedFromPantry: Array.isArray(prop.usedFromPantry) ? prop.usedFromPantry : [],
        buyItems: Array.isArray(prop.buyItems) ? prop.buyItems : [],
        note: prop.note,
        slots: Array.isArray(prop.slots) ? prop.slots : existing.slots,
        dailyNutrientSummary: prop.dailyNutrientSummary ?? existing.dailyNutrientSummary,
      };
    } else {
      nextDays.push(prop);
    }
  }
  const estimatedTotalEur = Math.round(
    nextDays.reduce((sum, d) => sum + (Number(d.estimatedCostEur) || 0), 0) * 100
  ) / 100;
  return {
    ...currentPlan,
    weekSummary: weekSummary || currentPlan.weekSummary,
    estimatedTotalEur,
    days: nextDays,
  };
}

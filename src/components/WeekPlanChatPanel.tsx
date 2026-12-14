import React, { useRef, useState } from 'react';
import { Check, Loader2, MessageSquare, RotateCcw, Send, ShoppingCart, Sparkles } from 'lucide-react';
import { formatEur } from '../lib/domain';
import { isItemUrgentOrCriticalFood } from '../lib/stock';
import { sendWeekPlanChatMessage, type WeekPlanChatContextInput } from '../lib/weekPlanChat';
import type { MealPlanChatMessage, MealPlanDay } from '../lib/types';

interface WeekPlanChatPanelProps {
  messages: MealPlanChatMessage[];
  context: WeekPlanChatContextInput;
  compact?: boolean;
  onAppendMessages: (nextMsgs: MealPlanChatMessage[]) => void;
  onResetChat: () => void;
  onApplyProposedDays: (
    msgId: string,
    days: MealPlanDay[],
    summary?: string,
    alsoAddShopping?: boolean
  ) => void;
}

const STARTER_PROMPTS = [
  'Lass uns gemeinsam die Woche planen — frag mich, was ansteht!',
  'Dringende Vorräte zuerst verbrauchen',
  'Mo–Do schnell (< 25 Min.), am Wochenende entspannt kochen',
  'Angebote dieser Woche mit einbeziehen',
];

export const WeekPlanChatPanel: React.FC<WeekPlanChatPanelProps> = ({
  messages,
  context,
  compact = false,
  onAppendMessages,
  onResetChat,
  onApplyProposedDays,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const urgentCount = context.inventory.filter((i) =>
    isItemUrgentOrCriticalFood(i, { includeOpen: false })
  ).length;

  async function handleSend(textRaw: string) {
    const clean = textRaw.trim();
    if (!clean || sending) return;
    setDraft('');
    const nowIso = new Date().toISOString();
    const userMsg: MealPlanChatMessage = {
      id: `chat-u-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: nowIso,
    };
    const nextHistory = [...messages, userMsg];
    onAppendMessages([userMsg]);
    setSending(true);
    try {
      const reply = await sendWeekPlanChatMessage(clean, nextHistory, context);
      const assistantMsg: MealPlanChatMessage = {
        id: `chat-a-${Date.now() + 1}`,
        role: 'assistant',
        text: reply.reply,
        createdAt: new Date().toISOString(),
        followUpChips: reply.followUpChips,
        proposedDays: reply.proposedDays,
        proposedSummary: reply.weekSummary,
        shoppingSuggestions: reply.shoppingSuggestions,
      };
      onAppendMessages([assistantMsg]);
      window.setTimeout(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      }, 60);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="rounded-xl bg-[#1D1620] border border-[#C94B82]/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#6D214F]/60 border border-[#C94B82]/40 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-[#DE6B9C]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#F5EFF3] truncate">
              Wochenplan-Gespräch
            </h2>
            <p className="text-[11px] text-[#A896A3] truncate">
              {urgentCount > 0
                ? `${urgentCount} Vorräte mit baldiger Fälligkeit · ${context.offers.length} Angebote im Blick`
                : `${context.inventory.length} Vorräte & ${context.offers.length} Angebote im Blick`}
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onResetChat}
            className="h-8 px-2.5 rounded-lg border border-[#F5EFF3]/12 bg-[#161119] hover:border-[#C94B82]/50 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            Neu starten
          </button>
        )}
      </div>

      {messages.length === 0 ? (
        <div className="rounded-lg bg-[#161119] border border-[#F5EFF3]/[0.07] p-3.5 space-y-2.5">
          <p className="text-xs text-[#CFC1CB] leading-relaxed">
            Erzähl mir, worauf du diese Woche Lust hast, an welchen Tagen wenig Zeit ist oder welche Vorräte
            weg sollen — wir entwickeln den Wochenplan gemeinsam Schritt für Schritt.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => void handleSend(prompt)}
                className="text-left px-2.5 py-1.5 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/60 text-[11px] text-[#F5EFF3] transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          className={`space-y-3 overflow-y-auto pr-1 ${compact ? 'max-h-[340px]' : 'max-h-[420px]'}`}
        >
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}>
                <div
                  className={`max-w-[92%] sm:max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    isUser
                      ? 'bg-[#6D214F] text-[#FAF5F8] border border-[#C94B82]/40'
                      : 'bg-[#161119] text-[#F5EFF3] border border-[#F5EFF3]/10'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>

                  {!isUser && Array.isArray(msg.proposedDays) && msg.proposedDays.length > 0 && (
                    <div className="mt-2.5 rounded-lg bg-[#1D1620] border border-[#C94B82]/35 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#DE6B9C] inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          Plan-Vorschlag ({msg.proposedDays.length}{' '}
                          {msg.proposedDays.length === 1 ? 'Tag' : 'Tage'})
                        </span>
                        {msg.appliedAt && (
                          <span className="text-[10px] font-semibold text-[#6EC494] inline-flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            Übernommen
                          </span>
                        )}
                      </div>
                      <ul className="divide-y divide-[#F5EFF3]/[0.06] text-[11px]">
                        {msg.proposedDays.map((pd) => (
                          <li key={`${msg.id}-${pd.dateIso}-${pd.day}`} className="py-1.5 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-[#F5EFF3]">{pd.day}:</span>{' '}
                              <span className={pd.mealTitle ? 'text-[#F5EFF3]' : 'text-[#A896A3] italic'}>
                                {pd.mealTitle || pd.note || 'Kein Kochen / Auswärts'}
                              </span>
                              {pd.usedFromPantry.length > 0 && (
                                <p className="text-[10px] text-[#6EC494] truncate">
                                  Vorrat: {pd.usedFromPantry.join(', ')}
                                </p>
                              )}
                              {pd.buyItems.length > 0 && (
                                <p className="text-[10px] text-[#CFC1CB] truncate">
                                  Einkauf: {pd.buyItems.join(', ')}
                                </p>
                              )}
                            </div>
                            {pd.mealTitle && (
                              <span className="text-[10px] text-[#A896A3] tabular-nums shrink-0">
                                {pd.prepTime}
                                {pd.estimatedCostEur > 0 ? ` · ${formatEur(pd.estimatedCostEur)}` : ''}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onApplyProposedDays(msg.id, msg.proposedDays!, msg.proposedSummary, false)
                          }
                          className="h-8 px-3 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] text-[11px] font-semibold text-[#FAF5F8] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          {msg.appliedAt ? 'Erneut übernehmen' : 'In Wochenplan übernehmen'}
                        </button>
                        {msg.proposedDays.some((d) => d.buyItems.length > 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              onApplyProposedDays(msg.id, msg.proposedDays!, msg.proposedSummary, true)
                            }
                            className="h-8 px-3 rounded-lg bg-[#241B28] border border-[#6EC494]/45 hover:bg-[#6EC494]/15 text-[11px] font-semibold text-[#6EC494] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            Plan + Einkaufsliste übernehmen
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {!isUser && Array.isArray(msg.followUpChips) && msg.followUpChips.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.followUpChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSend(chip)}
                        className="px-2.5 py-1 rounded-lg bg-[#241B28] border border-[#F5EFF3]/12 hover:border-[#C94B82]/55 text-[11px] text-[#CFC1CB] hover:text-[#F5EFF3] cursor-pointer"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {sending && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#161119] border border-[#F5EFF3]/10 px-3 py-2 text-xs text-[#CFC1CB]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DE6B9C]" />
              Planungsidee wird abgestimmt …
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(draft);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={sending}
          placeholder="z. B. „Dienstag habe ich nur 15 Min., Mittwoch soll der Tofu weg …“"
          className="flex-1 min-w-0 h-10 rounded-lg bg-[#120F14] border border-[#F5EFF3]/15 px-3 text-xs text-[#F5EFF3] placeholder:text-[#A896A3] focus:outline-none focus:border-[#C94B82]"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          aria-label="Nachricht senden"
          className="h-10 px-3.5 rounded-lg bg-[#C94B82] hover:bg-[#d65a90] disabled:opacity-45 text-xs font-semibold text-[#FAF5F8] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Senden</span>
        </button>
      </form>
    </section>
  );
};

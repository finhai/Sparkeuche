/**
 * Semantic category color contract for SparKüche.
 *
 * Theme Color-Theory Rules (apply to every current & future theme in `src/index.css`):
 * 1. 60-30-10 balance:
 *    - 60% neutral background surfaces (`--sk-bg-base`, `--sk-bg-sub`, `--sk-bg-card`)
 *    - 30% structural UI chrome & text (`--sk-bg-elev`, `--sk-ink`, `--sk-ink-muted`)
 *    - 10% semantic category accents below (borders, icons, soft tints, badges)
 * 2. One fixed meaning per hue across Desktop & Mobile:
 *    - `pantry`   (Fresh Green) : food items, inventory stock, freshness, 0-EUR pantry meals
 *    - `recipe`   (Berry Rose)  : recipes, meal slots, cooking steps, active day selection
 *    - `shopping` (Sky Blue)    : supermarkets, planned shopping trips, missing buy items, checklist
 *    - `warning`  (Warm Amber)  : expiry alerts, drafts (`Entwurf`), soft-locks, unapplied plan diffs
 *    - `meta`     (Soft Slate)  : neutral times, servings, distances, weekday rhythm
 * 3. Contrast & collision rules for future themes:
 *    - Foreground token vs `--sk-bg-card` must meet WCAG AA (>= 4.5:1 for text, >= 3:1 for icons/borders).
 *    - Keep minimum ~35° hue separation between `pantry`, `recipe`, `shopping`, and `warning`.
 *      (Example: on `forest`, `recipe` stays Berry Rose; on `midnight`, `shopping` shifts to Cyan-Blue.)
 */

export type SemanticCategory = 'pantry' | 'recipe' | 'shopping' | 'warning' | 'meta';

export interface SemanticCategoryMeta {
  label: string;
  description: string;
  cssColorVar: string;
  /** Tailwind classes wired directly to CSS custom properties for automatic theming */
  textClass: string;
  borderClass: string;
  leftAccentClass: string;
  softBgClass: string;
  badgeClass: string;
}

export const SEMANTIC_CATEGORIES: Record<SemanticCategory, SemanticCategoryMeta> = {
  pantry: {
    label: 'Vorrat & Frische',
    description: 'Lebensmittel, vorhandene Mengen & 0-€-Vorratsnutzung',
    cssColorVar: 'var(--sk-cat-pantry)',
    textClass: 'text-[var(--sk-cat-pantry)]',
    borderClass: 'border-[var(--sk-cat-pantry-border)]',
    leftAccentClass: 'border-l-[var(--sk-cat-pantry)]',
    softBgClass: 'bg-[var(--sk-cat-pantry-soft)]',
    badgeClass:
      'text-[var(--sk-cat-pantry)] bg-[var(--sk-cat-pantry-soft)] border border-[var(--sk-cat-pantry-border)]',
  },
  recipe: {
    label: 'Rezept & Plan',
    description: 'Gerichte, Essenszeiten, Zubereitung & aktiver Tag',
    cssColorVar: 'var(--sk-cat-recipe)',
    textClass: 'text-[var(--sk-cat-recipe)]',
    borderClass: 'border-[var(--sk-cat-recipe-border)]',
    leftAccentClass: 'border-l-[var(--sk-cat-recipe)]',
    softBgClass: 'bg-[var(--sk-cat-recipe-soft)]',
    badgeClass:
      'text-[var(--sk-cat-recipe)] bg-[var(--sk-cat-recipe-soft)] border border-[var(--sk-cat-recipe-border)]',
  },
  shopping: {
    label: 'Einkauf & Markt',
    description: 'Fehlende Zutaten, Einkaufstage, Märkte & Einkaufsliste',
    cssColorVar: 'var(--sk-cat-shopping)',
    textClass: 'text-[var(--sk-cat-shopping)]',
    borderClass: 'border-[var(--sk-cat-shopping-border)]',
    leftAccentClass: 'border-l-[var(--sk-cat-shopping)]',
    softBgClass: 'bg-[var(--sk-cat-shopping-soft)]',
    badgeClass:
      'text-[var(--sk-cat-shopping)] bg-[var(--sk-cat-shopping-soft)] border border-[var(--sk-cat-shopping-border)]',
  },
  warning: {
    label: 'Hinweis & Entwurf',
    description: 'Ablaufdaten, offene Entwürfe & geänderte Pläne',
    cssColorVar: 'var(--sk-cat-warning)',
    textClass: 'text-[var(--sk-cat-warning)]',
    borderClass: 'border-[var(--sk-cat-warning-border)]',
    leftAccentClass: 'border-l-[var(--sk-cat-warning)]',
    softBgClass: 'bg-[var(--sk-cat-warning-soft)]',
    badgeClass:
      'text-[var(--sk-cat-warning)] bg-[var(--sk-cat-warning-soft)] border border-[var(--sk-cat-warning-border)]',
  },
  meta: {
    label: 'Info',
    description: 'Zeiten, Portionen, Entfernungen & neutrales Raster',
    cssColorVar: 'var(--sk-cat-meta)',
    textClass: 'text-[var(--sk-cat-meta)]',
    borderClass: 'border-[#F5EFF3]/10',
    leftAccentClass: 'border-l-[#F5EFF3]/20',
    softBgClass: 'bg-[#241B28]',
    badgeClass: 'text-[var(--sk-cat-meta)] bg-[#241B28] border border-[#F5EFF3]/12',
  },
};

export const PLANNER_COLOR_LEGEND: ReadonlyArray<SemanticCategory> = [
  'pantry',
  'recipe',
  'shopping',
  'warning',
];

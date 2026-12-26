# Area 2 (`Einkauf & Wochenplan`) — Testing Framework & Iteration Guide

This framework pairs **automated scenario tests** (`src/lib/area2Scenarios.test.ts`) with a **structured manual QA matrix** for both **Desktop PC** and the **installed Smartphone PWA** (`https://sparkueche.local`).

Do not advance to Area 3 (`Kochen & Rezepte`) until every critical row below passes on the live server and you confirm in chat.

---

## 1. Automated Scenario Suite

Run locally from the repository root:

```bash
npx --yes tsx --test src/lib/area2Scenarios.test.ts src/lib/smartPlanner.test.ts src/lib/aisleOrder.test.ts src/lib/offerGrouping.test.ts src/lib/cookingUnits.test.ts src/lib/recipeShoppingOptimizer.test.ts
```

| Auto ID | Scenario Covered | Key Assertion |
| :--- | :--- | :--- |
| `A2-AUTO-01` | Unemployed / flexible + no breakfast + generous budget | `planningStrategy === 'diversity'`, 0 breakfast slots, varied week |
| `A2-AUTO-02` | Breakfast at lunchtime (`Brunch / 16:8`) | Morning disabled, midday slot set to `12:00` with breakfast-compatible meals |
| `A2-AUTO-03` | `1 Hauptmahlzeit (OMAD)` | Exactly 1 enabled slot (`Hauptmahlzeit`), clean switch back to `Abendessen` |
| `A2-AUTO-04` | Full-time + date exceptions (`eating_out`, guests `4 P.`) | Away day = 0 meals / `0 €`, guest day scaled to 4 servings |
| `A2-AUTO-05` | Shift work (`late_shift`, `night_shift`) | Busy shift weekdays respected, weekends free |
| `A2-AUTO-06` | Tight budget (`12 €`) fallback | Switches to `budget_pantry`, total cost `<=` generous plan |
| `A2-AUTO-07` | Cross-market offer grouping | Ties shown (`Aldi Süd & Lidl`), competing stores sorted by price delta |
| `A2-AUTO-08` | German aisle walking order + umlauts | `Bio Äpfel` → produce, `Vollmilch` → chilled, `Hähnchenbrustfilet` → meat, per-store reorder |
| `A2-AUTO-09` | Cooking unit conversion (`metric` ↔ `imperial`) | `g/ml/EL/°C` convert, countable `Stk.` preserved |
| `A2-AUTO-10` | Shopping optimizer numeric math | `200 g + 150 g = 350 g`, deducts `100 g` pantry stock, `ca. 1× 250 g Schale` hint |

---

## 2. Manual QA Matrix (Desktop + Smartphone PWA)

Mark each row `PASS`, `FAIL`, or `ITERATE` and jot quick notes during live testing.

### A. Two-Tier Schedule Editor & No Duplication (`Plan anpassen` → Step 2)

| ID | Persona / Setup | Action (Desktop & Phone PWA) | Expected Result | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `M2-01` | Fresh wizard open | Open `Einkauf → Wochenplan → Plan anpassen` → go to Step 2 | **No** stacked duplicate 7-row lists; you see **Tier 1** (`Essens-Rhythmus` + `Lebenssituation` + compact `Mo–So` chips) and **Tier 2** (`Ausnahmen für bestimmte Tage`) | `[ ] PASS` / `[ ] FAIL` | |
| `M2-02` | Unemployed / flexible, no breakfast | Tap **`Ohne Job / Flexibel`** + **`Kein Frühstück (2 Mahlzeiten)`** | Hint explicitly confirms frugal mode is **not** forced unless budget is tight; wizard generates 2 varied meals/day (0 breakfasts) | `[ ] PASS` / `[ ] FAIL` | |
| `M2-03` | Brunch / 16:8 | Tap **`Frühstück mittags (Brunch / 16:8)`** | Midday slot becomes `Brunch / spätes Frühstück` around `12:00` with breakfast-friendly recipes | `[ ] PASS` / `[ ] FAIL` | |
| `M2-04` | OMAD (1 meal/day) | Tap **`1 Hauptmahlzeit (OMAD)`**, then generate a 7-day plan | Exactly 1 meal card per day (`Hauptmahlzeit`), no empty/broken slots or crashes | `[ ] PASS` / `[ ] FAIL` | |
| `M2-05` | Date exceptions | Tap **`+ Ausnahme`** → add `Auswärts essen` on 1 day and `Besuch (+2 Portionen)` on another | Only those overridden dates appear in Tier 2 with a 1-tap `Entfernen` button; generated plan skips meals on the away day and scales servings on the guest day | `[ ] PASS` / `[ ] FAIL` | |
| `M2-06` | Optional power-user drawers | Expand **`Mahlzeiten nach Wochentag variieren`** and **`Alle N Tage`** | Collapsed by default; expanding works cleanly and lets you override individual weekdays/dates when needed | `[ ] PASS` / `[ ] FAIL` | |
| `M2-07` | Switch back from OMAD | Select `1 Hauptmahlzeit (OMAD)` → switch back to `Kein Frühstück (2 Mahlzeiten)` or `3 Mahlzeiten` | Slot labels cleanly return to `Mittagessen` / `Abendessen` without stale disabled flags | `[ ] PASS` / `[ ] FAIL` | |

### B. Diversity-First Planning vs. Tight-Budget Pantry Fallback

| ID | Persona / Setup | Action | Expected Result | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `M2-08` | Generous budget (`60–90 €`) | Generate 7-day plan with `Ohne Job / Flexibel` (even while pantry has many items) | Header badge displays **`Abwechslung zuerst`**; dishes span varied cuisines/bases instead of repeating pantry staples | `[ ] PASS` / `[ ] FAIL` | |
| `M2-09` | Tight budget (`12 €`) | Lower budget to `12 €` and regenerate | Badge switches automatically to **`Vorrat zuerst (Budget)`**; plan leans on stocked items and reduces shopping cost | `[ ] PASS` / `[ ] FAIL` | |
| `M2-10` | Shift work (`Spätschicht` / `Nachtschicht`) | Select shift preset and inspect weekday tags | Weekdays reflect busy shift prep times while weekends remain free | `[ ] PASS` / `[ ] FAIL` | |

### C. Cross-Market Grouped Offers (`Angebote`)

| ID | Action (Desktop & Phone PWA) | Expected Result | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `M2-11` | Open **`Angebote`** | Defaults to **`Nach Produkt (N)`** with switch to **`Alle einzeln (M)`** | `[ ] PASS` / `[ ] FAIL` | |
| `M2-12` | Locate a product sold at multiple stores | Shows only cheapest store(s) initially (including ties like `Aldi Süd & Lidl`); expanding **`+N weitere Märkte`** lists other stores sorted by price diff with per-store **`+ Liste`** | `[ ] PASS` / `[ ] FAIL` | |

### D. German Aisle Walking Order & Shopping List UX

| ID | Action (Desktop & Phone PWA) | Expected Result | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `M2-13` | Switch shopping list to **`Abteilung`** | Produce (`Äpfel`), chilled (`Vollmilch`), meat/fish (`Hähnchenbrustfilet`), and dry goods (`Spaghetti`) sort into the right aisles | `[ ] PASS` / `[ ] FAIL` | |
| `M2-14` | Desktop: reorder an aisle via up/down arrows, reload | Custom aisle order persists for that store across reloads | `[ ] PASS` / `[ ] FAIL` | |
| `M2-15` | Phone PWA: thumb-zone bar & swipe actions | Bottom store/trip filter bar sits cleanly above the Home Indicator; swipe-right checks off, swipe-left deletes | `[ ] PASS` / `[ ] FAIL` | |
| `M2-16` | Preview banner duplication audit | Only **one** `Änderungen übernehmen` button appears in `PlannerTab`; trip filter uses trip cards directly | `[ ] PASS` / `[ ] FAIL` | |

### E. Metric ↔ Imperial Cooking Units (`Kochen`)

| ID | Action (Desktop & Phone PWA) | Expected Result | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `M2-17` | Open **`Kochen` → `Aktiver Koch-Modus`**, toggle **`oz / cup / °F`** | Both ingredient amounts and embedded step text convert (e.g., `1 EL` → `1 tbsp`, `°C` → `°F`); countable `Stk.` stay untouched | `[ ] PASS` / `[ ] FAIL` | |
| `M2-18` | Reload the app | Selected unit system persists via saved preferences | `[ ] PASS` / `[ ] FAIL` | |

---

## 3. Iteration Feedback Log (Reply With This)

After trying the scenarios above, reply with short notes using these three prompts so we can refine Area 2 before locking it:

1. **What worked really well?** *(feels intuitive, fast, worth keeping)*
2. **What still feels duplicated, cluttered, or unclear?** *(exact screen/button on PC or Phone)*
3. **What lifestyle or eating case is still missing or broken?** *(e.g. shared household dinners vs. solo lunch, gym/high-protein days, spontaneous batch cooking, etc.)*

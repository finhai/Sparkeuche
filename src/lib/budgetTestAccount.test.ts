import assert from 'node:assert/strict';
import test from 'node:test';
import { addDaysIso, buildBudgetTestState } from './budgetTestAccount';
import { auditMealPlanVariety } from './smartPlanner';

const TODAY = '2026-12-21';

test('buildBudgetTestState creates today-anchored tight-budget test data with history preserved', () => {
  const state = buildBudgetTestState(TODAY);

  assert.equal(state.historyResetVersion, 1);
  assert.equal(state.preferences.onboardingCompleted, true);
  assert.equal(state.preferences.strictBudgetEnforcement, true);
  assert.equal(state.budgetLimits['Kochen & Grundnahrungsmittel'], 160);

  // Inventory includes urgent, opened, and single-piece items (eggs) for Undo/Redo testing
  assert.ok(state.inventory.length >= 20);
  const urgentItems = state.inventory.filter((i) => i.status === 'Kritisch (1-2 Tage)');
  assert.ok(urgentItems.length >= 3);
  const openedItems = state.inventory.filter((i) => (i.stock?.openUnits?.length ?? 0) > 0);
  assert.ok(openedItems.length >= 4);
  const eggs = state.inventory.find((i) => i.name.includes('Freilandeier'));
  assert.ok(eggs && eggs.quantity === 6);

  // Dates stay anchored relative to TODAY
  for (const item of urgentItems) {
    assert.ok(item.expiresAt >= TODAY && item.expiresAt <= addDaysIso(TODAY, 2));
  }

  // Expenses for current month are strictly <= TODAY and comfortably under the €160 limit
  const currentMonth = TODAY.slice(0, 7);
  const currentMonthCookingExpenses = state.expenses.filter(
    (e) =>
      e.spentAt.startsWith(currentMonth) &&
      e.budgetCategory === 'Kochen & Grundnahrungsmittel'
  );
  assert.ok(currentMonthCookingExpenses.length >= 3);
  for (const exp of currentMonthCookingExpenses) {
    assert.ok(exp.spentAt <= TODAY, `Expense date ${exp.spentAt} should not be in the future`);
  }
  const cookingTotal = currentMonthCookingExpenses.reduce((sum, e) => sum + e.amountEur, 0);
  assert.ok(cookingTotal > 0 && cookingTotal < state.budgetLimits['Kochen & Grundnahrungsmittel']);

  // Inbox, receipts, savings, offers, staples, and shopping list are all populated
  assert.ok(state.inbox.length >= 2);
  assert.ok(state.receipts.length >= 2);
  assert.ok((state.savingsLog?.length ?? 0) >= 4);
  assert.ok(state.offers.length >= 10);
  assert.ok((state.stapleRules?.length ?? 0) >= 4);
  assert.ok(state.shoppingList.length >= 4);
});

test('buildBudgetTestState meal plan offers started confirmed 7-day plan with variety and checked items', () => {
  const state = buildBudgetTestState(TODAY);
  assert.equal(state.mealPlan.days.length, 7);
  assert.equal(state.mealPlan.reviewStatus, 'confirmed');
  assert.equal(state.mealPlan.days[0].dateIso, addDaysIso(TODAY, -1));
  assert.equal(state.mealPlan.days[6].dateIso, addDaysIso(TODAY, 5));
  assert.ok(state.mealPlan.days.every((d) => d.planStatus === 'active'));
  assert.ok(
    state.mealPlan.days[0].slots?.every((s) => s.consumptionStatus === 'eaten'),
    'Yesterday slots should be marked eaten'
  );
  assert.ok(
    state.shoppingList.filter((i) => i.checked && (i.note || '').startsWith('Wochenplan')).length >= 2,
    'At least 2 plan-noted shopping items should be checked off to test lock preservation'
  );
  assert.equal(state.calendarDays.length, 7);
  assert.equal(state.calendarDays[0].dateIso, addDaysIso(TODAY, -1));

  const audit = auditMealPlanVariety(state.mealPlan);
  assert.equal(audit.duplicateMainTitles.length, 0);
  assert.equal(audit.consecutiveSameBreakfastPairs, 0);
  assert.ok(audit.uniqueCuisines >= 4, `Expected >= 4 cuisines, got ${audit.uniqueCuisines}`);
  assert.ok(audit.score >= 80, `Expected variety score >= 80, got ${audit.score}`);
});

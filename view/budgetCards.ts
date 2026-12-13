import type { BudgetSummary } from '../domain/budget'
import { formatCents } from '../domain/money'
import { t } from '../labels'

export type CardVariant = 'income' | 'expense' | 'positive' | 'negative' | 'neutral'

// One line of a card's small table. The figure is coloured like the budget bars: good, on target or
// bad against the plan; the planned figure itself stays plain.
export type RowTone = 'good' | 'at' | 'bad' | 'plain'

export interface CardRow {
  label: string
  cents: number
  tone: RowTone
}

// Spending is good below its plan; income and surplus are good above theirs.
export function rowTone(cents: number, plannedCents: number, higherIsBetter: boolean): RowTone {
  if (cents === plannedCents) return 'at'
  return (cents > plannedCents) === higherIsBetter ? 'good' : 'bad'
}

export interface BudgetCard {
  label: string
  valueCents: number
  variant: CardVariant
  hint: string
  rows: CardRow[]
  signed: boolean
  hero: boolean
}

// The leading +/- of a metric. A card that does not show signs still keeps its colour.
export function metricText(valueCents: number, variant: CardVariant, signed: boolean): string {
  const prefix = !signed ? '' :
    variant === 'income' || variant === 'positive' ? '+' :
    variant === 'expense' || variant === 'negative' ? '-' :
    ''
  return prefix + formatCents(Math.abs(valueCents))
}

// Four cards, each answering one question about the month. Spending is all money out compared with
// the plan; Unbudgeted is the part of it that no plan line covers; income never enters spending.
// Income, Spending and Surplus are small tables: where the month stands, what was planned and, for
// the current month only (`projected`), where it will end. Past months are closed and a future one
// is just its plan.
export function budgetCards(summary: BudgetSummary, projected = false): BudgetCard[] {
  const card = { signed: false, hero: false }
  const table = (currentCents: number, plannedCents: number, projectedCents: number, higherIsBetter: boolean): CardRow[] => [
    { label: t('budget.card.currentRow'), cents: currentCents, tone: rowTone(currentCents, plannedCents, higherIsBetter) },
    { label: t('budget.card.plannedRow'), cents: plannedCents, tone: 'plain' },
    ...(projected ? [{ label: t('budget.card.projectedRow'), cents: projectedCents, tone: rowTone(projectedCents, plannedCents, higherIsBetter) }] : []),
  ]
  const bySign = (cents: number): CardVariant => cents >= 0 ? 'positive' : 'negative'
  return [
    {
      ...card,
      label: t('budget.card.income'),
      valueCents: summary.incomeActualCents,
      variant: 'income',
      hint: '',
      rows: table(summary.incomeActualCents, summary.incomePlannedCents, summary.incomeProjectedCents, true),
    },
    {
      ...card,
      label: t('budget.card.budget'),
      valueCents: summary.expenseActualCents,
      variant: 'expense',
      hint: '',
      rows: table(summary.expenseActualCents, summary.expensePlannedCents, summary.expenseProjectedCents, false),
    },
    {
      ...card,
      label: t('budget.card.unbudgeted'),
      valueCents: summary.unbudgetedCents,
      variant: 'expense',
      hint: t('budget.card.unbudgetedHint'),
      rows: [],
    },
    {
      label: t('budget.card.surplus'),
      valueCents: summary.surplusCents,
      variant: bySign(summary.surplusCents),
      hint: '',
      rows: table(summary.surplusCents, summary.incomePlannedCents - summary.expensePlannedCents, summary.incomeProjectedCents - summary.expenseProjectedCents, true),
      signed: true,
      hero: true,
    },
  ]
}

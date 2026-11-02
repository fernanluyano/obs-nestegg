import { accountChoices } from './entryDraft'
import { guessColumns, missingFields, reusedColumns, type ColumnMap, type ImportField } from '../import/columns'
import { parseCsv } from '../import/csv'
import {
  distinctCategories, kindMismatches, pickableSubcategories, syncCategoryMap, unassigned,
  type CategoryMap, type Pickable,
} from '../import/mapping'
import { buildPlan, type ImportPlan } from '../import/plan'
import {
  columnProblem, fileProblems, needOrWantProblem, readRows, wrongKindProblem,
  type Problem, type RawRow,
} from '../import/rows'
import type { Account, Category, Transaction, TransactionType } from '../domain/types'

export type ImportStep = 'file' | 'columns' | 'categories' | 'preview'
export const IMPORT_STEPS: readonly ImportStep[] = ['file', 'columns', 'categories', 'preview']

/** What the import wizard holds while it is open. The file text lives only here, never in the vault. */
export interface ImportDraft {
  month: string               // the month being imported into; every date in the file must fall in it
  step: ImportStep
  fileName: string
  headers: string[]
  body: string[][]            // the file's rows below the header
  account: string
  map: ColumnMap
  categoryMap: CategoryMap
  plan: ImportPlan | null     // built on entering the preview
  included: Set<number>       // file lines that will be imported
}

export interface ImportContext {
  accounts: Account[]
  categories: Category[]
  defaultAccount: string
  existing: (account: string, month: string) => Transaction[]
  typeOf: (subcategory: string) => TransactionType | undefined
}

export const importAccounts = (ctx: ImportContext): Account[] => accountChoices(ctx.accounts, 'expense')

export function initialImportDraft(ctx: ImportContext, month: string): ImportDraft {
  const choices = importAccounts(ctx)
  const fallback = choices.find(a => a.name === ctx.defaultAccount) ?? choices[0]
  return {
    month, step: 'file', fileName: '', headers: [], body: [], account: fallback?.name ?? '',
    map: {}, categoryMap: {}, plan: null, included: new Set(),
  }
}

export function withFile(draft: ImportDraft, fileName: string, text: string): ImportDraft {
  const [headers = [], ...body] = parseCsv(text).rows
  return { ...draft, fileName, headers, body, map: guessColumns(headers), categoryMap: {}, plan: null, included: new Set() }
}

export function withColumn(draft: ImportDraft, field: ImportField, column: number | null): ImportDraft {
  const map = { ...draft.map }
  if (column === null) delete map[field]
  else map[field] = column
  return { ...draft, map }
}

export const rowsOf = (draft: ImportDraft): RawRow[] => readRows(draft.body, draft.map)

export function withCategory(draft: ImportDraft, value: string, subcategory: string): ImportDraft {
  return { ...draft, categoryMap: { ...draft.categoryMap, [value]: subcategory } }
}

export function withIncluded(draft: ImportDraft, line: number, on: boolean): ImportDraft {
  const included = new Set(draft.included)
  if (on) included.add(line)
  else included.delete(line)
  return { ...draft, included }
}

export const pickables = (ctx: ImportContext): Pickable[] => pickableSubcategories(ctx.categories)

/** Everything that stops the current step from moving on; empty means Next is allowed. */
export function stepProblems(draft: ImportDraft, ctx: ImportContext): Problem[] {
  const rows = rowsOf(draft)
  switch (draft.step) {
    case 'file':
      return draft.fileName === '' || draft.account === '' ? [] : draft.body.length === 0 ? fileProblems([], draft.month) : []
    case 'columns': {
      const missing = missingFields(draft.map)
      if (missing.length > 0) return [columnProblem('missingColumns', missing)]
      const reused = reusedColumns(draft.map)
      return reused.length > 0 ? [columnProblem('reusedColumns', reused)] : fileProblems(rows, draft.month)
    }
    case 'categories': {
      // A row with no match yet has no kind, so it is left to the "still to match" count.
      const found = [
        wrongKindProblem(kindMismatches(rows, draft.categoryMap, ctx.typeOf)),
        needOrWantProblem(rows, draft.categoryMap, ctx.typeOf),
      ]
      return found.filter((p): p is Problem => p !== null)
    }
    case 'preview':
      return []
  }
}

/** Whether Next may be pressed: nothing blocking and, on the mapping steps, every value assigned. */
export function canAdvance(draft: ImportDraft, ctx: ImportContext): boolean {
  if (stepProblems(draft, ctx).length > 0) return false
  switch (draft.step) {
    case 'file': return draft.fileName !== '' && draft.account !== '' && draft.headers.length > 0 && draft.body.length > 0
    case 'columns': return true
    case 'categories': return unassigned(draft.categoryMap) === 0
    case 'preview': return false
  }
}

/** Moves to the next step, filling in what that step needs; stays put when Next is not allowed. */
export function advance(draft: ImportDraft, ctx: ImportContext): ImportDraft {
  if (!canAdvance(draft, ctx)) return draft
  const rows = rowsOf(draft)
  const next = IMPORT_STEPS[IMPORT_STEPS.indexOf(draft.step) + 1]
  if (next === 'categories') {
    return { ...draft, step: next, categoryMap: syncCategoryMap(distinctCategories(rows), draft.categoryMap, pickables(ctx)) }
  }
  if (next === 'preview') {
    const plan = buildPlan(rows, draft.categoryMap, ctx.existing(draft.account, draft.month))
    return { ...draft, step: next, plan, included: new Set(plan.rows.filter(r => !r.duplicate).map(r => r.line)) }
  }
  return { ...draft, step: next }
}

export function back(draft: ImportDraft): ImportDraft {
  const previous = IMPORT_STEPS[IMPORT_STEPS.indexOf(draft.step) - 1]
  return previous ? { ...draft, step: previous } : draft
}

/** The rows to write, in file order. */
export function chosenRows(draft: ImportDraft): Transaction[] {
  return (draft.plan?.rows ?? []).filter(r => draft.included.has(r.line)).map(r => r.tx)
}

import { App, Modal, Notice } from 'obsidian'
import { formatCents } from '../domain/money'
import { IMPORT_FIELDS, OPTIONAL_FIELDS, type ImportField } from '../import/columns'
import { unassigned } from '../import/mapping'
import type { Problem } from '../import/rows'
import { t, tn } from '../labels'
import type { Ledger } from '../services/Ledger'
import { ImportService } from '../services/ImportService'
import {
  advance, back, canAdvance, chosenRows, IMPORT_STEPS, importAccounts, initialImportDraft, pickables,
  stepProblems, withCategory, withColumn, withFile, withIncluded,
  type ImportContext, type ImportDraft,
} from './importDraft'

const SAMPLE_ROWS = 5

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const longMonth = (yearMonth: string): string => {
  const [year, month] = yearMonth.split('-').map(Number)
  return `${new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long' })} ${year}`
}

function problemText(problem: Problem, month: string): string {
  const more = problem.total > problem.lines.length ? tn('import.rowsMore', { count: String(problem.total - problem.lines.length) }) : ''
  const rows = tn('import.rows', { list: problem.lines.join(', ') + more })
  const fields = (problem.fields ?? []).map(f => t(`import.field.${f}`)).join(', ')
  return tn(`import.problem.${problem.kind}`, { rows, fields, month: longMonth(month) })
}

// Walks a CSV into one month of one account. The file is read in memory and never stored; the
// state lives in importDraft.ts and the write goes through ImportService.
export class ImportModal extends Modal {
  private draft: ImportDraft
  private importing = false

  constructor(app: App, private ledger: Ledger, month: string, private onDone: () => void) {
    super(app)
    this.draft = initialImportDraft(this.context(), month)
  }

  private context(): ImportContext {
    const { snapshot, store, settings } = this.ledger
    return {
      accounts: snapshot.accounts.map(record => record.account),
      categories: snapshot.categories.map(record => record.category),
      defaultAccount: settings.current.defaultAccount,
      existing: (account, month) => snapshot.months.find(m => m.account === account && m.month === month)?.transactions ?? [],
      typeOf: sub => store.index.typeOf(sub),
    }
  }

  onOpen() {
    this.containerEl.addClass('ne-scope')
    this.contentEl.addClass('ne-modal', 'ne-import')
    this.render()
  }

  onClose() {
    this.contentEl.empty()
  }

  private update(next: ImportDraft) {
    this.draft = next
    this.render()
  }

  private render() {
    const { contentEl } = this
    const ctx = this.context()
    const { draft } = this
    contentEl.empty()
    contentEl.createEl('h2', { text: t('import.title') })
    const at = IMPORT_STEPS.indexOf(draft.step)
    contentEl.createEl('p', {
      cls: 'ne-import-step',
      text: tn('import.stepOf', { step: String(at + 1), total: String(IMPORT_STEPS.length), name: t(`import.step.${draft.step}`) }),
    })

    const body = contentEl.createDiv('ne-import-body')
    if (draft.step === 'file') this.drawFile(body, ctx)
    else if (draft.step === 'columns') this.drawColumns(body)
    else if (draft.step === 'categories') this.drawCategories(body, ctx)
    else this.drawPreview(body)

    for (const problem of stepProblems(draft, ctx)) contentEl.createDiv({ cls: 'ne-error', text: problemText(problem, draft.month) })
    this.drawButtons(ctx)
  }

  private drawFile(host: HTMLElement, ctx: ImportContext) {
    const { draft } = this
    host.createEl('p', { cls: 'ne-import-count', text: tn('import.intoMonth', { month: longMonth(draft.month) }) })
    host.createEl('p', { text: t('import.fileIntro') })
    const accounts = importAccounts(ctx)
    if (accounts.length === 0) {
      host.createDiv({ cls: 'ne-error', text: t('import.noAccounts') })
      return
    }

    host.createEl('label', { text: t('import.account'), cls: 'ne-field-label' })
    const select = host.createEl('select', { cls: 'dropdown' })
    for (const account of accounts) select.createEl('option', { text: account.name, value: account.name })
    select.value = draft.account
    select.addEventListener('change', () => { this.draft = { ...this.draft, account: select.value } })

    host.createEl('label', { text: t('import.file'), cls: 'ne-field-label' })
    const input = host.createEl('input', { type: 'file', attr: { accept: '.csv,text/csv,text/plain' } })
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      void file.text().then(text => this.update(withFile(this.draft, file.name, text)))
    })
    if (draft.fileName !== '') {
      host.createEl('p', { cls: 'ne-import-file', text: tn('import.fileRead', { name: draft.fileName, count: String(draft.body.length) }) })
    }
  }

  private drawColumns(host: HTMLElement) {
    const { draft } = this
    host.createEl('p', { text: t('import.columnsIntro') })
    const grid = host.createDiv('ne-import-fields')
    for (const field of IMPORT_FIELDS) {
      const optional = (OPTIONAL_FIELDS as readonly ImportField[]).includes(field)
      grid.createEl('label', { text: t(`import.field.${field}`), cls: 'ne-field-label' })
      const select = grid.createEl('select', { cls: 'dropdown' })
      select.createEl('option', { text: optional ? t('import.none') : t('import.choose'), value: '' })
      draft.headers.forEach((header, i) => select.createEl('option', { text: header || `#${i + 1}`, value: String(i) }))
      select.value = draft.map[field] === undefined ? '' : String(draft.map[field])
      select.addEventListener('change', () => this.update(withColumn(this.draft, field, select.value === '' ? null : Number(select.value))))
    }

    const wrap = host.createDiv('ne-import-table-wrap')
    const table = wrap.createEl('table', { cls: 'ne-import-table' })
    const head = table.createEl('tr')
    for (const header of draft.headers) head.createEl('th', { text: header })
    for (const row of draft.body.slice(0, SAMPLE_ROWS)) {
      const tr = table.createEl('tr')
      draft.headers.forEach((_, i) => tr.createEl('td', { text: row[i] ?? '' }))
    }
  }

  private drawCategories(host: HTMLElement, ctx: ImportContext) {
    const { draft } = this
    const callout = host.createDiv('ne-wizard-callout')
    callout.createEl('strong', { text: t('import.categoriesCallout') })
    callout.appendText(t('import.categoriesCalloutRest'))
    const values = Object.keys(draft.categoryMap)
    host.createEl('p', { cls: 'ne-import-count', text: tn('import.stillToMatch', { left: String(unassigned(draft.categoryMap)), total: String(values.length) }) })

    const options = pickables(ctx)
    const categoryOf = (sub: string) => ctx.categories.find(c => c.subcategories.some(s => s.name === sub))?.name ?? ''
    const list = host.createDiv('ne-import-map')
    for (const value of values) {
      list.createSpan({ text: value === '' ? t('import.blank') : value, cls: 'ne-import-value' })
      const select = list.createEl('select', { cls: 'dropdown' })
      select.createEl('option', { text: t('import.choose'), value: '' })
      for (const category of ctx.categories) {
        const group = select.createEl('optgroup', { attr: { label: category.name } })
        for (const sub of options.filter(o => categoryOf(o.name) === category.name)) group.createEl('option', { text: sub.name, value: sub.name })
        if (!group.hasChildNodes()) group.remove()
      }
      select.value = draft.categoryMap[value]
      select.addEventListener('change', () => this.update(withCategory(this.draft, value, select.value)))
    }
  }

  private drawPreview(host: HTMLElement) {
    const { draft } = this
    const rows = draft.plan?.rows ?? []
    host.createEl('p', {
      cls: 'ne-import-count',
      text: tn('import.previewTitle', { count: String(draft.included.size), account: draft.account, month: longMonth(draft.month) }),
    })
    if (rows.some(r => r.duplicate)) host.createEl('p', { cls: 'ne-import-hint', text: t('import.duplicateHint') })

    const wrap = host.createDiv('ne-import-table-wrap')
    const table = wrap.createEl('table', { cls: 'ne-import-table' })
    for (const row of rows) {
      const tr = table.createEl('tr')
      tr.toggleClass('is-duplicate', row.duplicate)
      const box = tr.createEl('td').createEl('input', { type: 'checkbox' })
      box.checked = draft.included.has(row.line)
      box.addEventListener('change', () => this.update(withIncluded(this.draft, row.line, box.checked)))
      tr.createEl('td', { text: row.tx.date })
      tr.createEl('td', { text: row.tx.merchant || row.tx.subcategory })
      tr.createEl('td', { text: row.tx.subcategory })
      tr.createEl('td', { text: formatCents(row.tx.amountCents), cls: 'ne-import-amount' })
      tr.createEl('td', { text: row.duplicate ? t('import.duplicate') : '', cls: 'ne-import-flag' })
    }
  }

  private drawButtons(ctx: ImportContext) {
    const { draft } = this
    const row = this.contentEl.createDiv('ne-btn-row')
    row.createEl('button', { text: t('ui.cancel') }).addEventListener('click', () => this.close())
    if (draft.step !== 'file') row.createEl('button', { text: t('ui.back') }).addEventListener('click', () => this.update(back(this.draft)))

    if (draft.step === 'preview') {
      const run = row.createEl('button', { text: t('import.run'), cls: 'mod-cta' })
      run.disabled = this.importing || draft.included.size === 0
      run.addEventListener('click', () => { void this.run() })
      return
    }
    const next = row.createEl('button', { text: draft.step === 'categories' ? t('import.step.preview') : t('import.next'), cls: 'mod-cta' })
    next.disabled = !canAdvance(draft, ctx)
    next.addEventListener('click', () => this.update(advance(this.draft, this.context())))
  }

  private async run() {
    const { draft } = this
    const rows = chosenRows(draft)
    this.importing = true
    this.render()
    try {
      await new ImportService(this.ledger.store).importMonth(draft.account, draft.month, rows)
    } catch (error) {
      this.importing = false
      new Notice(messageOf(error))
      this.render()
      return
    }
    new Notice(tn('notice.imported', { count: String(rows.length), account: draft.account }))
    this.close()
    this.onDone()
  }
}

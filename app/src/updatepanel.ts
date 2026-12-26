import { h, icon, redraw } from './dom'
import { textOf, type AppLang } from './i18n'
import type { Offer, Updates, UpdateState } from './updates'

const BYTES_PER_MB = 1_000_000

function sizeText(release: Offer, ui: AppLang): string {
  return new Intl.NumberFormat(`${ui}-u-nu-latn`, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 }).format(Math.ceil(release.download / BYTES_PER_MB))
}

function message(state: UpdateState, ui: AppLang): string {
  const t = textOf(ui)
  switch (state.step) {
    case 'idle': return ''
    case 'checking': return t.checking
    case 'current': return t.upToDate
    case 'available': return t.available.replace('{version}', state.release.version)
    case 'downloading': return t.downloading
    case 'ready': return state.web ? t.webReady.replace('{version}', state.release.version) : `${t.ready.replace('{version}', state.release.version)} ${t.installHelp}`
    case 'installing': return t.installHelp
    case 'forbidden': return t.allowInstall
    case 'error': return t.updateError
  }
}

/** The button always offers the next step; with nothing to install, it checks for updates. */
function button(updates: Updates, ui: AppLang): HTMLElement[] {
  const t = textOf(ui)
  const { state } = updates
  const make = (label: string, act: () => Promise<void>, disabled = false): HTMLElement[] =>
    [h('button', { type: 'button', class: 'wide', 'data-key': 'update', disabled, onclick: () => void act() }, label)]
  const again = state.step === 'error' && state.release // nothing to check: the version is known
  if (again) return make(t.update.replace('{size}', sizeText(again, ui)), () => updates.update())
  switch (state.step) {
    case 'available': return make(t.update.replace('{size}', sizeText(state.release, ui)), () => updates.update())
    case 'ready': return make(state.web ? t.restart : t.install, () => updates.finish())
    case 'forbidden': return make(t.goOn, () => updates.finish())
    case 'checking': return make(t.checkUpdate, () => updates.check(), true)
    case 'downloading':
    case 'installing': return []
    default: return make(t.checkUpdate, () => updates.check())
  }
}

/** Installed version, update status and button. */
export function updatePanel(updates: Updates, ui: AppLang): HTMLElement {
  const panel = h('div', { class: 'updates' })
  drawUpdatePanel(panel, updates, ui)
  return panel
}

export function drawUpdatePanel(panel: HTMLElement, updates: Updates, ui: AppLang): void {
  const { state } = updates
  const bar = panel.querySelector('progress')
  if (state.step === 'downloading' && bar) {
    bar.value = state.percent // nothing else changes, so a screen reader does not repeat the message at every percent
    return
  }
  const t = textOf(ui)
  const card = panel.classList.contains('offer')
  const text = card && state.step === 'available' ? '' : message(state, ui) // the title of the card already says it
  redraw(panel, [
    ...(card ? cardHeader(panel, state, ui) : [h('p', {}, t.installed.replace('{version}', updates.installed))]),
    h('p', { class: state.step === 'error' ? 'told problem' : 'told', role: 'status' }, text),
    ...(state.step === 'downloading' ? [h('progress', { max: 100, value: state.percent, 'aria-label': text })] : []),
    ...(state.step === 'installing' ? [h('progress', { 'aria-label': t.install })] : []), // no value: Android does not say how far it is
    ...button(updates, ui),
    // once the update runs, closing the card does not stop it: "later" would be wrong
    ...(card && state.step !== 'downloading' && state.step !== 'installing' ? [h('button', { type: 'button', class: 'plain', 'data-key': 'later', onclick: () => panel.remove() }, t.later)] : []),
  ])
}

const cardTitle = (state: UpdateState, ui: AppLang): string =>
  'release' in state && state.release ? textOf(ui).available.replace('{version}', state.release.version) : textOf(ui).updates

const cardHeader = (panel: HTMLElement, state: UpdateState, ui: AppLang): HTMLElement[] => [
  h('p', { class: 'title' }, cardTitle(state, ui)),
  h('button', { type: 'button', class: 'tool', 'data-key': 'close-offer', 'aria-label': textOf(ui).close, onclick: () => panel.remove() }, icon('close')),
]

/** Small card above the buttons, like a notification: the book stays usable. Returns what it says. */
export function offerUpdate(updates: Updates, ui: AppLang): string {
  const title = cardTitle(updates.state, ui)
  const card = h('section', { class: 'updates offer', 'aria-label': textOf(ui).updates })
  drawUpdatePanel(card, updates, ui)
  document.body.append(card)
  return title
}

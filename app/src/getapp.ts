import { h, icon } from './dom'
import { textOf, type AppLang } from './i18n'

/** Installed apps look for this file name too, so it never changes. */
const APK = 'https://github.com/Mikadolebg/rules-of-medina-app/releases/latest/download/qaidah-madaniyyah.apk'
const APK_MB = 138
/** Address of the app on Google Play. Empty until it is there. */
const GOOGLE_PLAY = ''

/** On the website: where to get the app, and what to do on an iPhone. */
export function getApp(ui: AppLang, play = GOOGLE_PLAY): HTMLElement {
  const t = textOf(ui)
  const size = new Intl.NumberFormat(`${ui}-u-nu-latn`, { style: 'unit', unit: 'megabyte' }).format(APK_MB)
  return h('div', { class: 'get-app' },
    h('p', {}, t.getAppText),
    h('a', { class: 'wide', href: APK }, icon('download'), t.getApk.replace('{size}', size)),
    h('p', { class: 'help' }, t.getApkHelp),
    play
      ? h('a', { class: 'wide', href: play, target: '_blank', rel: 'noopener' }, 'Google Play')
      : h('button', { class: 'wide', type: 'button', disabled: true }, t.playSoon),
    h('p', { class: 'help' }, t.iphone),
  )
}

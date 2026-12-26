import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { getApp } from '../src/getapp'

const links = (panel: HTMLElement) => [...panel.querySelectorAll('a')].map((link) => link.href)

describe('getting the app from the website', () => {
  test('downloads the APK that the releases and the README offer', () => {
    const [apk] = links(getApp('en'))
    expect(apk).toMatch(/\/releases\/latest\/download\/qaidah-madaniyyah\.apk$/)
    expect(readFileSync('../README.md', 'utf8')).toContain(`(${apk})`)
    expect(readFileSync('scripts/release.mjs', 'utf8')).toContain(`const REPO = '${apk.split('/').slice(3, 5).join('/')}'`)
  })

  test('announces Google Play, and only links to it once the app is there', () => {
    const soon = getApp('en')
    expect(links(soon)).toHaveLength(1)
    expect(soon.querySelector('button')?.disabled).toBe(true)
    const there = getApp('en', 'https://play.google.com/store/apps/details?id=org.qaidah.madaniyyah')
    expect(links(there)[1]).toContain('play.google.com')
    expect(there.querySelector('button')).toBeNull()
  })
})

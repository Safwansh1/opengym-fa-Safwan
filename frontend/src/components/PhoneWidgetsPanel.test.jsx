// @vitest-environment happy-dom
// Konto → Handy-Widgets im Gastmodus: keine Session (alle API-Abrufe 401), das
// Panel hängt nicht am Laden, Server-URL und Feed-Token sind eingebbar und
// werden über WidgetBridgePlugin.setWidgetFeed an die nativen Widgets gegeben.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneWidgetsPanel } from '../../../modules/health_hub/ui/HealthHub.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root
const setWidgetFeed = vi.fn(async () => {})

beforeEach(() => {
  localStorage.clear()
  setWidgetFeed.mockClear()
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: false, status: 401, json: async () => ({ error: 'not signed in' })
  })))
  window.Capacitor = { getPlatform: () => 'android', Plugins: { WidgetBridge: { setWidgetFeed } } }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
  vi.unstubAllGlobals()
  delete window.Capacitor
})

const setInputValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

describe('Konto → Handy-Widgets (Gastmodus)', () => {
  it('renders immediately with the default server and hands server+token to the native widgets on save', async () => {
    await act(async () => { root.render(<PhoneWidgetsPanel />) })
    await act(async () => {})
    const text = host.textContent
    expect(text).toContain('Server-URL')
    expect(text).toContain('Feed-Token')
    expect(text).not.toContain('Laden…')
    const [serverInput, tokenInput] = host.querySelectorAll('input')
    expect(serverInput.value).toBe('https://pop-os.tail94eb9d.ts.net')

    setInputValue(tokenInput, 'tok-abc-123')
    const saveButton = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Speichern & Widgets aktualisieren'))
    expect(saveButton).toBeTruthy()
    await act(async () => { saveButton.click() })
    await act(async () => {})

    expect(localStorage.getItem('gym_widget_token')).toBe('tok-abc-123')
    expect(localStorage.getItem('gym_widget_server_url')).toBe('https://pop-os.tail94eb9d.ts.net')
    expect(setWidgetFeed).toHaveBeenCalledWith({
      serverUrl: 'https://pop-os.tail94eb9d.ts.net', token: 'tok-abc-123', range: 'week'
    })
    expect(host.textContent).toContain('Die nativen Android-Widgets werden jetzt aktualisiert')
  })

  it('uses a custom server URL verbatim (trailing slash trimmed)', async () => {
    await act(async () => { root.render(<PhoneWidgetsPanel />) })
    await act(async () => {})
    const [serverInput, tokenInput] = host.querySelectorAll('input')
    setInputValue(serverInput, 'https://gym.example.com/')
    setInputValue(tokenInput, 'tok2')
    const saveButton = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Speichern & Widgets aktualisieren'))
    await act(async () => { saveButton.click() })
    await act(async () => {})
    expect(setWidgetFeed).toHaveBeenCalledWith(expect.objectContaining({
      serverUrl: 'https://gym.example.com', token: 'tok2'
    }))
  })
  it('extracts the pure token when a whole feed link is pasted into the token field', async () => {
    await act(async () => { root.render(<PhoneWidgetsPanel />) })
    await act(async () => {})
    const [, tokenInput] = host.querySelectorAll('input')
    setInputValue(tokenInput, 'https://pop-os.tail94eb9d.ts.net/health-hub/api/widgets/summary?range=month&token=tok-pasted')
    const saveButton = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Speichern & Widgets aktualisieren'))
    await act(async () => { saveButton.click() })
    await act(async () => {})
    expect(localStorage.getItem('gym_widget_token')).toBe('tok-pasted')
    expect(setWidgetFeed).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok-pasted' }))
    expect(tokenInput.value).toBe('tok-pasted')
  })

})
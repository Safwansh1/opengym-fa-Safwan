// The three Health Hub home-screen widgets' deep links: action=add opens the
// ingredient calculator, action=scan the photo scanner (lib/widget-links.js).
import { describe, expect, it } from 'vitest'
import { WIDGET_DEEP_LINKS, widgetActionOfHash, widgetFeedUrl, widgetPageUrl, parseWidgetLink, extractWidgetToken } from './widget-links.js'

describe('widget deep links', () => {
  it('names the four targets the widget previews link to', () => {
    expect(WIDGET_DEEP_LINKS.trainings).toBe('#/statistik?tab=gym')
    expect(WIDGET_DEEP_LINKS.addFood).toBe('#/health-hub?sub=nutrition&action=add')
    expect(WIDGET_DEEP_LINKS.photoScan).toBe('#/health-hub?sub=nutrition&action=scan')
    expect(WIDGET_DEEP_LINKS.health).toBe('#/health-hub')
  })

  it('reads the quick action out of the hash and ignores anything else', () => {
    expect(widgetActionOfHash('#/health-hub?sub=nutrition&action=add')).toBe('add')
    expect(widgetActionOfHash('#/health-hub?sub=nutrition&action=scan')).toBe('scan')
    expect(widgetActionOfHash('#/health-hub')).toBe(null)
    expect(widgetActionOfHash('#/health-hub?sub=nutrition&action=delete')).toBe(null)
    expect(widgetActionOfHash('')).toBe(null)
  })

  it('builds the token feed URL with the chosen range', () => {
    expect(widgetFeedUrl('https://gym.example.com/', 'month', 'tok en'))
      .toBe('https://gym.example.com/health-hub/api/widgets/summary?range=month&token=tok%20en')
    expect(widgetFeedUrl('https://gym.example.com', 'year', 't'))
      .toContain('range=week')
  })

  it('builds the HTML widget page URL beside the JSON feed', () => {
    expect(widgetPageUrl('https://gym.example.com/', 'week', 't'))
      .toBe('https://gym.example.com/health-hub/widgets?range=week&token=t')
    expect(widgetPageUrl('https://gym.example.com', 'month', 't'))
      .toContain('range=month')
  })
})

describe("the native widgets' opengym:// links", () => {
  it('land on the same screens as the web deep links', () => {
    expect(parseWidgetLink('opengym://widget-stats')).toEqual({ to: '/statistik?tab=gym' })
    expect(parseWidgetLink('opengym://widget-add')).toEqual({ to: '/health-hub?sub=nutrition&action=add' })
    expect(parseWidgetLink('opengym://widget-scan')).toEqual({ to: '/health-hub?sub=nutrition&action=scan' })
    expect(parseWidgetLink('opengym://widget-health')).toEqual({ to: '/health-hub' })
  })
})

describe('extractWidgetToken (pasted links)', () => {
  it('keeps a bare token as it is', () => {
    expect(extractWidgetToken('tok-abc_123')).toBe('tok-abc_123')
    expect(extractWidgetToken('  tok-abc_123  ')).toBe('tok-abc_123')
    expect(extractWidgetToken('')).toBe('')
  })

  it('extracts the pure token from a whole summary or widget link', () => {
    expect(extractWidgetToken('https://pop-os.tail94eb9d.ts.net/health-hub/api/widgets/summary?range=week&token=tok99'))
      .toBe('tok99')
    expect(extractWidgetToken('https://pop-os.tail94eb9d.ts.net/health-hub/widgets?range=month&token=tok99')).toBe('tok99')
    expect(extractWidgetToken('"https://x.example.com/health-hub/widgets?token=a%20b"')).toBe('a b')
    expect(extractWidgetToken('token=tok7')).toBe('tok7')
  })
})

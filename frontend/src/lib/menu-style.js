export function getMenuStyle() {
  if (typeof window === 'undefined') return 'standard'
  return localStorage.getItem('opengym-menu-style') === 'tiles' ? 'tiles' : 'standard'
}

export function setMenuStyle(style) {
  if (typeof window === 'undefined') return
  localStorage.setItem('opengym-menu-style', style)
  // Dispatch event so other modules can react
  const event = new CustomEvent('opengymMenuStyleChanged', { detail: { style } })
  window.dispatchEvent(event)
}

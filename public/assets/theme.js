try {
  const selected = localStorage.getItem('sunny-theme')
  const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = ['light', 'dark'].includes(selected) ? selected : system
} catch {
  document.documentElement.dataset.theme = 'light'
}

try {
  const theme = localStorage.getItem('relay-theme')
  if (['glass','day','paper','night'].includes(theme)) document.documentElement.dataset.theme = theme
} catch {}

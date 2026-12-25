// The project's Statcounter page views count first visits, not every page load.
(() => {
  const page = 'https://1124jaewookim.github.io/lvlm-change-localization/'
  if (![page, page + 'index.html'].includes(location.origin + location.pathname)) return
  if (window.top !== window || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return

  const key = 'lvlm-change-localization:first-visit'
  async function countOnce() {
    // Reserve before sending, so even an immediate reload won't send another hit.
    // If persistent storage is unavailable, skip rather than count every refresh.
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      return
    }

    try {
      // Statcounter's basic counter for the author's site. Send only the canonical
      // page URL as the referrer, without query parameters or third-party cookies.
      await fetch('https://c.statcounter.com/12971284/0/2387cd11/1/', {
        mode: 'no-cors',
        credentials: 'omit',
        cache: 'no-store',
        referrer: page,
        referrerPolicy: 'no-referrer-when-downgrade',
        keepalive: true
      })
    } catch {
      // Let a later visit retry after a network failure.
      try { localStorage.removeItem(key) } catch {}
    }
  }

  function onVisible() {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', onVisible)
    // Serialize simultaneous first visits from several tabs in the same browser.
    if (navigator.locks) navigator.locks.request(key, countOnce).catch(() => {})
    else countOnce()
  }

  document.addEventListener('visibilitychange', onVisible)
  onVisible()
})()

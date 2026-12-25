// A separate first-visit flag for each counter keeps the older Statcounter
// history independent of the public total. No visitor identifier is sent.
(() => {
  const page = 'https://1124jaewookim.github.io/lvlm-change-localization/'
  if (![page, page + 'index.html'].includes(location.origin + location.pathname)) return
  if (window.top !== window || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return

  const key = 'lvlm-change-localization:first-visit'
  const publicKey = key + ':public'
  const counter = '1124jaewookim_lvlm_change_localization_visitors'

  // Reserve before sending, including during reloads. Without persistent
  // storage we can display the current value but should never increment it.
  function reserve(name) {
    try {
      if (localStorage.getItem(name)) return false
      localStorage.setItem(name, '1')
      return true
    } catch {
      return false
    }
  }

  function release(name) {
    try { localStorage.removeItem(name) } catch {}
  }

  async function showTotal() {
    const first = reserve(publicKey)
    const action = first ? 'hit' : 'get'
    try {
      const response = await fetch('https://countapi.mileshilliard.com/api/v1/' + action + '/' + counter, {
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: first
      })
      if (!response.ok) throw new Error('Counter unavailable')
      const {value} = await response.json()
      if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) return
      const total = document.getElementById('visitor-total')
      total.textContent = Number(value).toLocaleString('en-US')
      total.parentElement.hidden = false
    } catch {
      if (first) release(publicKey)
    }
  }

  function countOnce() {
    if (reserve(key)) {
      fetch('https://c.statcounter.com/12971284/0/2387cd11/1/', {
        mode: 'no-cors', credentials: 'omit', cache: 'no-store', referrer: page,
        referrerPolicy: 'no-referrer-when-downgrade', keepalive: true
      }).catch(() => release(key))
    }
    return showTotal()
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

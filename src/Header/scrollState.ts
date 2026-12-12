/** How far down the page, in pixels, it must be before the header turns into the frosted pill */
export const SCROLL_THRESHOLD = 8

/** Where a page remembers, for its reload, that the visitor left it scrolled down */
export const SCROLLED_KEY = 'header-scrolled'

/**
 * A small script that runs right after the header's HTML, before the page is first painted. The
 * server can't know how far down a reloaded page will be, so it always sends the header as it
 * looks at the top: big logo, no pill. Without this, a page reloaded halfway down would show that
 * look first, then shrink the logo and fade the pill in once the browser put the page back where
 * it was. So the script:
 * - sets the header's look from where the page is now;
 * - on a reload or Back/Forward, starts from where the visitor left this page (saved when they
 *   left it), since the browser puts the page back there a moment later;
 * - follows that first scroll while the page loads.
 * The header doesn't fade or shrink until the page has loaded (data-animate, set by HeaderClient;
 * globals.css), so these changes show at once. React then takes over the header's look.
 *
 * Plain ES5 in a string: it runs as is, before any of the site's JavaScript.
 */
export const scrollStateScript = `(function (threshold, key) {
  var header = document.querySelector('.site-header')
  if (!header) return
  function set(scrolled) {
    header.setAttribute('data-scrolled', scrolled ? 'true' : 'false')
  }
  try {
    var entry = performance.getEntriesByType('navigation')[0]
    var returning = !!entry && (entry.type === 'reload' || entry.type === 'back_forward')
    set(window.scrollY > threshold || (returning && sessionStorage.getItem(key) === location.href))
  } catch (e) {}
  function onScroll() {
    if (header.hasAttribute('data-animate')) {
      window.removeEventListener('scroll', onScroll)
      return
    }
    set(window.scrollY > threshold)
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('pagehide', function () {
    try {
      if (window.scrollY > threshold) sessionStorage.setItem(key, location.href)
      else sessionStorage.removeItem(key)
    } catch (e) {}
  })
})(${SCROLL_THRESHOLD}, ${JSON.stringify(SCROLLED_KEY)})`

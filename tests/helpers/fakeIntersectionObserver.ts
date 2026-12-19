import { act } from '@testing-library/react'

/**
 * The browser's IntersectionObserver, which jsdom doesn't have, as far as NearScreen
 * (src/components/ChurchMap/NearScreen.tsx) uses it: the tests say by hand when what it watches
 * comes near the screen. Stub it in with
 * vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver), and empty `made` between tests.
 */
export class FakeIntersectionObserver {
  /** Every observer made, oldest first */
  static made: FakeIntersectionObserver[] = []
  observed: Element[] = []
  disconnected = false

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {},
  ) {
    FakeIntersectionObserver.made.push(this)
  }

  observe(element: Element) {
    this.observed.push(element)
  }
  unobserve(element: Element) {
    this.observed = this.observed.filter((observed) => observed !== element)
  }
  disconnect() {
    this.disconnected = true
  }
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }

  /** The browser saying whether what it watches is now within its margin of the screen */
  report(isIntersecting: boolean) {
    if (this.disconnected) return
    act(() =>
      this.callback(
        this.observed.map((target) => ({ target, isIntersecting }) as IntersectionObserverEntry),
        this as unknown as IntersectionObserver,
      ),
    )
  }

  /** Everything every observer watches comes near the screen, as on a page scrolled through */
  static scrollThrough() {
    for (const observer of FakeIntersectionObserver.made) observer.report(true)
  }
}

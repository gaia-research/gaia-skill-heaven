import { Component, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'

/**
 * A page whose code is its own file, and the way out when that file does not
 * arrive: one more try, then, because a new release removes the files of the
 * one before it, one fresh load of the site. After that the visitor is asked.
 */
export function page<T extends ComponentType<any>>(load: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await load()
    } catch {
      await new Promise((r) => setTimeout(r, 700))
    }
    return load().catch(afresh)
  })
}

const TRIED = 'skill-heaven:afresh'

function afresh(why: unknown): Promise<never> {
  try {
    const last = Number(sessionStorage.getItem(TRIED))
    if (navigator.onLine && !(Date.now() - last < 60_000)) {
      sessionStorage.setItem(TRIED, String(Date.now()))
      window.location.reload()
      return new Promise(() => undefined)
    }
  } catch {
    // no storage, so no way to know whether this is the second time: ask instead of loading for ever
  }
  return Promise.reject(why)
}

export class Arrive extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="astray" role="alert">
        <p>This page did not arrive. Check the connection and load it again.</p>
        <button type="button" className="sh-cta" onClick={() => window.location.reload()}>Load it again</button>
        <a href="#/start">Install Skill Heaven</a>
      </main>
    )
  }
}

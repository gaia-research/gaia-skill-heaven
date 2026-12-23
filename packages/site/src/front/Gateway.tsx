import { useEffect, useRef } from 'react'
import type { Progress } from './pack'
import type { Gate } from './useVisit'

/**
 * The loading screen: black water and one line of light, as long as the share
 * of the files that has arrived. When it is whole it becomes the horizon the
 * opening starts on. Every figure is a real byte count.
 */
export function Gateway({ gate, progress, late, onSkip, onRetry }: {
  gate: Gate
  progress: Progress
  late: boolean
  onSkip(): void
  onRetry(): void
}) {
  const skip = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onSkip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSkip])

  const mb = (n: number) => (n / 1e6).toFixed(1)
  const share = gate === 'ready' ? 1 : progress.total ? Math.min(1, progress.have / progress.total) : 0
  const failed = gate === 'failed'
  return (
    <div className="gate" data-gate={gate}>
      <button ref={skip} type="button" className="gate__skip" onClick={onSkip}>
        Skip, enter now
      </button>
      <div className="gate__line" style={{ transform: `scaleX(${share})` }} aria-hidden="true" />
      <div className="gate__read">
        {!failed && (
          <p aria-hidden="true">
            {progress.total ? `${mb(progress.have)} of ${mb(progress.total)} MB` : 'Opening'}
            {late ? '. Still loading. Skip opens the page now.' : ''}
          </p>
        )}
        {/* said once each: the counter itself would never stop talking */}
        <div role="status">
          {failed
            ? <p>The scene did not load. Check the connection and try again, or enter without the opening.</p>
            : <p className="sr">{late ? 'Still loading. Skip opens the page now.' : 'Loading the opening.'}</p>}
        </div>
        {failed && <button type="button" className="gate__retry" onClick={onRetry}>Try again</button>}
      </div>
    </div>
  )
}

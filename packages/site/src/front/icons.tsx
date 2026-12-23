/** One stroke, one weight, drawn on a 16px grid. */
const base = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true, focusable: false } as const

export const Arrow = () => (
  <svg {...base}><path d="M2.5 8h10M9 4.2 12.8 8 9 11.8" /></svg>
)
export const Copy = () => (
  <svg {...base}><path d="M5.5 5.5h7v7h-7zM3.5 10.5v-7h7" /></svg>
)
export const Check = () => (
  <svg {...base}><path d="m3 8.6 3.2 3.2L13 5" /></svg>
)
export const Replay = () => (
  <svg {...base}><path d="M3.2 8a4.9 4.9 0 1 0 1.6-3.6M3.1 2.6v2.9H6" /></svg>
)
export const Picture = () => (
  <svg {...base}><path d="M2.5 3.5h11v9h-11zM2.5 10.6l3-3 2.6 2.6 1.6-1.6 3.8 3.6" /></svg>
)
export const Close = () => (
  <svg {...base}><path d="m4 4 8 8M12 4l-8 8" /></svg>
)
export const Down = () => (
  <svg {...base}><path d="M8 2.5v10.4M4.2 9.2 8 13l3.8-3.8" /></svg>
)
export const Play = () => (
  <svg {...base}><path d="M4.5 3.2v9.6l8-4.8z" /></svg>
)

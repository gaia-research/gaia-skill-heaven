import { useState, type ReactNode } from 'react'
import { DEFAULT_PLAN_PATHS, WINDOWS_PLAN_PATHS } from '@gaia-skill-heaven/status'
import type { Platform } from '../product'
import { Switch } from './parts'

const SYSTEMS = [['posix', 'macOS, Linux'], ['windows', 'Windows']] as const

/** Guessed from the browser, corrected by the visitor, then kept for the visit. Nothing is stored. */
let held: Platform | null = null
const guess = (): Platform => (typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent) ? 'windows' : 'posix')

export interface System {
  platform: Platform
  /** what the shell prints before a command */
  sigil: string
  /** the folders the shipped steps name, as this system spells them */
  paths: typeof DEFAULT_PLAN_PATHS
  /** how a variable is set in this system's shell */
  set(name: string, value: string): string
  /** the choice itself, for wherever a command depends on it */
  choice: ReactNode
}

export function useSystem(): System {
  const [platform, setPlatform] = useState<Platform>(() => held ?? guess())
  const pick = (p: Platform) => {
    held = p
    setPlatform(p)
  }
  const windows = platform === 'windows'
  return {
    platform,
    sigil: windows ? '>' : '$',
    paths: windows ? WINDOWS_PLAN_PATHS : DEFAULT_PLAN_PATHS,
    set: (name, value) => (windows ? `$env:${name} = '${value}'` : `export ${name}=${value}`),
    choice: <Switch<Platform> label="Your system" value={platform} options={SYSTEMS} onPick={pick} />,
  }
}

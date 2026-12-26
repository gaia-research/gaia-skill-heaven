import manifest from '../../../../plugins/skill-heaven/plugin.json'
import { LATEST } from '../release'

/**
 * What a visitor installs today. The version is read from the plugin's own
 * manifest when the site is built, so it cannot fall behind a release. What was
 * checked for that version is written by hand in release.ts, and is shown only
 * while it speaks about the version that ships.
 */
export const CURRENT = {
  version: manifest.version,
  checks: LATEST.pluginVersion === manifest.version ? LATEST : null,
} as const

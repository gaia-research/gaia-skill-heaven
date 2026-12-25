/**
 * Whether this platform can open a file so that no link on the way redirects it. Node offers no
 * way to do that on Windows (#400, docs/evidence/windows-local-files-400), so
 * `readConfinedFile` opens nothing there.
 */
export function confinedFilesSupported(): boolean {
  return process.platform === "darwin" || process.platform === "linux";
}

/** The platform's name in a message about what it does not support. */
export function platformLabel(): string {
  return process.platform === "win32" ? "Windows" : "this platform";
}

/** Why a local folder is no source here, for the person (#400). Skill files saved in the cache folder are none. */
export function localFolderUnsupported(): string {
  return `Using a local folder as a skill source ${unsupported()}`;
}

/** The same for any other local file that a setting or a folder names. */
export function localFilesUnsupported(): string {
  return `Reading local files ${unsupported()}`;
}

function unsupported(): string {
  return `is not supported on ${platformLabel()} yet, because Skill Heaven cannot safely rule out links there.`;
}

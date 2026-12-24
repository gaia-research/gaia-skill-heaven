/**
 * Whether this platform can open a file so that no link on the way redirects it. Node offers no
 * way to do that on Windows (#400, docs/evidence/windows-local-files-400), so nothing is read there.
 */
export function confinedFilesSupported(): boolean {
  return process.platform === "darwin" || process.platform === "linux";
}

/** The platform's name in a message about what it does not support. */
export function platformLabel(): string {
  return process.platform === "win32" ? "Windows" : "this platform";
}

/** Why a local folder is not read here, for the person (#400). */
export function localFolderUnsupported(): string {
  return `Reading skills from a local folder is not supported on ${platformLabel()} yet, because Skill Heaven cannot safely rule out links there.`;
}

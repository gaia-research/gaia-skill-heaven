# PROBE: can Node prove which file it opened on Windows? (#400)

**Date:** 2026-12-24. **Decision:** no local folder is a skill source and no catalog is saved on Windows; the
server says so in plain words. The one exception is the plugin's own files, below. **Where it stands
in the code:** `confined-file.ts`, `tree-cache.ts`, `shipped-file.ts`.

**The question.** On Linux and macOS a file is opened so that no link on the way can lead out of the
folder. `readConfinedFile` refuses everywhere else. Could Windows give the same guarantee?

**Hosts:** GitHub-hosted runners, Windows Server 2025 (10.0.26100) and 2022 (10.0.20348), NTFS, as an
administrator and as an ordinary user, Node 22.24.0; the first run also with Node 24.24.0. Runs
51594510238 and 51595169774, from a temporary branch. The Node 22.24.0 sources were read as well.

## What does not work

| Way | Result |
|---|---|
| Plain open | Follows junctions, folder links and file links. Node has no "do not follow" flag on Windows (`O_NOFOLLOW` is not defined), and its `fs.open` does not ask Windows for one |
| Open, then compare the real path, the links on the way and the file id | Catches a link that stays in place. Not a proof: each check looks the path up again, so a folder replaced between two checks can satisfy all of them. A constructed order did so in 6 of 6 runs; a random race never did, so a passing race test proves nothing here |
| Hold the folders with an exclusive open | The folder cannot be renamed meanwhile, but the open fails (`EBUSY`) when any program has it as its current folder or watches it, and other programs cannot list it |
| Open relative to a held folder, as on Linux | Not possible: Node turns every path into an absolute one first |

## What works

Keep the file open, take its id from the open file, and ask Windows for the name that belongs to the
id (`fsutil file queryFileNameById`). It needs no administrator rights. It named the file really opened
in every constructed case, and accepted no outside file in 9,383 racing tries, 235 of which had opened one.

It would show that at the moment of the lookup the open file is at that path, with no link on the way.
Its limits:

- A file with several hard links gets any one of its names, so such files would have to be refused.
- Names outside the console's character set come back damaged, unless `fsutil` runs in a UTF-8 console.
- It takes 15 to 21 ms for each file, 28 to 32 ms with the UTF-8 console. One summon from a local Tree
  opens 96 files this way (it asks for 98; two are not in the checkout), so about 3 seconds one after the other.
- Tried on the system drive only. Network, FAT and ReFS drives are untested.

## Why it was not built

- It rests on the printed text of another program, which a company policy may block.
- It adds about 3 seconds to each summon from a local Tree.
- It covers reading only. Saving the catalog also needs folders created and files replaced safely.
- What refusing costs is small: the website and GitHub repositories work on Windows, and without a
  network the catalog shipped with the plugin is used.

## The exception: files the plugin ships

The plugin's own Arbor records and content pins are read with a plain open on Windows. They lie beside
the server's code, so whoever can change them can change the server itself, and a guarded open would
protect nothing. `shipped-file.ts` finds their folder from the code's own location, at one fixed place, and
takes no folder as a parameter. It refuses links it sees, anything but a regular file, and files over
16 MB. No path that somebody names gets there: `ARBOR_IDENTITY_PATH` and `ARBOR_PUBLICATION_PATH` are still
refused, even when they name the shipped folder. Linux and macOS open these files with the guard, as before.

## What would be needed

- An open in Node that does not follow links, or the final path of a file that is already open. Either
  removes the need for `fsutil`.
- Otherwise the lookup above, with everything it cannot prove refused.
- For saving the catalog, a separate design for creating the folder and replacing the file.

`packages/skill-summon/test/local-folder-windows.test.ts` pins the refusal and its messages on every
platform, for a plain file, a file link, a junction and a folder replaced meanwhile, and that the exception
covers the shipped files only.

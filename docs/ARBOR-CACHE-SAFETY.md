# Arbor cache safety

Arbor publication and canonical-identity files are optional offline enrichment.
A failure leaves their evidence unknown; it must not break ordinary retrieval.
A local receipt proves byte consistency, not upstream authenticity or behavioral
acceptance.

## Opening files without following replacement symlinks

A realpath/lstat check followed by ordinary `open` is raceable. Both loaders now
share one reader with kernel-enforced opening:

- **macOS:** Darwin's `O_NOFOLLOW_ANY` (`0x20000000` in `sys/fcntl.h`) refuses
  symlinks in every path component, including the final file. Node 22 exposes
  only the weaker leaf-only `O_NOFOLLOW`, so the Darwin constant is explicit.
  The standard `/tmp` and `/var` aliases are mapped to `/private` before opening;
  arbitrary publication paths are never canonicalized through a late realpath.
  Older kernels that reject the flag fail closed.
- **Linux:** each component is opened with `O_NOFOLLOW`, relative to a held
  directory descriptor through `/proc/self/fd`. Directory handles remain open
  until the read finishes. This requires an accessible proc filesystem.
- **Other platforms:** this reader currently reports unavailable instead of
  silently reverting to a raceable opener. This is a real platform limitation
  for Arbor enrichment, not a claim of full cross-platform support. Ordinary
  summon functionality remains independent of this optional cache.

The opened object must be a regular file. Tests replace the leaf, a directory,
and an ancestor above the publication root *after* successful path validation;
plain reads follow the outside replacement, whereas the shared reader refuses.
This does not authenticate the publisher or protect against an authorized writer
changing an ordinary in-root file's contents. Receipt hashes still have their
separate role.

## Identity freshness

Skill Heaven no longer derives an identity (founder ruling H1, 2026-12-03; SPEC
§4.4). The bundled `plugins/skill-heaven/data/arbor-identity.json` is a verbatim
copy of the Tree-published `gaia.arbor-identity/v1` file, and
`arbor-identity.provenance.json` beside it is its receipt: source URL, Tree
commit, `sourceRevision`, sha256 of the exact bytes, and capture date.

- `vendor-arbor-identity.ts --check` verifies the committed bytes against the
  receipt and never rewrites either. A day passing is not a change; only an
  explicit re-vendor (`--tree <checkout> --commit <sha>` or `--url <identity URL>`)
  records a new capture date.
- At runtime, vendored bytes that disagree with their receipt are `malformed`
  and are not used.
- The persisted cache stores the identity bytes, or the absence, that the live
  read saw, beside the publication they travelled with. An offline re-read
  reclassifies those same bytes, so it discloses the same state the live read
  did. A cached record from the retired Heaven-built schema reads as
  `incompatible`; it is never silently upgraded.
- An identity whose `sourceRevision` differs from the retrieval index's is
  `stale`. That is disclosed, not repaired: its pins are refused for that corpus.

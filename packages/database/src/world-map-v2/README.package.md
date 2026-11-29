# Native WorldMap V2 packages and global templates

`exportNativePackage(authority, store, options?)` exports a real ZIP32 archive with
`HAIRUIBO_WORLD_MAP_V2` manifest version `2.4.0`. It includes every retained saved
revision by default. `{ currentOnly: true }` exports the head alone and records
`historyOmitted: true`; drafts are never implicitly saved.

`inspectNativePackage(bytes, options?)` validates the entire archive and returns
detached snapshots, original revision metadata and source identity. Terrain
Float32/NoData bytes, sparse pages and generation provenance remain exact. Scene
metadata remains JSON; each exact AssetVersion's bytes are externalized into
SHA-256 resources and restored as a Uint8Array. Resource chunks are deduplicated
by hash. A repeated AssetVersion UUID with different format/bytes is rejected.
Original revision content hashes are source provenance, not signatures.

`importNativePackage(db, store, newAuthority, bytes, options?)` requires a store
bound to the supplied database and an empty target with fresh WorldMap/document
UUIDs. Main provides the project/map/document authority. Internal region, layer,
object and parent UUIDs are consistently remapped across all imported history;
exact AssetVersion UUIDs and immutable bytes are preserved. Every history save
runs inside one outer SQLite transaction. Failure, revoked authority or
cancellation rolls back all revision/head rows. Published but unreferenced blobs
can remain after rollback and are recoverable by the existing storage collector.

Options support `signal` and `onProgress({ phase, completed, total })`, with phases
`EXPORT`, `INSPECT` and `IMPORT`. Synchronous work checks cancellation at bounded
boundaries; callbacks may request cancellation between revisions. There is no
background worker or live provider in this API.

Limits: 64 MiB archive input/output, 128 MiB total declared uncompressed resources
and materialized snapshot/asset history, 2048 ZIP entries, 4 MiB outer manifest,
existing per-snapshot/per-asset/chunk limits. All central and local headers are
checked before decompression. Inflation has a hard output limit per entry;
actual size, CRC and resource SHA-256 must match. Highly compressible valid flat
terrain is accepted without an arbitrary ratio threshold. Only `manifest.json`
and `resources/<lowercase-sha256>.bin` paths are accepted. ZIP64, encryption,
data descriptors, extras/comments, links, duplicate/case-colliding paths, hidden
or overlapping entries, unsupported versions and dangling resources are rejected.
Nothing is extracted to caller-selected filesystem paths.

`GlobalTemplateLibrary(trustedAbsoluteRoot)` stores immutable package hash files
and UUID-named metadata files. `add(name, packageBytes)`, `list()`, `read(id)` and
`instantiate(id, db, store, newAuthority)` provide independent reusable copies.
Main owns the root; no renderer path is accepted. Ancestors and files are checked
for symlinks, aliases and unsafe hard links. Writes use exclusive staging, fsync
and exclusive publication. The library has a 128 MiB disk budget and 4096 file
limit. Package files left unreferenced by an interrupted metadata publication
consume this budget; this implementation does not automatically delete templates.
Windows file bytes are fsynced, but directory fsync is unavailable through Node.

Tests use real ZIP archives and SQLite under `.tmp/full/storage`; no production
database or global user library is touched.

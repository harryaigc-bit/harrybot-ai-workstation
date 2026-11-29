# WorldMap V2 storage boundary

Main explicitly calls `installWorldMapV2Schema(db)`, then constructs
`new RevisionStore(db, absoluteTrustedRoot, options?)`. The namespaced migration
`wmv2_001_document_history` uses the existing MigrationRunner and leaves every
production registry and V1 table unchanged. Historical revisions cannot be
updated or deleted through ordinary SQL. Its generic rollback deliberately fails;
archival/migration requires a separate future workflow.

`save(authority, request)` validates the snapshot through core `restoreTerrain`,
copies canonical content and checks the exact project/map/document scope, live
Main callback, UUID epoch and writable capability. Main must issue and retain
the authority object; this is not a renderer authorization API. The renderer
request contains an operation UUID, expected saved head, epoch and snapshot,
and accepts no filesystem path. The same operation and payload returns the
same acknowledgment even if later saves have advanced the head. A changed
payload or stale head fails without overwriting an earlier revision.

`load(authority, revision?)` verifies manifest SHA-256, every chunk size/hash
and core snapshot validity before returning detached bytes. `list(authority)`
returns immutable revision metadata. `recover(authority)` verifies all retained
historical dependencies before collecting unreferenced blobs; it requires a
writable capability. Every saved revision remains a GC root. Staging files are
unlinked first to recover the temporary hard-link publication crash window.

Both publication and recovery hold `BEGIN IMMEDIATE` on the same SQLite
database. Bytes are staged exclusively and fsynced, published without overwrites,
verified, then referenced by a DB transaction that updates the saved head by
compare-and-swap. A precommit failure leaves no revision/head changes; orphan
files may remain for recovery. An after-commit acknowledgment failure leaves a
complete saved revision that an idempotent retry can acknowledge.

A root owner marker binds resources to the database's persistent random owner
token and canonical database filename. Reusing a root for an unrelated DB or a
copied DB at another filename fails before recovery can delete resources.
Database relocation therefore needs an explicit future storage relocation tool;
silently pointing a copied database at the original root is unsupported.
Every root ancestor is checked for links/junctions, blobs use generated SHA-256
names, and linked/nonregular resource files are rejected. These checks protect
the application boundary; the host remains responsible for restricting OS write
access to its private storage directories.

Limits are explicit and refuse additional saves rather than evicting history:

- Dense 2.1 snapshot: 5,242,880 bytes, additionally bounded by its original core limits.
- Paged 2.2 snapshot: 41,943,040 bytes, at most 128 complete unique-owner pages.
- Chunk: 327,680 bytes.
- One manifest: 1,048,576 UTF-8 bytes.
- All retained manifests: 16,777,216 bytes; at most 4,096 saved revisions per DB.
- Published and staging bytes: 536,870,912 bytes per root.

Options can lower the disk/history byte budgets and inject faults at `staging`,
`staged`, `publication`, `linked`, `published`, `beforeCommit` and `afterCommit`.
The actual process-crash tests exit without JS unwinding at five checkpoints,
reopen SQLite, repeat recovery and retry the save.

Node fsyncs files on all supported platforms. Directory fsync is performed on
Unix; Windows does not expose it through this Node API. Process-crash integrity
is tested. Abrupt machine power-loss durability is platform/filesystem dependent.

Focused verification from `packages/database`:

```text
pnpm exec vitest run src/world-map-v2
pnpm typecheck
pnpm exec eslint src/world-map-v2
```

All disposable databases and crash artifacts stay in the worktree's
`.tmp/full/storage/`. No real user database is opened by these tests.

Version 2.2 manifests retain the validated sparse layout, original expansion
anchor and versioned generation parameters. Load restores saved page values
directly; it never reruns the generator. Version 2.1 retains its original byte
and chunk limits. Both versions use the same publication/CAS/recovery boundary.

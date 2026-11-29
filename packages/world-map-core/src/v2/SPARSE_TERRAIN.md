# Bounded synchronous page-backed terrain

`SparseTerrain.create(input, options?)` is an explicit validated model separate
from the original dense Phase 2A constructor. Dense allocation limits are unchanged.
Terrain samples have one owner selected with floor division, including negative
coordinates and the complete positive outer sample edge. Every 256² owner page
packs Float32 little-endian elevation followed by one validity byte per sample.
Off-bounds page slots are canonical NoData (zero elevation, zero validity).

The finite rectangular domain has at most 8,388,608 logical samples and 128
backing pages (40 MiB). Mutable LRU residency is at most eight pages (2.5 MiB),
and callers may lower it. Atomic patches additionally stage at most 16 touched
pages (5 MiB) and 16,384 changed samples. Page eviction flushes to the backing;
authoritative edits also publish atomically to backing before cache invalidation.
Neither display views nor cache entries own separate business state.

The current backing is bounded immutable in-memory bytes. `TerrainPageBacking`
defines detached reads and atomic replacement commits for a future disk adapter.
This implementation does not provide background disk IO, async page requests,
or a page-request cancellation API; cancellation/stale async result claims do
not apply. Resident memory is bounded independently of backing memory. Capturing,
validating or saving a full snapshot uses bounded transient copies in addition
to resident/backing memory. This is a paged rectangular model, not an unbounded
world, streaming database or arbitrary disconnected tile topology.

`generateTerrain(input, parameters)` produces a 2.2 snapshot with versioned
`value-noise-v1` provenance. Noise uses world coordinates and recorded seed,
amplitude, wavelength and base elevation. Saved page values are authoritative;
restore reads those values without running generation.

`planTerrainExpansion(reader, target, options, sourceSnapshot?)` returns a new
snapshot and leaves its reader unchanged. `expansionBounds(reader, direction,
extent)` calculates a directional target in lattice cells. Expansion preserves
every existing valid value and NoData slot. FLAT continues the nearest original
boundary elevation outward; NATURAL adds smooth noise differences with zero
displacement at the original boundary. Owner-page sharing prevents seam cracks.

The first expansion records the original boundary, source draft revision and
parameters as an immutable continuation anchor, bounded to 8,192 boundary samples.
Later expansions retain that anchor: east→north and north→east produce identical
new values for the same original terrain and parameters. Parameters cannot change
partway through the same anchored continuation. Later user edits remain exact;
they do not implicitly rewrite the original generation anchor.

Sparse instances supply their continuation automatically. Session reader wrappers
must pass their current snapshot as the fourth argument; its scope, coordinates,
bounds and current samples are checked, and stale source snapshots are rejected.
The session can restore the returned snapshot and a triggering edit together as
one undoable transaction. Camera reads never call the expansion API.

Snapshot 2.2 validates identities, coordinate precision/range, bounded domain,
sorted unique owner IDs, full byte counts, finite Float32s, strict validity,
canonical off-bounds bytes, generation parameters and original boundary metadata.
Unknown metadata fields are dropped while copying only known fields. All sample
bytes are detached and validated before authoritative page allocation.

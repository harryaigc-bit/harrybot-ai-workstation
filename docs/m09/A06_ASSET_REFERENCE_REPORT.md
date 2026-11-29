# A06 sourced neutral Asset References and media transport

Baseline A05 `4c0d71dcc213853d5dcc1c7a9e1e4ae46814f4ff`, observed CLEAN.

`resolvePromptAssets` reads the already captured existing owner snapshots and validates the official Core AssetContext through package root. It supports the nine formal reference types (image/video/audio/character/scene/object/costume/action/expression), explicit director role/purpose and selected Character bindings. IDs, Project ownership, Asset version ownership, original source revision and declared units are retained. Canonical Character, Scene, Location, ActionSequence and Expression sources remain their original owners; semantic costume/object/character uses of an uploaded asset are explicit selections. No new asset library or model tag mapping is introduced.

`readPromptMedia` validates Project scope, active source, physical containment, junction/symlink rejection, declared MIME family, exact size/hash and unchanged file observations. A bounded read remains bounded if a file grows. It returns actual base64 bytes rather than local paths. The default32MiB limit is a configurable host memory bound, never a model capability or video-duration assertion. File handles always close; source retrieval does not write health/facts.

`attachPromptAssets` requires one explicit valid media slot for every selected medium. It passes real bytes into the official neutral context, preserves Script facts, retains official AssetContext and source provenance, and fingerprints reference choices/placements through public Core helpers. Variant compilation forwards that AssetContext to the selected public ModelAdapter. Model labels arise inside Core Compiler/Renderer after this boundary.

Evidence `.tmp/m09/logs/`: reference public-path RED11 and context-attachment RED1 confirmed; GREEN14/14 across reference/owner/context tests. Real public M08 services provide native sources and Global Action/Expression data. Media reference metadata fixtures are explicitly synthetic (video/audio header fixtures do not prove vendor decoding); the bounded file/context test reads an actual PNG. Engine full50/50 plus Node package/lifecycle10/10, AssetCore full231/231; failures0. Affected build/typecheck/lint/format/diff/root-import checks pass, warnings0. M08 seal and migrations unchanged. Actual Core planning/adaptor/provider/Electron flows remain assigned to later stages.

`ASSET_REFERENCE_BRIDGE_PASS=YES`. H05 still awaits A11 scoped/portable source retrieval; H08 awaits A07/A11/A14 actual runtime evidence.

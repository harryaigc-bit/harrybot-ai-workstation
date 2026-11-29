# A03 sourced prompt contexts

Baseline: A02 `9e2f93611f42e87b844dac3d7388b08c7e2d6f7a`, observed CLEAN before this stage.

`buildPromptContext` is the public workstation entry for Natural Language and Script. It returns source IDs/fingerprint/provenance/GAPs, explicit independent configuration and the finite official Core context. Required facts that lack a verified projection reject before entry. It does not create a new fact source or Director Planning implementation.

- Natural Language preserves explicit authored text and selected factual Scene/Location/relationship prose. A07 invokes Core's existing PRIMARY structured semantic understanding and model-neutral planning phases; A03 does not claim a model execution occurred during context construction.
- Script reads the selected real Script document's ordered text, calls Core's public `ScreenplayParser` and `mapScriptDocumentToDirectorIR`, and retains the official sourced parser/intelligence result. The mapper produces no Shots. Director Planning remains a later Core public call.
- Host source fingerprint covers authored inputs/constraints, semantic original facts, Script content versions, IDs and asset hashes. Canonical object ordering and unordered selected source families are stable. Target model/version/output, Creative Profile, local transport paths and observed runtime clocks are independent; full source observations remain in provenance.
- `platformId=hairuibo-workstation` identifies the host and remains constant across target selection. No H3 grammar preference or model duration limit enters the context. Positive 300-second duration passes unchanged.
- Configuration/input/controls reject unknown fields, malformed payloads, unsupported enums, missing Script, blank authored input, invalid bounds and required GAPs using registered PRM errors. Core integration input validation and credential-key rejection are reused through package root.

Evidence: `.tmp/m09/logs/a03-context-red.log` confirms five actual public-entry RED failures; `a03-context-green.log` reports16/16; real Character/Script services verify selected order invariance and authored edits changing fingerprint. `a03-engine-all-final.log` reports31/31 workstation engine tests plus3/3 installed Core contract tests, exit0. Domain tests2/2, affected typecheck/build/lint exit0 with no warnings. Format/diff/root-import checks pass. No historical migration or Core source changed.

`PROMPT_CONTEXT_PASS=YES`. H05/H08 remain stage-owned until A06/A07/A11/A14 complete their assigned evidence.

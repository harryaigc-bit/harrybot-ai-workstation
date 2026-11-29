# M09 blocker closure execution plan

Authorized scope: Core public contracts and internal final release; workstation documentation only. No M09 product implementation, persistence, IPC, UI, compiler or formal feature branches. All transient output stays in each closure worktree `.tmp`.

1. Preserve the original PREP audit at `af5ad452efcfc2025332a818716dba2253045cee`; closure branch starts at that commit. Core starts at `73a63b289658643a185b4c0eff2c2c1fd68f7836` in its independent worktree.
2. Read the entire audit and verify every blocker/HIGH against actual source. Classifications must preserve proved risks; readiness remains NO if any predevelopment gate remains.
3. Freeze one root-only M09 consumption path around the existing PromptGenerationContext, generatePrompt, HairuiboDirectorIR /1 and compileForTarget. Keep /2 as a compatibility planning DTO with Core-owned one-way conversion, not a second M09 fact source. Add versioned boundary validation only where the existing public contract lacks it. Demonstrate the external public path without private imports.
4. Fix existing Variant contracts with explicit modelVersion, versioned key/schema compatibility and independent provenance fields. Demonstrate RED before implementation and GREEN after, including repeat generation, each identity dimension, legacy identities and capability/compiler changes.
5. Build an isolated release/runtime closure using existing tools and sealed dependency archives. Run the full official Core suite, actual typecheck/build scripts (no lint script exists), package integrity and public consumer smoke. Do not modify Desktop dependencies or install packages.
6. Finalize the existing 2.1.0 release convention only when all release gates pass; preserve historical tags. Commit Core fixes separately and record release source commit, checksum, public manifest and known limitations.
7. Update the audit and create the blocker closure report with real file:line citations, nine HIGH dispositions, stage map, window ownership and final flags. Commit documentation, verify clean branches and unchanged M08 seals, then STOP for acceptance.

Independent ownership: Variant agent owns `src/prompt-variant/**`, affected identity call sites/tests only; parent owns public integration module, root exports and release files. Risk auditor is read-only to workstation/Core source and writes its evidence only under workstation closure `.tmp`. Any overlap is coordinated before editing.

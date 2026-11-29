# MetaHuman Candidate A — Review Notes (November 4, 2026)

Sheet: `candidate-a-comparison-sheet.png` (built by `scripts/facs/compose-head-comparison.ps1` from `comparison-spec.json`).

**What the images are.** MetaHuman Creator viewport captures in Unreal Engine 5.8.2 (Studio lighting, 2k textures, Epic auto-rig _joints only_). They are not application renders and no FACS baking or app integration has been done. The corner text is Creator's status overlay. The CF01 column is the current in-app head for comparison. No similarity percentage is claimed.

**How the face was built.** 50/50 face-model blend of the MetaHuman presets Aera and Tuya, then fitted to the reference photo with Epic's `FitStateToTargetVertices`. The fit targets are eyelid/lip/philtrum contours found by Unreal's own face tracker in the photo, plus hand-marked lower brows, nose-wing width, cheek/jaw outline and chin (`E:\hairuibo-metahuman\HairuiboFacsHead\Scripts\data\manual_curves.json`). The fitted curves land within 0.25 px and the outline within ~2 px in the fitted camera. That is a 2D frontal measure only; the profile is not constrained by the photo. Hair `Hair_S_BrushCut`, eyebrows `Eyebrows_M_FlatThick`, skin lightness 0.15 / redness 0.48, dark brown irises.

**Poses.** Single-frame animations of Epic's facial controls: eyes closed = `eyeBlinkL/R` 1.0; smile = `mouthCornerPullL/R` 1.0 + `eyeCheekRaiseL/R` 0.4; mouth open = `jawOpen` 1.0. These are Epic control values, not the app's canonical AU mapping (that comes later).

**Observations for the reviewer.**

- Reads as a natural East Asian adult; closer to the reference than CF01 overall. Still more masculine than the reference: brows heavier and a little arched, jaw firmer, lips slightly fuller.
- Eyes closed: lids close completely, no exposed eyeball; a reddish line shows along both lid creases (blink wrinkle colour map) — to fix.
- Smile and mouth open deform cleanly; with jawOpen alone the lips round and cover the teeth.
- Skin is uniformly lit studio rendering; the reference photo is flatter and lighter.

**Not done yet.** Full rig with corrective blendshapes and export/assembly need ≥10 GiB free commit memory; this PC has no active page file until Windows is restarted. FACS AU baking, the runtime model adapter and in-app verification start only after approval.

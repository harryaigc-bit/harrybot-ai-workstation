# FACS Head Replacement — MetaHuman Creator Setup Guide

Date: November 4, 2026. Decision: Zhang chose Epic MetaHuman as the replacement source for the FACS 3D head (see `CLAUDE_FACS_MODEL_REPLACEMENT_HANDOFF_EN.md`). Zhang confirms the licence terms on Epic's licence page himself; this guide does not interpret them.

Scope of this stage: build a candidate face in MetaHuman Creator that matches `docs/m14/facs-photo-reference/asian-neutral-reference-v1.png`, then review neutral / side / closed-eye / smile / open-mouth comparisons. **No FACS rigging, baking, adapter or application change happens until Zhang approves the candidate.** Epic's own MetaHuman auto-rig is part of this stage only because Creator cannot preview expressions without it.

## 1. Install locations (all on E:)

| Item                       | Location                                        | Notes                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unreal Engine 5.6 or later | `E:\Epic Games\UE_5.x`                          | In the Epic Games Launcher install dialog, change the folder to `E:\Epic Games`. Untick target platforms not needed (Android, iOS, Linux); keep Starter Content optional. |
| Derived Data Cache         | `E:\UnrealDDC`                                  | Set the user environment variable `UE-LocalDataCachePath=E:\UnrealDDC` before first launch, otherwise the cache grows on C:.                                              |
| Unreal project             | `E:\hairuibo-metahuman\HairuiboFacsHead`        | Blank C++-free project, no starter content.                                                                                                                               |
| Exported source assets     | `D:\hairuibo-3d-assets\facs-head\metahuman-v1\` | Created later, after approval; next to the other rollback points. Old v5/production directories stay read-only.                                                           |

E: had 165 GB free on November 4, 2026. The Epic Games Launcher itself already lives in `C:\Program Files\Epic Games\Launcher` and stays there.

Enable the MetaHuman plugins in the project (Edit → Plugins, search "MetaHuman"; enable the MetaHuman Creator / MetaHuman Character plugins the installed version lists), then restart the editor. Sign in to the Epic account when Creator asks; auto-rigging and high-resolution texture synthesis use Epic's cloud service.

## 2. Target proportions from the reference

Measured on the 1312×1199 reference (manual landmarks; image left = subject's right). A single frontal photograph defines no depth, so profile features (nose bridge height, chin projection, lip projection) are judgement calls checked against typical East Asian adult proportions and then by Zhang's eye. Units are pixels and ratios to the interpupillary distance (IPD = 237 px).

| Measurement                           | Pixels                | ÷ IPD       | What to aim for in Creator                                                                                                      |
| ------------------------------------- | --------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Pupils                                | (545,535) (782,535)   | 1.00        | Level eyes, no tilt                                                                                                             |
| Inner canthi distance                 | ≈ 140                 | ≈ 0.60      | Fairly wide-set inner corners                                                                                                   |
| Eye fissure width                     | ≈ 110–120             | ≈ 0.48      | Narrow-to-medium almond eye                                                                                                     |
| Eye aperture height / width           | ≈ 35 / 115            | ≈ 0.30      | **Low aperture.** Monolid-to-low-crease upper lid, slight epicanthic fold, lid covers top of iris; no visible sclera above iris |
| Outer canthus vs inner canthus height | ≈ level               | —           | Neutral to very slight upward cant                                                                                              |
| Brows                                 | y ≈ 455–480           | —           | Straight, low, fairly thin brows, about 0.3 IPD above the pupil line                                                            |
| Nose (alar) width                     | ≈ 142                 | ≈ 0.60      | Equal to the inner canthi distance; soft rounded alae; **low, broad nasal bridge**                                              |
| Subnasale                             | y ≈ 716               | —           | Short nose: pupil → subnasale ≈ 0.76 IPD                                                                                        |
| Mouth width (commissures)             | ≈ 185–205             | ≈ 0.78–0.86 | Mouth slightly narrower than the pupil distance; do not widen                                                                   |
| Upper vermilion height (centre)       | ≈ 26                  | ≈ 0.11      | **Thin, flat upper lip with a weak Cupid's bow**                                                                                |
| Lower vermilion height (centre)       | ≈ 42                  | ≈ 0.18      | Fuller lower lip, ratio lower/upper ≈ 1.6                                                                                       |
| Lip seam (stomion)                    | y ≈ 806               | —           | Straight seam, corners neither up nor down                                                                                      |
| Subnasale → stomion                   | ≈ 90                  | ≈ 0.38      | Short philtrum                                                                                                                  |
| Stomion → menton                      | ≈ 147                 | ≈ 0.62      | Moderate chin height                                                                                                            |
| Face width at cheekbones              | ≈ 525                 | ≈ 2.2       | Broad, flat midface; cheekbones forward-facing rather than sculpted                                                             |
| Jaw width at mouth level              | ≈ 440                 | ≈ 1.85      | Soft V-taper, small rounded chin, no square mandibular angle                                                                    |
| Hairline → brow → subnasale → menton  | 287 / 465 / 716 / 953 | —           | Short upper third (low hairline); middle and lower thirds about equal                                                           |
| Ears                                  | outer ≈ 333 and 989   | —           | Ears visible and slightly protruding from the head in front view                                                                |

Earlier landmark notes (`scripts/facs/measure-cf01-reference.py`) recorded mouth corners at (580,808) and (785,813) including the shadowed commissure ends; my reading of the visible lip line ends nearer 765. Both are listed above as a range.

## 3. Creator steps

Menu and panel names below follow MetaHuman Creator in UE 5.6; where the installed version labels something differently, the screenshot wins and this guide is updated.

1. **Create the character.** Content Browser → right-click → MetaHuman → MetaHuman Character. Name it `MH_FacsHead_A`. Open it.
2. **Start from presets (Head → Blend).** Pick 3–4 adult East Asian presets with a neutral-to-androgynous look and blend them until the overall face shape is close before any sculpting. Avoid presets with a strong brow ridge, square jaw, or high nasal bridge. Keep a note of which presets and weights were used (for the provenance record).
3. **Body.** Neutral adult, medium-slim neck, about 165–172 cm. Only the head and neck ship; the body matters only for neck proportions.
4. **Sculpt (Head → Sculpt / region handles), in this order:**
   1. Face width and jaw: broad cheekbones, soft V jaw, small rounded chin (table rows "Face width", "Jaw width").
   2. Eyes: lower the aperture, lower the upper lid crease toward monolid, add the inner-corner fold, keep the eyes level. Check that the upper lid covers the top of the iris in neutral. **Do not let the eyeballs sit forward of the lids** — check this from the side.
   3. Nose: lower and broaden the bridge, round the tip, alae to the inner canthi width.
   4. Mouth: narrow the mouth to ≈ 0.8 IPD, thin and flatten the upper lip, weaken the Cupid's bow, fuller lower lip, straight seam, short philtrum.
   5. Brows: low and straight.
   6. Side view pass: moderate lip projection (not protruding), soft chin, slightly flat midface profile.
5. **Skin.** Light warm East Asian tone, low redness (the reference has very little flush), fine pores, a few small marks are fine; no makeup. Keep roughness moderate — the reference skin is matte with a light sheen on the nose and forehead.
6. **Eyes.** Dark brown iris, nearly black limbal ring; default sclera with slight warmth.
7. **Eyebrows.** Thin, straight, black-brown, slightly sparse.
8. **Hair.** The shortest natural black crop available (buzz/crew cut); black with a very slight brown tint. Hairline low and straight across the forehead, tapered sides, ears clear. If only strand grooms look right, still choose one; card versions for the runtime are handled after approval.
9. **Auto-rig.** Use Creator's rig step (full facial rig) so expressions can be previewed. This uses Epic's cloud service under Zhang's signed-in account.
10. **Save** the project. Do not assemble or export anything yet.

## 4. Comparison set for approval

Fixed camera in the Creator viewport (or a level with a CineCamera): 28° vertical field of view to match the application camera (`head-preview-controller.ts`), grey background (≈ #858585), one soft key light from upper left-front plus soft fill. Same framing for every state.

| State         | How to pose in Creator (expression/face-board preview) | Compared against                                                          |
| ------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Neutral front | no expression                                          | reference photo + current v5 `runtime-neutral-front-close.png`            |
| Neutral side  | no expression, 90° profile                             | current v5 `runtime-neutral-side-close.png` (no reference profile exists) |
| Closed eyes   | both eye-blink controls at 100%                        | current v5 `runtime-au43-100-front-close.png`                             |
| Smile         | both lip-corner-pull controls at 100%                  | current v5 `runtime-au12-100-front-close.png`                             |
| Open mouth    | jaw-open at 100%                                       | current v5 `runtime-au26-100-front-close.png`                             |

The reference photograph exists only for the neutral front view. The other four states are judged on naturalness (no protruding eyes, no exposed eyeball on closure, plausible teeth and tongue, natural lip contours), not on similarity to a photograph.

These renders are **Unreal renders of a candidate**, not the application. In-app evidence comes only after approval, export and integration. No similarity percentage is claimed.

Comparison sheets are assembled with `scripts/facs/compose-head-comparison.ps1` into `docs/m14/facs-metahuman-v1/candidate-a/`.

## 5. What happens after approval (not started)

Export the approved character (DNA + mesh + textures) to `D:\hairuibo-3d-assets\facs-head\metahuman-v1\`, rebuild it in Blender with editable controls, bake the canonical 31 AUs (L/R/B), eye closure, correctives, and teeth/tongue/jaw followers from the MetaHuman rig controls, add an explicit model adapter in the runtime, and verify in Electron on a copied profile. The current CF01 v5 assets stay in place as the rollback point until that is accepted.

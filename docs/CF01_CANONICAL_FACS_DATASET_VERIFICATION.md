# CF01 Canonical FACS Dataset Verification

> Historical source-verification evidence. Production seed activation and current seal status are recorded in [FACS_CANONICAL_DATA_TAKEOVER_SEAL.md](FACS_CANONICAL_DATA_TAKEOVER_SEAL.md).

Date: 2026-10-01  
Scope: local source verification and Canonical data validation only. `6.fbx` was not opened or changed. No database seed, Shape Key, AU deformation, GLB export, F02 work, or Three.js mapping was performed.

## 1. Official Source Verification

Both files are present in the user-designated local archive. Their byte lengths, PDF metadata, visible title pages, author lines, page counts, and SHA256 values were checked. The Manual’s 2002 preface says the Investigator’s Guide was updated and included with this edition; both PDFs name Paul Ekman, Wallace V. Friesen, and Joseph C. Hager. The Guide retains earlier 1978 material and carries a 1978/2002 copyright notice; it is the 197-page Guide included with the verified 2002 set.

| Document             | Local path                                                                              | PDF title / cover label                                | Authors                                         | Edition year | Pages | SHA256                                                             |
| -------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- | -----------: | ----: | ------------------------------------------------------------------ |
| FACS 2002 Manual     | `D:\hairuibo-3d-assets\facs-head\references\facs2002\FACS_2002_Manual.pdf`              | _Facial Action Coding System_ / _The Manual on CD ROM_ | Paul Ekman; Wallace V. Friesen; Joseph C. Hager |         2002 |   527 | `6c113b6d3de6907f1824d4096271a3b946636553bd2428a2eb2698162414644b` |
| Investigator’s Guide | `D:\hairuibo-3d-assets\facs-head\references\facs2002\FACS_2002_Investigators_Guide.pdf` | _Facial Action Coding System Investigator’s Guide_     | Paul Ekman; Wallace V. Friesen; Joseph C. Hager | 2002 edition |   197 | `023125ae50f7c9a2d69d271be9c91610bc8b25f49438f51c32704d8981d46154` |

The Manual was used for the official inventory and code-level rules. The Guide was used to corroborate edition identity and the intended FACS investigator/training context. Manual page references below show **printed page / physical PDF page**; this archived Manual has a 12-page front matter offset.

## 2. Canonical FACS Inventory

The inventory contains 31 individual Action Units, 9 Action Descriptors, the separately titled AU 8+25 combination, 14 Head/Eye Position codes, 11 Head/Eye movement or interaction codes, and 15 scoring-support codes. The AU 8+25 entry is kept as a combination because the 2002 Manual presents it as “8+25”; it is not promoted to a standalone AU 8 record.

The descriptions below are short project-authored summaries. They do not reproduce Manual passages. Every Canonical record cites the Manual and a page where its definition begins. `canonicalId` is the stable internal identity; `officialCode` and `officialName` preserve the source code and label.

### Action Units

For AU records, the Manual’s general unilateral/bilateral rule applies unless an item states otherwise. `L/R/B` in the naming column lists future project Shape Key and Morph Target IDs, not FACS score notation.

| canonicalId / officialCode | Official name                   | Summary                                                 | Side support            | Intensity support                 | Region       |      Manual printed / PDF page | Future name(s)               |
| -------------------------- | ------------------------------- | ------------------------------------------------------- | ----------------------- | --------------------------------- | ------------ | -----------------------------: | ---------------------------- |
| `AU1` / AU1                | Inner Brow Raiser               | Raises the inner portion of the eyebrows.               | L/R/B                   | A–E                               | BROW         |     20 / 32; intensity 21 / 33 | `AU1_L`, `AU1_R`, `AU1_B`    |
| `AU2` / AU2                | Outer Brow Raiser               | Raises the outer portion of the eyebrows.               | L/R/B                   | A–E                               | BROW         |     22 / 34; intensity 23 / 35 | `AU2_L`, `AU2_R`, `AU2_B`    |
| `AU4` / AU4                | Brow Lowerer                    | Lowers and draws the eyebrows together.                 | L/R/B                   | A–E                               | BROW         |     17 / 29; intensity 18 / 30 | `AU4_L`, `AU4_R`, `AU4_B`    |
| `AU5` / AU5                | Upper Lid Raiser                | Raises the upper eyelid and widens the eye aperture.    | L/R/B                   | A–E                               | EYE          |     24 / 36; intensity 25 / 37 | `AU5_L`, `AU5_R`, `AU5_B`    |
| `AU6` / AU6                | Cheek Raiser and Lid Compressor | Raises the cheek and changes the lower eyelid.          | L/R/B                   | A–E                               | MULTI_REGION |     31 / 43; intensity 33 / 45 | `AU6_L`, `AU6_R`, `AU6_B`    |
| `AU7` / AU7                | Lid Tightener                   | Tightens the eyelids and narrows the eye aperture.      | L/R/B                   | A–E                               | EYE          |                        28 / 40 | `AU7_L`, `AU7_R`, `AU7_B`    |
| `AU9` / AU9                | Nose Wrinkler                   | Raises and wrinkles skin along the sides of the nose.   | L/R/B                   | A–E                               | NOSE         |   93 / 105; intensity 94 / 106 | `AU9_L`, `AU9_R`, `AU9_B`    |
| `AU10` / AU10              | Upper Lip Raiser                | Raises the upper lip.                                   | L/R/B                   | A–E                               | MOUTH        |   95 / 107; intensity 96 / 108 | `AU10_L`, `AU10_R`, `AU10_B` |
| `AU11` / AU11              | Nasolabial Furrow Deepener      | Deepens the nasolabial furrow.                          | L/R/B                   | A–E, optional and not routine     | CHEEK        | 176 / 188; intensity 177 / 189 | `AU11_L`, `AU11_R`, `AU11_B` |
| `AU12` / AU12              | Lip Corner Puller               | Pulls the lip corners upward and outward.               | L/R/B                   | A–E                               | MOUTH        | 178 / 190; intensity 179 / 191 | `AU12_L`, `AU12_R`, `AU12_B` |
| `AU13` / AU13              | Sharp Lip Puller                | Raises the lip corners at a sharper angle than AU12.    | L/R/B                   | A–E                               | MOUTH        | 182 / 194; intensity 183 / 195 | `AU13_L`, `AU13_R`, `AU13_B` |
| `AU14` / AU14              | Dimpler                         | Draws cheek tissue inward to form a dimple.             | L/R/B                   | A–E                               | CHEEK        | 148 / 160; intensity 149 / 161 | `AU14_L`, `AU14_R`, `AU14_B` |
| `AU15` / AU15              | Lip Corner Depressor            | Pulls the lip corners downward.                         | L/R/B                   | A–E                               | MOUTH        | 100 / 112; intensity 101 / 113 | `AU15_L`, `AU15_R`, `AU15_B` |
| `AU16` / AU16              | Lower Lip Depressor             | Lowers the lower lip.                                   | L/R/B                   | A–E                               | MOUTH        | 113 / 125; intensity 114 / 126 | `AU16_L`, `AU16_R`, `AU16_B` |
| `AU17` / AU17              | Chin Raiser                     | Raises the chin boss and pushes the lower lip upward.   | L/R/B                   | A–E                               | CHIN         |                       98 / 110 | `AU17_L`, `AU17_R`, `AU17_B` |
| `AU18` / AU18              | Lip Pucker                      | Puckers and projects the lips.                          | L/R/B                   | A–E                               | MOUTH        |                      233 / 245 | `AU18_L`, `AU18_R`, `AU18_B` |
| `AU20` / AU20              | Lip Stretcher                   | Stretches the lips horizontally.                        | L/R/B                   | A–E                               | MOUTH        | 146 / 158; intensity 147 / 159 | `AU20_L`, `AU20_R`, `AU20_B` |
| `AU21` / AU21              | Neck Tightener                  | Tightens the visible neck area.                         | L/R/B                   | A–E                               | NECK         |                      300 / 312 | `AU21_L`, `AU21_R`, `AU21_B` |
| `AU22` / AU22              | Lip Funneler                    | Funnels the lips into a protruded shape.                | L/R/B                   | A–E                               | MOUTH        |                      235 / 247 | `AU22_L`, `AU22_R`, `AU22_B` |
| `AU23` / AU23              | Lip Tightener                   | Tightens and narrows the lips.                          | L/R/B                   | A–E                               | MOUTH        |                      237 / 249 | `AU23_L`, `AU23_R`, `AU23_B` |
| `AU24` / AU24              | Lip Presser                     | Presses the lips together.                              | L/R/B                   | A–E                               | MOUTH        |                      241 / 253 | `AU24_L`, `AU24_R`, `AU24_B` |
| `AU25` / AU25              | Lips Part                       | Parts the lips.                                         | L/R/B                   | A–E, optional descriptive scoring | MOUTH        | 103 / 115; intensity 105 / 117 | `AU25_L`, `AU25_R`, `AU25_B` |
| `AU26` / AU26              | Jaw Drop                        | Lowers the jaw by relaxation.                           | L/R/B                   | A–E, optional descriptive scoring | JAW          | 103 / 115; intensity 105 / 117 | `AU26_L`, `AU26_R`, `AU26_B` |
| `AU27` / AU27              | Mouth Stretch                   | Pulls the jaw down to stretch the mouth open.           | L/R/B                   | A–E, optional descriptive scoring | JAW          | 103 / 115; intensity 105 / 117 | `AU27_L`, `AU27_R`, `AU27_B` |
| `AU28` / AU28              | Lips Suck                       | Draws the lips inward.                                  | L/R/B                   | A–E, optional                     | MOUTH        |                      243 / 255 | `AU28_L`, `AU28_R`, `AU28_B` |
| `AU31` / AU31              | Jaw Clencher                    | Clenches the jaw.                                       | L/R/B                   | A–E, optional                     | JAW          |                      306 / 318 | `AU31_L`, `AU31_R`, `AU31_B` |
| `AU38` / AU38              | Nostril Dilator                 | Widens the nostrils.                                    | L/R/B                   | A–E, optional                     | NOSE         |                      317 / 329 | `AU38_L`, `AU38_R`, `AU38_B` |
| `AU39` / AU39              | Nostril Compressor              | Narrows the nostrils.                                   | L/R/B                   | A–E, optional                     | NOSE         |                      319 / 331 | `AU39_L`, `AU39_R`, `AU39_B` |
| `AU43` / AU43              | Eye Closure – Optional          | Scores degree of upper eyelid lowering and eye closure. | L/R/B                   | A–E                               | EYE          |     36 / 48; intensity 37 / 49 | `AU43_L`, `AU43_R`, `AU43_B` |
| `AU45` / AU45              | Blink – Optional                | Codes a blink sequence.                                 | L/R/B                   | No intensity score                | EYE          |                        39 / 51 | `AU45_L`, `AU45_R`, `AU45_B` |
| `AU46` / AU46              | Wink – Optional                 | Codes a wink.                                           | Unilateral only: L or R | No intensity score                | EYE          |                        40 / 52 | `AU46_L`, `AU46_R`           |

The Manual states that intensity scoring for AU25, AU26, and AU27 is optional and describes degree of mouth opening; it also marks AU11, AU28, AU31, AU38, and AU39 optional. This is represented per entry as `A_TO_E_OPTIONAL`, separate from the ordinary availability of A–E levels.

### Action Descriptors

The Manual provides A–E criteria for these Action Descriptors, but says intensity scoring is optional. It does not give the general AU unilateral/bilateral rule as an AD rule, so side support stays `NOT_SPECIFIED` unless an AD has an explicit directional code.

| canonicalId / officialCode | Official name | Summary                                                                                       | Side support        | Intensity support | Region       | Manual printed / PDF page | Future name(s)     |
| -------------------------- | ------------- | --------------------------------------------------------------------------------------------- | ------------------- | ----------------- | ------------ | ------------------------: | ------------------ |
| `AD19` / AD19              | Tongue Show   | Tongue reaches the inner margin of the lips; ordinary speech/rest visibility is insufficient. | Not specified       | A–E optional      | MOUTH        |                 298 / 310 | `AD19`             |
| `AD29` / AD29              | Jaw Thrust    | Pushes the entire jaw forward.                                                                | Not specified       | A–E optional      | JAW          |                 302 / 314 | `AD29`             |
| `AD30` / AD30              | Jaw Sideways  | Moves the jaw left or right; the Manual scores direction as L30/R30.                          | Direction code: L/R | A–E optional      | JAW          |                 304 / 316 | `AD30_L`, `AD30_R` |
| `AD32` / AD32              | Bite          | Records a lip held between the teeth.                                                         | Not specified       | A–E optional      | MOUTH        |                 308 / 320 | `AD32`             |
| `AD33` / AD33              | Blow          | Air passes through the lips with cheek expansion.                                             | Not specified       | A–E optional      | MOUTH        |                 310 / 322 | `AD33`             |
| `AD34` / AD34              | Puff          | Puffs the cheeks while the lips retain air.                                                   | Not specified       | A–E optional      | CHEEK        |                 311 / 323 | `AD34`             |
| `AD35` / AD35              | Suck          | Draws the cheeks inward.                                                                      | Not specified       | A–E optional      | MOUTH        |                 312 / 324 | `AD35`             |
| `AD36` / AD36              | Bulge         | Tongue pressure against cheek or lip creates a localized bulge.                               | Not specified       | A–E optional      | MULTI_REGION |                 314 / 326 | `AD36`             |
| `AD37` / AD37              | Lip Wipe      | Tongue moves across one or both lips.                                                         | Not specified       | A–E optional      | MOUTH        |                 316 / 328 | `AD37`             |

### AU Combination

| canonicalId     | officialCode | Official name          | Side support                     | Intensity support | Manual printed / PDF page | Future name     |
| --------------- | ------------ | ---------------------- | -------------------------------- | ----------------- | ------------------------: | --------------- |
| `AU8_PLUS_AU25` | AU8+AU25     | Lips Toward Each Other | Not specified for this composite | A–E               |                 296 / 308 | `AU8_PLUS_AU25` |

The Manual’s lip-layer notation (`T` or `B`) is distinct from face-side laterality. It is specified for AU8, AU18, AU22, AU23, and AU28 (Manual printed p. 349 / PDF p. 361); it cannot be combined with unilateral notation. The standalone AU inventory therefore does not invent an independent AU8 record.

### Head/Eye Positions

These are official scoring codes for observed positions, not anatomical-side morphs. Their left/right words identify the direction of the head or eye position. Position codes receive no automatic Shape Key or Morph Target name.

| canonicalId / officialCode | Official name   | Summary                                                    | Position score support | Manual printed / PDF page | Shape Key / Morph |
| -------------------------- | --------------- | ---------------------------------------------------------- | ---------------------- | ------------------------: | ----------------- |
| `HEAD51` / 51              | Head Turn Left  | Leftward head orientation.                                 | B–E position grades    |                 331 / 343 | Scoring-only      |
| `HEAD52` / 52              | Head Turn Right | Rightward head orientation.                                | B–E position grades    |                 331 / 343 | Scoring-only      |
| `HEAD53` / 53              | Head Up         | Upward head orientation.                                   | B–E position grades    |                 333 / 345 | Scoring-only      |
| `HEAD54` / 54              | Head Down       | Downward head orientation.                                 | B–E position grades    |                 334 / 346 | Scoring-only      |
| `HEAD55` / 55              | Head Tilt Left  | Leftward head tilt.                                        | B–E position grades    |                 336 / 348 | Scoring-only      |
| `HEAD56` / 56              | Head Tilt Right | Rightward head tilt.                                       | B–E position grades    |                 336 / 348 | Scoring-only      |
| `HEAD57` / 57              | Head Forward    | Forward head movement.                                     | Motion record required |                 339 / 351 | Scoring-only      |
| `HEAD58` / 58              | Head Back       | Backward head movement.                                    | Motion record required |                 339 / 351 | Scoring-only      |
| `EYE61` / 61               | Eyes Turn Left  | Leftward eye position assessed relative to head position.  | B–E position grades    |                 341 / 353 | Scoring-only      |
| `EYE62` / 62               | Eyes Turn Right | Rightward eye position assessed relative to head position. | B–E position grades    |                 341 / 353 | Scoring-only      |
| `EYE63` / 63               | Eyes Up         | Upward eye position beyond minor unscorable variation.     | No intensity score     |                 344 / 356 | Scoring-only      |
| `EYE64` / 64               | Eyes Down       | Downward eye position beyond minor unscorable variation.   | No intensity score     |                 344 / 356 | Scoring-only      |
| `EYE65` / 65               | Walleye         | Outward eye divergence beyond the subject’s baseline.      | Baseline comparison    |                 347 / 359 | Scoring-only      |
| `EYE66` / 66               | Cross-eye       | Inward eye convergence beyond the subject’s baseline.      | Baseline comparison    |                 347 / 359 | Scoring-only      |

### Head/Eye Movement and Interaction Codes

Movement codes are associated with specific facial actions or events in the Manual. They are recorded as FACS observations; they are not independent morph targets.

| canonicalId / officialCode | Official label            | Summary                                                                 | Side/direction support | Intensity rule                  | Manual printed / PDF page |
| -------------------------- | ------------------------- | ----------------------------------------------------------------------- | ---------------------- | ------------------------------- | ------------------------: |
| `CODE_M55` / M55           | Head Movement M55         | Head tilts left with onset of symmetrical AU14.                         | Direction code         | Inherits position grades for 55 |                 338 / 350 |
| `CODE_M56` / M56           | Head Movement M56         | Head tilts right with onset of symmetrical AU14.                        | Direction code         | Inherits position grades for 56 |                 338 / 350 |
| `CODE_M57` / M57           | Head Movement M57         | Forward head thrust associated with AU17+24.                            | Not applicable         | No intensity score              |                 340 / 352 |
| `CODE_M59` / M59           | Head Movement M59         | Up/down head shake associated with AU17+24.                             | Not applicable         | No intensity score              |                 340 / 352 |
| `CODE_M60` / M60           | Head Movement M60         | Side-to-side head shake associated with AU17+24.                        | Not applicable         | No intensity score              |                 340 / 352 |
| `CODE_M61` / M61           | Eye Movement M61          | Eyes move left with onset of symmetrical AU14.                          | Direction code         | Inherits position grades for 61 |                 343 / 355 |
| `CODE_M62` / M62           | Eye Movement M62          | Eyes move right with onset of symmetrical AU14.                         | Direction code         | Inherits position grades for 62 |                 343 / 355 |
| `CODE_M68` / M68           | Eye Movement M68          | Upward eye roll associated with the coded action.                       | Not applicable         | No intensity score              |                 321 / 333 |
| `CODE_M69` / M69           | Eye Movement M69          | Eye and/or head movement toward the other person.                       | Not applicable         | No intensity score              |                 321 / 333 |
| `CODE_69` / 69             | Fixed Eye Contact Code 69 | Fixed gaze at another person while the listed upper-face action occurs. | Not applicable         | No intensity score              |                 321 / 333 |
| `CODE_M83` / M83           | Head Movement M83         | Upward head movement with turn or tilt associated with AU14.            | Not applicable         | No intensity score              |                 323 / 335 |

The Manual’s contents page repeats “M69” in its M68/69/M69 heading, while the chapter body distinguishes codes M68, M69, and 69. The dataset preserves the body’s separate `69` code and records it as an interaction code.

### Scoring-Support Codes

These official codes support event scoring or indicate recording visibility. They are not AU/AD Shape Keys.

| officialCode | Official name                  | Side rule                               | Manual printed / PDF page |
| ------------ | ------------------------------ | --------------------------------------- | ------------------------: |
| AU0          | Neutral                        | Not unilateral; separate baseline score |                 350 / 362 |
| 40           | Sniff                          | Not applicable                          |                 324 / 336 |
| 50           | Speech                         | Not applicable                          |                 324 / 336 |
| 80           | Swallow                        | Not applicable                          |                 324 / 336 |
| 81           | Chewing                        | Not applicable                          |                 324 / 336 |
| 82           | Shoulder shrug                 | Not applicable                          |                 324 / 336 |
| 84           | Head shake back and forth      | Not applicable                          |                 324 / 336 |
| 85           | Head nod up and down           | Not applicable                          |                 324 / 336 |
| 91           | Flash                          | Not applicable                          |                 324 / 336 |
| 92           | Partial flash                  | Not applicable                          |                 324 / 336 |
| 70           | Brows and forehead not visible | Can be side-specific                    |                 322 / 334 |
| 71           | Eyes not visible               | Can be side-specific                    |                 322 / 334 |
| 72           | Lower face not visible         | Can be side-specific                    |                 322 / 334 |
| 73           | Entire face not visible        | Can be side-specific                    |                 322 / 334 |
| 74           | Unscorable                     | Not unilateral                          |                 350 / 362 |

## 3. Left/Right Rules

- The Manual says Action Units can occur bilaterally or unilaterally. A unilateral score uses `L` or `R` for the **subject’s** anatomical side; any trace on the other side makes the score bilateral. The Manual’s bilateral FACS score has no side prefix (printed pp. 349–350 and 370–371).
- AU46 is explicitly unilateral and is written `L46` or `R46` (printed p. 42 / PDF p. 54).
- AD30 is explicitly direction-coded: the jaw’s left or right movement is `L30` or `R30` (printed p. 304 / PDF p. 316). This is a movement direction, not an anatomical face-side variant.
- For other Action Descriptors the reviewed Manual does not establish an L/R/B capability rule. They remain `NOT_SPECIFIED`; no bilateral or side pairs were inferred.
- Head/Eye left/right position codes are distinct direction codes such as 51/52 or 61/62. They are not left/right splits of one facial AU.
- Unilateral scoring and asymmetry scoring are separate methods. The Manual lists codes 5, 19, 25, 26, 27, 29, and 30-and-above in its asymmetry restriction (printed p. 370 / PDF p. 382); that restriction does not erase the general unilateral notation rule.

Project IDs use side suffixes (`AU12_L`, `AU12_R`, `AU12_B`) so the internal target names remain explicit. These suffixes are not presented as official FACS score notation. For AD30, the same `_L/_R` suffixes encode jaw direction, as declared by `sideSupport: DIRECTIONAL_CODE`.

**LEFT_RIGHT_CONTRACT_VERIFIED=YES**

## 4. Intensity Rules

- The Manual describes the neutral/baseline state as absence of evidence for a specific AU; in full scoring, Neutral is the separate code AU0. AU0 is scored once per event, not unilaterally, and not together with an AU or AD. If only a Head/Eye position changes, the Manual requires AU0 with the position score (printed p. 350 / PDF p. 362).
- AU/AD intensity is an ordinal A–E score, not a continuous value. The Manual describes A as trace evidence, sets the B threshold in each unit’s section, and treats E as maximum or near-maximum evidence; criteria vary by unit and can change in combinations (printed pp. 8–10 / PDF pp. 20–22).
- Intensity is not applied uniformly to all codes. AU45 and AU46 have no intensity score (printed pp. 39–40 / PDF pp. 51–52). A–E intensity scoring is optional for AU11, AU25–AU28, AU31, AU38, AU39, and all nine listed ADs; each affected record carries `A_TO_E_OPTIONAL` with its source page.
- AU22’s Section C gives A–E criteria for AU22+25; the Manual notes that a very weak A/B AU22 may occur alone (printed p. 235 / PDF p. 247).
- Head/Eye position grades are a separate observation scale. Codes 51–56 and 61–62 use B–E position grades; 57/58 require a motion record; 63/64 have no intensity grades; 65/66 are compared with the subject’s baseline. Movement codes that inherit position grades are explicitly identified in the movement inventory.
- The previous 0–1 project morph-weight proposal is kept separate as `CANONICAL_FACS_MORPH_WEIGHT_CONTRACT`. It is not used as an official score conversion; no A–E-to-0–1 mapping was created.

**OFFICIAL_INTENSITY_CONTRACT_VERIFIED=YES**

## 5. FACS / AUX / CUSTOM Classification

| Class  | Contents                                                                                                         |                                                                                                  Count / status |
| ------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------: |
| FACS   | Official AUs, ADs, AU8+25 composite, Head/Eye positions and movements, and scoring-support codes from the Manual | 31 AUs; 9 ADs; 1 separately coded AU combination; 14 positions; 11 movement/interaction codes; 15 support codes |
| AUX    | Project semantic fields `gaze`, `blink`, `lips`, `jaw` in `expression-authoring.ts`                              |                                                                  4 families; not promoted to official FACS rows |
| CUSTOM | User/extension-defined controls and `CUSTOM` expression states                                                   |                                                 Dynamic user data; no static production CUSTOM control registry |

Project AUX fields overlap official subject matter but do not encode a single official score: gaze includes target/averted states beyond position codes; blink stores mode/rate rather than an AU45 event; lips spans multiple AU states; jaw spans AU26/AU27 and AD29/AD30 semantics without selecting one code. The 32 existing knowledge-browser AU entries remain knowledge-only and are excluded from this verified inventory. FACS extensions and custom expression values remain project-defined data, never official FACS.

## 6. Canonical ID Contract

- Each source-level `canonicalId` is stable and derives from its official identity: `AU<n>`, `AD<n>`, the composite `AU8_PLUS_AU25`, position IDs such as `HEAD51`/`EYE61`, and separate `CODE_*`/`SCORE_*` IDs for observation and support codes.
- Official number/name and source provenance are stored independently of display labels. UI labels may change without changing IDs.
- The official base AU identity remains `AU<n>`. Only the future side-specific target name adds `_L`, `_R`, or `_B`; AD30 adds direction variants. That avoids creating a second official AU identity for each side.
- The repository’s older database resolver still uses row UUIDs in its legacy `canonicalId` field. It is not used to derive model target names here and was not changed.

## 7. Shape Key Naming Contract

- Neutral/Basis: `Basis`.
- AU target names derive from the stable base ID and verified side capability, for example `AU12_L`, `AU12_R`, `AU12_B`; AU46 derives only `AU46_L` and `AU46_R`.
- AD targets use the stable AD code when no direction split is specified (`AD19`). AD30 derives `AD30_L` and `AD30_R` for the Manual’s left/right jaw movement directions.
- AUX: `AUX_<STABLE_TOKEN>_<C|L|R|B>`; CUSTOM: `CUSTOM_<STABLE_TOKEN>_<C|L|R|B>`.
- Corrective: `CORR_<SORTED_TRIGGER_IDS>_<C|L|R|B>`.
- Head/Eye positions, movement annotations, neutral, visibility, gross-behavior, and unscorable codes are scoring-only and produce no Shape Key name.
- No Shape Keys or Corrective Shapes were created.

**SHAPE_KEY_NAMING_READY=YES**

## 8. Morph Target Naming Contract

For every future Shape Key that is eligible for a Morph Target, the Morph Target name is exactly the same stable ID. Exact name lookup returns the unique source record; an AU side suffix is removed only to find the base `officialCode`, while side remains explicit. UI labels never participate in lookup. Basis is not a Morph Target. No GLB export or Three.js runtime map is implemented.

**MORPH_TARGET_NAMING_READY=YES**

## 9. Validation Results

The sole authoritative machine-readable dataset is exported from `packages/database-entry-core/src/canonical-facs/production-dataset.ts`. Automated validation in `official-dataset-validator.ts` checks:

- unique `canonicalId` and `officialCode` across the complete inventory;
- exact source records, 2002 year, authors, PDF page counts, and SHA256 format;
- source-document existence and valid physical/printed page references, including the Manual’s page offset;
- nonempty official names and short summaries, allowed categories, normalized regions, side-support and intensity-support values;
- AU/AD/source identity derivation and separate FACS/AUX/CUSTOM classification;
- counts matching the inventory, paired derived AU side names, and unique future Shape Key/Morph Target names;
- categorical A–E official intensity and AU0 baseline semantics, with no continuous official-score conversion;
- no database installation or runtime mapping during this read-only audit.

Targeted verification: `official-dataset-validator.test.ts`, `canonical-facs-control-contract.test.ts`, and `canonical-facs-infra.test.ts` passed (**46 tests**). `@hairuibo/database-entry-core` TypeScript typecheck passed. The Canonical dataset remains unseeded (`productionPackage=null`, `databaseInstallPerformed=false`) as required for read-only verification; this does not change the validated source inventory.

The two copyrighted PDFs remain in the external local references directory and are not copied into this repository. Only code labels, source pages, and concise project-authored summaries are included here.

## 10. 6.fbx Baseline

`6.fbx` remains registered as `SEALED` for `CF01 Production FACS Base Head`, based on the previously supplied seal result and `CF01_HEAD_6FBX_FINAL_SEAL.md`. This audit did not open, hash, modify, or replace the FBX. No mesh changes were made.

**BASE_HEAD_SOURCE_READY=YES**

## 11. Remaining Blockers

None for official inventory verification, side/intensity contracts, or naming contracts. Database installation, morph runtime mapping, actual Shape Key work, and GLB/Three.js integration remain unperformed and outside this task’s read-only scope.

## 12. Final Decision

The local official source identity and the requested Canonical inventory passed automated validation. Formal Shape Key work prerequisites are ready. That readiness does not create or authorize any Shape Key in this task.

CF01_CANONICAL_FACS_DATASET_VERIFICATION_COMPLETE=YES  
OFFICIAL_FACS_MANUAL_VERIFIED=YES  
OFFICIAL_INVESTIGATORS_GUIDE_VERIFIED=YES  
CANONICAL_FACS_READY=YES  
CANONICAL_DATASET_VERIFIED=YES  
LEFT_RIGHT_CONTRACT_READY=YES  
OFFICIAL_INTENSITY_CONTRACT_VERIFIED=YES  
SHAPE_KEY_NAMING_READY=YES  
MORPH_TARGET_NAMING_READY=YES  
BASE_HEAD_SOURCE_READY=YES  
FORMAL_SHAPE_KEY_WORK_READY=YES

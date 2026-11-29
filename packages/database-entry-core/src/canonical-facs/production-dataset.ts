import type { CanonicalFACSDataPackage } from './canonical-facs-types';
import { buildProductionCanonicalPackage } from './production-package';
import { CANONICAL_FACS_INTENSITY_CONTRACT } from './canonical-facs-control-contract';

export type OfficialFACSCategory =
  | 'ACTION_UNIT'
  | 'ACTION_DESCRIPTOR'
  | 'ACTION_UNIT_COMBINATION'
  | 'HEAD_EYE_POSITION'
  | 'HEAD_EYE_MOVEMENT'
  | 'HEAD_EYE_INTERACTION'
  | 'SCORING_SUPPORT';

export type OfficialFACSSideSupport =
  | 'UNILATERAL_OR_BILATERAL'
  | 'UNILATERAL_ONLY'
  | 'DIRECTIONAL_CODE'
  | 'NOT_SPECIFIED'
  | 'NOT_APPLICABLE';

export type OfficialFACSIntensitySupport =
  | 'A_TO_E_PER_CONTROL'
  | 'A_TO_E_OPTIONAL'
  | 'NO_INTENSITY_SCORE'
  | 'B_TO_E_POSITION_GRADES'
  | 'MOTION_RECORD_ONLY'
  | 'BASELINE_COMPARISON';

export type OfficialFACSShapeKeyNaming =
  'SIDE_VARIANTS' | 'DIRECTION_VARIANTS' | 'BASE_ID' | 'SCORING_ONLY' | 'SHARED_CORE_MORPH';

export type OfficialFACSCoreEyeMorphId = 'CORE_EYE_CLOSE_LEFT' | 'CORE_EYE_CLOSE_RIGHT';
export type OfficialFACSEyeClosureTargetId =
  OfficialFACSCoreEyeMorphId | 'CORE_EYE_CLOSE_BILATERAL';

export interface OfficialFACSEyeClosureMapping {
  readonly canonicalId: 'AU43' | 'AU45' | 'AU46';
  readonly officialCode: 'AU43' | 'AU45' | 'AU46';
  readonly side: 'LEFT' | 'RIGHT' | 'BILATERAL';
  /** Bilateral is a logical composition target; only LEFT and RIGHT are physical Morphs. */
  readonly coreMorphId: OfficialFACSEyeClosureTargetId;
  readonly composedOfMorphIds?: readonly OfficialFACSCoreEyeMorphId[];
  readonly behaviorType: 'SUSTAINED_CLOSURE' | 'BLINK_EVENT' | 'WINK_EVENT';
  readonly durationSemantics: string;
  readonly speedSemantics: string;
  readonly holdSemantics: string;
  readonly releaseSemantics: string;
  readonly sourcePage: OfficialFACSSourcePage;
}

export interface OfficialFACSSharedCoreMorphContract {
  readonly contractId: 'CF01_SHARED_EYE_CLOSURE_MORPH_V1';
  readonly mappingCardinality: 'MANY_CANONICAL_MAPPINGS_TO_SHARED_PHYSICAL_MORPHS';
  readonly behaviorStoredOnMorph: false;
  readonly runtimeMappingImplemented: false;
  readonly physicalMorphs: readonly {
    readonly morphId: OfficialFACSCoreEyeMorphId;
    readonly shapeKeyName: 'EyeClose_L' | 'EyeClose_R';
    readonly morphTargetName: 'EyeClose_L' | 'EyeClose_R';
    readonly side: 'LEFT' | 'RIGHT';
    readonly region: 'EYE';
  }[];
  readonly canonicalMappings: readonly OfficialFACSEyeClosureMapping[];
}

export interface OfficialFACSSourcePage {
  /** One-based physical page number in the archived PDF. */
  readonly pdfPage: number;
  /** Printed Manual page number. */
  readonly printedPage: number;
}

export interface OfficialFACSInventoryItem {
  /** Stable internal concept ID; independent of mutable UI labels. */
  readonly canonicalId: string;
  /** Code as printed in the official FACS materials. */
  readonly officialCode: string;
  readonly officialName: string;
  readonly category: OfficialFACSCategory;
  readonly controlClass: 'FACS';
  readonly sideSupport: OfficialFACSSideSupport;
  readonly intensitySupport: OfficialFACSIntensitySupport;
  readonly facialRegion: string;
  /** Short project-authored paraphrase, not copied Manual prose. */
  readonly summary: string;
  readonly sourceDocument: 'FACS_2002_MANUAL';
  readonly sourcePage: OfficialFACSSourcePage;
  readonly intensitySourcePage: OfficialFACSSourcePage | null;
  readonly shapeKeyNaming: OfficialFACSShapeKeyNaming;
  readonly specialIntensityNote?: string;
}

export interface OfficialFACSSourceDocument {
  readonly sourceId: 'FACS_2002_MANUAL' | 'FACS_2002_INVESTIGATORS_GUIDE';
  readonly path: string;
  readonly title: string;
  readonly coverLabel: string;
  readonly authors: readonly ['Paul Ekman', 'Wallace V. Friesen', 'Joseph C. Hager'];
  readonly year: 2002;
  readonly pageCount: number;
  readonly sha256: string;
  readonly verification: 'VERIFIED_LOCAL_OFFICIAL_SOURCE';
  readonly role: 'PRIMARY_INVENTORY' | 'EDITION_AND_METHOD_CORROBORATION';
}

const manualPage = (printedPage: number): OfficialFACSSourcePage => ({
  pdfPage: printedPage + 12,
  printedPage,
});

function au(
  number: number,
  name: string,
  region: string,
  summary: string,
  printedPage: number,
  intensityPrintedPage = printedPage,
): OfficialFACSInventoryItem {
  const noIntensity = number === 45 || number === 46;
  const optionalIntensity = [11, 25, 26, 27, 28, 31, 38, 39].includes(number);
  return {
    canonicalId: `AU${number}`,
    officialCode: `AU${number}`,
    officialName: name,
    category: 'ACTION_UNIT',
    controlClass: 'FACS',
    sideSupport: number === 46 ? 'UNILATERAL_ONLY' : 'UNILATERAL_OR_BILATERAL',
    intensitySupport: noIntensity
      ? 'NO_INTENSITY_SCORE'
      : optionalIntensity
        ? 'A_TO_E_OPTIONAL'
        : 'A_TO_E_PER_CONTROL',
    facialRegion: region,
    summary,
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(printedPage),
    intensitySourcePage: manualPage(intensityPrintedPage),
    shapeKeyNaming: [43, 45, 46].includes(number) ? 'SHARED_CORE_MORPH' : 'SIDE_VARIANTS',
  };
}

function descriptor(
  number: number,
  name: string,
  region: string,
  summary: string,
  printedPage: number,
  intensitySupport: 'A_TO_E_PER_CONTROL' | 'A_TO_E_OPTIONAL' = 'A_TO_E_OPTIONAL',
  sideSupport: OfficialFACSSideSupport = 'NOT_SPECIFIED',
  shapeKeyNaming: OfficialFACSShapeKeyNaming = 'BASE_ID',
): OfficialFACSInventoryItem {
  return {
    canonicalId: `AD${number}`,
    officialCode: `AD${number}`,
    officialName: name,
    category: 'ACTION_DESCRIPTOR',
    controlClass: 'FACS',
    sideSupport,
    intensitySupport,
    facialRegion: region,
    summary,
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(printedPage),
    intensitySourcePage: manualPage(printedPage),
    shapeKeyNaming,
  };
}

function position(
  code: number,
  name: string,
  region: 'HEAD' | 'EYE',
  summary: string,
  printedPage: number,
  scoring: OfficialFACSIntensitySupport,
  directionCode = true,
): OfficialFACSInventoryItem {
  return {
    canonicalId: `${region === 'HEAD' ? 'HEAD' : 'EYE'}${code}`,
    officialCode: String(code),
    officialName: name,
    category: 'HEAD_EYE_POSITION',
    controlClass: 'FACS',
    sideSupport: directionCode ? 'DIRECTIONAL_CODE' : 'NOT_APPLICABLE',
    intensitySupport: scoring,
    facialRegion: region,
    summary,
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(printedPage),
    intensitySourcePage: manualPage(printedPage),
    shapeKeyNaming: 'SCORING_ONLY',
  };
}

function headEyeCode(
  code: string,
  name: string,
  summary: string,
  printedPage: number,
  sideSupport: OfficialFACSSideSupport,
  intensitySupport: OfficialFACSIntensitySupport,
  category: 'HEAD_EYE_MOVEMENT' | 'HEAD_EYE_INTERACTION' = 'HEAD_EYE_MOVEMENT',
): OfficialFACSInventoryItem {
  return {
    canonicalId: `CODE_${code.replace(/[^A-Z0-9]/g, '_')}`,
    officialCode: code,
    officialName: name,
    category,
    controlClass: 'FACS',
    sideSupport,
    intensitySupport,
    facialRegion: 'MULTI_REGION',
    summary,
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(printedPage),
    intensitySourcePage: manualPage(printedPage),
    shapeKeyNaming: 'SCORING_ONLY',
  };
}

function scoringCode(
  code: string,
  name: string,
  summary: string,
  printedPage: number,
  sideSupport: OfficialFACSSideSupport = 'NOT_APPLICABLE',
): OfficialFACSInventoryItem {
  return {
    canonicalId: `SCORE_${code.replace(/[^A-Z0-9]/g, '_')}`,
    officialCode: code,
    officialName: name,
    category: 'SCORING_SUPPORT',
    controlClass: 'FACS',
    sideSupport,
    intensitySupport: 'NO_INTENSITY_SCORE',
    facialRegion: 'MULTI_REGION',
    summary,
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(printedPage),
    intensitySourcePage: null,
    shapeKeyNaming: 'SCORING_ONLY',
  };
}

export const FACS_2002_SOURCE_DOCUMENTS: readonly OfficialFACSSourceDocument[] = [
  {
    sourceId: 'FACS_2002_MANUAL',
    path: 'D:\\hairuibo-3d-assets\\facs-head\\references\\facs2002\\FACS_2002_Manual.pdf',
    title: 'Facial Action Coding System',
    coverLabel: 'The Manual on CD ROM',
    authors: ['Paul Ekman', 'Wallace V. Friesen', 'Joseph C. Hager'],
    year: 2002,
    pageCount: 527,
    sha256: '6c113b6d3de6907f1824d4096271a3b946636553bd2428a2eb2698162414644b',
    verification: 'VERIFIED_LOCAL_OFFICIAL_SOURCE',
    role: 'PRIMARY_INVENTORY',
  },
  {
    sourceId: 'FACS_2002_INVESTIGATORS_GUIDE',
    path: 'D:\\hairuibo-3d-assets\\facs-head\\references\\facs2002\\FACS_2002_Investigators_Guide.pdf',
    title: 'Facial Action Coding System Investigator’s Guide',
    coverLabel: 'Investigator’s Guide',
    authors: ['Paul Ekman', 'Wallace V. Friesen', 'Joseph C. Hager'],
    year: 2002,
    pageCount: 197,
    sha256: '023125ae50f7c9a2d69d271be9c91610bc8b25f49438f51c32704d8981d46154',
    verification: 'VERIFIED_LOCAL_OFFICIAL_SOURCE',
    role: 'EDITION_AND_METHOD_CORROBORATION',
  },
];

export const FACS_2002_ACTION_UNITS: readonly OfficialFACSInventoryItem[] = [
  au(1, 'Inner Brow Raiser', 'BROW', 'Raises the inner portion of the eyebrows.', 20, 21),
  au(2, 'Outer Brow Raiser', 'BROW', 'Raises the outer portion of the eyebrows.', 22, 23),
  au(4, 'Brow Lowerer', 'BROW', 'Lowers and draws the eyebrows together.', 17, 18),
  au(5, 'Upper Lid Raiser', 'EYE', 'Raises the upper eyelid and widens the eye aperture.', 24, 25),
  au(
    6,
    'Cheek Raiser and Lid Compressor',
    'MULTI_REGION',
    'Raises the cheek and changes the lower eyelid.',
    31,
    33,
  ),
  au(7, 'Lid Tightener', 'EYE', 'Tightens the eyelids and narrows the eye aperture.', 28),
  au(9, 'Nose Wrinkler', 'NOSE', 'Raises and wrinkles skin along the sides of the nose.', 93, 94),
  au(10, 'Upper Lip Raiser', 'MOUTH', 'Raises the upper lip.', 95, 96),
  au(11, 'Nasolabial Furrow Deepener', 'CHEEK', 'Deepens the nasolabial furrow.', 176, 177),
  au(12, 'Lip Corner Puller', 'MOUTH', 'Pulls the lip corners upward and outward.', 178, 179),
  au(
    13,
    'Sharp Lip Puller',
    'MOUTH',
    'Raises the lip corners at a sharper angle than AU12 while the red lip margins remain lower.',
    182,
    183,
  ),
  au(14, 'Dimpler', 'CHEEK', 'Draws cheek tissue inward to form a dimple.', 148, 149),
  au(15, 'Lip Corner Depressor', 'MOUTH', 'Pulls the lip corners downward.', 100, 101),
  au(16, 'Lower Lip Depressor', 'MOUTH', 'Lowers the lower lip.', 113, 114),
  au(17, 'Chin Raiser', 'CHIN', 'Raises the chin boss and pushes the lower lip upward.', 98),
  au(18, 'Lip Pucker', 'MOUTH', 'Puckers and projects the lips.', 233),
  au(20, 'Lip Stretcher', 'MOUTH', 'Stretches the lips horizontally.', 146, 147),
  au(21, 'Neck Tightener', 'NECK', 'Tightens the visible neck area.', 300),
  {
    ...au(22, 'Lip Funneler', 'MOUTH', 'Funnels the lips into a protruded shape.', 235),
    specialIntensityNote:
      'The Manual presents the Section C criteria for AU22+25; it notes that a very weak A/B AU22 may occur alone.',
  },
  au(23, 'Lip Tightener', 'MOUTH', 'Tightens and narrows the lips.', 237),
  au(24, 'Lip Presser', 'MOUTH', 'Presses the lips together.', 241),
  au(25, 'Lips Part', 'MOUTH', 'Parts the lips.', 103, 105),
  au(26, 'Jaw Drop', 'JAW', 'Lowers the jaw by relaxation.', 103, 105),
  au(27, 'Mouth Stretch', 'JAW', 'Pulls the jaw down to stretch the mouth open.', 103, 105),
  au(28, 'Lips Suck', 'MOUTH', 'Draws the lips inward.', 243),
  au(31, 'Jaw Clencher', 'JAW', 'Clenches the jaw.', 306),
  au(38, 'Nostril Dilator', 'NOSE', 'Widens the nostrils.', 317),
  au(39, 'Nostril Compressor', 'NOSE', 'Narrows the nostrils.', 319),
  au(
    43,
    'Eye Closure - Optional',
    'EYE',
    'Scores degree of upper eyelid lowering and eye closure.',
    36,
    37,
  ),
  au(
    45,
    'Blink - Optional',
    'EYE',
    'Codes a blink sequence; the Manual does not assign it an intensity grade.',
    39,
  ),
  au(
    46,
    'Wink - Optional',
    'EYE',
    'Codes a unilateral wink; the Manual does not assign it an intensity grade.',
    40,
  ),
];

/** Shared eye closure geometry with FACS behavior kept in a separate data layer. */
export const CF01_FACS_SHARED_CORE_MORPH_CONTRACT: OfficialFACSSharedCoreMorphContract = {
  contractId: 'CF01_SHARED_EYE_CLOSURE_MORPH_V1',
  mappingCardinality: 'MANY_CANONICAL_MAPPINGS_TO_SHARED_PHYSICAL_MORPHS',
  behaviorStoredOnMorph: false,
  runtimeMappingImplemented: false,
  physicalMorphs: [
    {
      morphId: 'CORE_EYE_CLOSE_LEFT',
      shapeKeyName: 'EyeClose_L',
      morphTargetName: 'EyeClose_L',
      side: 'LEFT',
      region: 'EYE',
    },
    {
      morphId: 'CORE_EYE_CLOSE_RIGHT',
      shapeKeyName: 'EyeClose_R',
      morphTargetName: 'EyeClose_R',
      side: 'RIGHT',
      region: 'EYE',
    },
  ],
  canonicalMappings: [
    {
      canonicalId: 'AU43',
      officialCode: 'AU43',
      side: 'LEFT',
      coreMorphId: 'CORE_EYE_CLOSE_LEFT',
      behaviorType: 'SUSTAINED_CLOSURE',
      durationSemantics: 'PARTIAL_OR_FULL_CLOSURE_OVER_0_5_SECONDS',
      speedSemantics: 'RELAXED_UPPER_LID_LOWERING',
      holdSemantics: 'SUSTAIN_CLOSURE_FOR_SCORABLE_INTERVAL',
      releaseSemantics: 'REOPEN_WHEN_SUSTAINED_ACTION_ENDS',
      sourcePage: manualPage(36),
    },
    {
      canonicalId: 'AU43',
      officialCode: 'AU43',
      side: 'RIGHT',
      coreMorphId: 'CORE_EYE_CLOSE_RIGHT',
      behaviorType: 'SUSTAINED_CLOSURE',
      durationSemantics: 'PARTIAL_OR_FULL_CLOSURE_OVER_0_5_SECONDS',
      speedSemantics: 'RELAXED_UPPER_LID_LOWERING',
      holdSemantics: 'SUSTAIN_CLOSURE_FOR_SCORABLE_INTERVAL',
      releaseSemantics: 'REOPEN_WHEN_SUSTAINED_ACTION_ENDS',
      sourcePage: manualPage(36),
    },
    {
      canonicalId: 'AU43',
      officialCode: 'AU43',
      side: 'BILATERAL',
      coreMorphId: 'CORE_EYE_CLOSE_BILATERAL',
      composedOfMorphIds: ['CORE_EYE_CLOSE_LEFT', 'CORE_EYE_CLOSE_RIGHT'],
      behaviorType: 'SUSTAINED_CLOSURE',
      durationSemantics: 'PARTIAL_OR_FULL_CLOSURE_OVER_0_5_SECONDS',
      speedSemantics: 'RELAXED_UPPER_LID_LOWERING',
      holdSemantics: 'SUSTAIN_CLOSURE_FOR_SCORABLE_INTERVAL',
      releaseSemantics: 'REOPEN_WHEN_SUSTAINED_ACTION_ENDS',
      sourcePage: manualPage(36),
    },
    {
      canonicalId: 'AU45',
      officialCode: 'AU45',
      side: 'LEFT',
      coreMorphId: 'CORE_EYE_CLOSE_LEFT',
      behaviorType: 'BLINK_EVENT',
      durationSemantics: 'RAPID_EVENT; BILATERAL_CLOSURE_AT_MOST_0_5_SECONDS',
      speedSemantics: 'RAPID_CLOSURE_AND_REOPENING',
      holdSemantics: 'NO_PAUSE_AT_CLOSED_POSITION',
      releaseSemantics: 'REOPEN_IMMEDIATELY_AFTER_CLOSURE',
      sourcePage: manualPage(39),
    },
    {
      canonicalId: 'AU45',
      officialCode: 'AU45',
      side: 'RIGHT',
      coreMorphId: 'CORE_EYE_CLOSE_RIGHT',
      behaviorType: 'BLINK_EVENT',
      durationSemantics: 'RAPID_EVENT; BILATERAL_CLOSURE_AT_MOST_0_5_SECONDS',
      speedSemantics: 'RAPID_CLOSURE_AND_REOPENING',
      holdSemantics: 'NO_PAUSE_AT_CLOSED_POSITION',
      releaseSemantics: 'REOPEN_IMMEDIATELY_AFTER_CLOSURE',
      sourcePage: manualPage(39),
    },
    {
      canonicalId: 'AU45',
      officialCode: 'AU45',
      side: 'BILATERAL',
      coreMorphId: 'CORE_EYE_CLOSE_BILATERAL',
      composedOfMorphIds: ['CORE_EYE_CLOSE_LEFT', 'CORE_EYE_CLOSE_RIGHT'],
      behaviorType: 'BLINK_EVENT',
      durationSemantics: 'RAPID_EVENT; BILATERAL_CLOSURE_AT_MOST_0_5_SECONDS',
      speedSemantics: 'RAPID_CLOSURE_AND_REOPENING',
      holdSemantics: 'NO_PAUSE_AT_CLOSED_POSITION',
      releaseSemantics: 'REOPEN_IMMEDIATELY_AFTER_CLOSURE',
      sourcePage: manualPage(39),
    },
    {
      canonicalId: 'AU46',
      officialCode: 'AU46',
      side: 'LEFT',
      coreMorphId: 'CORE_EYE_CLOSE_LEFT',
      behaviorType: 'WINK_EVENT',
      durationSemantics: 'UNILATERAL_CLOSURE_UNDER_2_SECONDS',
      speedSemantics: 'UPPER_LID_LOWERING_SLOWER_THAN_BLINK',
      holdSemantics: 'BRIEF_INTENTIONAL_PAUSE_WHILE_CLOSED',
      releaseSemantics: 'REOPEN_AFTER_BRIEF_PAUSE',
      sourcePage: manualPage(40),
    },
    {
      canonicalId: 'AU46',
      officialCode: 'AU46',
      side: 'RIGHT',
      coreMorphId: 'CORE_EYE_CLOSE_RIGHT',
      behaviorType: 'WINK_EVENT',
      durationSemantics: 'UNILATERAL_CLOSURE_UNDER_2_SECONDS',
      speedSemantics: 'UPPER_LID_LOWERING_SLOWER_THAN_BLINK',
      holdSemantics: 'BRIEF_INTENTIONAL_PAUSE_WHILE_CLOSED',
      releaseSemantics: 'REOPEN_AFTER_BRIEF_PAUSE',
      sourcePage: manualPage(40),
    },
  ],
};

export const FACS_2002_ACTION_DESCRIPTORS: readonly OfficialFACSInventoryItem[] = [
  descriptor(
    19,
    'Tongue Show',
    'MOUTH',
    'Records the tongue reaching the inner margin of the lips; ordinary speech/rest visibility is not sufficient.',
    298,
  ),
  descriptor(29, 'Jaw Thrust', 'JAW', 'Records forward movement of the jaw.', 302),
  descriptor(
    30,
    'Jaw Sideways',
    'JAW',
    'Records the jaw moving left or right; the Manual uses L30/R30 for direction.',
    304,
    'A_TO_E_PER_CONTROL',
    'DIRECTIONAL_CODE',
    'DIRECTION_VARIANTS',
  ),
  descriptor(32, 'Bite', 'MOUTH', 'Records a lip held between the teeth.', 308),
  descriptor(
    33,
    'Blow',
    'MOUTH',
    'Records air blown through the lips with cheek expansion; intensity coding is optional.',
    310,
    'A_TO_E_OPTIONAL',
  ),
  descriptor(34, 'Puff', 'CHEEK', 'Records cheek puffing.', 311),
  descriptor(35, 'Suck', 'MOUTH', 'Records a sucking action.', 312),
  descriptor(
    36,
    'Bulge',
    'MULTI_REGION',
    'Records a localized bulge produced by the tongue pressing against cheek or lip; intensity coding is optional.',
    314,
    'A_TO_E_OPTIONAL',
  ),
  descriptor(
    37,
    'Lip Wipe',
    'MOUTH',
    'Records tongue movement across one or both lips; intensity coding is optional.',
    316,
    'A_TO_E_OPTIONAL',
  ),
];

export const FACS_2002_ACTION_UNIT_COMBINATIONS: readonly OfficialFACSInventoryItem[] = [
  {
    canonicalId: 'AU8_PLUS_AU25',
    officialCode: 'AU8+AU25',
    officialName: 'Lips Toward Each Other',
    category: 'ACTION_UNIT_COMBINATION',
    controlClass: 'FACS',
    sideSupport: 'NOT_SPECIFIED',
    intensitySupport: 'A_TO_E_PER_CONTROL',
    facialRegion: 'MOUTH',
    summary: 'Scores the lip-closing action that exceeds the change caused by jaw lowering alone.',
    sourceDocument: 'FACS_2002_MANUAL',
    sourcePage: manualPage(296),
    intensitySourcePage: manualPage(296),
    shapeKeyNaming: 'BASE_ID',
  },
];

export const FACS_2002_HEAD_EYE_POSITIONS: readonly OfficialFACSInventoryItem[] = [
  position(
    51,
    'Head Turn Left',
    'HEAD',
    'Scores leftward head orientation.',
    331,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    52,
    'Head Turn Right',
    'HEAD',
    'Scores rightward head orientation.',
    331,
    'B_TO_E_POSITION_GRADES',
  ),
  position(53, 'Head Up', 'HEAD', 'Scores upward head orientation.', 333, 'B_TO_E_POSITION_GRADES'),
  position(
    54,
    'Head Down',
    'HEAD',
    'Scores downward head orientation.',
    334,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    55,
    'Head Tilt Left',
    'HEAD',
    'Scores a leftward head tilt.',
    336,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    56,
    'Head Tilt Right',
    'HEAD',
    'Scores a rightward head tilt.',
    336,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    57,
    'Head Forward',
    'HEAD',
    'Scores forward head movement; the Manual limits this score to motion records.',
    339,
    'MOTION_RECORD_ONLY',
  ),
  position(
    58,
    'Head Back',
    'HEAD',
    'Scores backward head movement; the Manual limits this score to motion records.',
    339,
    'MOTION_RECORD_ONLY',
  ),
  position(
    61,
    'Eyes Turn Left',
    'EYE',
    'Scores leftward eye position relative to head position.',
    341,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    62,
    'Eyes Turn Right',
    'EYE',
    'Scores rightward eye position relative to head position.',
    341,
    'B_TO_E_POSITION_GRADES',
  ),
  position(
    63,
    'Eyes Up',
    'EYE',
    'Scores upward eye position beyond minor unscorable variation.',
    344,
    'NO_INTENSITY_SCORE',
  ),
  position(
    64,
    'Eyes Down',
    'EYE',
    'Scores downward eye position beyond minor unscorable variation.',
    344,
    'NO_INTENSITY_SCORE',
  ),
  position(
    65,
    'Walleye',
    'EYE',
    'Scores outward eye divergence relative to the person’s baseline.',
    347,
    'BASELINE_COMPARISON',
    false,
  ),
  position(
    66,
    'Cross-eye',
    'EYE',
    'Scores inward eye convergence relative to the person’s baseline.',
    347,
    'BASELINE_COMPARISON',
    false,
  ),
];

export const FACS_2002_HEAD_EYE_MOVEMENTS: readonly OfficialFACSInventoryItem[] = [
  headEyeCode(
    'M55',
    'Head Movement M55',
    'Head tilt left associated with onset of symmetrical AU 14.',
    338,
    'DIRECTIONAL_CODE',
    'B_TO_E_POSITION_GRADES',
  ),
  headEyeCode(
    'M56',
    'Head Movement M56',
    'Head tilt right associated with onset of symmetrical AU 14.',
    338,
    'DIRECTIONAL_CODE',
    'B_TO_E_POSITION_GRADES',
  ),
  headEyeCode(
    'M57',
    'Head Movement M57',
    'Forward head thrust associated with AU 17+24.',
    340,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    'M59',
    'Head Movement M59',
    'Up-down head shake associated with AU 17+24.',
    340,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    'M60',
    'Head Movement M60',
    'Side-to-side head shake associated with AU 17+24.',
    340,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    'M61',
    'Eye Movement M61',
    'Eye movement left associated with onset of symmetrical AU 14.',
    343,
    'DIRECTIONAL_CODE',
    'B_TO_E_POSITION_GRADES',
  ),
  headEyeCode(
    'M62',
    'Eye Movement M62',
    'Eye movement right associated with onset of symmetrical AU 14.',
    343,
    'DIRECTIONAL_CODE',
    'B_TO_E_POSITION_GRADES',
  ),
  headEyeCode(
    'M68',
    'Eye Movement M68',
    'Upward eye roll associated with the coded facial action.',
    321,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    'M69',
    'Eye Movement M69',
    'Eye and/or head movement toward the other person in a conversation.',
    321,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    'M83',
    'Head Movement M83',
    'Upward head movement with turn or tilt associated with AU 14.',
    323,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
  ),
  headEyeCode(
    '69',
    'Fixed Eye Contact Code 69',
    'Codes looking at another person while the specified upper-face action is present.',
    321,
    'NOT_APPLICABLE',
    'NO_INTENSITY_SCORE',
    'HEAD_EYE_INTERACTION',
  ),
];

export const FACS_2002_SCORING_SUPPORT_CODES: readonly OfficialFACSInventoryItem[] = [
  scoringCode('AU0', 'Neutral', 'Records no detectable action; it is not an intensity grade.', 350),
  scoringCode('40', 'Sniff', 'Gross-behavior context code.', 324),
  scoringCode('50', 'Speech', 'Gross-behavior context code for speech.', 324),
  scoringCode('80', 'Swallow', 'Gross-behavior context code.', 324),
  scoringCode('81', 'Chewing', 'Gross-behavior context code.', 324),
  scoringCode('82', 'Shoulder shrug', 'Gross-behavior context code.', 324),
  scoringCode('84', 'Head shake back and forth', 'Gross-behavior context code.', 324),
  scoringCode('85', 'Head nod up and down', 'Gross-behavior context code.', 324),
  scoringCode('91', 'Flash', 'Gross-behavior context code.', 324),
  scoringCode('92', 'Partial flash', 'Gross-behavior context code.', 324),
  scoringCode(
    '70',
    'Brows and forehead not visible',
    'Marks an area unavailable for scoring.',
    322,
    'UNILATERAL_OR_BILATERAL',
  ),
  scoringCode(
    '71',
    'Eyes not visible',
    'Marks an area unavailable for scoring.',
    322,
    'UNILATERAL_OR_BILATERAL',
  ),
  scoringCode(
    '72',
    'Lower face not visible',
    'Marks an area unavailable for scoring.',
    322,
    'UNILATERAL_OR_BILATERAL',
  ),
  scoringCode(
    '73',
    'Entire face not visible',
    'Marks the entire face as unavailable for scoring.',
    322,
    'UNILATERAL_OR_BILATERAL',
  ),
  scoringCode(
    '74',
    'Unscorable',
    'Marks facial movement that cannot be scored as an AU or AD.',
    350,
  ),
];

export const FACS_2002_OFFICIAL_INVENTORY = {
  actionUnits: FACS_2002_ACTION_UNITS,
  actionDescriptors: FACS_2002_ACTION_DESCRIPTORS,
  actionUnitCombinations: FACS_2002_ACTION_UNIT_COMBINATIONS,
  headEyePositions: FACS_2002_HEAD_EYE_POSITIONS,
  headEyeMovements: FACS_2002_HEAD_EYE_MOVEMENTS,
  scoringSupportCodes: FACS_2002_SCORING_SUPPORT_CODES,
} as const;

export interface CF01CanonicalFACSControlDataset {
  readonly datasetId: 'CF01';
  readonly standard: 'FACS';
  readonly referenceEdition: '2002';
  readonly status: 'VERIFIED';
  readonly sourceDocuments: readonly OfficialFACSSourceDocument[];
  readonly officialInventory: typeof FACS_2002_OFFICIAL_INVENTORY;
  readonly sharedCoreMorphContract: typeof CF01_FACS_SHARED_CORE_MORPH_CONTRACT;
  readonly intensityContract: typeof CANONICAL_FACS_INTENSITY_CONTRACT;
  readonly lateralityContract: {
    readonly auRule: 'UNILATERAL_OR_BILATERAL';
    readonly unilateralNotation: 'SUBJECT_LEFT_OR_RIGHT_PREFIX';
    readonly bilateralNotation: 'NO_SIDE_PREFIX';
    readonly specialCases: readonly string[];
    readonly sourcePage: OfficialFACSSourcePage;
  };
  readonly projectClassification: {
    readonly auxiliaryFamilies: readonly {
      readonly canonicalId: string;
      readonly displayName: string;
      readonly controlClass: 'AUX';
      readonly sourceFile: string;
      readonly reason: string;
    }[];
    readonly customControls: {
      readonly controlClass: 'CUSTOM';
      readonly source: string;
      readonly definitionsAvailableAtAudit: false;
      readonly reason: string;
    };
    readonly knowledgeOnlyBrowserEntries: {
      readonly count: 32;
      readonly promotedToOfficialFACS: false;
    };
  };
  readonly namingContract: {
    readonly basis: 'Basis';
    readonly auShapeKeyPattern: 'AU<n>_<L|R|B>';
    readonly coreEyeClosureMorphPattern: 'EyeClose_<L|R>';
    readonly descriptorShapeKeyPattern: 'AD<n>';
    readonly projectAuxPattern: 'AUX_<STABLE_TOKEN>_<C|L|R|B>';
    readonly projectCustomPattern: 'CUSTOM_<STABLE_TOKEN>_<C|L|R|B>';
    readonly morphTargetName: 'SAME_AS_SHAPE_KEY';
    readonly correctivePattern: 'CORR_<SORTED_TRIGGER_IDS>_<C|L|R|B>';
    readonly scoringOnlyCodesHaveNoShapeKey: true;
    readonly runtimeMappingImplemented: false;
  };
  readonly productionPackage: CanonicalFACSDataPackage;
  readonly databaseInstallPerformed: false;
  readonly assetBaseline: {
    readonly assetName: '6.fbx';
    readonly status: 'SEALED';
    readonly purpose: 'CF01 Production FACS Base Head';
    readonly evidenceDocument: 'CF01_HEAD_6FBX_FINAL_SEAL.md';
    readonly sourceFileAvailableForThisAudit: false;
  };
  readonly auditCounts: {
    readonly verifiedActionUnits: number;
    readonly verifiedActionDescriptors: number;
    readonly officialActionUnitCombinationsRecorded: number;
    readonly headEyePositions: number;
    readonly headEyeMovementAndInteractionCodes: number;
    readonly scoringSupportCodes: number;
    readonly auxiliaryControlFamilies: number;
    readonly productionCustomControlDefinitions: number;
    readonly knowledgeOnlyAUBrowserEntries: number;
  };
}

/** Single authoritative, page-cited CF01 FACS 2002 inventory. */
export const CF01_CANONICAL_FACS_CONTROL_DATASET: CF01CanonicalFACSControlDataset = {
  datasetId: 'CF01',
  standard: 'FACS',
  referenceEdition: '2002',
  status: 'VERIFIED',
  sourceDocuments: FACS_2002_SOURCE_DOCUMENTS,
  officialInventory: FACS_2002_OFFICIAL_INVENTORY,
  sharedCoreMorphContract: CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
  intensityContract: CANONICAL_FACS_INTENSITY_CONTRACT,
  lateralityContract: {
    auRule: 'UNILATERAL_OR_BILATERAL',
    unilateralNotation: 'SUBJECT_LEFT_OR_RIGHT_PREFIX',
    bilateralNotation: 'NO_SIDE_PREFIX',
    specialCases: [
      'AU46 must be unilateral and is coded L46 or R46.',
      'Asymmetry scoring is distinct from unilateral scoring; the Manual’s asymmetry restriction names codes 5, 19, 25, 26, 27, 29, and 30 and above.',
      'Top/bottom lip notation is a separate axis for AU 8, AU 18, AU 22, AU 23, and AU 28; it cannot be combined with unilateral notation.',
    ],
    sourcePage: manualPage(370),
  },
  projectClassification: {
    auxiliaryFamilies: [
      {
        canonicalId: 'AUX_GAZE',
        displayName: 'Gaze direction/intensity',
        controlClass: 'AUX',
        sourceFile: 'packages/ipc-contracts/src/expression-authoring.ts',
        reason:
          'Project semantic field includes target/averted/custom states and is not one official eye-position score.',
      },
      {
        canonicalId: 'AUX_BLINK',
        displayName: 'Blink mode/rate',
        controlClass: 'AUX',
        sourceFile: 'packages/ipc-contracts/src/expression-authoring.ts',
        reason: 'Project frequency/mode field is not the event-level AU45 scoring contract.',
      },
      {
        canonicalId: 'AUX_LIPS',
        displayName: 'Lips state/intensity',
        controlClass: 'AUX',
        sourceFile: 'packages/ipc-contracts/src/expression-authoring.ts',
        reason:
          'Project state field spans several distinct AUs and has no one-to-one official code.',
      },
      {
        canonicalId: 'AUX_JAW',
        displayName: 'Jaw state/intensity',
        controlClass: 'AUX',
        sourceFile: 'packages/ipc-contracts/src/expression-authoring.ts',
        reason:
          'Project state field overlaps AU26/AU27 and AD29/AD30 without identifying one official score.',
      },
    ],
    customControls: {
      controlClass: 'CUSTOM',
      source: 'Dynamic user/extension-defined FACS items and CUSTOM-valued expression fields.',
      definitionsAvailableAtAudit: false,
      reason:
        'No static production CUSTOM control registry exists; user-defined entries are not official FACS records.',
    },
    knowledgeOnlyBrowserEntries: { count: 32, promotedToOfficialFACS: false },
  },
  namingContract: {
    basis: 'Basis',
    auShapeKeyPattern: 'AU<n>_<L|R|B>',
    coreEyeClosureMorphPattern: 'EyeClose_<L|R>',
    descriptorShapeKeyPattern: 'AD<n>',
    projectAuxPattern: 'AUX_<STABLE_TOKEN>_<C|L|R|B>',
    projectCustomPattern: 'CUSTOM_<STABLE_TOKEN>_<C|L|R|B>',
    morphTargetName: 'SAME_AS_SHAPE_KEY',
    correctivePattern: 'CORR_<SORTED_TRIGGER_IDS>_<C|L|R|B>',
    scoringOnlyCodesHaveNoShapeKey: true,
    runtimeMappingImplemented: false,
  },
  productionPackage: buildProductionCanonicalPackage(
    FACS_2002_ACTION_UNITS,
    CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
  ),
  databaseInstallPerformed: false,
  assetBaseline: {
    assetName: '6.fbx',
    status: 'SEALED',
    purpose: 'CF01 Production FACS Base Head',
    evidenceDocument: 'CF01_HEAD_6FBX_FINAL_SEAL.md',
    sourceFileAvailableForThisAudit: false,
  },
  auditCounts: {
    verifiedActionUnits: FACS_2002_ACTION_UNITS.length,
    verifiedActionDescriptors: FACS_2002_ACTION_DESCRIPTORS.length,
    officialActionUnitCombinationsRecorded: FACS_2002_ACTION_UNIT_COMBINATIONS.length,
    headEyePositions: FACS_2002_HEAD_EYE_POSITIONS.length,
    headEyeMovementAndInteractionCodes: FACS_2002_HEAD_EYE_MOVEMENTS.length,
    scoringSupportCodes: FACS_2002_SCORING_SUPPORT_CODES.length,
    auxiliaryControlFamilies: 4,
    productionCustomControlDefinitions: 0,
    knowledgeOnlyAUBrowserEntries: 32,
  },
};

/** The initializer installs this package; importing the inventory never writes a database. */
export const PRODUCTION_CANONICAL_FACS_PACKAGE =
  CF01_CANONICAL_FACS_CONTROL_DATASET.productionPackage;

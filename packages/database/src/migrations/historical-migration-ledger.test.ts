/**
 * Pre-M14 historical migration ledger.
 *
 * The ids, their order and the SHA-256 of every definition (id, scope, up, down) of the migrations
 * that existed at the sealed M13 baseline (ab82902, tag M13-FINAL-SEALED). The values were computed
 * from the baseline source, not from the current code. Later work may only APPEND migrations whose
 * ids sort after the last historical id of the scope; it may never edit, reorder or insert before.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { getMigrationsForScope } from './builtin-migrations';

type Ledger = ReadonlyArray<readonly [id: string, sha256: string]>;

const REGISTRY: Ledger = [
  ['001', '903e162e481c905d3eacfd3171e2432ba90f90a373c26cb1aef3729039e9e319'],
  [
    'm02_ai_provider_model_foundation',
    '8dd38b0edd09c1c91c984175ffa4e56bc7d947e5056a29820356a5afdee7ea0b',
  ],
  [
    'm03_registered_project_recent_metadata',
    'c6cf501cf6627c318802300a03948ac18c8bdcaec923c77195817ad6efac9efe',
  ],
];

const GLOBAL: Ledger = [
  ['001', 'a13daf51d106050de77fbe933db60333546464593bc590d589e235fe525a9885'],
  ['m08_global_database_entry', '75f5b7d714fae9ae7b3a04c6113aa4c8572874b6934f5137f27f7f2853c07bb2'],
  [
    'm08b_global_source_identity_version',
    '76e28625b2ddbea057773eb1ea3702d8ab143188a55289402232ef8847d07434',
  ],
  [
    'm08a09_facs_canonical_fields',
    '2aa724e1537b0fc8b32a9380be376f75c61137dfbb2aff6fe854ebc032a0016a',
  ],
  ['m08a10_facs_extension_set', '2efc5ee27c0672dc86bca7f7e767a3a3d0ca6b0205140e3981636467ed98c5b8'],
  ['m08a11_expression_domain', '4521844ca5fea292de2aade93e75113834db5cf756db2d7ca26d6398a01f5bd1'],
  [
    'm08a12_character_expression_sync',
    '398d3b9a8be72237be755bd946b390505f499f4d0b22e05babbe65726211d056',
  ],
  [
    'm08a12_p0_character_expression_snapshot',
    'd6c9c20f5758dac40957f48e589ca7a137966d0fd033a07a1648f20eebf32a0a',
  ],
  ['m08a13_action_core', 'bdcc89181c1b2c423663d8789ab7d533bd787369610538c31ee2ebe503114a65'],
  [
    'm08a14_action_sequence_participants',
    '731e5e0999fbb5e19f89e9605bd6851d4648be6ff238bd61c310c9cb3903ce94',
  ],
  ['m08a15_action_interaction', 'e17c6f1cacfc37a98fef3ce2fe0962d1be7ec4394c81802f3a096a9981a762fc'],
  ['m08a16_dialogue_case_turn', 'e0ef933ca808d77ce551f4e76a13e5094b1e03d28fc101402eee8d2ccf385d30'],
  [
    'm08a_a25_scene_template_upgrade',
    'f060f542da55137fec0ae87a8697dcd5e281351ac332803b7a71ec5255d17f5e',
  ],
  [
    'm08a_a27_database_entry_asset_ref',
    '1106e117f62b360398d151315a0835704e077da9c618337f53f35470990a71a4',
  ],
  [
    'm08a_a32_expression_action_library',
    '841c467b064b9511fdd90634840dec8b4782d021efee222bb24114412867fe2e',
  ],
];

const PROJECT: Ledger = [
  ['001', '97fe425600bfebd98c69ab1fca08ef14d1543900a96d75f7f96d45076ab3b563'],
  ['m03_project_core', '85dd867cc71de897e2adeb98a03d9c857f15fbea2c9ee95490f6483326c73e37'],
  ['m04_asset_engine', 'b3e0ef8f02f99665fa3b3eaa9732c59f03bf354c90bcf9d7ed83319caab93c4c'],
  ['m05_character_engine', '0ffc551df5e4ece0f160fa0e4a3092e31245d4fa6e27b6d5db69d5b8c3b45b62'],
  ['m06_story_engine', 'f03bfe26bf2fd8c525d93f13c8f3271b2edb44c5bbe221ad0288b1f6fabf4203'],
  ['m07_screenplay_engine', '44464c696045cd5d2733cbed8c00c5771bc0b9e21791f7bf12e3f625a40a687b'],
  ['m08_location_engine', '1391c7d8fc1925719200e9b2b3c47180f0e808e29185147586d61314479c83f4'],
  ['m08a_db_entry_binding', '206ac475010a38f7b7ff93141ed49b35341fd3e68c2431aba78b4472f8c9a131'],
  [
    'm08a_db_entry_binding_snapshot',
    '52e85070f74e03ef21949d7ca60175a8bd356d1238c50d117a3b0b39f54ed95e',
  ],
  [
    'm08a_a19_location_schema_upgrade',
    'c2bdf0c283c1f3f223a5541848a1c38f4625002e87adb9b9031478bf09af2305',
  ],
  [
    'm08a_a21_scene_environment_state_upgrade',
    '1075388c3df1e35c48bcea2a2700123e2dc787d60e4c82e7afb0da6ac8726129',
  ],
  [
    'm08a_a22_spatial_anchor_upgrade',
    'db57f59acef7ebe4aa41bd8a03fc67507cab006a21fd05309114dc6547c765df',
  ],
  [
    'm08a_a23_blocking_preset_upgrade',
    'd7953b14ae8df4ba428929b3942046c71ddde6553f815bccd4be46b3c0fff5e4',
  ],
  [
    'm08a_a27_asset_link_unique_index_upgrade',
    '2330348c177c34a0dc462a23cadcbee02e08fccaae2db33332ad58578d2042e6',
  ],
  [
    'm08a_a28_location_deleted_at',
    '178905a68f6fce7233db9b3fe86e1ee54af8ca03945116ab49495235f752d26a',
  ],
  [
    'm08a_a30_blocking_preset_deleted_at',
    '266847ff9a57dc2f0c65a919e494a5d163cec8fad2324ffa0b18d14145f52660',
  ],
  [
    'm08b_b01_world_spatial_foundation',
    '02c98f8dca3ab9d38e3458eb97ab6edbc4d01962e0f648a5b4e8d32bd503cc9b',
  ],
  [
    'm08b_b02_location_spatial_integration',
    '6e09ea5acb5b2df3802c01953107e264b5d1d9a1984a9b9afd06dd2c1b85d989',
  ],
  ['m08b_b04_coordinate_scale', '6e3549a31e899c1b5b4b5cf9a22e22f14709eafa517b6333e2cd816b5a576407'],
  [
    'm08b_b07_terrain_normalization',
    '7448253c2a4ef9d8ad0b64b9523229029d1ecbab7a2691736f043fb1b728d234',
  ],
  ['m08b_b08_terrain_editing', '9ad32d7a06f53da2b22199dab14aa951ee26e19f44dbf9f2bf0456d5bd549477'],
  ['m08b_b09_place_landmark', 'd2092fe8a77601f45918044a7342afdef4db78bbb920d1dc5cd93e9b660a3414'],
  ['m08b_b11_route_waypoint', 'e2a0749f130949cac5e3a28ade31091f50189545b912de67593833ee4e7de0e8'],
  [
    'm08b_b12_transport_speed_profile',
    '3eae1cc79f56456eccba6f8492a31b45f4feadb9dc37a7795bb58843ca56b53f',
  ],
  ['m09_a10_prompt_workspace', 'cd52dccd37aeccbffb6a9c83e314deb15417dd3586dbd753807c5259961113ba'],
  [
    'm10_a02_portfolio_production',
    '8c42e125b15ef3d7c1583f509819cb053fa02dc01c2eb1df83ddc6c905ee1737',
  ],
  [
    'm10_a03_portfolio_workspace',
    '64a8f479597390dbc952be622bcdc0de74058de746c39a9a2eb7af2b77bb6880',
  ],
  [
    'm10_a05_portfolio_character',
    '23250b5322c979151371d22f528e6607688eb68683b4f3d786159bdec5d8b5fb',
  ],
  [
    'm10_a07_portfolio_director',
    'c23ea9a070d801ddd2919a7770be2a324bb8130647418d17524b26556f90b591',
  ],
  [
    'm10_a08_portfolio_generation',
    '740f78bb60b8791e68ddb3b573283b9d5f3eac3ba833c1f7304e1f813c00ee6e',
  ],
  ['m11_a07_workflow', 'ac1370c7de80e42b49084d748ab74b9d342a1971e5f358d44d2bcfab6592b957'],
  ['m13_a02_execution', 'd3f1fc1e02d5423fded815322d6d80a25bee2d3c02023a75a08fbc37485f7929'],
];

const digest = (m: { id: string; scope: string; up: string; down: string }): string =>
  createHash('sha256')
    .update([m.id, m.scope, m.up, m.down].join(String.fromCharCode(0)))
    .digest('hex');

const CASES: ReadonlyArray<readonly [string, string, Ledger]> = [
  ['application registry', DATABASE_SCOPES.APP_REGISTRY, REGISTRY],
  ['global library', DATABASE_SCOPES.GLOBAL, GLOBAL],
  ['project', DATABASE_SCOPES.PROJECT, PROJECT],
];

describe('Pre-M14 historical migration ledger (M13-FINAL-SEALED baseline)', () => {
  for (const [name, scope, ledger] of CASES) {
    describe(name, () => {
      const current = getMigrationsForScope(scope);

      it('starts with exactly the sealed migrations, in the sealed order', () => {
        expect(current.slice(0, ledger.length).map((m) => m.id)).toEqual(ledger.map(([id]) => id));
      });

      it('keeps every sealed definition byte-identical (id, scope, up, down)', () => {
        const drift = ledger
          .map(([id, sha], index) => ({ id, ok: digest(current[index]!) === sha }))
          .filter((row) => !row.ok)
          .map((row) => row.id);
        expect(drift).toEqual([]);
      });

      it('only appends later migrations, each sorting after the last sealed id', () => {
        const lastSealed = ledger.at(-1)![0];
        const appended = current.slice(ledger.length).map((m) => m.id);
        for (const id of appended)
          expect(id > lastSealed, id + ' must sort after ' + lastSealed).toBe(true);
        expect(new Set(current.map((m) => m.id)).size).toBe(current.length);
      });
    });
  }
});

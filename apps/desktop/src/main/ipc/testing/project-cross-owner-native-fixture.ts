import { afterEach, beforeEach, expect } from 'vitest';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';

export interface CrossOwnerNativeFixture {
  readonly root: string;
  readonly client: DatabaseClient;
}
export function useCrossOwnerNativeFixture(): CrossOwnerNativeFixture {
  let client: DatabaseClient;

  let root: string;

  beforeEach(() => {
    const base = resolve('../../.tmp/m09/cross-owner');
    mkdirSync(base, { recursive: true });
    root = join(mkdtempSync(join(base, 'case-')), 'source');
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(`
      INSERT INTO t_project(id,name,type,storage_path) VALUES ('11111111-1111-4111-8111-111111111111','source','MOVIE','/old'), ('new','target','MOVIE','/new');
      INSERT INTO t_asset(id,project_id,type,name,mime_type,storage_path,size_bytes,hash_sha256) VALUES ('asset','11111111-1111-4111-8111-111111111111','IMAGE','image','image/png','assets/image.png',1,'hash');
      INSERT INTO t_character_collection(id,project_id,name) VALUES ('collection','11111111-1111-4111-8111-111111111111','cast');
      INSERT INTO t_character(id,project_id,collection_id,name,default_state_id) VALUES ('character','11111111-1111-4111-8111-111111111111','collection','人物','state');
      INSERT INTO t_character_state(id,project_id,character_id,name) VALUES ('state','11111111-1111-4111-8111-111111111111','character','默认');
      INSERT INTO t_story(id,project_id,title) VALUES ('story','11111111-1111-4111-8111-111111111111','故事');
      INSERT INTO t_story_act(id,project_id,story_id) VALUES ('act','11111111-1111-4111-8111-111111111111','story');
      INSERT INTO t_story_sequence(id,project_id,act_id) VALUES ('sequence','11111111-1111-4111-8111-111111111111','act');
      INSERT INTO t_location(id,project_id,name,type,indoor_outdoor,cover_asset_ref_json) VALUES ('location','11111111-1111-4111-8111-111111111111','地点','ROOM','INDOOR','{"assetId":"asset","caption":"asset"}');
      INSERT INTO t_story_scene(id,project_id,sequence_id,location_id) VALUES ('scene','11111111-1111-4111-8111-111111111111','sequence','location');
      INSERT INTO t_scene_character_reference(id,project_id,scene_id,character_id) VALUES ('scene-ref','11111111-1111-4111-8111-111111111111','scene','character');
      INSERT INTO t_world_map(id,project_id,name) VALUES ('world','11111111-1111-4111-8111-111111111111','地图');
      INSERT INTO t_region(id,project_id,world_map_id,name) VALUES ('region','11111111-1111-4111-8111-111111111111','world','区域');
      INSERT INTO t_spatial_area(id,project_id,world_map_id,region_id,name) VALUES ('area','11111111-1111-4111-8111-111111111111','world','region','空间');
      UPDATE t_location SET spatial_area_id='area';
      INSERT INTO t_blocking_preset(id,project_id,location_id,name) VALUES ('preset','11111111-1111-4111-8111-111111111111','location','走位');
      INSERT INTO t_blocking_participant_slot(id,preset_id,slot_id,label) VALUES ('slot-row','preset','character','泛用槽位');
      INSERT INTO t_blocking_interaction_point(id,preset_id,position_x,position_y,participant_slot_ids_json) VALUES ('interaction','preset',1,2,'["character"]');
      INSERT INTO t_script_document(id,project_id,story_id,title,current_version_id) VALUES ('document','11111111-1111-4111-8111-111111111111','story','剧本','version');
      INSERT INTO t_script_block(id,document_id,scene_id,type,text,attrs_json) VALUES ('block','document','scene','SCENE_HEADING','scene character asset 原文','{"blockId":"block","sceneId":"scene","note":"scene"}');
      INSERT INTO t_script_reference(id,document_id,block_id,entity_type,entity_id,start_offset,end_offset,display_text) VALUES ('script-ref','document','block','CHARACTER','character',0,3,'人物');
      INSERT INTO t_script_version(id,document_id,version_number,snapshot,checksum,reason) VALUES ('version','document',1,'{"documentId":"document","sceneId":"scene","projectId":"11111111-1111-4111-8111-111111111111"}','snapshot-hash','MANUAL');
      INSERT INTO t_script_recovery_snapshot(id,document_id,snapshot,checksum,trigger_reason) VALUES ('recovery','document','{"sceneId":"scene"}','recovery-hash','MANUAL');
      INSERT INTO t_asset_reference(id,asset_id,project_id,domain_type,target_type,target_id,role) VALUES ('asset-ref','asset','11111111-1111-4111-8111-111111111111','CHARACTER','CHARACTER','character','REFERENCE');
      INSERT INTO t_generation_provenance(id,asset_id,project_id,generation_type,source_project_id,source_scene_id,source_character_id,source_asset_ids,prompt) VALUES ('provenance','asset','11111111-1111-4111-8111-111111111111','IMAGE','11111111-1111-4111-8111-111111111111','scene','character','asset','authored asset prompt');
      INSERT INTO t_asset_link(id,project_id,external_scope,external_entity_type,external_entity_id) VALUES ('link','11111111-1111-4111-8111-111111111111','DATABASE','CHARACTER','global-character');
      INSERT INTO t_database_entry_binding_snapshot(id,link_id,source_entry_id,source_version_id,source_checksum,snapshot_payload) VALUES ('binding-snapshot','link','global-character','global-v1','global-hash','{"id":"global-character"}');
    `);
    db.exec(
      "UPDATE t_project SET created_at='2026-10-08T00:00:00.000Z',updated_at='2026-10-08T00:00:00.000Z'",
    );
  });

  afterEach(() => {
    client.dispose();
    if (!dirname(root).startsWith(resolve('../../.tmp/m09/cross-owner') + sep))
      throw new Error('Unsafe cross-owner cleanup path');
    rmSync(dirname(root), { recursive: true, force: true });
  });
  return {
    get root() {
      return root;
    },
    get client() {
      return client;
    },
  };
}

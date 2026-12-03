import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { DatabasePackageEntry } from './types';

type Row = Record<string, unknown>;

function record(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid domain record.');
  return value as Row;
}

function rows(value: unknown): Row[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('Invalid domain collection.');
  return value.map(record);
}

/** Called inside the import transaction. Parent links come from the current tree. */
export function installDomainPayload(db: Database.Database, entry: DatabasePackageEntry, entryId: string, fork: boolean): void {
  const transport = record(JSON.parse(entry.domainPayload!));
  const payload = record(transport['payload'] ?? transport);
  const data = record(JSON.parse(entry.entryData));
  const ids = new Map<string, string>();
  function mapped(source: unknown): string {
    if (typeof source !== 'string' || !source) throw new Error('Missing domain identity.');
    return ids.get(source) ?? source;
  }
  function allocate(source: unknown): string {
    if (typeof source !== 'string' || !source) return randomUUID();
    if (!ids.has(source)) ids.set(source, fork ? randomUUID() : source);
    return mapped(source);
  }

  // Table names are fixed at the call sites. Only database-declared column names enter SQL.
  function insert(table: string, row: Row, owner: Row): string {
    if (row['isBuiltIn'] || row['sourceIdentity'] === 'OFFICIAL') throw new Error('Cannot import protected content.');
    const id = allocate(row['id']);
    const values: Row = { ...row, ...owner, id };
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    const names: string[] = [];
    const params: unknown[] = [];
    for (const { name } of columns) {
      if (['deleted_at', 'created_at', 'updated_at', 'is_built_in'].includes(name)) continue;
      const key = name.replace(/_([a-z])/gu, (_, letter: string) => letter.toUpperCase());
      if (!Object.hasOwn(values, key) || values[key] === undefined) continue;
      const value = values[key];
      if (value !== null && !['string','number','boolean'].includes(typeof value)) continue;
      names.push(name);
      params.push(typeof value === 'boolean' ? Number(value) : value);
    }
    db.prepare(`INSERT INTO ${table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(...params);
    return id;
  }
  const root = { name: entry.name, category: entry.category, description: data['description'], metadata: data['metadata'], sortOrder: data['sortOrder'] };
  const children = (table: string, records: unknown, owner: Row) => {
    for (const row of rows(records)) insert(table, row, owner);
  };
  const local = (value: unknown, collection: Row[]) => {
    if (!collection.some((item) => item['id'] === value)) throw new Error('Invalid domain child reference.');
    return mapped(value);
  };
  switch (entry.entryType) {
    case 'EXPRESSION': {
      const expressions = payload['expressions'] === undefined ? [{ expression: payload, performance: payload }] : rows(payload['expressions']);
      for (const item of expressions) {
        const expr = record(item['expression']);
        const performance = record(item['performance'] ?? expr);
        const expressionId = insert('t_expression', { ...root, ...expr }, { entryId });
        for (const au of rows(performance['auComposition'] ?? expr['aus'])) {
          insert('t_expression_au', au, { expressionId, lateralityOverride: au['lateralityOverride'] ?? au['laterality'] });
        }
        for (const phase of rows(performance['phases'])) {
          const overrides: Row = { expressionId };
          for (const key of ['gazeDirection','gazeIntensity','blinkMode','blinkRate','lipsState','lipsIntensity','jawState','jawIntensity']) {
            overrides[key + 'Override'] = phase[key + 'Override'] ?? (expr[key] !== phase[key] ? phase[key] : null);
          }
          const phaseId = insert('t_expression_phase', phase, overrides);
          for (const au of rows(phase['auComposition'] ?? phase['aus'])) {
            if (au['source'] !== 'base') insert('t_expression_phase_au', au, { phaseId, lateralityOverride: au['lateralityOverride'] ?? au['laterality'] });
          }
        }
        children('t_expression_asset_reference',expr['assetReferences'], { expressionId });
      }
      break;
    }
    case 'ACTION': {
      const sequence = payload['sequence'] ? record(payload['sequence']) : undefined;
      const action = record(payload['action'] ?? payload);
      const actionId = insert('t_action', { ...root, ...action, id: action['id'] ?? sequence?.['actionId'], mode: sequence ? 'SEQUENCE' : action['mode'] ?? 'SINGLE' }, { entryId });
      if (Array.isArray(action['bodyParts'])) {
        for (const bodyPart of action['bodyParts']) insert('t_action_body_part', { bodyPart }, { actionId });
      }
      const assets = rows(payload['assetReferences']);
      children('t_action_asset_reference', assets, { actionId });
      if (!sequence) break;
      const sequenceId = insert('t_action_sequence', sequence, { actionId });
      children('t_action_participant_slot', payload['participants'], { sequenceId });
      const tracks = rows(payload['tracks']);
      const phases = rows(payload['phases']);
      children('t_action_participant_track', tracks, { sequenceId });
      children('t_action_phase', phases, { sequenceId });
      for (const tp of rows(payload['trackPhases'])) {
        insert('t_action_track_phase', tp, { trackId: local(tp['trackId'], tracks), phaseId: local(tp['phaseId'], phases) });
      }
      for (const range of rows(payload['videoRanges'])) {
        const assetReferenceId = mapped(range['assetReferenceId']);
        if (!db.prepare('SELECT 1 FROM t_action_asset_reference WHERE id=? AND action_id=?').get(assetReferenceId,actionId)) {
          throw new Error('Action video reference missing from package.');
        }
        insert('t_action_phase_asset_range', range, { phaseId: local(range['phaseId'], phases), assetReferenceId });
      }
      children('t_action_interaction_point', payload['interactions'], { sequenceId });
      break;
    }
    case 'DIALOGUE': {
      const dialogueCaseId = insert('t_dialogue_case', { ...root, ...record(payload['dialogueCase'] ?? payload) }, { entryId });
      const slots = rows(payload['participantSlots']);
      children('t_dialogue_participant_slot', slots, { dialogueCaseId });
      const turns = rows(payload['turns']);
      for (const turn of turns) allocate(turn['id']);
      for (const turn of turns) {
        const slot = slots.find((slot) => slot['slotId'] === turn['speakerSlotId']);
        if (!slot) throw new Error('Invalid dialogue speaker slot.');
        insert('t_dialogue_turn', turn, { dialogueCaseId, speakerRole: slot['role'], turnIndex: turn['index'], content: turn['text'], pauseDuration: turn['pause'], responseToTurnId: turn['responseToTurnId'] ? local(turn['responseToTurnId'], turns) : null });
      }
      break;
    }
    case 'SCENE_TEMPLATE': {
      const templateId = insert('t_global_scene_template', { ...root, ...record(payload['template'] ?? payload) }, { entryId });
      for (const anchor of rows(payload['anchors'])) {
        insert('t_template_spatial_anchor', anchor, { templateId, dimensionsW: anchor['dimensionsWidth'], dimensionsH: anchor['dimensionsHeight'], dimensionsD: anchor['dimensionsDepth'] });
      }
      for (const item of rows(payload['blockingPresets'])) {
        const presetId = insert('t_template_blocking_preset', record(item['preset'] ?? item), { templateId });
        for (const [key,table] of Object.entries({
          slots: 't_template_participant_slot', actorMarks: 't_template_actor_mark', movementPaths: 't_template_movement_path',
          actionAxes: 't_template_action_axis', cameraSetups: 't_template_camera_setup', interactionPoints: 't_template_interaction_point', impactPoints: 't_template_impact_point',
        })) children(table,item[key],{ presetId });
      }
      break;
    }
    case 'EXPRESSION_ACTION':
      insert('t_expression_action',payload,{ entryId });
      break;
  }
}

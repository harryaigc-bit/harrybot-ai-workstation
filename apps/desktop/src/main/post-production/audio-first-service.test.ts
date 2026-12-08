import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { generateAudioFirstDialogueTrack } from './audio-first-service';
import { encodeMono16Wav } from '../voice-engine/wav-dsp';
describe('audio-first batch cleanup', () => {
 const work = useWorkspaceFixture();
 it('rolls back first line when second TTS fails, preserving previously committed audio', async () => {
  const movie = new WorkLinkService(work.db).createWithCategory(work.projectId, 'test', 'MOVIE');
  const stories = new StoryService(work.db);
  const act = stories.createAct({ projectId: work.projectId, storyId: movie.storyId, title: 'act' });
  const seq = stories.createSequence({ projectId: work.projectId, actId: act.id, title: 'seq' });
  const scene = stories.createScene({ projectId: work.projectId, sequenceId: seq.id, title: 'scene' });
  const scripts = new ScriptService(work.db);
  const doc = scripts.createDocument({ projectId: work.projectId, storyId: movie.storyId, title: 'script' });
  scripts.replaceBlocks(doc.id, work.projectId, [
   { documentId: doc.id, index: 0, type: 'SCENE_HEADING', sceneId: scene.id, text: 'scene' },
   { documentId: doc.id, index: 1, type: 'DIALOGUE', text: 'first' },
   { documentId: doc.id, index: 2, type: 'DIALOGUE', text: 'second' },
  ]);
  const wav = encodeMono16Wav(new Float32Array(2400), 24000);
  const req = { projectId: work.projectId, workId: movie.storyId, divisionId: scene.id };
  await generateAudioFirstDialogueTrack(work.db, work.root, req, { synthesize: async () => wav });
  const before = work.db.prepare('SELECT id, storage_path FROM t_asset ORDER BY id').all();
  const dir = join(work.root, 'assets/audio/audio-first');
  const files = readdirSync(dir).sort();
  let calls = 0;
  await expect(generateAudioFirstDialogueTrack(work.db, work.root, req, { synthesize: async () => { if (++calls === 2) throw new Error('TTS failed'); return wav; } })).rejects.toThrow('TTS failed');
  expect(calls).toBe(2);
  expect(work.db.prepare('SELECT id, storage_path FROM t_asset ORDER BY id').all()).toEqual(before);
  expect(readdirSync(dir).sort()).toEqual(files);
  for (const file of files) expect(readFileSync(join(dir, file))).toEqual(wav);
 });
});

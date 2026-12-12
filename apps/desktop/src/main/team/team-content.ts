import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { StoryService } from '@hairuibo/story-engine';
import { PortfolioStructureSync } from '@hairuibo/portfolio-production';
import type { FilmSnapshot, TeamBoard, TeamCommand } from '../../shared/team';
import type { ProjectDatabase } from '../ipc/project-scoped-ipc';
import { readVideoPreparation } from '../ipc/video-preparation';

type Context = { db: ProjectDatabase; projectId: string; workId: string };
type Entry = FilmSnapshot['entries'][number];
const groups: Record<string, string> = {
  PROP: '道具',
  SCENE: '场景',
  SOUND: '声音',
  COSTUME: '服装',
  SHOT: '镜头',
  ACTION: '动作',
  DIALOGUE: '对白',
  CHARACTER: '人物',
  SCENE_HEADING: '场头',
  PARENTHETICAL: '括注',
  TRANSITION: '转场',
  NOTE: '备注',
};
function content({ db, projectId, workId }: Context): {
  entries: Entry[];
  writes: Map<string, (text: string) => void>;
} {
  const entries: Entry[] = [];
  const writes = new Map<string, (text: string) => void>();
  function add(
    key: string,
    group: string,
    label: string,
    body: string | null,
    save: (text: string) => void,
  ): void {
    const text = body ?? '';
    entries.push({
      key,
      group,
      label,
      text,
      version: createHash('sha256').update(key).update('\0').update(text).digest('hex'),
    });
    writes.set(key, save);
  }
  const story = new StoryService(db);
  const info = story.getStory(workId, projectId);
  add('logline', '故事', '一句话故事', info.logline, (t) =>
    story.updateStory(workId, projectId, { logline: t }),
  );
  add('synopsis', '故事', '故事梗概', info.synopsis, (t) =>
    story.updateStory(workId, projectId, { synopsis: t }),
  );
  for (const act of story.listActs(workId).records) {
    add('act-' + act.id, '大纲', act.title || '幕', act.summary, (t) =>
      story.updateAct(act.id, projectId, { summary: t }),
    );
    for (const seq of story.listSequences(act.id).records) {
      add('seq-' + seq.id, '大纲', seq.title || '序列', seq.summary, (t) =>
        story.updateSequence(seq.id, projectId, { summary: t }),
      );
      for (const scene of story.listScenes(seq.id).records) {
        add('scene-' + scene.id, '分场', scene.title || '未命名场次', scene.summary, (t) =>
          story.updateScene(scene.id, projectId, { summary: t }),
        );
        for (const beat of story.listBeats(scene.id).records)
          add(
            'beat-' + beat.id,
            '节拍',
            (scene.title || '场次') + ' · ' + (beat.sortOrder + 1),
            beat.content,
            (t) => story.updateBeat(beat.id, projectId, { content: t }),
          );
      }
    }
  }
  const scripts = new ScriptService(db);
  for (const doc of scripts
    .listDocumentsByStory(projectId, workId)
    .filter((d) => d.status === 'ACTIVE')) {
    for (const block of scripts.listBlocks(doc.id)) {
      add(
        'block-' + block.id,
        '剧本',
        doc.title + ' · ' + (block.index + 1) + ' ' + (groups[block.type] ?? block.type),
        block.text,
        (t) => {
          scripts.createVersion(doc.id, projectId, 'MANUAL', '团队改稿前');
          scripts.updateBlock(block.id, projectId, { text: t });
          scripts
            .getDocumentRepository()
            .updateContentVersion(doc.id, projectId, doc.contentVersion + 1);
        },
      );
    }
  }
  const materials = db
    .prepare(
      'SELECT id, name, library_key AS kind, description FROM t_work_entry WHERE project_id=? AND work_id=?',
    )
    .all(projectId, workId) as {
    id: string;
    name: string;
    kind: string;
    description: string | null;
  }[];
  for (const m of materials)
    add(
      'material-' + m.id,
      '素材',
      (groups[m.kind] ?? m.kind) + ' · ' + m.name,
      m.description,
      (t) => {
        if (t.length > 2000) throw new Error('素材说明限 2000 字。');
        db.prepare(
          'UPDATE t_work_entry SET description=?,updated_at=? WHERE project_id=? AND work_id=? AND id=?',
        ).run(t, new Date().toISOString(), projectId, workId, m.id);
      },
    );
  return { entries, writes };
}

export function filmFiles({ db, projectId, workId }: Context): FilmSnapshot['assets'] {
  const records = db
    .prepare(
      `SELECT a.id,a.name,a.storage_path AS path,a.size_bytes AS size,a.hash_sha256 AS sha256 FROM t_asset a
 WHERE a.project_id=@projectId AND a.deleted_at IS NULL AND a.type IN ('IMAGE','AUDIO','VIDEO') AND
 (CASE WHEN json_valid(a.metadata) THEN json_extract(a.metadata,'$.workId')=@workId ELSE 0 END OR
 a.id IN (SELECT asset_id FROM t_dailies_take WHERE project_id=@projectId AND work_id=@workId AND archived_at IS NULL)
 OR a.id IN (SELECT r.asset_id FROM t_asset_reference r WHERE r.project_id=@projectId AND (
  (r.target_type='WORK_ENTRY' AND r.target_id IN (SELECT id FROM t_work_entry WHERE work_id=@workId AND project_id=@projectId))
  OR (r.target_type='CHARACTER_STATE' AND r.target_id IN (SELECT s.id FROM t_character_state s JOIN t_character c ON s.character_id=c.id JOIN t_work_link w ON w.collection_id=c.collection_id AND c.project_id=w.project_id WHERE w.project_id=@projectId AND w.story_id=@workId))
  OR (r.target_type='SCENE' AND r.target_id IN (SELECT s.id FROM t_story_scene s JOIN t_story_sequence q ON q.id=s.sequence_id JOIN t_story_act a ON a.id=q.act_id WHERE a.project_id=@projectId AND a.story_id=@workId))
  )))`,
    )
    .all({ projectId, workId }) as {
    id: string;
    name: string;
    path: string;
    size: number;
    sha256: string;
  }[];
  return records.flatMap(({ id, name, path, size, sha256 }) => {
    const ext = extname(path).toLowerCase();
    if (
      !/^[a-f0-9]{64}$/.test(sha256) ||
      !size ||
      !/^\.(mp4|mov|webm|mkv|wav|mp3|ogg|flac|aac|png|webp|jpe?g|gif|m4a)$/.test(ext)
    )
      return [];
    return [
      {
        id,
        name:
          name.slice(0, 180).replace(/[\\/:*?"<>|]/g, '_') +
          (extname(name).toLowerCase() === ext ? '' : ext),
        size,
        sha256,
      },
    ];
  });
}

type Change = Extract<TeamCommand, { kind: 'lock' | 'write' }>;
// TEMP guards live only on this project's active SQLite connection. They also
// protect an open Writing Desk or an MCP edit while a teammate holds a lease.
function guards(db: ProjectDatabase): void {
  if (db.prepare("SELECT 1 FROM sqlite_temp_master WHERE type='table' AND name='team_locks'").get())
    return;
  db.transaction(() => {
    db.exec(
      'CREATE TEMP TABLE team_locks (resource TEXT PRIMARY KEY, board TEXT, key TEXT, actor TEXT, expires INTEGER)',
    );
    for (const [prefix, table, column] of [
      ['block', 't_script_block', 'text'],
      ['material', 't_work_entry', 'description'],
      ['logline', 't_story', 'logline'],
      ['synopsis', 't_story', 'synopsis'],
      ['act', 't_story_act', 'summary'],
      ['seq', 't_story_sequence', 'summary'],
      ['scene', 't_story_scene', 'summary'],
      ['beat', 't_story_beat', 'content'],
    ] as const) {
      const soft = table.startsWith('t_story');
      const changed =
        'OLD.' +
        column +
        ' IS NOT NEW.' +
        column +
        (soft ? ' OR OLD.deleted_at IS NOT NEW.deleted_at' : '');
      const busy =
        "EXISTS(SELECT 1 FROM team_locks WHERE resource='" +
        prefix +
        "-'||OLD.id AND expires > unixepoch('subsec')*1000)";
      const deny = "BEGIN SELECT RAISE(ABORT, '团队成员正在编辑此项，请稍后重试。'); END;";
      db.exec(
        'CREATE TEMP TRIGGER team_' +
          prefix +
          '_edit BEFORE UPDATE ON main.' +
          table +
          ' WHEN (' +
          changed +
          ') AND ' +
          busy +
          ' ' +
          deny +
          'CREATE TEMP TRIGGER team_' +
          prefix +
          '_delete BEFORE DELETE ON main.' +
          table +
          ' WHEN ' +
          busy +
          ' ' +
          deny,
      );
    }
  })();
}
export class TeamContent {
  clear(db: ProjectDatabase, board: string, actor?: string): void {
    guards(db);
    db.prepare('DELETE FROM team_locks WHERE board=? AND (? IS NULL OR actor=?)').run(
      board,
      actor ?? null,
      actor ?? null,
    );
  }
  edit(ctx: Context, actor: string, command: Change): string | undefined {
    const { db } = ctx;
    const { key, boardId } = command;
    guards(db);
    const resource = key === 'logline' || key === 'synopsis' ? key + '-' + ctx.workId : key;
    db.prepare('DELETE FROM team_locks WHERE expires<=?').run(Date.now());
    const lock = db.prepare('SELECT actor,board FROM team_locks WHERE resource=?').get(resource) as
      { actor: string; board: string } | undefined;
    if (lock && (lock.actor !== actor || lock.board !== boardId))
      throw new Error('该内容已锁定，其他成员正在编辑。');
    const release = (): void => {
      db.prepare('DELETE FROM team_locks WHERE resource=?').run(resource);
    };
    if (command.kind === 'lock') {
      if (command.release) {
        release();
        return;
      }
      if (!lock && !content(ctx).writes.has(key)) throw new Error('找不到该内容。');
      db.prepare('INSERT OR REPLACE INTO team_locks VALUES(?,?,?,?,?)').run(
        resource,
        boardId,
        key,
        actor,
        Date.now() + 90000,
      );
      return;
    }
    if (!lock) throw new Error('编辑锁已到期，请重新获取。');
    return db.transaction(() => {
      release();
      const { entries, writes } = content(ctx);
      const item = entries.find((e) => e.key === key);
      const save = writes.get(key);
      if (!item || !save || item.version !== command.version)
        throw new Error('原内容已更改，请复制草稿并刷新。');
      save(command.text);
      db.exec(
        'CREATE TABLE IF NOT EXISTS t_team_film_change (board TEXT NOT NULL,author TEXT NOT NULL,time INTEGER NOT NULL,label TEXT NOT NULL,original TEXT NOT NULL,edited TEXT NOT NULL)',
      );
      db.prepare('INSERT INTO t_team_film_change VALUES (?,?,?,?,?,?)').run(
        command.boardId,
        actor,
        Date.now(),
        item.group + ' · ' + item.label,
        item.text,
        command.text,
      );
      return key.startsWith('block-')
        ? new ScriptService(db).getBlock(key.slice(6), ctx.projectId).documentId
        : undefined;
    })();
  }
  snapshot(ctx: Context, board: TeamBoard, actor: string): FilmSnapshot {
    const { db, projectId, workId } = ctx;
    const work = readVideoPreparation(db, projectId, workId).work;
    if (!work) throw new Error('已找不到团队绑定的影片。');
    const shots =
      new PortfolioStructureSync(db)
        .view(projectId)
        ?.state.shots.filter((s) => s.workId === workId && s.state === 'ACTIVE') ?? [];
    const history = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='t_team_film_change'")
      .get()
      ? (db
          .prepare(
            'SELECT author,time,label,original AS before,edited AS after FROM t_team_film_change WHERE board=? AND (? OR author=?) ORDER BY rowid DESC',
          )
          .all(board.id, Number(actor === board.director), actor) as FilmSnapshot['history'])
      : [];
    return {
      scenes: work.scenes.map((s) => ({
        id: s.id,
        title: s.title,
        script: s.script,
        segments: s.segments.map((seg) => ({
          id: seg.id,
          order: seg.order,
          prompt: seg.prompt,
          durationSeconds: seg.durationSeconds,
          setups: shots
            .filter((shot) => shot.segmentId === seg.id)
            .map((shot) => ({
              shotId: shot.shotId,
              order: shot.order,
              label: shot.label + (shot.notes ? ' · ' + shot.notes : ''),
              ready: !!seg.setups?.find((t) => t.shotId === shot.shotId)?.circleTakeId,
            })),
        })),
      })),
      people: work.profile.people.map((p) => p.name + (p.created ? ' · 已建档' : ' · 草稿')),
      materials: work.profile.materials.map(
        (m) => (groups[m.kind] ?? m.kind) + ' · ' + m.name + (m.imageSaved ? ' ✓' : ''),
      ),
      entries: content(ctx).entries,
      assets: filmFiles(ctx),
      history,
      locks: db
        .prepare("SELECT 1 FROM sqlite_temp_master WHERE type='table' AND name='team_locks'")
        .get()
        ? (db
            .prepare('SELECT key,actor FROM team_locks WHERE board=? AND expires>?')
            .all(board.id, Date.now()) as FilmSnapshot['locks'])
        : [],
    };
  }
}

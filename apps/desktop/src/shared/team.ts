import { z } from 'zod';

export const teamStages = ['剧本', '美术', '分镜', '视频', '声音', '剪辑', '场次成片'] as const;
const id = z.string().uuid();
const ref = z.string().trim().min(1).max(255);
const name = z.string().trim().min(1).max(50);
const note = z.string().trim().max(4000);
const revision = z.number().int().nonnegative().safe();
const file = z.object({
  name: ref.regex(/^[^\\/:*?"<>|\p{Cc}]+$/u),
  revision,
  size: revision,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const assignment = z.object({
  title: ref,
  stage: z.enum(teamStages),
  scope: ref,
  sceneId: ref.optional(),
  shotId: ref.optional(),
  owner: id,
  brief: note,
  reference: z.boolean().optional(),
});
const target = { taskId: id, expected: revision };
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), name }),
  assignment.extend({ type: z.literal('assign') }),
  z.object({ type: z.literal('reassign'), ...target, owner: id }),
  z.object({ type: z.literal('start'), ...target }),
  z.object({ type: z.literal('submit'), ...target, text: note }),
  z.object({ type: z.literal('review'), ...target, text: note, accept: z.boolean() }),
  z.object({ type: z.literal('comment'), taskId: id, text: note.min(1) }),
]);
export const boardSchema = z.object({
  format: z.literal('harrybot-film-1'),
  id,
  revision,
  director: id,
  projectId: ref,
  workId: ref,
  title: ref,
  members: z.array(
    z.object({ id, name, full: z.boolean().optional(), revoked: z.boolean().optional() }),
  ),
  tasks: z.array(
    assignment.extend({
      id,
      revision,
      referenceFile: file.optional(),
      currentFile: file.optional(),
      status: z.enum(['assigned', 'working', 'review', 'returned', 'accepted']),
      versions: z.array(
        z.object({
          author: id,
          time: revision,
          text: note,
          file,
          decision: z.enum(['returned', 'accepted']).optional(),
          feedback: note.optional(),
          reviewedAt: revision.optional(),
        }),
      ),
      comments: z.array(z.object({ author: id, time: revision, text: note })),
    }),
  ),
});
export type TeamBoard = z.infer<typeof boardSchema>;
export type TeamTask = TeamBoard['tasks'][number];
export type TeamFile = z.infer<typeof file>;
export type TeamAction = z.infer<typeof actionSchema>;
export const filmSnapshotSchema = z.object({
  scenes: z.array(
    z.object({
      id: ref,
      title: z.string(),
      script: z.string(),
      segments: z.array(
        z.object({
          id: ref,
          order: z.number(),
          prompt: z.string(),
          durationSeconds: z.number(),
          setups: z.array(
            z.object({ shotId: ref, order: z.number(), label: z.string(), ready: z.boolean() }),
          ),
        }),
      ),
    }),
  ),
  people: z.array(z.string()),
  materials: z.array(z.string()),
  entries: z.array(
    z.object({
      key: ref,
      group: z.string(),
      label: z.string(),
      text: z.string(),
      version: z.string(),
    }),
  ),
  assets: z.array(
    z.object({ id: ref, name: ref, size: revision, sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
  ),
  history: z.array(
    z.object({
      author: id,
      time: revision,
      label: z.string(),
      before: z.string(),
      after: z.string(),
    }),
  ),
  locks: z.array(z.object({ key: ref, actor: id })),
});
export type FilmSnapshot = z.infer<typeof filmSnapshotSchema>;
export interface TeamLobby {
  rooms: { id: string; title: string; name: string }[];
  waiting?: string;
}
export interface TeamView {
  board: TeamBoard;
  actor: string;
  folder?: string;
  received: number[];
  missing: string[];
  total: number;
  film?: FilmSnapshot;
  online?: boolean;
  offlineReason?: string;
  pending?: { id: string; name: string; address: string }[];
}
export const teamCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), name }),
  z.object({ kind: z.literal('join'), name, boardId: id }),
  z.object({ kind: z.literal('access'), boardId: id, actor: id, allow: z.boolean() }),
  z.object({ kind: z.literal('share'), boardId: id, enabled: z.boolean() }),
  z.object({ kind: z.literal('lock'), boardId: id, key: ref, release: z.boolean().optional() }),
  z.object({
    kind: z.literal('write'),
    boardId: id,
    key: ref,
    version: ref,
    text: z.string().max(24000),
  }),
  z.object({ kind: z.literal('asset'), boardId: id, assetId: ref }),
  z.object({ kind: z.literal('disconnect') }),
  z.object({ kind: z.literal('edit'), boardId: id, action: actionSchema }),
  z.object({ kind: z.literal('save'), boardId: id, revision }),
  z.object({ kind: z.literal('receive'), boardId: id, taskId: id, expected: revision }),
  z.object({ kind: z.literal('export'), boardId: id }),
]);
export type TeamCommand = z.infer<typeof teamCommandSchema>;
export interface TeamRequest {
  projectId: string;
  sessionId: string;
  workId: string;
}
export interface TeamApi {
  lobby(input: Omit<TeamRequest, 'workId'> & { workId?: string }): Promise<TeamLobby>;
  resume(input: Omit<TeamRequest, 'workId'>): Promise<void>;
  read(input: TeamRequest): Promise<TeamView | null>;
  run(
    input: TeamRequest & { command: TeamCommand },
  ): Promise<{ cancelled?: boolean; message?: string }>;
}

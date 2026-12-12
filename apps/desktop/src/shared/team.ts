import { z } from 'zod';

export const teamStages = ['剧本', '美术', '分镜', '视频', '声音', '剪辑', '场次成片'] as const;
const id = z.string().uuid();
const ref = z.string().trim().min(1).max(255);
const name = z.string().trim().min(1).max(50);
const note = z.string().trim().max(4000);
const revision = z.number().int().nonnegative().safe();
const file = z.object({
  name: ref.regex(/^[^\\/:*?"<>|\x00-\x1f]+$/),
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
  members: z.array(z.object({ id, name })),
  tasks: z.array(
    assignment.extend({
      id,
      revision,
      referenceFile: file.optional(),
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
export interface TeamView {
  board: TeamBoard;
  actor: string;
  folder: string;
  received: number[];
  missing: string[];
  total: number;
}
export const teamCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), name }),
  z.object({ kind: z.literal('join'), name }),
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
  read(input: TeamRequest): Promise<TeamView | null>;
  run(
    input: TeamRequest & { command: TeamCommand },
  ): Promise<{ cancelled?: boolean; message?: string }>;
}

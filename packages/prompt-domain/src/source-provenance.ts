/** A detached read observation; canonical facts remain owned by existing domains. */
export interface PromptSourceProvenance {
  owner: string;
  sourceId: string;
  projectId: string | null;
  revision: string | number | null;
  scope: 'PROJECT' | 'GLOBAL';
  units?: Record<string, string | null>;
  snapshotId?: string;
  bindingId?: string;
}

export interface PromptSourceSnapshot<T> {
  source: PromptSourceProvenance;
  value: T;
}

export interface PromptFactGap {
  field: string;
  status: 'missing' | 'unmapped' | 'unknown_unit';
  reason: string;
  sourceIds: string[];
  required: boolean;
}

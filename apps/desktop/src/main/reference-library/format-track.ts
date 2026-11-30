import type Database from 'better-sqlite3';
import type { ReferenceFormatTrack, ReferenceWorkScope } from '@hairuibo/ipc-contracts';
import { WorkLinkService } from '@hairuibo/portfolio-production';

export function trackForProfile(profile: ReferenceWorkScope['creativeProfile']): ReferenceFormatTrack | undefined {
  if (profile === 'MOVIE') return 'cinema';
  if (profile === 'SHORT_DRAMA') return 'short_drama';
  return undefined;
}

export function trackForWork(
  db: Database.Database,
  projectId: string,
  scope: ReferenceWorkScope,
): ReferenceFormatTrack | undefined {
  const work = scope.storyId ? new WorkLinkService(db).get(projectId, scope.storyId) : undefined;
  return trackForProfile(work?.category ?? scope.creativeProfile);
}

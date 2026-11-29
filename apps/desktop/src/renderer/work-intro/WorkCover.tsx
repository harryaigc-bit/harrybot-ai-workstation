/**
 * The cover of a 作品 in the 写作台 (work list and work header): its uploaded poster when it has one, else the first
 * character of its title on the tint of the design. The poster is the Asset attached to the work's Story by the
 * 作品简介 (see use-work-poster.ts), so a poster uploaded in either entrance shows here at once.
 */
import { useWorkPoster } from './use-work-poster';
import './work-cover.css';

/** One of five cover tints, stable per work (same hashing as the design). */
export function coverClass(id: string): string {
  const sum = [...id].reduce((total, char) => total + char.charCodeAt(0), 0);
  return `cv${1 + (sum % 5)}`;
}

export function firstChar(title: string): string {
  return [...title][0] ?? '?';
}

/** The tile of a 作品 with no poster to look up (a 合集 that has no 作品, a work of another project): the letter only. */
function LetterCover({
  tintId,
  title,
  large,
}: {
  readonly tintId: string;
  readonly title: string;
  readonly large: boolean;
}): React.ReactElement {
  return (
    <span
      className={`cover${large ? ' lg' : ''} ${coverClass(tintId)}`}
      data-od-id="work-cover"
      aria-hidden="true"
    >
      {firstChar(title)}
    </span>
  );
}

function PosterCover({
  projectId,
  storyId,
  title,
  large,
}: {
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly large: boolean;
}): React.ReactElement {
  const { url } = useWorkPoster(projectId, storyId);
  return (
    <span
      className={`cover${large ? ' lg' : ''} ${coverClass(storyId)}${url !== null ? ' has-poster' : ''}`}
      data-od-id="work-cover"
      aria-hidden="true"
    >
      {url !== null ? <img src={url} alt="" /> : firstChar(title)}
    </span>
  );
}

/**
 * `storyId` null: nothing to look up, the letter tile (tinted by `tintId`). Otherwise the poster when the work has one.
 */
export function WorkCover({
  projectId,
  storyId,
  title,
  large,
  tintId,
}: {
  readonly projectId: string;
  readonly storyId: string | null;
  readonly title: string;
  readonly large?: boolean;
  readonly tintId?: string;
}): React.ReactElement {
  return storyId === null ? (
    <LetterCover tintId={tintId ?? title} title={title} large={large === true} />
  ) : (
    <PosterCover projectId={projectId} storyId={storyId} title={title} large={large === true} />
  );
}

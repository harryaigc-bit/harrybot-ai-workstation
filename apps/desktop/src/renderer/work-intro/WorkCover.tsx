import { useWorkPoster } from './use-work-poster';
import './work-cover.css';
export function coverClass(id: string): string {
  const sum = [...id].reduce((total, char) => total + char.charCodeAt(0), 0);
  return `cv${1 + (sum % 5)}`;
}
export function firstChar(title: string): string {
  return [...title][0] ?? '?';
}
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

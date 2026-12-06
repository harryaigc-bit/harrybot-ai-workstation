/**
 * 作品简介 — THE page that describes a 作品, shown by both entrances: the 写作台 (tab 作品简介) and the 作品集
 * (作品总览 › 作品简介). Both mount this component, which reads and writes the same stored data (the Story's columns,
 * its profile and the poster Asset), so there is exactly one page and one source of truth. What one entrance saves
 * is announced (events.ts) and the other re-reads it.
 *
 * Layout (the design's 作品简介, completed with the story modules): the poster on the left; to its right 作品名,
 * 类型 / 题材, 基调, 目标集数, 总时长, 目标观众, 主题, 核心冲突; below, 完整简介 (故事梗概). The Logline is not shown here
 * (its stored value is untouched). The title goes through
 * `renameWork` (which keeps the bound 角色库合集 and 作品集作品 in step); the other fields autosave and the host's
 * save indicator shows the real outcome.
 */
import { useEffect, useRef, useState } from 'react';
import type { StoryProfileDto, WorkCategoryDto } from '@hairuibo/ipc-contracts';
import type { Story } from '@hairuibo/shared-types';
import { describeIpcError } from '../shell/ipc-error';
import { Icon } from '../shell/Icon';
import { onStructureChanged } from '../shell/structure-events';
import { useFeedback } from '../shell/FeedbackProvider';
import { AutosaveField } from '../writing-desk/AutosaveField';
import { storyFromResponse } from '../writing-desk/legacy-story-shapes';
import { useAutosaveText } from '../writing-desk/use-autosave-text';
import { emitIntroChanged, onIntroChanged } from './events';
import { useWorkPoster } from './use-work-poster';
import './work-intro.css';

export interface WorkIntroProps {
  /** Which entrance shows the page (a change it saves is not re-read by itself). */
  readonly host: 'writing' | 'portfolio';
  readonly projectId: string;
  readonly storyId: string;
  readonly category?: WorkCategoryDto | null;
  readonly readOnly: boolean;
  /** Runs one write and reports its outcome on the host's save indicator. */
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
  /** Renames the work (the host also refreshes what it shows of the title). */
  readonly renameWork: (title: string) => Promise<unknown>;
  /** Only the 作品集 offers it: the same page, opened in the 写作台. */
  readonly onOpenWriting?: () => void;
}

interface Loaded {
  readonly story: Story;
  readonly profile: StoryProfileDto;
}

const MAX_MINUTES = 100_000;
const MAX_EPISODES = 10_000;

function integerBetween(max: number, unit: string): (value: string) => string | null {
  return (value) => {
    if (value.trim() === '') return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
      return `请填写 1 到 ${max} 之间的整数（${unit}）。`;
    }
    return null;
  };
}

/** Empty text clears the field (null); anything else is sent trimmed. */
const textOrNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());
const integerOrNull = (value: string): number | null =>
  value.trim() === '' ? null : Number(value);

function TitleField({
  title,
  readOnly,
  onRename,
}: {
  readonly title: string;
  readonly readOnly: boolean;
  readonly onRename: (next: string) => Promise<unknown>;
}): React.ReactElement {
  const { toast } = useFeedback();
  const [value, setValue] = useState(title);
  useEffect(() => setValue(title), [title]);

  const commit = (): void => {
    const next = value.trim();
    if (!next) {
      setValue(title);
      toast('名称不能为空，已恢复为原名称');
      return;
    }
    if (next === title) {
      setValue(next);
      return;
    }
    onRename(next).catch((error: unknown) => {
      setValue(title);
      toast(error instanceof Error ? error.message : describeIpcError(error));
    });
  };

  return (
    <div className="field">
      <label htmlFor="wf-title">作品名（中文）</label>
      <input
        className="input"
        id="wf-title"
        data-bind="story|title"
        value={value}
        placeholder="作品标题"
        maxLength={200}
        readOnly={readOnly}
        title={readOnly ? '当前项目以只读方式打开，无法保存修改。' : undefined}
        aria-invalid={value.trim() === '' ? true : undefined}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            event.preventDefault();
            setValue(title);
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

function PosterBox({
  projectId,
  storyId,
}: {
  readonly projectId: string;
  readonly storyId: string;
}): React.ReactElement {
  const poster = useWorkPoster(projectId, storyId);
  return (
    <div className="poster-wrap">
      <button
        type="button"
        className={`poster${poster.url !== null ? ' has-image' : ''}`}
        data-od-id="work-poster"
        disabled={poster.busy}
        aria-label={poster.url !== null ? '更换作品海报' : '上传作品海报'}
        title={poster.url !== null ? '点击更换海报' : '点击选择一张图片作为作品海报'}
        onClick={() => void poster.choose()}
      >
        {poster.url !== null ? (
          <img src={poster.url} alt="作品海报" />
        ) : (
          <>
            <Icon name="upload" size={26} />
            <span>海报</span>
            <span style={{ fontSize: 12 }}>
              {poster.busy ? '正在导入…' : poster.loading ? '读取中…' : '尚未提供，点击上传'}
            </span>
          </>
        )}
      </button>
      {poster.problem !== null && (
        <div
          className="pstate bad"
          role="alert"
          data-od-id="work-poster-problem"
          style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 8 }}
        >
          {poster.problem}
        </div>
      )}
    </div>
  );
}

function IntroForm({
  props,
  data,
  title,
  rename,
}: {
  readonly props: WorkIntroProps;
  readonly data: Loaded;
  readonly title: string;
  readonly rename: (next: string) => Promise<unknown>;
}): React.ReactElement {
  const { host, projectId, storyId, readOnly, trackSave, onOpenWriting } = props;
  const api = window.hairuiboAPI;
  /** One write, tracked on the host's indicator, then announced to the other entrance. */
  const save = <T,>(write: Promise<T>): Promise<T> =>
    trackSave(write).then((value) => {
      emitIntroChanged({ kind: 'fields', projectId, storyId, source: host });
      return value;
    });

  const story = (column: 'genre' | 'tone' | 'synopsis') => (value: string) =>
    save(api.updateStory({ projectId, storyId, [column]: textOrNull(value) }));
  const profile =
    (key: 'theme' | 'coreConflict' | 'targetAudience') =>
    (value: string): Promise<unknown> =>
      save(api.setStoryProfile({ projectId, storyId, [key]: textOrNull(value) }));
  const profileNumber =
    (key: 'targetDurationMinutes' | 'targetEpisodeCount') =>
    (value: string): Promise<unknown> =>
      save(api.setStoryProfile({ projectId, storyId, [key]: integerOrNull(value) }));

  const genre = useAutosaveText(data.story.genre ?? '', story('genre'));
  const tone = useAutosaveText(data.story.tone ?? '', story('tone'));
  const synopsis = useAutosaveText(data.story.synopsis ?? '', story('synopsis'));
  const theme = useAutosaveText(data.profile.theme ?? '', profile('theme'));
  const conflict = useAutosaveText(data.profile.coreConflict ?? '', profile('coreConflict'));
  const minutes = useAutosaveText(
    data.profile.targetDurationMinutes?.toString() ?? '',
    profileNumber('targetDurationMinutes'),
  );
  const episodes = useAutosaveText(
    data.profile.targetEpisodeCount?.toString() ?? '',
    profileNumber('targetEpisodeCount'),
  );
  const audience = useAutosaveText(data.profile.targetAudience ?? '', profile('targetAudience'));
  const field = { readOnly };

  return (
    <div className="col work-intro-col" data-od-id="work-intro">
      <div className="intro">
        <PosterBox projectId={projectId} storyId={storyId} />
        <div className="intro-main">
          <div className="grid2 intro-fields">
            <div className={`intro-row-head span2${props.category === 'MOVIE' ? ' is-movie' : ''}`}>
              <TitleField title={title} readOnly={readOnly} onRename={rename} />
              {props.category !== 'MOVIE' && (
                <AutosaveField
                  {...field}
                  name="episodes"
                  label="目标集数"
                  text={episodes}
                  kind="number"
                  validate={integerBetween(MAX_EPISODES, '集')}
                />
              )}
              <AutosaveField
                {...field}
                name="minutes"
                label="总时长（分钟）"
                text={minutes}
                kind="number"
                validate={integerBetween(MAX_MINUTES, '分钟')}
              />
            </div>
            <AutosaveField
              {...field}
              name="genre"
              label="类型 / 题材"
              text={genre}
              kind="textarea"
              rows={1}
              autoResize
            />
            <AutosaveField
              {...field}
              name="audience"
              label="目标观众"
              text={audience}
              kind="textarea"
              rows={1}
              autoResize
            />
            <AutosaveField
              {...field}
              name="tone"
              label="基调"
              text={tone}
              kind="textarea"
              rows={2}
              autoResize
              span2
            />
            <AutosaveField
              {...field}
              name="theme"
              label="主题"
              text={theme}
              kind="textarea"
              rows={2}
              autoResize
              span2
            />
            <AutosaveField
              {...field}
              name="conflict"
              label="核心冲突"
              text={conflict}
              kind="textarea"
              rows={2}
              autoResize
              span2
            />
          </div>
          {onOpenWriting !== undefined && (
            <div className="intro-jump">
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="open-in-writing"
                onClick={onOpenWriting}
              >
                在写作台修改
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="sect-head">
        <h2 className="h-sect">完整简介</h2>
      </div>
      <AutosaveField
        {...field}
        name="synopsis"
        label="故事梗概"
        text={synopsis}
        kind="textarea"
        rows={6}
        autoResize
        span2
      />
    </div>
  );
}

export function WorkIntroPage(props: WorkIntroProps): React.ReactElement {
  const { host, projectId, storyId, renameWork } = props;
  const [data, setData] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  // bumps when the other entrance (or the 角色库) changed this work: the page then reads it again
  const [version, setVersion] = useState(0);
  const loadedScope = useRef<string | null>(null);

  useEffect(() => {
    const again = (storyOfChange: string | undefined, source: unknown): void => {
      if (source !== host && (storyOfChange === undefined || storyOfChange === storyId)) {
        setVersion((value) => value + 1);
      }
    };
    const stopFields = onIntroChanged((change) => {
      if (change.kind === 'fields' && change.projectId === projectId)
        again(change.storyId, change.source);
    });
    // a rename from the other entrance, or from the bound 角色库合集, is announced as a work change
    const stopWork = onStructureChanged((change) => {
      if (change.scope === 'work' && change.projectId === projectId)
        again(change.storyId, change.source);
    });
    return () => {
      stopFields();
      stopWork();
    };
  }, [host, projectId, storyId]);

  useEffect(() => {
    let alive = true;
    const scopeKey = `${projectId}:${storyId}`;
    // Clear previous work's data when switching works/projects, but preserve form across same-work live reloads
    // so unmount autosave never overwrites incoming external edits.
    if (loadedScope.current !== scopeKey) {
      setData(null);
      loadedScope.current = scopeKey;
    }
    setProblem(null);
    const api = window.hairuiboAPI;
    Promise.all([api.getStory({ projectId, storyId }), api.getStoryProfile({ projectId, storyId })])
      .then(([response, profile]) => {
        if (!alive) return;
        const story = storyFromResponse(response);
        setData({ story, profile });
        setTitle(story.title);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    return () => {
      alive = false;
    };
  }, [projectId, storyId, version]);

  if (problem !== null) {
    return (
      <div className="col">
        <div className="pstate bad" role="alert">
          <b>无法读取作品简介</b>
          {problem}
        </div>
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="col">
        <p className="lead">正在读取作品简介…</p>
      </div>
    );
  }
  return (
    <IntroForm
      key={storyId}
      props={props}
      data={data}
      title={title}
      rename={async (next) => {
        await renameWork(next);
        setTitle(next);
      }}
    />
  );
}

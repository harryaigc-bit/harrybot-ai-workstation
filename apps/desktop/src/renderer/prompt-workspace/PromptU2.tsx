/** U2 of the 提示词: the creative platforms. 电影台 and 短剧台 are independent; the other two are coming soon. */
import { Icon } from '../shell/Icon';
import { PLATFORMS } from './prompt-model';
import type { PromptPlatform } from './prompt-model';
import { usePrompt } from './PromptProvider';

const ROWS: readonly {
  readonly id: PromptPlatform;
  readonly icon: 'film' | 'video';
  readonly odId: string;
}[] = [
  { id: 'MOVIE', icon: 'film', odId: 'platform-film' },
  { id: 'SHORT_DRAMA', icon: 'video', odId: 'platform-drama' },
];

export function PromptU2(): React.ReactElement {
  const { platform, switchPlatform, state, taskQueue } = usePrompt();
  const ready = state.draft !== null && !state.busy && !taskQueue.state.running;
  return (
    <>
      <div className="u2-head">
        <div className="u2-title">提示词</div>
      </div>
      <div className="u2-scroll" aria-label="创作平台">
        <div className="u2-label">创作平台</div>
        {ROWS.map((row) => (
          <button
            key={row.id}
            type="button"
            className="nav-row"
            data-od-id={row.odId}
            aria-selected={platform === row.id}
            disabled={!ready}
            onClick={() => switchPlatform(row.id)}
          >
            <Icon name={row.icon} size={16} />
            <span className="grow">{PLATFORMS[row.id].label}</span>
          </button>
        ))}
        <div className="nav-row soon" aria-disabled="true" data-od-id="platform-short">
          <Icon name="play" size={16} />
          <span className="grow">短视频</span>
          <span className="tag">即将上线</span>
        </div>
        <div className="nav-row soon" aria-disabled="true" data-od-id="platform-ad">
          <Icon name="star" size={16} />
          <span className="grow">创意广告</span>
          <span className="tag">即将上线</span>
        </div>
      </div>
      <div className="u2-foot">电影台与短剧台数据相互独立。</div>
    </>
  );
}

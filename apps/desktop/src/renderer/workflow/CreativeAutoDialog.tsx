import { useState } from 'react';
import type { AgentStatus } from '../../shared/agent';
import {
  CREATIVE_AUTO_DRIVERS, type CreativeAutoDriver, type CreativeRunBrief,
} from '../../shared/gemini-creative-run';
import { Dialog } from '../shell/Dialog';

export const creativeDriverLabels: Record<CreativeAutoDriver, string> = {
  assistant_api: '助手 API', antigravity: 'Antigravity CLI', codex: 'Codex CLI',
};

export function creativeDriverOptions(status: AgentStatus | null) {
  const api = status?.assistantApi;
  const local = api && /^https?:\/\/(?:127\.0\.0\.1|\[::1\]|localhost)(?::\d+)?(?:\/|$)/iu.test(api.baseUrl);
  const apiReady = Boolean(api?.model && (api.configured || local));
  return CREATIVE_AUTO_DRIVERS.map((driver) => ({
    driver,
    ready: driver === 'assistant_api' ? apiReady : Boolean(status?.cli?.[driver]?.installed),
    detail: driver === 'assistant_api'
      ? apiReady ? api!.model : '未配置'
      : status?.cli?.[driver]?.installed ? '已检测 · 使用本机 CLI 登录账号' : '未检测到',
  }));
}

export function CreativeAutoDialog({ options, jobTitle, onSave, onClose }: {
  options: ReturnType<typeof creativeDriverOptions>;
  jobTitle?: string;
  onSave(driver: CreativeAutoDriver, brief: CreativeRunBrief): Promise<unknown>;
  onClose(): void;
}): React.ReactElement {
  const [chosen, setChosen] = useState<CreativeAutoDriver>();
  const driver = chosen ?? options.find(({ ready }) => ready)?.driver;
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<CreativeRunBrief['platform']>('MOVIE');
  const [requirements, setRequirements] = useState('');
  const [characters, setCharacters] = useState('4');
  const [scenes, setScenes] = useState('12');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const allowed = options.some((option) => option.driver === driver && option.ready);

  async function save(): Promise<void> {
    if (working || !driver || !allowed) return;
    setWorking(true);
    setError('');
    try {
      await onSave(driver, {
        title: title.trim(), platform, requirements: requirements.trim(),
        characterCount: Number(characters), sceneCount: Number(scenes),
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '暂时无法启动全自动创作。');
    } finally {
      setWorking(false);
    }
  }

  return <Dialog title={jobTitle ? '改由工作站全自动续跑' : '新建全自动创作'} onClose={onClose} busy={working}
    dataOdId="wf-creative-auto-dialog" footer={<>
      <button type="button" className="btn btn-secondary" disabled={working} onClick={onClose}>取消</button>
      <button type="submit" form="wf-creative-auto-form" className="btn btn-primary"
        disabled={!allowed || working}>{jobTitle ? '开始续跑' : '开始创作'}</button>
    </>}>
    <form id="wf-creative-auto-form" className="wf-mcp-auto-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {jobTitle && <p>继续《{jobTitle}》的当前步骤。</p>}
      <label>驱动引擎 <select required value={driver ?? ''} disabled={working}
        onChange={(event) => setChosen(event.target.value as CreativeAutoDriver)}>
        {!allowed && <option value="" disabled>请选择已就绪的引擎</option>}
        {options.map((option) => <option key={option.driver} value={option.driver} disabled={!option.ready}>
          {creativeDriverLabels[option.driver]} · {option.detail}
        </option>)}
      </select></label>
      {!jobTitle && <>
        <label>作品标题 <input required value={title} maxLength={180} disabled={working}
          onChange={(event) => setTitle(event.target.value)} /></label>
        <label>创作赛道 <select value={platform} disabled={working}
          onChange={(event) => setPlatform(event.target.value as CreativeRunBrief['platform'])}>
          <option value="MOVIE">电影台</option><option value="SHORT_DRAMA">抖音短剧台</option>
        </select></label>
        <div className="wf-mcp-auto-counts">
          <label>计划角色数 <input type="number" required min={0} max={150} value={characters} disabled={working}
            onChange={(event) => setCharacters(event.target.value)} /></label>
          <label>计划场次数 <input type="number" required min={1} max={1000} value={scenes} disabled={working}
            onChange={(event) => setScenes(event.target.value)} /></label>
        </div>
        <label>创作要求 <textarea required rows={5} maxLength={4000} value={requirements} disabled={working}
          onChange={(event) => setRequirements(event.target.value)} /></label>
      </>}
      {error && <p role="alert">{error}</p>}
    </form>
  </Dialog>;
}

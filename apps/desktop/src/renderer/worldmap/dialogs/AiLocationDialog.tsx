/** Launches the built-in AI assistant to recreate a complete 3D story location on the world map. */
import { useState } from 'react';
import { requestAssistantCompose } from '../../codex/assistant-compose';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import { SCALE_PRESETS } from '../editor/ops-create';
import type { AtmospherePreset } from '../editor/types';
import { Note } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';

const QUICK_PRESETS = [
  {
    id: 'old-street',
    label: '传统老街与院落',
    sizeId: 'street' as const,
    atmosphere: 'dusk' as AtmospherePreset,
    locationName: '栖霞里老街与19号院',
    brief:
      '复刻一条青石板老街与相邻四合院落：街口设牌坊大门与路灯，院落周边为灰砖院墙、正房与厢房，室内细分客厅、书房与卧房并摆好桌椅、床榻与木柜；街边种植槐树/松柏并点缀一口古井。',
  },
  {
    id: 'riverside-town',
    label: '江畔古镇与石桥',
    sizeId: 'town' as const,
    atmosphere: 'day' as AtmospherePreset,
    locationName: '临水古镇街区',
    brief:
      '复刻依水而建的江南街镇：一条弯曲河流穿镇而过，沿岸布置石板广场、临街双层排屋、八角凉亭与垂柳/花树林带，并用道路串联两岸主要节点。',
  },
  {
    id: 'modern-block',
    label: '现代公寓街区',
    sizeId: 'street' as const,
    atmosphere: 'night' as AtmospherePreset,
    locationName: '夜色公寓与十字路口',
    brief:
      '复刻城市夜色街区：柏油十字街道与街角路灯照明、临街公寓楼与商业高楼、路旁停靠车辆与行道树，其中主角所住楼栋生成内部房间与家具布局。',
  },
];

export function AiLocationDialog(): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const [locationName, setLocationName] = useState(
    w.editor ? `${w.editor.info.name}` : '故事主要场景地址',
  );
  const [scaleId, setScaleId] = useState<'courtyard' | 'street' | 'town'>('street');
  const [atmosphere, setAtmosphere] = useState<AtmospherePreset>('day');
  const [mode, setMode] = useState<'current' | 'new'>(w.editor ? 'current' : 'new');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const scale = SCALE_PRESETS.find((s) => s.id === scaleId) ?? SCALE_PRESETS[1]!;

  const submit = (): void => {
    if (!w.projectId) {
      setError('当前没有打开项目，无法启动 AI 助手。');
      return;
    }
    const cleanName = locationName.trim() || '故事场景地图';
    const cleanDesc = description.trim();
    const atmLabel = atmosphere === 'day' ? '晴朗白昼' : atmosphere === 'dusk' ? '黄昏暖光' : '夜景灯火';
    const ed = w.editor;
    const contextNote =
      mode === 'current' && ed
        ? `请先调用 mapEditor.getContext 读取当前地图（worldMapId="${ed.info.worldMapId}"，workId="${ed.info.workId}"），如果已有旧对象可用 clearExisting:true 重新布置；然后用 mapEditor.buildLocation 构建完整地址并用 mapEditor.save 保存。`
        : `请先读取当前作品信息获取 workId（${w.workId ? `当前 workId="${w.workId}"` : ''}），调用 mapEditor.create 新建一张边长 ${scale.sizeMeters} 米、分辨率 ${scale.resolution}、基准高程 10 米的地图「${cleanName}」，再用 mapEditor.buildLocation 一次性建成完整场景并用 mapEditor.save 保存。`;

    const prompt = [
      `请帮我在 3D 世界地图中完整搭建/复刻故事场景地址「${cleanName}」。`,
      `尺度预设：${scale.label}（${scale.sizeMeters}m × ${scale.sizeMeters}m，格点 ${scale.resolution}）；光照氛围：${atmLabel}（atmosphere="${atmosphere}"）。`,
      cleanDesc
        ? `场景布局与要素要求：${cleanDesc}`
        : '请先阅读当前作品的剧本大纲、分场内容和世界观/场景资料，自动梳理该地点周边的道路、水系、建筑群、院墙大门、路灯/植被与主角核心建筑的室内房间家具，还原一个可直接漫游拍摄的完整立体地址。',
      contextNote,
      '完成后请简述搭建了哪些建筑、道路水系、室内空间与景观，并确认已保存。',
    ].join('\n');

    requestAssistantCompose({
      projectId: w.projectId,
      text: prompt,
      autoSend: true,
    });
    toast('已向 AI 创作助手下发 3D 场景复刻任务');
    w.showDialog(null);
  };

  return (
    <Dialog
      title="AI 复刻故事场景"
      lead="描述剧本里的地点（老街、四合院、小镇、学校或夜晚街道），助手会结合当前作品剧本与场景库自动生成完整 3D 地址。"
      onClose={() => w.showDialog(null)}
      dataOdId="worldmap-ai-location"
      boxClass="wm-d lg"
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            data-wm-ctl="AI-LOC-CANCEL"
            onClick={() => w.showDialog(null)}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-wm-ctl="AI-LOC-SUBMIT"
            disabled={w.readOnly}
            onClick={submit}
          >
            让助手生成并打开
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="wm-ai-name">地点 / 场景名称</label>
        <input
          id="wm-ai-name"
          className="input"
          value={locationName}
          maxLength={60}
          placeholder="例如：栖霞里老街与19号院"
          data-wm-ctl="AI-LOC-NAME"
          onChange={(e) => setLocationName(e.target.value)}
        />
      </div>

      <div className="field">
        <label>快速套用场景模板（可继续修改文字）</label>
        <div className="wm-preset-chips">
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="btn btn-secondary sm"
              onClick={() => {
                setLocationName(p.locationName);
                setScaleId(p.sizeId);
                setAtmosphere(p.atmosphere);
                setDescription(p.brief);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="wm-two">
        <div className="field">
          <label>场景尺度</label>
          <div className="seg" role="group" aria-label="场景尺度">
            {SCALE_PRESETS.filter((s) => s.id !== 'world').map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={scaleId === s.id}
                onClick={() => setScaleId(s.id as 'courtyard' | 'street' | 'town')}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="wm-hint">{scale.desc}</span>
        </div>
        <div className="field">
          <label>时段与光影氛围</label>
          <div className="seg" role="group" aria-label="时段光影">
            {(
              [
                ['day', '晴朗白昼'],
                ['dusk', '黄昏暖光'],
                ['night', '夜景灯光'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                aria-pressed={atmosphere === k}
                onClick={() => setAtmosphere(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="field">
        <label htmlFor="wm-ai-desc">你想复刻哪些空间与细节？（留空也会自动读取剧本场景资料）</label>
        <textarea
          id="wm-ai-desc"
          className="textarea"
          rows={4}
          value={description}
          placeholder="比如：南北向老石板路旁边有一座黑木大门的四合院，进门影壁后是正房客厅和东厢房，院角有古井和一棵老槐树；街道尽头连着小河与石桥……"
          data-wm-ctl="AI-LOC-DESC"
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="wm-choice">
        {w.editor && (
          <label>
            <input
              type="radio"
              name="ai-mode"
              checked={mode === 'current'}
              onChange={() => setMode('current')}
            />
            <span>
              <b>在当前地图「{w.editor.info.name}」中布置</b>（保留或重建地形与建筑布局）
            </span>
          </label>
        )}
        <label>
          <input
            type="radio"
            name="ai-mode"
            checked={mode === 'new'}
            onChange={() => setMode('new')}
          />
          <span>
            <b>新建一张 {scale.sizeMeters}m 场景地图再生成</b>（不影响现有地图）
          </span>
        </label>
      </div>

      <Note>
        发送后会自动打开右侧 AI 助手并开始搭建整套道路、水系、建筑群、院墙大门、室内隔间家具及光影。生成结果每一步都支持撤销。
      </Note>

      {error && (
        <div className="wm-hint err" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}

import { characterStateScope } from './character-state-scope';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PortfolioAssetCategoryKind,
  PortfolioAssetMeta,
  WorkEntryLibraryDto,
} from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { ASSET_SLOTS } from './asset-slots';
import type { AssetSlot } from './asset-slots';
import { AssetMedia, readMedia } from './AssetMedia';
import { emitCharacterAssetsChanged } from './asset-events';
import { stateFrom } from './character-shapes';
import { RelatedAssetsManageDialog } from './RelatedAssetsManageDialog';
import { VoiceDesignDialog } from './VoiceDesignDialog';
import type {
  CharacterVoiceIdentity,
  VoiceAgeGroup,
  VoiceLockCharacterSeedResult,
} from '../../shared/agent';
import {
  useWorkRelatedAssetMatches,
  type MatchedRelatedAsset,
  type RelatedMatchCharacterContext,
  type WorkLibrarySelectableEntry,
} from './related-asset-matcher';
import type {
  DuplicateChoice,
  DuplicateQuestion,
  SlotAsset,
  StateAssetsApi,
} from './use-state-assets';
interface RelatedCard {
  readonly id: string;
  readonly role: string;
  readonly referenceId: string | null;
  readonly label?: string;
  readonly notes?: string;
  readonly workEntryId?: string;
  readonly libraryKey?: WorkEntryLibraryDto;
}
const ROLE_ALIASES: Readonly<Record<string, string>> = {
  clothing: 'OUTFIT_DETAIL',
  outfit: 'OUTFIT_DETAIL',
  item: 'PROP',
  prop: 'PROP',
  scene: 'BACKGROUND',
  background: 'BACKGROUND',
  accessory: 'ACCESSORY',
  voiceprint: 'VOICEPRINT',
  voice: 'VOICE_SAMPLE',
  sound: 'VOICE_SAMPLE',
};
function normalizeRole(role: string): string {
  return ROLE_ALIASES[role.trim().toLowerCase()] ?? role;
}
const IMAGE_TYPES: readonly AssetSlot[] = [
  { label: '服装', role: 'OUTFIT_DETAIL', icon: 'image' },
  { label: '物品', role: 'PROP', icon: 'cube' },
  { label: '场景', role: 'BACKGROUND', icon: 'scene' },
  { label: '饰品', role: 'ACCESSORY', icon: 'image' },
  { label: '声纹图', role: 'VOICEPRINT', icon: 'audio' },
  { label: '语音样本', role: 'VOICE_SAMPLE', icon: 'audio' },
  { label: '图片', role: 'OTHER', icon: 'image' },
];
const DEFAULT_CARDS: readonly RelatedCard[] = [
  { id: 'clothing', role: 'OUTFIT_DETAIL', referenceId: null },
  { id: 'item', role: 'PROP', referenceId: null },
];
const saves = new Map<string, Promise<void>>();
function serializeSave(key: string, write: () => Promise<void>): Promise<void> {
  const next = (saves.get(key) ?? Promise.resolve()).catch(() => undefined).then(write);
  saves.set(key, next);
  return next.finally(() => {
    if (saves.get(key) === next) saves.delete(key);
  });
}
function readVoiceIdentityFromMetadata(raw: string | null): CharacterVoiceIdentity | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { readonly voiceIdentity?: unknown };
    const candidate = parsed?.voiceIdentity;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
    const obj = candidate as Record<string, unknown>;
    if (typeof obj['provider'] !== 'string' || typeof obj['seedAudioAssetId'] !== 'string') return null;
    return candidate as CharacterVoiceIdentity;
  } catch {
    return null;
  }
}
function readVoiceProfileHint(
  raw: Readonly<Record<string, string>> | string | null | undefined,
): {
  readonly prompt: string;
  readonly gender?: 'male' | 'female';
  readonly ageGroup?: VoiceAgeGroup;
  readonly sampleLine?: string;
} {
  if (!raw) return { prompt: '' };
  try {
    const parsed: Record<string, unknown> =
      typeof raw === 'string'
        ? (JSON.parse(raw) as Record<string, unknown>)
        : (raw as Record<string, unknown>);
    const rawGender = typeof parsed['gender'] === 'string' ? parsed['gender'].trim() : '';
    const gender: 'male' | 'female' | undefined = /女|female/i.test(rawGender)
      ? 'female'
      : /男|male/i.test(rawGender)
        ? 'male'
        : undefined;
    const timbre = typeof parsed['voiceTimbre'] === 'string' ? parsed['voiceTimbre'].trim() : '';
    const personality = typeof parsed['personality'] === 'string' ? parsed['personality'].trim() : '';
    const age = typeof parsed['age'] === 'string' ? parsed['age'].trim() : '';
    const catchphrase = typeof parsed['catchphrase'] === 'string' ? parsed['catchphrase'].trim() : '';
    const speechStyle = typeof parsed['speechStyle'] === 'string' ? parsed['speechStyle'].trim() : '';
    let ageGroup: VoiceAgeGroup | undefined;
    const ageNum = /(\d{1,3})/.exec(age)?.[1];
    if (ageNum) {
      const n = Number(ageNum);
      if (n <= 11) ageGroup = 'child';
      else if (n <= 18) ageGroup = 'teen';
      else if (n <= 34) ageGroup = 'young';
      else if (n <= 54) ageGroup = 'middle';
      else ageGroup = 'elder';
    } else if (/幼|童|娃/.test(age)) ageGroup = 'child';
    else if (/少|高中|初中/.test(age)) ageGroup = 'teen';
    else if (/老|爷爷|奶奶|暮/.test(age)) ageGroup = 'elder';
    else if (/中|大叔|妇/.test(age)) ageGroup = 'middle';
    const parts = [timbre, age, personality, speechStyle].filter(Boolean);
    return {
      prompt: parts.join('，'),
      ...(gender ? { gender } : {}),
      ...(ageGroup ? { ageGroup } : {}),
      ...(catchphrase ? { sampleLine: catchphrase } : {}),
    };
  } catch {
    return { prompt: '' };
  }
}
function metadataFrom(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('角色资产卡片设置无法读取。');
  }
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value))
    throw new Error('角色资产卡片设置无法读取。');
  return value as Record<string, unknown>;
}
function savedCards(metadata: Record<string, unknown>): readonly RelatedCard[] {
  const value = metadata['relatedAssetCards'];
  if (value === undefined) return DEFAULT_CARDS;
  if (!Array.isArray(value)) throw new Error('角色资产卡片设置无法读取。');
  const ids = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('角色资产卡片设置无法读取。');
    const card = entry as Record<string, unknown>;
    const id = card['id'];
    const role = card['role'];
    const referenceId = card['referenceId'];
    if (
      typeof id !== 'string' ||
      !id ||
      ids.has(id) ||
      typeof role !== 'string' ||
      !role ||
      (referenceId !== null && typeof referenceId !== 'string')
    )
      throw new Error('角色资产卡片设置无法读取。');
    const rawLabel = card['label'];
    const rawNotes = card['notes'];
    const rawWorkEntryId = card['workEntryId'];
    const rawLibraryKey = card['libraryKey'];
    const label = typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim() : undefined;
    const notes = typeof rawNotes === 'string' && rawNotes.trim() ? rawNotes.trim() : undefined;
    const workEntryId =
      typeof rawWorkEntryId === 'string' && rawWorkEntryId.trim()
        ? rawWorkEntryId.trim()
        : undefined;
    const libraryKey =
      typeof rawLibraryKey === 'string' && rawLibraryKey.trim()
        ? (rawLibraryKey.trim() as WorkEntryLibraryDto)
        : undefined;
    ids.add(id);
    return {
      id,
      role: normalizeRole(role),
      referenceId,
      ...(label ? { label } : {}),
      ...(notes ? { notes } : {}),
      ...(workEntryId ? { workEntryId } : {}),
      ...(libraryKey ? { libraryKey } : {}),
    };
  });
}
function reconcileCards(
  saved: readonly RelatedCard[],
  assets: readonly SlotAsset[],
): RelatedCard[] {
  const cards = saved.map((card) => ({
    ...card,
    referenceId: assets.some((asset) => asset.referenceId === card.referenceId)
      ? card.referenceId
      : null,
  }));
  for (const asset of assets) {
    if (cards.some((card) => card.referenceId === asset.referenceId)) continue;
    const empty = cards.findIndex((card) => card.referenceId === null && card.role === asset.role);
    const emptyCard = cards[empty];
    if (emptyCard) cards[empty] = { ...emptyCard, referenceId: asset.referenceId };
    else
      cards.push({
        id: `reference:${asset.referenceId}`,
        role: asset.role,
        referenceId: asset.referenceId,
      });
  }
  return cards;
}
type CharacterPickerTab = 'ALL' | PortfolioAssetCategoryKind;
const PICKER_CATEGORY_TABS: readonly { readonly id: CharacterPickerTab; readonly label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'COSTUME', label: '服装' },
  { id: 'PROP', label: '道具' },
  { id: 'SCENE', label: '场景' },
  { id: 'CHARACTER', label: '角色' },
  { id: 'OTHER', label: '项目素材' },
];
const PICKER_KIND_LABELS: Readonly<Record<PortfolioAssetCategoryKind, string>> = {
  CHARACTER: '角色',
  SCENE: '场景',
  PROP: '道具',
  COSTUME: '服装',
  OTHER: '素材',
};
interface PickerAssetOption {
  readonly assetId: string;
  readonly name: string;
  readonly versionId: string | null;
  readonly mimeType: string | null;
  readonly kind: PortfolioAssetCategoryKind;
  readonly ownerName?: string;
  readonly stateName?: string;
  readonly entryId?: string;
}
function RelatedAssetPickerDialog({
  projectId,
  cardRole,
  slotLabel,
  readOnly = false,
  onPick,
  onImportExternal,
  onClose,
}: {
  readonly projectId: string;
  readonly cardRole: string;
  readonly slotLabel: string;
  readonly readOnly?: boolean;
  readonly onPick: (assetId: string) => Promise<void>;
  readonly onImportExternal: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [options, setOptions] = useState<readonly PickerAssetOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [tab, setTab] = useState<CharacterPickerTab>('ALL');
  const [search, setSearch] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const isAudioCard = cardRole === 'VOICE_SAMPLE';
  useEffect(() => {
    let alive = true;
    const api = window.hairuiboAPI;
    if (typeof api?.listAssets !== 'function') {
      setOptions([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const assetType = isAudioCard ? 'AUDIO' : 'IMAGE';
    void (async () => {
      try {
        const [listed, portfolioView] = await Promise.all([
          api.listAssets({
            projectId,
            filter: { type: assetType, lifecycleState: 'ACTIVE' },
            limit: 120,
          }),
          !isAudioCard && typeof api.portfolio?.LOAD === 'function'
            ? (async () => {
                try {
                  const ctx = await api.getCurrentProjectContext?.();
                  return await api.portfolio.LOAD({
                    projectId,
                    sessionId: ctx?.sessionId ?? '',
                    requestId: crypto.randomUUID(),
                    revision: 0,
                  });
                } catch {
                  return null;
                }
              })()
            : Promise.resolve(null),
        ]);
        const metaMap: Readonly<Record<string, PortfolioAssetMeta>> =
          portfolioView?.sources.assetMeta ?? {};
        const details = await Promise.all(
          listed.assets.map(async (item): Promise<PickerAssetOption | null> => {
            const meta = metaMap[item.assetId];
            try {
              const full = await api.getAsset({ projectId, assetId: item.assetId });
              if (full.deletedAt !== null) return null;
              return {
                assetId: full.assetId,
                name: full.name,
                versionId: full.currentVersionId,
                mimeType: full.mimeType,
                kind: meta?.kind ?? 'OTHER',
                ...(meta?.ownerName ? { ownerName: meta.ownerName } : {}),
                ...(meta?.stateName ? { stateName: meta.stateName } : {}),
                ...(meta?.entryId ? { entryId: meta.entryId } : {}),
              };
            } catch {
              return {
                assetId: item.assetId,
                name: item.name,
                versionId: null,
                mimeType: assetType === 'AUDIO' ? 'audio/wav' : 'image/png',
                kind: meta?.kind ?? 'OTHER',
                ...(meta?.ownerName ? { ownerName: meta.ownerName } : {}),
                ...(meta?.stateName ? { stateName: meta.stateName } : {}),
                ...(meta?.entryId ? { entryId: meta.entryId } : {}),
              };
            }
          }),
        );
        if (!alive) return;
        setOptions(details.filter((item): item is PickerAssetOption => item !== null));
        setErr(null);
      } catch (reason: unknown) {
        if (alive) setErr(describeIpcError(reason));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId, isAudioCard]);
  const tabCounts = useMemo(() => {
    const counts: Record<CharacterPickerTab, number> = {
      ALL: options.length,
      CHARACTER: 0,
      SCENE: 0,
      PROP: 0,
      COSTUME: 0,
      OTHER: 0,
    };
    for (const opt of options) {
      counts[opt.kind] += 1;
    }
    return counts;
  }, [options]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((opt) => {
      if (!isAudioCard && tab !== 'ALL' && opt.kind !== tab) return false;
      if (!q) return true;
      return [opt.name, opt.ownerName, opt.stateName]
        .filter(Boolean)
        .some((text) => text!.toLowerCase().includes(q));
    });
  }, [options, isAudioCard, tab, search]);
  return (
    <Dialog
      title={`选择或导入${slotLabel}${isAudioCard ? '音频' : '图片'}`}
      lead="可直接从当前项目素材库挑选，或导入电脑中的外部图片文件。"
      wide
      dismissible
      busy={picking}
      dataOdId="character-related-asset-picker"
      onClose={onClose}
      footer={
        <div className="character-picker-foot">
          {!readOnly && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={picking}
              onClick={() => {
                onClose();
                onImportExternal();
              }}
            >
              <Icon name="upload" size={14} />
              导入外部文件
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
        </div>
      }
    >
      {!isAudioCard && (
        <div className="character-picker-tabs" role="tablist" aria-label="素材分类">
          {PICKER_CATEGORY_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`character-picker-tab${tab === item.id ? ' active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              <span>{tabCounts[item.id]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="character-picker-toolbar">
        <input
          className="input"
          placeholder={`搜索${isAudioCard ? '音频' : '素材、道具、服装或状态'}名称…`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {!readOnly && (
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="character-picker-import-external"
            disabled={picking}
            onClick={() => {
              onClose();
              onImportExternal();
            }}
          >
            <Icon name="upload" size={14} />
            导入外部文件
          </button>
        )}
      </div>
      {err && (
        <div className="pstate bad" role="alert">
          {err}
        </div>
      )}
      {loading ? (
        <p className="lead">正在加载项目素材…</p>
      ) : filtered.length === 0 ? (
        <div className="character-picker-empty">
          <p className="lead">未找到匹配的{isAudioCard ? '音频' : '图片'}素材。</p>
          {!readOnly && (
            <button
              type="button"
              className="btn btn-primary sm"
              onClick={() => {
                onClose();
                onImportExternal();
              }}
            >
              <Icon name="upload" size={14} />
              从外部导入{isAudioCard ? '音频' : '图片'}
            </button>
          )}
        </div>
      ) : (
        <div className="character-picker-grid">
          {filtered.map((opt) => (
            <button
              key={opt.assetId}
              type="button"
              className="character-picker-item"
              disabled={picking}
              onClick={() => {
                setPicking(true);
                void onPick(opt.assetId)
                  .then(() => onClose())
                  .finally(() => setPicking(false));
              }}
            >
              <div className="character-picker-thumb">
                <AssetMedia
                  projectId={projectId}
                  asset={{
                    assetId: opt.assetId,
                    versionId: opt.versionId,
                    mimeType: opt.mimeType,
                  }}
                  label={opt.name}
                />
              </div>
              <span title={opt.name}>{opt.ownerName || opt.name}</span>
              {!isAudioCard && (opt.kind !== 'OTHER' || opt.stateName) && (
                <div className="character-picker-badges">
                  <span className="tag">{PICKER_KIND_LABELS[opt.kind]}</span>
                  {opt.stateName && <span className="tag">{opt.stateName}</span>}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
export function RelatedAssetCards({
  projectId,
  characterId,
  characterContext,
  stateId,
  workId,
  assets,
  items,
  sheetAsset = null,
  viewAssets,
  voiceSampleAsset = null,
  readOnly,
  trackSave,
  preview: _preview,
  decideDuplicate,
}: {
  projectId: string;
  characterId?: string;
  characterContext?: RelatedMatchCharacterContext;
  stateId: string;
  workId?: string | null;
  assets: StateAssetsApi;
  items: readonly SlotAsset[];
  sheetAsset?: SlotAsset | null;
  viewAssets?: {
    readonly portrait?: SlotAsset | null;
    readonly fullBody?: SlotAsset | null;
  };
  voiceSampleAsset?: SlotAsset | null;
  readOnly: boolean;
  trackSave: <T>(write: Promise<T>) => Promise<T>;
  preview: (slot: AssetSlot, asset: SlotAsset) => void;
  decideDuplicate: (question: DuplicateQuestion) => Promise<DuplicateChoice | null>;
}): React.ReactElement {
  const { toast } = useFeedback();
  const [voiceIdentity, setVoiceIdentity] = useState<CharacterVoiceIdentity | null>(null);
  const [voiceProfileHint, setVoiceProfileHint] = useState<{
    readonly prompt: string;
    readonly gender?: 'male' | 'female';
    readonly ageGroup?: VoiceAgeGroup;
    readonly sampleLine?: string;
  }>({ prompt: '' });
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [voiceAudioUrl, setVoiceAudioUrl] = useState<string | null>(null);
  const [voiceAudioPlaying, setVoiceAudioPlaying] = useState(false);
  const [voiceAudioDurationSec, setVoiceAudioDurationSec] = useState<number | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const { data, error, setData } = useLoaded(async () => {
    const state = stateFrom(await window.hairuiboAPI.getCharacterState({ projectId, stateId }));
    setVoiceIdentity(readVoiceIdentityFromMetadata(state.metadata));
    setVoiceProfileHint(readVoiceProfileHint(state.profileFields));
    return savedCards(metadataFrom(state.metadata));
  }, `${projectId}:${stateId}:related-cards`);
  const cards = reconcileCards(data ?? DEFAULT_CARDS, items);
  const autoMatches = useWorkRelatedAssetMatches({
    projectId,
    workId,
    cards,
    boundItems: items,
    sheetAsset,
    viewAssets,
    characterContext,
  });
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const pending = useRef(false);
  const [remove, setRemove] = useState<RelatedCard | null>(null);
  const [detailCardId, setDetailCardId] = useState<string | null>(null);
  const [pickingCardId, setPickingCardId] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const disabled = readOnly || busy || !assets.loaded || data === null;
  const persist = (next: readonly RelatedCard[]): Promise<void> =>
    serializeSave(`${projectId}:${stateId}`, async () => {
      const api = window.hairuiboAPI;
      const latest = stateFrom(await api.getCharacterState({ projectId, stateId }));
      const metadata = metadataFrom(latest.metadata);
      const latestCards = savedCards(metadata);
      if (JSON.stringify(latestCards) !== JSON.stringify(data)) {
        setData(latestCards);
        throw new Error('卡片已更新，请重试。');
      }
      const saved = next.filter((card) => IMAGE_TYPES.some((type) => type.role === card.role));
      await trackSave(
        api.updateCharacterState({
          storyId: await characterStateScope(projectId, { stateId: stateId }),
          projectId,
          stateId,
          metadata: JSON.stringify({ ...metadata, relatedAssetCards: saved }),
        }),
      );
      setData(saved);
      emitCharacterAssetsChanged(projectId, stateId);
    });
  const run = async (action: () => Promise<void>): Promise<void> => {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const start = (action: () => Promise<void>): void => {
    void run(action).catch((failure) =>
      toast(failure instanceof Error ? failure.message : describeIpcError(failure)),
    );
  };
  const importImage = (card: RelatedCard): void =>
    start(async () => {
      const attached = await assets.attach(card.role, decideDuplicate, false);
      if (attached === false) return;
      if (cards.some((other) => other.id !== card.id && other.referenceId === attached.referenceId))
        throw new Error('该文件已在其他卡片中。');
      await persist(
        cards.map((item) =>
          item.id === card.id ? { ...item, referenceId: attached.referenceId } : item,
        ),
      );
      if (card.referenceId && card.referenceId !== attached.referenceId)
        await assets.detach(card.role, card.referenceId);
      if (card.role === 'VOICE_SAMPLE' && characterId && window.hairuiboAgent?.generateVoiceprint) {
        try {
          await window.hairuiboAgent.generateVoiceprint({
            projectId,
            characterId,
            stateId,
            ...(workId ? { workId } : {}),
            audioAssetId: attached.assetId,
          });
          const latestState = stateFrom(
            await window.hairuiboAPI.getCharacterState({ projectId, stateId }),
          );
          setData(savedCards(metadataFrom(latestState.metadata)));
          emitCharacterAssetsChanged(projectId, stateId);
          toast('已上传语音样本并自动更新声纹频谱图');
        } catch {
          // Audio is already attached cleanly; spectrogram sync is best-effort.
        }
      }
    });
  const bindExistingAsset = (
    card: RelatedCard,
    assetId: string,
    linkedEntry?: {
      readonly workEntryId?: string;
      readonly libraryKey?: WorkEntryLibraryDto;
    },
  ): Promise<void> =>
    run(async () => {
      const attached = await assets.assign(card.role, assetId, false);
      if (cards.some((other) => other.id !== card.id && other.referenceId === attached.referenceId))
        throw new Error('该资产已在其他卡片中。');
      await persist(
        cards.map((item) =>
          item.id === card.id
            ? {
                ...item,
                referenceId: attached.referenceId,
                ...(linkedEntry?.workEntryId ? { workEntryId: linkedEntry.workEntryId } : {}),
                ...(linkedEntry?.libraryKey ? { libraryKey: linkedEntry.libraryKey } : {}),
              }
            : item,
        ),
      );
      if (card.referenceId && card.referenceId !== attached.referenceId)
        await assets.detach(card.role, card.referenceId);
      if (card.role === 'VOICE_SAMPLE' && characterId && window.hairuiboAgent?.generateVoiceprint) {
        try {
          await window.hairuiboAgent.generateVoiceprint({
            projectId,
            characterId,
            stateId,
            ...(workId ? { workId } : {}),
            audioAssetId: attached.assetId,
          });
          const latestState = stateFrom(
            await window.hairuiboAPI.getCharacterState({ projectId, stateId }),
          );
          setData(savedCards(metadataFrom(latestState.metadata)));
          emitCharacterAssetsChanged(projectId, stateId);
          toast('已绑定语音样本并自动更新声纹频谱图');
          return;
        } catch {
          // Fall back to regular bound toast
        }
      }
      toast('已绑定到该角色卡片');
    });
  const removeCard = async (card: RelatedCard): Promise<void> => {
    await persist(cards.filter((item) => item.id !== card.id));
    if (card.referenceId) await assets.detach(card.role, card.referenceId);
  };
  const applyManagedRelatedAssets = async ({
    selectedEntries,
    removedEntryIds,
    allEntries,
  }: {
    readonly selectedEntries: readonly WorkLibrarySelectableEntry[];
    readonly removedEntryIds: readonly string[];
    readonly allEntries: readonly WorkLibrarySelectableEntry[];
  }): Promise<void> =>
    run(async () => {
      const removedSet = new Set(removedEntryIds);
      const entryById = new Map(allEntries.map((entry) => [entry.entryId, entry]));
      const refsToDetach: { readonly role: string; readonly referenceId: string }[] = [];
      let nextCards = cards.filter((card) => {
        const matchedEntryId =
          card.workEntryId ??
          (() => {
            if (!card.referenceId) return undefined;
            const held = items.find((item) => item.referenceId === card.referenceId);
            if (!held) return undefined;
            return allEntries.find(
              (entry) =>
                entry.coverAsset?.assetId === held.assetId ||
                entry.audioAsset?.assetId === held.assetId,
            )?.entryId;
          })();
        if (!matchedEntryId || !removedSet.has(matchedEntryId)) return true;
        if (card.referenceId) {
          refsToDetach.push({ role: card.role, referenceId: card.referenceId });
        }
        return false;
      });
      const assignedInBatch = new Map<string, string>();
      const bindAssetIfNeeded = async (role: string, assetId: string): Promise<string> => {
        const key = `${role}:${assetId}`;
        const batchHit = assignedInBatch.get(key);
        if (batchHit) return batchHit;
        const existingItem = items.find((item) => item.role === role && item.assetId === assetId);
        if (existingItem) {
          assignedInBatch.set(key, existingItem.referenceId);
          return existingItem.referenceId;
        }
        const attached = await assets.assign(role, assetId, false);
        assignedInBatch.set(key, attached.referenceId);
        return attached.referenceId;
      };
      const upsertManagedCard = (nextCard: RelatedCard): void => {
        const byId = nextCards.findIndex((item) => item.id === nextCard.id);
        if (byId >= 0) {
          nextCards = nextCards.map((item, idx) => (idx === byId ? nextCard : item));
          return;
        }
        if (nextCard.referenceId) {
          const byRef = nextCards.findIndex((item) => item.referenceId === nextCard.referenceId);
          if (byRef >= 0) {
            nextCards = nextCards.map((item, idx) =>
              idx === byRef ? { ...item, ...nextCard } : item,
            );
            return;
          }
        }
        if (nextCard.workEntryId) {
          const autoMatchedIdx = nextCards.findIndex(
            (item) =>
              !item.referenceId &&
              !item.workEntryId &&
              item.role === nextCard.role &&
              autoMatches[item.id]?.entryId === nextCard.workEntryId,
          );
          if (autoMatchedIdx >= 0) {
            nextCards = nextCards.map((item, idx) => (idx === autoMatchedIdx ? nextCard : item));
            return;
          }
        }
        const emptyIdx = nextCards.findIndex(
          (item) =>
            !item.referenceId &&
            !item.label &&
            !item.notes &&
            !item.workEntryId &&
            item.role === nextCard.role,
        );
        if (emptyIdx >= 0) {
          nextCards = nextCards.map((item, idx) => (idx === emptyIdx ? nextCard : item));
          return;
        }
        nextCards = [...nextCards, nextCard];
      };
      for (const entry of selectedEntries) {
        const resolved = entryById.get(entry.entryId) ?? entry;
        const notes = resolved.description?.trim() || undefined;
        if (resolved.libraryKey === 'SOUND') {
          if (resolved.coverAsset) {
            const refId = await bindAssetIfNeeded('VOICEPRINT', resolved.coverAsset.assetId);
            upsertManagedCard({
              id: `work-entry:${resolved.entryId}:vp`,
              role: 'VOICEPRINT',
              referenceId: refId,
              label: resolved.name,
              ...(notes ? { notes } : {}),
              workEntryId: resolved.entryId,
              libraryKey: 'SOUND',
            });
          }
          if (resolved.audioAsset) {
            const refId = await bindAssetIfNeeded('VOICE_SAMPLE', resolved.audioAsset.assetId);
            upsertManagedCard({
              id: `work-entry:${resolved.entryId}:audio`,
              role: 'VOICE_SAMPLE',
              referenceId: refId,
              label: `${resolved.name} · 音频`,
              ...(notes ? { notes } : {}),
              workEntryId: resolved.entryId,
              libraryKey: 'SOUND',
            });
          }
          if (!resolved.coverAsset && !resolved.audioAsset) {
            upsertManagedCard({
              id: `work-entry:${resolved.entryId}`,
              role: 'VOICEPRINT',
              referenceId: null,
              label: resolved.name,
              ...(notes ? { notes } : {}),
              workEntryId: resolved.entryId,
              libraryKey: 'SOUND',
            });
          }
          continue;
        }
        const targetRole =
          resolved.libraryKey === 'SCENE'
            ? 'BACKGROUND'
            : resolved.libraryKey === 'COSTUME'
              ? 'OUTFIT_DETAIL'
              : 'PROP';
        const refId = resolved.coverAsset
          ? await bindAssetIfNeeded(targetRole, resolved.coverAsset.assetId)
          : null;
        upsertManagedCard({
          id: `work-entry:${resolved.entryId}`,
          role: targetRole,
          referenceId: refId,
          label: resolved.name,
          ...(notes ? { notes } : {}),
          workEntryId: resolved.entryId,
          libraryKey: resolved.libraryKey,
        });
      }
      await persist(nextCards);
      const keptRefs = new Set(
        nextCards.map((item) => item.referenceId).filter((id): id is string => Boolean(id)),
      );
      for (const ref of refsToDetach) {
        if (!keptRefs.has(ref.referenceId)) {
          await assets.detach(ref.role, ref.referenceId);
        }
      }
      if (characterId) emitCharacterAssetsChanged(projectId, stateId);
      const parts: string[] = [];
      if (selectedEntries.length > 0) parts.push(`新增 ${selectedEntries.length} 项`);
      if (removedEntryIds.length > 0) parts.push(`移除 ${removedEntryIds.length} 项`);
      toast(parts.length > 0 ? `已更新关联资产（${parts.join('，')}）` : '关联资产已更新');
    });
  const generateVoiceprint = async (): Promise<void> => {
    const gen = window.hairuiboAgent?.generateVoiceprint;
    if (!gen || !characterId || voiceBusy || readOnly) return;
    setVoiceBusy(true);
    try {
      const result = await gen({ projectId, characterId, stateId });
      const latestState = stateFrom(
        await window.hairuiboAPI.getCharacterState({ projectId, stateId }),
      );
      setData(savedCards(metadataFrom(latestState.metadata)));
      setVoiceIdentity(readVoiceIdentityFromMetadata(latestState.metadata));
      emitCharacterAssetsChanged(projectId, stateId);
      const warnSuffix = result.warning ? `（${result.warning}）` : '';
      toast(
        result.soundEntryName
          ? `已使用「${result.speakerLabel}」生成声纹并同步到声音库「${result.soundEntryName}」${warnSuffix}`
          : `已使用「${result.speakerLabel}」生成声纹并绑定到当前角色资产${warnSuffix}`,
      );
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : describeIpcError(failure));
    } finally {
      setVoiceBusy(false);
    }
  };
  const handleWorkshopLocked = async (result: VoiceLockCharacterSeedResult): Promise<void> => {
    setVoiceIdentity(result.voiceIdentity);
    try {
      const latestState = stateFrom(
        await window.hairuiboAPI.getCharacterState({ projectId, stateId }),
      );
      setData(savedCards(metadataFrom(latestState.metadata)));
      setVoiceIdentity(readVoiceIdentityFromMetadata(latestState.metadata) ?? result.voiceIdentity);
    } catch {
      // keep optimistic voiceIdentity
    }
    emitCharacterAssetsChanged(projectId, stateId);
  };
  const hasVoiceWorkshop = typeof window.hairuiboAgent?.voiceDesignPreview === 'function';
  const voiceprintHeld = items.find((item) => item.role === 'VOICEPRINT') ?? null;
  const effectiveVoiceAsset = voiceSampleAsset ?? items.find((item) => item.role === 'VOICE_SAMPLE') ?? null;
  const canExportVoiceSample = Boolean(
    effectiveVoiceAsset && typeof window.hairuiboAgent?.exportVoiceSample === 'function',
  );
  useEffect(() => {
    setVoiceAudioPlaying(false);
    setVoiceAudioDurationSec(null);
    setVoiceAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current = null;
    }
  }, [effectiveVoiceAsset?.assetId, effectiveVoiceAsset?.versionId]);
  useEffect(
    () => () => {
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        voiceAudioRef.current = null;
      }
    },
    [],
  );
  const togglePlayVoiceSample = async (): Promise<void> => {
    if (!effectiveVoiceAsset) return;
    if (voiceAudioPlaying && voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      setVoiceAudioPlaying(false);
      return;
    }
    try {
      let url = voiceAudioUrl;
      if (!url) {
        const blob = await readMedia(
          projectId,
          effectiveVoiceAsset.assetId,
          effectiveVoiceAsset.versionId ?? null,
        );
        url = URL.createObjectURL(blob);
        setVoiceAudioUrl(url);
      }
      if (!voiceAudioRef.current || voiceAudioRef.current.src !== url) {
        const audio = new Audio(url);
        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setVoiceAudioDurationSec(audio.duration);
          }
        };
        audio.onended = () => setVoiceAudioPlaying(false);
        audio.onerror = () => setVoiceAudioPlaying(false);
        voiceAudioRef.current = audio;
      }
      setVoiceAudioPlaying(true);
      await voiceAudioRef.current.play();
    } catch {
      setVoiceAudioPlaying(false);
      toast('音色参考样本加载失败');
    }
  };
  const handleExportVoiceSample = async (): Promise<void> => {
    const exporter = window.hairuiboAgent?.exportVoiceSample;
    if (!exporter || !effectiveVoiceAsset || voiceBusy) return;
    setVoiceBusy(true);
    try {
      const res = await exporter({
        projectId,
        assetId: effectiveVoiceAsset.assetId,
        suggestedFileName: `${characterContext?.ownNames?.[0] || 'character'}-voice-sample.wav`,
      });
      if (!res.cancelled) {
        toast(`已导出音色参考音频：${res.fileName ?? '.wav'}`);
      }
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : describeIpcError(failure));
    } finally {
      setVoiceBusy(false);
    }
  };
  const detailCard = detailCardId ? cards.find((c) => c.id === detailCardId) ?? null : null;
  const detailHeld = detailCard
    ? items.find((item) => item.referenceId === detailCard.referenceId) ?? null
    : null;
  const detailMatch: MatchedRelatedAsset | undefined =
    detailCard && !detailHeld ? autoMatches[detailCard.id] : undefined;
  const detailSlot = detailCard
    ? IMAGE_TYPES.find((type) => type.role === detailCard.role) ??
      ASSET_SLOTS.find((type) => type.role === detailCard.role) ?? {
        label: detailCard.role,
        role: detailCard.role,
        icon: 'image' as const,
      }
    : null;
  const pickingCard = pickingCardId ? cards.find((c) => c.id === pickingCardId) ?? null : null;
  const pickingSlot = pickingCard
    ? IMAGE_TYPES.find((type) => type.role === pickingCard.role) ??
      ASSET_SLOTS.find((type) => type.role === pickingCard.role) ?? {
        label: pickingCard.role,
        role: pickingCard.role,
        icon: 'image' as const,
      }
    : null;
  return (
    <section className="character-related-section" aria-label="关联资产">
      <div className="character-assets-heading">
        <h3>
          关联资产<span className="character-assets-count">{cards.length}</span>
        </h3>
        <div className="character-assets-actions">
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="character-manage-related-assets"
            aria-label="管理关联资产"
            disabled={disabled}
            onClick={() => setManageOpen(true)}
          >
            <Icon name="sliders" size={15} />
            管理关联资产
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            aria-label="添加关联资产"
            disabled={disabled}
            onClick={() =>
              start(() =>
                persist([...cards, { id: crypto.randomUUID(), role: 'OTHER', referenceId: null }]),
              )
            }
          >
            <Icon name="plus" size={15} />
            添加
          </button>
        </div>
      </div>
      {error && (
        <div className="pstate bad" role="alert">
          {error}
        </div>
      )}
      {characterId && (
        <div
          className="character-voice-dual-card"
          data-od-id="character-voice-reference-card"
          aria-label="角色音色参考与声纹卡"
        >
          <div className="character-voice-visual">
            <button
              type="button"
              className="character-voice-spec-thumb"
              onClick={() => {
                const vpCard = cards.find((c) => c.role === 'VOICEPRINT');
                if (vpCard) setDetailCardId(vpCard.id);
                else if (hasVoiceWorkshop) setWorkshopOpen(true);
              }}
              aria-label="查看声纹频谱图"
            >
              {voiceprintHeld ? (
                <AssetMedia projectId={projectId} asset={voiceprintHeld} label="声纹频谱图" />
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>
                  尚未生成声纹图
                </span>
              )}
            </button>
            <div className="character-voice-f0-tag" title={voiceIdentity?.designPrompt ?? ''}>
              {voiceIdentity
                ? `F0 ${Math.round(voiceIdentity.baseFreqHz)}Hz · ${voiceIdentity.speakerLabel || voiceIdentity.provider}`
                : '音色参考待锁定'}
            </div>
            {voiceIdentity?.isPlaceholder && (
              <span
                style={{
                  fontSize: 11,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  alignSelf: 'flex-start',
                }}
              >
                基础朗读占位 · 建议捏声
              </span>
            )}
          </div>
          <div className="character-voice-audio-pane">
            <div className="character-voice-audio-top">
              <strong style={{ fontSize: 13 }}>
                专属音色参考样本
                {voiceIdentity && (
                  <span
                    className="character-voice-locked-badge"
                    data-od-id="character-voice-locked-badge"
                    style={{
                      marginLeft: 8,
                      fontSize: 11,
                      fontWeight: 500,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: 'rgba(16, 185, 129, 0.12)',
                      color: '#047857',
                      border: '1px solid rgba(16, 185, 129, 0.35)',
                    }}
                  >
                    已锁定
                  </span>
                )}
              </strong>
              <div className="character-voice-actions">
                {(hasVoiceWorkshop || window.hairuiboAgent?.generateVoiceprint) && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id="character-generate-voiceprint"
                    disabled={readOnly || voiceBusy || !assets.loaded}
                    onClick={() => {
                      if (hasVoiceWorkshop) setWorkshopOpen(true);
                      else void generateVoiceprint();
                    }}
                  >
                    <Icon name="audio" size={14} />
                    {voiceBusy ? '生成中…' : voiceIdentity ? '重新设计音色' : '设计专属音色'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="character-export-voice-sample"
                  disabled={!canExportVoiceSample || voiceBusy}
                  onClick={() => void handleExportVoiceSample()}
                >
                  导出参考音频 (.wav)
                </button>
              </div>
            </div>
            <div className="character-voice-sample-row">
              <button
                type="button"
                className="voice-audition-btn"
                disabled={!effectiveVoiceAsset}
                onClick={() => void togglePlayVoiceSample()}
              >
                {voiceAudioPlaying
                  ? '❚❚ 暂停播放'
                  : `▶ 播放音色参考样本${voiceAudioDurationSec ? ` (${voiceAudioDurationSec.toFixed(1)}s)` : ''}`}
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                {effectiveVoiceAsset ? '已同步至声音库' : '锁定后将自动同步声音库与参考卡'}
              </span>
            </div>
            <p className="character-voice-quote">
              {voiceIdentity?.sampleLine || voiceProfileHint.sampleLine || '暂未录入试音台词'}
            </p>
          </div>
        </div>
      )}
      <div className="character-related-grid">
        {cards.map((card, index) => {
          const held = items.find((item) => item.referenceId === card.referenceId);
          const autoMatch = !held ? autoMatches[card.id] : undefined;
          const displayAsset = held ?? autoMatch?.asset ?? null;
          const slot = IMAGE_TYPES.find((type) => type.role === card.role) ??
            ASSET_SLOTS.find((type) => type.role === card.role) ?? {
              label: card.role,
              role: card.role,
              icon: 'image' as const,
            };
          const types = IMAGE_TYPES.some((type) => type.role === card.role)
            ? IMAGE_TYPES
            : [...IMAGE_TYPES, slot];
          const hasMeta = Boolean(card.label || card.notes);
          const canOpenDetail = Boolean(held || autoMatch || hasMeta);
          return (
            <div
              className={`character-related-card${displayAsset ? '' : ' empty'}${!displayAsset && hasMeta ? ' has-meta' : ''}`}
              key={card.id}
              data-role={card.role}
            >
              <button
                type="button"
                className="character-related-preview"
                disabled={!canOpenDetail && disabled}
                aria-label={
                  displayAsset
                    ? `查看${['PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW', 'FACE_CLOSEUP'].includes(displayAsset.role) ? slot.label : (card.label ?? displayAsset.name)}`
                    : hasMeta
                      ? `查看${card.label ?? slot.label}说明`
                      : `导入${slot.label}图片`
                }
                onClick={() => (canOpenDetail ? setDetailCardId(card.id) : setPickingCardId(card.id))}
              >
                {displayAsset ? (
                  <>
                    <AssetMedia
                      projectId={projectId}
                      asset={displayAsset}
                      label={card.label ?? slot.label}
                    />
                    {autoMatch && (
                      <span className="character-related-source">{autoMatch.sourceLabel}</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="character-related-plus" aria-hidden="true">
                      <Icon name="plus" size={16} />
                    </span>
                    <span>
                      {hasMeta
                        ? `查看详情 / 导入${slot.label}图片`
                        : `导入${slot.label}图片`}
                    </span>
                  </>
                )}
              </button>
              {hasMeta && (
                <div className="character-related-meta">
                  {card.label && <strong title={card.label}>{card.label}</strong>}
                  {card.notes && <p title={card.notes}>{card.notes}</p>}
                </div>
              )}
              <div className="character-related-info">
                {held ? (
                  <span>
                    <b title={held.name}>{held.name}</b>
                    <small>{slot.label}</small>
                  </span>
                ) : autoMatch ? (
                  <span>
                    <b title={autoMatch.entryName ?? autoMatch.asset.name}>
                      {autoMatch.entryName ?? autoMatch.asset.name}
                    </b>
                    <small>{slot.label} · {autoMatch.sourceLabel}</small>
                  </span>
                ) : (
                  <select
                    className="input character-related-select"
                    aria-label={`卡片类型 ${index + 1}`}
                    value={card.role}
                    disabled={disabled}
                    onChange={(event) => {
                      const role = event.target.value;
                      start(() =>
                        persist(
                          cards.map((item) => (item.id === card.id ? { ...item, role } : item)),
                        ),
                      );
                    }}
                  >
                    {types.map((type) => (
                      <option key={type.role} value={type.role}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                )}
                {held && (
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={disabled}
                    aria-label={`替换${held.name}`}
                    title="替换图片"
                    onClick={() => setPickingCardId(card.id)}
                  >
                    <Icon name="upload" size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn danger character-related-remove"
                  disabled={disabled}
                  aria-label={held ? `删除${held.name}卡片` : '删除空白卡片'}
                  title={held ? '删除卡片' : '移除空白位'}
                  onClick={() => (held ? setRemove(card) : start(() => removeCard(card)))}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {detailCard && detailSlot && (
        <Dialog
          title={detailCard.label ?? detailHeld?.name ?? detailSlot.label}
          boxClass="character-asset-viewer"
          dismissible
          onClose={() => setDetailCardId(null)}
          footer={
            <div className="character-related-detail-foot">
              {!readOnly && detailMatch?.source === 'work-entry' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={disabled}
                  onClick={() =>
                    void bindExistingAsset(detailCard, detailMatch.asset.assetId, {
                      ...(detailMatch.entryId ? { workEntryId: detailMatch.entryId } : {}),
                      ...(detailMatch.libraryKey ? { libraryKey: detailMatch.libraryKey } : {}),
                    }).catch((failure) =>
                      toast(failure instanceof Error ? failure.message : describeIpcError(failure)),
                    )
                  }
                >
                  正式绑定到此卡片
                </button>
              )}
              {!readOnly && typeof window.hairuiboAPI?.listAssets === 'function' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={disabled}
                  onClick={() => {
                    setPickingCardId(detailCard.id);
                    setDetailCardId(null);
                  }}
                >
                  从项目素材选择
                </button>
              )}
              {!readOnly && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={disabled}
                  onClick={() => {
                    setDetailCardId(null);
                    importImage(detailCard);
                  }}
                >
                  {detailHeld ? '替换本地文件' : '上传本地图片'}
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={() => setDetailCardId(null)}>
                关闭
              </button>
            </div>
          }
        >
          <div className="character-related-detail">
            {detailHeld || detailMatch ? (
              <div className="character-asset-original">
                <AssetMedia
                  projectId={projectId}
                  asset={detailHeld ?? detailMatch!.asset}
                  label={detailCard.label ?? detailSlot.label}
                  controls
                />
              </div>
            ) : (
              <div className="character-related-detail-empty">
                <Icon name={detailSlot.icon} size={28} />
                <span>暂未配图。可直接点击下方「从项目素材选择」或「上传本地图片」关联视觉资产。</span>
              </div>
            )}
            {(detailCard.role === 'VOICEPRINT' || detailCard.role === 'VOICE_SAMPLE') &&
              (detailMatch?.audioAsset || (voiceSampleAsset && voiceSampleAsset.assetId !== detailHeld?.assetId)) && (
                <div className="character-related-audio-box">
                  <span className="h-sect">配套角色语音样本</span>
                  <AssetMedia
                    projectId={projectId}
                    asset={detailMatch?.audioAsset ?? voiceSampleAsset!}
                    label={`${detailCard.label ?? '角色'}语音样本`}
                    controls
                  />
                </div>
              )}
            <div className="character-related-detail-meta">
              <div className="row-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="tag">{detailSlot.label}</span>
                {detailHeld && <span className="tag ok">已绑定资产：{detailHeld.name}</span>}
                {detailMatch && <span className="tag">{detailMatch.sourceLabel}</span>}
              </div>
              {detailCard.notes && <p className="character-related-detail-notes">{detailCard.notes}</p>}
              {detailMatch?.entryDescription &&
                detailMatch.entryDescription !== detailCard.notes && (
                  <p className="character-related-detail-notes">
                    关联条目说明：{detailMatch.entryDescription}
                  </p>
                )}
            </div>
          </div>
        </Dialog>
      )}
      {pickingCard && (
        <RelatedAssetPickerDialog
          projectId={projectId}
          cardRole={pickingCard.role}
          slotLabel={pickingCard.label ?? pickingSlot?.label ?? '关联资产'}
          readOnly={readOnly}
          onPick={(assetId) =>
            bindExistingAsset(pickingCard, assetId).catch((failure) =>
              toast(failure instanceof Error ? failure.message : describeIpcError(failure)),
            )
          }
          onImportExternal={() => importImage(pickingCard)}
          onClose={() => setPickingCardId(null)}
        />
      )}
      {manageOpen && (
        <RelatedAssetsManageDialog
          projectId={projectId}
          workId={workId}
          cards={cards}
          boundItems={items}
          onApply={applyManagedRelatedAssets}
          onClose={() => setManageOpen(false)}
        />
      )}
      {remove && (
        <ConfirmDialog
          title="删除卡片"
          body="图片仍保留在项目素材中。"
          okLabel="删除"
          danger
          onClose={() => setRemove(null)}
          onConfirm={() => run(() => removeCard(remove))}
        />
      )}
      {workshopOpen && characterId && (
        <VoiceDesignDialog
          projectId={projectId}
          characterId={characterId}
          characterName={characterContext?.ownNames?.[0]}
          stateId={stateId}
          workId={workId ?? undefined}
          initialVoiceIdentity={voiceIdentity}
          initialProfilePrompt={voiceProfileHint.prompt}
          initialGender={voiceProfileHint.gender}
          initialAgeGroup={voiceProfileHint.ageGroup}
          initialSampleLine={voiceProfileHint.sampleLine}
          initialAudioAssetId={voiceSampleAsset?.assetId ?? null}
          onLocked={(result) => void handleWorkshopLocked(result)}
          onClose={() => setWorkshopOpen(false)}
        />
      )}
    </section>
  );
}

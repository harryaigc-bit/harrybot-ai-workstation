/**
 * 角色库 state shared by U2 (功能 → 合集 → 角色) and U3: the project's collections and characters, the
 * selection (remembered per project on this device), the selected character's default state and the
 * real save status. Everything is read and written through the Character Engine; the platform of a
 * collection (电影台 / 短剧台) comes from the engine, never from the page.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  Character,
  CharacterActionLinkPatch,
  CharacterCollection,
  CharacterDeleteGuardResult,
  CharacterIpAppearance,
  CharacterIpMode,
  CharacterPlatform,
  CharacterState,
  CharacterTagMeta,
} from '@hairuibo/shared-types';
import {
  characterTagMetaFromMetadata,
  normalizeCharacterTagMeta,
  withCharacterTagMeta,
} from '@hairuibo/shared-types';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import {
  GENERAL_LIBRARY_COLLECTION_NAME,
  GENERAL_LIBRARY_PROJECT_ID,
} from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';
import { readWorkPackPart } from '../../shared/work-pack';
import { emitStructureChanged, onStructureChanged } from '../shell/structure-events';
import type { ModuleProviderProps } from '../shell/shell-types';
import {
  characterFrom,
  charactersFrom,
  collectionFrom,
  collectionsFrom,
  copiedFrom,
  createdFrom,
  deleteGuardFrom,
  stateFrom,
  statesFrom,
} from './character-shapes';
import {
  characterWorkRouteTarget,
  readSelection,
  writeSelection,
  type CharacterSection,
  type CharacterU3View,
} from './selection-store';
import { onCharacterAssetsChanged } from './asset-events';
import type { FieldDef } from './profile-sections';
import { LABEL_MAX } from './profile-sections';
import { describeSync, syncCharacterExpressions } from './character-sync';
import { transferCharacter } from './general-transfer';
import { withIpCastingFit } from './general-profile-meta';
import { withCharacterLookNotes, type CharacterIpSameNameStrategy } from '@hairuibo/shared-types';
import { publishCharacterPage } from '../codex/page-context';

export type SaveStatus = 'saved' | 'saving' | 'failed';
export type CharacterWorkTarget = CharacterCollection & {
  readonly packName: string | null;
  readonly displayName: string;
};

export interface CreateCharacterInitialInfo {
  readonly roleLabel?: string;
  readonly gender?: string;
  readonly ageLabel?: string;
  readonly identity?: string;
  readonly biography?: string;
  readonly personality?: string;
  readonly height?: string;
  readonly bodyType?: string;
  readonly face?: string;
  readonly voiceTimbre?: string;
  readonly appearanceNotes?: string;
  readonly castingFit?: string;
}

export const PLATFORM_LABELS: Readonly<Record<CharacterPlatform, string>> = {
  MOVIE: '电影台',
  SHORT_DRAMA: '短剧台',
};

/** The dialog U2 / U3 ask for; one `CharacterDialogs` renders it. */
export type CharacterDialogRequest =
  | { readonly kind: 'add-collection' }
  | { readonly kind: 'rename-collection'; readonly id: string }
  | { readonly kind: 'delete-collection'; readonly id: string }
  | { readonly kind: 'add-character' }
  | { readonly kind: 'rename-character'; readonly id: string }
  | { readonly kind: 'delete-character'; readonly id: string }
  | { readonly kind: 'import-character'; readonly id: string; readonly sourceStateId?: string }
  | { readonly kind: 'import-ip-to-collection'; readonly id: string }
  | { readonly kind: 'collect-from-work' }
  | { readonly kind: 'avatar'; readonly id: string }
  | { readonly kind: 'label'; readonly id: string };

export interface CharactersValue {
  /** The project the page reads and writes: the open 作品, or the 通用角色库 while `general` is on. */
  readonly projectId: string;
  readonly readOnly: boolean;
  /** Current U3 workspace view: empty onboarding | 通用角色库 | 合集影片墙 | 单部作品角色墙. */
  readonly view: CharacterU3View;
  /** True while the 通用角色库 (the global store of the author's own character IPs) is shown instead of the 作品. */
  readonly general: boolean;
  /** Current U2 list platform tab (电影台 / 短剧台); switching it never changes U3. */
  readonly u2Platform: CharacterPlatform;
  readonly setU2Platform: (platform: CharacterPlatform) => void;
  /** The open 作品 (what a general character is imported into), whether or not the general library is shown. */
  readonly workProjectId: string;
  readonly workReadOnly: boolean;
  readonly returnGeneralCharacterId: string | null;
  readonly openGeneral: () => void;
  readonly closeGeneral: () => void;
  readonly returnToGeneralMaster: () => void;
  /** The 合集 of the open 作品 a general character can be imported into. */
  readonly workCollections: () => Promise<readonly CharacterWorkTarget[]>;
  readonly openIpAppearance: (entry: CharacterIpAppearance) => void;
  readonly showGeneralOverview: () => void;
  /** Pulls a work character's IP persona (appearance/voice) into 通用角色库 (smart-merging by name). */
  readonly collectFromWork: (workCharacterId: string) => Promise<string>;
  /** Imports a general character into a 作品 合集 as an independent copy; resolves with the name it got. */
  readonly importCharacter: (
    characterId: string,
    targetCollectionId: string | readonly string[],
    mode?: CharacterIpMode,
    options?: {
      readonly sourceGeneralStateId?: string;
      readonly inWorkName?: string;
      readonly inWorkRoleLabel?: string;
      readonly onExistingSameName?: CharacterIpSameNameStrategy;
    },
  ) => Promise<string>;
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly collections: readonly CharacterCollection[];
  readonly characters: readonly Character[];
  readonly platform: CharacterPlatform | null;
  readonly activePackName: string | null;
  readonly setActivePackName: (name: string | null) => void;
  readonly collection: CharacterCollection | null;
  readonly character: Character | null;
  readonly section: CharacterSection;
  /** The selected character's default state: where its 基础资料 are stored. */
  readonly state: CharacterState | null;
  readonly states: readonly CharacterState[];
  readonly selectState: (id: string) => void;
  readonly refreshStates: () => void;
  readonly stateError: string | null;
  readonly saveStatus: SaveStatus;
  readonly dialog: CharacterDialogRequest | null;
  readonly openDialog: (request: CharacterDialogRequest) => void;
  readonly closeDialog: () => void;
  /** Bumped by every 一键同步, so tabs showing synced data read it again. */
  readonly syncVersion: number;
  /** Runs 一键同步 for the selected character and returns the sentence to tell the author. */
  readonly syncSelected: () => Promise<string>;
  /** The 作品 a collection is bound to (one-to-one), or null. */
  readonly workOf: (collectionId: string) => WorkDto | null;
  readonly collectionsOf: (platform: CharacterPlatform) => readonly CharacterCollection[];
  readonly platformCount: (platform: CharacterPlatform) => number;
  readonly charactersOf: (collectionId: string) => readonly Character[];
  readonly workCharactersOf: (collectionId: string) => readonly Character[];
  readonly selectPlatform: (platform: CharacterPlatform) => void;
  readonly selectPack: (platform: CharacterPlatform, packName: string) => void;
  readonly selectCollection: (collectionId: string, fromPackName?: string | null) => void;
  readonly selectCharacter: (characterId: string) => void;
  readonly openCollectionCharacter: (collectionId: string, characterId: string) => void;
  readonly goUp: () => void;
  readonly setSection: (section: CharacterSection) => void;
  readonly reload: () => Promise<void>;
  /** Adds a 作品 under the selected platform: its Story, 作品集 work and this collection are made together. */
  readonly createCollection: (name: string) => Promise<void>;
  /** Adds a 作品 in the current work project and refreshes U2 without altering the current U3 view. */
  readonly createWorkForPlatform: (title: string, category?: CharacterPlatform) => Promise<WorkDto>;
  /** 作品 of a platform that have no 角色库 collection yet (made before works were created whole). */
  readonly unboundWorksOf: (platform: CharacterPlatform) => readonly WorkDto[];
  /** Explicit user action: completes such a work with its own collection; returns the bound collectionId if found. */
  readonly bindWork: (storyId: string) => Promise<string | null>;
  readonly renameCollection: (collectionId: string, name: string) => Promise<void>;
  readonly deleteCollection: (collectionId: string) => Promise<void>;
  readonly createCharacter: (name: string, initial?: CreateCharacterInitialInfo) => Promise<void>;
  readonly renameCharacter: (characterId: string, name: string) => Promise<void>;
  readonly updateRoleLabel: (characterId: string, value: string) => Promise<void>;
  readonly updateCharacterTags: (
    characterId: string,
    input: {
      readonly roleLabel: string;
      readonly identity?: string | null;
      readonly tagMeta?: CharacterTagMeta | null;
    },
  ) => Promise<void>;
  /**
   * 复制为独立副本. In a 作品 the copy is saved into the 通用角色库 (resolves with the name it got there); in the
   * 通用角色库 it is a copy beside the original. Either way it is independent of its source.
   */
  readonly copyCharacter: (characterId: string) => Promise<string>;
  readonly checkDelete: (characterId: string) => Promise<CharacterDeleteGuardResult>;
  readonly deleteCharacter: (characterId: string, force: boolean) => Promise<void>;
  /** Writes one 基础资料 field of the selected character; the save indicator follows the write. */
  readonly saveField: (field: FieldDef, value: string) => Promise<void>;
  /** Adds or removes 动作联动 of the selected character's state. */
  readonly saveActionLinks: (patch: CharacterActionLinkPatch) => Promise<void>;
  /** Updates metadata on the selected character's current state (e.g. characterBehaviors / sceneLooks). */
  readonly saveStateMetadata: (metadata: string) => Promise<void>;
  /** Updates metadata on a specific state id (used for canonical character-level behavior storage). */
  readonly saveStateMetadataById: (targetStateId: string, metadata: string) => Promise<void>;
  readonly navigate: ModuleProviderProps['navigate'];
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
}

const CharactersContext = createContext<CharactersValue | null>(null);

/** The 通用角色库's one 合集, made the first time the library is used. */
async function ensureGeneralCollection(): Promise<CharacterCollection> {
  const api = window.hairuiboAPI;
  const listed = collectionsFrom(
    await api.listCharacterCollections({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
  );
  const existing = listed[0];
  if (existing !== undefined) return existing;
  return collectionFrom(
    await api.createCharacterCollection({
      projectId: GENERAL_LIBRARY_PROJECT_ID,
      name: GENERAL_LIBRARY_COLLECTION_NAME,
      platform: 'MOVIE',
    }),
  );
}

export function CharactersProvider({
  project,
  active,
  subRoute,
  readOnly: workReadOnly,
  navigate,
  children,
}: ModuleProviderProps): React.ReactElement {
  const workProjectId = project?.projectId ?? '';
  const [view, setView] = useState<CharacterU3View>('empty');
  const general = view === 'general';
  // the 通用角色库 is addressed by its own id and is always writable; a 作品 keeps its own project id
  const projectId = general ? GENERAL_LIBRARY_PROJECT_ID : workProjectId;
  const readOnly = general ? false : workReadOnly;
  const [u2Platform, setU2PlatformState] = useState<CharacterPlatform>('MOVIE');
  const [workCollectionsList, setWorkCollectionsList] = useState<readonly CharacterCollection[]>(
    [],
  );
  const [workCharacters, setWorkCharacters] = useState<readonly Character[]>([]);
  const [generalCollections, setGeneralCollections] = useState<readonly CharacterCollection[]>([]);
  const [generalCharacters, setGeneralCharacters] = useState<readonly Character[]>([]);
  const [workLoadedProjectId, setWorkLoadedProjectId] = useState<string | null>(null);
  const [generalLoaded, setGeneralLoaded] = useState(false);
  const collections = general ? generalCollections : workCollectionsList;
  const characters = general ? generalCharacters : workCharacters;
  const [works, setWorks] = useState<readonly WorkDto[]>([]);
  const [phase, setPhase] = useState<CharactersValue['phase']>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [platform, setPlatform] = useState<CharacterPlatform | null>(null);
  const [activePackName, setActivePackName] = useState<string | null>(null);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [characterId, setCharacterId] = useState<string | null>(null);
  const [appearanceTarget, setAppearanceTarget] = useState<CharacterIpAppearance | null>(null);
  const [returnGeneralCharacterId, setReturnGeneralCharacterId] = useState<string | null>(null);
  const [pendingGeneralCharacterId, setPendingGeneralCharacterId] = useState<string | null>(null);
  const [section, setSectionState] = useState<CharacterSection>('base');
  const [state, setState] = useState<CharacterState | null>(null);
  const [states, setStates] = useState<readonly CharacterState[]>([]);
  const [stateChoice, setStateChoice] = useState<{ characterId: string; stateId: string } | null>(
    null,
  );
  const selectState = useCallback(
    (id: string) => {
      if (characterId) setStateChoice({ characterId, stateId: id });
    },
    [characterId],
  );
  const refreshStates = useCallback(() => setSyncVersion((current) => current + 1), []);
  const [stateError, setStateError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [dialog, setDialog] = useState<CharacterDialogRequest | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);
  const pending = useRef(0);

  const trackSave = useCallback(async <T,>(write: Promise<T>): Promise<T> => {
    pending.current += 1;
    setSaveStatus('saving');
    try {
      const result = await write;
      pending.current -= 1;
      if (pending.current === 0) setSaveStatus('saved');
      return result;
    } catch (error) {
      pending.current -= 1;
      setSaveStatus('failed');
      throw new Error(describeIpcError(error), { cause: error });
    }
  }, []);

  const reloadWork = useCallback(async (): Promise<void> => {
    if (!workProjectId) return;
    try {
      const api = window.hairuiboAPI;
      const [collectionAnswer, characterAnswer, workAnswer] = await Promise.all([
        api.listCharacterCollections({ projectId: workProjectId }),
        api.listCharactersByProject({ projectId: workProjectId }),
        api.listWorks({ projectId: workProjectId }),
      ]);
      setWorkCollectionsList(collectionsFrom(collectionAnswer));
      setWorkCharacters(charactersFrom(characterAnswer));
      setWorks(workAnswer.records);
      setWorkLoadedProjectId(workProjectId);
      setPhase('ready');
      setMessage(null);
    } catch (error) {
      setPhase('failed');
      setMessage(describeIpcError(error));
    }
  }, [workProjectId]);

  const reloadGeneral = useCallback(async (): Promise<void> => {
    try {
      const api = window.hairuiboAPI;
      await ensureGeneralCollection();
      const [collectionAnswer, characterAnswer] = await Promise.all([
        api.listCharacterCollections({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
        api.listCharactersByProject({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
      ]);
      setGeneralCollections(collectionsFrom(collectionAnswer));
      setGeneralCharacters(charactersFrom(characterAnswer));
      setGeneralLoaded(true);
      setPhase('ready');
      setMessage(null);
    } catch (error) {
      setPhase('failed');
      setMessage(describeIpcError(error));
    }
  }, []);

  const reload = useCallback(async (): Promise<void> => {
    await reloadWork();
    if (general) await reloadGeneral();
  }, [reloadWork, reloadGeneral, general]);

  // A new project (or a re-opened one) starts from what this device remembers for it.
  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === workProjectId &&
          ['characters', 'assets', 'writing'].includes(change.module)
        ) {
          void reloadWork();
          setSyncVersion((current) => current + 1);
        } else if (
          change.projectId === GENERAL_LIBRARY_PROJECT_ID &&
          ['characters', 'assets'].includes(change.module)
        ) {
          void reloadGeneral();
          setSyncVersion((current) => current + 1);
        }
      }),
    [workProjectId, reloadWork, reloadGeneral],
  );

  useEffect(() => {
    const remembered = readSelection(workProjectId);
    setU2PlatformState(remembered.u2Platform);
    setView(remembered.view);
    setPlatform(remembered.platform);
    setActivePackName(remembered.packName);
    setCollectionId(remembered.collectionId);
    setCharacterId(remembered.characterId);
    setSectionState(remembered.section);
    setAppearanceTarget(null);
    setReturnGeneralCharacterId(null);
    setPendingGeneralCharacterId(null);
    setWorkLoadedProjectId(null);
    setGeneralLoaded(false);
    setPhase('loading');
    const workLoad = reloadWork();
    if (remembered.view === 'general') {
      void workLoad.then(() => reloadGeneral());
    }
  }, [workProjectId, project?.sessionId, reloadWork, reloadGeneral]);

  useEffect(() => {
    const target = active ? characterWorkRouteTarget(subRoute) : null;
    if (!target || !workProjectId) return;
    if (
      phase !== 'ready' ||
      workLoadedProjectId !== workProjectId ||
      !works.some(({ storyId }) => storyId === target.storyId)
    )
      return;
    const found = workCharacters.find(({ id }) => id === target.characterId);
    const owner = found && workCollectionsList.find(({ id }) => id === found.collectionId);
    if (!found || !owner) return;
    const ownerPlatform = owner.platform ?? 'MOVIE';
    const ownerWork = works.find((w) => w.collectionId === owner.id);
    const ownerPack = ownerWork ? (readWorkPackPart(ownerWork.title)?.name ?? null) : null;
    setU2PlatformState(ownerPlatform);
    setView('collection');
    setPlatform(ownerPlatform);
    setActivePackName(ownerPack);
    setCollectionId(owner.id);
    setCharacterId(found.id);
    setSectionState('base');
    navigate('characters', null);
  }, [
    active,
    workCharacters,
    workCollectionsList,
    navigate,
    phase,
    subRoute,
    workLoadedProjectId,
    workProjectId,
    works,
  ]);

  useEffect(() => {
    if (
      !appearanceTarget ||
      appearanceTarget.projectId !== workProjectId ||
      general ||
      phase !== 'ready' ||
      workLoadedProjectId !== workProjectId
    )
      return;
    const owner = workCollectionsList.find(({ id }) => id === appearanceTarget.collectionId);
    if (!owner) return;
    const ownerPlatform = owner.platform ?? 'MOVIE';
    setView('collection');
    setPlatform(ownerPlatform);
    setActivePackName(null);
    setCollectionId(owner.id);
    setCharacterId(
      workCharacters.some(({ id }) => id === appearanceTarget.characterId)
        ? appearanceTarget.characterId
        : null,
    );
    setSectionState('base');
    setAppearanceTarget(null);
  }, [
    appearanceTarget,
    workCharacters,
    workCollectionsList,
    general,
    workLoadedProjectId,
    phase,
    workProjectId,
  ]);

  useEffect(() => {
    if (!pendingGeneralCharacterId || !general || !generalLoaded) {
      return;
    }
    const only = generalCollections[0];
    if (only !== undefined) {
      setCollectionId(only.id);
    }
    if (generalCharacters.some(({ id }) => id === pendingGeneralCharacterId)) {
      setCharacterId(pendingGeneralCharacterId);
      setSectionState('base');
    }
    setPendingGeneralCharacterId(null);
  }, [pendingGeneralCharacterId, general, generalLoaded, generalCollections, generalCharacters]);

  // A work made, renamed or completed in the 写作台 or the 作品集 is listed here at once (nothing is recreated).
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (
          change.scope === 'work' &&
          change.source !== 'characters' &&
          change.projectId === workProjectId
        )
          void reloadWork();
      }),
    [workProjectId, reloadWork],
  );

  // Selection that no longer exists (deleted elsewhere) falls back to the nearest valid level.
  useEffect(() => {
    if (appearanceTarget || pendingGeneralCharacterId) return;
    if (phase !== 'ready' || workLoadedProjectId !== workProjectId) return;
    if (view === 'collection') {
      const targetCol = workCollectionsList.find((item) => item.id === collectionId) ?? null;
      if (targetCol === null) {
        const packTargetPlatform = platform ?? u2Platform;
        const packStillExists =
          activePackName !== null &&
          (workCollectionsList.some(
            (c) =>
              c.platform === packTargetPlatform &&
              readWorkPackPart(works.find((w) => w.collectionId === c.id)?.title ?? c.name)
                ?.name === activePackName,
          ) ||
            works.some(
              (w) =>
                w.category === packTargetPlatform &&
                w.collectionId === null &&
                readWorkPackPart(w.title)?.name === activePackName,
            ));
        if (packStillExists) {
          setView('pack');
          setPlatform(packTargetPlatform);
          setCollectionId(null);
          setCharacterId(null);
        } else {
          setView('empty');
          setPlatform(null);
          setActivePackName(null);
          setCollectionId(null);
          setCharacterId(null);
        }
        return;
      }
      if (targetCol.platform !== undefined && targetCol.platform !== platform) {
        setPlatform(targetCol.platform);
      }
      if (characterId !== null && !workCharacters.some((item) => item.id === characterId)) {
        setCharacterId(null);
      }
      return;
    }
    if (view === 'pack') {
      const targetPlat = platform ?? u2Platform;
      const packExists =
        activePackName !== null &&
        (workCollectionsList.some(
          (c) =>
            c.platform === targetPlat &&
            readWorkPackPart(works.find((w) => w.collectionId === c.id)?.title ?? c.name)?.name ===
              activePackName,
        ) ||
          works.some(
            (w) =>
              w.category === targetPlat &&
              w.collectionId === null &&
              readWorkPackPart(w.title)?.name === activePackName,
          ));
      if (!packExists) {
        setView('empty');
        setPlatform(null);
        setActivePackName(null);
        setCollectionId(null);
        setCharacterId(null);
      }
      return;
    }
    if (view === 'general' && generalLoaded) {
      const only = generalCollections[0];
      if (only !== undefined && collectionId !== only.id) {
        setCollectionId(only.id);
      }
      if (characterId !== null && !generalCharacters.some((item) => item.id === characterId)) {
        setCharacterId(null);
      }
    }
  }, [
    phase,
    workLoadedProjectId,
    workProjectId,
    view,
    u2Platform,
    platform,
    activePackName,
    workCollectionsList,
    workCharacters,
    works,
    generalLoaded,
    generalCollections,
    generalCharacters,
    collectionId,
    characterId,
  ]);

  useEffect(() => {
    if (workProjectId && phase === 'ready' && workLoadedProjectId === workProjectId) {
      writeSelection(workProjectId, {
        u2Platform,
        view,
        platform,
        packName: activePackName,
        collectionId: view === 'general' ? null : collectionId,
        characterId,
        section,
      });
    }
  }, [
    workProjectId,
    workLoadedProjectId,
    phase,
    u2Platform,
    view,
    platform,
    activePackName,
    collectionId,
    characterId,
    section,
  ]);

  const character = useMemo(() => {
    if (view === 'general') {
      return generalCharacters.find((item) => item.id === characterId) ?? null;
    }
    if (view === 'collection') {
      return workCharacters.find((item) => item.id === characterId) ?? null;
    }
    return null;
  }, [view, generalCharacters, workCharacters, characterId]);

  const collection = useMemo(() => {
    if (view === 'general') {
      return (
        generalCollections.find((item) => item.id === collectionId) ?? generalCollections[0] ?? null
      );
    }
    if (view === 'collection') {
      return workCollectionsList.find((item) => item.id === collectionId) ?? null;
    }
    return null;
  }, [view, generalCollections, workCollectionsList, collectionId]);

  const defaultStateId = character?.defaultStateId ?? null;
  const selectedStateId =
    stateChoice?.characterId === characterId ? stateChoice.stateId : defaultStateId;
  useEffect(() => {
    if (!active || !projectId) return;
    publishCharacterPage({
      projectId,
      module: 'characters',
      section,
      ...(character
        ? { characterId: character.id, stateId: selectedStateId ?? character.defaultStateId }
        : {}),
    });
  }, [active, projectId, section, character, selectedStateId]);
  useEffect(() => {
    const watched = new Set([selectedStateId, defaultStateId]);
    const stops = Array.from(watched, (id) =>
      id ? onCharacterAssetsChanged(projectId, id, refreshStates) : undefined,
    );
    return () => stops.forEach((stop) => stop?.());
  }, [projectId, selectedStateId, defaultStateId, refreshStates]);
  const statesScopeRef = useRef('');
  const stateScopeRef = useRef('');
  useEffect(() => {
    const scopeKey = `${projectId}:${characterId ?? ''}`;
    if (!characterId || statesScopeRef.current !== scopeKey) {
      statesScopeRef.current = scopeKey;
      setStates([]);
    }
    if (!characterId) return;
    let live = true;
    void window.hairuiboAPI
      .listCharacterStates({ projectId, characterId })
      .then((answer) => {
        if (live) setStates(statesFrom(answer));
      })
      .catch((error: unknown) => {
        if (live) setStateError(describeIpcError(error));
      });
    return () => {
      live = false;
    };
  }, [projectId, characterId, syncVersion]);
  useEffect(() => {
    const scopeKey = `${projectId}:${selectedStateId ?? ''}`;
    if (selectedStateId === null || stateScopeRef.current !== scopeKey) {
      stateScopeRef.current = scopeKey;
      setState(null);
    }
    setStateError(null);
    if (selectedStateId === null) return;
    let live = true;
    window.hairuiboAPI
      .getCharacterState({ projectId, stateId: selectedStateId })
      .then((answer) => {
        if (live) setState(stateFrom(answer));
      })
      .catch((error: unknown) => {
        if (live) setStateError(describeIpcError(error));
      });
    return () => {
      live = false;
    };
  }, [projectId, selectedStateId, syncVersion]);

  const syncSelected = useCallback(async (): Promise<string> => {
    if (characterId === null) return '请先选择角色';
    const summary = await trackSave(syncCharacterExpressions(characterId));
    setSyncVersion((current) => current + 1);
    return describeSync(summary);
  }, [characterId, trackSave]);

  const closeDialog = useCallback((): void => setDialog(null), []);

  const workOf = useCallback(
    (id: string): WorkDto | null => works.find((work) => work.collectionId === id) ?? null,
    [works],
  );
  const collectionsOf = useCallback(
    (which: CharacterPlatform): readonly CharacterCollection[] =>
      workCollectionsList.filter((item) => item.platform === which),
    [workCollectionsList],
  );
  const platformCount = useCallback(
    (which: CharacterPlatform): number => collectionsOf(which).length,
    [collectionsOf],
  );
  const charactersOf = useCallback(
    (id: string): readonly Character[] => characters.filter((item) => item.collectionId === id),
    [characters],
  );
  const workCharactersOf = useCallback(
    (id: string): readonly Character[] => workCharacters.filter((item) => item.collectionId === id),
    [workCharacters],
  );

  const setU2Platform = useCallback((which: CharacterPlatform): void => {
    setU2PlatformState(which);
  }, []);

  const selectPlatform = useCallback((which: CharacterPlatform): void => {
    setU2PlatformState(which);
  }, []);

  const selectPack = useCallback((which: CharacterPlatform, packName: string): void => {
    setReturnGeneralCharacterId(null);
    setAppearanceTarget(null);
    setView('pack');
    setPlatform(which);
    setActivePackName(packName);
    setCollectionId(null);
    setCharacterId(null);
  }, []);

  const selectCollection = useCallback(
    (id: string, fromPackName?: string | null): void => {
      const target = workCollectionsList.find((item) => item.id === id);
      setReturnGeneralCharacterId(null);
      setAppearanceTarget(null);
      setView('collection');
      setPlatform(target?.platform ?? u2Platform);
      setActivePackName(fromPackName ?? null);
      setCollectionId(id);
      setCharacterId(null);
    },
    [workCollectionsList, u2Platform],
  );
  const selectCharacter = useCallback((id: string): void => setCharacterId(id), []);
  const openCollectionCharacter = useCallback(
    (targetColId: string, targetCharId: string): void => {
      const target = workCollectionsList.find((item) => item.id === targetColId);
      setReturnGeneralCharacterId(null);
      setAppearanceTarget(null);
      setView('collection');
      if (target?.platform) setPlatform(target.platform);
      setCollectionId(targetColId);
      setCharacterId(targetCharId);
      setSectionState('base');
    },
    [workCollectionsList],
  );
  const goUp = useCallback((): void => {
    if (characterId !== null) {
      setCharacterId(null);
    } else if (view === 'collection' && activePackName !== null) {
      setView('pack');
      setCollectionId(null);
    } else {
      setView('empty');
      setPlatform(null);
      setActivePackName(null);
      setCollectionId(null);
      setCharacterId(null);
    }
  }, [characterId, view, activePackName]);

  const announceWork = useCallback(
    (storyId?: string): void =>
      emitStructureChanged({
        projectId: workProjectId,
        ...(storyId ? { storyId } : {}),
        scope: 'work',
        source: 'characters',
      }),
    [workProjectId],
  );

  const createWorkForPlatform = useCallback(
    async (title: string, category?: CharacterPlatform): Promise<WorkDto> => {
      const targetCategory = category ?? u2Platform;
      // One work identity: a collection added here is a 作品 (Story + 作品集 work + this collection).
      const made = await trackSave(
        window.hairuiboAPI.createWork({
          projectId: workProjectId,
          title,
          category: targetCategory,
        }),
      );
      await reloadWork();
      announceWork(made.storyId);
      return made;
    },
    [workProjectId, u2Platform, trackSave, reloadWork, announceWork],
  );

  const createCollection = useCallback(
    async (name: string): Promise<void> => {
      await createWorkForPlatform(name, u2Platform);
    },
    [createWorkForPlatform, u2Platform],
  );

  const unboundWorksOf = useCallback(
    (which: CharacterPlatform): readonly WorkDto[] =>
      works.filter((item) => item.category === which && item.collectionId === null),
    [works],
  );

  const bindWork = useCallback(
    async (storyId: string): Promise<string | null> => {
      const target = works.find((item) => item.storyId === storyId);
      if (!target?.category) return null;
      await trackSave(
        window.hairuiboAPI.setWorkCategory({
          projectId: workProjectId,
          storyId,
          category: target.category,
        }),
      );
      const api = window.hairuiboAPI;
      const [colAnswer, charAnswer, workAnswer] = await Promise.all([
        api.listCharacterCollections({ projectId: workProjectId }),
        api.listCharactersByProject({ projectId: workProjectId }),
        api.listWorks({ projectId: workProjectId }),
      ]);
      const nextWorks = workAnswer.records;
      setWorkCollectionsList(collectionsFrom(colAnswer));
      setWorkCharacters(charactersFrom(charAnswer));
      setWorks(nextWorks);
      setWorkLoadedProjectId(workProjectId);
      announceWork(storyId);
      return nextWorks.find((item) => item.storyId === storyId)?.collectionId ?? null;
    },
    [workProjectId, works, trackSave, announceWork],
  );

  const renameCollection = useCallback(
    async (id: string, name: string): Promise<void> => {
      const updated = collectionFrom(
        await trackSave(
          window.hairuiboAPI.updateCharacterCollection({
            projectId: workProjectId,
            collectionId: id,
            name,
          }),
        ),
      );
      setWorkCollectionsList((current) => current.map((item) => (item.id === id ? updated : item)));
      // A bound collection renames its 作品 in the database; read the works again and tell the other modules.
      void window.hairuiboAPI
        .listWorks({ projectId: workProjectId })
        .then((answer) => {
          setWorks(answer.records);
          announceWork(answer.records.find((item) => item.collectionId === id)?.storyId);
        })
        .catch(() => undefined);
    },
    [workProjectId, trackSave, announceWork],
  );

  const deleteCollection = useCallback(
    async (id: string): Promise<void> => {
      // the author confirmed the warning, which lists the characters in it: they go with the collection
      await trackSave(
        window.hairuiboAPI.deleteCharacterCollection({
          projectId: workProjectId,
          collectionId: id,
          force: true,
        }),
      );
      setWorkCollectionsList((current) => current.filter((item) => item.id !== id));
      setWorkCharacters((current) => current.filter((item) => item.collectionId !== id));
      if (view === 'collection' && collectionId === id) {
        setCollectionId(null);
        setCharacterId(null);
      }
      void window.hairuiboAPI
        .listWorks({ projectId: workProjectId })
        .then((answer) => {
          setWorks(answer.records);
          announceWork();
        })
        .catch(() => undefined);
    },
    [workProjectId, view, collectionId, trackSave, announceWork],
  );

  const createCharacter = useCallback(
    async (name: string, initial?: CreateCharacterInitialInfo): Promise<void> => {
      const targetCollectionId = collection?.id ?? collectionId;
      if (targetCollectionId === null) return;
      const api = window.hairuiboAPI;
      const created = createdFrom(
        await trackSave(api.createCharacter({ projectId, collectionId: targetCollectionId, name })),
      );
      let nextCharacter = created.character;

      const cleanRoleLabel = !general ? (initial?.roleLabel?.trim() ?? '') : '';
      if (cleanRoleLabel) {
        const updated = characterFrom(
          await trackSave(
            api.updateCharacter({
              projectId,
              characterId: nextCharacter.id,
              roleLabel: cleanRoleLabel,
            }),
          ),
        );
        nextCharacter = updated;
      }

      const cleanAge = initial?.ageLabel?.trim() ?? '';
      const cleanBio = !general ? (initial?.biography?.trim() ?? '') : '';
      const cleanPersonality = !general ? (initial?.personality?.trim() ?? '') : '';
      const cleanGender = initial?.gender?.trim() ?? '';
      const cleanIdentity = !general ? (initial?.identity?.trim() ?? '') : '';
      const cleanHeight = initial?.height?.trim() ?? '';
      const cleanBodyType = initial?.bodyType?.trim() ?? '';
      const cleanFace = initial?.face?.trim() ?? '';
      const cleanVoiceTimbre = initial?.voiceTimbre?.trim() ?? '';
      const cleanAppearanceNotes = initial?.appearanceNotes?.trim() ?? '';
      const cleanCastingFit = general ? (initial?.castingFit?.trim() ?? '') : '';
      const profileFieldspatch: Record<string, string> = {
        ...(cleanGender ? { gender: cleanGender } : {}),
        ...(cleanIdentity ? { identity: cleanIdentity } : {}),
        ...(cleanHeight ? { height: cleanHeight } : {}),
        ...(cleanBodyType ? { bodyType: cleanBodyType } : {}),
        ...(cleanFace ? { face: cleanFace } : {}),
        ...(cleanVoiceTimbre ? { voiceTimbre: cleanVoiceTimbre } : {}),
      };
      let metadataPatch: string | undefined;
      if (cleanAppearanceNotes || cleanCastingFit) {
        let nextMeta: string = '{}';
        if (cleanAppearanceNotes) nextMeta = withCharacterLookNotes(nextMeta, cleanAppearanceNotes);
        if (cleanCastingFit) nextMeta = withIpCastingFit(nextMeta, cleanCastingFit);
        metadataPatch = nextMeta;
      }
      const hasStatePatch =
        Boolean(cleanAge) ||
        Boolean(cleanBio) ||
        Boolean(cleanPersonality) ||
        Boolean(metadataPatch) ||
        Object.keys(profileFieldspatch).length > 0;

      if (hasStatePatch && nextCharacter.defaultStateId) {
        await trackSave(
          api.updateCharacterState({
            projectId,
            stateId: nextCharacter.defaultStateId,
            ...(cleanAge ? { ageLabel: cleanAge } : {}),
            ...(cleanBio ? { coreBiographyOverride: cleanBio } : {}),
            ...(cleanPersonality ? { corePersonalityOverride: cleanPersonality } : {}),
            ...(metadataPatch ? { metadata: metadataPatch } : {}),
            ...(Object.keys(profileFieldspatch).length > 0
              ? { profileFields: profileFieldspatch }
              : {}),
          }),
        );
      }
      if (cleanIdentity) {
        nextCharacter = { ...nextCharacter, identity: cleanIdentity };
      }

      if (general) setGeneralCharacters((current) => [...current, nextCharacter]);
      else setWorkCharacters((current) => [...current, nextCharacter]);
      setCharacterId(nextCharacter.id);
      setSectionState('base');
    },
    [general, projectId, collection, collectionId, trackSave],
  );

  const renameCharacter = useCallback(
    async (id: string, name: string): Promise<void> => {
      const renamed = characterFrom(
        await trackSave(
          window.hairuiboAPI.renameCharacter({ projectId, characterId: id, newName: name }),
        ),
      );
      if (general) {
        setGeneralCharacters((current) =>
          current.map((item) => (item.id === renamed.id ? renamed : item)),
        );
      } else {
        setWorkCharacters((current) =>
          current.map((item) => (item.id === renamed.id ? renamed : item)),
        );
      }
    },
    [general, projectId, trackSave],
  );

  const copyCharacter = useCallback(
    async (id: string): Promise<string> => {
      const source = characters.find((item) => item.id === id);
      if (general) {
        // inside the 通用角色库: an independent copy beside the original
        const copy = copiedFrom(
          await trackSave(
            window.hairuiboAPI.copyCharacter({
              projectId,
              sourceCharacterId: id,
              newName: source ? `${source.name} 副本` : undefined,
            }),
          ),
        );
        setGeneralCharacters((current) => [...current, copy]);
        setCharacterId(copy.id);
        return copy.name;
      }
      // from a 作品: the copy is saved into the 通用角色库 (the 作品's own characters stay as they are)
      const target = await ensureGeneralCollection();
      const taken = charactersFrom(
        await window.hairuiboAPI.listCharactersByProject({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
      )
        .filter((item) => item.collectionId === target.id)
        .map((item) => item.name);
      const made = await trackSave(
        transferCharacter({
          fromProjectId: projectId,
          toProjectId: GENERAL_LIBRARY_PROJECT_ID,
          characterId: id,
          toCollectionId: target.id,
          takenNames: taken,
        }),
      );
      if (window.hairuiboAPI.transferCharacterBetweenProjects) {
        void window.hairuiboAPI
          .getCharacterWithStates({ projectId, characterId: id })
          .then((response) => {
            const updated = statesFrom(response);
            setStates((current) =>
              current.map((item) => updated.find((next) => next.id === item.id) ?? item),
            );
            setState((current) => updated.find((next) => next.id === current?.id) ?? current);
          })
          .catch(() => undefined);
      }
      return made.name;
    },
    [general, projectId, characters, trackSave],
  );

  const workCollections = useCallback(async (): Promise<readonly CharacterWorkTarget[]> => {
    const api = window.hairuiboAPI;
    const [answer, workAnswer] = await Promise.all([
      api.listCharacterCollections({ projectId: workProjectId }),
      api.listWorks({ projectId: workProjectId }),
    ]);
    const titles = new Map(
      workAnswer.records.map(({ collectionId, title }) => [collectionId, title]),
    );
    return collectionsFrom(answer)
      .map((item) => {
        const title = titles.get(item.id) ?? item.name;
        const part = readWorkPackPart(title);
        return {
          ...item,
          packName: part?.name ?? null,
          displayName: part
            ? `第${String(part.ordinal).padStart(2, '0')}部${part.subtitle ? '·' + part.subtitle : ''}`
            : title,
        };
      })
      .sort((left, right) =>
        left.displayName.localeCompare(right.displayName, 'zh-CN', { numeric: true }),
      );
  }, [workProjectId]);

  const importCharacter = useCallback(
    async (
      id: string,
      target: string | readonly string[],
      mode: CharacterIpMode = 'full_copy',
      options?: {
        readonly sourceGeneralStateId?: string;
        readonly inWorkName?: string;
        readonly inWorkRoleLabel?: string;
        readonly onExistingSameName?: CharacterIpSameNameStrategy;
      },
    ): Promise<string> => {
      const targetCollectionIds = typeof target === 'string' ? [target] : target;
      const ipc = window.hairuiboAPI.transferCharacterBetweenProjects;
      if (ipc) {
        const made = await trackSave(
          ipc({
            projectId: workProjectId,
            direction: 'to_work',
            characterId: id,
            targetCollectionIds,
            mode,
            ...(options?.sourceGeneralStateId
              ? { sourceGeneralStateId: options.sourceGeneralStateId }
              : {}),
            ...(options?.inWorkName?.trim() ? { inWorkName: options.inWorkName.trim() } : {}),
            ...(options?.inWorkRoleLabel?.trim()
              ? { inWorkRoleLabel: options.inWorkRoleLabel.trim() }
              : {}),
            ...(options?.onExistingSameName
              ? { onExistingSameName: options.onExistingSameName }
              : {}),
          }),
        );
        emitStructureChanged({ projectId: workProjectId, scope: 'work', source: 'characters' });
        if (general) {
          refreshStates();
          void reloadWork();
        } else {
          await reloadWork();
        }
        return made.copies[0]?.name ?? '';
      }
      const targetCollectionId = targetCollectionIds[0];
      if (!targetCollectionId) throw new Error('请选择目标合集。');
      const taken = charactersFrom(
        await window.hairuiboAPI.listCharactersByProject({ projectId: workProjectId }),
      )
        .filter((item) => item.collectionId === targetCollectionId)
        .map((item) => item.name);
      const made = await trackSave(
        transferCharacter({
          fromProjectId: GENERAL_LIBRARY_PROJECT_ID,
          toProjectId: workProjectId,
          characterId: id,
          toCollectionId: targetCollectionId,
          takenNames: taken,
        }),
      );
      // the other modules read the 作品's characters when they open; nothing is recreated here
      emitStructureChanged({ projectId: workProjectId, scope: 'work', source: 'characters' });
      void reloadWork();
      return made.name;
    },
    [workProjectId, trackSave, general, refreshStates, reloadWork],
  );

  const collectFromWork = useCallback(
    async (workCharacterId: string): Promise<string> => {
      if (!workProjectId) throw new Error('请先打开一个项目。');
      const target = await ensureGeneralCollection();
      const api = window.hairuiboAPI;
      let masterName: string;
      if (api.transferCharacterBetweenProjects) {
        const made = await trackSave(
          api.transferCharacterBetweenProjects({
            projectId: workProjectId,
            direction: 'to_general',
            characterId: workCharacterId,
            targetCollectionIds: [target.id],
            mode: 'skeleton_link',
          }),
        );
        masterName = made.copies[0]?.name ?? '';
      } else {
        const taken = charactersFrom(
          await api.listCharactersByProject({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
        )
          .filter((item) => item.collectionId === target.id)
          .map((item) => item.name);
        const made = await trackSave(
          transferCharacter({
            fromProjectId: workProjectId,
            toProjectId: GENERAL_LIBRARY_PROJECT_ID,
            characterId: workCharacterId,
            toCollectionId: target.id,
            takenNames: taken,
          }),
        );
        masterName = made.name;
      }
      await reloadGeneral();
      refreshStates();
      return masterName;
    },
    [workProjectId, trackSave, reloadGeneral, refreshStates],
  );

  const openGeneral = useCallback((): void => {
    setAppearanceTarget(null);
    setReturnGeneralCharacterId(null);
    setActivePackName(null);
    setSectionState((current) => (current === 'behavior' || current === 'tl' ? 'base' : current));
    setCharacterId(null);
    setView('general');
    void reloadGeneral();
  }, [reloadGeneral]);
  const closeGeneral = useCallback((): void => {
    setView((current) => {
      if (current !== 'general') return current;
      if (collectionId && workCollectionsList.some((c) => c.id === collectionId))
        return 'collection';
      if (activePackName) return 'pack';
      return 'empty';
    });
  }, [collectionId, workCollectionsList, activePackName]);
  const showGeneralOverview = useCallback((): void => setCharacterId(null), []);
  const openIpAppearance = useCallback(
    (entry: CharacterIpAppearance): void => {
      if (entry.projectId !== workProjectId) return;
      if (general && characterId) {
        setReturnGeneralCharacterId(characterId);
      }
      const owner = workCollectionsList.find((item) => item.id === entry.collectionId);
      if (owner && workLoadedProjectId === workProjectId) {
        const ownerPlatform = owner.platform ?? 'MOVIE';
        const ownerWork = works.find((w) => w.collectionId === owner.id);
        const ownerPack = ownerWork ? (readWorkPackPart(ownerWork.title)?.name ?? null) : null;
        setU2PlatformState(ownerPlatform);
        setPlatform(ownerPlatform);
        setActivePackName(ownerPack);
        setCollectionId(owner.id);
        setCharacterId(
          workCharacters.some((item) => item.id === entry.characterId) ? entry.characterId : null,
        );
        setSectionState('base');
        setView('collection');
        return;
      }
      setAppearanceTarget(entry);
      setView('collection');
    },
    [
      workProjectId,
      general,
      characterId,
      workCollectionsList,
      workLoadedProjectId,
      works,
      workCharacters,
    ],
  );
  const returnToGeneralMaster = useCallback((): void => {
    const targetId = returnGeneralCharacterId;
    setReturnGeneralCharacterId(null);
    setAppearanceTarget(null);
    if (targetId) setPendingGeneralCharacterId(targetId);
    setSectionState('base');
    setView('general');
    void reloadGeneral();
  }, [returnGeneralCharacterId, reloadGeneral]);

  const checkDelete = useCallback(
    async (id: string): Promise<CharacterDeleteGuardResult> =>
      deleteGuardFrom(
        await window.hairuiboAPI.checkCharacterDeleteGuard({ projectId, characterId: id }),
      ),
    [projectId],
  );

  const deleteCharacter = useCallback(
    async (id: string, force: boolean): Promise<void> => {
      await trackSave(window.hairuiboAPI.deleteCharacter({ projectId, characterId: id, force }));
      if (general) {
        setGeneralCharacters((current) => current.filter((item) => item.id !== id));
      } else {
        setWorkCharacters((current) => current.filter((item) => item.id !== id));
      }
      setCharacterId((current) => (current === id ? null : current));
    },
    [general, projectId, trackSave],
  );

  const updateRoleLabel = useCallback(
    async (characterId: string, value: string): Promise<void> => {
      if (readOnly) return;
      const text = value.trim();
      if ([...text].length > LABEL_MAX) throw new Error(`角色标签最多 ${LABEL_MAX} 个字符。`);
      const updated = characterFrom(
        await trackSave(
          window.hairuiboAPI.updateCharacter({ projectId, characterId, roleLabel: text || null }),
        ),
      );
      if (general) {
        setGeneralCharacters((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else {
        setWorkCharacters((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      }
    },
    [general, projectId, readOnly, trackSave],
  );

  const updateCharacterTags = useCallback(
    async (
      targetCharacterId: string,
      input: {
        readonly roleLabel: string;
        readonly identity?: string | null;
        readonly tagMeta?: CharacterTagMeta | null;
      },
    ): Promise<void> => {
      if (readOnly) return;
      const roleText = input.roleLabel.trim();
      if ([...roleText].length > LABEL_MAX) throw new Error(`角色标签最多 ${LABEL_MAX} 个字符。`);
      const api = window.hairuiboAPI;
      const target = characters.find((item) => item.id === targetCharacterId);
      let updated = characterFrom(
        await trackSave(
          api.updateCharacter({
            projectId,
            characterId: targetCharacterId,
            roleLabel: roleText || null,
          }),
        ),
      );

      let nextIdentity: string | null | undefined = updated.identity;
      let nextTagMeta: CharacterTagMeta | null | undefined = updated.tagMeta;

      const shouldWriteState = input.identity !== undefined || input.tagMeta !== undefined;
      if (shouldWriteState && target?.defaultStateId) {
        let baseState =
          states.find((item) => item.id === target.defaultStateId) ??
          (state?.id === target.defaultStateId ? state : undefined);
        if (!baseState) {
          try {
            baseState = stateFrom(
              await api.getCharacterState({ projectId, stateId: target.defaultStateId }),
            );
          } catch {
            baseState = undefined;
          }
        }
        const identityPatch =
          input.identity !== undefined ? input.identity?.trim() || null : undefined;
        const normalizedMeta =
          input.tagMeta !== undefined ? normalizeCharacterTagMeta(input.tagMeta) : undefined;
        const existingMeta = characterTagMetaFromMetadata(baseState?.metadata ?? null);
        const existingIdentity =
          baseState?.profileFields?.['identity']?.trim() || target.identity || null;

        const metadataChanged =
          normalizedMeta !== undefined &&
          JSON.stringify(normalizedMeta) !== JSON.stringify(existingMeta);
        const identityChanged = identityPatch !== undefined && identityPatch !== existingIdentity;

        if (metadataChanged || identityChanged) {
          const stateUpdate = await trackSave(
            api.updateCharacterState({
              projectId,
              stateId: target.defaultStateId,
              ...(identityChanged ? { profileFields: { identity: identityPatch ?? null } } : {}),
              ...(metadataChanged
                ? { metadata: withCharacterTagMeta(baseState?.metadata ?? null, normalizedMeta) }
                : {}),
            }),
          );
          const nextDefaultState = stateFrom(stateUpdate);
          setState((current) => (current?.id === nextDefaultState.id ? nextDefaultState : current));
          setStates((items) =>
            items.map((item) => (item.id === nextDefaultState.id ? nextDefaultState : item)),
          );
          nextIdentity = nextDefaultState.profileFields?.['identity']?.trim() || null;
          nextTagMeta = characterTagMetaFromMetadata(nextDefaultState.metadata);
        } else {
          if (identityPatch !== undefined) nextIdentity = identityPatch;
          if (normalizedMeta !== undefined) nextTagMeta = normalizedMeta;
        }
      }

      updated = {
        ...updated,
        ...(nextIdentity ? { identity: nextIdentity } : {}),
        ...(nextTagMeta ? { tagMeta: nextTagMeta } : {}),
      };
      if (input.identity !== undefined && !nextIdentity && 'identity' in updated) {
        const { identity: _dropped, ...rest } = updated;
        updated = rest;
      }
      if (input.tagMeta !== undefined && !nextTagMeta && 'tagMeta' in updated) {
        const { tagMeta: _dropped, ...rest } = updated;
        updated = rest;
      }

      const applyCharUpdate = (
        updater: (current: readonly Character[]) => readonly Character[],
      ) => {
        if (general) setGeneralCharacters(updater);
        else setWorkCharacters(updater);
      };
      applyCharUpdate((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    },
    [characters, general, projectId, readOnly, state, states, trackSave],
  );

  const saveField = useCallback(
    async (field: FieldDef, value: string): Promise<void> => {
      // A read-only project is never written to (the main process refuses as well).
      if (readOnly || character === null || state === null) return;
      const api = window.hairuiboAPI;
      const text = value.trim();
      const store = field.store;
      if (store.kind === 'name') {
        await renameCharacter(character.id, text);
        return;
      }
      if (store.kind === 'label') {
        await updateRoleLabel(character.id, text);
        return;
      }
      const patch =
        store.kind === 'state'
          ? { [store.key]: text === '' ? null : text }
          : { profileFields: { [store.key]: text === '' ? null : text } };
      const next = stateFrom(
        await trackSave(api.updateCharacterState({ projectId, stateId: state.id, ...patch })),
      );
      setState(next);
      setStates((items) => items.map((item) => (item.id === next.id ? next : item)));
      if (
        store.kind === 'profile' &&
        store.key === 'identity' &&
        next.id === character.defaultStateId
      ) {
        const nextIdentity = text === '' ? null : text;
        const applyIdentity = (current: readonly Character[]) =>
          current.map((item) => {
            if (item.id !== character.id) return item;
            if (nextIdentity) return { ...item, identity: nextIdentity };
            const { identity: _dropped, ...rest } = item;
            return rest;
          });
        if (general) setGeneralCharacters(applyIdentity);
        else setWorkCharacters(applyIdentity);
      }
    },
    [general, projectId, readOnly, character, state, trackSave, renameCharacter, updateRoleLabel],
  );

  const saveActionLinks = useCallback(
    async (patch: CharacterActionLinkPatch): Promise<void> => {
      if (state === null) return;
      const next = stateFrom(
        await trackSave(
          window.hairuiboAPI.updateCharacterState({
            projectId,
            stateId: state.id,
            actionLinks: patch,
          }),
        ),
      );
      setState(next);
      setStates((items) => items.map((item) => (item.id === next.id ? next : item)));
    },
    [projectId, state, trackSave],
  );

  const saveStateMetadataById = useCallback(
    async (targetStateId: string, metadata: string): Promise<void> => {
      const next = stateFrom(
        await trackSave(
          window.hairuiboAPI.updateCharacterState({
            projectId,
            stateId: targetStateId,
            metadata,
          }),
        ),
      );
      setState((current) => (current?.id === next.id ? next : current));
      setStates((items) => items.map((item) => (item.id === next.id ? next : item)));
    },
    [projectId, trackSave],
  );

  const saveStateMetadata = useCallback(
    async (metadata: string): Promise<void> => {
      if (state === null) return;
      await saveStateMetadataById(state.id, metadata);
    },
    [state, saveStateMetadataById],
  );

  const value = useMemo<CharactersValue>(
    () => ({
      projectId,
      readOnly,
      view,
      general,
      u2Platform,
      setU2Platform,
      workProjectId,
      workReadOnly,
      returnGeneralCharacterId,
      openGeneral,
      closeGeneral,
      returnToGeneralMaster,
      openIpAppearance,
      showGeneralOverview,
      collectFromWork,
      workCollections,
      importCharacter,
      phase,
      message,
      collections,
      characters,
      platform,
      activePackName,
      setActivePackName,
      collection,
      character,
      section,
      state,
      stateError,
      states,
      selectState,
      refreshStates,
      saveStatus,
      dialog,
      openDialog: setDialog,
      closeDialog,
      syncVersion,
      syncSelected,
      workOf,
      collectionsOf,
      platformCount,
      charactersOf,
      workCharactersOf,
      selectPlatform,
      selectPack,
      selectCollection,
      selectCharacter,
      openCollectionCharacter,
      goUp,
      setSection: setSectionState,
      reload,
      createCollection,
      createWorkForPlatform,
      unboundWorksOf,
      bindWork,
      renameCollection,
      deleteCollection,
      createCharacter,
      renameCharacter,
      updateRoleLabel,
      updateCharacterTags,
      copyCharacter,
      checkDelete,
      deleteCharacter,
      saveField,
      saveActionLinks,
      saveStateMetadata,
      saveStateMetadataById,
      navigate,
      trackSave,
    }),
    [
      projectId,
      readOnly,
      view,
      general,
      u2Platform,
      setU2Platform,
      workProjectId,
      workReadOnly,
      returnGeneralCharacterId,
      openGeneral,
      closeGeneral,
      returnToGeneralMaster,
      openIpAppearance,
      showGeneralOverview,
      collectFromWork,
      workCollections,
      importCharacter,
      phase,
      message,
      collections,
      characters,
      platform,
      activePackName,
      collection,
      character,
      section,
      state,
      stateError,
      states,
      selectState,
      refreshStates,
      saveStatus,
      dialog,
      closeDialog,
      syncVersion,
      syncSelected,
      workOf,
      collectionsOf,
      platformCount,
      charactersOf,
      workCharactersOf,
      selectPlatform,
      selectPack,
      selectCollection,
      selectCharacter,
      openCollectionCharacter,
      goUp,
      reload,
      createCollection,
      createWorkForPlatform,
      unboundWorksOf,
      bindWork,
      renameCollection,
      deleteCollection,
      createCharacter,
      renameCharacter,
      updateRoleLabel,
      updateCharacterTags,
      copyCharacter,
      checkDelete,
      deleteCharacter,
      saveField,
      saveActionLinks,
      saveStateMetadata,
      saveStateMetadataById,
      navigate,
      trackSave,
    ],
  );

  return <CharactersContext.Provider value={value}>{children}</CharactersContext.Provider>;
}

export function useCharacters(): CharactersValue {
  const value = useContext(CharactersContext);
  if (!value) throw new Error('useCharacters must be used inside CharactersProvider');
  return value;
}

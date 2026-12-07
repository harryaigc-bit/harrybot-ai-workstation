import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import type { PortfolioWorkspaceState } from '@hairuibo/portfolio-domain';
import type { PortfolioStore } from './portfolio-store';

export async function initializePortfolio(
  store: PortfolioStore,
  current: () => boolean,
): Promise<void> {
  const [project, recent] = await Promise.all([
    store.api.getCurrentProjectContext(),
    store.api.listRecentProjects({}),
  ]);
  if (!current()) return;
  store.update({ project, recent: recent.projects });
  if (!project) return;
  const [loaded, saved, models] = await Promise.all([
    store.api.portfolio.LOAD(store.scope()),
    store.api.portfolio.WORKSPACE_LOAD({ ...store.scope(), latest: true }),
    store.api.promptWorkspace.MODEL_OPTIONS(store.scope()).catch(() => null),
  ]);
  if (!current()) return;
  store.workspaceRevision = saved?.revision ?? 0;
  store.sourceVersion = loaded.sourceVersion;
  store.update({
    production: loaded.production,
    sources: loaded.sources,
    navigation: saved?.state ?? createPortfolioWorkspace(project.projectId),
    models,
    saveStatus: loaded.production ? 'saved' : 'idle',
  });
  await store.readSegment();
}
export async function navigatePortfolio(
  store: PortfolioStore,
  patch: Partial<PortfolioWorkspaceState>,
): Promise<void> {
  const current = store.getState(),
    project = current.project;
  if (!project || !current.navigation) return;
  const previous = current.navigation;
  const workId = patch.workId === undefined ? previous.workId : patch.workId;
  const divisionId =
    patch.actOrEpisodeId === undefined ? previous.actOrEpisodeId : patch.actOrEpisodeId;
  const same = previous.workId === workId && previous.actOrEpisodeId === divisionId;
  if (!same) await store.flushNavigation(true);
  const saved = same
    ? null
    : await store.api.portfolio.WORKSPACE_LOAD({
        ...store.scope(),
        ...(workId ? { workId } : {}),
        ...(divisionId ? { actOrEpisodeId: divisionId } : {}),
      });
  if (store.getState().project?.sessionId !== project.sessionId) return;
  if (!same) store.workspaceRevision = saved?.revision ?? 0;
  const navigation = {
    ...(same
      ? previous
      : (saved?.state ?? createPortfolioWorkspace(project.projectId, workId, divisionId))),
    ...patch,
  };
  navigation.platform =
    current.production?.state.works.find((item) => item.id === workId)?.kind ??
    patch.platform ??
    previous.platform;
  if (!navigation.selectedSegmentId && divisionId)
    navigation.selectedSegmentId =
      current.production?.state.segments
        .filter((item) => item.actOrEpisodeId === divisionId && item.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order)[0]?.id ?? null;
  store.update({ navigation, segmentView: null, draft: null });
  if (!project.readOnly) {
    await store.saveNavigation(navigation);
  }
  await store.readSegment();
}

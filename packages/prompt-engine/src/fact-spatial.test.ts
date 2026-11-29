import { expect, it } from 'vitest';
import {
  SpatialAnchorService,
  SpatialAnchorRepository,
  LocationRepository,
  BlockingPresetService,
  BlockingPresetRepository,
  SceneEnvironmentStateService,
  SceneEnvironmentStateRepository,
  WorldMapService,
  PlaceService,
  RouteService,
} from '@hairuibo/database';
import { SceneService, StorySceneServiceLookupAdapter } from '@hairuibo/story-engine';
import { CharacterService } from '@hairuibo/character-core';
import { usePromptFactFixture } from './testing/fact-fixture';
import { readPromptFacts, projectPromptFacts } from './index';

const fixture = usePromptFactFixture();

it('preserves actual local coordinates, ordered map waypoints, nullable scale and relationship prose without inventing Core slots', async () => {
  const db = fixture.projectDb;
  const locationRepo = new LocationRepository(db);
  const anchors = new SpatialAnchorService({ locationRepo, repo: new SpatialAnchorRepository(db) });
  const anchor = anchors.createAnchor({
    projectId: fixture.projectId,
    locationId: fixture.location.id,
    name: '门口',
    type: 'DOOR',
    position: { x: 1, y: 2, z: 0.5 },
    orientation: { yaw: 30, pitch: 0, roll: 0 },
  });
  const blocking = new BlockingPresetService({
    locationRepo,
    repo: new BlockingPresetRepository(db),
  });
  const preset = blocking.createBlockingPreset({
    projectId: fixture.projectId,
    locationId: fixture.location.id,
    name: '等待走位',
  });
  const environments = new SceneEnvironmentStateService({
    locationRepo,
    repo: new SceneEnvironmentStateRepository(db),
    sceneLookup: new StorySceneServiceLookupAdapter(new SceneService(db)),
  });
  const environment = environments.createState({
    projectId: fixture.projectId,
    sceneId: fixture.scene.id,
    locationId: fixture.location.id,
    timeOfDay: 'NIGHT',
    atmosphere: '',
  });
  const map = new WorldMapService(db).createWorldMap({
    projectId: fixture.projectId,
    name: '未标定地图',
    extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
  });
  const places = new PlaceService(db);
  const place = places.createPlace({
    projectId: fixture.projectId,
    worldMapId: map.id,
    name: '雨棚',
    position: { x: 1, y: 2 },
  });
  const routes = new RouteService(db);
  const route = routes.createHandDrawnRoute({
    projectId: fixture.projectId,
    worldMapId: map.id,
    name: '回家',
    waypoints: [{ position: { x: 1, y: 2 } }, { position: { x: 3, y: 4 } }],
  }).route;
  const characters = new CharacterService(db);
  characters.updateState(fixture.projectId, fixture.state.id, {
    baseRelationshipNotesOverride: '对方是旧友；没有关系图',
  });
  const readers = {
    ...fixture.readers,
    environment: (id: string, projectId: string) => environments.getStateForScene(id, projectId),
    anchor: (id: string, projectId: string) => anchors.getAnchor(id, projectId),
    blocking: (id: string, projectId: string) => blocking.getBlockingPresetDetail(id, projectId),
    place: (id: string, projectId: string) => places.getPlace(id, projectId),
    route: (id: string, projectId: string) => routes.getRoute(id, projectId),
  };
  const selection = {
    ...fixture.selection,
    anchorIds: [anchor.id],
    blockingPresetIds: [preset.id],
    placeIds: [place.id],
    routeIds: [route.id],
  };
  const facts = await readPromptFacts(fixture.projectId, selection, readers);
  expect(facts.anchors[0]?.value).toEqual(anchor);
  expect(facts.anchors[0]?.source.units).toEqual({
    coordinates: 'local_meters',
    orientation: 'degrees',
  });
  expect(facts.environment?.value).toEqual(environment);
  expect(facts.blocking[0]?.value).toEqual(preset);
  expect(facts.places[0]?.value).toEqual(place);
  expect(facts.routes[0]?.value.waypoints.map((waypoint) => waypoint.position.x)).toEqual([1, 3]);
  expect(map.scale).toBeNull();
  expect(facts.routes[0]?.value.route.distanceMeters).toBe(route.distanceMeters);
  expect(facts.characters[0]?.value.effective.baseRelationshipNotes).toBe('对方是旧友；没有关系图');
  const projection = projectPromptFacts(facts);
  expect(projection.gaps.map((gap) => gap.field)).toEqual(
    expect.arrayContaining([
      'anchors.coordinates',
      'blocking.choreography',
      'places.coordinates',
      'routes.waypoints',
      'environment.full',
      'characters.relationships',
    ]),
  );
  await expect(
    readPromptFacts(
      fixture.projectId,
      { ...selection, requiredFacts: ['anchors.coordinates'] },
      readers,
    ),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0003' });
});

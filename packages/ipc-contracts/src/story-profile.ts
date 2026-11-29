/**
 * Story profile IPC contracts — Pre-M14 G-11.
 *
 * Validated persistence for the approved writing-desk fields that the Story tables have no
 * column for: the story's 主题 / 核心冲突 / 目标时长 / 目标集数 / 目标观众 and a scene's 场景目的.
 * Stored in the Project database (the `metadata` JSON of t_story / t_story_scene) by
 * StoryProfileService; every other key of that metadata is kept as written.
 *
 * Every request names the Project and must match the open Project; the sender must be an
 * application window; writes are refused for a read-only Project; errors are Chinese.
 */

export const STORY_PROFILE_CHANNELS = {
  GET: 'hairuibo:story:profile-get',
  SET: 'hairuibo:story:profile-set',
  SCENE_PURPOSE_GET: 'hairuibo:story:scene-purpose-get',
  SCENE_PURPOSE_SET: 'hairuibo:story:scene-purpose-set',
  BEAT_TITLE_LIST: 'hairuibo:story:beat-title-list',
  BEAT_TITLE_SET: 'hairuibo:story:beat-title-set',
  CAST_LIST: 'hairuibo:story:cast-list',
  CAST_ADD: 'hairuibo:story:cast-add',
  CAST_UPDATE: 'hairuibo:story:cast-update',
  CAST_REMOVE: 'hairuibo:story:cast-remove',
} as const;

export const STORY_PROFILE_WRITE_CHANNELS: readonly string[] = [
  STORY_PROFILE_CHANNELS.SET,
  STORY_PROFILE_CHANNELS.SCENE_PURPOSE_SET,
  STORY_PROFILE_CHANNELS.BEAT_TITLE_SET,
  STORY_PROFILE_CHANNELS.CAST_ADD,
  STORY_PROFILE_CHANNELS.CAST_UPDATE,
  STORY_PROFILE_CHANNELS.CAST_REMOVE,
];

export interface StoryProfileDto {
  readonly storyId: string;
  readonly theme: string | null;
  readonly coreConflict: string | null;
  /** Target running time of the whole story, in minutes. */
  readonly targetDurationMinutes: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetAudience: string | null;
  readonly updatedAt: string;
}

export interface StoryProfileGetRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/** Fields that are not sent keep their value; null clears one. */
export interface StoryProfileSetRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly theme?: string | null;
  readonly coreConflict?: string | null;
  readonly targetDurationMinutes?: number | null;
  readonly targetEpisodeCount?: number | null;
  readonly targetAudience?: string | null;
}

export interface ScenePurposeDto {
  readonly sceneId: string;
  readonly purpose: string | null;
  readonly updatedAt: string;
}

export interface ScenePurposeGetRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

export interface ScenePurposeSetRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly purpose: string | null;
}

export interface BeatTitleDto {
  readonly beatId: string;
  readonly title: string | null;
  readonly updatedAt: string;
}

export interface BeatTitleListRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

export interface BeatTitleSetRequest {
  readonly projectId: string;
  readonly beatId: string;
  readonly title: string | null;
}

export interface CastSceneDto {
  readonly sceneId: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  /** 1-based position among the story's scenes. */
  readonly order: number;
}

import type { CharacterTagMeta } from '@hairuibo/shared-types';

/** A library character in a story, with the author's story-side notes. */
export interface CastMemberDto {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  /** From the library character (single source of the name and 身份标签). */
  readonly name: string;
  readonly roleLabel: string | null;
  readonly identity?: string | null;
  readonly tagMeta?: CharacterTagMeta | null;
  /** 故事定位 */
  readonly positioning: string | null;
  /** 在故事中的目标 */
  readonly goal: string | null;
  /** 关联场次: the story's scenes that reference this character, in story order. */
  readonly scenes: readonly CastSceneDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CastListRequest {
  readonly projectId: string;
  readonly storyId: string;
}

export interface CastAddRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  readonly positioning?: string | null;
  readonly goal?: string | null;
}

/** Fields that are not sent keep their value; null clears one. */
export interface CastUpdateRequest {
  readonly projectId: string;
  readonly castId: string;
  readonly positioning?: string | null;
  readonly goal?: string | null;
}

export interface CastRemoveRequest {
  readonly projectId: string;
  readonly castId: string;
}

export interface BeatTitleListResponse {
  readonly records: readonly BeatTitleDto[];
}

export interface CastListResponse {
  readonly records: readonly CastMemberDto[];
}

export interface CastRemoveResponse {
  readonly removed: boolean;
}

export interface StoryProfileIpcRequestMap {
  'hairuibo:story:profile-get': StoryProfileGetRequest;
  'hairuibo:story:profile-set': StoryProfileSetRequest;
  'hairuibo:story:scene-purpose-get': ScenePurposeGetRequest;
  'hairuibo:story:scene-purpose-set': ScenePurposeSetRequest;
  'hairuibo:story:beat-title-list': BeatTitleListRequest;
  'hairuibo:story:beat-title-set': BeatTitleSetRequest;
  'hairuibo:story:cast-list': CastListRequest;
  'hairuibo:story:cast-add': CastAddRequest;
  'hairuibo:story:cast-update': CastUpdateRequest;
  'hairuibo:story:cast-remove': CastRemoveRequest;
}

export interface StoryProfileIpcResponseMap {
  'hairuibo:story:profile-get': StoryProfileDto;
  'hairuibo:story:profile-set': StoryProfileDto;
  'hairuibo:story:scene-purpose-get': ScenePurposeDto;
  'hairuibo:story:scene-purpose-set': ScenePurposeDto;
  'hairuibo:story:beat-title-list': BeatTitleListResponse;
  'hairuibo:story:beat-title-set': BeatTitleDto;
  'hairuibo:story:cast-list': CastListResponse;
  'hairuibo:story:cast-add': CastMemberDto;
  'hairuibo:story:cast-update': CastMemberDto;
  'hairuibo:story:cast-remove': CastRemoveResponse;
}

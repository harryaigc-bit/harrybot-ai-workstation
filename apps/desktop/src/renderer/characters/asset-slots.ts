/**
 * The ten 角色资产 slots of the frozen design and the Character Engine role each one is stored under
 * (a reference from the character's state to a project Asset; the file itself belongs to the Asset
 * Engine and is never copied or deleted from here).
 */
import type { IconName } from '../shell/icons.data';

export interface AssetSlot {
  readonly label: string;
  readonly role: string;
  readonly icon: IconName;
}

export const ASSET_SLOTS: readonly AssetSlot[] = [
  { label: '正面', role: 'PORTRAIT', icon: 'image' },
  { label: '背面', role: 'BACK_VIEW', icon: 'image' },
  { label: '全身', role: 'FULL_BODY', icon: 'image' },
  { label: '侧面', role: 'SIDE_VIEW', icon: 'image' },
  { label: '面部特写', role: 'FACE_CLOSEUP', icon: 'image' },
  { label: '三视图', role: 'TURNAROUND', icon: 'layers' },
  { label: '服装图', role: 'OUTFIT_DETAIL', icon: 'image' },
  { label: '道具 / 物品图', role: 'PROP', icon: 'cube' },
  { label: '场景图', role: 'BACKGROUND', icon: 'scene' },
  { label: '声纹图', role: 'VOICEPRINT', icon: 'audio' },
  { label: '音频', role: 'VOICE_SAMPLE', icon: 'audio' },
  { label: '视频参考', role: 'VIDEO_REFERENCE', icon: 'video' },
];

export const CHARACTER_DOMAIN = 'CHARACTER';
export const CHARACTER_STATE_TARGET = 'CHARACTER_STATE';
export const CHARACTER_AVATAR_ROLE = 'AVATAR';

/** Cards of the 资料 tab: one per file attached to a research note (plus text-only research notes). */
import type { WritingNoteDto } from '@hairuibo/ipc-contracts';
import type { IconName } from '../../shell/icons.data';

export type AssetFilter = 'all' | '图片' | '音频' | '视频' | '参考资料';

export const ASSET_FILTERS: readonly {
  readonly id: AssetFilter;
  readonly label: string;
  readonly icon: IconName;
}[] = [
  { id: 'all', label: '全部', icon: 'list' },
  { id: '图片', label: '图片', icon: 'image' },
  { id: '音频', label: '音频', icon: 'audio' },
  { id: '视频', label: '视频', icon: 'video' },
  { id: '参考资料', label: '参考资料', icon: 'file' },
];

export interface AssetCard {
  readonly key: string;
  readonly noteId: string;
  /** The reference to detach; null for a research note that has no file. */
  readonly referenceId: string | null;
  readonly assetId: string | null;
  readonly body: string;
  readonly name: string;
  readonly kind: Exclude<AssetFilter, 'all'>;
  readonly mimeType: string | null;
  readonly sizeBytes: number | null;
  /** How many files the card's note holds (a card is removed with its note when it is the only one). */
  readonly siblings: number;
}

export function kindOfMime(mimeType: string): Exclude<AssetFilter, 'all'> {
  if (mimeType.startsWith('image/')) return '图片';
  if (mimeType.startsWith('audio/')) return '音频';
  if (mimeType.startsWith('video/')) return '视频';
  return '参考资料';
}

export const ICON_OF_KIND: Readonly<Record<Exclude<AssetFilter, 'all'>, IconName>> = {
  图片: 'image',
  音频: 'audio',
  视频: 'video',
  参考资料: 'file',
};

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function cardsOf(notes: readonly WritingNoteDto[]): readonly AssetCard[] {
  return notes.flatMap((note): AssetCard[] => {
    if (note.attachments.length === 0) {
      return [
        {
          key: note.id,
          noteId: note.id,
          referenceId: null,
          assetId: null,
          body: note.body,
          name: note.title ?? '（未命名资料）',
          kind: '参考资料',
          mimeType: null,
          sizeBytes: null,
          siblings: 0,
        },
      ];
    }
    return note.attachments.map((attachment) => ({
      key: attachment.referenceId,
      noteId: note.id,
      referenceId: attachment.referenceId,
      assetId: attachment.assetId,
      body: note.body,
      name: attachment.assetName,
      kind: kindOfMime(attachment.mimeType),
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      siblings: note.attachments.length,
    }));
  });
}

import type { MediaService } from '../media/media.service';

/** Un annonceur ne peut diffuser que ses propres fichiers. */
export const ownsAsset = (url: string | undefined | null, userId: string) =>
  !url || !url.startsWith('tigris://') || url.startsWith(`tigris://users/${userId}/`);

export function readableAsset(url: string | null, ownerId: string, media?: MediaService): string | null {
  if (!url || !url.startsWith('tigris://')) return url;
  return media && ownsAsset(url, ownerId) ? media.readUrl(url.slice('tigris://'.length)) : null;
}

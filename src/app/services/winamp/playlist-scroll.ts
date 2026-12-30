const PLAYLIST_BASE_HEIGHT = 58;
const PLAYLIST_RESIZE_SEGMENT_HEIGHT = 29;
const TRACK_HEIGHT = 13;

/** How many playlist rows fit in a playlist window of the given size segment. */
export function visiblePlaylistRows(sizeY: number): number {
  return Math.floor(
    (PLAYLIST_BASE_HEIGHT + PLAYLIST_RESIZE_SEGMENT_HEIGHT * sizeY) /
      TRACK_HEIGHT,
  );
}

/** The furthest top row for a playlist, given its track count and window size. */
export function maxPlaylistScrollOffset(
  trackCount: number,
  sizeY: number,
): number {
  return Math.max(0, trackCount - visiblePlaylistRows(sizeY));
}

/** Clamps a row offset to the reachable range. */
export function clampPlaylistScrollOffset(
  offset: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  return Math.min(max, Math.max(0, offset));
}

/** Converts a top-row offset into Webamp's 0–100 scroll percentage. */
export function playlistScrollPositionForOffset(
  offset: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  return max === 0 ? 0 : (offset / max) * 100;
}

/** Converts Webamp's 0–100 scroll percentage back into a top-row offset. */
export function playlistScrollOffsetForPosition(
  position: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  if (max === 0) return 0;
  return clampPlaylistScrollOffset(
    Math.round((position / 100) * max),
    trackCount,
    sizeY,
  );
}

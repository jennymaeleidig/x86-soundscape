import type { NowPlaying } from './kinds';
import type { StreamPosition } from './stream-clock';

/** One live Now Playing change placed on the Stream clock's live timeline. */
export interface TimelineEntry {
  readonly at: StreamPosition;
  readonly reading: NowPlaying;
}

/** Whether two readings show the same artist and title. */
export function sameReading(
  a: NowPlaying | undefined,
  b: NowPlaying | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.artist === b.artist && a.title === b.title;
}

/**
 * The time-ordered record of Now Playing changes during a tune, keyed by the
 * live stream position where each aired. Repeating the same reading adds no
 * entry; the timeline only holds real changes.
 */
export class MetadataTimeline {
  private entries: TimelineEntry[] = [];

  /** Records a reading at the live position, returning whether it changed. */
  record(at: StreamPosition, reading: NowPlaying): boolean {
    const last = this.entries.at(-1);
    if (last && sameReading(last.reading, reading)) {
      return false;
    }
    this.entries.push({ at, reading });
    return true;
  }

  /** The latest reading at or before the given Stream clock position. */
  readingAt(position: StreamPosition): NowPlaying | undefined {
    let selected: NowPlaying | undefined;
    for (const entry of this.entries) {
      if (entry.at <= position) {
        selected = entry.reading;
      } else {
        break;
      }
    }
    return selected;
  }

  /** The earliest entry still ahead of the given Stream clock position. */
  nextAfter(position: StreamPosition): TimelineEntry | undefined {
    return this.entries.find((entry) => entry.at > position);
  }

  clear(): void {
    this.entries = [];
  }
}

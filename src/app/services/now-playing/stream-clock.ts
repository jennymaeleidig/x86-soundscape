/**
 * The listener's position in a Station's live stream: it advances with wall
 * time while playing and freezes while paused. The live stream position keeps
 * advancing regardless; the difference between them is the pause offset.
 */
export class StreamClock {
  private startedAt: number;
  private pausedSince: number | undefined;
  private accumulatedPaused = 0;

  constructor(private readonly now: () => number = () => Date.now()) {
    this.startedAt = this.now();
  }

  /** Whether the Stream clock is frozen for a pause. */
  get paused(): boolean {
    return this.pausedSince !== undefined;
  }

  /** Wall time since the tune began; advances regardless of Playback state. */
  livePosition(): number {
    return this.now() - this.startedAt;
  }

  /** The audio's position in the stream: live position less paused time. */
  position(): number {
    const at = this.pausedSince ?? this.now();
    return at - this.startedAt - this.accumulatedPaused;
  }

  /** Freeze at the current position; calling it again while paused is a no-op. */
  pause(): void {
    if (this.pausedSince === undefined) {
      this.pausedSince = this.now();
    }
  }

  /** Unfreeze and bank the paused duration; calling it while playing is a no-op. */
  resume(): void {
    if (this.pausedSince === undefined) {
      return;
    }
    this.accumulatedPaused += this.now() - this.pausedSince;
    this.pausedSince = undefined;
  }
}

/** One muted decoder per moving backdrop. Keep its decoded poster if playback
 * is blocked. Only request a Stage redraw when there is a new video frame. */
export class StageMovie {
  constructor(video, wake) {
    this.video = video;
    this.wake = wake;
    this.playing = false;
    this.pending = null;
    this.dirty = true;
    this.failed = false;
    video.loop = video.muted = video.playsInline = true;
    this.tick = () => {
      this.pending = null;
      if (!this.playing) return;
      this.dirty = true;
      this.wake();
      this.schedule();
    };
  }

  schedule() {
    if (!this.wake || !this.playing || this.pending !== null) return;
    this.pending = this.video.requestVideoFrameCallback?.(this.tick) ?? requestAnimationFrame(this.tick);
  }

  play(active) {
    if (active === this.playing || this.failed) return;
    this.playing = active;
    if (active) {
      this.video.play().catch(() => {
        if (!this.playing || !this.video.paused) return;
        this.play(false);
        this.failed = true;
      });
      this.schedule();
    } else {
      this.video.pause();
      if (this.pending !== null) {
        if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.pending);
        else cancelAnimationFrame(this.pending);
        this.pending = null;
      }
    }
  }

  destroy() {
    this.play(false);
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
  }
}

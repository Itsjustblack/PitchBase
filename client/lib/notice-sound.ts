let ctx: AudioContext | null = null;

/** Plays a short, quiet two-note chime. Fails silently if audio is blocked or unsupported. */
export function playNoticeChime() {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();

    const now = ctx.currentTime;
    const notes: [number, number][] = [[880, now], [1320, now + 0.09]];
    for (const [freq, start] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.06, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    }
  } catch {
    // audio blocked or unsupported, stay quiet
  }
}

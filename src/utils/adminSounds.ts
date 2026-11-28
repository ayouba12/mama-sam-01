// Synthesized Web Audio notification chimes for Mama Sam Admin Desk
// Zero external audio dependencies; unlocks cleanly on user interaction.

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {
      // Browser autoplay policy may suspend until the next user gesture
    });
  }
  return sharedAudioCtx;
}

export function unlockAdminAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function scheduleTone(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = 'triangle'
): void {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/**
 * Bright, upbeat double chime for newly received customer orders.
 */
export function playNewOrderSound(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    // First ascending triad (C6 -> E6 -> G6)
    scheduleTone(ctx, 1046.5, 0.0, 0.16, 0.22, 'triangle');
    scheduleTone(ctx, 1318.51, 0.11, 0.18, 0.24, 'triangle');
    scheduleTone(ctx, 1567.98, 0.22, 0.28, 0.26, 'sine');

    // Echo chime slightly higher for clear store-desk recognition
    scheduleTone(ctx, 1318.51, 0.48, 0.15, 0.18, 'triangle');
    scheduleTone(ctx, 1567.98, 0.6, 0.34, 0.24, 'sine');
    return true;
  } catch {
    return false;
  }
}

/**
 * Distinct warm amber double-alert tone for low inventory warnings.
 */
export function playLowInventorySound(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    // Two distinct descending/attention pulses (A4 -> F4, then A4 -> F4)
    scheduleTone(ctx, 440, 0.0, 0.18, 0.2, 'sine');
    scheduleTone(ctx, 349.23, 0.17, 0.22, 0.18, 'triangle');

    scheduleTone(ctx, 440, 0.48, 0.18, 0.2, 'sine');
    scheduleTone(ctx, 349.23, 0.65, 0.26, 0.18, 'triangle');
    return true;
  } catch {
    return false;
  }
}

import type { PreparedMicrophone } from "@tilawa/core/web";

const WORKLET_SOURCE = `registerProcessor("ratil-mic-tap", class extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
});`;

export interface LiveMicBridge {
  readonly sampleRate: number;
  stop: () => Promise<void>;
}

/**
 * Connects a prepared Web Audio microphone stream to an audio sink callback.
 * Because the callback routes chunks dynamically to whichever TilawaSession is
 * currently active, Auto mode can hot-swap between Free Discovery and
 * Specialized Memorization with zero microphone interruption.
 */
export async function startLiveMicBridge(options: {
  prepared: PreparedMicrophone;
  onLevel?: (db: number) => void;
  onAudio: (samples: Float32Array, sampleRate: number) => void;
}): Promise<LiveMicBridge> {
  const { prepared, onLevel, onAudio } = options;
  const ctx = prepared.context;
  const stream = await prepared.stream;

  if (ctx.state === "suspended") {
    await ctx.resume();
  }

  const blobUrl = URL.createObjectURL(
    new Blob([WORKLET_SOURCE], { type: "application/javascript" }),
  );
  try {
    await ctx.audioWorklet.addModule(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  const source = ctx.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(ctx, "ratil-mic-tap");
  const mute = ctx.createGain();
  mute.gain.value = 0;

  let levelAcc = 0;
  let levelN = 0;
  let stopped = false;

  tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (stopped) return;
    const raw = event.data;
    for (let i = 0; i < raw.length; i += 1) {
      levelAcc += raw[i] * raw[i];
    }
    levelN += raw.length;
    if (levelN >= ctx.sampleRate / 50) {
      onLevel?.(10 * Math.log10(levelAcc / levelN + 1e-12));
      levelAcc = 0;
      levelN = 0;
    }
    onAudio(raw, ctx.sampleRate);
  };

  source.connect(tap);
  tap.connect(mute);
  mute.connect(ctx.destination);

  return {
    sampleRate: ctx.sampleRate,
    async stop() {
      if (stopped) return;
      stopped = true;
      tap.port.onmessage = null;
      try {
        source.disconnect();
        tap.disconnect();
        mute.disconnect();
      } catch {
        // Nodes may already be disconnected.
      }
      stream.getTracks().forEach((track) => track.stop());
      await ctx.close().catch(() => {});
    },
  };
}

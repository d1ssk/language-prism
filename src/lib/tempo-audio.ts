// Only original MP3s are fetched. Decoded samples and the generated WAV are
// temporary, with the waveform processing off the UI thread.
export function supportsTempoAudio() {
  return typeof Worker !== "undefined" && typeof OfflineAudioContext !== "undefined";
}

export async function prepareTempoAudio(url: string, rate: number, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Audio request failed");
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const decoder = new OfflineAudioContext(1, 1, 48_000);
  const decoded = await decoder.decodeAudioData(bytes);
  signal.throwIfAborted();
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) => decoded.getChannelData(channel));
  return new Promise<{ wav: Blob; sourceDuration: number }>((resolve, reject) => {
    const worker = new Worker(new URL("./tempo-worker.ts", import.meta.url), { type: "module" });
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      resolve({ wav: new Blob([data], { type: "audio/wav" }), sourceDuration: decoded.duration });
    };
    worker.onerror = event => {
      event.preventDefault();
      cleanup();
      reject(event.error ?? new Error("Audio processing failed"));
    };
    worker.onmessageerror = () => { cleanup(); reject(new Error("Invalid audio processing result")); };
    try {
      worker.postMessage({ channels, sampleRate: decoded.sampleRate, rate });
    } catch (error) { cleanup(); reject(error); }
  });
}

type TempoJob = { channels: Float32Array[]; sampleRate: number; rate: number };

// WSOLA aligns similar waveform fragments before crossfading them. All
// channels share the same offsets so stereo tracks stay in phase.
function stretch({ channels, sampleRate, rate }: TempoJob) {
  const frames = channels[0].length;
  const length = Math.max(1, Math.round(frames / rate));
  const hop = Math.max(1, Math.round(sampleRate * 0.02));
  const search = Math.round(sampleRate * 0.012);
  const step = Math.max(1, Math.round(sampleRate / 8000));
  const guide = channels[0];
  const output = channels.map(() => new Float32Array(length));
  const fade = Float32Array.from({ length: hop }, (_, i) => (1 - Math.cos(Math.PI * i / hop)) / 2);
  const sample = (input: Float32Array, index: number) => input[index] ?? 0;
  output.forEach((channel, index) => channel.set(channels[index].subarray(0, Math.min(hop, length))));
  let previous = 0;
  for (let position = hop; position < length; position += hop) {
    const expected = Math.min(frames - 1, Math.round(position * rate));
    const first = Math.max(0, expected - search);
    const last = Math.min(frames - 1, expected + search);
    const reference = previous + hop;
    // Pad only at the ends of the clip. Compare a downsampled set of points
    // first, then refine to a sample-aligned match near the best candidate.
    const score = (offset: number) => {
      let cross = 0, referencePower = 0, candidatePower = 0;
      for (let i = 0; i < hop; i += step) {
        const a = sample(guide, reference + i);
        const b = sample(guide, offset + i);
        cross += a * b;
        referencePower += a * a;
        candidatePower += b * b;
      }
      return cross / Math.sqrt(referencePower * candidatePower + 1e-12)
        - 0.04 * Math.abs(offset - expected) / Math.max(search, 1);
    };
    let best = expected;
    let bestScore = score(best);
    const compare = (candidate: number) => {
      const similarity = score(candidate);
      if (similarity > bestScore) { bestScore = similarity; best = candidate; }
    };
    for (let candidate = first; candidate <= last; candidate += step) compare(candidate);
    const coarse = best;
    for (let candidate = Math.max(first, coarse - step + 1); candidate <= Math.min(last, coarse + step - 1); candidate++) {
      compare(candidate);
    }
    for (let channel = 0; channel < channels.length; channel++) {
      const input = channels[channel];
      for (let i = 0; i < Math.min(hop, length - position); i++) {
        output[channel][position + i] = sample(input, reference + i) * (1 - fade[i]) + sample(input, best + i) * fade[i];
      }
    }
    previous = best;
  }
  return output;
}

function encodeWav(channels: Float32Array[], sampleRate: number) {
  const frames = channels[0].length;
  const stride = channels.length * 2;
  const bytes = new ArrayBuffer(44 + frames * stride);
  const wav = new DataView(bytes);
  wav.setUint32(0, 0x52494646); // RIFF
  wav.setUint32(4, bytes.byteLength - 8, true);
  wav.setUint32(8, 0x57415645); // WAVE
  wav.setUint32(12, 0x666d7420); // fmt
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, channels.length, true);
  wav.setUint32(24, sampleRate, true);
  wav.setUint32(28, sampleRate * stride, true);
  wav.setUint16(32, stride, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461); // data
  wav.setUint32(40, frames * stride, true);
  for (let frame = 0; frame < frames; frame++) {
    channels.forEach((channel, index) => {
      const sample = Math.max(-1, Math.min(1, channel[frame]));
      wav.setInt16(44 + frame * stride + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
    });
  }
  return bytes;
}

self.addEventListener("message", (event: MessageEvent<TempoJob>) => {
  const { data } = event;
  const bytes = encodeWav(stretch(data), data.sampleRate);
  self.postMessage(bytes, { transfer: [bytes] });
});

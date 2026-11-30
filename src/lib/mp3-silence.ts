// An MPEG Layer III frame with zero side information has no spectral data
// or bit-reservoir dependency. Match the following clip's format so the
// existing decoder can play the gap and the speech in one source.
export function mp3Silence(clip: ArrayBuffer, seconds: number) {
  const data = new Uint8Array(clip);
  let offset = 0;
  if (data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33 && data.length >= 10) {
    const tagSize = data.subarray(6, 10).reduce((size, byte) => (size << 7) | (byte & 0x7f), 0);
    offset = 10 + tagSize + (data[3] === 4 && (data[5] & 0x10) ? 10 : 0);
  }
  for (; offset + 3 < data.length; offset++) {
    const flags = data[offset + 1];
    const version = (flags >> 3) & 3;
    const frequency = (data[offset + 2] >> 2) & 3;
    if (data[offset] !== 0xff || (flags & 0xe6) !== 0xe2 || version === 1 || frequency === 3) continue;

    const sampleRate = [44_100, 48_000, 32_000][frequency] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const samples = version === 3 ? 1152 : 576;
    const bitrate = version === 3 ? 32_000 : 8_000;
    const frameSize = Math.floor(samples * bitrate / (8 * sampleRate));
    const frames = Math.round(seconds * sampleRate / samples);
    const silence = new Uint8Array(frameSize * frames);
    const header = [0xff, flags | 1, 0x10 | (frequency << 2), data[offset + 3] & 0xc0];
    for (let frame = 0; frame < frames; frame++) silence.set(header, frame * frameSize);
    return silence;
  }
  throw new Error("MP3 frame header not found");
}

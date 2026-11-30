import { isUiLocale, translate, type MessageKey } from "../i18n";
import { AudioStream } from "./audio-stream";
import { prepareTempoAudio, supportsTempoAudio } from "./tempo-audio";
const uiLanguage = document.documentElement.lang;
const locale = isUiLocale(uiLanguage) ? uiLanguage : "ja";
const t = (key: MessageKey, values?: Record<string, string | number>) => translate(locale, key, values);
const reader = document.querySelector<HTMLElement>("#reader");
if (reader && reader.querySelector("#audio-player")) {
  const speed = reader.querySelector<HTMLSelectElement>("#speed")!;
  const gap = reader.querySelector<HTMLSelectElement>("#gap")!;
  const waveform = reader.querySelector<HTMLInputElement>("#prefer-waveform")!;
  const audio = reader.querySelector<HTMLAudioElement>("#audio-player")!;
  const seekBackward = reader.querySelector<HTMLButtonElement>("#seek-backward")!;
  const seekForward = reader.querySelector<HTMLButtonElement>("#seek-forward")!;
  const repeat = reader.querySelector<HTMLButtonElement>("#repeat-playback")!;
  const togglePlayback = reader.querySelector<HTMLButtonElement>("#toggle-playback")!;
  const position = reader.querySelector<HTMLInputElement>("#playback-position")!;
  const elapsed = reader.querySelector<HTMLElement>("#elapsed-time")!;
  const total = reader.querySelector<HTMLElement>("#total-time")!;
  const mute = reader.querySelector<HTMLButtonElement>("#toggle-mute")!;
  const volume = reader.querySelector<HTMLInputElement>("#volume")!;
  const playAll = reader.querySelector<HTMLButtonElement>("#play-all")!;
  const playbackOrder = reader.querySelector<HTMLSelectElement>("#playback-order")!;
  const sequenceControls = reader.querySelector<HTMLElement>("#sequence-controls")!;
  const languageList = reader.querySelector<HTMLOListElement>("#playback-languages")!;
  const sequenceEmpty = reader.querySelector<HTMLElement>("#sequence-empty")!;
  const audioCount = playAll.querySelector<HTMLElement>(".audio-count")!;
  const continueButton = reader.querySelector<HTMLButtonElement>("#continue-to-end")!;
  const jumpButton = reader.querySelector<HTMLButtonElement>("#jump-to-playing")!;
  const progress = reader.querySelector<HTMLElement>("#playback-progress")!;
  const status = reader.querySelector<HTMLElement>("#player-status")!;
  const units = [...reader.querySelectorAll<HTMLElement>(".unit")].map(unit => ({
    playGroup: unit.querySelector<HTMLButtonElement>(".play-unit")!,
    playFrom: unit.querySelector<HTMLButtonElement>(".play-from")!,
    clips: new Map([...unit.querySelectorAll<HTMLButtonElement>("[data-audio]")]
      .map(clip => [clip.dataset.code!, clip])),
  }));
  const buttons = units.flatMap(unit => [...unit.clips.values()]);
  const languageRows = [...languageList.querySelectorAll<HTMLLIElement>("[data-playback-language]")].map(row => ({
    row,
    code: row.dataset.playbackLanguage!,
    handle: row.querySelector<HTMLElement>(".language-drag-handle")!,
    included: row.querySelector<HTMLInputElement>("input")!,
    rate: row.querySelector<HTMLSelectElement>("select")!,
    up: row.querySelector<HTMLButtonElement>('[data-move="up"]')!,
    down: row.querySelector<HTMLButtonElement>('[data-move="down"]')!,
  }));
  const readSequence = () => {
    const ordered = languageRows.map(language => language.code);
    const selected = new Set(languageRows.filter(language => language.included.checked).map(language => language.code));
    const rates = new Map(languageRows.filter(language => language.rate.value)
      .map(language => [language.code, Number(language.rate.value)]));
    const groups = units.map(unit => ordered.flatMap(code => {
      const clip = unit.clips.get(code);
      return clip ? [clip] : [];
    }));
    const selectedGroups = groups.map(group => group.filter(clip => selected.has(clip.dataset.code!)));
    return { groups, selected, selectedGroups, rates };
  };
  let sequence = readSequence();
  const updateSequence = () => {
    sequence = readSequence();
    const count = sequence.selectedGroups.reduce((sum, group) => sum + group.length, 0);
    playAll.disabled = count === 0;
    audioCount.textContent = t("audioCount", { count });
    sequenceEmpty.hidden = count > 0;
    let hasLaterAudio = false;
    for (let index = units.length - 1; index >= 0; index--) {
      const hasAudio = sequence.selectedGroups[index].length > 0;
      hasLaterAudio ||= hasAudio;
      units[index].playGroup.disabled = !hasAudio;
      units[index].playFrom.disabled = !hasLaterAudio;
    }
    languageRows.forEach(({ up, down }, index) => {
      up.disabled = index === 0;
      down.disabled = index === languageRows.length - 1;
    });
  };
  type LanguageRow = typeof languageRows[number];
  const moveLanguage = (language: LanguageRow, target: LanguageRow | undefined) => {
    if (!target || target === language) return;
    const index = languageRows.indexOf(language);
    const destination = languageRows.indexOf(target);
    target.row.insertAdjacentElement(destination < index ? "beforebegin" : "afterend", language.row);
    languageRows.splice(index, 1);
    languageRows.splice(destination, 0, language);
    updateSequence();
  };
  let drag: { language: LanguageRow; pointerId: number } | undefined;
  for (const language of languageRows) {
    const { up, down, handle } = language;
    up.addEventListener("click", () => {
      moveLanguage(language, languageRows[languageRows.indexOf(language) - 1]);
      (up.disabled ? down : up).focus();
    });
    down.addEventListener("click", () => {
      moveLanguage(language, languageRows[languageRows.indexOf(language) + 1]);
      (down.disabled ? up : down).focus();
    });
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || drag) return;
      event.preventDefault();
      drag = { language, pointerId: event.pointerId };
      language.row.classList.add("is-dragging");
      languageList.setPointerCapture(event.pointerId);
    });
  }
  languageList.addEventListener("pointermove", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const { language } = drag;
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-playback-language]");
    const target = languageRows.find(item => item.row === row);
    if (!target || target === language) return;
    const bounds = target.row.getBoundingClientRect();
    const movingUp = languageRows.indexOf(target) < languageRows.indexOf(language);
    const pastMidpoint = event.clientY < bounds.top + bounds.height / 2;
    if (movingUp === pastMidpoint) moveLanguage(language, target);
  });
  languageList.addEventListener("lostpointercapture", event => {
    if (drag?.pointerId !== event.pointerId) return;
    drag.language.row.classList.remove("is-dragging");
    drag = undefined;
  });
  languageList.addEventListener("change", updateSequence);
  updateSequence();
  let queue: HTMLButtonElement[] = [];
  let timeline: HTMLButtonElement[] = [];
  let tail: HTMLButtonElement[] = [];
  let rates = sequence.rates;
  let singleClip: HTMLButtonElement | undefined;
  let cursor = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let playAttempt = 0;
  let active = false;
  let waiting = false;
  let paused = false;
  const clipDurations = new Map<HTMLButtonElement, number>();
  const missingDurations = new Set<HTMLButtonElement>();
  let cancelDurationProbe: (() => void) | undefined;
  const adjustTempo = supportsTempoAudio();
  let preferWaveform = false;
  let clipRequest: AbortController | undefined;
  let clipUrl: string | undefined;
  let renderedRate = 1;
  let loading = false;
  let sourceTime = 0;
  type Preparation = ReturnType<typeof prepareClip>;
  let prefetched: Preparation | undefined;
  let stream: AudioStream | undefined;
  let interval = 0;
  let playingToEnd = false;
  let shuffled = false;
  let lastPlayed: HTMLButtonElement | undefined;
  let repeating = false;
  const formatTime = (time: number) => {
    const seconds = Math.max(0, Math.floor(time));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  const rateOverride = (clip: HTMLButtonElement) => clip === singleClip ? undefined : rates.get(clip.dataset.code!);
  const rateFor = (clip: HTMLButtonElement) => rateOverride(clip) ?? Number(speed.value);
  const nativeStreamRate = () => {
    const rate = rateFor(queue[0]);
    if (preferWaveform && rate !== 1) return;
    if (queue.every(clip => rateFor(clip) === rate) && tail.every(clip => rateFor(clip) === rate)) return rate;
  };
  const usesWaveform = () => adjustTempo && (queue.length === 1 || nativeStreamRate() === undefined);
  // Keep elapsed time and seeks in the selected queue when the media element
  // itself can only load one clip. Deliberate inter-clip pauses add no seek time.
  const queueClock = () => {
    if (stream || queue.length < 2) return;
    const ends: number[] = [];
    let end = 0;
    for (const clip of queue) {
      const duration = clipDurations.get(clip);
      if (duration === undefined) break;
      end += duration / rateFor(clip);
      ends.push(end);
    }
    const start = cursor === 0 ? 0 : (ends[cursor - 1] ?? end);
    const timeInClip = waiting ? 0 : loading || audio.readyState === 0
      ? sourceTime / rateFor(queue[cursor])
      : audio.currentTime / audio.playbackRate;
    return { ends, end, time: Math.min(end, start + timeInClip) };
  };
  // An unfinished MSE stream can have infinite duration.
  const nativeSeekEnd = () => Number.isFinite(audio.duration) ? audio.duration
    : audio.seekable.length ? audio.seekable.end(audio.seekable.length - 1) : 0;
  const updateSeek = () => {
    const clock = queueClock();
    const end = clock?.end ?? nativeSeekEnd();
    const time = clock?.time ?? audio.currentTime;
    const duration = clock ? (clock.ends.length === queue.length ? clock.end : NaN) : audio.duration;
    const unavailable = !active || !(end > 0) || (!clock && (waiting || loading || audio.readyState === 0));
    seekBackward.disabled = unavailable;
    seekForward.disabled = unavailable;
    position.disabled = unavailable;
    position.max = String(end || 1);
    position.value = String(time);
    elapsed.textContent = formatTime(time);
    total.textContent = Number.isFinite(duration) ? formatTime(duration) : active ? "–:––" : "0:00";
    position.setAttribute("aria-valuetext", `${elapsed.textContent} / ${total.textContent}`);
    togglePlayback.disabled = !active;
    const playing = active && !paused;
    togglePlayback.classList.toggle("is-playing", playing);
    togglePlayback.setAttribute("aria-label", t(playing ? "pausePlayback" : "resumePlayback"));
    togglePlayback.title = t(playing ? "pausePlayback" : "resumePlayback");
  };
  const updateActions = () => {
    updateSeek();
    progress.hidden = !active || !playingToEnd || !lastPlayed;
    progress.textContent = progress.hidden ? "" : shuffled
      ? `${t("shuffledPlayback")} (${queue.indexOf(lastPlayed!) + 1}/${queue.length})`
      : `(${timeline.indexOf(lastPlayed!) + 1}/${timeline.length})`;
    jumpButton.disabled = !lastPlayed;
    jumpButton.textContent = t(active && !waiting ? "jumpToPlaying" : "jumpToLastPlayed");
    continueButton.disabled = !active || waiting || tail.length === 0;
  };
  const session = navigator.mediaSession;
  const setPlaybackState = (state: MediaSessionPlaybackState) => {
    if (session) session.playbackState = state;
    updateSeek();
  };
  const toolbar = reader.querySelector<HTMLElement>(".reader-toolbar")!;
  toolbar.hidden = false;
  audio.controls = false;
  audio.hidden = true;
  reader.querySelector<HTMLElement>(".playback-transport")!.hidden = false;
  sequenceControls.hidden = false;
  updateActions();
  const settingsToggle = toolbar.querySelector<HTMLButtonElement>(".audio-settings-toggle")!;
  const settings = toolbar.querySelector<HTMLElement>("#audio-settings")!;
  settingsToggle.addEventListener("click", () => {
    settings.hidden = !settings.hidden;
    settingsToggle.setAttribute("aria-expanded", String(!settings.hidden));
  });
  // Reserve space for the floating controls, including expanded settings and zoom.
  const updateToolbarSpace = () => {
    document.documentElement.style.setProperty("--reader-toolbar-height", `${toolbar.getBoundingClientRect().height}px`);
  };
  new ResizeObserver(updateToolbarSpace).observe(toolbar);
  updateToolbarSpace();
  reader.querySelectorAll<HTMLButtonElement>(".audio-button, .play-unit, .play-from").forEach(button => button.hidden = false);
  const clearHighlight = () => buttons.forEach(button => {
    button.removeAttribute("aria-current");
    button.classList.remove("playing");
  });
  const releaseClip = () => {
    if (!clipUrl) return;
    URL.revokeObjectURL(clipUrl);
    clipUrl = undefined;
  };
  const stop = (message?: string) => {
    generation++;
    active = waiting = paused = loading = false;
    playingToEnd = false;
    shuffled = false;
    clearTimeout(timer);
    stream?.dispose();
    stream = undefined;
    clipRequest?.abort();
    clipRequest = undefined;
    prefetched?.controller.abort();
    prefetched = undefined;
    cancelDurationProbe?.();
    clipDurations.clear();
    missingDurations.clear();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    releaseClip();
    queue = [];
    tail = [];
    clearHighlight();
    updateActions();
    if (session) {
      session.playbackState = "none";
      session.metadata = null;
    }
    status.textContent = message ?? "";
  };
  const showClip = () => {
    const button = queue[cursor];
    lastPlayed = button;
    updateActions();
    clearHighlight();
    button.classList.add("playing");
    button.setAttribute("aria-current", "true");
    if (session && "MediaMetadata" in window) {
      session.metadata = new MediaMetadata({
        title: document.querySelector("h1")?.textContent?.trim() || "language prism",
        artist: button.dataset.label,
        album: "language prism",
      });
    }
  };
  const setNativeRate = (rate: number) => {
    audio.defaultPlaybackRate = audio.playbackRate = rate;
  };
  function prepareClip(clip: HTMLButtonElement, rate: number) {
    const controller = new AbortController();
    const result = prepareTempoAudio(clip.dataset.audio!, rate, controller.signal).catch(() => undefined);
    return { clip, rate, controller, result, pending: true };
  }
  const probeAhead = () => {
    if (!active || stream || cancelDurationProbe) return;
    let seconds = 0;
    // Keep enough metadata for short forward seeks without fetching the page.
    for (const clip of queue.slice(cursor + 1, cursor + 9)) {
      const duration = clipDurations.get(clip);
      if (duration !== undefined) {
        seconds += duration / rateFor(clip);
        if (seconds >= 12) return;
        continue;
      }
      if (prefetched?.clip === clip && prefetched.pending) return;
      if (missingDurations.has(clip)) return;
      const probe = new Audio();
      const cleanup = () => {
        probe.onloadedmetadata = probe.onerror = null;
        probe.removeAttribute("src");
        probe.load();
        cancelDurationProbe = undefined;
      };
      const done = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          if (!clipDurations.has(clip)) clipDurations.set(clip, probe.duration);
        } else missingDurations.add(clip);
        cleanup();
        updateSeek();
        probeAhead();
      };
      cancelDurationProbe = cleanup;
      probe.preload = "metadata";
      probe.onloadedmetadata = probe.onerror = done;
      probe.src = clip.dataset.audio!;
      return;
    }
  };
  const prefetchNext = () => {
    const next = queue[cursor + 1];
    if (stream || !next) return;
    const rate = rateFor(next);
    const prepareNext = usesWaveform() && rate !== 1;
    if (prepareNext && prefetched?.clip === next && prefetched.rate === rate) return;
    prefetched?.controller.abort();
    prefetched = prepareNext ? prepareClip(next, rate) : undefined;
    if (prefetched) {
      const preparation = prefetched;
      void preparation.result.then(result => {
        preparation.pending = false;
        if (preparation.controller.signal.aborted) return;
        if (result) clipDurations.set(next, result.sourceDuration);
        updateSeek();
        probeAhead();
      });
    }
    probeAhead();
  };
  const playMedia = async () => {
    const attempt = ++playAttempt;
    const src = audio.getAttribute("src");
    const request = clipRequest;
    try { await audio.play(); }
    catch (error) {
      if (!active || playAttempt !== attempt || clipRequest !== request || audio.getAttribute("src") !== src || paused) return;
      // Some browsers require a second user gesture after asynchronous decoding.
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        paused = true;
        status.textContent = t("resumePreparedAudio");
        setPlaybackState("paused");
      } else stop(t("playbackFailed"));
    }
  };
  const playCurrent = async (seconds = 0) => {
    if (!active) return;
    clearTimeout(timer);
    clipRequest?.abort();
    cancelDurationProbe?.();
    waiting = false;
    const clip = queue[cursor];
    const rate = rateFor(clip);
    const prepared = usesWaveform() && rate !== 1
      ? prefetched?.clip === clip && prefetched.rate === rate ? prefetched : prepareClip(clip, rate)
      : undefined;
    if (prefetched !== prepared) prefetched?.controller.abort();
    prefetched = undefined;
    const request = prepared?.controller ?? new AbortController();
    clipRequest = request;
    loading = Boolean(prepared);
    sourceTime = seconds;
    showClip();
    if (prepared) audio.pause();
    const result = prepared ? await prepared.result : undefined;
    if (request.signal.aborted) return;
    releaseClip();
    if (result) clipDurations.set(clip, result.sourceDuration);
    clipUrl = result ? URL.createObjectURL(result.wav) : undefined;
    renderedRate = result ? rate : 1;
    audio.src = clipUrl ?? clip.dataset.audio!;
    setNativeRate(result ? 1 : rate);
    if (sourceTime > 0) audio.currentTime = sourceTime / renderedRate;
    loading = false;
    status.textContent = "";
    setPlaybackState(paused ? "paused" : "playing");
    const playing = paused ? undefined : playMedia();
    prefetchNext();
    await playing;
  };
  const start = (next: HTMLButtonElement[], { toEnd = false, shuffle = false, single }: {
    toEnd?: boolean;
    shuffle?: boolean;
    single?: HTMLButtonElement;
  } = {}) => {
    stop();
    if (!next.length) { status.textContent = t("selectedNoAudio"); return; }
    queue = next;
    singleClip = single;
    rates = sequence.rates;
    preferWaveform = adjustTempo && waveform.checked;
    timeline = single && !sequence.selected.has(single.dataset.code!)
      ? sequence.groups.flatMap(group => group.filter(clip => clip === single || sequence.selected.has(clip.dataset.code!)))
      : sequence.selectedGroups.flat();
    if (!toEnd) tail = timeline.slice(timeline.indexOf(next.at(-1)!) + 1);
    cursor = 0;
    active = true;
    playingToEnd = toEnd;
    shuffled = shuffle;
    interval = Number(gap.value);
    // A uniform native rate keeps one media source playing across clips while
    // the page is in the background. Mixed rates use the per-clip path.
    const streamRate = nativeStreamRate();
    if (next.length > 1 && AudioStream.supported() && streamRate !== undefined) {
      const token = generation;
      showClip();
      stream = new AudioStream(audio, next.map(button => button.dataset.audio!), index => {
        if (generation !== token || !active) return;
        cursor = index;
        showClip();
      }, () => { if (generation === token && active) stop(t("loadFailed")); }, interval * streamRate);
      setNativeRate(streamRate);
      setPlaybackState("playing");
      void playMedia();
      return;
    }
    void playCurrent();
  };
  buttons.forEach(button => button.addEventListener("click", () => start([button], { single: button })));
  playAll.addEventListener("click", () => {
    if (playbackOrder.value !== "shuffle") { start(sequence.selectedGroups.flat(), { toEnd: true }); return; }
    const order = sequence.selectedGroups.filter(group => group.length > 0);
    // Fisher–Yates shuffles groups once per start; language order within each
    // group stays intact, and pause/resume retains the resulting queue.
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    start(order.flat(), { toEnd: true, shuffle: true });
  });
  continueButton.addEventListener("click", () => {
    if (continueButton.disabled) return;
    queue.push(...tail);
    playingToEnd = true;
    // Extend the existing timeline without changing src, currentTime, or pause state.
    stream?.append(tail.map(button => button.dataset.audio!));
    tail = [];
    if (!loading) prefetchNext();
    updateActions();
  });
  jumpButton.addEventListener("click", () => {
    if (jumpButton.disabled) return;
    const target = lastPlayed!.closest<HTMLElement>("[data-language]")!;
    const rect = target.getBoundingClientRect();
    const visibleHeight = toolbar.getBoundingClientRect().top;
    window.scrollTo({
      top: window.scrollY + rect.top - Math.max(16, (visibleHeight - Math.min(rect.height, visibleHeight)) / 2),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  });
  units.forEach(({ playGroup, playFrom }, index) => {
    playGroup.addEventListener("click", () => start([...sequence.selectedGroups[index]]));
    playFrom.addEventListener("click", () => start(sequence.selectedGroups.slice(index).flat(), { toEnd: true }));
  });
  const pause = () => {
    if (!active) return;
    paused = true;
    clearTimeout(timer);
    audio.pause();
    setPlaybackState("paused");
  };
  const resume = async () => {
    if (!active) return;
    paused = false;
    status.textContent = "";
    // The cursor already points to the next clip while waiting. Do not replay
    // the ended clip when resuming from Android's notification controls.
    if (waiting) { await playCurrent(); return; }
    setPlaybackState("playing");
    if (!loading) await playMedia();
  };
  const seek = (time: number) => {
    if (!active || position.disabled) return;
    const clock = queueClock();
    const target = Math.max(0, Math.min(clock?.end ?? nativeSeekEnd(), time));
    if (clock) {
      const next = clock.ends.findIndex(end => end > target);
      const index = next < 0 ? clock.ends.length - 1 : next;
      const seconds = (target - (clock.ends[index - 1] ?? 0)) * rateFor(queue[index]);
      if (index !== cursor || waiting) {
        cursor = index;
        void playCurrent(seconds);
      } else {
        sourceTime = seconds;
        if (!loading) audio.currentTime = seconds / renderedRate;
      }
    } else audio.currentTime = target;
    updateSeek();
  };
  togglePlayback.addEventListener("click", () => {
    if (paused) void resume();
    else pause();
  });
  position.addEventListener("input", () => seek(Number(position.value)));
  repeat.addEventListener("click", () => {
    repeating = !repeating;
    repeat.setAttribute("aria-pressed", String(repeating));
  });
  const updateVolume = () => {
    const muted = audio.muted || audio.volume === 0;
    mute.setAttribute("aria-pressed", String(muted));
    mute.setAttribute("aria-label", t(muted ? "unmute" : "mute"));
    mute.title = t(muted ? "unmute" : "mute");
    volume.value = String(audio.volume);
  };
  mute.addEventListener("click", () => {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      if (audio.volume === 0) audio.volume = 1;
    } else audio.muted = true;
    updateVolume();
  });
  volume.addEventListener("input", () => {
    audio.volume = Number(volume.value);
    audio.muted = false;
    updateVolume();
  });
  audio.addEventListener("volumechange", updateVolume);
  seekBackward.addEventListener("click", () => seek((queueClock()?.time ?? audio.currentTime) - 5));
  seekForward.addEventListener("click", () => seek((queueClock()?.time ?? audio.currentTime) + 5));
  for (const event of ["loadedmetadata", "durationchange", "progress", "emptied", "timeupdate", "seeking", "seeked", "ratechange"]) {
    audio.addEventListener(event, () => {
      if ((event === "loadedmetadata" || event === "durationchange") && active && !stream && !waiting && !loading
        && audio.readyState > 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
        clipDurations.set(queue[cursor], audio.duration * renderedRate);
      }
      updateSeek();
    });
  }
  if (session) {
    for (const [action, handler] of [
      ["play", () => { void resume(); }],
      ["pause", pause],
      ["stop", () => stop()],
    ] as const) {
      // Some browsers expose Media Session but support only some actions.
      try { session.setActionHandler(action, handler); } catch { /* Optional control. */ }
    }
  }
  audio.addEventListener("play", () => {
    if (!active || loading || audio.paused) return;
    if (waiting) { void playCurrent(); return; }
    paused = false;
    setPlaybackState("playing");
  });
  audio.addEventListener("pause", () => {
    // Loading another source and reaching its end can also emit pause events.
    if (active && !waiting && !loading && audio.paused && !audio.ended) pause();
  });
  audio.addEventListener("ended", () => {
    // Scrubbing to the end while paused must not advance or restart the queue.
    if (!active || waiting || paused || loading) return;
    if (stream) {
      if (!repeating) { stop(); return; }
      // Reuse the selected stream and refill its beginning if it was evicted.
      audio.currentTime = 0;
      cursor = 0;
      showClip();
      void resume();
      return;
    }
    cursor++;
    if (cursor >= queue.length) {
      if (!repeating) { stop(); return; }
      cursor = 0;
    }
    waiting = true;
    updateActions();
    clearHighlight();
    const token = generation;
    const delay = interval * 1000;
    // No timer task is necessary when the user selected continuous playback.
    if (delay === 0) { void playCurrent(); return; }
    timer = setTimeout(() => {
      if (generation === token && !paused) void playCurrent();
    }, delay);
  });
  audio.addEventListener("error", () => { if (active && !loading) stop(t("loadFailed")); });
  speed.addEventListener("change", () => {
    if (!active) return;
    if (waiting) { updateSeek(); return; }
    if (stream) {
      const rate = nativeStreamRate();
      if (rate !== undefined) {
        setNativeRate(rate);
        return;
      }
      const position = stream.clipPosition();
      stream.clipDurations().forEach((duration, index) => clipDurations.set(queue[index], duration));
      stream.dispose();
      stream = undefined;
      cursor = position.index;
      void playCurrent(position.seconds);
    } else if (!usesWaveform() && renderedRate === 1 && !loading) {
      setNativeRate(rateFor(queue[cursor]));
      prefetchNext();
    } else if (rateOverride(queue[cursor]) === undefined) {
      void playCurrent(loading ? sourceTime : audio.currentTime * renderedRate);
    } else if (!loading) {
      prefetchNext();
      updateSeek();
    }
  });
  window.addEventListener("pagehide", () => stop());
}

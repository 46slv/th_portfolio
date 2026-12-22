type AudioState = {
  context: AudioContext;
  source: AudioBufferSourceNode;
  gain: GainNode;
  delay: DelayNode;
  delayGain: GainNode;
  reverb: ConvolverNode;
  reverbGain: GainNode;
  distortion: WaveShaperNode;
  analyser: AnalyserNode;
  stereoSplitter: ChannelSplitterNode;
  leftAnalyser: AnalyserNode;
  rightAnalyser: AnalyserNode;
  meterData: Uint8Array<ArrayBuffer>;
  waveformData: Float32Array<ArrayBuffer>;
  leftWaveformData: Float32Array<ArrayBuffer>;
  rightWaveformData: Float32Array<ArrayBuffer>;
  visualFrame: {
    mono: Float32Array;
    left: Float32Array;
    right: Float32Array;
  };
  distortionAmount: number;
  reverbReady: boolean;
  isPlaying: boolean;
};

let state: AudioState | null = null;
let startup: Promise<void> | null = null;
let startingContext: AudioContext | null = null;
let sceneStopped = false;
let sceneTransition: Promise<void> | null = null;
let sourceStartedAt: number | null = null;
// Integrated playback position (track seconds) across Speed changes. The
// AudioContext clock drives the source; each interval contributes
// dt * rate-at-that-time, so changing Speed never rewrites past elapsed time.
let playbackPosition = 0;
let lastClockTime: number | null = null;
let integratedSpeed = 1;

// The scene hold is independent of the listener's audio-only Pause setting.
// Suspend the context itself (not gain or the source) to hold its sample clock.
// One transition loop owns the context: rapid Stop/Resume clicks coalesce to
// the latest requested scene state instead of racing suspend()/resume().
export function setAudioSceneStopped(stopped: boolean) {
  sceneStopped = stopped;
  if (!sceneTransition) {
    sceneTransition = (async () => {
      // Yield once so sceneTransition is assigned before a synchronous,
      // already-satisfied request can finish and clear it.
      await Promise.resolve();
      try {
        for (;;) {
          const target = sceneStopped;
          const context = state?.context ?? startingContext;
          if (!context || context.state === 'closed') break;
          if (target) {
            if (context.state !== 'suspended') await context.suspend();
          } else if (!state || state.isPlaying) {
            if (context.state !== 'running') await context.resume();
          }
          if (sceneStopped === target) break;
        }
      } finally {
        sceneTransition = null;
      }
    })();
  }
  return sceneTransition;
}
// Faders remain usable while the track loads or waits for an explicit retry.
const requested = { volume: 0.5, speed: 1, distortion: 0, delay: 0, reverb: 0 };

function getAudioContext(): AudioContext {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  return new AudioCtor();
}

function createImpulse(context: AudioContext, duration: number, decay: number) {
  const rate = context.sampleRate;
  const length = rate * duration;
  const impulse = context.createBuffer(2, length, rate);

  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      data[index] =
        (Math.random() * 2 - 1) * Math.pow(1 - index / length, decay);
    }
  }

  return impulse;
}

function makeDistortionCurve(amount: number) {
  const samples = 44100;
  const curve = new Float32Array(samples);
  const deg = Math.PI / 180;

  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }

  return curve;
}

function disconnect(node: AudioNode) {
  try {
    node.disconnect();
  } catch {
    // Disconnect can throw for already-disconnected nodes in some browsers.
  }
}

function connectEffectGraph() {
  if (!state) return;

  const {
    source,
    distortion,
    delay,
    delayGain,
    reverb,
    reverbGain,
    gain,
    analyser,
    stereoSplitter,
    leftAnalyser,
    rightAnalyser,
    context,
    distortionAmount,
  } = state;

  [
    source,
    distortion,
    delay,
    delayGain,
    reverb,
    reverbGain,
    gain,
    analyser,
    stereoSplitter,
    leftAnalyser,
    rightAnalyser,
  ].forEach(disconnect);

  const effectInput: AudioNode = distortionAmount > 0 ? distortion : source;
  if (distortionAmount > 0) {
    distortion.curve = makeDistortionCurve(distortionAmount);
    distortion.oversample = "4x";
    source.connect(distortion);
  } else {
    distortion.curve = null;
  }

  effectInput.connect(delay);
  delay.connect(delayGain);
  delayGain.connect(delay);
  delayGain.connect(gain);

  effectInput.connect(reverb);
  reverb.connect(reverbGain);
  reverbGain.connect(gain);

  effectInput.connect(gain);
  gain.connect(analyser);
  analyser.connect(context.destination);
  gain.connect(stereoSplitter);
  stereoSplitter.connect(leftAnalyser, 0);
  stereoSplitter.connect(rightAnalyser, 1);
}

export async function startAudio() {
  if (startup) return startup;
  startup = initializeAudio();
  try {
    await startup;
  } finally {
    startup = null;
  }
}

async function initializeAudio() {
  if (state) {
    if (!sceneStopped) await state.context.resume();
    state.isPlaying = true;
    return;
  }

  const context = getAudioContext();
  startingContext = context;
  try {
    // Resume while still handling the user gesture, before any network wait.
    await context.resume();
    const audioUrl = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/SITE_th.mp3`;
    const response = await fetch(audioUrl);
    if (!response.ok) {
      throw new Error(`Audio request failed (${response.status})`);
    }
    const audioBuffer = await context.decodeAudioData(await response.arrayBuffer());
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.loop = true;
    // Apply the latest fader settings before the source renders its first frame.
    source.playbackRate.value = requested.speed;

    const gain = context.createGain();
    gain.gain.value = requested.volume;

    const delay = context.createDelay(2);
    delay.delayTime.value = 0.4;
    const delayGain = context.createGain();
    delayGain.gain.value = requested.delay;

    const reverb = context.createConvolver();
    if (requested.reverb > 0) reverb.buffer = createImpulse(context, 2.5, 4);
    const reverbGain = context.createGain();
    reverbGain.gain.value = requested.reverb;

    const distortion = context.createWaveShaper();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.75;
    const stereoSplitter = context.createChannelSplitter(2);
    const leftAnalyser = context.createAnalyser();
    const rightAnalyser = context.createAnalyser();
    leftAnalyser.fftSize = 512;
    rightAnalyser.fftSize = 512;

    const waveformData = new Float32Array(analyser.fftSize);
    const leftWaveformData = new Float32Array(leftAnalyser.fftSize);
    const rightWaveformData = new Float32Array(rightAnalyser.fftSize);

    state = {
      context,
      source,
      gain,
      delay,
      delayGain,
      reverb,
      reverbGain,
      distortion,
      analyser,
      stereoSplitter,
      leftAnalyser,
      rightAnalyser,
      meterData: new Uint8Array(analyser.frequencyBinCount),
      waveformData,
      leftWaveformData,
      rightWaveformData,
      visualFrame: {
        mono: waveformData,
        left: leftWaveformData,
        right: rightWaveformData,
      },
      distortionAmount: requested.distortion,
      reverbReady: requested.reverb > 0,
      isPlaying: true,
    };

    connectEffectGraph();
    // A source scheduled during Stop cannot render on the suspended context.
    source.start(0);
    sourceStartedAt = Number.isFinite(context.currentTime) ? context.currentTime : 0;
    playbackPosition = 0;
    integratedSpeed = requested.speed;
    lastClockTime = sourceStartedAt;
    // A retry that started while the archive is frozen must not leak audio.
    if (sceneStopped) await context.suspend();
  } catch (error) {
    sourceStartedAt = null;
    playbackPosition = 0;
    lastClockTime = null;
    if (state?.context === context) {
      state = null;
    }
    try {
      await context.close();
    } catch {
      // Preserve the startup error even if a browser cannot close the context.
    }
    throw error;
  } finally {
    startingContext = null;
  }
}

export async function togglePlayback() {
  if (!state) return false;

  if (state.isPlaying) {
    state.isPlaying = false;
    try { await state.context.suspend(); } catch (error) { state.isPlaying = true; throw error; }
  } else {
    state.isPlaying = true;
    try { if (!sceneStopped) await state.context.resume(); } catch (error) { state.isPlaying = false; throw error; }
  }

  return state.isPlaying;
}

export function setVolume(value: number) {
  if (!Number.isFinite(value)) return;
  requested.volume = value;
  if (!state) return;
  state.gain.gain.setTargetAtTime(value, state.context.currentTime, 0.015);
}

export function setSpeed(value: number) {
  if (!Number.isFinite(value)) return;
  // Accrue the elapsed interval at the outgoing rate before the rate changes.
  if (state) syncPlaybackClock();
  requested.speed = value;
  integratedSpeed = value;
  if (!state) return;
  state.source.playbackRate.setTargetAtTime(value, state.context.currentTime, 0.015);
}

// Advance the integrated track position to the current AudioContext time.
// The context clock stops while suspended (Pause / scene Stop), so those
// states freeze the position; Speed 0 contributes no distance and freezes at
// the current mid-track position instead of resetting it to zero.
function syncPlaybackClock() {
  if (!state) return;
  const nowTime = Number(state.context.currentTime);
  if (!Number.isFinite(nowTime)) return;
  if (lastClockTime === null) { lastClockTime = nowTime; return; }
  const dt = Math.max(0, nowTime - lastClockTime);
  lastClockTime = nowTime;
  if (dt > 0) {
    const rate = Number.isFinite(integratedSpeed) ? Math.max(0, integratedSpeed) : 1;
    playbackPosition += dt * rate;
  }
}

export function setDistortion(value: number) {
  if (!Number.isFinite(value)) return;
  const nextAmount = Math.max(0, value);
  requested.distortion = nextAmount;
  if (!state || state.distortionAmount === nextAmount) return;
  state.distortionAmount = nextAmount;
  connectEffectGraph();
}

export function setDelay(value: number) {
  if (!Number.isFinite(value)) return;
  requested.delay = value;
  if (!state) return;
  state.delay.delayTime.setTargetAtTime(0.4, state.context.currentTime, 0.015);
  state.delayGain.gain.setTargetAtTime(value, state.context.currentTime, 0.015);
}

export function setReverb(value: number) {
  if (!Number.isFinite(value)) return;
  requested.reverb = value;
  if (!state) return;
  if (value > 0 && !state.reverbReady) {
    state.reverb.buffer = createImpulse(state.context, 2.5, 4);
    state.reverbReady = true;
  }
  state.reverbGain.gain.setTargetAtTime(value, state.context.currentTime, 0.015);
}

export function isAudioPlaying() {
  return Boolean(!sceneStopped && state?.isPlaying && state.context.state === "running");
}

// Actual playback clock for the HUD readout: the decoded AudioBuffer duration
// and the AudioContext sample clock that drives the single source node.
export function getAudioReadout() {
  syncPlaybackClock();
  const duration = Number(state?.source.buffer?.duration);
  const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const playing = isAudioPlaying();
  const contextTime = Number(state?.context.currentTime);
  const rate = Number(state?.source.playbackRate?.value);
  const speed = Number.isFinite(rate) ? rate : 1;
  let elapsed = 0;
  if (state && sourceStartedAt !== null && Number.isFinite(contextTime)) {
    elapsed = total > 0 ? playbackPosition % total : playbackPosition;
  }
  return {
    available: Boolean(state),
    playing,
    paused: Boolean(state && !playing),
    muted: requested.volume === 0,
    volume: requested.volume,
    speed,
    elapsed,
    duration: total,
    contextState: state?.context.state ?? 'none',
    sceneStopped,
  };
}

export function getAudioVisualFrame() {
  if (!state || !isAudioPlaying()) return null;

  state.analyser.getFloatTimeDomainData(state.waveformData);
  state.leftAnalyser.getFloatTimeDomainData(state.leftWaveformData);
  state.rightAnalyser.getFloatTimeDomainData(state.rightWaveformData);

  return state.visualFrame;
}

export function getMeterLevel() {
  if (!state || !isAudioPlaying()) return 0;

  state.analyser.getByteTimeDomainData(state.meterData);
  let sum = 0;
  let peak = 0;
  for (const value of state.meterData) {
    const normalized = Math.abs((value - 128) / 128);
    sum += normalized * normalized;
    peak = Math.max(peak, normalized);
  }

  return Math.min(1, Math.max(Math.sqrt(sum / state.meterData.length) * 5, peak * 3));
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

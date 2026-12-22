import {
  setDelay,
  setAudioSceneStopped,
  setDistortion,
  setReverb,
  setSpeed,
  setVolume,
  startAudio,
  togglePlayback,
} from '../../lib/audio/audioEngine';
import { toggleArchiveFreeze } from '../../lib/archiveClock';
import { setPlaybackRate } from '../effects/VisualShift';

export function createAudioHud(
  archive: boolean,
  isStopped: () => boolean,
  { startMeter, stopMeter }: { startMeter: () => void; stopMeter: () => void },
) {
  let isAudioStarting = false;
  let isAudioReady = false;
  let audioStatus: 'idle' | 'starting' | 'playing' | 'retry' | 'paused' = 'idle';

  function setRangesDisabled(stopped: boolean) {
    document.querySelectorAll<HTMLInputElement>('#trial-audio input[type="range"]').forEach(input => {
      input.disabled = stopped;
    });
  }

  // Keep the archive route's Setting label and body state derived from the one
  // freeze state (`archiveClock.stopped`) plus the audio lifecycle status.
  function syncArchiveUi() {
    if (!archive) return;
    const frozen = isStopped();
    if (frozen) document.body.dataset.archiveAudio = 'stopped';
    else if (audioStatus !== 'idle') document.body.dataset.archiveAudio = audioStatus;
    else delete document.body.dataset.archiveAudio;
    const button = document.getElementById('play-pause-btn') as HTMLButtonElement | null;
    if (!button) return;
    let label: string;
    if (isAudioStarting) label = 'Starting';
    else if (isAudioReady) label = frozen ? 'Resume' : 'Pause';
    else if (audioStatus === 'retry') label = 'Retry';
    else label = 'Play';
    const word = button.querySelector('.line-action__word');
    if (word) word.textContent = label;
  }

  function setSceneStopped(stopped: boolean) {
    syncArchiveUi();
    void setAudioSceneStopped(stopped).then(() => { if (!isStopped()) startMeter(); }, error => {
      if (!isStopped()) {
        isAudioReady = false;
        updateAudioStatus('Retry');
      }
      console.error(error);
    });
  }

  function updateAudioStatus(status: string, presentButton?: () => void) {
    const indicator = document.querySelector('[data-preview-audio-status]');
    if (archive) {
      audioStatus = status.toLowerCase() as typeof audioStatus;
      syncArchiveUi();
    }
    if (indicator) indicator.textContent = status === 'Retry' ? 'Audio unavailable' : '';
    presentButton?.();
  }

  async function initializeAudio() {
    if (isAudioStarting || isAudioReady) return;
    isAudioStarting = true;
    updateAudioStatus('Starting');
    const button = document.getElementById('play-pause-btn') as HTMLButtonElement | null;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      if (archive) {
        const word = button.querySelector('.line-action__word');
        if (word) word.textContent = 'Starting';
      } else button.innerText = 'Initializing Transmission';
    }
    try {
      await startAudio();
      isAudioReady = true;
    } catch (error) {
      console.error(error);
    } finally {
      // Settle engine state now, but present the startup result as one UI update.
      isAudioStarting = false;
      const label = isAudioReady ? 'Pause' : 'Retry';
      const presentButton = () => {
        if (!button) return;
        if (archive) {
          button.disabled = false;
          button.removeAttribute('aria-busy');
          syncArchiveUi();
        } else {
          button.innerText = `${label} Transmission`;
          button.disabled = false;
          button.removeAttribute('aria-busy');
        }
      };
      updateAudioStatus(isAudioReady ? 'Playing' : 'Retry', archive ? presentButton : undefined);
      if (!archive) presentButton();
    }
    if (isAudioReady) startMeter();
  }

  function bindAudioControls() {
    const playPauseButton = document.getElementById('play-pause-btn');
    let toggling = false;
    const toggleAudio = async () => {
      if (archive) {
        if (isAudioStarting) return;
        if (!isAudioReady) {
          await initializeAudio();
          return;
        }
        // Same full-archive freeze toggle as the bottom Stop square.
        toggleArchiveFreeze();
        return;
      }
      if (isAudioStarting || toggling) return;
      if (!isAudioReady) {
        await initializeAudio();
        return;
      }
      toggling = true;
      try {
        const playing = await togglePlayback();
        updateAudioStatus(playing ? 'Playing' : 'Paused');
        if (playPauseButton) {
          playPauseButton.innerText = playing ? 'Pause Transmission' : 'Resume Transmission';
        }
        if (playing) startMeter();
        else stopMeter();
      } catch (error) {
        updateAudioStatus('Retry');
        console.error(error);
      } finally { toggling = false; }
    };
    playPauseButton?.addEventListener('click', toggleAudio);
    // On the rebuild, Points inspect works; only explicit Audio controls change playback.
    if (!document.body.classList.contains('archive-rebuild')) {
      document.querySelectorAll('.work-trigger').forEach((trigger) => {
        trigger.addEventListener('click', toggleAudio);
      });
    }

    document.getElementById('vol-fader')?.addEventListener('input', (event) => {
      setVolume(Number((event.target as HTMLInputElement).value));
    });
    document.getElementById('speed-fader')?.addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      setSpeed(value);
      setPlaybackRate(value);
    });
    document.getElementById('dist-fader')?.addEventListener('input', (event) => {
      setDistortion(Number((event.target as HTMLInputElement).value));
    });
    document.getElementById('delay-fader')?.addEventListener('input', (event) => {
      setDelay(Number((event.target as HTMLInputElement).value));
    });
    document.getElementById('reverb-fader')?.addEventListener('input', (event) => {
      setReverb(Number((event.target as HTMLInputElement).value));
    });
  }

  return { initializeAudio, bindAudioControls, setRangesDisabled, setSceneStopped };
}

// Active time for the rebuild's ambient effects only. Navigation uses wall time.
class ArchiveClock {
  private frozenAt: number | null = null;
  private lostTime = 0;
  private listeners = new Set<(stopped: boolean) => void>();

  get stopped() { return this.frozenAt !== null; }
  now(wall = performance.now()) { return (this.frozenAt ?? wall) - this.lostTime; }

  subscribe(listener: (stopped: boolean) => void) {
    this.listeners.add(listener);
  }

  setStopped(stopped: boolean) {
    if (stopped === this.stopped) return;
    const wall = performance.now();
    if (stopped) this.frozenAt = wall;
    else {
      this.lostTime += wall - this.frozenAt!;
      this.frozenAt = null;
    }
    for (const listener of this.listeners) listener(stopped);
  }
}

export const archiveClock = new ArchiveClock();

type FreezeContext = {
  ambient: HTMLElement | null;
  backdrops: HTMLElement[];
  button: HTMLButtonElement | null;
  held: Set<Animation>;
  filters: Map<HTMLElement, string>;
};

let freezeContext: FreezeContext | null = null;

// The bottom square and the Setting Pause/Resume control both enter here, so
// the archive has one freeze state and one set of freeze effects.
function sharedFreezeContext(): FreezeContext {
  if (freezeContext) return freezeContext;
  const content = document.getElementById('archive-content');
  const scene = document.getElementById('archive-scene');
  const ambient = scene?.querySelector<HTMLElement>('#trial-ambient') ?? null;
  const backdrops = scene
    ? Array.from(scene.querySelectorAll<HTMLElement>('#trial-ambient, #map-lissajous'))
    : [];
  const button = content?.querySelector<HTMLButtonElement>('[data-archive-stop]') ?? null;
  freezeContext = {
    ambient,
    backdrops,
    button,
    held: new Set<Animation>(),
    filters: new Map<HTMLElement, string>(),
  };
  return freezeContext;
}

export function setArchiveStopped(stopped: boolean): boolean {
  if (stopped === archiveClock.stopped) return stopped;
  const { ambient, backdrops, button, held, filters } = sharedFreezeContext();
  if (stopped) {
    // Freeze year travel, not the cards or Wheel. Preserve the sampled
    // backdrop brightness even if browsing changes the active drawer.
    for (const effect of ambient?.getAnimations() ?? []) {
      if (effect.playState !== 'running') continue;
      const time = effect.currentTime;
      effect.pause();
      if (time !== null) effect.currentTime = time;
      held.add(effect);
    }
    const poses = backdrops.map(backdrop => getComputedStyle(backdrop).filter);
    document.body.setAttribute('data-archive-stopped', '');
    backdrops.forEach((backdrop, index) => {
      filters.set(backdrop, backdrop.style.filter);
      backdrop.style.filter = poses[index];
    });
  } else {
    document.body.removeAttribute('data-archive-stopped');
    for (const [backdrop, filter] of filters) backdrop.style.filter = filter;
    filters.clear();
  }
  button?.setAttribute('aria-label', stopped ? 'Resume archive' : 'Stop archive');
  archiveClock.setStopped(stopped);
  if (!stopped) {
    for (const effect of held) if (effect.playState === 'paused') effect.play();
    held.clear();
  }
  return stopped;
}

export function toggleArchiveFreeze(): boolean {
  const content = document.getElementById('archive-content');
  if (content?.inert) return archiveClock.stopped;
  return setArchiveStopped(!archiveClock.stopped);
}

export function bindArchiveStop() {
  const content = document.getElementById('archive-content');
  const scene = document.getElementById('archive-scene');
  const button = content?.querySelector<HTMLButtonElement>('[data-archive-stop]');
  if (!content || !scene || !button) return;
  sharedFreezeContext();
  button.addEventListener('click', () => {
    toggleArchiveFreeze();
  });
}

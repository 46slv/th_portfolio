// Pure HUD readout derivation. Every value comes from real work metadata or
// live runtime state; nothing here invents coordinates, clocks or counts.
export type HudWork = {
  id?: string;
  title?: string;
  artist?: string;
  year?: string | number;
  tags?: readonly string[];
  x?: number;
  y?: number;
  url?: string;
};

// Single definition for the thin HUD icon box (16-unit viewBox scaled to 12px).
export const HUD_ICON_SIZE = 12;

export const HUD_LINK_KINDS: [RegExp, string][] = [
  [/(?:youtube\.com|youtu\.be)/i, 'YOUTUBE'],
  [/(?:booth\.pm)/i, 'BOOTH'],
  [/(?:soundcloud\.com)/i, 'SOUNDCLOUD'],
  [/(?:spotify\.com)/i, 'SPOTIFY'],
  [/(?:bandcamp\.com)/i, 'BANDCAMP'],
  [/(?:music\.apple\.com)/i, 'APPLE MUSIC'],
  [/(?:twitter\.com|x\.com)/i, 'X'],
  [/(?:instagram\.com)/i, 'INSTAGRAM'],
  [/(?:nicovideo\.jp|nico\.ms)/i, 'NICONICO'],
  [/(?:vimeo\.com)/i, 'VIMEO'],
  [/(?:github\.com)/i, 'GITHUB'],
];

export function linkKind(url: string | null | undefined): string {
  const value = (url ?? '').trim();
  if (!value) return 'NONE';
  if (/^mailto:/i.test(value)) return 'MAIL';
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'NONE';
  }
  if (!/^https?:$/i.test(parsed.protocol)) return 'NONE';
  for (const [pattern, kind] of HUD_LINK_KINDS) {
    if (pattern.test(parsed.hostname)) return kind;
  }
  const host = parsed.hostname.replace(/^www\./i, '').toUpperCase();
  return host || 'WEB';
}

export type YearCount = { year: string; count: number };

export function corpusSummary(works: readonly HudWork[]) {
  const tagSet = new Set<string>();
  const counts = new Map<string, number>();
  const numericYears: number[] = [];
  for (const work of works) {
    for (const tag of work.tags ?? []) {
      const value = String(tag).trim();
      if (value) tagSet.add(value);
    }
    const year = String(work.year ?? '').trim() || 'Unknown';
    counts.set(year, (counts.get(year) ?? 0) + 1);
    const numeric = Number(year);
    if (Number.isFinite(numeric) && /^\d{4}$/.test(year)) numericYears.push(numeric);
  }
  const years: YearCount[] = Array.from(counts, ([year, count]) => ({ year, count }))
    .sort((a, b) => {
      const an = /^\d+$/.test(a.year), bn = /^\d+$/.test(b.year);
      if (an && bn) return Number(b.year) - Number(a.year);
      if (an) return -1;
      if (bn) return 1;
      return a.year.localeCompare(b.year);
    });
  const minYear = numericYears.length ? Math.min(...numericYears) : null;
  const maxYear = numericYears.length ? Math.max(...numericYears) : null;
  return {
    total: works.length,
    tagCount: tagSet.size,
    tags: Array.from(tagSet).sort(),
    years,
    minYear,
    maxYear,
    yearRange: minYear !== null && maxYear !== null ? `${minYear}\u2013${maxYear}` : '—',
  };
}

export function matchesWork(work: HudWork, selectedTags: readonly string[], year: string | null) {
  const tags = work.tags ?? [];
  const tagMatch = selectedTags.length === 0 || tags.some(tag => selectedTags.includes(tag));
  const yearMatch = !year || String(work.year ?? '') === year;
  return tagMatch && yearMatch;
}

export function filterSummary(works: readonly HudWork[], selectedTags: readonly string[], year: string | null) {
  const matched = works.filter(work => matchesWork(work, selectedTags, year));
  return {
    total: works.length,
    matched: matched.length,
    ids: matched.map(work => work.id ?? ''),
    tags: selectedTags.slice(),
    allTags: selectedTags.length === 0,
    year: year ?? null,
    allYears: year === null,
    tagLabel: tagLabel(selectedTags),
    yearLabel: year ?? 'ALL',
  };
}

export function tagLabel(tags: readonly string[]) {
  return tags.length ? tags.join(' + ') : 'ALL';
}

export type AudioLabelInput = {
  stopped?: boolean;
  available?: boolean;
  playing?: boolean;
  muted?: boolean;
  starting?: boolean;
  failed?: boolean;
};

export function audioStateLabel(input: AudioLabelInput): string {
  if (input.stopped) return 'STOPPED';
  if (input.failed || !input.available) return input.failed ? 'UNAVAILABLE' : 'STANDBY';
  if (input.starting) return 'SYNC';
  if (!input.playing) return 'PAUSED';
  return input.muted ? 'MUTED' : 'LIVE';
}

export function formatClock(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export function formatCoordinate(value: number): string {
  const number = Number.isFinite(value) ? value : 0;
  return `${number >= 0 ? '+' : '-'}${Math.abs(number).toFixed(1)}`;
}

export function selectionReadout(work: HudWork | null | undefined) {
  if (!work) {
    return { title: 'NO SIGNAL', year: '—', tags: '—', coordinate: 'X — / Y —', link: 'NONE' };
  }
  const x = Number(work.x);
  const y = Number(work.y);
  return {
    title: work.title || 'Untitled',
    year: String(work.year ?? '—'),
    tags: (work.tags ?? []).join(' / ') || '—',
    coordinate: `X ${formatCoordinate(Number.isFinite(x) ? x : 0)} / Y ${formatCoordinate(Number.isFinite(y) ? y : 0)}`,
    link: linkKind(work.url),
  };
}

export type HudModeInput = {
  detailOpen?: boolean;
  filterOpen?: boolean;
  wheelOpen?: boolean;
  /** 1-based visible Wheel station, 0 when no station is rendered. */
  wheelIndex?: number;
  visibleCount?: number;
  /** 1-based visible focus number, 0 when no Point is focused. */
  focusIndex?: number;
  focusCount?: number;
};

export function modeReadout(input: HudModeInput) {
  let mode: 'DETAIL' | 'FILTER' | 'WHEEL' | 'EXPLORE' = 'EXPLORE';
  if (input.detailOpen) mode = 'DETAIL';
  else if (input.filterOpen) mode = 'FILTER';
  else if (input.wheelOpen) mode = 'WHEEL';
  let position = '';
  if (input.wheelOpen) {
    const index = Math.max(0, input.wheelIndex ?? 0);
    const count = Math.max(0, input.visibleCount ?? 0);
    position = `WHEEL ${String(index).padStart(2, '0')} / ${String(count).padStart(2, '0')}`;
  } else if ((input.focusIndex ?? 0) > 0) {
    position = `FOCUS ${String(input.focusIndex).padStart(2, '0')} / ${String(input.focusCount ?? 0).padStart(2, '0')}`;
  }
  return { mode, position };
}

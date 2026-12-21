let currentTags = new Set<string>();
let currentYear: string | null = null;

// Tag is a classification lens: any number of tags may be active and works
// matching any one of them remain visible (OR). Year stays single-select and
// combines with the tag set as AND.
export function setTags(tags: Iterable<string>) {
  currentTags = new Set(Array.from(tags).map(tag => String(tag).trim()).filter(Boolean));
}

export function getTags(): string[] {
  return Array.from(currentTags);
}

export function toggleTag(tag: string) {
  if (currentTags.has(tag)) currentTags.delete(tag);
  else currentTags.add(tag);
}

export function clearTags() {
  currentTags.clear();
}

// Single-tag replacement kept for callers that only have one classification.
export function setTag(tag: string | null) {
  currentTags = new Set(tag ? [tag] : []);
}

export function getTag() {
  const tags = getTags();
  return tags.length ? tags.join(' + ') : null;
}

export function setYear(year: string | null) {
  currentYear = year;
}

export function getYear() {
  return currentYear;
}

export function workMatchesFilter(
  workTags: readonly string[],
  workYear: string,
  selectedTags: readonly string[] = getTags(),
  year: string | null = getYear(),
) {
  const tagMatch = selectedTags.length === 0 || workTags.some(tag => selectedTags.includes(tag));
  const yearMatch = !year || workYear === year;
  return tagMatch && yearMatch;
}

export function applyWorkFilters() {
  const tags = getTags();
  const year = getYear();

  document.querySelectorAll<HTMLButtonElement>('button[data-filter-tag]').forEach((btn) => {
    const value = btn.dataset.filterTag ?? '__all__';
    btn.classList.remove('border-cyan-500', 'text-cyan-400');
    const pressed = value === '__all__' ? tags.length === 0 : tags.includes(value);
    btn.setAttribute('aria-pressed', String(pressed));
    if (pressed) btn.classList.add('border-cyan-500', 'text-cyan-400');
  });

  document.querySelectorAll<HTMLButtonElement>('button[data-filter-year]').forEach((btn) => {
    const value = btn.dataset.filterYear ?? '__all__';
    btn.classList.remove('border-cyan-500', 'text-cyan-400');
    const pressed = value === '__all__' ? year === null : year === value;
    btn.setAttribute('aria-pressed', String(pressed));
    if (pressed) btn.classList.add('border-cyan-500', 'text-cyan-400');
  });

  // Keep the first active option visible in the horizontal filter strip, so a
  // newly selected tag/year is never left scrolled out of its own panel.
  document.querySelectorAll<HTMLElement>('[data-filter-options]').forEach((options) => {
    const pressed = options.querySelector<HTMLElement>(
      '[aria-pressed="true"]:not([data-filter-tag="__all__"]):not([data-filter-year="__all__"])',
    );
    if (!pressed) return;
    const strip = options.getBoundingClientRect();
    if (!strip.width) return;
    const item = pressed.getBoundingClientRect();
    if (item.left < strip.left + 4) options.scrollLeft -= strip.left + 4 - item.left;
    else if (item.right > strip.right - 4) options.scrollLeft += item.right - strip.right + 4;
  });

  const matched: string[] = [];
  document.querySelectorAll<HTMLElement>('[data-work]').forEach((el) => {
    const workTags = (el.dataset.tags || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const workYear = el.dataset.year || '';
    if (workMatchesFilter(workTags, workYear, tags, year)) {
      matched.push(el.dataset.workId ?? '');
      el.classList.remove('is-inactive');
      el.classList.remove('is-active');
      el.removeAttribute('data-ghost');
    } else {
      el.classList.add('is-inactive');
      el.dataset.ghost = 'true';
      el.classList.remove('is-active');
      el.classList.remove('is-selected');
    }
  });

  window.dispatchEvent(new CustomEvent('work-filters-applied', {
    detail: { tags, year, matched },
  }));
}

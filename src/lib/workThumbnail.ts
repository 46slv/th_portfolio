// Use only the thumbnail URL already projected by WorkNode. The slot has
// its final dimensions before the request, so asynchronous loading can never
// move a hovered card or its link. A missing URL reserves no space; a pending
// or failed request keeps the dark placeholder surface instead of a white box.
export function workThumbnail(slot: HTMLElement, present: (update: () => void) => void = update => update()) {
  let current: HTMLImageElement | null = null;
  const failed = new Set<string>();
  const setState = (state: 'idle' | 'loading' | 'loaded' | 'error') => {
    if (slot.dataset) slot.dataset.thumbState = state;
    if (typeof slot.classList?.remove === 'function') slot.classList.remove('is-loading', 'is-loaded', 'is-error');
    if (state !== 'idle' && typeof slot.classList?.add === 'function') slot.classList.add(`is-${state}`);
  };

  return function show(url?: string, workUrl?: string, workTitle?: string) {
    current = null;
    slot.replaceChildren();
    slot.hidden = true;
    setState('idle');
    if (!url || failed.has(url) || !/^https:\/\/img\.youtube\.com\/vi\/[A-Za-z0-9_-]+\/mqdefault\.jpg$/.test(url))
      return;

    const image = document.createElement('img');
    current = image;
    slot.hidden = false;
    setState('loading');
    image.hidden = true;
    image.alt = '';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    const fail = () => {
      if (current !== image) return;
      if (failed.size < 96) failed.add(url);
      image.remove();
      // Retain the dark placeholder until this card is dismissed, keeping
      // text/link stable without flashing an empty white frame.
      setState('error');
    };
    image.addEventListener('load', () => {
      image.decode().then(() => present(() => {
        if (current !== image) return;
        image.hidden = false;
        setState('loaded');
        // Only a decoded image shares the explicit URL. Never add a keyboard stop.
        if (workUrl && /^https?:\/\//i.test(workUrl)) {
          const link = document.createElement('a');
          link.href = workUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.tabIndex = -1;
          link.setAttribute('aria-label', workTitle ? `Open work: ${workTitle}` : 'Open work');
          image.replaceWith(link);
          link.append(image);
        }
      })).catch(fail);
    }, { once: true });
    image.addEventListener('error', fail, { once: true });
    slot.append(image);
    image.src = url;
  };
}

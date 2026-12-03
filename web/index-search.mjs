const form = document.querySelector('[data-index-search]');

if (form) {
  const input = form.querySelector('input');
  const history = window.history;
  const savedQuery = history.state?.articleSearchQuery;
  if (typeof savedQuery === 'string') input.value = savedQuery;
  const clear = form.querySelector('[data-index-search-clear]');
  const retry = form.querySelector('[data-index-search-retry]');
  const count = document.querySelector('[data-index-search-count]');
  const empty = document.querySelector('[data-index-search-empty]');
  const unavailable = document.querySelector('[data-index-search-unavailable]');
  const fold = text => text.normalize('NFKC').toLowerCase();
  const normalize = text => fold(text).trim();
  const graphemes = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
    : null;
  const cards = Array.from(document.querySelectorAll('[data-index-search-text]'), card => ({
    card,
    id: card.dataset.indexSearchId,
    text: normalize(card.dataset.indexSearchText),
    excerpt: card.querySelector('[data-index-search-excerpt]'),
    excerptTerm: undefined,
  }));
  let composing = false;
  let bodyState = 'idle';
  let bodiesById;

  async function loadBodies() {
    bodyState = 'loading';
    try {
      const url = new URL('article-search.json', import.meta.url);
      const response = await fetch(url, { cache: 'no-cache', credentials: 'omit', redirect: 'error' });
      if (!response.ok) throw new Error('Could not load article search data');
      const bodies = await response.json();
      if (!bodies || cards.some(({ id }) => typeof bodies[id] !== 'string')) {
        throw new Error('Article search data does not match the index');
      }
      bodiesById = new Map(cards.map(({ id }) => {
        const original = bodies[id].trim();
        return [id, { original, folded: fold(original) }];
      }));
      bodyState = 'ready';
    } catch {
      bodyState = 'unavailable';
    }
    if (!composing) filterArticles();
  }

  function showExcerpt(entry, body, term) {
    const node = entry.excerpt;
    if (!node) return;
    if (!term) {
      if (!node.hidden) node.hidden = true;
      return;
    }
    if (entry.excerptTerm === term) {
      if (node.hidden) node.hidden = false;
      return;
    }

    // Map normalized offsets to the original text and stop once the excerpt has enough context.
    const offset = body.folded.indexOf(term);
    const segments = graphemes
      ? graphemes.segment(body.original)
      : body.original.match(/\P{M}[\p{M}\uFF9E\uFF9F]*|\p{M}+/gu) ?? [];
    const parts = [];
    let foldedEnd = 0;
    let first;
    let last;
    let hasTrailingText = false;
    for (const item of segments) {
      if (last !== undefined && parts.length === last + 48) {
        hasTrailingText = true;
        break;
      }
      const segment = typeof item === 'string' ? item : item.segment;
      if (last === undefined) {
        foldedEnd += fold(segment).length;
        if (first === undefined && foldedEnd > offset) first = parts.length;
        if (foldedEnd >= offset + term.length) last = parts.length + 1;
      }
      parts.push(segment);
    }
    if (first === undefined || last === undefined) {
      node.hidden = true;
      return;
    }
    const start = Math.max(0, first - 24);
    const label = document.createElement('span');
    label.className = 'index-search-excerpt-label';
    label.textContent = '本文より';
    const match = document.createElement('mark');
    match.textContent = parts.slice(first, last).join('');
    node.replaceChildren(label, start ? '…' : '', parts.slice(start, first).join(''),
      match, parts.slice(last).join(''), hasTrailingText ? '…' : '');
    entry.excerptTerm = term;
    node.hidden = false;
  }

  function filterArticles() {
    const value = input.value;
    if (value !== (history.state?.articleSearchQuery ?? '')) {
      try {
        history.replaceState({ ...history.state, articleSearchQuery: value }, '');
      } catch { /* Filtering remains usable when the browser cannot save history state. */ }
    }
    const query = normalize(value);
    const terms = query ? query.split(/\s+/) : [];
    if (query && bodyState === 'idle') void loadBodies();
    let matches = 0;
    for (const entry of cards) {
      const { card, id, text } = entry;
      const body = bodiesById?.get(id);
      const bodyTerms = terms.filter(term => !text.includes(term));
      card.hidden = bodyTerms.some(term => !body?.folded.includes(term));
      if (!card.hidden) matches += 1;
      showExcerpt(entry, body, card.hidden ? undefined : bodyTerms[0]);
    }
    const loading = Boolean(query) && bodyState === 'loading';
    const label = loading ? '本文を検索中' : `${matches}件`;
    if (count.textContent !== label) count.textContent = label;
    empty.hidden = loading || matches !== 0;
    unavailable.hidden = !query || bodyState !== 'unavailable';
    clear.disabled = input.value.length === 0;
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    composing = false;
    filterArticles();
  });
  input.addEventListener('input', event => {
    if (!composing && !event.isComposing) filterArticles();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!composing) filterArticles();
  });
  clear.addEventListener('click', () => {
    input.value = '';
    input.focus();
    filterArticles();
  });
  if (retry) {
    retry.hidden = false;
    retry.addEventListener('click', () => {
      if (bodyState !== 'unavailable' || composing) return;
      // The retry button is hidden while loading. Keep focus in the search section.
      if (document.activeElement === retry) count.focus({ preventScroll: true });
      void loadBodies();
      filterArticles();
    });
  }
  filterArticles();
  form.hidden = false;
}

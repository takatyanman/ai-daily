import {AUDIO_RATES, audioErrorMessage, createAudioReader, fetchAudioArchive, formatAudioTime, playRatePreference, savePlayRate, validateAudioArchive} from './audio-player.js?v=20261204-listening';
import {archiveTracks, createAudioQueue} from './audio-queue.js?v=20261206-unread-queue';
import {createReadingState} from './reading-state.js';

const dock = document.querySelector('[data-listen-dock]');
if (dock) initListening(dock);

function initListening(dock) {
  const find = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const audio = find('[data-listen-audio]');
  const toolbar = find('[data-listen-toolbar]');
  const unreadFilter = find('[data-index-filter="unread"]');
  const start = find('[data-listen-start]');
  const startLabel = find('[data-listen-start-label]');
  const availability = find('[data-listen-availability]');
  const retry = find('[data-listen-retry]');
  const open = find('[data-listen-open]');
  const dialog = find('[data-listen-dialog]');
  const close = find('[data-listen-close]');
  const title = find('[data-listen-title]');
  const subtitle = find('[data-listen-subtitle]');
  const detailTitle = find('[data-listen-detail-title]');
  const articleLink = find('[data-listen-article]');
  const time = find('[data-listen-time]');
  const progress = find('[data-listen-progress]');
  const seek = find('[data-listen-seek]');
  const speed = find('[data-listen-speed]');
  const previous = find('[data-listen-previous]');
  const next = all('[data-listen-next]');
  const toggles = all('[data-listen-toggle]');
  const queueList = find('[data-listen-queue]');
  const announcement = find('[data-listen-announcement]');
  const error = find('[data-listen-error]');
  const credit = find('[data-listen-credit]');
  const reading = createReadingState();
  const session = navigator.mediaSession;
  const articleLinks = all('.article-card :is(h3 a, .read-link, .card-visual)');
  const readLinks = all('.article-card .read-link').map(link => ({link, label: link.firstChild, name: link.getAttribute('aria-label')}));
  const localUrl = id => new URL(`./articles/${id}.html`, new URL('../', dock.dataset.audioManifest)).href;
  const rows = new Map(all('[data-index-search-id]').map(card => {
    const id = card.dataset.indexSearchId;
    return [id, {
      card, id, title: card.querySelector('h3 a').textContent,
      control: card.querySelector('[data-listen-row]'),
      play: card.querySelector('[data-listen-row-play]'),
      length: card.querySelector('[data-listen-duration]'),
    }];
  }));

  let available = new Map(), archiveState = 'loading';
  let queue, tracks = [], activeRow, nextRow, last = -1, scrubbing = false;
  let unreadSelection;
  const playedTracks = new Set();
  let openArticleInNewTab = false;
  let rate = playRatePreference(window);
  for (const value of AUDIO_RATES) speed.add(new Option(`${value}倍`, value));
  speed.value = String(rate);

  function visibleTracks() {
    return [...rows.values()].filter(({card, id}) => !card.hidden && available.has(id)).map(({id}) => available.get(id));
  }

  function updateAvailability() {
    const visible = visibleTracks().length;
    const filtered = toolbar.dataset.filtered === 'true';
    start.disabled = archiveState !== 'ready' || !visible || toolbar.dataset.searching === 'true';
    startLabel.textContent = filtered ? '表示順に再生' : '最新から再生';
    let message;
    if (archiveState === 'loading') message = '音声付きの記事を確認中';
    else if (archiveState === 'failed') message = '音声一覧を取得できませんでした。';
    else if (archiveState === 'unsupported') message = 'このブラウザーでは音声ファイルを再生できません。';
    else if (toolbar.dataset.searching === 'true') message = '';
    else message = visible ? `音声付き ${visible}本` : '表示中の一覧に音声付きの記事がありません。';
    if (availability.textContent !== message) availability.textContent = message;
    availability.hidden = !message;
    retry.hidden = archiveState !== 'failed';
  }

  async function loadArchive() {
    archiveState = audio.canPlayType('audio/mpeg') ? 'loading' : 'unsupported';
    updateAvailability();
    if (archiveState === 'unsupported') return;
    const manifestUrl = dock.dataset.audioManifest;
    try {
      const manifest = await fetchAudioArchive(window, manifestUrl);
      const editions = validateAudioArchive(manifest, {manifestUrl, pageUrl: location.href});
      const matching = editions.filter(({day}) => day.articles.every(article => {
        const row = rows.get(article.id);
        return row?.title === article.title && row.card.dataset.audioContentHash === article.articleHash;
      }));
      available = new Map(archiveTracks(matching).map(track => [track.article.id, track]));
      for (const [id, {article}] of available) {
        const row = rows.get(id);
        row.control.hidden = false;
        row.length.textContent = formatAudioTime(article.end - article.start);
        setToggle(row.play, false, `${article.title}を再生`);
      }
      archiveState = 'ready';
    } catch { archiveState = 'failed'; }
    updateAvailability();
  }

  function setToggle(button, playing, label) {
    if (button.getAttribute('aria-label') === label && button.firstElementChild.dataset.playerIcon === (playing ? 'pause' : 'play')) return;
    button.firstElementChild.dataset.playerIcon = playing ? 'pause' : 'play';
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function drawQueue(currentIndex = -1) {
    queueList.replaceChildren(...tracks.map(({article}, index) => {
      const item = document.createElement('li'), button = document.createElement('button');
      const name = document.createElement('span'), meta = document.createElement('span');
      button.type = 'button';
      button.dataset.listenIndex = String(index);
      if (index === currentIndex) button.setAttribute('aria-current', 'true');
      name.textContent = article.title;
      meta.textContent = `${article.id.slice(5, 10).replace('-', '/')} · ${formatAudioTime(article.end - article.start)}`;
      button.append(name, meta);
      item.append(button);
      return item;
    }));
  }

  function refreshUnreadQueue(state) {
    if (!unreadSelection || state.phase === 'finished') return false;
    // Only revise the tail, so an active or paused reader keeps its position.
    // After a backward jump, keep tracks already visited available for replay.
    const firstPending = state.queueIndex + 1;
    const originalIndex = unreadSelection.indexOf(state.track);
    const pending = unreadSelection.slice(originalIndex + 1).filter(track => playedTracks.has(track) || !reading.has(track.article.id));
    if (tracks.length === firstPending + pending.length &&
        pending.every((track, i) => track === tracks[firstPending + i])) return false;

    const focused = queueList.contains(document.activeElement) ? tracks[Number(document.activeElement.dataset.listenIndex)] : null;
    // createAudioQueue uses this same array for automatic and manual advance.
    tracks.splice(firstPending, tracks.length - firstPending, ...pending);
    drawQueue(state.queueIndex);
    if (focused) {
      const index = tracks.indexOf(focused);
      queueList.children[index >= 0 ? index : state.queueIndex].firstElementChild.focus({preventScroll: true});
    }
    return true;
  }

  function drawPosition(elapsed, duration) {
    if (!scrubbing) seek.value = String(elapsed);
    time.textContent = `${formatAudioTime(scrubbing ? seek.valueAsNumber : elapsed)} / ${formatAudioTime(duration)}`;
    progress.value = elapsed / duration;
  }

  function updateArticleLinks(keepPlayback) {
    if (keepPlayback === openArticleInNewTab) return;
    openArticleInNewTab = keepPlayback;
    for (const link of articleLinks) {
      if (keepPlayback) {
        link.target = '_blank';
        link.rel = 'noopener';
        link.setAttribute('aria-describedby', 'listen-article-link-note');
      } else {
        link.removeAttribute('target');
        link.removeAttribute('rel');
        link.removeAttribute('aria-describedby');
      }
    }
    const label = keepPlayback ? '本文を別タブで読む' : '本文を読む';
    for (const entry of readLinks) {
      entry.label.textContent = label;
      entry.link.setAttribute('aria-label', entry.name.replace(/本文を読む$/, label));
    }
  }

  function update(state) {
    if (unreadSelection && state.queueIndex !== last) {
      playedTracks.add(state.track);
      if (state.queueIndex < last) refreshUnreadQueue(state);
    }
    const {article, edition} = state.track;
    const duration = article.end - article.start;
    const elapsed = Math.max(0, Math.min(duration, state.position - article.start));
    const playing = state.phase === 'playing' || state.phase === 'loading';
    updateArticleLinks(playing || state.phase === 'paused');
    const hasNext = state.queueIndex < tracks.length - 1;
    const followingRow = hasNext ? rows.get(tracks[state.queueIndex + 1].article.id) : null;
    if (nextRow !== followingRow) {
      nextRow?.card.removeAttribute('data-listen-up-next');
      nextRow = followingRow;
      nextRow?.card.setAttribute('data-listen-up-next', '');
    }
    const label = playing ? '一時停止' : state.phase === 'error' ? 'もう一度試す' : state.phase === 'paused' ? '再開' : state.phase === 'finished' ? 'もう一度聴く' : '再生';
    if (state.queueIndex !== last) {
      if (activeRow) {
        activeRow.card.removeAttribute('data-listen-current');
        setToggle(activeRow.play, false, `${activeRow.title}を再生`);
      }
      activeRow = rows.get(article.id);
      activeRow.card.setAttribute('data-listen-current', '');
      title.textContent = article.title;
      detailTitle.textContent = article.title;
      articleLink.href = localUrl(article.id);
      open.setAttribute('aria-label', `再生リストを開く。${article.title}`);
      seek.max = String(duration);
      scrubbing = false;
      if (last >= 0) queueList.children[last]?.firstElementChild.removeAttribute('aria-current');
      queueList.children[state.queueIndex].firstElementChild.setAttribute('aria-current', 'true');
      if (session && typeof MediaMetadata === 'function') {
        try { session.metadata = new MediaMetadata({title: article.title, artist: 'あなたの朝の3本', album: edition.date}); } catch { /* Optional system controls. */ }
      }
      last = state.queueIndex;
    }
    drawPosition(elapsed, duration);
    previous.disabled = state.queueIndex === 0;
    next.forEach(button => { button.disabled = !hasNext; });
    const playerLabel = state.phase === 'finished' ? '連続再生を始めた記事から聴き直す' : label;
    toggles.forEach(button => setToggle(button, playing, playerLabel));
    setToggle(activeRow.play, playing, `${article.title}を${label}`);
    const phaseLabel = {idle: '再生できます', loading: '読み込み中', playing: '再生中', paused: '一時停止中', error: '再生できませんでした', finished: '再生完了'}[state.phase];
    const detail = `${state.queueIndex + 1} / ${tracks.length} · ${phaseLabel}`;
    if (subtitle.textContent !== detail) subtitle.textContent = detail;
    const spoken = `${phaseLabel}。${article.title}`;
    if (announcement.textContent !== spoken) announcement.textContent = spoken;
    const playbackError = state.error ? audioErrorMessage(state.error) : '';
    const rateError = state.rateUnavailable ? `設定は${state.rate}倍速です。現在の速度を反映できなかったため、再生速度を選び直してください。` : '';
    error.hidden = !playbackError && !rateError;
    const message = [playbackError, rateError].filter(Boolean).join(' ');
    if (error.textContent !== message) error.textContent = message;
    if (session) {
      try {
        session.playbackState = playing ? 'playing' : state.phase === 'finished' ? 'none' : 'paused';
        session.setPositionState?.({duration, playbackRate: state.actualRate || state.rate, position: elapsed});
      } catch { /* Optional system controls. */ }
    }
  }

  function startQueue(id) {
    if (toolbar.dataset.searching === 'true') return;
    const selection = visibleTracks();
    const index = id ? selection.findIndex(track => track.article.id === id) : 0;
    if (!selection.length || index < 0) return;
    queue?.dispose();
    activeRow?.card.removeAttribute('data-listen-current');
    tracks = selection;
    unreadSelection = unreadFilter.getAttribute('aria-pressed') === 'true' ? selection.slice() : null;
    playedTracks.clear();
    last = -1;
    drawQueue();
    const {voice} = tracks[index].edition;
    const license = document.createElement('a'), source = document.createElement('a');
    license.href = voice.licenseUrl; license.textContent = voice.licenseTitle;
    source.href = voice.sourceUrl; source.textContent = '音声モデルの出典';
    for (const link of [license, source]) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    credit.replaceChildren(`合成音声 ${voice.name} / ${voice.credit}　`, license, '　', source);
    dock.hidden = false;
    document.body.classList.add('has-listen-dock');
    queue = createAudioQueue({audio, tracks, createReader: createAudioReader, startIndex: index, onChange: update, onComplete: articleId => {
      const card = rows.get(articleId).card;
      reading.set(articleId);
      if (card.hidden && card.contains(document.activeElement)) open.focus({preventScroll: true});
    }});
    queue.setRate(rate);
    void queue.play();
  }

  function togglePlayback() {
    if (!queue) return;
    if (['playing', 'loading'].includes(queue.state().phase)) queue.pause();
    else void queue.play();
  }

  function seekTo(value) {
    if (!queue || !Number.isFinite(value)) return;
    const {track, queueIndex} = queue.state();
    const {start, end} = track.article;
    const position = Math.max(start, Math.min(end - 0.02, start + value));
    void queue.select(queueIndex, {position});
  }

  function relativePosition() {
    const {track, position} = queue.state();
    return position - track.article.start;
  }

  start.addEventListener('click', () => startQueue());
  retry.addEventListener('click', () => {
    if (document.activeElement === retry) find('[data-index-search-count]').focus({preventScroll: true});
    void loadArchive();
  });
  for (const {id, play} of rows.values()) {
    play.addEventListener('click', () => {
      const state = queue?.state();
      if (state?.track.article.id !== id) startQueue(id);
      else if (state.phase === 'finished') void queue.select(state.queueIndex, {startPlayback: true});
      else togglePlayback();
    });
  }
  toggles.forEach(button => button.addEventListener('click', togglePlayback));
  next.forEach(button => button.addEventListener('click', () => void queue?.next()));
  previous.addEventListener('click', () => void queue?.previous());
  queueList.addEventListener('click', event => {
    const target = event.target.closest('[data-listen-index]');
    if (target) void queue.select(Number(target.dataset.listenIndex), {startPlayback: true});
  });
  open.addEventListener('click', () => {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else { dialog.setAttribute('open', ''); close.focus(); }
    queueList.querySelector('[aria-current]')?.scrollIntoView({block: 'nearest'});
  });
  function closeDialog() {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    open.focus({preventScroll: true});
  }
  close.addEventListener('click', closeDialog);
  dialog.addEventListener('click', event => { if (event.target === dialog) closeDialog(); });
  seek.addEventListener('input', () => { scrubbing = true; update(queue.state()); });
  seek.addEventListener('change', () => { scrubbing = false; seekTo(seek.valueAsNumber); });
  for (const event of ['blur', 'pointercancel']) seek.addEventListener(event, () => { scrubbing = false; update(queue.state()); });
  speed.addEventListener('change', () => {
    rate = Number(speed.value);
    if (AUDIO_RATES.includes(rate)) { queue?.setRate(rate); savePlayRate(window, rate); }
  });
  document.addEventListener('article-filter-change', updateAvailability);
  reading.watch(() => {
    if (queue && refreshUnreadQueue(queue.state())) update(queue.state());
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') queue?.syncRate(); });
  window.addEventListener('pageshow', () => queue?.syncRate());
  if (session) {
    const actions = {
      play: () => void queue?.play(), pause: () => queue?.pause(), stop: () => queue?.stop(),
      nexttrack: () => void queue?.next(), previoustrack: () => void queue?.previous(),
      seekbackward: details => { if (queue) seekTo(relativePosition() - (details.seekOffset || 10)); },
      seekforward: details => { if (queue) seekTo(relativePosition() + (details.seekOffset || 10)); },
      seekto: details => seekTo(details.seekTime),
    };
    for (const [action, handler] of Object.entries(actions)) {
      try { session.setActionHandler(action, handler); } catch { /* Optional system controls. */ }
    }
  }
  void loadArchive();
}

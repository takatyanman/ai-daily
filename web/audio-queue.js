export function archiveTracks(editions) {
  return editions.flatMap(edition => edition.day.articles.map((article, chapter) => ({edition, article, chapter})));
}

/** Keep the media element and the reader's controls across archived recordings. */
export function createAudioQueue({audio, tracks, createReader, startIndex = 0, prepare, onChange, onComplete}) {
  const startingTrack = tracks[startIndex];
  let index = startIndex, reader, loadedEdition, token = 0;
  let phase = 'idle', error = null, rate = 1, resumeAfterLoad = false, disposed = false;
  let targetPosition = tracks[index].article.start;
  const state = () => {
    const track = tracks[index], media = reader?.state();
    return {
      rate, error: media?.error || error, rateUnavailable: media?.rateUnavailable ?? false,
      actualRate: media?.actualRate, phase: phase || media.phase, position: media?.position ?? targetPosition,
      track, queueIndex: index, queueLength: tracks.length,
    };
  };
  const emit = () => { if (!disposed) onChange(state()); };
  const active = () => ['playing', 'loading'].includes(state().phase);

  function update(media, reason) {
    const {article, edition} = tracks[index];
    const completed = reason === 'end' || (reason === 'progress' && media.phase === 'playing' && !audio.seeking &&
      article.end < edition.day.duration && media.position + 0.001 >= article.end);
    if (!phase && completed) {
      onComplete(article.id);
      if (index + 1 >= tracks.length) {
        phase = 'finished';
        reader.pause();
      } else {
        const next = tracks[index + 1];
        if (next.edition === edition && next.article.start === article.end && reason === 'progress') {
          index += 1;
          emit();
        } else void select(index + 1, {startPlayback: true});
      }
      return;
    }
    emit();
  }

  async function select(next, {startPlayback = active(), position} = {}) {
    if (disposed || !Number.isInteger(next) || next < 0 || next >= tracks.length) return;
    const track = tracks[next], edition = track.edition;
    index = next;
    targetPosition = position ?? track.article.start;
    error = null;
    if (reader && edition === loadedEdition) {
      phase = null;
      reader.seekTo(targetPosition);
      if (startPlayback) await reader.play();
      else if (['loading', 'playing'].includes(reader.state().phase)) reader.pause();
      return;
    }

    const request = ++token;
    reader?.dispose();
    reader = null;
    phase = startPlayback ? 'loading' : 'idle';
    resumeAfterLoad = startPlayback;
    try {
      const pending = prepare?.(edition);
      if (pending) {
        // A click during this wait can change the request without letting it autoplay later.
        if (!startPlayback) phase = 'paused';
        emit();
        await pending;
      }
    } catch {
      if (request !== token) return;
      phase = 'error'; error = 'edition-fetch'; emit();
      return;
    }
    if (request !== token) return;
    loadedEdition = edition;
    audio.src = edition.day.url;
    audio.load();
    reader = createReader({audio, articles: edition.day.articles, duration: edition.day.duration, startIndex: track.chapter, onChange: update});
    reader.setRate(rate);
    if (targetPosition !== track.article.start) reader.seekTo(targetPosition);
    if (phase !== 'paused') phase = null;
    if (resumeAfterLoad) await reader.play();
    else emit();
  }

  return {
    state, select,
    play() {
      if (disposed) return;
      if (phase === 'loading' || (!reader && phase === 'paused')) {
        resumeAfterLoad = true; phase = 'loading'; emit();
      } else if (phase === 'finished') return select(tracks.indexOf(startingTrack), {startPlayback: true});
      else if (reader) { phase = null; return reader.play(); }
      else return select(index, {startPlayback: true, position: targetPosition});
    },
    pause() {
      if (disposed) return;
      if (reader) reader.pause();
      else if (phase === 'loading') { resumeAfterLoad = false; phase = 'paused'; emit(); }
    },
    previous() { return select(index - 1); },
    next() { return select(index + 1); },
    restart() { return select(index); },
    stop() {
      if (disposed) return;
      token += 1;
      reader?.dispose(); reader = null;
      index = tracks.indexOf(startingTrack); phase = 'idle'; error = null;
      targetPosition = tracks[index].article.start;
      emit();
    },
    setRate(next) { rate = next; if (reader) reader.setRate(next); else emit(); },
    syncRate() { reader?.syncRate(); },
    dispose() { disposed = true; token += 1; reader?.dispose(); },
  };
}

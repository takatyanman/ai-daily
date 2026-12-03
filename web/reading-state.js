const articleId = /^\d{4}-\d{2}-\d{2}-[123]$/;
const keyPrefix = 'ai-daily-read:';
const perWindow = new WeakMap();

export function createReadingState(win = window) {
  if (!perWindow.has(win)) perWindow.set(win, new Map());
  const temporary = perWindow.get(win);
  return {
    has(id) {
      if (temporary.has(id)) return temporary.get(id);
      try { return win.localStorage.getItem(keyPrefix + id) === '1'; } catch { return false; }
    },
    set(id, read = true) {
      if (!articleId.test(id)) return;
      try {
        if (read) win.localStorage.setItem(keyPrefix + id, '1');
        else win.localStorage.removeItem(keyPrefix + id);
        temporary.delete(id);
      } catch { temporary.set(id, read); }
      win.dispatchEvent(new Event('article-read-change'));
    },
    watch(callback) {
      win.addEventListener('article-read-change', callback);
      win.addEventListener('pageshow', callback);
      win.addEventListener('storage', event => {
        if (event.key === null || event.key?.startsWith(keyPrefix)) callback();
      });
    },
  };
}

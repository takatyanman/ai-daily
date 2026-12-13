import {createHash} from 'node:crypto';
import {articleIllustrationPath, renderArticleThumbnailSvg} from './illustrations.mjs';

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const escapeAttribute = escapeHtml;
// Change with the audio UI so newly rendered pages bypass older browser assets.
const AUDIO_UI_REVISION = '20261127-figure-viewer';
const AUDIO_PLAYER_REVISION = '20261204-listening';
const INDEX_SEARCH_REVISION = '20261204-unread';
const INDEX_LISTENING_REVISION = '20261206-unread-queue';

function absolute(path, baseUrl) {
  return new URL(path, baseUrl).href;
}

function articleUrl(article, baseUrl) {
  return absolute(`articles/${encodeURIComponent(String(article.id))}.html`, baseUrl);
}

/** A related article is a single local reference, never an author-supplied URL. */
export function relatedArticleReference(article) {
  const reference = article?.reading?.relatedArticle;
  if (!reference || typeof reference !== 'object' || Array.isArray(reference)) return null;
  const keys = Object.keys(reference);
  if (keys.length !== 2 || !keys.includes('id') || !keys.includes('title')) return null;
  if (typeof reference.id !== 'string' || !/^\d{4}-\d{2}-\d{2}-[123]$/.test(reference.id)) return null;
  if (typeof reference.title !== 'string' || !reference.title.trim() || reference.title.length > 200) return null;
  return reference;
}

export function renderRelatedArticle(article, baseUrl) {
  const reference = relatedArticleReference(article);
  if (!reference) return '';
  return `<p class="diagram-link">関連する過去記事：<a href="${escapeAttribute(articleUrl(reference, baseUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(reference.title)}<span aria-hidden="true"> ↗</span></a></p>`;
}

function dateInfo(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return {
    iso: date.toISOString(),
    date: new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
    }).format(date),
    time: new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date),
  };
}

function publishedDate(value, { showTime = false } = {}) {
  const date = dateInfo(value);
  if (!date) return '';
  return `<time datetime="${escapeAttribute(date.iso)}">${escapeHtml(date.date)}${showTime ? ` ${escapeHtml(date.time)} JST` : ''}</time>`;
}

function sourceUrl(value) {
  try {
    const url = new URL(String(value));
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Only explicitly supported, public image origins may be embedded in a quoted figure. */
export function figureImageUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
    const host = url.hostname;
    if (host === 'takatyanman.github.io') {
      return /^\/ai-daily\/figures\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(?:png|jpe?g|webp)$/.test(url.pathname) && !url.search ? url.href : null;
    }
    return host === 'jreast.co.jp' || host.endsWith('.jreast.co.jp') ||
      host === 'jrestartup.co.jp' || host.endsWith('.jrestartup.co.jp') ||
      host === 'prtimes.jp' || host.endsWith('.prtimes.jp') || host === 'prcdn.freetls.fastly.net' || host === 'upload.wikimedia.org' || host === 'thumb.wikimedia.org' ? url.href : null;
  } catch {
    return null;
  }
}

export function localFigureFilename(value) {
  const safe = figureImageUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  return url.hostname === 'takatyanman.github.io' ? url.pathname.slice('/ai-daily/figures/'.length) : null;
}

function secureSourceUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : null;
  } catch {
    return null;
  }
}

const sourceFigureAnchor = (position) => `source-figure-${position + 1}`;

/** The explanatory text is deliberately adjacent to, and separate from, the quoted material. */
export function renderSourceFigures(article, after, { anchors = false } = {}) {
  const figures = Array.isArray(article?.reading?.figures) ? article.reading.figures.slice(0, 2) : [];
  const sources = new Set((Array.isArray(article.sources) ? article.sources : []).map(source => secureSourceUrl(source.url)).filter(Boolean));
  return figures.map((figure, position) => {
    if (!figure || figure.after !== after) return '';
    const image = figureImageUrl(figure.url), source = secureSourceUrl(figure.sourceUrl);
    const usage = figure.usage ?? 'quote', license = secureSourceUrl(figure.licenseUrl);
    if (!image || !source || !sources.has(source) || !['quote', 'licensed', 'original'].includes(usage)) return '';
    if (usage === 'licensed' && (!license || typeof figure.licenseTitle !== 'string' || !figure.licenseTitle.trim())) return '';
    const label = usage === 'licensed' ? '写真（利用条件に基づき掲載）' : usage === 'original' ? '公開データから作図' : '資料から引用';
    const anchor = anchors ? ` id="${sourceFigureAnchor(position)}" tabindex="-1"` : '';
    return `<figure class="source-figure"${anchor}>
          <span class="figure-label">${label}</span>
          <a class="source-image-link" href="${escapeAttribute(image)}" target="_blank" rel="noopener noreferrer"><img src="${escapeAttribute(image)}" alt="${escapeAttribute(figure.alt)}" style="max-width:100%;height:auto" loading="lazy" decoding="async" referrerpolicy="no-referrer">${anchors ? '<span class="source-image-zoom-label">拡大して見る</span>' : ''}</a>
          <figcaption><strong>${escapeHtml(figure.caption)}</strong><span class="source-figure-credit">${escapeHtml(figure.credit)}</span><a href="${escapeAttribute(source)}" target="_blank" rel="noopener noreferrer">出典：${escapeHtml(figure.sourceTitle)}<span aria-hidden="true"> ↗</span></a>${license ? `<a class="figure-license" href="${escapeAttribute(license)}" target="_blank" rel="noopener noreferrer">利用条件：${escapeHtml(figure.licenseTitle)}<span aria-hidden="true"> ↗</span></a>` : ''}</figcaption>
          <p class="figure-commentary"><strong>ここに注目：</strong>${escapeHtml(figure.commentary)}</p>
        </figure>`;
  }).filter(Boolean).join('\n');
}

function hasSourceFigures(article, count) {
  return (Array.isArray(article?.reading?.figures) ? article.reading.figures.slice(0, 2) : []).some(figure =>
    Number.isInteger(figure?.after) && figure.after >= 0 && figure.after < count && renderSourceFigures(article, figure.after));
}

/** Preview only a figure that is also eligible to appear with the article's explanation. */
function indexFigure(article) {
  const count = String(article?.body || '').trim().split(/\r?\n\s*\r?\n/).filter(Boolean).length;
  const figures = Array.isArray(article?.reading?.figures) ? article.reading.figures.slice(0, 2) : [];
  const position = figures.findIndex(figure => Number.isInteger(figure?.after) && figure.after >= 0 && figure.after < count &&
    ['alt', 'caption', 'sourceTitle', 'sourceUrl', 'credit', 'commentary'].every(key => typeof figure[key] === 'string' && figure[key].trim()) &&
    renderSourceFigures({ ...article, reading: { ...article.reading, figures: [figure] } }, figure.after));
  return position < 0 ? null : { ...figures[position], anchor: sourceFigureAnchor(position) };
}

function indexVisual(article, baseUrl, figure) {
  const href = articleUrl(article, baseUrl);
  if (figure) return `<a class="card-visual" href="${escapeAttribute(`${href}#${figure.anchor}`)}" aria-label="${escapeAttribute(`${article.title}の図と出典を見る`)}" title="${escapeAttribute(`${figure.caption} ${figure.credit}`)}"><img data-article-preview="figure" src="${escapeAttribute(figureImageUrl(figure.url))}" alt="${escapeAttribute(figure.alt)}" width="480" height="360" style="display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:contain" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>`;
  return hasDiagram(article) ? `<a class="card-visual" href="${escapeAttribute(href)}" tabindex="-1" aria-hidden="true">${renderArticleThumbnailSvg(article)}</a>` : '';
}

function metadata(article, { showTime = false } = {}) {
  const kind = article.kind || 'ニュース';
  return `<div class="article-meta">
    ${article.category ? `<span class="category">${escapeHtml(article.category)}</span>` : ''}
    <span>${escapeHtml(kind)}</span>
    ${publishedDate(article.publishedAt, { showTime })}
    <span class="reading-time">約${readingMinutes(article)}分</span>
    <span class="ai-badge">AI作成</span>
  </div>`;
}

function readingMinutes(article) {
  return Math.max(1, Math.ceil(String(article.body || '').replace(/\s/g, '').length / 500));
}

function hasDiagram(article) {
  const diagram = article?.reading?.diagram;
  return Boolean(diagram && Array.isArray(diagram.items) && diagram.items.length >= 2);
}

function illustration(article, baseUrl) {
  if (!hasDiagram(article)) return '';
  const diagram = article.reading.diagram;
  const items = diagram.items.slice(0, 4);
  return `<figure class="story-visual">
        <figcaption><span class="figure-label">ひと目でわかる</span><h2>${escapeHtml(diagram.title)}</h2></figcaption>
        <img src="${escapeAttribute(absolute(articleIllustrationPath(article), baseUrl))}" width="840" height="290" alt="${escapeAttribute(items.map(item => item.label).join(diagram.type === 'compare' ? ' ／ ' : ' → '))}" decoding="async">
        <ol class="visual-legend legend-${items.length}">${items.map(item => `<li><strong>${escapeHtml(item.label)}</strong>${item.text ? `<span>${escapeHtml(item.text)}</span>` : ''}</li>`).join('')}</ol>
        ${diagram.caption ? `<p class="figure-note">${escapeHtml(diagram.caption)}</p>` : ''}
      </figure>`;
}

function takeaways(article) {
  const points = article?.reading?.takeaways;
  if (!Array.isArray(points) || !points.length) return '';
  return `<aside class="reading-overview" aria-labelledby="takeaways-title">
        <h2 id="takeaways-title"><span aria-hidden="true">◷</span> まず、ここだけ</h2>
        <ol>${points.slice(0, 3).map(point => `<li>${escapeHtml(point)}</li>`).join('')}</ol>
      </aside>`;
}

export function articleAudioHash(article) {
  return createHash('sha256').update(JSON.stringify([
    article.id, article.title, article.body,
    (article.reading?.sections || []).map(section => [section.heading, section.start]),
    article.reading?.action || '',
  ])).digest('hex');
}

function speechPlayer(article, baseUrl) {
  return `<section class="speech-player" data-speech-player data-audio-manifest="${escapeAttribute(absolute('audio/index.json', baseUrl))}" data-audio-fallback="${escapeAttribute(absolute(`speech.js?v=${AUDIO_UI_REVISION}`, baseUrl))}" data-article-id="${escapeAttribute(article.id)}" data-audio-content-hash="${articleAudioHash(article)}" hidden aria-labelledby="speech-title" aria-describedby="speech-help">
        <h2 id="speech-title" class="audio-visually-hidden">音声で聴く</h2>
        <p class="audio-current" data-audio-current data-audio-only hidden></p>
        <audio data-audio-element preload="metadata" hidden></audio>
        <div class="speech-controls">
          <button type="button" class="speech-toggle" data-speech-toggle disabled>音声を確認中</button>
          <button type="button" data-speech-stop disabled>停止</button>
          <label class="speech-rate" for="speech-rate"><span class="audio-visually-hidden">再生速度</span>
            <select id="speech-rate" data-speech-rate>
              <option value="0.8">0.8倍</option>
              <option value="1" selected>1倍</option>
              <option value="1.2">1.2倍</option>
              <option value="1.5">1.5倍</option>
              <option value="2">2倍</option>
              <option value="2.5">2.5倍</option>
              <option value="3">3倍</option>
            </select>
          </label>
        </div>
        <progress data-speech-progress value="0" max="1" aria-label="読み上げの進み具合"></progress>
        <label class="audio-position" data-audio-only hidden><span data-audio-time>0:00 / 0:00</span><input type="range" data-audio-seek min="0" max="1" value="0" step="0.1" aria-label="音声の再生位置"></label>
        <div class="audio-follow-controls" data-audio-only hidden>
          <label><input type="checkbox" data-audio-follow checked> 本文を自動で追う</label>
          <button type="button" data-audio-locate>再生位置へ</button>
        </div>
        <p class="speech-status" data-speech-status role="status" aria-live="polite" aria-atomic="true">音声ファイルを確認しています。</p>
        <details class="audio-details">
          <summary>この日の記事・再生の詳細</summary>
          <div class="speech-controls audio-chapter-controls" data-audio-only hidden>
            <button type="button" data-audio-previous>前の記事</button>
            <button type="button" data-audio-restart>記事の先頭</button>
            <button type="button" data-audio-next>次の記事</button>
          </div>
          <ol class="audio-chapters" data-audio-chapters data-audio-only hidden aria-label="この日の記事"></ol>
          <p class="speech-help" data-audio-sync-status data-audio-only hidden></p>
          <p id="speech-help" class="speech-help">開いている記事から、音声のある過去の日付へ続けて再生します。画面をロックしても聴けますが、端末やブラウザの設定、通信状態によって停止する場合があります。</p>
          <p class="audio-credit" data-audio-credit data-audio-only hidden></p>
        </details>
        <p class="speech-help" data-audio-fallback-reason hidden></p>
        <button type="button" class="audio-fallback" data-audio-use-fallback hidden>端末の読み上げに切り替える</button>
      </section>
      <noscript><p class="speech-noscript">音声読み上げを使うには、JavaScriptを有効にしてください。</p></noscript>`;
}

function articleBody(article, paragraphs) {
  const sections = Array.isArray(article?.reading?.sections) ? article.reading.sections : [];
  const starts = new Map(sections.filter(section => Number.isInteger(section.start) && section.start >= 0 && section.start < paragraphs.length).map(section => [section.start, section.heading]));
  return paragraphs.map((paragraph, index) => `${starts.has(index) ? `        <h2 class="story-heading" id="section-${index}" data-speech-chunk data-audio-cue="section-${index}">${escapeHtml(starts.get(index))}</h2>\n` : ''}        <p data-speech-chunk data-audio-cue="paragraph-${index}">${escapeHtml(paragraph)}</p>${renderSourceFigures(article, index, { anchors: true })}`).join('\n');
}

function document({ title, description, baseUrl, content, pageClass = '' }) {
  const homeUrl = absolute('./', baseUrl);
  const feedUrl = absolute('feed.xml', baseUrl);
  const stylesheetUrl = absolute(`style.css?v=${pageClass === 'article-page' ? AUDIO_PLAYER_REVISION : AUDIO_UI_REVISION}`, baseUrl);
  const indexPage = pageClass === 'index-page';
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <meta name="description" content="${escapeAttribute(description)}">
  <meta name="theme-color" content="#254b3e">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="${escapeAttribute(stylesheetUrl)}">${indexPage ? `\n  <link rel="stylesheet" href="${escapeAttribute(absolute(`index-search.css?v=${INDEX_SEARCH_REVISION}`, baseUrl))}">\n  <link rel="stylesheet" href="${escapeAttribute(absolute(`index-listening.css?v=${AUDIO_PLAYER_REVISION}`, baseUrl))}">` : ''}
  <link rel="alternate" type="application/rss+xml" title="あなたの朝の3本 RSS" href="${escapeAttribute(feedUrl)}">
</head>
<body class="${escapeAttribute(pageClass)}">
  <a class="skip-link" href="#main">本文へ移動</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="${escapeAttribute(homeUrl)}"><span class="brand-mark" aria-hidden="true">3</span><span>あなたの朝の3本</span></a>
      <a class="feed-link" href="${escapeAttribute(feedUrl)}"><svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none"><circle cx="4" cy="16" r="1.5" fill="currentColor"/><path d="M3 9a8 8 0 0 1 8 8M3 3a14 14 0 0 1 14 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>RSSで読む</span></a>
    </div>
  </header>
  <main id="main" class="${pageClass === 'article-page' ? 'article-main' : 'index-main'}">
${content}
  </main>
  <footer class="site-footer">
    <p>AIが作成した記事です。重要な情報は参照元もご確認ください。</p>
    <div class="footer-links"><a href="${escapeAttribute(homeUrl)}">記事一覧</a><span aria-hidden="true">·</span><a href="${escapeAttribute(feedUrl)}">RSS</a></div>
  </footer>
  ${pageClass === 'article-page' ? `<script type="module" src="${escapeAttribute(absolute(`audio-player.js?v=${AUDIO_PLAYER_REVISION}`, baseUrl))}"></script>` : ''}${indexPage ? `<script type="module" src="${escapeAttribute(absolute(`index-search.js?v=${INDEX_SEARCH_REVISION}`, baseUrl))}"></script>\n  <script type="module" src="${escapeAttribute(absolute(`index-listening.js?v=${INDEX_LISTENING_REVISION}`, baseUrl))}"></script>` : ''}
</body>
</html>
`;
}

function listeningPlayer(baseUrl) {
  return `      <section class="listen-dock" data-listen-dock data-audio-manifest="${escapeAttribute(absolute('audio/index.json', baseUrl))}" hidden aria-label="音声プレーヤー">
        <audio preload="metadata" data-listen-audio hidden></audio>
        <div class="listen-dock-inner">
          <button class="listen-dock-open" type="button" data-listen-open aria-haspopup="dialog">
            <span class="listen-record" aria-hidden="true"></span>
            <span class="listen-dock-copy"><span class="listen-dock-title" data-listen-title></span><span class="listen-dock-subtitle" data-listen-subtitle></span></span>
          </button>
          <button type="button" class="listen-icon-button listen-dock-toggle" data-listen-toggle aria-label="再生"><span data-player-icon="play" aria-hidden="true"></span></button>
          <button type="button" class="listen-icon-button" data-listen-next aria-label="次の記事"><span data-player-icon="next" aria-hidden="true"></span></button>
        </div>
        <progress data-listen-progress value="0" max="1" aria-label="この記事の再生位置"></progress>
        <p class="audio-visually-hidden" data-listen-announcement role="status"></p>
        <p class="audio-visually-hidden" id="listen-article-link-note">再生位置を保つため、別のタブで開きます。</p>
      </section>
      <dialog class="listen-dialog" data-listen-dialog aria-labelledby="listen-dialog-title">
        <div class="listen-dialog-header"><h2 id="listen-dialog-title">再生リスト</h2><button type="button" data-listen-close autofocus>閉じる</button></div>
        <div class="listen-dialog-active">
          <p data-listen-detail-title></p>
          <a data-listen-article target="_blank" rel="noopener">記事を読む<span aria-hidden="true"> ↗</span></a>
          <label class="listen-seek-label"><span data-listen-time></span><input type="range" data-listen-seek min="0" max="1" step="0.1" value="0" aria-label="この記事の再生位置"></label>
          <div class="listen-dialog-controls">
            <button type="button" class="listen-icon-button" data-listen-previous aria-label="前の記事"><span data-player-icon="previous" aria-hidden="true"></span></button>
            <button type="button" class="listen-icon-button listen-dock-toggle" data-listen-toggle aria-label="再生"><span data-player-icon="play" aria-hidden="true"></span></button>
            <button type="button" class="listen-icon-button" data-listen-next aria-label="次の記事"><span data-player-icon="next" aria-hidden="true"></span></button>
            <label><span class="audio-visually-hidden">再生速度</span><select data-listen-speed></select></label>
          </div>
          <p class="listen-playback-error" data-listen-error hidden></p>
        </div>
        <ol class="listen-queue-list" data-listen-queue></ol>
        <p class="listen-voice-credit" data-listen-credit></p>
      </dialog>`;
}

/** Render the public article index. All article content is plain text. */
export function renderIndex({ title = 'あなたの朝の3本', baseUrl, articles = [] }) {
  const entries = Array.isArray(articles) ? articles : [];
  const latestDate = entries.length ? publishedDate(entries[0].publishedAt) : '';
  const content = `    <section class="intro" aria-labelledby="page-title">
      <div class="intro-heading"><h1 id="page-title">JR東日本を聴く・読む</h1>${latestDate ? `<p class="edition-date">最新号 ${latestDate}</p>` : ''}</div>
      <p class="intro-description">JR東日本の発表や鉄道の仕組みを、毎朝3本の記事で。</p>
    </section>
    <section class="article-list-section" aria-labelledby="articles-title">
      <div class="section-heading"><h2 id="articles-title">記事一覧</h2><span role="status" data-index-search-count tabindex="-1">${entries.length}件</span></div>
      ${entries.length ? `<form class="index-search" data-index-search role="search" hidden>
        <label for="article-search">タイトル・本文から記事を探す</label>
        <div class="index-search-controls">
          <input id="article-search" type="search" placeholder="タイトル・本文を検索" maxlength="120" autocomplete="off" enterkeyhint="search">
          <button type="button" data-index-search-clear>クリア</button>
        </div>
        <div class="index-search-recovery" data-index-search-unavailable hidden>
          <p role="status">本文を取得できませんでした。タイトルや要約の結果を表示中です。</p>
          <button type="button" data-index-search-retry hidden>本文検索を再試行</button>
        </div>
      </form>
      <div class="listen-toolbar" data-listen-toolbar hidden>
        <div class="listen-filters" role="group" aria-label="既読状態で絞り込む">
          <button type="button" data-index-filter="all" aria-pressed="true">すべて</button>
          <button type="button" data-index-filter="unread" aria-pressed="false">未読</button>
        </div>
        <button class="listen-start" type="button" data-listen-start disabled><span data-player-icon="play" aria-hidden="true"></span><span data-listen-start-label>最新から再生</span></button>
      </div>
      <div class="listen-availability"><p data-listen-availability role="status" hidden></p><button type="button" data-listen-retry hidden>音声一覧を再試行</button></div>
      <p class="index-search-empty" data-index-search-empty hidden>該当する記事がありません。</p>
      <ol class="article-list">
${entries.map((article, index) => {
  const figure = indexFigure(article);
  const searchText = [article.title, article.category, article.summary, article.reading?.hook].join('\n');
  const date = article.id.slice(0, 10);
  const previousDate = entries[index - 1]?.id.slice(0, 10);
  return `${date === previousDate ? '' : `        <li class="listen-date" data-index-date="${escapeAttribute(date)}" role="presentation">${publishedDate(article.publishedAt)}</li>\n`}        <li class="article-card" data-index-search-id="${escapeAttribute(article.id)}" data-index-search-text="${escapeAttribute(searchText)}" data-audio-content-hash="${articleAudioHash(article)}">
          <article class="card-content">
            <div class="card-content-main${figure || hasDiagram(article) ? ' has-visual' : ''}">
              ${indexVisual(article, baseUrl, figure)}
              <div class="card-text">
                <h3><a href="${escapeAttribute(articleUrl(article, baseUrl))}">${escapeHtml(article.title)}</a></h3>
                ${metadata(article)}
                ${article.reading?.hook || article.summary ? `<p class="article-summary">${escapeHtml(article.reading?.hook || article.summary)}</p>` : ''}
                <p class="index-search-excerpt" data-index-search-excerpt hidden></p>
                <div class="listen-card-links">
                  <a class="read-link" href="${escapeAttribute(articleUrl(article, baseUrl))}" aria-label="${escapeAttribute(`${article.title}の本文を読む`)}">本文を読む<span aria-hidden="true">↗</span></a>
                  <button type="button" class="listen-read-toggle" data-index-read-toggle hidden>既読にする</button>
                </div>
              </div>
              <div class="listen-row-action" data-listen-row hidden>
                <button type="button" class="listen-icon-button" data-listen-row-play><span data-player-icon="play" aria-hidden="true"></span></button>
                <span class="listen-duration" data-listen-duration></span>
              </div>
            </div>
          </article>
        </li>`;
}).join('\n')}
      </ol>\n${listeningPlayer(baseUrl)}` : '<div class="empty-state"><h3>次の朝の便りをお待ちください</h3><p>記事が届くと、ここから本文を読めます。</p></div>'}
    </section>`;
  return document({
    title,
    description: 'あなたの関心に合わせた日本語のAI作成記事を、参照元とともに毎朝3本届けます。',
    baseUrl,
    content,
    pageClass: 'index-page',
  });
}

function articleHeader(article) {
  return `<header class="article-header" data-audio-article-header>
        ${metadata(article, { showTime: true })}
        <h1 data-speech-chunk data-audio-cue="title">${escapeHtml(article.title)}</h1>
        ${article.reading?.hook || article.summary ? `<p class="article-lead">${escapeHtml(article.reading?.hook || article.summary)}</p>` : ''}
      </header>`;
}

function articleContent(article, baseUrl) {
  const sources = Array.isArray(article.sources) ? article.sources : [];
  const paragraphs = String(article.body ?? '').trim().split(/\r?\n\s*\r?\n/).filter(Boolean);
  const hasPrimaryFigure = hasSourceFigures(article, paragraphs.length);
  const relatedArticle = renderRelatedArticle(article, baseUrl);
  const sourceItems = sources.map((source) => {
    const url = sourceUrl(source.url);
    const label = source.title || source.url || '参照元';
    return `          <li>${url ? `<a href="${escapeAttribute(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}<span aria-hidden="true"> ↗</span></a><span class="source-domain">${escapeHtml(new URL(url).hostname)}</span>` : `<span>${escapeHtml(label)}</span>`}</li>`;
  }).join('\n');
  return `<div data-audio-article-content>
      ${takeaways(article)}
      ${hasPrimaryFigure ? (hasDiagram(article) ? `<p class="diagram-link"><a href="${escapeAttribute(absolute(articleIllustrationPath(article), baseUrl))}" target="_blank" rel="noopener noreferrer">要点の図解を別に見る<span aria-hidden="true"> ↗</span></a></p>` : '') : illustration(article, baseUrl)}
      <div class="article-body">
${articleBody(article, paragraphs)}
      </div>${relatedArticle ? `\n      ${relatedArticle}` : ''}
      ${article.reading?.action ? `<aside class="try-action"><div class="action-mark" aria-hidden="true">✓</div><div><h2 data-speech-chunk data-audio-cue="action-heading">ひとつ、試してみる</h2><p data-speech-chunk data-audio-cue="action">${escapeHtml(article.reading.action)}</p></div></aside>` : ''}
      <aside class="sources" aria-labelledby="sources-title">
        <p class="eyebrow">SOURCES</p>
        <h2 id="sources-title">参照元</h2>
        ${sources.length ? `<ol>
${sourceItems}
        </ol>` : '<p>参照元はありません。</p>'}
        <p class="source-note">本文は参照元をもとにAIが作成しています。解説にはAIによる整理・考察を含みます。</p>
      </aside>
      </div>`;
}

function articleViewAttributes(article, baseUrl, title) {
  return `data-article-id="${escapeAttribute(article.id)}" data-audio-content-hash="${articleAudioHash(article)}" data-article-url="${escapeAttribute(articleUrl(article, baseUrl))}" data-document-title="${escapeAttribute(`${article.title} | ${title}`)}" data-description="${escapeAttribute(article.summary || article.title)}"`;
}

/** Render the opened article once; other daily articles stay inert until selected. */
export function renderArticle({ title = 'あなたの朝の3本', baseUrl, article, articles = [] }) {
  const dayPrefix = String(article.id).slice(0, 10);
  const others = (Array.isArray(articles) ? articles : []).filter(candidate =>
    candidate.id !== article.id && /^\d{4}-\d{2}-\d{2}-[123]$/.test(candidate.id) && candidate.id.slice(0, 10) === dayPrefix)
    .sort((left, right) => left.id.localeCompare(right.id));
  const content = `    <nav class="back-nav" aria-label="記事一覧へ"><a href="${escapeAttribute(absolute('./', baseUrl))}"><span aria-hidden="true">←</span> 記事一覧に戻る</a></nav>
    <article class="full-article" data-audio-article-root ${articleViewAttributes(article, baseUrl, title)}>
      ${articleHeader(article)}
      ${speechPlayer(article, baseUrl)}
      ${articleContent(article, baseUrl)}
    </article>
    ${others.map(candidate => `<template data-audio-article-template ${articleViewAttributes(candidate, baseUrl, title)}>${articleHeader(candidate)}${articleContent(candidate, baseUrl)}</template>`).join('\n    ')}
    <nav class="article-bottom-nav" aria-label="記事を読み終えたら"><a href="${escapeAttribute(absolute('./', baseUrl))}"><span aria-hidden="true">←</span> ほかの記事を読む</a><a href="${escapeAttribute(absolute('feed.xml', baseUrl))}">RSSで受け取る <span aria-hidden="true">↗</span></a></nav>`;
  return document({
    title: `${article.title} | ${title}`,
    description: article.summary || article.title,
    baseUrl,
    content,
    pageClass: 'article-page',
  });
}

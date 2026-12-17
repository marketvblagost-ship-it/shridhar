/* Load third-party players only when a visitor chooses a recording. */
(() => {
  'use strict';
  const player = document.getElementById('site-player');
  const inline = !player.matches('dialog');
  const poster = document.querySelector('#happiness .film-poster');
  const stage = player.querySelector('.player-window');
  const notice = player.querySelector('.player-note');
  const shelves = [...document.querySelectorAll('[data-selection]')];
  // The channel's public playlist is out of sequence. Use the displayed order.
  const chapters = [...document.querySelectorAll('#happiness .chapter[data-youtube]')];
  const intro = document.querySelector('#happiness .chapter[data-vk]:not([data-youtube])');
  const intermission = player.querySelector('.film-break');
  const validId = /^[a-zA-Z0-9_-]{11}$/;
  const online = /^https?:$/.test(location.protocol);
  const local = new Map();
  const date = new Intl.DateTimeFormat('ru-RU', {
    day:'numeric', month:'long', year:'numeric', timeZone:'UTC'
  });
  const quantities = new Intl.PluralRules('ru');
  const count = new Intl.NumberFormat('ru-RU');
  let slow, vkSize, timer, fetching = false, deferred = null;

  // Keep the approved Russian captions and verified durations for known clips.
  for (const card of document.querySelectorAll('.film[data-youtube]')) {
    const clock = card.querySelector('.cover time');
    local.set(card.dataset.youtube, {
      original:card.dataset.original, title:card.querySelector('h3').textContent,
      image:card.querySelector('img').getAttribute('src'),
      length:clock.textContent, duration:clock.dateTime
    });
    card.querySelector('img').addEventListener('error', event => {
      const img = event.currentTarget;
      if (img.getAttribute('src') !== 'assets/sangam.webp') img.src = 'assets/sangam.webp';
    });
  }

  function showMessage(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }

  function clearPlayer() {
    clearTimeout(slow);
    vkSize?.disconnect();
    stage.replaceChildren();
    showMessage('');
    intermission.hidden = true;
    intermission.replaceChildren();
    document.querySelector('.chapter[aria-current]')?.removeAttribute('aria-current');
  }

  function showFilmOptions(button, useVK, part) {
    const {vkTime, ytTime, youtube} = button.dataset;
    intermission.hidden = false;
    const addAction = (text, onClick) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.textContent = text;
      option.addEventListener('click', onClick);
      intermission.append(option);
    };
    if (button === intro) {
      intermission.append('Вступление · VK Видео · ' + vkTime);
      addAction('Перейти к части 1 →', () => openRecording(chapters[0]));
      return;
    }
    if (button.hasAttribute('data-youtube-external')) {
      intermission.append('Часть ' + (part + 1) + ' · VK Видео · ' + vkTime);
      const link = document.createElement('a');
      link.href = 'https://www.youtube.com/watch?v=' + youtube;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Открыть на YouTube · ' + ytTime + ' ↗';
      intermission.append(link);
      return;
    }
    const current = useVK ? 'VK Видео · ' + vkTime : 'YouTube · ' + ytTime;
    const other = useVK ? 'YouTube · ' + ytTime : 'VK Видео · ' + vkTime;
    intermission.append('Часть ' + (part + 1) + ' · ' + current);
    addAction('Переключить на ' + other, () => openRecording(button, !useVK));
  }

  // Public post widgets come from dev.vk.ru/ru/widgets/post. Load VK only on demand.
  let vkScript;
  let widgetNumber = 0;
  function loadVK() {
    if (window.VK?.Widgets?.Post) return Promise.resolve();
    if (!vkScript) {
      vkScript = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://vk.ru/js/api/openapi.js?168';
        script.charset = 'windows-1251';
        script.referrerPolicy = 'strict-origin-when-cross-origin';
        const fail = () => { script.remove(); reject(); };
        const timeout = setTimeout(fail, 15000);
        script.onload = () => {
          clearTimeout(timeout);
          if (window.VK?.Widgets?.Post) resolve();
          else fail();
        };
        script.onerror = () => { clearTimeout(timeout); fail(); };
        document.head.append(script);
      }).catch(() => {
        vkScript = null;
        throw new Error('VK widget unavailable');
      });
    }
    return vkScript;
  }

  // Warm up the shared script on intent, without mounting any of the six players.
  if (online) {
    const prepareVK = () => loadVK().catch(() => {});
    for (const control of document.querySelectorAll('#happiness .film-poster, #happiness .chapters')) {
      control.addEventListener('pointerenter', prepareVK, {once:true});
      control.addEventListener('focusin', prepareVK, {once:true});
    }
  }

  async function showVKPost(button) {
    const {post, widget} = button.dataset;
    const mount = document.createElement('div');
    mount.className = 'vk-post';
    mount.id = 'vk_post_-113043756_' + post + '_' + (++widgetNumber);
    stage.replaceChildren(mount);
    showMessage('Загружаем видео ВКонтакте…');
    const fail = () => {
      if (!mount.isConnected) return;
      clearTimeout(slow);
      showMessage(button === intro
        ? 'ВК долго не отвечает. Попробуйте ещё раз или откройте эту страницу в обычном браузере.'
        : 'ВК долго не отвечает. Попробуйте ещё раз или выберите YouTube ниже.');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', () => openRecording(button, true));
      notice.append(' ', retry);
    };
    slow = setTimeout(fail, 12000);
    try {
      await loadVK();
      if (!mount.isConnected) return;
      // Iframes also fire load on errors. VK expands the initial short frame
      // once it has rendered the post. This doesn't signal media playback.
      vkSize = new ResizeObserver(() => {
        if (!mount.isConnected) return;
        const frame = mount.querySelector('iframe');
        if (!frame || frame.clientHeight < 180) return;
        frame.title = button.querySelector('h3').textContent + ' · VK Видео';
        clearTimeout(slow);
        vkSize.disconnect();
        showMessage('');
      });
      vkSize.observe(mount);
      window.VK.Widgets.Post(mount.id, -113043756, Number(post), widget);
    } catch { fail(); }
  }

  function openRecording(button, useVK = Boolean(button.dataset.vk)) {
    const id = button.dataset.youtube;
    const vk = button.dataset.vk;
    if (useVK ? !/^-?\d+_\d+$/.test(vk) : !validId.test(id)) return;
    clearPlayer();
    const part = chapters.indexOf(button);
    // Keep the original order and stop before a chapter that cannot be embedded.
    const queue = [];
    if (part >= 0 && !useVK) {
      for (const chapter of chapters.slice(part)) {
        if (chapter.hasAttribute('data-youtube-external')) break;
        queue.push(chapter.dataset.youtube);
      }
    }
    document.getElementById('katha')?.pause();
    document.getElementById('player-kind').textContent = useVK ? 'VK Видео · Нажмите ▶ на обложке' : part >= 0
      ? 'В поисках счастья · YouTube' : button.closest('#channel')
      ? 'Популярные беседы' : button.matches('.track') ? 'Киртаны и беседы' : 'Видеотека';
    const title = queue.length > 1 ? 'Кто я? Части ' + (part + 1) + '–' + (part + queue.length)
      : button.querySelector('h3').textContent;
    document.getElementById('player-title').textContent = title;
    if (inline) {
      button.setAttribute('aria-current', 'true');
      poster.hidden = true;
      player.hidden = false;
      player.focus({preventScroll:true});
      if (matchMedia('(max-width: 960px)').matches) player.scrollIntoView({block:'start'});
    } else if (!player.open) {
      player.showModal();
    }
    if (vk) showFilmOptions(button, useVK, part);
    if (!online) {
      showMessage('Для просмотра запустите сайт через open-calendar.cmd.');
      return;
    }
    if (useVK) {
      showVKPost(button);
      return;
    }
    const url = new URL('https://www.youtube-nocookie.com/embed/' + (queue.length > 1 ? 'videoseries' : id));
    url.search = new URLSearchParams({autoplay:'0', playsinline:'1', rel:'0', hl:'ru', origin:location.origin});
    if (queue.length > 1) url.searchParams.set('playlist', queue.join(','));
    const frame = document.createElement('iframe');
    frame.title = title;
    frame.allow = 'encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = url.href;
    showMessage('Загружаем плеер…');
    const fail = () => {
      if (frame.isConnected) showMessage('Плеер не загрузился. Проверьте подключение и откройте запись ещё раз.');
    };
    slow = setTimeout(fail, 18000);
    frame.addEventListener('load', () => {
      if (frame.isConnected) { clearTimeout(slow); showMessage(''); }
    });
    frame.addEventListener('error', fail);
    stage.replaceChildren(frame);
  }

  poster.addEventListener('click', () => openRecording(intro));
  for (const button of document.querySelectorAll('[data-youtube],[data-vk]')) {
    button.addEventListener('click', event => {
      event.preventDefault();
      openRecording(button);
    });
  }
  if (inline) {
    function showPoster() {
      clearPlayer();
      player.hidden = true;
      poster.hidden = false;
    }
    player.querySelector('.player-exit').addEventListener('click', () => {
      showPoster();
      poster.focus({preventScroll:true});
    });
    window.addEventListener('pagehide', showPoster);
    return;
  }
  player.querySelector('.player-exit').addEventListener('click', () => player.close());
  player.addEventListener('click', event => {
    if (event.target !== player) return;
    const r = player.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      player.close();
  });
  player.addEventListener('close', () => {
    clearPlayer();
    applyDeferred();
  });
  window.addEventListener('pagehide', () => {
    if (player.open) player.close();
    stage.replaceChildren();
  });

  function updateCard(card, item) {
    const saved = local.get(item.id);
    const title = saved && saved.original === item.title ? saved.title : item.title;
    const label = card.querySelector('h3');
    const image = card.querySelector('img');
    const clock = card.querySelector('.cover time');
    const published = card.querySelector('.when time');
    card.dataset.youtube = item.id;
    card.dataset.original = item.title;
    label.textContent = title;
    card.setAttribute('aria-label', 'Смотреть на сайте · ' + title);
    let hint = item.title;
    if (Number.isSafeInteger(item.views)) {
      const word = {one:'просмотр',few:'просмотра'}[quantities.select(item.views)] || 'просмотров';
      hint += ' · ' + count.format(item.views) + ' ' + word;
    }
    card.title = hint;
    const src = saved?.image || 'https://i.ytimg.com/vi/' + item.id + '/hqdefault.jpg';
    if (image.getAttribute('src') !== src) image.src = src;
    clock.hidden = !saved;
    clock.textContent = saved?.length || '';
    if (saved) clock.dateTime = saved.duration;
    else clock.removeAttribute('datetime');
    if (published) {
      published.dateTime = item.published.slice(0,10);
      published.textContent = date.format(new Date(item.published)).replace(/\s*г\.$/, '');
    }
  }

  function display(data) {
    if (player.open || document.getElementById('finder').open) {
      deferred = data;
      return;
    }
    for (const shelf of shelves) {
      const section = data[shelf.dataset.selection];
      const rows = section?.items;
      const valid = Array.isArray(rows) && rows.length === 3 && rows.every(item =>
        item && validId.test(item.id) && typeof item.title === 'string' && item.title.trim()
        && Number.isFinite(Date.parse(item.published))) && new Set(rows.map(r => r.id)).size === 3;
      if (valid) {
        shelf.querySelectorAll('.film').forEach((card, index) => updateCard(card,rows[index]));
        shelf.dataset.updated = String(section.updated);
      }
      const note = shelf.nextElementSibling;
      note.hidden = data.starting || Boolean(valid && !section.stale);
      note.textContent = note.hidden ? '' : 'Сейчас показана сохранённая подборка. Обновим её, когда канал станет доступен.';
    }
  }
  function applyDeferred() {
    if (!deferred) return;
    const data = deferred;
    deferred = null;
    display(data);
  }
  document.getElementById('finder').addEventListener('close', applyDeferred);

  async function refresh() {
    if (fetching || document.hidden) return;
    fetching = true;
    clearTimeout(timer);
    let wait = staticFeeds ? 30 * 60 * 1000 : 60000;
    try {
      const response = await fetch(staticFeeds ? 'video-picks.json' : 'api/videos', {cache:'no-store'});
      if (!response.ok) throw Error('catalog');
      const data = await response.json();
      display(data);
      if (data.starting) wait = 4000;
    } catch { display({}); }
    finally {
      fetching = false;
      timer = setTimeout(refresh, wait);
    }
  }
  if (online && shelves.length) {
    refresh();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    });
  }
})();

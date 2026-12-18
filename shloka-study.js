(() => {
  const block = document.getElementById('shloka-study');
  if (!block) return;
  const find = (selector) => block.querySelector(selector);
  const records = JSON.parse(find('#sh-study-index').textContent);
  const byKey = new Map(records.map((record) => [record.key, record]));
  const list = find('.sh-study-list');
  const dailyItem = find('[data-daily]');
  const mobile = matchMedia('(max-width: 820px)');
  const reader = find('.sh-study-reader');
  const verseName = find('#sh-study-verse-name');
  const reference = find('.sh-study-reference');
  const reading = find('.sh-study-reading');
  const glossary = find('.sh-study-words');
  const textStatus = find('.sh-study-status');
  const audioStatus = find('.sh-study-audio-status');
  const audio = find('audio');
  const player = find('.sh-study-player');
  const play = find('.sh-study-play');
  const seek = find('.sh-study-timeline input');
  const elapsed = find('.sh-study-time');
  const duration = find('.sh-study-duration');
  const loop = find('.sh-study-loop');
  const speed = find('.sh-study-speed');
  const fold = find('.sh-study-close');
  let active;
  let contentRequest;
  let clockTimer;
  let rate = 1;

  function updateDaily() {
    clearTimeout(clockTimer);
    const now = new Date();
    const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const days = (localDay - Date.UTC(2026, 11, 18)) / 86400000;
    const pool = records.filter((_, i) => i !== 1 && i !== 2);
    const i = ((days % pool.length) + pool.length) % pool.length;
    const item = pool[i];
    if (active !== dailyItem && dailyItem.dataset.card !== item.key) {
      dailyItem.dataset.card = item.key;
      const link = dailyItem.querySelector('.sh-study-open');
      link.href = item.page;
      link.querySelector('strong').textContent = item.title;
      link.querySelector('.sh-study-lead').textContent = item.lead;
      link.querySelector('small').textContent = item.ref;
      link.querySelector('small').hidden = !item.ref;
    }
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    clockTimer = setTimeout(updateDaily, next - now + 250);
    updateControls();
  }

  function clock(time) {
    const seconds = Math.floor(time);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  function updateControls() {
    const playing = !audio.paused && !audio.ended && !!active;
    player.classList.toggle('is-playing', playing);
    play.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
    play.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
    for (const card of list.querySelectorAll('[data-card]')) {
      const current = playing && card === active;
      const action = card.querySelector('.sh-study-start');
      action.setAttribute('aria-label', (current ? 'Пауза' : 'Слушать') + ' «' + byKey.get(card.dataset.card).title + '»');
      action.querySelector('use').setAttribute('href', current ? '#i-pause' : '#i-play');
    }
    const known = Number.isFinite(audio.duration) && audio.duration > 0;
    seek.disabled = !known;
    seek.max = known ? audio.duration : 0;
    seek.value = known ? audio.currentTime : 0;
    seek.setAttribute('aria-valuetext', clock(audio.currentTime) + (known ? ' из ' + clock(audio.duration) : ''));
    elapsed.textContent = clock(audio.currentTime);
    duration.textContent = known ? clock(audio.duration) : '–:–';
  }

  function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audioStatus.hidden = true;
    updateControls();
  }

  function toggleAudio() {
    if (!active) return;
    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }
    audioStatus.hidden = true;
    if (!audio.hasAttribute('src') || audio.error) audio.src = byKey.get(active.dataset.card).audio;
    audio.playbackRate = rate;
    const current = active;
    audio.play().catch((error) => {
      if (error.name !== 'AbortError' && active === current) showAudioError();
    });
  }

  function showAudioError() {
    audioStatus.textContent = 'Запись не загрузилась. Нажмите «Воспроизвести», чтобы повторить.';
    audioStatus.hidden = false;
  }

  async function showText(item) {
    reading.hidden = true;
    textStatus.textContent = 'Загружаем текст…';
    textStatus.hidden = false;
    contentRequest ??= fetch('shloka-study.json').then((response) => {
      if (!response.ok) throw new Error('Text unavailable');
      return response.json();
    }).catch((error) => {
      contentRequest = undefined;
      throw error;
    });
    try {
      const entry = (await contentRequest)[item.key];
      if (active?.dataset.card !== item.key) return;
      find('.sh-study-sanskrit').textContent = entry.verse;
      find('.sh-study-meaning').textContent = entry.meaning;
      const words = document.createDocumentFragment();
      for (const [word, meaning] of entry.words) {
        const term = document.createElement('dt');
        const definition = document.createElement('dd');
        term.textContent = word;
        definition.textContent = meaning;
        words.append(term, definition);
      }
      glossary.replaceChildren(words);
      find('details').open = false;
      textStatus.hidden = true;
      reading.hidden = false;
    } catch {
      if (active?.dataset.card !== item.key) return;
      textStatus.textContent = 'Текст не загрузился. Он доступен по ссылке на полную шлоку ниже.';
    }
  }

  function placeReader() {
    if (active && mobile.matches) active.append(reader);
    else list.append(reader);
  }

  function setExpanded(card, expanded) {
    card.classList.toggle('is-open', expanded);
    card.querySelector('.sh-study-open').setAttribute('aria-expanded', expanded);
  }

  function closeReader(restoreFocus = false) {
    if (!active) return;
    const previous = active;
    const button = previous.querySelector('.sh-study-open');
    stopAudio();
    setExpanded(previous, false);
    active = undefined;
    reader.hidden = true;
    if (restoreFocus) {
      button.focus({preventScroll:true});
      const {top, bottom} = button.getBoundingClientRect();
      const sticky = document.querySelector('.mast')?.offsetHeight ?? 0;
      if (top < sticky || bottom > innerHeight) button.scrollIntoView({block:'center', behavior:'instant'});
    }
    updateDaily();
  }

  function openReader(card, start) {
    if (active === card) {
      if (start) toggleAudio();
      else closeReader();
      return;
    }
    const action = card.querySelector('.sh-study-open');
    const before = action.getBoundingClientRect().top;
    closeReader();
    active = card;
    const item = byKey.get(card.dataset.card);
    verseName.textContent = item.title;
    reference.querySelector('span').textContent = item.ref;
    reference.querySelector('a').href = item.page;
    setExpanded(card, true);
    placeReader();
    reader.hidden = false;
    showText(item);
    const delta = action.getBoundingClientRect().top - before;
    if (mobile.matches && delta) window.scrollBy({top:delta, behavior:'instant'});
    if (start) toggleAudio();
  }

  for (const card of list.querySelectorAll('[data-card]')) {
    const link = card.querySelector('.sh-study-open');
    link.setAttribute('role','button');
    link.setAttribute('aria-expanded','false');
    link.setAttribute('aria-controls',reader.id);
    link.addEventListener('keydown', (event) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) openReader(card, false);
    });
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openReader(card, false);
    });
    const button = card.querySelector('.sh-study-start');
    button.hidden = false;
    button.addEventListener('click', () => openReader(card, true));
  }
  play.addEventListener('click', toggleAudio);
  fold.addEventListener('click', () => closeReader(true));
  reader.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeReader(true);
  });
  seek.addEventListener('input', () => { audio.currentTime = Number(seek.value); });
  loop.addEventListener('click', () => {
    audio.loop = !audio.loop;
    loop.setAttribute('aria-pressed', audio.loop);
  });
  speed.setAttribute('aria-pressed', 'false');
  speed.addEventListener('click', () => {
    rate = rate === 1 ? .75 : 1;
    audio.playbackRate = rate;
    speed.textContent = rate === 1 ? '1×' : '0,75×';
    speed.setAttribute('aria-pressed', rate !== 1);
    speed.setAttribute('aria-label','Скорость воспроизведения ' + speed.textContent);
  });
  for (const event of ['play','pause','ended','loadedmetadata','durationchange','timeupdate','emptied']) {
    audio.addEventListener(event, updateControls);
  }
  audio.addEventListener('error', () => {
    if (active && audio.error) showAudioError();
  });
  document.addEventListener('play', (event) => {
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (event.target === audio) {
      document.querySelectorAll('audio,video').forEach((other) => {
        if (other !== audio && !other.paused) other.pause();
      });
    } else {
      audio.pause();
    }
  }, true);
  mobile.addEventListener('change', placeReader);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) updateDaily(); });
  updateDaily();
})();

(() => {
  const input = document.getElementById('shloka-query');
  const status = document.getElementById('shloka-status');
  const rows = [...document.querySelectorAll('#shloka-list a')];
  const fold = text => text.toLocaleLowerCase('ru').replaceAll('ё', 'е')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const entries = rows.map(row => ({
    row,
    search: fold(row.querySelector('strong').textContent + ' ' + row.dataset.search),
  }));
  function filter() {
    const words = fold(input.value).split(' ').filter(Boolean);
    let count = 0;
    for (const {row, search} of entries) {
      const shown = words.every(word => search.includes(word));
      row.hidden = !shown;
      if (shown) count++;
    }
    status.textContent = count ? 'Шлок найдено: ' + count : 'По этому запросу ничего не найдено.';
  }
  input.addEventListener('input', filter);
  filter();
})();

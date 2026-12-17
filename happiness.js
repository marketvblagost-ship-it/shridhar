/* Оба списка фильма используют одни и те же названия и длительности.
   ВК и YouTube опубликовали версии разной длины. */
(() => {
  'use strict';
  const parts = [
    {"title":"Вступление к фильму «Кто я?»","vk":"31767920_456239027","vkTime":"13:41","original":"Каждый дорожит своей жизнью! ВК VK Видео","post":19,"widget":"eaULUg3SYL-e8l-Vlw"},
    {"title":"Что даёт нам жизнь?","vk":"31767920_171545411","vkTime":"24:00","youtube":"qGGLc2SJ45Y","ytTime":"18:34","original":"Причина жизни — химические процессы в теле?","post":24,"widget":"hNA5winqegiBZ-6-DQ"},
    {"title":"Счастье и страдание","vk":"31767920_456239067","vkTime":"39:38","youtube":"ntxUvS3YdkY","ytTime":"31:44","original":"Настоящее счастье и страдание — оно всех касается и все через это проходят.","post":23,"widget":"pku4wWIliXhYzGPTKg"},
    {"title":"Почему счастье ускользает?","vk":"31767920_456239068","vkTime":"24:44","youtube":"5nVpNq8HonM","ytTime":"23:26","original":"Истинное счастье не найти в материальных вещах и отношениях — т.к. они временны.","externalOnly":true,"post":22,"widget":"M72kLFDOZkN8oNuRqA"},
    {"title":"Существует ли душа?","vk":"31767920_456239069","vkTime":"1:18:45","youtube":"ghK5afdmh1o","ytTime":"1:18:44","original":"Научные доказательства существования души.","post":21,"widget":"1wbSWefG2h_FI3_4MQ"},
    {"title":"Существует ли Бог?","vk":"31767920_171575826","vkTime":"58:07","youtube":"bGGnfbLkZy0","ytTime":"58:08","original":"Научные доказательства существования Бога. Только факты и здравый смысл.","post":12,"widget":"BF2D-gtZ4nfjzsVVAQ"}
  ];
  const list = document.querySelector('#happiness .chapters');
  const dialog = document.querySelector('dialog#site-player');
  for (const [index, item] of parts.entries()) {
    const row = document.createElement('a');
    row.className = 'chapter';
    row.href = '#site-player';
    row.setAttribute('aria-controls', 'site-player');
    if (dialog) row.setAttribute('aria-haspopup', 'dialog');
    row.dataset.original = item.original;
    if (item.youtube) row.dataset.youtube = item.youtube;
    row.dataset.vk = item.vk;
    row.dataset.post = item.post;
    row.dataset.widget = item.widget;
    row.dataset.vkTime = item.vkTime;
    if (item.ytTime) row.dataset.ytTime = item.ytTime;
    if (item.externalOnly) row.setAttribute('data-youtube-external', '');
    const time = item.vkTime;
    const iso = 'PT' + time.split(':').reverse().map((n,i) => Number(n) + 'SMH'[i]).reverse().join('');
    const number = index ? String(index).padStart(2, '0') : '<span class="gem lotus"></span>';
    const prefix = index ? '<span class="vc-hidden">Кто я? Часть ' + index + '. </span>' : '';
    row.innerHTML = '<span class="part-number" aria-hidden="true">' + number + '</span>'
      + '<div class="chapter-name"><h3>' + prefix + item.title + '</h3></div>'
      + '<time datetime="' + iso + '">' + time + '</time>'
      + '<svg class="icon" aria-hidden="true"><use href="#i-play"/></svg>';
    list.append(row);
  }
})();

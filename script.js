(() => {
  'use strict';

  const state = { contests: [], activeStatsTab: 'general', lastFocus: null, markdownViewer: null, markdownViewerFocus: null, markdownViewerOverflow: '', mathJaxPromise: null };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const contestList = $('#contest-list');
  const errorPanel = $('#error-panel');
  const errorMessage = $('#error-message');

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const number = (value) => value === null || value === undefined || value === ''
    ? null : (Number.isFinite(Number(value)) ? Number(value) : null);
  const formatNumber = (value) => value === null || value === undefined
    ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
  const formatTwoDecimals = (value) => value === null || value === undefined
    ? '—' : new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    const totalSeconds = Math.round(seconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainder = totalSeconds % 60;
    const parts = [];
    if (hours) parts.push(`${hours}ч`);
    if (minutes) parts.push(`${minutes}м`);
    if (remainder || !parts.length) parts.push(`${remainder}с`);
    return parts.join(' ');
  }

  function formatDate(value) {
    if (!value) return 'Дата не указана';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }

  function formatBytes(value) {
    const bytes = number(value);
    if (bytes === null || bytes < 0) return '—';
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} КБ`;
    return `${(bytes / (1024 * 1024)).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`;
  }

  function safePath(path) {
    return String(path || '').split('/').map((part) => encodeURIComponent(part)).join('/');
  }
  function validValues(items, field) {
    return items.map((item) => number(item[field])).filter((value) => value !== null && value >= 0);
  }
  function average(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }
  function allModels(contests = state.contests) {
    return contests.flatMap((contest) => (contest.models || []).map((model) => ({
      ...model, contestTitle: contest.title, contestId: contest.id
    })));
  }


  function sortContests(items) {
    const sorted = [...items];
    const mode = $('#contest-sort').value;
    if (mode === 'date-desc') sorted.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (mode === 'date-asc') sorted.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if (mode === 'title-asc') sorted.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    if (mode === 'models-desc') sorted.sort((a, b) => b.models.length - a.models.length);
    if (mode === 'time-asc' || mode === 'time-desc') {
      sorted.sort((a, b) => {
        const duration = (contest) => {
          const times = validValues(contest.models, 'durationSeconds');
          return times.length ? times.reduce((sum, value) => sum + value, 0) : null;
        };
        const av = duration(a); const bv = duration(b);
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        return mode === 'time-asc' ? av - bv : bv - av;
      });
    }
    return sorted;
  }

  function workCountLabel(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} работа`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} работы`;
    return `${count} работ`;
  }

  function kindLabel(model) {
    const labels = {
      html: 'HTML', markdown: 'Markdown', text: 'Текст', image: 'Изображение', pdf: 'PDF',
      audio: 'Аудио', video: 'Видео', csv: 'Таблица', code: 'Исходный код', download: 'Файл'
    };
    return labels[model.kind] || (model.extension || 'Файл').toUpperCase();
  }

  function renderMetric(label, value) {
    if (value === null || value === undefined || value === '') return '';
    return `<div class="metric"><strong>${escapeHTML(value)}</strong><span>${escapeHTML(label)}</span></div>`;
  }

  // Одна карточка соревнования содержит динамический список всех найденных работ.
  function renderContestCard(contest, index, orderMap) {
    const models = contest.models || [];
    const modelColumns = models.length <= 3 ? Math.max(models.length, 1) : Math.ceil(models.length / 2);
    const modelButtons = models.map((model, modelIndex) => {
      const shortName = model.shortName || model.fileName || `Работа ${modelIndex + 1}`;
      return `
        <button class="model-button" type="button" data-action="toggle-model"
          data-contest-id="${escapeHTML(contest.id)}" data-model-index="${modelIndex}" aria-expanded="false">
          <span class="model-dot" aria-hidden="true"></span>
          <strong>${escapeHTML(shortName)}</strong>
          <span class="button-state">Подробнее</span>
        </button>`;
    }).join('');
    const numberLabel = String(orderMap.get(contest.id) || index + 1).padStart(3, '0');
    const metadata = contest.date
      ? `<span class="contest-meta-chip">${escapeHTML(formatDate(contest.date))}</span>`
      : '';

    return `
      <article class="test-card" data-contest-card="${escapeHTML(contest.id)}">
        <header class="test-card-head">
          <div class="test-heading-copy">
            <span class="test-index">CONTEST ${numberLabel}</span>
            <h3 class="test-title">${escapeHTML(contest.title || contest.id)}</h3>
            <p class="test-description">${escapeHTML(contest.description || 'Описание соревнования пока не добавлено.')}</p>
            ${metadata ? `<div class="test-meta">${metadata}</div>` : ''}
          </div>
          <span class="participant-count">${escapeHTML(workCountLabel(models.length))}</span>
        </header>
        ${models.length
          ? `<div class="model-buttons" style="--model-columns:${modelColumns}">${modelButtons}</div>`
          : '<div class="empty-state contest-empty">В этом соревновании пока нет файлов-работ.</div>'}
        <div class="details-slot" data-details-slot="${escapeHTML(contest.id)}"></div>
      </article>`;
  }

  function renderContestList() {
    const query = $('#contest-search').value.trim().toLocaleLowerCase('ru');
    const filtered = sortContests(state.contests.filter((contest) =>
      `${contest.title} ${contest.description}`.toLocaleLowerCase('ru').includes(query)
    ));
    if (!filtered.length) {
      contestList.innerHTML = '<div class="empty-state">Соревнований не найдено.</div>';
      return;
    }
    const orderMap = new Map(state.contests.map((contest, index) => [contest.id, index + 1]));
    contestList.innerHTML = filtered.map((contest, index) => renderContestCard(contest, index, orderMap)).join('');
  }

  function renderModelDetails(contest, model, modelIndex) {
    const fullName = model.fullName || model.shortName || model.fileName;
    const lineCount = number(model.codeLines);
    const characterCount = number(model.characters);
    const lineCharacters = number(model.lineCharacters) ?? characterCount;
    const charsPerLine = lineCount !== null && lineCount > 0 && lineCharacters !== null
      ? formatNumber(lineCharacters / lineCount) : '—';
    const duration = model.time || (number(model.durationSeconds) !== null ? formatDuration(number(model.durationSeconds)) : '—');
    const fileUrl = safePath(model.file);
    const metrics = [
      renderMetric('Время создания', duration),
      renderMetric('Дополнительные правки', formatNumber(number(model.revisions))),
      renderMetric('Строк', lineCount === null ? null : formatNumber(lineCount)),
      renderMetric('Символов', characterCount === null ? null : formatNumber(characterCount)),
      renderMetric('Символов в строке', lineCount === null ? null : charsPerLine),
      renderMetric('Размер файла', formatBytes(model.sizeBytes))
    ].filter(Boolean).join('');
    const promptExists = typeof contest.prompt === 'string' && contest.prompt.trim().length > 0;
    const openLabel = model.kind === 'download' ? 'Открыть файл' : 'Запустить';

    return `
      <section class="details-panel" aria-label="${escapeHTML(fullName)}">
        <div class="details-title-row">
          <div class="details-model-heading">
            <span class="details-label">Полное название модели</span>
            <h4 class="full-model-name">${escapeHTML(fullName)}</h4>
          </div>
          <span class="file-type-chip">${escapeHTML(kindLabel(model))}</span>
        </div>
        <div class="metrics">${metrics || '<div class="metric"><strong>—</strong><span>Нет данных</span></div>'}</div>
        <div class="details-actions">
          <span class="details-file-name">${escapeHTML(model.fileName)}</span>
          <div class="details-action-buttons">
            ${promptExists ? `<button class="action-button" type="button" data-action="show-prompt" data-contest-id="${escapeHTML(contest.id)}">Промпт</button>` : ''}
            <button class="action-button primary" type="button" data-action="launch-artifact" data-contest-id="${escapeHTML(contest.id)}" data-model-index="${modelIndex}">${openLabel}</button>
            <a class="action-button" href="${escapeHTML(fileUrl)}" download>Скачать</a>
          </div>
        </div>
      </section>`;
  }

  function setExpandedModel(card, modelIndex) {
    const contest = state.contests.find((item) => item.id === card.dataset.contestCard);
    if (!contest) return;
    const clickedButton = card.querySelector(`[data-action="toggle-model"][data-model-index="${modelIndex}"]`);
    const wasExpanded = clickedButton?.getAttribute('aria-expanded') === 'true';
    const slot = $('[data-details-slot]', card);

    $$('.model-button', card).forEach((button) => {
      const active = button === clickedButton && !wasExpanded;
      button.setAttribute('aria-expanded', String(active));
      const stateLabel = $('.button-state', button);
      if (stateLabel) stateLabel.textContent = active ? 'Скрыть' : 'Подробнее';
    });

    if (wasExpanded) {
      slot.replaceChildren();
      return;
    }
    const model = contest.models[Number(modelIndex)];
    if (!model) return;
    slot.innerHTML = renderModelDetails(contest, model, Number(modelIndex));
  }

  function statCard(label, value, note = '') {
    return `<div class="stats-card"><span class="stats-card-label">${escapeHTML(label)}</span><strong class="stats-card-value">${escapeHTML(value)}</strong>${note ? `<span class="stats-card-note">${escapeHTML(note)}</span>` : ''}</div>`;
  }

  function modelAggregates(models) {
    const grouped = new Map();
    for (const model of models) {
      const name = model.shortName || model.fileName;
      if (!grouped.has(name)) grouped.set(name, []);
      grouped.get(name).push(model);
    }
    return [...grouped.entries()].map(([name, entries]) => {
      const times = validValues(entries, 'durationSeconds');
      const revisions = validValues(entries, 'revisions');
      const lines = validValues(entries, 'codeLines');
      const chars = validValues(entries, 'characters');
      const textEntries = entries.filter((entry) => number(entry.codeLines) > 0 && number(entry.lineCharacters ?? entry.characters) !== null);
      const textLines = textEntries.reduce((sum, entry) => sum + number(entry.codeLines), 0);
      const textChars = textEntries.reduce((sum, entry) => sum + number(entry.lineCharacters ?? entry.characters), 0);
      return {
        name, entries, works: entries.length,
        totalTime: times.length ? times.reduce((sum, value) => sum + value, 0) : null,
        avgTime: average(times),
        totalRevisions: revisions.length ? revisions.reduce((sum, value) => sum + value, 0) : null,
        avgRevisions: average(revisions),
        totalLines: lines.length ? lines.reduce((sum, value) => sum + value, 0) : null,
        avgLines: average(lines),
        totalChars: chars.length ? chars.reduce((sum, value) => sum + value, 0) : null,
        avgChars: average(chars),
        avgCharsPerLine: textLines ? textChars / textLines : null
      };
    }); // Map insertion order follows the participant order from data.json.
  }

  function renderGeneralStats(contests) {
    const models = allModels(contests);
    const times = validValues(models, 'durationSeconds');
    const revisions = validValues(models, 'revisions');
    const lines = validValues(models, 'codeLines');
    const chars = validValues(models, 'characters');
    const totalLineCharacters = models.reduce((sum, model) => sum + (number(model.lineCharacters) ?? 0), 0);
    const countedLines = models.reduce((sum, model) => sum + (number(model.codeLines) ?? 0), 0);
    const aggregate = modelAggregates(models);
    const totalRows = aggregate.map((item) => `
      <tr><td class="table-model">${escapeHTML(item.name)}</td><td>${formatNumber(item.works)}</td>
      <td>${item.totalTime === null ? '—' : escapeHTML(formatDuration(item.totalTime))}</td>
      <td>${formatNumber(item.totalRevisions)}</td><td>${formatNumber(item.totalLines)}</td>
      <td>${formatNumber(item.totalChars)}</td></tr>`).join('');
    const averageRows = aggregate.map((item) => `
      <tr><td class="table-model">${escapeHTML(item.name)}</td>
      <td>${item.avgTime === null ? '—' : escapeHTML(formatDuration(item.avgTime))}</td>
      <td>${formatTwoDecimals(item.avgRevisions)}</td><td>${formatNumber(item.avgLines)}</td>
      <td>${formatNumber(item.avgChars)}</td><td>${item.avgCharsPerLine === null ? '—' : formatNumber(item.avgCharsPerLine)}</td></tr>`).join('');
    const fastest = [...models].filter((item) => number(item.durationSeconds) !== null).sort((a, b) => a.durationSeconds - b.durationSeconds)[0];
    const fewestEdits = [...models].filter((item) => number(item.revisions) !== null).sort((a, b) => a.revisions - b.revisions)[0];
    const mostText = [...models].filter((item) => number(item.characters) !== null).sort((a, b) => b.characters - a.characters)[0];
    const insights = [
      fastest ? `<div class="insight"><span>Самая быстрая работа</span><strong>${escapeHTML(fastest.shortName || fastest.fileName)}</strong><small>${escapeHTML(fastest.time || formatDuration(fastest.durationSeconds))} · ${escapeHTML(fastest.contestTitle)}</small></div>` : '',
      fewestEdits ? `<div class="insight"><span>Меньше всего правок</span><strong>${escapeHTML(fewestEdits.shortName || fewestEdits.fileName)}</strong><small>${formatNumber(fewestEdits.revisions)} · ${escapeHTML(fewestEdits.contestTitle)}</small></div>` : '',
      mostText ? `<div class="insight"><span>Больше всего символов</span><strong>${escapeHTML(mostText.shortName || mostText.fileName)}</strong><small>${formatNumber(mostText.characters)} · ${escapeHTML(mostText.contestTitle)}</small></div>` : ''
    ].filter(Boolean).join('');
    return `
      <div class="stats-overview">
        ${statCard('Соревнований', formatNumber(contests.length))}
        ${statCard('Работ', formatNumber(models.length), 'Все форматы файлов')}
        ${statCard('Суммарное время', formatDuration(times.reduce((sum, value) => sum + value, 0)), `${times.length} работ с указанным временем`)}
        ${statCard('Среднее время', times.length ? formatDuration(average(times)) : '—')}
        ${statCard('Всего правок', formatNumber(revisions.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Среднее правок', formatTwoDecimals(average(revisions)))}
        ${statCard('Строк текста', formatNumber(lines.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Символов текста', formatNumber(chars.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Среднее символов в строке', countedLines ? formatNumber(totalLineCharacters / countedLines) : '—')}
      </div>
      <h3 class="stats-subheading">Общие показатели моделей</h3>
      <div class="table-wrap"><table class="stats-table">
        <thead><tr><th>Модель</th><th>Работ</th><th>Время всего</th><th>Правок всего</th><th>Строк всего</th><th>Символов всего</th></tr></thead>
        <tbody>${totalRows || '<tr><td colspan="6">Пока нет данных.</td></tr>'}</tbody>
      </table></div>
      <h3 class="stats-subheading">Средние показатели моделей</h3>
      <div class="table-wrap"><table class="stats-table">
        <thead><tr><th>Модель</th><th>Время в среднем</th><th>Правок в среднем</th><th>Строк в среднем</th><th>Символов в среднем</th><th>Символов в строке</th></tr></thead>
        <tbody>${averageRows || '<tr><td colspan="6">Пока нет данных.</td></tr>'}</tbody>
      </table></div>
      ${insights ? `<h3 class="stats-subheading">Интересные показатели</h3><div class="stats-insights">${insights}</div>` : ''}
      <p class="stats-footnote">Строки и символы считаются только для текстовых файлов. Изображения, аудио, видео и другие бинарные форматы учитываются по размеру.</p>`;
  }

  function renderSingleContestStats(contest) {
    const models = contest.models || [];
    const times = validValues(models, 'durationSeconds');
    const revisions = validValues(models, 'revisions');
    const lines = validValues(models, 'codeLines');
    const chars = validValues(models, 'characters');
    const lineCharacters = models.reduce((sum, model) => sum + (number(model.lineCharacters) ?? 0), 0);
    const countedLines = models.reduce((sum, model) => sum + (number(model.codeLines) ?? 0), 0);
    const rows = models.map((model) => {
      const lineCount = number(model.codeLines);
      const lineCharCount = number(model.lineCharacters) ?? number(model.characters);
      const averageLine = lineCount && lineCharCount !== null ? formatNumber(lineCharCount / lineCount) : '—';
      return `<tr><td class="table-model">${escapeHTML(model.shortName || model.fileName)}</td><td>${escapeHTML(model.fullName || '—')}</td>
        <td>${escapeHTML(kindLabel(model))}</td><td>${escapeHTML(model.time || (number(model.durationSeconds) !== null ? formatDuration(model.durationSeconds) : '—'))}</td>
        <td>${formatNumber(number(model.revisions))}</td><td>${lineCount === null ? '—' : formatNumber(lineCount)}</td>
        <td>${number(model.characters) === null ? '—' : formatNumber(model.characters)}</td><td>${averageLine}</td></tr>`;
    }).join('');
    const fastest = [...models].filter((item) => number(item.durationSeconds) !== null).sort((a, b) => a.durationSeconds - b.durationSeconds)[0];
    const fewestEdits = [...models].filter((item) => number(item.revisions) !== null).sort((a, b) => a.revisions - b.revisions)[0];
    const biggest = [...models].filter((item) => number(item.characters) !== null).sort((a, b) => b.characters - a.characters)[0];
    const insights = [
      fastest ? `<div class="insight"><span>Самая быстрая работа</span><strong>${escapeHTML(fastest.shortName || fastest.fileName)}</strong><small>${escapeHTML(fastest.time || formatDuration(fastest.durationSeconds))}</small></div>` : '',
      fewestEdits ? `<div class="insight"><span>Меньше всего правок</span><strong>${escapeHTML(fewestEdits.shortName || fewestEdits.fileName)}</strong><small>${formatNumber(fewestEdits.revisions)} правок</small></div>` : '',
      biggest ? `<div class="insight"><span>Больше всего символов</span><strong>${escapeHTML(biggest.shortName || biggest.fileName)}</strong><small>${formatNumber(biggest.characters)} символов</small></div>` : ''
    ].filter(Boolean).join('');
    return `
      <div class="stats-overview">
        ${statCard('Работ', formatNumber(models.length))}
        ${statCard('Суммарное время', times.length ? formatDuration(times.reduce((sum, value) => sum + value, 0)) : '—')}
        ${statCard('Среднее время', times.length ? formatDuration(average(times)) : '—')}
        ${statCard('Всего правок', formatNumber(revisions.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Среднее правок', formatTwoDecimals(average(revisions)))}
        ${statCard('Строк текста', formatNumber(lines.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Символов текста', formatNumber(chars.reduce((sum, value) => sum + value, 0)))}
        ${statCard('Символов в строке', countedLines ? formatNumber(lineCharacters / countedLines) : '—')}
        ${statCard('Дата', formatDate(contest.date))}
      </div>
      <h3 class="stats-subheading">Результаты участников</h3>
      <div class="table-wrap"><table class="stats-table">
        <thead><tr><th>Модель</th><th>Полное название</th><th>Формат</th><th>Время</th><th>Правки</th><th>Строки</th><th>Символы</th><th>Символов в строке</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="8">Нет участников.</td></tr>'}</tbody>
      </table></div>
      ${insights ? `<h3 class="stats-subheading">Результаты</h3><div class="stats-insights">${insights}</div>` : ''}`;
  }

  function renderStatsTab(tabId) {
    state.activeStatsTab = tabId;
    $$('#stats-tabs .stats-tab').forEach((button) => {
      const active = button.dataset.statsTab === tabId;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    const contest = state.contests.find((item) => item.id === tabId);
    $('#stats-content').innerHTML = contest ? renderSingleContestStats(contest) : renderGeneralStats(state.contests);
  }

  function buildStats() {
    const tabs = [
      '<button class="stats-tab" type="button" role="tab" data-stats-tab="general" aria-selected="true">Общая</button>',
      ...state.contests.map((contest, index) => `<button class="stats-tab" type="button" role="tab" data-stats-tab="${escapeHTML(contest.id)}" aria-selected="false">№${String(index + 1).padStart(2, '0')} · ${escapeHTML(contest.title)}</button>`)
    ];
    $('#stats-tabs').innerHTML = tabs.join('');
    const selected = state.activeStatsTab === 'general' || !state.contests.some((item) => item.id === state.activeStatsTab)
      ? 'general' : state.activeStatsTab;
    renderStatsTab(selected);
  }

  function safeRelativeUrl(target, currentFile) {
    const value = String(target || '').trim().replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (!value || /^(javascript|vbscript|data):/i.test(value) || value.startsWith('//')) return null;
    try {
      const base = new URL(safePath(currentFile), window.location.href);
      const url = new URL(value, base);
      if (!['http:', 'https:'].includes(url.protocol)) return null;
      return url.href;
    } catch { return null; }
  }

  function decodeNumericEntities(value) {
    let text = String(value ?? '');
    // Some model exports store a few LaTeX letters as HTML numeric entities.
    for (let pass = 0; pass < 2; pass += 1) {
      text = text.replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (match, hex, dec) => {
        const code = Number.parseInt(hex || dec, hex ? 16 : 10);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
        try { return String.fromCodePoint(code); } catch { return match; }
      });
    }
    return text;
  }

  function repairLegacyLatex(value) {
    let tex = decodeNumericEntities(value);
    // Repair a legacy malformed export where Markdown underscores were converted to asterisks.
    // Only apply the V*1 -> V_1 repair when the same expression contains the damaged \\limits* marker.
    if (/\\(?:limits|nolimits)\s*\*\s*\{/.test(tex)) {
      tex = tex.replace(/\\(limits|nolimits)\s*\*\s*\{/g, (_, command) => '\\' + command + '_{');
      tex = tex.replace(/\b([A-Za-z])\*(\d+)\b/g, '$1_$2');
    }
    return tex;
  }

  function renderInlineMarkdown(value, currentFile) {
    let raw = decodeNumericEntities(value);
    const codeTokens = [];
    const mathTokens = [];

    // Protect inline code first so LaTeX-like text inside code is never typeset.
    raw = raw.replace(/`([^`]+)`/g, (_, code) => {
      const token = `%%INLINECODE${codeTokens.length}%%`;
      codeTokens.push(`<code>${escapeHTML(code)}</code>`);
      return token;
    });

    // Some model exports double-escape the inline delimiters (\\(...\\)).
    // Normalize only the delimiters, after protecting code, before extracting TeX.
    raw = raw.replace(/\\{2,}([()])/g, '\\$1');

    const storeMath = (tex, display = false) => {
      const token = `%%MATHSEGMENT${mathTokens.length}%%`;
      mathTokens.push({ tex: repairLegacyLatex(tex), display });
      return token;
    };

    // Explicit standard delimiters.
    raw = raw.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => storeMath(tex));
    raw = raw.replace(/\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_, tex) => storeMath(tex));

    // Also recognize bare TeX expressions commonly emitted by models without $...$ wrappers.
    // The expression ends at sentence punctuation, leaving the surrounding prose untouched.
    const commandPattern = /(?:\b[A-Za-z]\s*=\s*)?\\(?:int|oint|sum|prod|frac|dfrac|tfrac|sqrt|lim|log|sin|cos|tan|ln|exp|rho|nu|Delta|alpha|beta|gamma|theta|lambda|mu|pi|cdot|times|pm|mp|leq|geq|neq|approx|infty|partial|nabla|mathrm|text|mathbf|vec|hat|bar|overline|begin|underbrace|overbrace)\b/g;
    let found;
    while ((found = commandPattern.exec(raw)) !== null) {
      const start = found.index;
      // Skip a token that somehow overlaps an already protected segment.
      if (raw.slice(Math.max(0, start - 20), start).includes('%%MATHSEGMENT')) continue;
      let finish = raw.length;
      for (let i = commandPattern.lastIndex; i < raw.length; i += 1) {
        if (/[.!?;]/.test(raw[i]) && (i + 1 === raw.length || /\s/.test(raw[i + 1]))) {
          finish = i;
          break;
        }
      }
      const tex = raw.slice(start, finish).trim();
      if (tex.length >= 4) {
        const token = storeMath(tex);
        raw = raw.slice(0, start) + token + raw.slice(finish);
        commandPattern.lastIndex = start + token.length;
      }
    }

    let text = escapeHTML(raw);
    text = text.replace(/%%AI_CONTEST_TABLE_BR%%/g, '<br>');
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)/g, (_, alt, target, title = '') => {
      const src = safeRelativeUrl(target, currentFile);
      return src ? `<img class="markdown-image" src="${escapeHTML(src)}" alt="${alt}"${title ? ` title="${title}"` : ''} loading="lazy">` : `[${alt}]`;
    });
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)/g, (_, label, target, title = '') => {
      const href = safeRelativeUrl(target, currentFile);
      return href ? `<a href="${escapeHTML(href)}"${title ? ` title="${title}"` : ''} target="_blank" rel="noopener noreferrer">${label}</a>` : label;
    });
    text = text
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      .replace(/~~(.+?)~~/g, '<del>$1</del>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');

    // Restore math only after Markdown emphasis processing, so TeX subscripts stay intact.
    text = text.replace(/%%MATHSEGMENT(\d+)%%/g, (_, index) => {
      const item = mathTokens[Number(index)];
      if (!item) return '';
      const tex = escapeHTML(item.tex);
      return item.display
        ? `<div class="markdown-math-display">\\[${tex}\\]</div>`
        : `<span class="markdown-math">\\(${tex}\\)</span>`;
    });
    return text.replace(/%%INLINECODE(\d+)%%/g, (_, index) => codeTokens[Number(index)] || '');
  }

  // Splits Markdown table rows without treating escaped pipes or pipes inside code/math as columns.
  function splitTableRow(line) {
    let source = String(line).trim();
    if (source.startsWith('|')) source = source.slice(1);
    if (source.endsWith('|') && !source.endsWith('\\|')) source = source.slice(0, -1);
    const cells = [];
    let cell = '';
    let code = false;
    let math = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '\\' && source[i + 1] === '|') { cell += '|'; i += 1; continue; }
      if (char === '\\') { cell += char; continue; }
      if (char === '`') { code = !code; cell += char; continue; }
      if (char === '$' && !code) { math = !math; cell += char; continue; }
      if (char === '|' && !code && !math) { cells.push(cell.trim()); cell = ''; continue; }
      cell += char;
    }
    cells.push(cell.trim());
    return cells;
  }

  function hasMarkdownTablePipe(line) {
    return splitTableRow(line).length > 1;
  }

  function isTableDivider(line) {
    const cells = splitTableRow(line);
    return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')));
  }

  function splitInlineNumberedSteps(line) {
    // Repair answers where a numbered step is appended to the end of a paragraph.
    // Do not split decimals: a list marker must be followed by whitespace and text.
    return String(line).replace(/\s+(?=(\d{1,2}[.)])\s+\S)/g, '\n');
  }

  function normalizeMarkdownSource(source) {
    let text = decodeNumericEntities(String(source ?? '')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    // Some exports double-escape standalone display delimiters (\\[ and \\]).
    text = text.replace(/^(\s*)\\{2,}(\[|\])(\s*)$/gm, '$1\\$2$3');
    // Some text generators write literal backslash-n sequences instead of real line breaks.
    if (!text.includes('\n') && (text.match(/\\n/g) || []).length >= 2) text = text.replace(/\\n/g, '\n');
    const rawLines = text.split('\n');
    const normalized = [];
    let fenceMarker = null;
    let inTable = false;

    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      const fence = line.match(/^\s*(```|~~~)/);
      if (fenceMarker) {
        normalized.push(line);
        if (new RegExp(`^\\s*${fenceMarker}\\s*$`).test(line)) fenceMarker = null;
        continue;
      }
      if (fence) { fenceMarker = fence[1]; normalized.push(line); inTable = false; continue; }

      if (!inTable && i + 1 < rawLines.length && hasMarkdownTablePipe(line) && isTableDivider(rawLines[i + 1])) {
        inTable = true;
      }

      if (inTable) {
        // Preserve <br> inside cells; splitting these breaks the table after its first row.
        const tableLine = line.replace(/(?:<br\s*\/?\s*>|&lt;br\s*\/?&gt;)/gi, '%%AI_CONTEST_TABLE_BR%%');
        normalized.push(tableLine);
        const next = rawLines[i + 1] || '';
        if (!next.trim() || !hasMarkdownTablePipe(next)) inTable = false;
        continue;
      }

      const converted = line.replace(/(?:<br\s*\/?\s*>|&lt;br\s*\/?&gt;)/gi, '\n');
      for (const part of converted.split('\n')) {
        normalized.push(...splitInlineNumberedSteps(part).split('\n'));
      }
    }
    return normalized.join('\n');
  }

  function formatDisplayMathLines(parts) {
    const lines = parts.map((line) => String(line).trim()).filter(Boolean);
    if (lines.length < 2 || lines.some((line) => /\\begin\s*\{/.test(line))) return lines.join('\n');

    const continuation = lines.slice(1).map((line) => line.match(/^(=|\\(?:approx|sim|simeq|equiv))\s*(.*)$/));
    if (continuation.some((match) => !match)) return lines.join('\n');

    const first = lines[0];
    const equalAt = first.indexOf('=');
    if (equalAt < 1) return lines.join('\n');

    const aligned = [first.slice(0, equalAt).trimEnd() + ' &= ' + first.slice(equalAt + 1).trimStart()];
    continuation.forEach((match) => aligned.push('&' + match[1] + (match[2] ? ` ${match[2]}` : '')));
    return `\\begin{aligned}\n${aligned.join(' \\\\\n')}\n\\end{aligned}`;
  }

  function renderMarkdown(source, currentFile) {
    const lines = normalizeMarkdownSource(source).split('\n');
    const output = [];
    let index = 0;
    const isTableAt = (at) => at + 1 < lines.length && hasMarkdownTablePipe(lines[at]) && isTableDivider(lines[at + 1]);
    // Display-math delimiters must terminate a preceding paragraph. Otherwise the
    // paragraph renderer splits the TeX line-by-line and MathJax receives incomplete
    // commands such as \frac without their arguments.
    const isBlockStart = (line) => /^\s*(#{1,6}\s|```|~~~|\\\[|\$\$|>\s?|[-*+]\s+|\d+[.)]\s+|---+\s*$|<table\b)/i.test(line);

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) { index += 1; continue; }

      const fence = line.match(/^\s*(```|~~~)([\w+-]*)\s*$/);
      if (fence) {
        const marker = fence[1];
        const language = fence[2] || '';
        index += 1;
        const code = [];
        while (index < lines.length && !new RegExp(`^\\s*${marker}\\s*$`).test(lines[index])) { code.push(lines[index]); index += 1; }
        if (index < lines.length) index += 1;
        output.push(`<pre class="markdown-code"><code${language ? ` class="language-${escapeHTML(language)}"` : ''}>${escapeHTML(code.join('\n'))}</code></pre>`);
        continue;
      }

      const mathStart = line.trim().startsWith('$$') || line.trim().startsWith('\\[');
      if (mathStart) {
        const opening = line.trim().startsWith('$$') ? '$$' : '\\[';
        const closing = opening === '$$' ? '$$' : '\\]';
        const initial = line.trim().slice(opening.length);
        const mathParts = [];
        if (initial.includes(closing)) {
          mathParts.push(initial.slice(0, initial.indexOf(closing)));
          index += 1;
        } else {
          if (initial) mathParts.push(initial);
          index += 1;
          while (index < lines.length && !lines[index].includes(closing)) { mathParts.push(lines[index]); index += 1; }
          if (index < lines.length) { mathParts.push(lines[index].slice(0, lines[index].indexOf(closing))); index += 1; }
        }
        output.push(`<div class="markdown-math-display">\\[${escapeHTML(repairLegacyLatex(formatDisplayMathLines(mathParts)))}\\]</div>`);
        continue;
      }

      const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) { const level = heading[1].length; output.push(`<h${level}>${renderInlineMarkdown(heading[2], currentFile)}</h${level}>`); index += 1; continue; }
      if (/^\s*(---+|\*\s*\*\s*\*|___+)\s*$/.test(line)) { output.push('<hr>'); index += 1; continue; }

      if (isTableAt(index)) {
        const headers = splitTableRow(line);
        const divider = splitTableRow(lines[index + 1]);
        const aligns = divider.map((cell) => cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : 'left');
        index += 2;
        const rows = [];
        // Markdown table rows must be contiguous. A blank line ends the table;
        // never absorb a later paragraph merely because it contains a vertical bar.
        while (index < lines.length && lines[index].trim() && hasMarkdownTablePipe(lines[index])) {
          rows.push(splitTableRow(lines[index]));
          index += 1;
        }
        const columnCount = Math.max(headers.length, ...rows.map((row) => row.length));
        while (headers.length < columnCount) headers.push('');
        const headHtml = headers.map((cell, i) => `<th style="text-align:${aligns[i] || 'left'}">${renderInlineMarkdown(cell, currentFile)}</th>`).join('');
        const bodyHtml = rows.map((row) => `<tr>${Array.from({ length: columnCount }, (_, i) => `<td style="text-align:${aligns[i] || 'left'}">${renderInlineMarkdown(row[i] || '', currentFile)}</td>`).join('')}</tr>`).join('');
        output.push(`<div class="markdown-table-wrap"><table class="markdown-table"><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`);
        continue;
      }

      if (/^\s*>/.test(line)) {
        const quote = [];
        while (index < lines.length && /^\s*>/.test(lines[index])) { quote.push(lines[index].replace(/^\s*>\s?/, '')); index += 1; }
        output.push(`<blockquote>${renderMarkdown(quote.join('\n'), currentFile)}</blockquote>`);
        continue;
      }

      const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.+)$/);
      if (listMatch) {
        const baseIndent = listMatch[1].length;
        const ordered = /^\d/.test(listMatch[2]);
        const tag = ordered ? 'ol' : 'ul';
        const items = [];
        while (index < lines.length) {
          const current = lines[index].match(/^(\s*)([-*+]|\d+[.)])\s+(.+)$/);
          if (current && current[1].length === baseIndent && /^\d/.test(current[2]) === ordered) {
            items.push({ text: current[3], indent: baseIndent });
            index += 1;
            continue;
          }
          if (items.length && lines[index].trim() && /^\s{2,}\S/.test(lines[index])) {
            items[items.length - 1].text += `\n${lines[index].trim()}`;
            index += 1;
            continue;
          }
          break;
        }
        output.push(`<${tag}>${items.map((item) => `<li>${item.text.split('\n').map((part) => renderInlineMarkdown(part, currentFile)).join('<br>')}</li>`).join('')}</${tag}>`);
        continue;
      }

      // Raw HTML tables are common in model-generated answers. Admit only table structure tags.
      if (/^\s*<table\b/i.test(line)) {
        const htmlLines = [line];
        index += 1;
        while (index < lines.length && !/<\/table\s*>/i.test(htmlLines.join('\n'))) { htmlLines.push(lines[index]); index += 1; }
        const rawTable = htmlLines.join('\n');
        const safeTable = rawTable
          .replace(/<(\/?)(table|thead|tbody|tfoot|tr|th|td|caption|br)\b[^>]*>/gi, (_, close, tag) => `<${close}${tag.toLowerCase()}>`)
          .replace(/<(?!\/?(?:table|thead|tbody|tfoot|tr|th|td|caption|br)\b)[^>]*>/gi, '')
          .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
        output.push(`<div class="markdown-table-wrap">${safeTable}</div>`);
        continue;
      }

      const paragraph = [line];
      index += 1;
      while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index]) && !isTableAt(index)) {
        paragraph.push(lines[index]);
        index += 1;
      }
      output.push(`<p>${paragraph.map((part) => renderInlineMarkdown(part, currentFile)).join('<br>')}</p>`);
    }
    return `<article class="markdown-document">${output.join('')}</article>`;
  }

  function parseDelimitedText(source, delimiter) {
    const rows = []; let row = []; let cell = ''; let quoted = false;
    const text = String(source).replace(/\r\n?/g, '\n');
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = !quoted;
      else if (char === delimiter && !quoted) { row.push(cell); cell = ''; }
      else if (char === '\n' && !quoted) { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += char;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((item) => item.some((value) => value.trim() !== ''));
  }

  function renderDelimitedTable(source, delimiter) {
    const rows = parseDelimitedText(source, delimiter);
    if (!rows.length) return '<p class="preview-empty">Файл пуст.</p>';
    const headers = rows[0]; const bodyRows = rows.slice(1);
    return `<div class="markdown-table-wrap"><table class="markdown-table"><thead><tr>${headers.map((value) => `<th>${escapeHTML(value)}</th>`).join('')}</tr></thead><tbody>${bodyRows.map((row) => `<tr>${headers.map((_, index) => `<td>${escapeHTML(row[index] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  async function loadTextFile(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Не удалось прочитать файл (HTTP ${response.status}).`);
    return response.text();
  }

  function loadMathJax() {
    if (window.MathJax && typeof window.MathJax.typesetPromise === 'function') return Promise.resolve(window.MathJax);
    if (state.mathJaxPromise) return state.mathJaxPromise;

    // MathJax is bundled locally: the Markdown reader works offline and does not depend on a CDN.
    window.MathJax = {
      tex: {
        inlineMath: [['\\(', '\\)']],
        displayMath: [['\\[', '\\]']],
        processEscapes: true,
        packages: { '[+]': ['ams'] }
      },
      options: { skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'] },
      svg: { fontCache: 'global' }
    };

    state.mathJaxPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('vendor/mathjax/tex-svg.js', window.location.href).href;
      script.async = true;
      script.onload = () => {
        if (window.MathJax && typeof window.MathJax.typesetPromise === 'function') resolve(window.MathJax);
        else reject(new Error('MathJax загружен, но обработчик формул недоступен.'));
      };
      script.onerror = () => reject(new Error('Не удалось загрузить локальный модуль формул.'));
      document.head.append(script);
    });
    return state.mathJaxPromise;
  }

  async function typesetMarkdownMath(viewer) {
    if (!viewer || !viewer.querySelector('.markdown-math, .markdown-math-display')) return;
    try {
      const mathJax = await loadMathJax();
      if (!viewer.isConnected) return;
      await mathJax.typesetPromise([viewer]);
      viewer.classList.add('mathjax-ready');
    } catch (error) {
      // Keep the original LaTeX visible rather than corrupting or deleting it if loading fails.
      viewer.classList.add('mathjax-fallback');
      console.warn('AI CONTEST MathJax:', error);
    }
  }

  function closeMarkdownViewer() {
    const viewer = state.markdownViewer;
    if (!viewer) return;
    if (viewer._escapeHandler) document.removeEventListener('keydown', viewer._escapeHandler);
    viewer.remove();
    state.markdownViewer = null;
    document.body.classList.remove('markdown-viewer-open');
    document.body.style.overflow = state.markdownViewerOverflow;
    const focusTarget = state.markdownViewerFocus;
    state.markdownViewerFocus = null;
    if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();
  }

  function openMarkdownViewer(fileName, filePath, source, returnFocus, errorMessage = '') {
    closeMarkdownViewer();
    const viewer = document.createElement('section');
    viewer.className = 'markdown-viewer';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', `Ответ ${fileName}`);
    const downloadUrl = safePath(filePath);
    const content = errorMessage
      ? `<div class="markdown-viewer-error"><strong>Не удалось открыть Markdown-файл</strong><p>${escapeHTML(errorMessage)}</p><a href="${escapeHTML(downloadUrl)}" download>Скачать исходный файл</a></div>`
      : renderMarkdown(source, filePath);
    viewer.innerHTML = `
      <header class="markdown-viewer-header">
        <button class="markdown-back-button" type="button" data-markdown-back>Назад</button>
        <div class="markdown-viewer-file"><span>ОТВЕТ МОДЕЛИ</span><strong>${escapeHTML(fileName)}</strong></div>
        <a class="markdown-download-button" href="${escapeHTML(downloadUrl)}" download>Скачать</a>
      </header>
      <main class="markdown-viewer-scroll">${content}</main>`;
    state.markdownViewerOverflow = document.body.style.overflow;
    state.markdownViewerFocus = returnFocus || document.activeElement;
    state.markdownViewer = viewer;
    document.body.append(viewer);
    document.body.classList.add('markdown-viewer-open');
    void typesetMarkdownMath(viewer);
    document.body.style.overflow = 'hidden';
    viewer.querySelector('[data-markdown-back]').addEventListener('click', closeMarkdownViewer);
    viewer._escapeHandler = (event) => {
      if (event.key === 'Escape') closeMarkdownViewer();
    };
    document.addEventListener('keydown', viewer._escapeHandler);
    viewer.querySelector('[data-markdown-back]').focus();
  }

  function openHtmlViewer(fileName, filePath, returnFocus) {
    closeMarkdownViewer();

    const viewer = document.createElement('section');
    viewer.className = 'markdown-viewer artifact-html-viewer';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', `HTML-файл ${fileName}`);

    const fileUrl = safePath(filePath);
    viewer.innerHTML = `
      <header class="markdown-viewer-header">
        <button class="markdown-back-button" type="button" data-markdown-back>Назад</button>
        <div class="markdown-viewer-file"><span>HTML · РЕЗУЛЬТАТ</span><strong>${escapeHTML(fileName)}</strong></div>
        <a class="markdown-download-button" href="${escapeHTML(fileUrl)}" download>Скачать</a>
      </header>
      <main class="markdown-viewer-scroll artifact-html-scroll">
        <iframe class="artifact-html-frame" title="${escapeHTML(fileName)}" src="${escapeHTML(fileUrl)}" loading="eager"></iframe>
      </main>`;

    const scroll = viewer.querySelector('.artifact-html-scroll');
    scroll.style.padding = '0';
    scroll.style.overflow = 'hidden';
    scroll.style.display = 'flex';

    const frame = viewer.querySelector('.artifact-html-frame');
    frame.style.display = 'block';
    frame.style.width = '100%';
    frame.style.height = '100%';
    frame.style.minHeight = '0';
    frame.style.flex = '1 1 auto';
    frame.style.border = '0';
    frame.style.background = '#fff';

    state.markdownViewerOverflow = document.body.style.overflow;
    state.markdownViewerFocus = returnFocus || document.activeElement;
    state.markdownViewer = viewer;
    document.body.append(viewer);
    document.body.classList.add('markdown-viewer-open');
    document.body.style.overflow = 'hidden';

    viewer.querySelector('[data-markdown-back]').addEventListener('click', closeMarkdownViewer);
    viewer._escapeHandler = (event) => {
      if (event.key === 'Escape') closeMarkdownViewer();
    };
    document.addEventListener('keydown', viewer._escapeHandler);
    viewer.querySelector('[data-markdown-back]').focus();
  }

  function createArtifactTab(model) {
    // Open synchronously from the user's click so popup blockers do not block the tab.
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      window.alert('Браузер заблокировал новую вкладку. Разреши всплывающие окна для AI CONTEST и нажми «Запустить» ещё раз.');
      return null;
    }

    const fileUrl = new URL(safePath(model.file), document.baseURI).href;
    const stylesheetUrl = new URL('style.css', document.baseURI).href;
    const baseUrl = new URL('.', document.baseURI).href;
    const fileName = model.fileName || model.file || 'Результат';

    tab.document.open();
    tab.document.write(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#09090c">
  <base href="${escapeHTML(baseUrl)}">
  <title>${escapeHTML(fileName)} · AI CONTEST</title>
  <link rel="stylesheet" href="${escapeHTML(stylesheetUrl)}">
  <style>
    html, body { width:100%; min-width:320px; min-height:100%; margin:0; background:#09090c; }
    .artifact-tab-scroll { flex:1 1 auto; min-height:0; overflow:auto; padding:0; }
    .artifact-tab-frame { display:block; width:100%; height:calc(100dvh - 76px); min-height:420px; border:0; background:#fff; }
    .artifact-tab-image { display:block; max-width:calc(100% - 48px); max-height:calc(100dvh - 130px); margin:28px auto; object-fit:contain; }
    .artifact-tab-media { display:grid; place-items:center; min-height:220px; padding:28px; }
    .artifact-tab-media audio { width:min(820px,100%); }
    .artifact-tab-media video { max-width:min(1200px,100%); max-height:calc(100dvh - 130px); }
    .artifact-tab-text { max-width:1000px; margin:32px auto; padding:0 24px 40px; }
    .artifact-tab-text pre { max-height:none; white-space:pre-wrap; overflow-wrap:anywhere; }
    .artifact-tab-download { max-width:780px; margin:50px auto; padding:26px; border:1px solid rgba(238,128,179,.2); border-radius:14px; background:#151218; color:#f7f3f6; }
    .artifact-tab-download p { color:#aaa1a9; line-height:1.65; }
    .artifact-tab-download a { display:inline-flex; margin-top:10px; padding:11px 16px; border:1px solid rgba(238,128,179,.35); border-radius:9px; color:#ff9ac9; text-decoration:none; font-weight:800; }
    .artifact-tab-error { max-width:780px; margin:40px auto; padding:24px; border:1px solid rgba(238,128,179,.2); border-radius:12px; color:#f7f3f6; background:#151218; }
    .markdown-viewer-scroll .markdown-document { max-width:1000px; }
    @media(max-width:680px) {
      .artifact-tab-frame { height:calc(100dvh - 66px); min-height:360px; }
      .artifact-tab-image { max-width:calc(100% - 24px); margin:18px auto; }
      .artifact-tab-text { margin:22px auto; padding:0 16px 30px; }
      .artifact-tab-media { padding:18px; }
    }
  </style>
</head>
<body>
  <section class="markdown-viewer" aria-label="Файл ${escapeHTML(fileName)}">
    <header class="markdown-viewer-header">
      <button class="markdown-back-button" type="button" data-tab-back>Назад</button>
      <div class="markdown-viewer-file"><span>AI CONTEST · РЕЗУЛЬТАТ</span><strong>${escapeHTML(fileName)}</strong></div>
      <a class="markdown-download-button" href="${escapeHTML(fileUrl)}" download>Скачать</a>
    </header>
    <main class="markdown-viewer-scroll artifact-tab-scroll" data-artifact-tab-content>
      <div class="preview-loading">Открываю файл…</div>
    </main>
  </section>
</body>
</html>`);
    tab.document.close();

    const content = tab.document.querySelector('[data-artifact-tab-content]');
    const backButton = tab.document.querySelector('[data-tab-back]');
    backButton.addEventListener('click', () => tab.close());
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') tab.close();
    });
    return { tab, content, fileUrl, fileName };
  }

  async function openArtifact(model, launchButton) {
    const kind = model.kind || 'download';
    const fileUrl = new URL(safePath(model.file), document.baseURI).href;

    // Markdown and HTML stay inside the current AI CONTEST page. The viewer overlays
    // the contest list, so its Back button returns without reloading the home page.
    if (kind === 'markdown') {
      if (launchButton) {
        launchButton.disabled = true;
        launchButton.textContent = 'Открываю…';
      }
      try {
        const source = await loadTextFile(safePath(model.file));
        openMarkdownViewer(model.fileName || model.file || 'Markdown', model.file, source, launchButton);
      } catch (error) {
        openMarkdownViewer(model.fileName || model.file || 'Markdown', model.file, '', launchButton, error.message || 'Ошибка чтения файла.');
      } finally {
        if (launchButton) {
          launchButton.disabled = false;
          launchButton.textContent = 'Открыть снова';
        }
      }
      return;
    }

    if (kind === 'html') {
      openHtmlViewer(model.fileName || model.file || 'HTML', model.file, launchButton);
      if (launchButton) launchButton.textContent = 'Открыть снова';
      return;
    }

    // Other browser-native files keep their existing behavior and open in a new tab.
    if (['image', 'pdf', 'audio', 'video'].includes(kind)) {
      const opened = window.open('about:blank', '_blank');
      if (!opened) {
        window.alert('Браузер заблокировал новую вкладку. Разреши всплывающие окна для AI CONTEST и нажми ещё раз.');
        return;
      }
      try { opened.opener = null; } catch { /* Ignore read-only opener implementations. */ }
      opened.location.replace(fileUrl);
      if (launchButton) launchButton.textContent = 'Открыть снова';
      return;
    }

    const viewer = createArtifactTab(model);
    if (!viewer) return;

    const { tab, content, fileName } = viewer;
    if (launchButton) {
      launchButton.disabled = true;
      launchButton.textContent = 'Открываю…';
    }

    try {
      if (kind === 'download') {
        content.innerHTML = `<div class="artifact-tab-download"><strong>Предпросмотр этого формата в браузере не поддерживается.</strong><p>Файл можно сохранить на устройство.</p><a href="${escapeHTML(fileUrl)}" download>Скачать ${escapeHTML(fileName)}</a></div>`;
      } else {
        const source = await loadTextFile(safePath(model.file));
        if (tab.closed) return;
        if (kind === 'csv') {
          content.innerHTML = `<div class="artifact-tab-text">${renderDelimitedTable(source, model.extension === 'tsv' ? '\t' : ',')}</div>`;
        } else {
          content.innerHTML = `<div class="artifact-tab-text"><pre class="markdown-code"><code>${escapeHTML(source)}</code></pre></div>`;
        }
      }
    } catch (error) {
      if (!tab.closed) {
        content.innerHTML = `<div class="artifact-tab-error"><strong>Не удалось открыть файл</strong><p>${escapeHTML(error.message || 'Ошибка чтения файла.')}</p><a href="${escapeHTML(fileUrl)}" download>Скачать оригинал</a></div>`;
      }
    } finally {
      if (launchButton) {
        launchButton.disabled = false;
        launchButton.textContent = kind === 'download' ? 'Открыть файл' : 'Открыть снова';
      }
    }
  }

  function showDialog(id) {
    const dialog = $(`#${id}`);
    if (!dialog) return;
    state.lastFocus = document.activeElement;
    dialog.hidden = false;
    document.body.classList.add('dialog-open');
    if (id === 'stats-backdrop') buildStats();
    $('.dialog-close', dialog)?.focus();
  }

  function hideDialog(id) {
    const dialog = $(`#${id}`);
    if (!dialog || dialog.hidden) return;
    dialog.hidden = true;
    if ($$('.dialog-backdrop:not([hidden])').length === 0) document.body.classList.remove('dialog-open');
    if (id === 'stats-backdrop') {
      $('#nav-stats').classList.remove('is-active');
      $('#nav-contests').classList.add('is-active');
    }
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') state.lastFocus.focus();
  }

  async function loadContests() {
    try {
      const response = await fetch(`contests-index.json?v=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Не удалось открыть contests-index.json (HTTP ${response.status}).`);
      const index = await response.json();
      if (!Array.isArray(index.contests)) throw new Error('В contests-index.json отсутствует массив contests.');
      state.contests = index.contests.map((contest) => ({ ...contest, models: Array.isArray(contest.models) ? contest.models : [] }));
      $('#contest-count').textContent = String(state.contests.length).padStart(2, '0');
      renderContestList();
      buildStats();
      errorPanel.hidden = true;
      if (!state.contests.length) contestList.innerHTML = '<div class="empty-state">Пока нет соревнований. Добавь папку с data.json и файлами работ в contests, затем запусти генератор.</div>';
    } catch (error) {
      errorPanel.hidden = false;
      errorMessage.textContent = `${error.message} Для локального запуска используй start.py или сначала выполни python generate.py.`;
      contestList.innerHTML = '<div class="empty-state">Список соревнований пока недоступен.</div>';
    }
  }

  contestList.addEventListener('click', async (event) => {
    const toggleButton = event.target.closest('[data-action="toggle-model"]');
    if (toggleButton) {
      const card = toggleButton.closest('[data-contest-card]');
      if (card) setExpandedModel(card, toggleButton.dataset.modelIndex);
      return;
    }

    const promptButton = event.target.closest('[data-action="show-prompt"]');
    if (promptButton) {
      const contest = state.contests.find((item) => item.id === promptButton.dataset.contestId);
      if (contest) showPrompt(contest);
      return;
    }

    const launchButton = event.target.closest('[data-action="launch-artifact"]');
    if (launchButton) {
      const contest = state.contests.find((item) => item.id === launchButton.dataset.contestId);
      const model = contest?.models[Number(launchButton.dataset.modelIndex)];
      if (model) void openArtifact(model, launchButton);
      return;
    }
  });

  function showPrompt(contest) {
    const root = $('#modal-root');
    const backdrop = document.createElement('div');
    backdrop.className = 'dialog-backdrop prompt-backdrop';
    backdrop.setAttribute('role', 'presentation');
    const dialog = document.createElement('section');
    dialog.className = 'dialog prompt-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `
      <header class="dialog-head"><div><p class="section-kicker">ORIGINAL PROMPT</p><h2>Задание · ${escapeHTML(contest.title)}</h2></div><button class="dialog-close" type="button" data-prompt-close>Закрыть</button></header>
      <pre class="prompt-text">${escapeHTML(contest.prompt || 'Промпт не добавлен в data.json.')}</pre>
      <footer class="prompt-foot"><span class="copy-status" aria-live="polite"></span><button type="button" class="action-button primary" data-copy-prompt>Скопировать</button></footer>`;
    backdrop.append(dialog);
    root.replaceChildren(backdrop);
    const close = () => { root.replaceChildren(); document.removeEventListener('keydown', keyHandler); };
    const keyHandler = (keyEvent) => { if (keyEvent.key === 'Escape') close(); };
    dialog.querySelector('[data-prompt-close]').addEventListener('click', close);
    backdrop.addEventListener('click', (clickEvent) => { if (clickEvent.target === backdrop) close(); });
    dialog.querySelector('[data-copy-prompt]').addEventListener('click', async () => {
      const status = dialog.querySelector('.copy-status');
      try { await navigator.clipboard.writeText(contest.prompt || ''); status.textContent = 'Скопировано'; }
      catch { status.textContent = 'Не удалось скопировать'; }
    });
    document.addEventListener('keydown', keyHandler);
    dialog.querySelector('[data-prompt-close]').focus();
  }

  $('#contest-search').addEventListener('input', renderContestList);
  $('#contest-sort').addEventListener('change', renderContestList);
  $('#nav-contests').addEventListener('click', () => {
    $('#nav-contests').classList.add('is-active'); $('#nav-stats').classList.remove('is-active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  $('#brand-home').addEventListener('click', (event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#nav-stats').addEventListener('click', () => {
    $('#nav-stats').classList.add('is-active'); $('#nav-contests').classList.remove('is-active');
    showDialog('stats-backdrop');
  });
  $('#nav-rules').addEventListener('click', () => showDialog('rules-backdrop'));
  $('#stats-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-stats-tab]');
    if (tab) renderStatsTab(tab.dataset.statsTab);
  });
  $$('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => hideDialog(button.dataset.closeDialog)));
  $$('.dialog-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop && backdrop.id) hideDialog(backdrop.id);
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $$('.dialog-backdrop:not([hidden])').forEach((dialog) => hideDialog(dialog.id));
  });

  loadContests();
})();

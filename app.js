(() => {
  'use strict';

  const {
    storageKey, empty, normalize, removeEnvelope, summary, paths, orderedOperations, id, localDate,
    nextMonth, cents, tones, symbols, kinds, money, monthLabel, dayLabel,
  } = window.Budget;
  const view = document.querySelector('#view');
  const dialog = document.querySelector('#dialog');
  const dialogBody = dialog.querySelector('.dialog-body');
  const importFile = document.querySelector('#import-file');
  const toast = document.querySelector('#toast');
  const warning = document.querySelector('#storage-warning');
  const colors = {
    moss: 'Zielony', sky: 'Niebieski', peach: 'Brzoskwiniowy',
    plum: 'Fioletowy', sand: 'Piaskowy', stone: 'Szary',
  };
  let toastTimer;
  let operationFilter = 'all';
  let state = empty();
  let storedValue;
  let readFailed = false;
  let stats;
  let envelopePaths;
  let installPrompt;

  const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const icon = name => '<span class="icon i-' + name + '" aria-hidden="true"></span>';
  const coin = amount => html(money(amount));
  const formattedAmount = amount => amount ? (amount / 100).toFixed(2).replace('.', ',') : '';
  const countLabel = (count, forms) => {
    const digit = count % 10;
    const finalTwo = count % 100;
    return count + ' ' + (count === 1 ? forms[0] : digit >= 2 && digit <= 4 && (finalTwo < 12 || finalTwo > 14) ? forms[1] : forms[2]);
  };
  const button = (label, action, glyph, style = 'secondary', data = '', extra = '') =>
    '<button type="button" class="btn btn-' + style + '" data-action="' + action + '" data-value="' + html(data)
    + '" ' + extra + '>' + (glyph ? icon(glyph) : '') + html(label) + '</button>';
  const tile = (glyph, tone) =>
    '<span class="tile-icon" style="--tone:' + tones[tone] + '">' + icon(glyph) + '</span>';

  function notify(message) {
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3900);
  }

  function load() {
    try {
      const current = localStorage.getItem(storageKey);
      state = current ? normalize(JSON.parse(current)) : empty();
      storedValue = current;
      warning.hidden = true;
      readFailed = false;
    } catch (error) {
      readFailed = true;
      warning.textContent = 'Nie udało się odczytać danych. Sprawdź dostęp przeglądarki do pamięci lokalnej.';
      warning.hidden = false;
    }
  }

  function save(draft) {
    if (readFailed) throw new Error('Zapis jest niedostępny, ponieważ nie udało się odczytać pamięci urządzenia.');
    const validated = normalize(draft);
    let current;
    try {
      current = localStorage.getItem(storageKey);
    } catch {
      throw new Error('Przeglądarka zablokowała dostęp do pamięci urządzenia.');
    }
    if (current !== storedValue) {
      load();
      render();
      throw new Error('Budżet zmienił się w innej karcie. Zamknij formularz i ponów edycję.');
    }
    const next = JSON.stringify(validated);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      throw new Error('Nie udało się zapisać. Sprawdź dostępne miejsce w pamięci przeglądarki.');
    }
    storedValue = next;
    state = validated;
  }

  function update(mutator, message) {
    const draft = structuredClone(state);
    mutator(draft);
    save(draft);
    if (dialog.open) dialog.close();
    render();
    notify(message);
  }

  function pageHeader(title, { actions = '', description = '', prefix = '' } = {}) {
    return prefix + '<header class="page-header"><div><div class="month">'
      + icon('calendar-days') + '<span class="month-label">' + html(monthLabel(state.month))
      + '</span></div><h1>' + html(title) + '</h1>'
      + (description ? '<p class="header-description">' + html(description) + '</p>' : '')
      + '</div>' + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</header>';
  }

  function sectionHead(title, actions = '', count = null) {
    return '<div class="section-head"><h2>' + html(title)
      + (count === null ? '' : ' <small>(' + count + ')</small>') + '</h2>' + actions + '</div>';
  }

  function blank(title, detail, glyph, action = '') {
    return '<div class="empty-panel"><span class="tile-icon blank-icon">' + icon(glyph)
      + '</span><h3>' + html(title) + '</h3><p>' + html(detail) + '</p>' + action + '</div>';
  }

  function progress(spent, available, tone) {
    const over = spent > 0 && spent > available;
    const percentage = available > 0 ? Math.min(100, Math.round(100 * spent / available)) : (spent > 0 ? 100 : 0);
    return '<span class="progress' + (over ? ' over' : '') + '" aria-hidden="true"><i style="width:'
      + percentage + '%; --tone:' + tones[tone] + '"></i></span>';
  }

  function cards(entries, full = false) {
    return '<div class="card-grid' + (full ? ' full-cards' : '') + '">' + entries.map(item => {
      const total = stats.totals.get(item.id);
      const childCount = stats.children.get(item.id).length;
      return '<a class="envelope-card" href="#koperty/' + html(item.id) + '"><span class="card-top">'
        + tile(item.symbol, item.tone) + icon('chevron-right') + '</span><span><span class="card-title">'
        + html(item.name) + '</span>' + (childCount ? '<span class="card-meta">'
        + countLabel(childCount, ['podkoperta', 'podkoperty', 'podkopert']) + '</span>' : '')
        + '</span><span><span class="card-balance' + (total.remaining < 0 ? ' negative' : '') + '">'
        + coin(total.remaining) + ' <small>zostało</small></span><span class="card-spent">'
        + coin(total.spent) + ' z ' + coin(total.available) + ' wykorzystano</span></span>'
        + progress(total.spent, total.available, item.tone) + '</a>';
    }).join('') + '</div>';
  }

  function spendingPanel() {
    const total = stats.overall.spent;
    let start = 0;
    const segments = stats.spending.map(item => {
      const end = start + 100 * item.amount / total;
      const segment = tones[item.tone] + ' ' + start.toFixed(5) + '% ' + end.toFixed(5) + '%';
      start = end;
      return segment;
    });
    const chart = segments.length > 1 ? ' style="--chart:conic-gradient(' + segments.join(',') + ')"'
      : segments.length ? ' style="--chart:' + tones[stats.spending[0].tone] + '"' : '';
    return '<div class="panel chart-panel"><div class="chart-center"><span class="donut"' + chart
      + ' aria-hidden="true"></span><span class="chart-total">' + coin(total) + '<small>Łączne wydatki</small></span></div>'
      + (total > 0 ? '<ul class="chart-legend">' + stats.spending.map(item => '<li><span class="dot" style="--tone:'
        + tones[item.tone] + '"></span><span>' + html(item.name) + '</span><strong>' + coin(item.amount) + '</strong></li>').join('')
        + '</ul>' : '<p class="panel-note chart-empty">Tutaj pojawi się rozbicie wydatków po dodaniu pierwszego wpisu.</p>')
      + '</div>';
  }

  function metric(label, amount, glyph, style) {
    return '<div class="metric ' + style + '"><span class="metric-icon">' + icon(glyph)
      + '</span><div><span class="metric-label">' + label + '</span><strong class="metric-value">'
      + coin(amount) + '</strong></div></div>';
  }

  function dashboard() {
    const { overall } = stats;
    const envelopeBalance = money(overall.envelopeBalance).replace(/\s*zł$/, '');
    const overviewCards = stats.roots.slice(0, 4);
    return pageHeader('Twój budżet', {
      actions: button('Raport PDF', 'pdf', 'file-down') + button('Dodaj operację', 'new-operation', 'plus', 'primary'),
    }) + '<section class="hero-grid" aria-label="Bilans budżetu"><div class="hero"><span class="hero-label">'
      + icon('wallet') + ' Bilans budżetu</span><strong class="hero-value">' + html(envelopeBalance)
      + '<small> zł</small></strong><div class="hero-footer"><span>Suma sald kopert</span><strong>Pula kopert: '
      + coin(overall.allocated) + '</strong></div></div><div class="metric-stack">'
      + metric('Wpływy', overall.income, 'arrow-down-left', 'income')
      + metric('Wydatki', overall.spent, 'arrow-up-right', 'expense')
      + '</div></section><div class="content-grid"><section>'
      + sectionHead('Koperty', stats.roots.length
        ? '<a href="#koperty" class="btn btn-text">Wszystkie koperty' + icon('chevron-right') + '</a>' : '', stats.roots.length)
      + (overviewCards.length ? cards(overviewCards) : blank('Zacznij od koperty',
        'Pogrupuj swoje środki i dodawaj podkoperty według potrzeb.', 'layers',
        '<div class="actions">' + button('Dodaj kopertę', 'new-envelope', 'plus', 'soft')
        + button('Wczytaj układ', 'import', 'upload', 'secondary') + '</div>'))
      + '</section><section>' + sectionHead('Wydatki według kopert') + spendingPanel() + '</section></div>'
      + (state.operations.length ? '<section class="section-spaced">'
        + sectionHead('Ostatnie operacje', '<a href="#operacje" class="btn btn-text">Wszystkie operacje' + icon('chevron-right') + '</a>')
        + operationLog(orderedOperations(state.operations).slice(0, 4)) + '</section>' : '');
  }

  function envelopes() {
    return pageHeader('Koperty', { actions: button('Dodaj kopertę', 'new-envelope', 'plus', 'primary') })
      + (stats.roots.length ? cards(stats.roots, true) : blank('Nie masz jeszcze kopert',
        'Utwórz kopertę główną. Otwórz ją, aby dodać podkopertę.', 'layers'));
  }

  function breadcrumb(item) {
    const chain = [];
    let parent = stats.entries.get(item.parentId);
    while (parent) {
      chain.unshift(parent);
      parent = stats.entries.get(parent.parentId);
    }
    return '<nav class="breadcrumbs" aria-label="Położenie koperty"><a href="#koperty">'
      + icon('arrow-left') + ' Koperty</a>'
      + chain.map(parent => icon('chevron-right') + '<a href="#koperty/' + html(parent.id) + '">'
        + html(parent.name) + '</a>').join('') + '</nav>';
  }

  function envelopeDetail(item) {
    const total = stats.totals.get(item.id);
    const children = stats.children.get(item.id);
    const branch = new Set([item.id]);
    for (const candidate of stats.order) {
      if (branch.has(candidate.parentId)) branch.add(candidate.id);
    }
    const operations = orderedOperations(state.operations.filter(row => branch.has(row.envelopeId) || branch.has(row.toId)));
    const extra = [];
    if (total.income) extra.push('Wpływy do koperty: ' + coin(total.income));
    if (total.moved) extra.push('Przesunięcia netto: ' + coin(total.moved));
    if (item.manualSpent) extra.push('Kwota wydana wpisana ręcznie w tej kopercie: ' + coin(item.manualSpent));
    return pageHeader(item.name, {
      prefix: breadcrumb(item),
      actions: button('Edytuj', 'edit-envelope', 'pencil', 'secondary', item.id)
        + button('Dodaj operację', 'new-operation', 'plus', 'primary', item.id),
    }) + '<div class="panel detail-panel"><div class="detail-metrics"><div><span>Dostępne</span><strong>'
      + coin(total.available) + '</strong></div><div><span>Wydano</span><strong>' + coin(total.spent)
      + '</strong></div><div><span>Pozostało</span><strong class="' + (total.remaining < 0 ? 'negative' : '') + '">'
      + coin(total.remaining) + '</strong></div></div><div class="detail-progress">'
      + '<div class="detail-progress-label"><span>Przypisana kwota</span><strong>' + coin(total.budget)
      + '</strong></div>' + progress(total.spent, total.available, item.tone)
      + (extra.length ? '<p class="panel-note">' + extra.join(' · ') + '</p>' : '')
      + '</div></div><section class="section-spaced">' + sectionHead('Podkoperty',
        button('Dodaj podkopertę', 'new-envelope', 'plus', 'soft', item.id), children.length)
      + (children.length ? cards(children, true) : blank('Brak podkopert', 'Dodaj podkopertę, aby rozbić ten budżet.', 'folder'))
      + '</section><section class="section-spaced">' + sectionHead('Operacje w kopercie')
      + (operations.length ? operationLog(operations) : blank('Brak operacji w kopercie', 'Dodane wpływy i wydatki pojawią się tutaj.', 'list'))
      + '</section>';
  }

  function operationLog(operations) {
    return '<div class="panel log">' + operations.map(row => {
      const place = stats.entries.get(row.envelopeId)?.name ?? 'Poza kopertami';
      const destination = stats.entries.get(row.toId)?.name;
      const description = destination ? place + ' → ' + destination : place;
      const expense = row.kind === 'expense';
      const income = row.kind === 'income';
      const glyph = expense ? 'arrow-up-right' : income ? 'arrow-down-left' : 'arrow-left-right';
      const amount = (expense ? '−' : income ? '+' : '') + coin(row.amount);
      return '<div class="log-row">' + tile(glyph, expense ? 'peach' : income ? 'moss' : 'sky')
        + '<div><span class="log-title">' + html(row.note || kinds[row.kind]) + '</span><span class="log-meta">'
        + html(description) + ' · ' + html(dayLabel(row.date)) + '</span></div><span class="log-amount '
        + (expense ? 'negative' : income ? 'positive' : '') + '">' + amount + '</span>'
        + button('', 'edit-operation', 'pencil', 'text btn-icon', row.id, 'aria-label="Edytuj operację"') + '</div>';
    }).join('') + '</div>';
  }

  function operationPage() {
    const options = [['all', 'Wszystkie operacje'], ['income', 'Wpływy'], ['expense', 'Wydatki'], ['transfer', 'Przesunięcia']];
    const rows = orderedOperations(state.operations.filter(row => operationFilter === 'all' || row.kind === operationFilter));
    return pageHeader('Operacje', { actions: button('Dodaj operację', 'new-operation', 'plus', 'primary') })
      + (state.operations.length ? '<div class="section-head"><label>Typ operacji <select id="operation-filter">'
        + options.map(([value, name]) => option(value, name, operationFilter)).join('') + '</select></label></div>' : '')
      + (rows.length ? operationLog(rows) : blank('Brak wpisów', 'Dodaj wpływ, wydatek lub przesunięcie między kopertami.', 'list'));
  }

  function setting(title, detail, glyph, actions) {
    return '<section class="panel settings-card"><span class="tile-icon">' + icon(glyph)
      + '</span><h2>' + html(title) + '</h2><p class="panel-note">' + html(detail)
      + '</p><div class="actions">' + actions + '</div></section>';
  }

  function settings() {
    return pageHeader('Ustawienia') + '<div class="settings-grid">'
      + setting('Nowy miesiąc', 'Zeruje kwoty i operacje. Zachowuje koperty, podkoperty i ich wygląd.', 'calendar-days',
        button('Rozpocznij nowy miesiąc', 'month', 'calendar-days', 'soft'))
      + setting('Kopia danych', 'Zapisz stan budżetu do pliku JSON. Kopię możesz wczytać także na innym urządzeniu.', 'archive',
        button('Pobierz kopię', 'backup', 'download') + button('Importuj plik', 'import', 'upload'))
      + setting('Raport budżetu', 'Pobierz bilans, koperty, statystyki wydatków i operacje w jednym pliku PDF.', 'file-down',
        button('Pobierz PDF', 'pdf', 'file-down'))
      + setting('Ikona na telefonie', location.protocol === 'file:'
        ? 'Po publikacji otwórz stronę na telefonie. W Safari wybierz „Udostępnij” i „Do ekranu początkowego”. W Chrome użyj menu i opcji dodania do ekranu głównego.'
        : 'W Safari wybierz „Udostępnij” i „Do ekranu początkowego”. W Chrome użyj menu i opcji instalacji lub dodania do ekranu głównego.',
      'smartphone', installPrompt ? button('Zainstaluj aplikację', 'install', 'smartphone', 'soft') : '')
      + '</div>';
  }

  function render(moveFocus = false) {
    stats = summary(state);
    envelopePaths = paths(stats);
    const [page, itemId] = location.hash.slice(1).split('/');
    const route = ['koperty', 'operacje', 'ustawienia'].includes(page) ? page : 'pulpit';
    const item = route === 'koperty' ? stats.entries.get(itemId) : null;
    const pages = { pulpit: dashboard, koperty: envelopes, operacje: operationPage, ustawienia: settings };
    view.innerHTML = item ? envelopeDetail(item) : pages[route]();
    for (const link of document.querySelectorAll('#nav a')) {
      if (link.hash === '#' + route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (moveFocus) {
      document.querySelector('#content').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function modal(title, content, submitLabel, onSubmit, options = {}) {
    dialogBody.innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + html(title) + '</h2>'
      + button('', 'close', 'x', 'text btn-icon', '', 'aria-label="Zamknij"')
      + '</div><form class="dialog-form">' + content + '<div class="form-error" role="alert" hidden></div>'
      + '<div class="dialog-actions">' + (options.leading || '') + button('Anuluj', 'close', '', 'secondary')
      + '<button class="btn btn-' + (options.danger ? 'danger' : 'primary') + '" type="submit">'
      + html(submitLabel) + '</button></div></form>';
    const form = dialogBody.querySelector('form');
    form.addEventListener('submit', event => {
      event.preventDefault();
      const errorBox = form.querySelector('.form-error');
      errorBox.hidden = true;
      try {
        onSubmit(new FormData(form));
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    });
    if (!dialog.open) dialog.showModal();
    return form;
  }

  function option(value, label, selected) {
    return '<option value="' + html(value) + '"' + (value === selected ? ' selected' : '') + '>' + html(label) + '</option>';
  }

  function envelopeOptions(selected, blankLabel, excluded = new Set()) {
    return option('', blankLabel, selected || '') + stats.order.filter(item => !excluded.has(item.id))
      .map(item => option(item.id, envelopePaths.get(item.id), selected)).join('');
  }

  function editEnvelope(existing, parentId) {
    const excluded = new Set();
    if (existing) {
      excluded.add(existing.id);
      for (const item of stats.order) {
        if (excluded.has(item.parentId)) excluded.add(item.id);
      }
    }
    const initial = existing || { name: '', parentId, budget: 0, manualSpent: 0, tone: 'moss', symbol: 'wallet' };
    const parentOptions = envelopeOptions(initial.parentId, 'Koperta główna', excluded);
    const valueInputs = '<div class="form-grid"><label>Przypisana kwota (zł)<input inputmode="decimal" name="budget" placeholder="0,00" value="'
      + formattedAmount(initial.budget) + '"></label><label>Wydano ręcznie (zł)<input inputmode="decimal" name="spent" placeholder="0,00" value="'
      + formattedAmount(initial.manualSpent) + '"></label></div><p class="field-note">Wydatki już dodane jako operacje sumują się automatycznie.</p>';
    modal(existing ? 'Edytuj kopertę' : parentId ? 'Nowa podkoperta' : 'Nowa koperta',
      '<label>Nazwa<input name="name" maxlength="80" required autofocus value="' + html(initial.name) + '"></label>'
      + '<label>Koperta nadrzędna<select name="parent">' + parentOptions + '</select></label>' + valueInputs
      + '<div class="form-grid"><label>Kolor<select name="tone">'
      + Object.entries(colors).map(([key, title]) => option(key, title, initial.tone)).join('') + '</select></label>'
      + '<label>Ikona<select name="symbol">'
      + Object.entries(symbols).map(([key, title]) => option(key, title, initial.symbol)).join('') + '</select></label></div>',
    'Zapisz kopertę', data => {
      const name = data.get('name').trim();
      if (!name) throw new Error('Wpisz nazwę koperty.');
      const item = {
        id: existing?.id ?? id(), name, parentId: data.get('parent') || null,
        budget: cents(data.get('budget')), manualSpent: cents(data.get('spent')),
        tone: data.get('tone'), symbol: data.get('symbol'),
      };
      update(draft => {
        if (existing) draft.envelopes[draft.envelopes.findIndex(entry => entry.id === existing.id)] = item;
        else draft.envelopes.push(item);
      }, 'Zapisano kopertę.');
    }, {
      leading: existing ? button('Usuń kopertę', 'delete-envelope', '', 'text push', existing.id) : '',
    });
  }

  function confirmEnvelopeRemoval(envelopeId) {
    const envelope = stats.entries.get(envelopeId);
    if (!envelope) throw new Error('Nie znaleziono tej koperty.');

    const details = ['Usuniesz kopertę „' + envelope.name + '”.'];
    if (stats.children.get(envelopeId).length) {
      details.push(envelope.parentId
        ? 'Jej podkoperty przejdą poziom wyżej.'
        : 'Jej podkoperty staną się kopertami głównymi.');
    }
    if (envelope.budget) details.push('Przypisana kwota zniknie z puli kopert.');
    if (envelope.manualSpent) details.push('Ręcznie wpisana kwota wydatków zostanie usunięta.');
    if (state.operations.some(row => row.kind !== 'transfer' && row.envelopeId === envelopeId)) {
      details.push('Zapisane wpływy i wydatki trafią do „Poza kopertami”.');
    }
    if (state.operations.some(row => row.kind === 'transfer' && (row.envelopeId === envelopeId || row.toId === envelopeId))) {
      details.push('Przesunięcia powiązane z tą kopertą zostaną cofnięte.');
    }

    confirm('Usunąć kopertę?', details.join(' '), 'Usuń kopertę', () => {
      update(draft => removeEnvelope(draft, envelopeId), 'Usunięto kopertę.');
      location.replace(envelope.parentId ? '#koperty/' + envelope.parentId : '#koperty');
    });
  }

  function editOperation(existing, envelopeId) {
    const today = localDate();
    const initial = existing || {
      kind: 'expense', amount: 0, envelopeId, toId: null, note: '',
      date: today.startsWith(state.month) ? today : state.month + '-01',
    };
    const form = modal(existing ? 'Edytuj operację' : 'Nowa operacja',
      '<label>Typ<select name="kind">' + Object.entries(kinds).map(([key, title]) => option(key, title, initial.kind)).join('')
      + '</select></label><div class="form-grid operation-fields"><label>Kwota (zł)<input required inputmode="decimal" name="amount" placeholder="0,00" value="'
      + formattedAmount(initial.amount) + '"></label><label>Dzień<input type="date" name="date" required value="'
      + html(initial.date) + '"></label></div><label><span id="from-label">Koperta</span><select name="envelope">'
      + envelopeOptions(initial.envelopeId, 'Poza kopertami') + '</select></label>'
      + '<label id="destination">Do koperty<select name="target">' + envelopeOptions(initial.toId, 'Wybierz kopertę') + '</select></label>'
      + '<label>Opis (opcjonalny)<input name="note" maxlength="160" value="' + html(initial.note) + '"></label>',
    'Zapisz operację', data => {
      const amount = cents(data.get('amount'));
      if (amount <= 0) throw new Error('Wpisz kwotę większą od zera.');
      const kind = data.get('kind');
      const source = data.get('envelope') || null;
      const target = kind === 'transfer' ? data.get('target') || null : null;
      if (kind === 'transfer') {
        if (!source || !target || source === target) throw new Error('Wybierz dwie różne koperty.');
        let available = stats.totals.get(source).ownRemaining;
        if (existing?.kind === 'transfer') {
          if (existing.envelopeId === source) available += existing.amount;
          if (existing.toId === source) available -= existing.amount;
        }
        if (amount > available) throw new Error('W kopercie źródłowej brakuje środków. Przesunięcie korzysta z jej własnych pieniędzy.');
      }
      const row = {
        id: existing?.id ?? id(), kind, amount, envelopeId: source, toId: target,
        date: data.get('date'), note: data.get('note').trim(),
      };
      update(draft => {
        if (existing) draft.operations[draft.operations.findIndex(entry => entry.id === existing.id)] = row;
        else draft.operations.push(row);
        if (operationFilter !== 'all') operationFilter = kind;
      }, 'Zapisano operację.');
    }, {
      leading: existing ? button('Usuń operację', 'delete-operation', '', 'text push', existing.id) : '',
    });
    function updateType() {
      const transfer = form.elements.kind.value === 'transfer';
      form.querySelector('#destination').hidden = !transfer;
      form.querySelector('#from-label').textContent = transfer ? 'Z koperty' : 'Koperta';
      form.elements.envelope.options[0].text = transfer ? 'Wybierz kopertę' : 'Poza kopertami';
    }
    form.elements.kind.addEventListener('change', updateType);
    updateType();
  }

  function confirm(title, detail, label, onConfirm, leading = '') {
    modal(title, '<p class="panel-note">' + html(detail) + '</p>', label, onConfirm, { danger: true, leading });
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function exportPdf() {
    download(window.budgetPdf(state, stats), 'moj-budzet-raport-' + state.month + '.pdf');
    notify('Przygotowano raport PDF.');
  }

  function exportBackup() {
    const content = JSON.stringify(state, null, 2);
    download(new Blob([content], { type: 'application/json' }), 'moj-budzet-kopia-' + state.month + '.json');
    notify('Przygotowano kopię danych.');
  }

  const handlers = {
    close: () => dialog.close(),
    pdf: exportPdf,
    backup: exportBackup,
    import: () => importFile.click(),
    'new-envelope': parent => editEnvelope(null, parent || null),
    'edit-envelope': value => editEnvelope(stats.entries.get(value)),
    'delete-envelope': confirmEnvelopeRemoval,
    'new-operation': envelope => editOperation(null, envelope || null),
    'edit-operation': value => editOperation(state.operations.find(row => row.id === value)),
    'delete-operation': value => confirm('Usunąć operację?',
      'Bilans i salda kopert przeliczą się po usunięciu wpisu.', 'Usuń operację',
      () => update(draft => { draft.operations = draft.operations.filter(row => row.id !== value); }, 'Usunięto operację.')),
    month: () => {
      const month = nextMonth(state.month);
      confirm('Rozpocząć nowy miesiąc?', 'Nowy budżet dla okresu „' + monthLabel(month)
        + '” wyzeruje bieżące kwoty i operacje. Układ kopert zostanie zachowany.', 'Rozpocznij miesiąc',
      () => update(draft => {
        draft.month = month;
        draft.operations = [];
        for (const item of draft.envelopes) {
          item.budget = 0;
          item.manualSpent = 0;
        }
      }, 'Nowy miesiąc jest gotowy.'), button('Pobierz kopię', 'backup', 'download', 'text push'));
    },
    install: async () => {
      if (!installPrompt) return;
      await installPrompt.prompt();
      installPrompt = null;
      render();
    },
  };

  document.addEventListener('click', async event => {
    const action = event.target.closest('button[data-action]');
    if (!action) return;
    try {
      await handlers[action.dataset.action]?.(action.dataset.value);
    } catch (error) {
      notify(error.message || 'Nie udało się wykonać tej czynności.');
    }
  });

  view.addEventListener('change', event => {
    if (event.target.id !== 'operation-filter') return;
    operationFilter = event.target.value;
    render();
    document.querySelector('#operation-filter')?.focus();
  });

  importFile.addEventListener('change', async () => {
    const [file] = importFile.files;
    importFile.value = '';
    if (!file) return;
    try {
      if (file.size > 4_000_000) throw new Error('Plik jest za duży. Wybierz kopię mniejszą niż 4 MB.');
      let input;
      try {
        input = JSON.parse(await file.text());
      } catch {
        throw new Error('Wybierz plik JSON z układem kopert lub kopią aplikacji Mój Budżet.');
      }
      const imported = normalize(input);
      if (input.type === 'structure' && state.envelopes.length) {
        throw new Error('Układ kopert można wczytać, gdy nie masz jeszcze żadnych kopert.');
      }
      const apply = () => {
        if (input.type === 'structure') {
          if (state.envelopes.length) throw new Error('W budżecie są już koperty.');
          update(draft => { draft.envelopes = imported.envelopes; }, 'Wczytano układ kopert.');
        } else {
          save(imported);
          if (dialog.open) dialog.close();
          operationFilter = 'all';
          render();
          notify('Wczytano kopię budżetu.');
        }
      };
      if (input.type !== 'structure' && (state.envelopes.length || state.operations.length)) {
        confirm('Przywrócić kopię budżetu?', 'Dane z pliku zastąpią obecne koperty, kwoty i operacje na tym urządzeniu.',
          'Przywróć kopię', apply, button('Pobierz obecną kopię', 'backup', 'download', 'text push'));
      } else {
        apply();
      }
    } catch (error) {
      notify(error.message);
    }
  });

  window.addEventListener('hashchange', () => render(location.hash !== '#content'));
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    if (dialog.open) dialog.close();
    load();
    render();
    notify('Zaktualizowano budżet z drugiej karty.');
  });

  if (location.protocol !== 'file:') {
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = 'manifest.webmanifest';
    document.head.append(manifest);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      installPrompt = event;
      if (location.hash === '#ustawienia') render();
    });
  }

  load();
  render();
})();

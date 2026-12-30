(() => {
  'use strict';

  const format = 'moj-budzet';
  const storageKey = 'moj-budzet.web.v1:' + location.pathname.replace(/index\.html$/, '');
  const money = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
  const calendarMonth = new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' });
  const day = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' });
  const tones = {
    moss: '#8aa668', sky: '#79a7b2', peach: '#d79170',
    plum: '#a393bf', sand: '#c4aa64', stone: '#8c9993',
  };
  const symbols = {
    wallet: 'Portfel', house: 'Dom', 'shopping-bag': 'Zakupy', car: 'Transport',
    heart: 'Zdrowie', coffee: 'Kawa', archive: 'Archiwum', 'circle-dollar-sign': 'Pieniądze',
  };
  const kinds = { income: 'Wpływ', expense: 'Wydatek', transfer: 'Przesunięcie' };
  const maxAmount = 99999999999;

  function localDate(date = new Date()) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(value => String(value).padStart(2, '0')).join('-');
  }

  function nextMonth(activeMonth) {
    const current = localDate().slice(0, 7);
    if (current > activeMonth) return current;
    const date = new Date(activeMonth + '-01T12:00:00');
    date.setMonth(date.getMonth() + 1);
    return localDate(date).slice(0, 7);
  }

  function empty(month = localDate().slice(0, 7)) {
    return { format, version: 1, month, envelopes: [], operations: [] };
  }

  function cents(input) {
    const value = input.trim().replace(/\s/g, '').replace(',', '.');
    if (!value) return 0;
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) {
      throw new Error('Wpisz kwotę w złotych, z maksymalnie dwoma miejscami po przecinku.');
    }
    const [whole, fraction = ''] = value.split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  }

  function id() {
    return [...crypto.getRandomValues(new Uint8Array(12))]
      .map(value => value.toString(16).padStart(2, '0')).join('');
  }

  function graph(envelopes) {
    const entries = new Map(envelopes.map(envelope => [envelope.id, envelope]));
    const children = new Map([[null, []], ...envelopes.map(envelope => [envelope.id, []])]);
    for (const envelope of envelopes) children.get(envelope.parentId).push(envelope);
    const order = [];
    const stack = [...children.get(null)].reverse();
    while (stack.length) {
      const current = stack.pop();
      order.push(current);
      const descendants = children.get(current.id);
      for (let index = descendants.length - 1; index >= 0; index--) stack.push(descendants[index]);
    }
    return { entries, children, order, roots: children.get(null) };
  }

  function normalize(value) {
    const invalid = 'Ten plik nie jest poprawną kopią aplikacji Mój Budżet.';
    if (!value || value.format !== format || value.version !== 1 || !Array.isArray(value.envelopes)) {
      throw new Error(invalid);
    }
    const structure = value.type === 'structure';
    const result = empty();
    if (!structure) {
      if (typeof value.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.month) || !Array.isArray(value.operations)) {
        throw new Error(invalid);
      }
      result.month = value.month;
    }

    const validMoney = value => Number.isSafeInteger(value) && value >= 0 && value <= maxAmount;
    const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(value);
    const envelopeIds = new Set();
    for (const envelope of value.envelopes) {
      if (!envelope || !validId(envelope.id) || envelopeIds.has(envelope.id)
        || typeof envelope.name !== 'string' || !envelope.name.trim() || envelope.name.length > 80
        || (envelope.parentId !== null && !validId(envelope.parentId))
        || (!structure && (!validMoney(envelope.budget) || !validMoney(envelope.manualSpent)))) {
        throw new Error(invalid);
      }
      envelopeIds.add(envelope.id);
      result.envelopes.push({
        id: envelope.id, name: envelope.name.trim(), parentId: envelope.parentId,
        tone: Object.hasOwn(tones, envelope.tone) ? envelope.tone : 'moss',
        symbol: Object.hasOwn(symbols, envelope.symbol) ? envelope.symbol : 'wallet',
        budget: structure ? 0 : envelope.budget, manualSpent: structure ? 0 : envelope.manualSpent,
      });
    }
    if (result.envelopes.some(envelope => envelope.parentId !== null && !envelopeIds.has(envelope.parentId))
      || graph(result.envelopes).order.length !== result.envelopes.length) {
      throw new Error('W kopii są koperty z brakującą lub zapętloną hierarchią.');
    }
    if (structure) return result;

    const operationIds = new Set();
    for (const row of value.operations) {
      if (!row || !validId(row.id) || operationIds.has(row.id) || !Object.hasOwn(kinds, row.kind)
        || !validMoney(row.amount) || row.amount === 0 || typeof row.note !== 'string' || row.note.length > 160
        || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date))
        || new Date(row.date).toISOString().slice(0, 10) !== row.date
        || (row.envelopeId !== null && !envelopeIds.has(row.envelopeId))) {
        throw new Error(invalid);
      }
      if (row.kind === 'transfer' && (!envelopeIds.has(row.envelopeId)
        || !envelopeIds.has(row.toId) || row.envelopeId === row.toId)) {
        throw new Error(invalid);
      }
      operationIds.add(row.id);
      result.operations.push({
        id: row.id, kind: row.kind, amount: row.amount, note: row.note.trim(), date: row.date,
        envelopeId: row.envelopeId, toId: row.kind === 'transfer' ? row.toId : null,
      });
    }
    return result;
  }

  function removeEnvelope(state, envelopeId) {
    const envelope = state.envelopes.find(item => item.id === envelopeId);
    if (!envelope) throw new Error('Nie znaleziono tej koperty.');

    state.envelopes = state.envelopes.filter(item => item.id !== envelopeId);
    for (const item of state.envelopes) {
      if (item.parentId === envelopeId) item.parentId = envelope.parentId;
    }

    state.operations = state.operations.filter(row =>
      row.kind !== 'transfer' || (row.envelopeId !== envelopeId && row.toId !== envelopeId));
    for (const row of state.operations) {
      if (row.envelopeId === envelopeId) row.envelopeId = null;
    }
  }

  function summary(state) {
    const tree = graph(state.envelopes);
    const totals = new Map();
    const overall = { budget: 0, income: 0, spent: 0, balance: 0, allocated: 0, envelopeBalance: 0 };
    let unassignedSpent = 0;

    for (const envelope of state.envelopes) {
      totals.set(envelope.id, {
        budget: envelope.budget, income: 0, spent: envelope.manualSpent, moved: 0,
        remaining: 0, ownRemaining: 0,
      });
      overall.budget += envelope.budget;
      overall.spent += envelope.manualSpent;
    }
    for (const row of state.operations) {
      const envelope = totals.get(row.envelopeId);
      if (row.kind === 'transfer') {
        envelope.moved -= row.amount;
        totals.get(row.toId).moved += row.amount;
      } else if (row.kind === 'income') {
        overall.income += row.amount;
        if (envelope) envelope.income += row.amount;
      } else {
        overall.spent += row.amount;
        if (envelope) envelope.spent += row.amount;
        else unassignedSpent += row.amount;
      }
    }
    overall.balance = overall.income - overall.spent;
    for (const total of totals.values()) {
      total.ownRemaining = total.budget + total.income + total.moved - total.spent;
    }
    for (const envelope of [...tree.order].reverse()) {
      const total = totals.get(envelope.id);
      total.available = total.budget + total.income + total.moved;
      total.remaining = total.available - total.spent;
      const parent = totals.get(envelope.parentId);
      if (!parent) {
        overall.allocated += total.available;
        overall.envelopeBalance += total.remaining;
        continue;
      }
      for (const field of ['budget', 'income', 'spent', 'moved']) parent[field] += total[field];
    }
    const spending = tree.roots.map(envelope => ({
      id: envelope.id, name: envelope.name, tone: envelope.tone, amount: totals.get(envelope.id).spent,
    }));
    spending.push({ id: null, name: 'Poza kopertami', tone: 'stone', amount: unassignedSpent });
    return { ...tree, totals, overall, spending: spending.filter(item => item.amount > 0).sort((a, b) => b.amount - a.amount) };
  }

  function paths(tree) {
    const result = new Map();
    for (const item of tree.order) {
      const parent = result.get(item.parentId);
      result.set(item.id, parent ? parent + ' › ' + item.name : item.name);
    }
    return result;
  }

  function orderedOperations(operations) {
    return [...operations].reverse().sort((a, b) => b.date.localeCompare(a.date));
  }

  window.Budget = {
    storageKey, empty, normalize, removeEnvelope, summary, paths, orderedOperations, id, localDate, nextMonth, cents,
    tones, symbols, kinds, money: value => money.format(value / 100),
    monthLabel: value => calendarMonth.format(new Date(value + '-01T12:00:00')),
    dayLabel: value => day.format(new Date(value + 'T12:00:00')),
  };
})();

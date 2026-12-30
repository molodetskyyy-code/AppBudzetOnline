(() => {
  'use strict';

  const { money, monthLabel, dayLabel, kinds, orderedOperations } = window.Budget;
  const font = window.BudgetPdfFont;
  const encode = new TextEncoder();
  const width = 595;
  const height = 842;
  const margin = 44;
  const colors = {
    dark: '.11 .21 .16', white: '1 1 1', muted: '.29 .38 .32',
    line: '.87 .91 .86', light: '.95 .97 .93', accent: '.86 .95 .65',
  };
  const cidHex = value => value.toString(16).padStart(4, '0');

  function codes(text) {
    return [...text.normalize('NFC').replace(/\s/gu, ' ')].map(char => {
      const code = char.codePointAt(0);
      return Object.hasOwn(font.glyphs, code) ? code : 63;
    });
  }

  function measure(text, size) {
    return codes(text).reduce((sum, code) => sum + font.glyphs[code][1], 0) * size / 1000;
  }

  function wrap(text, limit, size) {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
      const combined = line ? line + ' ' + word : word;
      if (measure(combined, size) <= limit) {
        line = combined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (measure(line + char, size) > limit) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line || lines.length === 0) lines.push(line);
    return lines;
  }

  function makePdf(documentPages, used) {
    const objects = [null];
    const add = (...parts) => objects.push(parts) - 1;
    const stream = (bytes, options = '') => add(
      '<< /Length ' + bytes.length + ' ' + options + ' >>\nstream\n', bytes, '\nendstream',
    );

    add('<< /Type /Catalog /Pages 2 0 R >>');
    const pageTree = add('');
    const fontBytes = Uint8Array.from(atob(font.data), char => char.charCodeAt(0));
    const fontFile = stream(fontBytes, '/Length1 ' + fontBytes.length);
    const descriptor = add('<< /Type /FontDescriptor /FontName /Manrope-Regular /Flags 32'
      + ' /FontBBox [' + font.bbox.join(' ') + '] /ItalicAngle 0 /Ascent ' + font.ascent
      + ' /Descent ' + font.descent + ' /CapHeight ' + font.capHeight
      + ' /StemV 70 /FontFile2 ' + fontFile + ' 0 R >>');
    const usedCodes = [...used].sort((a, b) => a - b);
    const map = new Uint8Array((usedCodes.at(-1) + 1) * 2);
    const view = new DataView(map.buffer);
    const widths = [];
    const unicode = [];
    for (const code of usedCodes) {
      const [glyph, glyphWidth] = font.glyphs[code];
      view.setUint16(code * 2, glyph);
      widths.push(code + ' [' + glyphWidth + ']');
      const hex = '<' + cidHex(code) + '>';
      unicode.push(hex + ' ' + hex);
    }
    const glyphMap = stream(map);
    const cmap = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
      '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange'];
    for (let index = 0; index < unicode.length; index += 100) {
      const group = unicode.slice(index, index + 100);
      cmap.push(group.length + ' beginbfchar', ...group, 'endbfchar');
    }
    cmap.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
    const toUnicode = stream(encode.encode(cmap.join('\n')));
    const descendant = add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Manrope-Regular'
      + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>'
      + ' /FontDescriptor ' + descriptor + ' 0 R /W [' + widths.join(' ') + ']'
      + ' /CIDToGIDMap ' + glyphMap + ' 0 R >>');
    const typeFont = add('<< /Type /Font /Subtype /Type0 /BaseFont /Manrope-Regular /Encoding /Identity-H'
      + ' /DescendantFonts [' + descendant + ' 0 R] /ToUnicode ' + toUnicode + ' 0 R >>');

    const pageIds = documentPages.map(commands => {
      const content = stream(encode.encode(commands.join('\n')));
      return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + ']'
        + ' /Resources << /Font << /F1 ' + typeFont + ' 0 R >> >> /Contents ' + content + ' 0 R >>');
    });
    objects[pageTree] = ['<< /Type /Pages /Count ' + pageIds.length
      + ' /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] >>'];
    const chunks = [encode.encode('%PDF-1.7\n'), Uint8Array.of(37, 226, 227, 207, 211, 10)];
    let offset = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const offsets = ['0000000000 65535 f \n'];
    for (let index = 1; index < objects.length; index++) {
      offsets.push(String(offset).padStart(10, '0') + ' 00000 n \n');
      for (const part of [index + ' 0 obj\n', ...objects[index], '\nendobj\n']) {
        const bytes = typeof part === 'string' ? encode.encode(part) : part;
        chunks.push(bytes);
        offset += bytes.length;
      }
    }
    chunks.push(encode.encode('xref\n0 ' + objects.length + '\n' + offsets.join('')
      + 'trailer\n<< /Size ' + objects.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n'));
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function report(state, stats) {
    const used = new Set();
    const pages = [];
    const date = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium' }).format(new Date());
    const month = monthLabel(state.month);
    let commands;
    let y;

    function text(value, x, top, size = 10, color = colors.dark) {
      const encoded = codes(value).map(code => {
        used.add(code);
        return cidHex(code);
      }).join('');
      commands.push(color + ' rg BT /F1 ' + size + ' Tf 1 0 0 1 ' + x + ' '
        + (height - top) + ' Tm <' + encoded + '> Tj ET');
    }

    function rightText(value, right, top, size = 10, color = colors.dark) {
      text(value, right - measure(value, size), top, size, color);
    }

    function rect(x, top, w, h, color) {
      commands.push(color + ' rg ' + x + ' ' + (height - top - h) + ' ' + w + ' ' + h + ' re f');
    }

    function page(first = false) {
      commands = [];
      pages.push(commands);
      rect(0, 0, width, 5, colors.dark);
      text('Mój Budżet', margin, 37, 12);
      rightText('Wygenerowano ' + date, width - margin, 37, 9, colors.muted);
      text(first ? 'Raport budżetu' : 'Raport budżetu · ' + month, margin, first ? 76 : 67, first ? 29 : 17);
      y = first ? 101 : 87;
      if (first) {
        text(month, margin, y, 13, colors.muted);
        y += 14;
        rect(margin, y, width - 2 * margin, 83, colors.dark);
        text('Bilans kopert', margin + 16, y + 24, 11, colors.accent);
        text(money(stats.overall.envelopeBalance), margin + 16, y + 58, 24, colors.white);
        text('Wpływy', 287, y + 25, 10, colors.accent);
        text(money(stats.overall.income), 287, y + 51, 15, colors.white);
        text('Wydatki', 425, y + 25, 10, colors.accent);
        text(money(stats.overall.spent), 425, y + 51, 15, colors.white);
        y += 99;
        text('Pula kopert: ' + money(stats.overall.allocated), margin, y, 10, colors.muted);
        rightText('Wpływy minus wydatki: ' + money(stats.overall.balance), width - margin, y, 10, colors.muted);
        y += 21;
      }
    }

    function table(title, header, rows) {
      function heading(continued) {
        text(title + (continued ? ' · cd.' : ''), margin, y + 15, 16);
        y += 25;
        rect(margin, y, width - 2 * margin, 24, colors.light);
        text(header[0], margin + 8, y + 16, 9);
        header.slice(1).forEach(([label, right]) => rightText(label, right, y + 16, 9));
        y += 24;
      }

      if (y + 90 > 785) page();
      heading(false);
      if (rows.length === 0) {
        text('Brak wpisów.', margin + 8, y + 20, 10, colors.muted);
        y += 28;
      }
      for (const row of rows) {
        const indent = Math.min(row.depth ?? 0, 7) * 9;
        const lines = wrap(row.name, row.nameWidth - indent, 10);
        const rowHeight = 10 + lines.length * 13 + (row.detail ? 12 : 0);
        if (y + rowHeight > 785) {
          page();
          heading(true);
        }
        lines.forEach((line, index) => text(line, margin + 8 + indent, y + 15 + index * 13));
        if (row.detail) text(row.detail, margin + 8 + indent, y + 14 + lines.length * 13, 8, colors.muted);
        row.values.forEach((value, index) => rightText(value, header[index + 1][1], y + 15, 9));
        y += rowHeight;
        rect(margin, y, width - 2 * margin, .55, colors.line);
      }
      y += 15;
    }

    page(true);
    const depths = new Map([[null, -1]]);
    table('Koperty', ['Nazwa', ['Dostępne', 354], ['Wydano', 448], ['Pozostało', 544]],
      stats.order.map(item => {
        const depth = depths.get(item.parentId) + 1;
        depths.set(item.id, depth);
        const total = stats.totals.get(item.id);
        return { name: item.name, depth, nameWidth: 207, values: [
          money(total.available), money(total.spent), money(total.remaining),
        ] };
      }));
    table('Wydatki według kopert', ['Koperta główna', ['Kwota', 544]],
      stats.spending.map(item => ({ name: item.name, nameWidth: 345, values: [money(item.amount)] })));
    table('Operacje', ['Tytuł i koperta', ['Dzień', 447], ['Kwota', 544]],
      orderedOperations(state.operations).map(item => {
        const envelope = stats.entries.get(item.envelopeId)?.name ?? 'Poza kopertami';
        const destination = stats.entries.get(item.toId)?.name;
        const detail = kinds[item.kind] + ' · ' + envelope + (destination ? ' → ' + destination : '');
        const label = item.note ? item.note + ' · ' + detail : detail;
        const sign = item.kind === 'income' ? '+' : (item.kind === 'expense' ? '-' : '');
        return { name: label, nameWidth: 325, values: [dayLabel(item.date), sign + money(item.amount)] };
      }));
    pages.forEach((commandsOnPage, index) => {
      commands = commandsOnPage;
      rect(margin, 803, width - 2 * margin, .65, colors.line);
      text('Mój Budżet · ' + month, margin, 822, 9, colors.muted);
      rightText((index + 1) + ' / ' + pages.length, width - margin, 822, 9, colors.muted);
    });
    return makePdf(pages, used);
  }

  window.budgetPdf = report;
})();

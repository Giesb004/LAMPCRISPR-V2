// Presentatie van bestaande DOM-elementen. De worker en exportfuncties blijven in de app.
const workspace = (() => {
  const mobile = matchMedia('(max-width: 900px)');
  const create = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  };

  function disclosure(title, cls) {
    const details = create('details', cls);
    details.append(create('summary', '', title));
    return details;
  }

  function compactHeader(card, index, tabs, alerts) {
    const header = card.querySelector('header');
    const stats = header.querySelector('.stats');
    for (const field of [...stats.children]) {
      if (field.querySelector('.buiten')) alerts.append(field);
    }
    for (const fact of document.querySelectorAll('#facts > span:nth-child(n+3)')) {
      stats.append(fact.cloneNode(true));
    }
    const nav = create('div', 'result-nav');
    const toggle = create('button', 'set-toggle', 'Setdetails');
    header.id = 'set-details-' + index;
    header.hidden = true;
    toggle.setAttribute('aria-controls', header.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      header.hidden = !header.hidden;
      toggle.setAttribute('aria-expanded', String(!header.hidden));
    };
    nav.append(tabs, toggle);
    header.before(nav);
  }

  function compactCandidates(section) {
    for (const row of section.querySelectorAll('.cr-row')) {
      // Houd de waarschuwing zichtbaar en zet alleen de herhaalde uitleg bij Details.
      const conflict = row.querySelector('[data-overlap]');
      const note = row.querySelector('.cr-note:not(.conflict)');
      if (note && conflict && ['LF', 'LB'].some(name =>
        note.textContent === 'overlapt de ' + name + '-primer; die moet je weglaten' &&
        conflict.textContent.includes('primer ' + name + ' '))) {
        note.classList.add('duplicate-conflict');
        row.querySelector('.cr-detail').prepend(note);
      }
      const header = row.querySelector('.cr-head');
      const [, strand, , gc] = header.children;
      const properties = create('div', 'cr-properties');
      properties.append(strand, gc);
      row.querySelector('.cr-detail').prepend(properties);
    }
  }

  function copyIcon(button, label) {
    button.classList.add('copy-icon');
    button.setAttribute('aria-label', label);
    button.title = label;
    const status = create('span', 'sr');
    status.setAttribute('role', 'status');
    button.after(status);
    const original = button.textContent;
    new MutationObserver(() => {
      const feedback = button.textContent === original ? '' : button.textContent;
      status.textContent = feedback;
      button.title = feedback || label;
      button.classList.toggle('copied', feedback === 'gekopieerd');
      button.classList.toggle('failed', feedback === 'selecteer zelf');
    }).observe(button, { childList: true });
  }

  function oligoRow(item, copy) {
    const head = item.querySelector(':scope > .olig-head');
    if (!head) return;
    const name = head.querySelector('.nm');
    const sequence = item.querySelector('.olig-seq');
    if (item.classList.contains('none')) return;
    const details = disclosure('', 'oligo-details');
    const summary = details.querySelector('summary');
    summary.append(name, sequence);
    const parts = item.querySelector('.olig-parts');
    details.append(head);
    if (parts) details.append(parts);
    item.prepend(details);
    // De bestaande crRNA-knop kopieert de gekozen spacer met het eventuele scaffold.
    const actions = item.querySelector('.btnrow');
    const button = actions ? actions.querySelector('button') : create('button', 'copy-sequence', 'Kopieer');
    if (!actions) button.onclick = () => copy(sequence.textContent, button);
    item.append(button);
    if (actions) actions.remove();
    const label = actions ? button.textContent.slice(5) : name.textContent;
    const loop = name.querySelector('.loop-label');
    copyIcon(button, label + (loop ? ' ' + loop.textContent : '') + ' kopiëren');
    for (const flag of details.querySelectorAll('.rel .tmv')) {
      const warning = flag.cloneNode(true);
      warning.classList.add('tm-warning');
      summary.append(warning);
    }
  }

  function prepare(card, index, redraw, copy) {
    const body = card.querySelector('.set-body');
    const [overview, cr, orders] = body.children;
    compactCandidates(cr);
    const quality = disclosure('Kwaliteitscontrole gehele set', 'quality');
    const tabs = create('div', 'tabs');
    const alerts = create('div', 'alerts');
    const selected = create('div', 'selected-notes');
    selected.setAttribute('aria-live', 'polite');
    const columns = cr.querySelector('.loop-columns');
    const overlap = disclosure('Overlap met LF en LB', 'loop-overlap');
    overlap.hidden = true;
    if (columns) {
      // Dezelfde samenvatting blijft bij elke tab zichtbaar en wordt door syncKeuze bijgewerkt.
      alerts.append(cr.querySelector('.cr-summary'), overlap);
      overlap.append(create('div', 'cr-note conflict',
        'Laat bij LoopF primer LF weg en bij LoopB primer LB. De tabel toont alle primergegevens.'));
    }
    alerts.append(selected);
    for (const note of orders.querySelectorAll(':scope > .conflict')) alerts.append(note);
    const checks = [...orders.querySelectorAll(':scope > .duplex')];
    if (checks.length) orders.querySelector('.oligos').after(quality);
    // Verplaats de oorspronkelijke meldingen met hun infoknop, zonder dubbele ID's.
    function showChecks() {
      for (const check of checks) {
        const pinned = check.querySelector('.let') && (orders.hidden || !quality.open);
        (pinned ? alerts : quality).append(check);
      }
    }
    quality.ontoggle = showChecks;
    for (const item of orders.querySelectorAll('.oligo')) oligoRow(item, copy);
    for (const btn of cr.querySelectorAll('.cr-detail button')) {
      if (btn.textContent.startsWith('copy ')) {
        btn.textContent = btn.textContent.slice(5);
        copyIcon(btn, btn.textContent + ' kopiëren');
      }
    }
    const panels = [overview, cr, orders];
    compactHeader(card, index, tabs, alerts);
    body.prepend(alerts);
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Set ' + (index + 1));
    function warnings() {
      selected.replaceChildren();
      if (columns) {
        // Bundel alleen de twee bestaande, overeenkomende overlapmeldingen.
        const selectedRow = '.cr-row:has(.cr-select[aria-pressed=true])';
        const paired = Boolean(
          columns.querySelector('.loopF ' + selectedRow + ' [data-overlap="LF"]') &&
          columns.querySelector('.loopB ' + selectedRow + ' [data-overlap="LB"]')
        );
        overlap.hidden = !paired;
        for (const note of columns.querySelectorAll('.loopF [data-overlap="LF"], .loopB [data-overlap="LB"]')) {
          note.hidden = paired;
          const repeat = note.closest('.cr-row').querySelector('.duplicate-conflict');
          if (repeat) repeat.hidden = paired;
        }
      }
      // Alleen identieke meldingen samenvoegen, met behoud van bron en tooltip.
      const messages = new Map();
      for (const note of cr.querySelectorAll('.cr-row:has([aria-pressed=true]) .cr-note, [aria-pressed=true] .cr-let, :scope > .cr-note')) {
        if (note.hidden || note.classList.contains('duplicate-conflict')) continue;
        const loop = note.closest('.loop-group')?.querySelector('h3');
        const key = loop ? note.outerHTML : note;
        if (!messages.has(key)) messages.set(key, { line: note.cloneNode(true), loops: new Set() });
        if (loop) messages.get(key).loops.add(loop.textContent);
      }
      for (const { line, loops } of messages.values()) {
        if (loops.size) line.prepend([...loops].join(' en ') + ' · ');
        if (line.title) {
          line.tabIndex = 0;
          line.setAttribute('aria-label', line.textContent + ' — ' + line.title);
        }
        selected.append(line);
      }
    }
    cr.addEventListener('click', event => {
      if (!event.target.closest('.cr-select')) return;
      // syncKeuze heeft de crRNA-regel opnieuw gevuld.
      for (const row of orders.querySelectorAll('.oligo:has(> .olig-head)')) oligoRow(row, copy);
      warnings();
    });
    warnings();
    function show(n) {
      panels.forEach((panel, i) => {
        panel.hidden = i !== n;
        tabs.children[i].tabIndex = i === n ? 0 : -1;
        tabs.children[i].setAttribute('aria-selected', i === n);
      });
      selected.hidden = n === 1;
      showChecks();
      if (!n && !card.hidden) redraw(index);
    }
    ['Overzicht', 'crRNA', "Oligo's"].forEach((label, i) => {
      const tab = create('button', '', label);
      const panel = panels[i];
      panel.id = 'panel-' + index + '-' + i;
      tab.id = 'tab-' + index + '-' + i;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panel.tabIndex = 0;
      tab.onclick = () => show(i);
      tab.onkeydown = event => {
        const count = panels.length;
        const next = {ArrowLeft: (i+count-1)%count, ArrowRight: (i+1)%count, Home: 0, End: count-1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        tabs.children[next].focus();
        show(next);
      };
      tabs.append(tab);
    });
    show(0);
    return () => { if (!overview.hidden) redraw(index); };
  }

  function results(box, redraw, copy) {
    workspaceLayout.showResults();
    const cards = [...box.querySelectorAll('.set')];
    const strip = create('div', 'choices');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Primersets');
    box.prepend(strip);
    const refresh = cards.map((card, index) => {
      const button = create('button', 'choice');
      button.append(create('strong', '', card.querySelector('h2').textContent));
      const [score, region] = card.querySelectorAll('.stats b');
      button.append(create('span', '', 'LAMP-score ' + score.textContent),
        create('span', '', 'F3–B3 ' + region.textContent));
      button.setAttribute('aria-pressed', index === 0);
      button.onclick = () => {
        cards.forEach((other, i) => {
          other.hidden = index !== i;
          strip.children[i].setAttribute('aria-pressed', index === i);
        });
        refresh[index]();
        button.scrollIntoView({block:'nearest', inline:'nearest'});
      };
      strip.append(button);
      return prepare(card, index, redraw, copy);
    });
    if (mobile.matches) window.scrollTo(0, 0);
  }
  return {results};
})();

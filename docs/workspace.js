// Presentatie van bestaande DOM-elementen. De worker en exportfuncties blijven in de app.
const workspace = (() => {
  const byId = id => document.getElementById(id);
  const mobile = matchMedia('(max-width: 900px)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const theme = byId('theme');
  const manual = byId('manual');
  const form = byId('form');
  const toggle = byId('toggle');
  const library = byId('library');
  const footer = library.querySelector('footer');

  function layout(expanded) {
    form.hidden = !expanded;
    toggle.setAttribute('aria-expanded', expanded);
    toggle.title = expanded ? 'Instellingen inklappen' : 'Instellingen uitklappen';
    document.querySelector('.cols').classList.toggle('wide', !expanded);
    window.dispatchEvent(new Event('resize'));
  }
  toggle.onclick = () => {
    layout(form.hidden);
    if (!form.hidden && mobile.matches) form.scrollIntoView({block:'nearest'});
  };
  function setTheme() {
    document.documentElement.dataset.theme = theme.value === 'auto'
      ? (dark.matches ? 'dark' : 'light') : theme.value;
    try { localStorage.setItem('lampcrispr.v2.theme', theme.value); } catch {}
  }
  try { theme.value = localStorage.getItem('lampcrispr.v2.theme') || 'auto'; } catch {}
  theme.onchange = setTheme;
  dark.addEventListener('change', setTheme);
  setTheme();

  byId('docs').onclick = () => {
    manual.append(footer);
    manual.showModal();
  };
  manual.onclose = () => library.append(footer);
  form.addEventListener('invalid', () => {
    layout(true);
    byId('adv').open = true;
  }, true);
  // Toon ook fouten als het formulier op een smal scherm de resultaten wegduwt.
  new MutationObserver(() => {
    if (mobile.matches && byId('notes').querySelector('.bad')) byId('notes').scrollIntoView();
  }).observe(byId('notes'), {childList:true});
  const create = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  };

  function table(headings) {
    const grid = create('table', 'grid');
    const row = grid.createTHead().insertRow();
    headings.forEach(label => {
      const th = create('th', '', label);
      th.scope = 'col';
      row.append(th);
    });
    grid.createTBody();
    return grid;
  }

  // Behoud de volledige oligo-elementen, inclusief hun ID en kopieerknoppen.
  function tables(section, quality) {
    const list = section.querySelector('.oligos');
    const orders = table(['Oligo', 'Sequentie en eigenschappen']);
    const metrics = table(['Primer', 'Positie', 'Streng', 'Lengte', 'Tm', 'GC', '3′ΔG']);
    list.before(orders);
    quality.append(metrics);
    for (const item of [...list.children]) {
      const row = orders.tBodies[0].insertRow();
      const name = item.querySelector('.nm');
      row.insertCell().append(name.cloneNode(true));
      row.insertCell().append(item);
      for (const tm of item.querySelectorAll('.tmv')) {
        const tr = metrics.tBodies[0].insertRow();
        const fields = [...tm.parentElement.children];
        if (!fields[0].matches('.pnm')) tr.insertCell().append(name.cloneNode(true));
        fields.forEach(field => tr.insertCell().append(field.cloneNode(true)));
        if (tm.parentElement.matches('.rel')) tr.className = 'rel';
      }
    }
    list.remove();
  }

  function prepare(card, index, redraw) {
    const body = card.querySelector('.set-body');
    const [overview, cr, orders] = body.children;
    const quality = create('div', 'section quality');
    const tabs = create('div', 'tabs');
    const alerts = create('div', 'alerts');
    const selected = create('div', 'selected-notes');
    selected.setAttribute('aria-live', 'polite');
    alerts.append(selected);
    for (const item of orders.querySelectorAll(':scope > .duplex, :scope > .conflict')) {
      (item.matches('.conflict') || item.querySelector('.let') ? alerts : quality).append(item);
    }
    tables(orders, quality);
    const panels = [overview, cr, orders, quality];
    body.prepend(tabs, alerts);
    body.append(quality);
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Set ' + (index + 1));
    function warnings() {
      selected.replaceChildren();
      for (const note of cr.querySelectorAll('[aria-pressed=true] .cr-note, [aria-pressed=true] .cr-let, :scope > .cr-note')) {
        const line = note.cloneNode(true);
        if (line.title) {
          line.tabIndex = 0;
          line.setAttribute('aria-label', line.textContent + ' — ' + line.title);
        }
        selected.append(line);
      }
    }
    cr.addEventListener('click', warnings);
    warnings();
    function show(n) {
      panels.forEach((panel, i) => {
        panel.hidden = i !== n;
        tabs.children[i].tabIndex = i === n ? 0 : -1;
        tabs.children[i].setAttribute('aria-selected', i === n);
      });
      selected.hidden = n === 1;
      if (!n && !card.hidden) redraw(index);
    }
    ['Overzicht', 'crRNA', "Oligo’s", 'Kwaliteitscontrole'].forEach((label, i) => {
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
        const next = {ArrowLeft: (i+3)%4, ArrowRight: (i+1)%4, Home: 0, End: 3}[event.key];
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

  function results(box, redraw) {
    if (mobile.matches) layout(false);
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
      return prepare(card, index, redraw);
    });
    if (mobile.matches) window.scrollTo(0, 0);
  }
  return {results};
})();

// Alleen de indeling en de documentatielade. Formulierwaarden beheert de app.
const workspaceLayout = (() => {
  const get = id => document.getElementById(id);
  const mobile = matchMedia('(max-width: 900px)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const form = get('form');
  const panel = get('settings');
  const divider = get('divider');
  const toggle = get('toggle');
  const density = get('density');
  const theme = get('theme');
  const prefix = 'lampcrispr.v2.';

  function read(key) {
    try { return localStorage.getItem(prefix + key); } catch { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(prefix + key, value); } catch { /* tijdelijk */ }
  }

  function paint() {
    root.dataset.theme = theme.value === 'auto' ? (dark.matches ? 'dark' : 'light') : theme.value;
    root.classList.toggle('compact', compactMode);
    density.setAttribute('aria-pressed', compactMode);
  }
  let compactMode = read('compact') === 'true';
  theme.value = read('theme') || 'auto';
  theme.onchange = () => { save('theme', theme.value); paint(); };
  dark.addEventListener('change', paint);
  density.onclick = () => {
    compactMode = !compactMode;
    save('compact', compactMode);
    paint();
  };
  paint();

  for (const section of form.querySelectorAll('.pad > details')) {
    const key = 'open.' + section.id;
    const saved = read(key);
    if (saved !== null) section.open = saved === 'true';
    section.ontoggle = () => save(key, section.open);
  }

  // Er is één formulier, ook bij het wisselen van schermformaat.
  let focusMode = read('focus') === 'true';
  function sync() {
    const small = mobile.matches;
    const expanded = small ? panel.open : !focusMode;
    form.hidden = !small && !expanded;
    divider.hidden = small || !expanded;
    divider.parentElement.classList.toggle('wide', divider.hidden);
    toggle.setAttribute('aria-expanded', expanded);
    toggle.title = small ? 'Instellingen openen' : expanded ? 'Instellingen inklappen' : 'Instellingen tonen';
    toggle.querySelector('span').textContent = small || !expanded ? 'Instellingen' : 'Focusmodus';
  }
  function position() {
    if (mobile.matches) panel.append(form);
    else {
      panel.close();
      divider.before(form);
    }
    sync();
  }
  function settings(open) {
    if (mobile.matches) {
      if (open && !panel.open) panel.showModal();
      if (!open) panel.close();
    } else {
      focusMode = !open;
      save('focus', focusMode);
    }
    sync();
  }
  panel.onclose = sync;
  get('dismiss').onclick = () => settings(false);
  toggle.onclick = () => settings(toggle.getAttribute('aria-expanded') !== 'true');
  get('start').onclick = () => {
    settings(true);
    get('section-target').open = true;
    get('seq').focus();
  };
  const example = get('example');
  const demo = get('btn-demo');
  example.onclick = () => demo.click();
  const run = get('btn-run');
  new MutationObserver(() => { example.disabled = run.disabled; })
    .observe(run, {attributes:true, attributeFilter:['disabled']});
  mobile.addEventListener('change', position);
  position();

  form.addEventListener('invalid', event => {
    settings(true);
    for (let group = event.target.closest('details'); group; group = group.parentElement.closest('details')) {
      group.open = true;
    }
  }, true);
  function showResults() {
    if (panel.open) settings(false);
  }
  new MutationObserver(() => {
    if (!mobile.matches || !get('notes').children.length) return;
    showResults();
    get('notes').scrollIntoView({block:'nearest'});
  }).observe(get('notes'), {childList:true});

  // De breedte blijft ook bij zoom en een smaller venster binnen de grenzen.
  const min = 324;
  let preferred = Number(read('width')) || 0;
  function size() {
    const max = Math.min(540, Math.floor(innerWidth * .42));
    const width = Math.min(max, Math.max(min, preferred || Math.min(390, Math.round(innerWidth / 4))));
    root.style.setProperty('--sidebar', width + 'px');
    divider.setAttribute('aria-valuemin', min);
    divider.setAttribute('aria-valuemax', max);
    divider.setAttribute('aria-valuenow', width);
  }
  function resize(value) {
    preferred = value;
    size();
    preferred = value ? Number(divider.getAttribute('aria-valuenow')) : 0;
  }
  divider.onpointerdown = event => {
    if (event.button === 0) divider.setPointerCapture(event.pointerId);
  };
  divider.onpointermove = event => {
    if (divider.hasPointerCapture(event.pointerId)) resize(event.clientX);
  };
  divider.onlostpointercapture = () => save('width', preferred);
  divider.ondblclick = () => { resize(0); save('width', 0); };
  divider.onkeydown = event => {
    const current = Number(divider.getAttribute('aria-valuenow'));
    const next = {ArrowLeft: current - 16, ArrowRight: current + 16, Home: min, End: 540};
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    resize(next[event.key]);
    save('width', preferred);
  };
  window.addEventListener('resize', size);
  size();
  // Alleen een andere breedte vraagt om nieuwe regelafbrekingen in de sequentieweergave.
  let lastWidth;
  new ResizeObserver(([entry]) => {
    if (lastWidth === entry.contentRect.width) return;
    lastWidth = entry.contentRect.width;
    window.dispatchEvent(new Event('resize'));
  }).observe(document.querySelector('main'));

  const manual = get('manual');
  const query = get('query');
  const topics = [...manual.querySelectorAll('details.cat')];
  const links = topics.map(topic => {
    const title = topic.querySelector('summary');
    const link = document.createElement('button');
    link.textContent = title.firstChild.textContent.trim();
    link.onclick = () => {
      topic.open = true;
      title.focus({preventScroll:true});
      title.scrollIntoView();
    };
    get('contents').append(link);
    return link;
  });
  function search() {
    const term = query.value.trim().toLocaleLowerCase('nl');
    let count = 0;
    topics.forEach((topic, index) => {
      const match = topic.textContent.toLocaleLowerCase('nl').includes(term);
      links[index].hidden = topic.hidden = !match;
      if (match) count++;
    });
    get('matches').textContent = count ? count + ' van ' + topics.length : 'Geen resultaten';
    manual.scrollTop = 0;
  }
  query.oninput = search;
  query.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    links.find(link => !link.hidden)?.click();
  };
  get('docs').onclick = () => {
    manual.showModal();
    query.value = '';
    search();
    query.focus();
  };
  return {showResults};
})();

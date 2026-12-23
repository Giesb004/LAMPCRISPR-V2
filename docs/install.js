// De installatie en offline opslag staan los van alle formulier- en resultaatgegevens.
(() => {
  const button = document.getElementById('install-app');
  const help = document.getElementById('install-help');
  const confirm = document.getElementById('install-now');
  const steps = document.getElementById('install-steps');
  const status = document.getElementById('offline-state');
  const standalone = matchMedia('(display-mode: standalone)');
  let installed = false;
  let deferred = null;
  let canInstall = typeof navigator.install === 'function';

  // De platformkeuze bepaalt uitsluitend de tekst van de handmatige instructies.
  function platform() {
    const ua = navigator.userAgent;
    if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/Edg\//.test(ua)) return 'edge';
    if (/Chrome\//.test(ua)) return 'chrome';
    if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return 'mac';
    return 'other';
  }
  steps.querySelector('[data-platform="' + platform() + '"]').hidden = false;

  function render() {
    button.hidden = installed || standalone.matches || navigator.standalone === true;
    if (button.hidden && help.open) help.close();
    confirm.hidden = !canInstall && !deferred;
    steps.hidden = !confirm.hidden;
  }
  function showHelp() {
    if (!button.hidden && !help.open) help.showModal();
  }
  function fromRepository() {
    if (location.hash !== '#installeren') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    showHelp();
  }
  function done() {
    installed = true;
    deferred = null;
    render();
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferred = event;
    render();
  });
  window.addEventListener('appinstalled', done);
  standalone.addEventListener('change', render);
  window.addEventListener('hashchange', fromRepository);

  async function install() {
    // De browser vraagt altijd zelf om bevestiging na een gebruikersklik.
    if (!deferred && !canInstall) return showHelp();
    const prompt = deferred;
    deferred = null;
    try {
      if (prompt) {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') done();
      } else {
        await navigator.install();
        done();
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        canInstall = false;
        showHelp();
      }
    } finally {
      render();
    }
  }
  button.addEventListener('click', install);
  confirm.addEventListener('click', install);
  render();
  fromRepository();

  async function prepareOffline() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      status.textContent = 'Deze browser ondersteunt hier alleen online gebruik.';
      return;
    }
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'});
      const worker = registration.installing;
      if (worker && !registration.active) {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' && !registration.active) {
            status.textContent = 'Offline opslaan mislukt. Open de pagina opnieuw met internet.';
          }
        });
      }
      await navigator.serviceWorker.ready;
      status.textContent = 'Ook offline beschikbaar op dit apparaat';
      status.classList.add('ready');
    } catch {
      status.textContent = 'Offline opslag is niet beschikbaar. Je kunt de tool online gebruiken.';
    }
  }
  prepareOffline();
})();

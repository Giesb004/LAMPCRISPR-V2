// Uitvoeren met node --test tests/*.test.cjs. Alleen de presentatielaag.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const read = file => readFileSync(join(__dirname, '../docs', file), 'utf8');
const page = read('index.html');
const js = page.split('<script>').find(s => s.includes('function viewOfForm')).split('</script>')[0];

test('Elke infoknop bij de instellingen verwijst naar één eigen tekst', () => {
  const form = page.split('id="form"')[1].split('</form>')[0];
  const buttons = form.match(/<button[^>]+data-info="[^"]+"[^>]*>/g);
  assert.ok(buttons.length >= 15);
  for (const button of buttons) {
    const id = button.match(/data-info="([^"]+)"/)[1];
    assert.ok(button.includes('aria-controls="' + id + '"'));
    assert.match(button, /aria-label="Uitleg/);
    assert.equal(form.split('id="' + id + '" hidden>').length, 2, id);
  }
  const top = form.split('id="section-results"')[1].split('</details>')[0];
  assert.match(top, /maximale aantal sets/);
  assert.doesNotMatch(top, /F1c|LF en LB/);
});

function help() {
  const nodes = {};
  const get = id => nodes[id] ??= { value: '', hidden: true };
  const doc = {
    getElementById: get,
    querySelector: () => get('place'),
    querySelectorAll: () => [get('export')],
    createElement: () => ({ get innerHTML() { return this.textContent.replaceAll('<', '&lt;'); } })
  };
  const ctx = { window: { LampCrispr: {} }, document: doc };
  const tail = 'window.help = {criteriaMessage, multipleRecords, updateScaffoldLen, showInputStatus, remember() {resultView = viewOfForm();}};})();';
  vm.runInNewContext(js.slice(0,js.indexOf("  $('enzyme').addEventListener")) + tail,ctx);
  return {...ctx.window.help, get};
}

test('Minder opties is een andere melding dan verruimde criteria', () => {
  const { criteriaMessage } = help();
  for (const n of [1,2]) {
    const line = criteriaMessage('niet meer dan ' + n + ' crRNA-plek' + (n === 1 ? '' : 'ken') + ' haalbaar per set, terwijl er 3 gevraagd waren');
    assert.match(line, /Gevraagd 3/);
    assert.ok(line.includes('haalbaar ' + n));
    assert.doesNotMatch(line, /verruimd/);
  }
  assert.match(criteriaMessage('eisen verruimd om iets te vinden: voorbeeld'), /automatisch verruimd/);
  assert.equal(criteriaMessage('Nieuwe melding'), 'Nieuwe melding');
});

test('Meerdere records worden herkend zonder de invoer te veranderen', () => {
  const { multipleRecords } = help();
  assert.equal(multipleRecords('regel 1\nregel 2'), false);
  assert.equal(multipleRecords('>een\nregel 1\nregel 2'), false);
  assert.equal(multipleRecords('>een\r\nregel\r\n  >twee\r\nregel'), true);
});

test('Wijzigingen markeren vorige uitkomsten en export tot herstel of herberekening', () => {
  const { get, remember, showInputStatus } = help();
  function check(stale) {
    showInputStatus();
    assert.equal(get('outdated').hidden,!stale);
    assert.equal(get('export').hidden,!stale);
  }
  check(false);
  remember();
  for (const key of ['top','seq','from','place','enzyme','spmax','scaffold','mg','tmloop','relax']) {
    get(key).value = 'aangepast';
    check(true);
    get(key).value = '';
    check(false);
  }
  get('top').value = '1';
  remember();
  check(false);
});

test('De lengtetoelichting benoemt het maximum en volgt gewijzigde velden', () => {
  const { get, updateScaffoldLen } = help();
  get('spmin').value = '15';
  get('spmax').value = '18';
  updateScaffoldLen();
  assert.match(get('scaffoldlen').textContent, /Alleen de spacer/);
  get('scaffold').value = 'AA';
  updateScaffoldLen();
  assert.match(get('scaffoldlen').textContent, /maximaal 20 nt/);
  get('spmax').value = '21';
  updateScaffoldLen();
  assert.match(get('scaffoldlen').textContent, /maximaal 23 nt/);
});

test('Documentatie is doorzoekbaar op koppen, inhoud en gewone notatie van symbolen', () => {
  const topics = [...page.matchAll(/<details class="cat">([\s\S]*?)<\/details>/g)]
    .map(m => ({textContent: m[1].replace(/<[^>]*>/g, ''), querySelector: () => ({focus(){},scrollIntoView(){}})}));
  assert.equal(topics.length,11);
  const elements = { manual:{querySelectorAll:()=>topics}, query:{}, docs:{}, matches:{} };
  const layout = read('layout.js');
  vm.runInNewContext(layout.slice(layout.indexOf("  const manual = get("),layout.indexOf("  return {showResults}")), {get:id=>elements[id]});
  for (const value of ['FASTA','PAM','JSON','GC','deltaG','ΔG','Mg2','Aantal sets','specificiteit','GenBank','.gbff','join()']) {
    elements.query.value = value;
    elements.query.oninput();
    const first = topics.find(t=>!t.hidden);
    assert.ok(first,value);
    elements.query.onkeydown({key:'Enter', preventDefault(){}});
    assert.ok(first.open);
  }
  elements.query.value = 'xyz-ongeldig';
  elements.query.oninput();
  assert.equal(elements.matches.textContent,'Geen resultaten');
});

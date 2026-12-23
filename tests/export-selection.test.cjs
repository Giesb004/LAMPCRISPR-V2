// Uitvoeren met node --test tests/export-selection.test.cjs
// Test de echte webexport op fictieve tekstwaarden, zonder de rekenengine of browser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

function app() {
  const page = readFileSync(join(__dirname, '../docs/index.html'), 'utf8');
  const js = page.split('<script>').find(block => block.includes('function jsonOf(')).split('</script>')[0];
  new vm.Script(js);
  const end = js.indexOf("  $('enzyme').addEventListener");
  assert.ok(end > 0);
  const ctx = { window: { LampCrispr: { setOligos: set => set.regions || [] } } };
  vm.runInNewContext(js.slice(0, end) +
    'window.exports = {state, initialSelection, tsv, jsonOf}; })();', ctx);
  const api = ctx.window.exports;
  api.state.crSt = { scaffold: 'prefix-' };
  return api;
}

function example(...regions) {
  const common = { seq: 'ref', length: 3, start: 0, end: 3, tm: 0, gc: 0 };
  return {
    amplicon: [0, 60], core: [26, 34], penalty: 0, fip: 'left', bip: 'right',
    f3: common, b3: common, lf: common, lb: common,
    crispr: regions.map((region, i) => ({
      region, spacer_rna: 'item-' + (i + 1), start: i, end: i + 1, strand: '+', gc: i
    }))
  };
}

function check(api, set, index, ids) {
  const table = api.tsv(set, index);
  const rows = table.split('\n').map(line => line.split('\t'));
  assert.deepEqual(rows[0], ['set', 'oligo', 'sequentie_5_3', '', '']);
  assert.ok(rows.every(row => row.length === 5));
  assert.ok(rows.slice(1).every(row => row[0] === String(index + 1)));
  const values = rows.filter(row => row[1].startsWith('crRNA')).map(row => row.slice(1,3));
  const expected = [];
  for (const id of ids) {
    const item = set.crispr[id - 1];
    const loop = item.region === 'loopF' ? 'LoopF' : 'LoopB';
    const suffix = ids.length > 1 ? '_' + loop + '_' + id : '';
    expected.push(['crRNA_spacer' + suffix, item.spacer_rna]);
    if (api.state.crSt.scaffold) expected.push(['crRNA_volledig' + suffix, 'prefix-' + item.spacer_rna]);
  }
  assert.deepEqual(values, expected);
  const data = JSON.parse(api.jsonOf(set, index));
  const meta = data.metadata.selection;
  const chosen = data.crispr.flatMap((x,i) => x.chosen ? [meta.jsonCandidateIds[i]] : []);
  assert.deepEqual(chosen, [...ids].sort((a,b) => a - b));
  for (const id of ids) {
    assert.equal(data.crispr[meta.jsonCandidateIds.indexOf(id)].spacer_rna, set.crispr[id-1].spacer_rna);
  }
  assert.equal(meta.mapAndTableCandidateId, ids.length === 1 ? ids[0] : null);
  if (ids.length > 1) assert.deepEqual(meta.mapAndTableCandidateIds, ids);
  return {table, data};
}

test('De vijf kolommen volgen het voorbeeld, inclusief lege cellen en zonder regioregels', () => {
  const api = app();
  const set = example('loopB', 'loopB', 'loopF');
  set.regions = [{...set.f3, name: 'F2', seq: 'detail', tm: 12, gc: 34}];
  for (const key of ['f3', 'b3', 'lf', 'lb']) set[key] = {...set[key], seq: key};
  api.state.selections = [api.initialSelection(set)];
  const {table, data} = check(api, set, 0, [3,1]);
  assert.equal(table, [
    'set\toligo\tsequentie_5_3\t\t',
    '1\tF3\tf3\t25nm\tSTD',
    '1\tB3\tb3\t25nm\tSTD',
    '1\tFIP\tleft\t25nm\tSTD',
    '1\tBIP\tright\t25nm\tSTD',
    '1\tLF\tlf\t25nm\tSTD',
    '1\tLB\tlb\t25nm\tSTD',
    '1\tcrRNA_spacer_LoopF_3\titem-3\t\t',
    '1\tcrRNA_volledig_LoopF_3\tprefix-item-3\t2nm\t',
    '1\tcrRNA_spacer_LoopB_1\titem-1\t\t',
    '1\tcrRNA_volledig_LoopB_1\tprefix-item-1\t2nm\t'
  ].join('\n'));
  assert.equal(data.regions[0].tm, 12);
  assert.equal(data.regions[0].gc, 34);
});

test('Ontbrekende loopprimers en ontbrekend scaffold geven geen extra rijen', () => {
  const api = app();
  api.state.crSt.scaffold = '';
  const set = example('core');
  api.state.selections = [api.initialSelection(set)];
  for (const key of ['lf','lb']) {
    const partial = {...set, [key]: null};
    const {table} = check(api, partial, 0, [1]);
    const rows = table.split('\n').slice(1).map(row => row.split('\t'));
    assert.deepEqual(rows.map(row => row[1]),
      ['F3', 'B3', 'FIP', 'BIP', key === 'lf' ? 'LB' : 'LF', 'crRNA_spacer']);
    assert.deepEqual(rows.at(-1).slice(3), ['', '']);
  }
});

for (const region of ['core', 'loopF', 'loopB', null]) {
  test('Enkelvoudige of lege selectie: ' + region, () => {
    const api = app();
    const set = region ? example(region, region) : example();
    api.state.selections = [api.initialSelection(set)];
    check(api, set, 0, region ? [1] : []);
    if (region) {
      api.state.selections[0].ids[region] = 2;
      check(api, set, 0, [2]);
    }
  });
}
test('Twee keuzes per set, stabiele volgorde bij wisselen en vervangen', () => {
  const api = app();
  const a = example('loopB', 'loopF', 'loopB', 'loopF');
  const b = example('loopF', 'loopB');
  api.state.selections = [a,b].map(api.initialSelection);
  const original = check(api, a, 0, [2,1]);
  const second = check(api, b, 1, [1,2]);
  api.state.selections[0].ids.loopF = 4;
  check(api, a, 0, [4,1]);
  api.state.selections[0].ids.loopB = 3;
  check(api, a, 0, [4,3]);
  assert.deepEqual(check(api, b, 1, [1,2]), second);
  api.state.selections[0].ids.loopB = 1;
  api.state.selections[0].ids.loopF = 2;
  assert.deepEqual(check(api, a, 0, [2,1]), original);
  api.state.crSt.scaffold = '';
  check(api, a, 0, [2,1]);
});
test('Geselecteerde records buiten de eerste tien behouden hun oorspronkelijke nummers', () => {
  const api = app();
  const set = example(...Array(11).fill('loopF'), 'loopB', 'loopF');
  api.state.selections = [api.initialSelection(set)];
  check(api, set, 0, [1,12]);
  api.state.selections[0].ids.loopF = 13;
  const { data } = check(api, set, 0, [13,12]);
  assert.deepEqual(data.metadata.selection.jsonCandidateIds, [1,2,3,4,5,6,7,8,9,10,12,13]);
});

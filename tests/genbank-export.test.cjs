// Uitvoeren met node --test tests/genbank-export.test.cjs
// Test de echte GenBank-export van de webpagina op fictieve waarden, zonder
// de rekenengine of een browser. Dezelfde opzet als export-selection.test.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const GB = require('../docs/genbank.js');

function app() {
  const page = readFileSync(join(__dirname, '../docs/index.html'), 'utf8');
  const js = page.split('<script>').find(block => block.includes('function jsonOf('))
    .split('</script>')[0];
  const end = js.indexOf("  $('enzyme').addEventListener");
  assert.ok(end > 0);
  const ctx = {
    GenBank: GB,
    window: { LampCrispr: { version: '0.0.0-test', setOligos: set => set.regions || [] } }
  };
  vm.runInNewContext(js.slice(0, end) +
    'window.exports = {state, initialSelection, gbExportText, gbFileName, gbPos}; })();', ctx);
  return ctx.window.exports;
}

// Een set met bekende, eenvoudige posities. Intern zijn die 0-based met een
// exclusief eind, net als in de engine.
function voorbeeldSet() {
  const o = (name, start, end, strand, seq) => ({
    name, start, end, strand, seq, length: end - start,
    tm: 60.5, gc: 50, dg3: -4, relaxed: false
  });
  return {
    penalty: 1.23,
    amplicon: [10, 210], core: [100, 130],
    fip: 'FIPSEQUENTIE', bip: 'BIPSEQUENTIE',
    f3: o('F3', 10, 30, '+', 'A'.repeat(20)),
    f2: o('F2', 35, 55, '+', 'C'.repeat(20)),
    f1: o('F1', 70, 92, '-', 'G'.repeat(22)),
    b1: o('B1', 138, 160, '+', 'T'.repeat(22)),
    b2: o('B2', 175, 195, '-', 'A'.repeat(20)),
    b3: o('B3', 196, 210, '-', 'C'.repeat(14)),
    lf: o('LF', 58, 76, '-', 'G'.repeat(18)),
    lb: o('LB', 162, 180, '+', 'T'.repeat(18)),
    regions: null,
    crispr: [{ strand: '+', start: 100, end: 123, pam: 'TTTA',
               protospacer: 'ACGT'.repeat(5) - 0 || 'ACGTACGTACGTACGTACGT',
               spacer_rna: 'ACGUACGUACGUACGUACGU', gc: 50, score: 1,
               region: 'core', conflict: '' }]
  };
}

function klaarzetten(api, opties = {}) {
  const set = voorbeeldSet();
  set.regions = [set.f3, set.f2, set.f1, set.b1, set.b2, set.b3, set.lf, set.lb];
  api.state.res = [set];
  api.state.selections = [api.initialSelection(set)];
  api.state.offset = opties.offset || 0;
  api.state.seq = 'N'.repeat(opties.seqLen || 300);
  api.state.name = opties.name || 'mijn_target';
  api.state.crSt = { scaffold: 'GUCUAGAGG', label: 'Cas12a' };
  api.state.full = opties.full || 'ACGT'.repeat(100);
  api.state.gb = opties.gb || null;
  return set;
}

// --------------------------------------------------------------- FASTA-invoer

test('zonder GenBank-invoer komt er een geldig bestand met de hele invoer', () => {
  const api = app();
  const vol = 'ACGTACGTAC'.repeat(40);              // 400 nt
  klaarzetten(api, { full: vol, seqLen: 300, offset: 20 });
  const tekst = api.gbExportText([0]);

  const { records, warnings } = GB.parse(tekst);
  assert.deepEqual(warnings, []);
  assert.equal(records.length, 1);
  assert.equal(records[0].seq, vol.toUpperCase(), 'de volledige invoer, niet alleen het analysegebied');
  assert.equal(records[0].length, 400);

  // Het analysegebied staat als eigen kenmerk, met de juiste verschuiving.
  const gebied = records[0].features.find(f => f.qualifiers.label === 'LAMPCRISPR_analysegebied');
  assert.deepEqual(gebied.location.segments, [[21, 320]]);
});

test('de bestandsnaam noemt het doelwit en de gekozen sets', () => {
  const api = app();
  klaarzetten(api, { name: 'mijn target/2' });
  assert.equal(api.gbFileName([0]), 'lampcrispr_mijn_target_2_set1.gb');
  assert.equal(api.gbFileName([0, 1]), 'lampcrispr_mijn_target_2_alle-sets.gb');
});

// --------------------------------------------------------------- coördinaten

test('interne posities worden 1-based recordcoördinaten', () => {
  const api = app();
  klaarzetten(api, { offset: 0 });
  assert.equal(api.gbPos(0), 1, 'positie 0 is base 1');
  assert.equal(api.gbPos(10), 11);

  api.state.offset = 600;
  assert.equal(api.gbPos(0), 601, 'het zoekbereik schuift mee');

  // En met een record waarvan maar een deel in het veld staat.
  api.state.gb = { regionStart: 5001, record: {}, selection: null, genes: [] };
  assert.equal(api.gbPos(0), 5601, 'beide verschuivingen tellen op');
});

test('de streng en de posities van elke primer kloppen met de sequentie', () => {
  const api = app();
  // Een echte sequentie, zodat we kunnen nalezen wat er op die posities staat.
  let s = 7;
  const rnd = () => { s = (s * 48271) % 2147483647; return s; };
  let vol = '';
  for (let i = 0; i < 400; i++) vol += 'ACGT'[rnd() % 4];
  const set = klaarzetten(api, { full: vol, seqLen: 300, offset: 20 });
  // De primersequenties afleiden uit de sequentie zelf.
  for (const o of set.regions) {
    const stuk = vol.slice(20 + o.start, 20 + o.end);
    o.seq = o.strand === '-' ? GB.revcomp(stuk) : stuk;
  }

  const rec = GB.parse(api.gbExportText([0])).records[0];
  let gecontroleerd = 0;
  for (const f of rec.features) {
    if (f.key !== 'primer_bind') continue;
    const naam = f.qualifiers.label.replace('set1_', '');
    const bron = set.regions.find(o => (o.name === 'F1' ? 'F1c' : o.name === 'B1' ? 'B1c' : o.name) === naam);
    assert.ok(bron, 'onbekend kenmerk ' + naam);
    const uit = GB.regionSequence(rec, f.location.segments, f.location.strand);
    assert.equal(uit.error, null);
    assert.equal(uit.seq, bron.seq, naam + ' staat niet op de opgegeven positie');
    assert.equal(f.location.strand, bron.strand, naam + ' heeft de verkeerde streng');
    gecontroleerd++;
  }
  assert.equal(gecontroleerd, 8, 'alle acht primers geannoteerd');
});

// --------------------------------------------------------------- GenBank-invoer

function recordSnapshot(seq) {
  return {
    fileName: 'bron.gb',
    regionStart: 1,
    selection: {
      label: 'malK', gene: 'malK', locusTag: 'b4035', product: 'transporter',
      strand: '-', segments: [[101, 200], [301, 400]],
      locationRaw: 'complement(join(101..200,301..400))', span: [101, 400]
    },
    record: {
      name: 'BRON', accession: 'BRON01', version: 'BRON01.3',
      definition: 'Bronrecord.', organism: 'Escherichia coli', source: 'E. coli',
      keywords: '.', topology: 'circular', molecule: 'DNA', division: 'BCT',
      date: '', length: seq.length, seq,
      features: [
        { key: 'source', locationRaw: '1..' + seq.length, qualifiers: {}, location: GB.parseLocation('1..' + seq.length) },
        { key: 'gene', locationRaw: 'complement(join(101..200,301..400))',
          qualifiers: { gene: 'malK', locus_tag: 'b4035' },
          location: GB.parseLocation('complement(join(101..200,301..400))') },
        { key: 'CDS', locationRaw: 'complement(join(101..200,301..400))',
          qualifiers: { gene: 'malK', translation: 'MKKLLL' },
          location: GB.parseLocation('complement(join(101..200,301..400))') },
        { key: 'misc_feature', locationRaw: 'J00194.1:1..50', qualifiers: {},
          location: GB.parseLocation('J00194.1:1..50') }
      ]
    },
    genes: []
  };
}

test('de oorspronkelijke annotaties en metagegevens blijven behouden', () => {
  const api = app();
  const seq = 'ACGTACGTAC'.repeat(60);             // 600 nt
  klaarzetten(api, { full: seq.slice(100, 400), seqLen: 300, offset: 0,
                     gb: recordSnapshot(seq) });
  api.state.gb.regionStart = 101;
  const tekst = api.gbExportText([0]);
  const { records, warnings } = GB.parse(tekst);
  assert.deepEqual(warnings, []);
  const r = records[0];

  assert.equal(r.seq, seq, 'het hele record, niet alleen de doorgerekende regio');
  assert.equal(r.accession, 'BRON01');
  assert.equal(r.version, 'BRON01.3');
  assert.equal(r.organism, 'Escherichia coli');
  assert.equal(r.topology, 'circular');
  assert.equal(r.definition, 'Bronrecord.');

  // Niet-aaneengesloten locaties en de streng blijven letterlijk staan.
  assert.ok(tekst.includes('complement(join(101..200,301..400))'));
  const gen = r.features.find(f => f.key === 'gene');
  assert.equal(gen.location.strand, '-');
  assert.equal(gen.location.segments.length, 2);
  assert.equal(gen.qualifiers.gene, 'malK');

  // De lange eiwitvertaling laten we weg; die zegt niets over het ontwerp.
  assert.ok(!tekst.includes('/translation='));
  // Een locatie die we niet eenduidig kunnen lezen schrijven we niet terug.
  assert.ok(!tekst.includes('J00194.1'));
  // En het bronbestand wordt genoemd.
  assert.ok(tekst.includes('Bron: bron.gb, record BRON01.3.'));
});

test('bij een GenBank-bron tellen de posities vanaf het record', () => {
  const api = app();
  const seq = 'ACGTACGTAC'.repeat(60);
  klaarzetten(api, { full: seq.slice(100, 400), seqLen: 300, offset: 0,
                     gb: recordSnapshot(seq) });
  api.state.gb.regionStart = 101;
  const r = GB.parse(api.gbExportText([0])).records[0];
  const f3 = r.features.find(f => f.qualifiers.label === 'set1_F3');
  // F3 begint intern op 10; met regionStart 101 is dat base 111.
  assert.deepEqual(f3.location.segments, [[111, 130]]);
  const gebied = r.features.find(f => f.qualifiers.label === 'LAMPCRISPR_analysegebied');
  assert.deepEqual(gebied.location.segments, [[101, 400]]);
});

// --------------------------------------------------------------- inhoud

test('amplicon, core, crRNA en de te bestellen oligo\u2019s staan erin', () => {
  const api = app();
  klaarzetten(api);
  const tekst = api.gbExportText([0]);
  const r = GB.parse(tekst).records[0];
  const labels = r.features.map(f => f.qualifiers.label).filter(Boolean);
  for (const naam of ['set1_amplicon_F3_B3', 'set1_core', 'set1_F3', 'set1_F1c',
                      'set1_B1c', 'set1_LF', 'set1_LB', 'set1_crRNA_1']) {
    assert.ok(labels.includes(naam), 'ontbreekt: ' + naam);
  }
  const cr = r.features.find(f => f.key === 'misc_binding');
  assert.equal(cr.qualifiers.bound_moiety, 'Cas12a');
  assert.match(cr.qualifiers.note, /PAM TTTA/);

  // FIP en BIP kunnen niet als kenmerk; ze staan voluit in het commentaar.
  assert.ok(tekst.includes('FIP FIPSEQUENTIE'));
  assert.ok(tekst.includes('BIP BIPSEQUENTIE'));
  assert.ok(tekst.includes('tegengestelde strengen'));
  // En de delen verwijzen naar de oligo waar ze bij horen.
  const f2 = r.features.find(f => f.qualifiers.label === 'set1_F2');
  assert.match(f2.qualifiers.note, /onderdeel van FIP/);
});

test('alle sets in één bestand krijgen elk hun eigen voorvoegsel', () => {
  const api = app();
  klaarzetten(api);
  api.state.res = [voorbeeldSet(), voorbeeldSet()];
  api.state.res.forEach(s => {
    s.regions = [s.f3, s.f2, s.f1, s.b1, s.b2, s.b3, s.lf, s.lb];
  });
  api.state.selections = api.state.res.map(api.initialSelection);
  const r = GB.parse(api.gbExportText([0, 1])).records[0];
  const labels = r.features.map(f => f.qualifiers.label).filter(Boolean);
  assert.ok(labels.includes('set1_F3'));
  assert.ok(labels.includes('set2_F3'));
  assert.equal(labels.filter(l => l === 'set1_F3').length, 1, 'geen dubbele kenmerken');
});

test('het bestand blijft binnen de regelbreedte die lezers verwachten', () => {
  const api = app();
  klaarzetten(api);
  for (const regel of api.gbExportText([0]).split('\n')) {
    assert.ok(regel.length <= 80, 'te lange regel: ' + regel);
  }
});

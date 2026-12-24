// Uitvoeren met node --test tests/genbank.test.cjs
// Test het lezen en schrijven van GenBank los van de browser en de rekenengine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const GB = require('../docs/genbank.js');

// ---------------------------------------------------------------- locaties

test('gewone bereiken, strengen en samengestelde locaties', () => {
  const g = loc => GB.parseLocation(loc);

  assert.deepEqual(g('340..565').segments, [[340, 565]]);
  assert.equal(g('340..565').strand, '+');

  assert.equal(g('complement(34..126)').strand, '-');
  assert.deepEqual(g('complement(34..126)').segments, [[34, 126]]);

  assert.deepEqual(g('join(12..78,134..202)').segments, [[12, 78], [134, 202]]);
  assert.equal(g('join(12..78,134..202)').strand, '+');

  // complement om een join heen: één streng, twee delen
  const buiten = g('complement(join(2691..4571,4918..5163))');
  assert.equal(buiten.strand, '-');
  assert.equal(buiten.segments.length, 2);

  // dezelfde locatie, andere schrijfwijze: complement om elk deel.
  // De streng komt van de delen, niet van de buitenste haakjes.
  const binnen = g('join(complement(4918..5163),complement(2691..4571))');
  assert.equal(binnen.strand, '-');
  assert.equal(binnen.segments.length, 2);

  assert.deepEqual(g('467').segments, [[467, 467]]);
  assert.equal(g('order(1..3,6..9)').order, true);

  assert.equal(g('<1..206').partial, true);
  assert.equal(g('1..>206').partial, true);
  assert.equal(g('340..565').partial, false);
});

test('locatievormen die de tool niet eenduidig kan lezen worden gemeld', () => {
  const gevallen = {
    'J00194.1:100..202': /ander record/,
    '102.110': /onzekere positie/,
    '12^13': /tussen twee basen/,
    'join(1..100,complement(200..300))': /beide strengen/,
    'rommel(1..2)': /onbekende locatie-operator/,
    '': /lege locatie/,
    '500..100': /onlogisch bereik/
  };
  for (const [tekst, patroon] of Object.entries(gevallen)) {
    const r = GB.parseLocation(tekst);
    assert.ok(r.unsupported, `${tekst} had gemeld moeten worden`);
    assert.match(r.unsupported, patroon, tekst);
    assert.deepEqual(r.segments, [], `${tekst} mag geen bereik opleveren`);
  }
});

test('locatie terugschrijven levert dezelfde tekst op', () => {
  for (const tekst of ['340..565', 'complement(34..126)', 'join(12..78,134..202)',
                       'complement(join(2691..4571,4918..5163))', '467']) {
    assert.equal(GB.locationToString(GB.parseLocation(tekst)), tekst);
  }
});

// ---------------------------------------------------------------- lezen

function bouw(opties = {}) {
  const seq = opties.seq || 'acgtacgtac'.repeat(10);     // 100 nt
  const regels = [
    `LOCUS       ${opties.naam || 'TEST01'}             ${seq.length} bp    DNA     ${opties.topologie || 'linear'}   BCT 24-DEC-2026`,
    'DEFINITION  Testrecord voor de eenheidstests.',
    'ACCESSION   TEST01',
    'VERSION     TEST01.2',
    'KEYWORDS    .',
    'SOURCE      Escherichia coli',
    '  ORGANISM  Escherichia coli',
    'FEATURES             Location/Qualifiers',
    `     source          1..${seq.length}`,
    '                     /organism="Escherichia coli"'
  ];
  for (const f of (opties.features || [])) {
    regels.push('     ' + f.key.padEnd(16) + f.loc);
    for (const [k, v] of Object.entries(f.quals || {})) {
      regels.push('                     /' + k + '="' + v + '"');
    }
  }
  regels.push('ORIGIN');
  for (let i = 0; i < seq.length; i += 60) {
    regels.push(String(i + 1).padStart(9) + ' ' +
      seq.slice(i, i + 60).match(/.{1,10}/g).join(' '));
  }
  regels.push('//');
  return regels.join('\n') + '\n';
}

test('kopvelden, lengte en sequentie worden gelezen', () => {
  const { records, warnings } = GB.parse(bouw());
  assert.equal(warnings.length, 0);
  assert.equal(records.length, 1);
  const r = records[0];
  assert.equal(r.name, 'TEST01');
  assert.equal(r.accession, 'TEST01');
  assert.equal(r.version, 'TEST01.2');
  assert.equal(r.organism, 'Escherichia coli');
  assert.equal(r.definition, 'Testrecord voor de eenheidstests.');
  assert.equal(r.topology, 'linear');
  assert.equal(r.length, 100);
  assert.equal(r.seq.length, 100);
  assert.equal(r.seq, 'ACGTACGTAC'.repeat(10));
});

test('een circulair record wordt als circulair herkend', () => {
  const r = GB.parse(bouw({ topologie: 'circular' })).records[0];
  assert.equal(r.topology, 'circular');
});

test('meerdere records in één bestand blijven gescheiden', () => {
  const tekst = bouw({ naam: 'EERSTE' }) + bouw({ naam: 'TWEEDE', seq: 'gg'.repeat(40) });
  const { records } = GB.parse(tekst);
  assert.equal(records.length, 2);
  assert.equal(records[0].name, 'EERSTE');
  assert.equal(records[0].seq.length, 100);
  assert.equal(records[1].name, 'TWEEDE');
  assert.equal(records[1].seq.length, 80);
});

test('een bestand zonder LOCUS wordt gemeld in plaats van geraden', () => {
  const { records, warnings } = GB.parse('>fasta_achtig\nACGTACGT\n');
  assert.equal(records.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Geen LOCUS-regel/);
});

test('een afwijkende lengte in LOCUS wordt gemeld', () => {
  const tekst = bouw().replace('100 bp', '999 bp');
  const { records, warnings } = GB.parse(tekst);
  assert.equal(records[0].length, 100);
  assert.match(warnings.join(' '), /LOCUS meldt 999/);
});

// ---------------------------------------------------------------- genen

test('gene en CDS van hetzelfde gen leveren één regel op', () => {
  const tekst = bouw({ features: [
    { key: 'gene', loc: '11..40', quals: { gene: 'malK', locus_tag: 'b4035' } },
    { key: 'CDS', loc: '11..40', quals: { gene: 'malK', locus_tag: 'b4035',
                                          product: 'maltosetransporter' } }
  ] });
  const genen = GB.genes(GB.parse(tekst).records[0]);
  assert.equal(genen.length, 1);
  assert.equal(genen[0].gene, 'malK');
  assert.equal(genen[0].locusTag, 'b4035');
  assert.equal(genen[0].product, 'maltosetransporter');
  assert.deepEqual(genen[0].sources, ['gene', 'CDS']);
  assert.deepEqual(genen[0].span, [11, 40]);
});

test('genen zonder locus_tag worden op naam samengevoegd, niet op volgorde', () => {
  const tekst = bouw({ features: [
    { key: 'gene', loc: '11..40', quals: { gene: 'aaa' } },
    { key: 'gene', loc: '51..80', quals: { gene: 'bbb' } },
    { key: 'CDS', loc: '11..40', quals: { gene: 'aaa' } }
  ] });
  const genen = GB.genes(GB.parse(tekst).records[0]);
  assert.equal(genen.length, 2);
  assert.deepEqual(genen.map(g => g.gene), ['aaa', 'bbb']);
});

test('een annotatie met een onleesbare locatie staat niet in de genlijst', () => {
  const tekst = bouw({ features: [
    { key: 'gene', loc: 'J00194.1:1..100', quals: { gene: 'elders' } },
    { key: 'gene', loc: '11..40', quals: { gene: 'hier' } }
  ] });
  const { records, warnings } = GB.parse(tekst);
  assert.equal(records[0].unsupportedCount, 1);
  assert.equal(records[0].unsupportedExamples[0].reason, 'verwijzing naar een ander record');
  assert.match(warnings.join(' '), /niet eenduidig kan lezen/);
  const genen = GB.genes(records[0]);
  assert.deepEqual(genen.map(g => g.gene), ['hier']);
});

test('het label noemt positie, streng en het aantal delen', () => {
  const tekst = bouw({ features: [
    { key: 'gene', loc: 'complement(join(11..20,31..40))', quals: { gene: 'gesplitst' } }
  ] });
  const g = GB.genes(GB.parse(tekst).records[0])[0];
  assert.equal(g.strand, '-');
  assert.deepEqual(g.span, [11, 40]);
  assert.match(g.label, /11–40/);
  assert.match(g.label, /streng −/);
  assert.match(g.label, /2 delen/);
});

// ---------------------------------------------------------------- regio's

test('een regio op de min-streng komt als omgekeerd complement terug', () => {
  const rec = GB.parse(bouw({ seq: 'aaaacccggt' + 'tt'.repeat(45) })).records[0];
  const voor = GB.regionSequence(rec, [[1, 10]], '+');
  assert.equal(voor.seq, 'AAAACCCGGT');
  const achter = GB.regionSequence(rec, [[1, 10]], '-');
  assert.equal(achter.seq, 'ACCGGGTTTT');
});

test('een bereik dat over het begin loopt mag alleen bij een circulair record', () => {
  const rond = GB.parse(bouw({ topologie: 'circular' })).records[0];
  const over = GB.regionSequence(rond, [[96, 4]], '+');
  assert.equal(over.error, null);
  assert.equal(over.seq.length, 9);            // 96..100 plus 1..4
  assert.equal(over.seq, 'CGTAC' + 'ACGT');      // 96..100 gevolgd door 1..4

  const recht = GB.parse(bouw()).records[0];
  const fout = GB.regionSequence(recht, [[96, 4]], '+');
  assert.match(fout.error, /niet circulair/);
});

// ---------------------------------------------------------------- schrijven

test('het geschreven bestand heeft de verplichte onderdelen en kolommen', () => {
  const seq = 'acgtacgtac'.repeat(13);          // 130 nt
  const tekst = GB.format({
    name: 'UITVOER', sequence: seq, organism: 'Escherichia coli',
    definition: 'Testuitvoer.', accession: 'TEST01', version: 'TEST01.2',
    comments: ['Regel een.', 'Regel twee.'],
    features: [
      { key: 'primer_bind', location: '11..30',
        qualifiers: [{ name: 'label', value: 'set1_F3' }] },
      { key: 'primer_bind', location: 'complement(101..120)',
        qualifiers: [{ name: 'label', value: 'set1_B3' }] },
      { key: 'misc_feature', location: 'join(11..30,101..120)',
        qualifiers: [{ name: 'label', value: 'niet_aaneengesloten' }] }
    ]
  });
  const regels = tekst.split('\n');

  // Vaste kolommen: naam op 13, lengte eindigend op 40, bp op 42, datum op 69.
  assert.equal(regels[0].slice(0, 5), 'LOCUS');
  assert.equal(regels[0].slice(12, 19), 'UITVOER');
  assert.equal(regels[0].slice(29, 40).trim(), '130');
  assert.equal(regels[0].slice(41, 43), 'bp');
  assert.equal(regels[0].slice(47, 54).trim(), 'DNA');
  assert.equal(regels[0].slice(54, 55), ' ', 'spatie op kolom 55');
  assert.equal(regels[0].slice(55, 63).trim(), 'linear');
  assert.equal(regels[0].slice(63, 64), ' ', 'spatie op kolom 64');
  assert.equal(regels[0].slice(64, 67), 'SYN');
  assert.equal(regels[0].slice(67, 68), ' ', 'spatie op kolom 68');
  assert.equal(regels[0].slice(70, 71), '-');
  assert.equal(regels[0].slice(74, 75), '-');
  assert.match(regels[0].slice(68), /^\d{2}-[A-Z]{3}-\d{4}$/);
  assert.ok(tekst.includes('\nDEFINITION  Testuitvoer.'));
  assert.ok(tekst.includes('\nACCESSION   TEST01'));
  assert.ok(tekst.includes('\nVERSION     TEST01.2'));
  assert.ok(tekst.includes('\n  ORGANISM  Escherichia coli'));
  assert.ok(tekst.includes('\nCOMMENT     Regel een.\n            Regel twee.'));
  assert.ok(tekst.includes('\nFEATURES             Location/Qualifiers'));
  assert.ok(tekst.includes('\nORIGIN\n'));
  assert.ok(tekst.endsWith('//\n'));

  // Kenmerken: sleutel op kolom 6, locatie op kolom 22, qualifiers op kolom 22.
  const kenmerk = regels.find(r => r.includes('primer_bind'));
  assert.equal(kenmerk.indexOf('primer_bind'), 5);
  assert.equal(kenmerk.indexOf('11..30'), 21);
  const qual = regels[regels.indexOf(kenmerk) + 1];
  assert.equal(qual.indexOf('/label='), 21);

  // Streng en samenstelling blijven staan zoals aangeleverd.
  assert.ok(tekst.includes('complement(101..120)'));
  assert.ok(tekst.includes('join(11..30,101..120)'));

  // Sequentieblokken: 60 basen per regel in groepen van tien, kleine letters.
  const origin = regels.indexOf('ORIGIN');
  assert.equal(regels[origin + 1], '        1 acgtacgtac acgtacgtac acgtacgtac acgtacgtac acgtacgtac acgtacgtac');
  assert.equal(regels[origin + 3].trim().split(' ')[0], '121');

  // Geen regel langer dan 80 tekens; daar rekenen lezers op.
  for (const r of regels) assert.ok(r.length <= 80, 'te lange regel: ' + r);
});

test('een lange qualifier wordt afgebroken en blijft binnen de marge', () => {
  const lang = 'LAMP-primer F3; ' + 'woord '.repeat(40) + 'einde';
  const tekst = GB.format({
    name: 'LANG', sequence: 'acgt'.repeat(20),
    features: [{ key: 'primer_bind', location: '1..20',
                 qualifiers: [{ name: 'note', value: lang }] }]
  });
  for (const r of tekst.split('\n')) assert.ok(r.length <= 80, r);
  // De vervolgregels staan op dezelfde kolom als de eerste.
  const vervolg = tekst.split('\n').filter(r => /^ {21}\S/.test(r));
  assert.ok(vervolg.length > 1);
});

test('wat de tool schrijft kan de tool ook weer lezen', () => {
  const seq = 'acgtacgtac'.repeat(20);
  const tekst = GB.format({
    name: 'HEENWEER', sequence: seq, organism: 'Escherichia coli',
    accession: 'HW1', version: 'HW1.1', topology: 'circular',
    features: [
      { key: 'gene', location: 'complement(join(11..30,51..70))',
        qualifiers: [{ name: 'gene', value: 'rondje' },
                     { name: 'locus_tag', value: 'HW_0001' }] },
      { key: 'primer_bind', location: '101..120',
        qualifiers: [{ name: 'label', value: 'set1_F3' }] }
    ]
  });
  const { records, warnings } = GB.parse(tekst);
  assert.deepEqual(warnings, []);
  assert.equal(records.length, 1);
  const r = records[0];
  assert.equal(r.seq, seq.toUpperCase());
  assert.equal(r.length, seq.length);
  assert.equal(r.topology, 'circular');
  assert.equal(r.accession, 'HW1');
  assert.equal(r.organism, 'Escherichia coli');
  assert.equal(r.unsupportedCount, 0);

  const gen = GB.genes(r)[0];
  assert.equal(gen.gene, 'rondje');
  assert.equal(gen.locusTag, 'HW_0001');
  assert.equal(gen.strand, '-');
  assert.deepEqual(gen.segments, [[11, 30], [51, 70]]);

  const primer = r.features.find(f => f.key === 'primer_bind');
  assert.equal(primer.qualifiers.label, 'set1_F3');
  assert.deepEqual(primer.location.segments, [[101, 120]]);
  assert.equal(primer.location.strand, '+');
});

test('een naam met tekens die GenBank niet toestaat wordt opgeschoond', () => {
  const tekst = GB.format({ name: 'mijn record/versie 2', sequence: 'acgt' });
  assert.equal(tekst.split('\n')[0].slice(12, 28), 'mijn_record_vers');
});

test('de grenzen staan vast en zijn onderbouwd', () => {
  assert.equal(GB.LIMITS.importBytes, 25 * 1024 * 1024);
  assert.ok(GB.LIMITS.analysisNt > 0 && GB.LIMITS.analysisNt <= 20000);
  assert.ok(GB.LIMITS.warnNt < GB.LIMITS.analysisNt);
});

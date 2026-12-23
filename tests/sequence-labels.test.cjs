// Uitvoeren met node --test tests/sequence-labels.test.cjs
// Test alleen de positie van tekst in de kaart, met fictieve schermkolommen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../docs/index.html'), 'utf8');
const js = html.split('<script>').find(block => block.includes('function labelRows(')).split('</script>')[0];
const end = js.indexOf("  $('enzyme').addEventListener");
assert.ok(end > 0);
const ctx = { window: {} };
vm.runInNewContext(js.slice(0, end) + 'window.layout = labelRows; })();', ctx);
const layout = ctx.window.layout;

for (const [region, strand, name] of [['loopF', '-', 'LF'], ['loopB', '+', 'LB']]) {
  const primer = { name, strand, start: 9, end: 29 };
  const set = { [name.toLowerCase()]: primer };
  const site = { strand, region, start: 7, end: 30 };
  test(name + ' en crRNA staan apart met behoud van pijlpositie', () => {
    const rows = layout(set, [site], 0, 36, strand);
    assert.equal(rows.length, 2);
    const [closest, outer] = strand === '-' ? rows : [...rows].reverse();
    assert.equal(closest[0].text, strand === '-' ? '← LF' : 'LB →');
    assert.equal(outer[0].text, strand === '-' ? '← crRNA LoopF' : 'crRNA LoopB →');
    assert.equal(closest[0].at, strand === '-' ? 9 : 25);
    assert.equal(outer[0].at, strand === '-' ? 7 : 17);
  });
  test(name + ' houdt labels binnen het zichtbare fragment na terugloop', () => {
    for (const width of [20, 30, 60, 120]) {
      for (let start = 0; start < 30; start++) {
        const rows = layout(set, [site], start, start + width, strand);
        const shown = rows.flat();
        for (const item of shown) {
          assert.ok(item.at >= 0 && item.at + item.text.length <= width);
          assert.ok(item.at >= item.lo && item.at + item.text.length <= item.hi);
        }
        if (start <= 25) assert.equal(rows.length, 2);
      }
    }
  });
  test(name + ' deelt een regel bij voldoende tussenruimte', () => {
    const distant = { ...site, start: 35, end: 57 };
    assert.equal(layout(set, [distant], 0, 60, strand).length, 1);
    const opposite = { ...site, strand: strand === '+' ? '-' : '+' };
    assert.equal(layout(set, [opposite], 0, 60, strand).flat().length, 1);
  });
}

test('Losse labels raken elkaar ook op een smalle regel niet', () => {
  const lf = { name: 'LF', strand: '-', start: 0, end: 4 };
  for (const gap of [0, 1, 2, 3]) {
    const site = { strand: '-', region: 'loopF', start: 4 + gap, end: 16 };
    const rows = layout({ lf }, [site], 0, 20, '-');
    assert.equal(rows.length, gap < 2 ? 2 : 1);
  }
});

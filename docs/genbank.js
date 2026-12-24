/* GenBank lezen en schrijven. Geen DOM, geen netwerk, geen afhankelijkheden,
 * zodat dit bestand los te testen is met node --test.
 *
 * Twee dingen zijn hier bewust streng:
 *
 *   1. Locaties worden niet geraden. GenBank kent vormen die niet eenduidig
 *      naar een enkel bereik op één streng vertalen (verwijzingen naar een
 *      ander record, een join over beide strengen, posities tussen twee basen
 *      in). Die krijgen `unsupported` met een reden mee, zodat de app het kan
 *      melden in plaats van er stilzwijgend iets van te maken.
 *   2. Coordinaten blijven in het stelsel van het record: 1-based en inclusief,
 *      precies zoals in het bestand. De omrekening naar de analyseregio
 *      gebeurt één keer, in de app.
 */
(function (root) {
  'use strict';

  /* Hoeveel een browser aankan. De invoergrens is ruim: inlezen en annoteren
   * is lineair werk. De analysegrens is veel kleiner, want de zoeker combineert
   * primerkandidaten en dat loopt hard op. Gemeten met de engine van deze
   * versie op een sequentie die ook echt sets oplevert:
   *
   *     1 kb   2,1 s    86 MB        8 kb  12,7 s   501 MB
   *     2 kb   3,8 s   154 MB       12 kb  19,9 s  1328 MB
   *     5 kb   8,2 s   340 MB       50 kb  loopt vast op 2 GB
   *
   * Vandaar 8000 nt: dat blijft onder een halve gigabyte en onder een kwart
   * minuut. Boven 2000 nt merkt de gebruiker de wachttijd, dus daar komt een
   * waarschuwing bij. Deze grenzen gelden alleen voor het GenBank-pad; wie
   * zelf een FASTA plakt houdt het gedrag dat de tool altijd al had. */
  var LIMITS = {
    importBytes: 25 * 1024 * 1024,
    analysisNt: 8000,
    warnNt: 2000
  };

  var COMPLEMENT = { A: 'T', C: 'G', G: 'C', T: 'A', U: 'A', N: 'N' };

  function revcomp(seq) {
    var out = '';
    for (var i = seq.length - 1; i >= 0; i--) {
      out += COMPLEMENT[seq[i]] || 'N';
    }
    return out;
  }

  // ------------------------------------------------------------------ locaties

  /* Geeft {segments:[[start,end]..], strand:'+'|'-', partial, unsupported}.
   * start/end zijn 1-based en inclusief, in de volgorde waarin ze in het
   * bestand staan. Bij complement() blijft de volgorde zoals geschreven; de
   * app draait de sequentie zelf om. */
  function parseLocation(raw) {
    var tekst = String(raw || '').replace(/\s+/g, '');
    if (!tekst) return niet('lege locatie');

    // Verwijzing naar een ander record: ACCESSION:1..100
    if (/[A-Za-z0-9_]+\.?[0-9]*:/.test(tekst)) {
      return niet('verwijzing naar een ander record');
    }
    // Posities tussen twee basen (12^13) of onzekere posities (102.110)
    if (tekst.indexOf('^') !== -1) return niet('positie tussen twee basen (^)');
    if (/\d\.\d/.test(tekst.replace(/\.\./g, '|'))) {
      return niet('onzekere positie (enkele punt)');
    }

    var res = lees(tekst, false);
    if (res.unsupported) return res;
    if (!res.segments.length) return niet('geen bereik gevonden');
    return res;

    function niet(reden) {
      return { segments: [], strand: '+', partial: false,
               unsupported: reden, raw: String(raw || '') };
    }

    function lees(s, omgekeerd) {
      var m;
      if ((m = /^complement\((.*)\)$/.exec(s))) {
        return lees(m[1], !omgekeerd);
      }
      if ((m = /^(join|order)\((.*)\)$/.exec(s))) {
        var delen = splitsTop(m[2]);
        var alles = [], strengen = {}, deelsOnvolledig = false;
        for (var i = 0; i < delen.length; i++) {
          var d = lees(delen[i], omgekeerd);
          if (d.unsupported) return d;
          strengen[d.strand] = true;
          deelsOnvolledig = deelsOnvolledig || d.partial;
          alles = alles.concat(d.segments);
        }
        if (Object.keys(strengen).length > 1) {
          // Een join over beide strengen is geldig GenBank maar heeft geen
          // enkele leesrichting; daar kan de tool geen regio van maken.
          return niet('join over beide strengen');
        }
        // De streng komt van de delen zelf, niet van de buitenste haakjes:
        // join(complement(a),complement(b)) ligt op de min-streng, ook al
        // staat er geen complement() omheen.
        return { segments: alles, strand: Object.keys(strengen)[0] || (omgekeerd ? '-' : '+'),
                 partial: deelsOnvolledig, order: m[1] === 'order',
                 raw: String(raw || '') };
      }
      if (/^[a-zA-Z_]+\(/.test(s)) {
        return niet('onbekende locatie-operator: ' + s.slice(0, s.indexOf('(')));
      }
      if ((m = /^(<?)(\d+)\.\.(>?)(\d+)$/.exec(s))) {
        var a = parseInt(m[2], 10), b = parseInt(m[4], 10);
        if (!(a >= 1) || !(b >= a)) return niet('onlogisch bereik: ' + s);
        return { segments: [[a, b]], strand: omgekeerd ? '-' : '+',
                 partial: Boolean(m[1] || m[3]), raw: String(raw || '') };
      }
      if ((m = /^(<|>)?(\d+)$/.exec(s))) {
        var p = parseInt(m[2], 10);
        if (!(p >= 1)) return niet('onlogische positie: ' + s);
        return { segments: [[p, p]], strand: omgekeerd ? '-' : '+',
                 partial: Boolean(m[1]), raw: String(raw || '') };
      }
      return niet('onbekende locatievorm: ' + s);
    }
  }

  // Splitst op komma's buiten haakjes.
  function splitsTop(s) {
    var uit = [], diep = 0, start = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '(') diep++;
      else if (c === ')') diep--;
      else if (c === ',' && diep === 0) { uit.push(s.slice(start, i)); start = i + 1; }
    }
    uit.push(s.slice(start));
    return uit.filter(function (x) { return x !== ''; });
  }

  function locationToString(loc) {
    if (!loc || !loc.segments.length) return '';
    var delen = loc.segments.map(function (seg) {
      return seg[0] === seg[1] ? String(seg[0]) : seg[0] + '..' + seg[1];
    });
    var binnen = delen.length > 1
      ? (loc.order ? 'order(' : 'join(') + delen.join(',') + ')'
      : delen[0];
    return loc.strand === '-' ? 'complement(' + binnen + ')' : binnen;
  }

  function span(loc) {
    if (!loc || !loc.segments.length) return null;
    var lo = loc.segments[0][0], hi = loc.segments[0][1];
    for (var i = 1; i < loc.segments.length; i++) {
      if (loc.segments[i][0] < lo) lo = loc.segments[i][0];
      if (loc.segments[i][1] > hi) hi = loc.segments[i][1];
    }
    return [lo, hi];
  }

  // ------------------------------------------------------------------ lezen

  /* Leest één of meer records. `text` is de hele bestandsinhoud.
   * Geeft {records:[...], warnings:[...]}. */
  function parse(text, options) {
    options = options || {};
    var regels = String(text).split(/\r\n|\r|\n/);
    var records = [], waarschuwingen = [];
    var huidig = null, modus = '', kenmerk = null, qualSleutel = null;
    var seqDelen = null;

    function sluit() {
      if (!huidig) return;
      if (kenmerk) { huidig.features.push(kenmerk); kenmerk = null; }
      huidig.seq = (seqDelen || []).join('');
      seqDelen = null;
      if (!huidig.length) huidig.length = huidig.seq.length;
      if (huidig.seq.length && huidig.length !== huidig.seq.length) {
        waarschuwingen.push('Record ' + huidig.name + ': LOCUS meldt ' +
          huidig.length + ' nt, het bestand bevat er ' + huidig.seq.length +
          '. De tool rekent met wat er staat.');
        huidig.length = huidig.seq.length;
      }
      records.push(huidig);
      huidig = null;
    }

    for (var i = 0; i < regels.length; i++) {
      var regel = regels[i];
      if (!regel && !huidig) continue;

      if (regel.indexOf('LOCUS') === 0) {
        sluit();
        huidig = nieuwRecord(regel);
        modus = 'kop';
        continue;
      }
      if (!huidig) continue;

      if (regel.indexOf('//') === 0) { sluit(); modus = ''; continue; }

      if (regel.indexOf('FEATURES') === 0) {
        modus = 'features';
        continue;
      }
      if (regel.indexOf('ORIGIN') === 0) {
        if (kenmerk) { huidig.features.push(kenmerk); kenmerk = null; }
        modus = 'origin';
        seqDelen = [];
        continue;
      }
      if (/^(CONTIG|BASE COUNT)/.test(regel)) { modus = 'kop'; continue; }

      if (modus === 'origin') {
        // "        1 acgtacgtac acgtacgtac"
        var brok = regel.replace(/^\s*\d+/, '').replace(/[^A-Za-z]/g, '');
        if (brok) seqDelen.push(brok.toUpperCase());
        continue;
      }

      if (modus === 'features') {
        // Kenmerkregel: 5 spaties, sleutel, locatie vanaf kolom 22.
        var mK = /^ {5}(\S+)\s+(.*)$/.exec(regel);
        if (mK) {
          if (kenmerk) huidig.features.push(kenmerk);
          kenmerk = { key: mK[1], locationRaw: mK[2].trim(), qualifiers: {} };
          qualSleutel = null;
          continue;
        }
        var mQ = /^ {21}\/([^=]+)(?:=(.*))?$/.exec(regel);
        if (mQ && kenmerk) {
          qualSleutel = mQ[1];
          var waarde = mQ[2] === undefined ? true : ontdoe(mQ[2]);
          if (kenmerk.qualifiers[qualSleutel] === undefined) {
            kenmerk.qualifiers[qualSleutel] = waarde;
          }
          if (typeof waarde === 'string' && mQ[2] && mQ[2][0] === '"' &&
              !/"$/.test(mQ[2].trim())) {
            kenmerk.openQual = qualSleutel;
          } else {
            kenmerk.openQual = null;
          }
          continue;
        }
        if (kenmerk && /^ {21}\S/.test(regel)) {
          var vervolg = regel.slice(21);
          if (kenmerk.openQual) {
            var klaar = /"\s*$/.test(vervolg);
            kenmerk.qualifiers[kenmerk.openQual] += ' ' + ontdoe(vervolg);
            if (klaar) kenmerk.openQual = null;
          } else if (!kenmerk.qualifiers || !Object.keys(kenmerk.qualifiers).length) {
            // vervolg van een lange locatie
            kenmerk.locationRaw += vervolg.trim();
          }
          continue;
        }
        continue;
      }

      // kopvelden
      var mH = /^([A-Z]+)\s+(.*)$/.exec(regel);
      if (mH) {
        var sleutel = mH[1], rest = mH[2].trim();
        if (sleutel === 'DEFINITION') huidig.definition = rest;
        else if (sleutel === 'ACCESSION') huidig.accession = rest.split(/\s+/)[0] || '';
        else if (sleutel === 'VERSION') huidig.version = rest.split(/\s+/)[0] || '';
        else if (sleutel === 'KEYWORDS') huidig.keywords = rest;
        else if (sleutel === 'SOURCE') huidig.source = rest;
        huidig.headerLines.push(regel);
        continue;
      }
      if (/^\s{2}ORGANISM/.test(regel)) {
        huidig.organism = regel.replace(/^\s*ORGANISM\s*/, '').trim();
        huidig.headerLines.push(regel);
        continue;
      }
      if (/^\s/.test(regel) && huidig.headerLines.length) {
        if (huidig.definition && /^\s{12}/.test(regel) &&
            huidig.headerLines[huidig.headerLines.length - 1].indexOf('DEFINITION') === 0) {
          huidig.definition += ' ' + regel.trim();
        }
        huidig.headerLines.push(regel);
      }
    }
    sluit();

    // locaties pas nu ontleden, zodat een fout record de rest niet blokkeert
    records.forEach(function (rec) {
      rec.features.forEach(function (f) {
        f.location = parseLocation(f.locationRaw);
        if (f.location.unsupported) {
          rec.unsupportedCount++;
          if (rec.unsupportedExamples.length < 5) {
            rec.unsupportedExamples.push({
              key: f.key, raw: f.locationRaw, reason: f.location.unsupported
            });
          }
        }
      });
      if (rec.unsupportedCount) {
        waarschuwingen.push('Record ' + rec.name + ': ' + rec.unsupportedCount +
          ' annotatie(s) met een locatievorm die de tool niet eenduidig kan ' +
          'lezen. Die staan niet in de genlijst.');
      }
    });

    if (!records.length) {
      waarschuwingen.push('Geen LOCUS-regel gevonden. Dit lijkt geen ' +
        'GenBank-bestand.');
    }
    return { records: records, warnings: waarschuwingen };
  }

  function ontdoe(s) {
    var t = String(s).trim();
    if (t[0] === '"') t = t.slice(1);
    if (/"$/.test(t)) t = t.slice(0, -1);
    return t;
  }

  function nieuwRecord(locusRegel) {
    // LOCUS  NAAM  12345 bp  DNA  circular  BCT  24-DEC-2026
    var velden = locusRegel.slice(5).trim().split(/\s+/);
    var naam = velden[0] || 'record';
    var lengte = 0, molecuul = 'DNA', topologie = 'linear', divisie = '', datum = '';
    for (var i = 1; i < velden.length; i++) {
      var v = velden[i];
      if (/^\d+$/.test(v) && /^(bp|aa)$/i.test(velden[i + 1] || '')) {
        lengte = parseInt(v, 10);
      } else if (/^(circular|linear)$/i.test(v)) {
        topologie = v.toLowerCase();
      } else if (/^(ss-|ds-|ms-)?(DNA|RNA|mRNA|tRNA|rRNA|cRNA)$/i.test(v)) {
        molecuul = v;
      } else if (/^\d{2}-[A-Z]{3}-\d{4}$/i.test(v)) {
        datum = v;
      } else if (/^[A-Z]{3}$/.test(v) && i >= 3) {
        divisie = v;
      }
    }
    return {
      name: naam, length: lengte, molecule: molecuul, topology: topologie,
      division: divisie, date: datum, definition: '', accession: '',
      version: '', keywords: '', source: '', organism: '',
      seq: '', features: [], headerLines: [locusRegel],
      unsupportedCount: 0, unsupportedExamples: []
    };
  }

  // ------------------------------------------------------------------ genen

  var GEN_KEYS = { gene: 1, CDS: 1 };

  /* Eén regel per gen, met CDS en gene samengevoegd. Sleutel is bij voorkeur
   * het locus_tag, anders de gennaam, anders de locatie: zo komt hetzelfde gen
   * niet twee keer in de lijst. */
  function genes(record) {
    var opVolgorde = [], perSleutel = {};
    (record.features || []).forEach(function (f) {
      if (!GEN_KEYS[f.key]) return;
      if (!f.location || f.location.unsupported) return;
      var q = f.qualifiers || {};
      var tag = tekstOf(q.locus_tag), naam = tekstOf(q.gene);
      var s = span(f.location);
      var sleutel = tag || naam || (s ? s[0] + '-' + s[1] + f.location.strand : f.locationRaw);
      var item = perSleutel[sleutel];
      if (!item) {
        item = {
          key: sleutel, gene: naam, locusTag: tag,
          product: tekstOf(q.product), note: tekstOf(q.note),
          strand: f.location.strand, segments: f.location.segments.slice(),
          span: s, partial: f.location.partial, sources: [],
          locationRaw: f.locationRaw
        };
        perSleutel[sleutel] = item;
        opVolgorde.push(item);
      }
      item.sources.push(f.key);
      if (!item.gene && naam) item.gene = naam;
      if (!item.locusTag && tag) item.locusTag = tag;
      if (!item.product && tekstOf(q.product)) item.product = tekstOf(q.product);
      // Het gene-kenmerk omvat doorgaans de CDS; neem de ruimste beschrijving.
      if (f.key === 'gene' && s && item.span &&
          (s[0] < item.span[0] || s[1] > item.span[1])) {
        item.segments = f.location.segments.slice();
        item.span = s;
        item.locationRaw = f.locationRaw;
      }
    });
    opVolgorde.forEach(function (item) {
      item.label = (item.gene || item.locusTag || 'zonder naam') +
        (item.gene && item.locusTag ? ' (' + item.locusTag + ')' : '') +
        (item.span ? ' · ' + item.span[0] + '–' + item.span[1] : '') +
        (item.strand === '-' ? ' · streng −' : ' · streng +') +
        (item.segments.length > 1 ? ' · ' + item.segments.length + ' delen' : '');
      item.search = [item.gene, item.locusTag, item.product,
                     item.span ? item.span[0] + '-' + item.span[1] : '']
        .filter(Boolean).join(' ').toLowerCase();
    });
    return opVolgorde;
  }

  function tekstOf(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  /* De sequentie van een regio uit het record, 1-based en inclusief.
   * Houdt rekening met een circulair record: een bereik dat over het begin
   * heen loopt wordt aan elkaar geplakt. Bij strand '-' komt het omgekeerd
   * complement terug. */
  function regionSequence(record, segments, strand) {
    var seq = record.seq || '';
    var n = seq.length;
    var stuk = '';
    for (var i = 0; i < segments.length; i++) {
      var a = segments[i][0], b = segments[i][1];
      if (a <= b) {
        stuk += seq.slice(a - 1, b);
      } else if (record.topology === 'circular') {
        stuk += seq.slice(a - 1) + seq.slice(0, b);
      } else {
        return { seq: '', error: 'bereik loopt terug en het record is niet circulair' };
      }
      if (b > n && record.topology !== 'circular') {
        return { seq: '', error: 'bereik valt buiten de sequentie' };
      }
    }
    return { seq: strand === '-' ? revcomp(stuk) : stuk, error: null };
  }

  // ------------------------------------------------------------------ schrijven

  function pad(s, n) {
    s = String(s);
    while (s.length < n) s += ' ';
    return s;
  }

  function featureLines(key, locatie, qualifiers) {
    var regels = [];
    var kop = '     ' + pad(key, 16) + locatie;
    regels.push(kop);
    (qualifiers || []).forEach(function (q) {
      var tekst = q.value === true ? '/' + q.name
        : '/' + q.name + '=' + (q.bare ? q.value : '"' + String(q.value).replace(/"/g, '""') + '"');
      // GenBank-regels blijven onder de 80 tekens; vervolg op kolom 22.
      var ruimte = 58;
      if (tekst.length <= ruimte) {
        regels.push('                     ' + tekst);
      } else {
        var rest = tekst;
        while (rest.length > ruimte) {
          var knip = rest.lastIndexOf(' ', ruimte);
          if (knip <= 0) knip = ruimte;
          regels.push('                     ' + rest.slice(0, knip));
          rest = rest.slice(knip).replace(/^\s+/, '');
        }
        if (rest) regels.push('                     ' + rest);
      }
    });
    return regels;
  }

  function originLines(seq) {
    var regels = ['ORIGIN'];
    var s = String(seq).toLowerCase();
    for (var i = 0; i < s.length; i += 60) {
      var brok = s.slice(i, i + 60);
      var groepen = brok.match(/.{1,10}/g) || [];
      var nummer = String(i + 1);
      while (nummer.length < 9) nummer = ' ' + nummer;
      regels.push(nummer + ' ' + groepen.join(' '));
    }
    return regels;
  }

  function vandaag(d) {
    var maanden = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
                   'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    d = d || new Date();
    var dag = String(d.getDate());
    while (dag.length < 2) dag = '0' + dag;
    return dag + '-' + maanden[d.getMonth()] + '-' + d.getFullYear();
  }

  /* De LOCUS-regel heeft vaste kolommen, en lezers controleren daar ook op.
   * Dit zijn de posities die Biopython afdwingt (1-based):
   *
   *    1-5  LOCUS        13-28 naam          30-40 lengte (rechts)
   *   41-44 " bp "       45-47 strengigheid  48-54 molecuultype
   *   55    spatie       56-63 topologie     64    spatie
   *   65-67 divisie      68    spatie        69-79 datum dd-MMM-jjjj
   *
   * SnapGene, Geneious en ApE gaan van dezelfde indeling uit. Wijkt de regel
   * af, dan valt een lezer terug op alleen naam en lengte en gaat bijvoorbeeld
   * de topologie verloren. */
  function locusRegel(naam, lengte, spec) {
    var links = function (s, n) { return pad(s, n).slice(0, n); };
    var rechts = function (s, n) {
      s = String(s);
      while (s.length < n) s = ' ' + s;
      return s;
    };
    var topologie = spec.topology === 'circular' ? 'circular' : 'linear';
    var molecuul = String(spec.molecule || 'DNA').replace(/^(ss|ds|ms)-/i, '');
    if (!/DNA|RNA/i.test(molecuul)) molecuul = 'DNA';
    return 'LOCUS' + '       ' +            // 1-5, 6-12
      links(naam, 16) + ' ' +               // 13-28, 29
      rechts(lengte, 11) + ' bp ' +         // 30-40, 41-44
      '   ' +                               // 45-47 strengigheid, leeg
      links(molecuul, 7) + ' ' +            // 48-54, 55
      links(topologie, 8) + ' ' +           // 56-63, 64
      links(spec.division || 'SYN', 3) + ' ' +  // 65-67, 68
      (spec.date || vandaag());             // 69-79
  }

  /* Bouwt een volledig .gb-bestand.
   *
   * spec = {
   *   name, sequence,            de volledige invoersequentie
   *   definition, accession, version, organism, keywords, source,
   *   topology, molecule, division, date,
   *   features: [{key, location, qualifiers:[{name,value,bare}]}],
   *   comments: [regel, ...]
   * }
   * `location` is een string in GenBank-syntaxis; de aanroeper stelt hem op
   * met locationToString, zodat strand en samenstelling daar één keer bepaald
   * worden. */
  function format(spec) {
    var seq = String(spec.sequence || '');
    var naam = (spec.name || 'LAMPCRISPR').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 16) || 'LAMPCRISPR';
    var regels = [];
    regels.push(locusRegel(naam, seq.length, spec));
    regels.push('DEFINITION  ' + (spec.definition || 'LAMP-primerset ontworpen met LAMPCRISPR.'));
    regels.push('ACCESSION   ' + (spec.accession || '.'));
    regels.push('VERSION     ' + (spec.version || (spec.accession || '.')));
    regels.push('KEYWORDS    ' + (spec.keywords || '.'));
    regels.push('SOURCE      ' + (spec.source || spec.organism || 'onbekend'));
    regels.push('  ORGANISM  ' + (spec.organism || 'onbekend'));
    /* COMMENT: inspringen op kolom 13 en afbreken op 80 tekens. Liefst op een
     * spatie; een lange ononderbroken sequentie wordt hard afgebroken, want
     * een te lange regel is in dit formaat niet toegestaan. */
    var eersteComment = true;
    (spec.comments || []).forEach(function (regel) {
      var rest = String(regel);
      do {
        var stuk = rest;
        if (stuk.length > 68) {
          var knip = rest.lastIndexOf(' ', 68);
          if (knip <= 0) knip = 68;
          stuk = rest.slice(0, knip);
          rest = rest.slice(knip).replace(/^ /, '');
        } else {
          rest = '';
        }
        regels.push((eersteComment ? 'COMMENT     ' : '            ') + stuk);
        eersteComment = false;
      } while (rest.length);
    });
    regels.push('FEATURES             Location/Qualifiers');
    regels.push.apply(regels, featureLines('source', '1..' + seq.length,
      [{ name: 'organism', value: spec.organism || 'onbekend' },
       { name: 'mol_type', value: 'genomic DNA' }]));
    (spec.features || []).forEach(function (f) {
      regels.push.apply(regels, featureLines(f.key, f.location, f.qualifiers));
    });
    regels.push.apply(regels, originLines(seq));
    regels.push('//');
    return regels.join('\n') + '\n';
  }

  root.GenBank = {
    LIMITS: LIMITS,
    parse: parse,
    parseLocation: parseLocation,
    locationToString: locationToString,
    span: span,
    genes: genes,
    regionSequence: regionSequence,
    revcomp: revcomp,
    format: format,
    featureLines: featureLines,
    originLines: originLines
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GenBank;
})(typeof globalThis !== 'undefined' ? globalThis : this);

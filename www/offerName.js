/* Name eines Angebots für die Einkaufsliste: "K-PURLAND Hähnchen-Oberkeulenfleisch »Pollo Fino«" wird zu
   Name "Hähnchen-Oberkeulenfleisch" und Notiz "K-PURLAND »Pollo Fino«". Marke (Wörter in Großbuchstaben am Anfang)
   und Bezeichnung in Anführungszeichen kommen in die Notiz. Läuft im Browser und im Adapter. */
(function (root) {
    // capital words that are no brand
    const NOT_BRAND = new Set(['BIO', 'XXL', 'XL', 'XS', 'TK', 'LED', 'USB', 'UHT', 'MHD', 'SB', 'PET', 'DVD', 'TV']);
    const QUOTED = /(»[^«»]{1,40}«|„[^“”„]{1,40}[“”]|“[^“”]{1,40}”|"[^"]{1,40}")/;

    // Known brands without capitals ("Bürger Maultaschen"). The shop does not always say the brand, so the names of
    // common brands are known here; the brands of the own products come on top (third parameter).
    const BRANDS = [
        'Absolut',
        'Actimel',
        'Activia',
        'Almette',
        'Alnatura',
        'Alpro',
        'Always',
        'Aperol',
        'Apollinaris',
        'Ariel',
        'Arla',
        'Azur',
        'Bacardi',
        'Bahlsen',
        "Ballantine's",
        'Barebells',
        'Barilla',
        "Bautz'ner",
        'Bebivita',
        'Becel',
        "Beck's",
        'Beefeater',
        'Berchtesgadener Land',
        'Bergader',
        'Bertolli',
        'Bitburger',
        'Bombay Sapphire',
        'Bonduelle',
        'Buitoni',
        'Bärenmarke',
        'Bürger',
        'Campari',
        'Campina',
        'Capri-Sonne',
        'Captain Morgan',
        'Chio',
        'Coca-Cola',
        'Colgate',
        'Cornetto',
        'Dallmayr',
        'Danone',
        'De Cecco',
        'Develey',
        'Dove',
        'Dr. Oetker',
        'Dr. Pierre',
        'Dreamies',
        'Duplo',
        'Ehrmann',
        'Elmex',
        'Erdinger',
        'Eukanuba',
        'Evian',
        'Exquisa',
        'Fairy',
        'Fanta',
        'Felix',
        'Ferrero',
        'Finish',
        'Followfish',
        'Franziskaner',
        'Freixenet',
        'Frosta',
        'Funny-frisch',
        'Garnier',
        'Gerolsteiner',
        'Gillette',
        'Golden Toast',
        "Gordon's",
        'Gourmet',
        'Granini',
        'Gustavo Gusto',
        'Gutfried',
        'Géramont',
        'Hakle',
        'Hanuta',
        'Haribo',
        'Hasseröder',
        'Havana Club',
        'Heinz',
        "Hellmann's",
        "Hendrick's",
        'Hengstenberg',
        'Henkell',
        'Herta',
        'Hipp',
        'Hochland',
        'Hohes C',
        'Homann',
        'Huggies',
        'Iglo',
        "Jack Daniel's",
        'Jacobs',
        'Jever',
        'Johnnie Walker',
        'Jägermeister',
        'Katjes',
        'Kerrygold',
        'Kinder',
        'Kitekat',
        'Knoppers',
        'Knorr',
        'Krombacher',
        'Kölln',
        'Köstritzer',
        'Kühne',
        'Lambrusco',
        'Landliebe',
        'Langnese',
        'Lavazza',
        'Leerdammer',
        'Leibniz',
        'Lenor',
        'Lieken',
        'Lindt',
        'Lorenz',
        'Lätta',
        'Maggi',
        'Magnum',
        'Maresi',
        'Martini',
        'Mautner',
        'Meica',
        'Mentos',
        'Merci',
        'Mestemacher',
        'Mezzo Mix',
        'Milka',
        'Milram',
        'Mionetto',
        'Mondamin',
        'Moët',
        'Mövenpick',
        'Mühlhäuser',
        'Müller',
        'Müllermilch',
        'Nescafé',
        'Nestlé',
        'Nivea',
        'Nordsee',
        'Nutella',
        'Oatly',
        'Oettinger',
        'Oral-B',
        'Original Wagner',
        'Pampers',
        'Paulaner',
        'Pedigree',
        'Pepsi',
        'Persil',
        'Perwoll',
        'Pfanni',
        'Philadelphia',
        'Pick Up',
        'Pizza Tradizionale',
        'Popp',
        'Pringles',
        'Président',
        'Purina',
        'Radeberger',
        'Raffaello',
        'Rama',
        'Rapunzel',
        'Reinert',
        'Rexona',
        'RibWorld',
        'Ricola',
        'Ritter Sport',
        'Rotbäckchen',
        'Rotkäppchen',
        'Rügenwalder',
        'Rügenwalder Mühle',
        'Sanella',
        'Schwartau',
        'Schwarzkopf',
        'Schweppes',
        'Schöller',
        'Seitenbacher',
        'Sensodyne',
        'Sheba',
        'Sieger',
        'Smirnoff',
        'Somat',
        'Spee',
        'Spreewaldhof',
        'Sprite',
        'Stolle',
        'Storck',
        'Syoss',
        'Tanqueray',
        'Tchibo',
        'Thomy',
        'Toffifee',
        "Uncle Ben's",
        'Vanish',
        'Veltins',
        'Vittel',
        'Volvic',
        'Wagner',
        'Warsteiner',
        'Weihenstephan',
        'Wella',
        "Werther's",
        'Whiskas',
        'Wiesenhof',
        'Wilhelm Brandenburg',
        "Wrigley's",
        'Zentis',
        'Zewa',
        'Zimbo',
        'Zott',
        'Zwergenwiese',
    ];
    // a brand that says what the product is, so the name stays a thing Bring! knows
    const BRAND_PRODUCT = { philadelphia: 'Frischkäse' };
    const WEAK_REST = /^(natur|classic|original|mild|light|balance|kräuter|kraeuter|nature|pur|sahne|doppelrahm)\b/i;

    /**
     * @param {string[]} list brand names
     * @returns {Map<string, string[][]>} brands by their first word (lower case), the longest first
     */
    function brandIndex(list) {
        const idx = new Map();
        for (const b of list) {
            const w = String(b || '')
                .trim()
                .split(/\s+/)
                .filter(Boolean);
            if (!w.length || w.join(' ').length < 3) {
                continue;
            }
            const k = w[0].toLowerCase();
            if (!idx.has(k)) {
                idx.set(k, []);
            }
            idx.get(k).push(w);
        }
        for (const v of idx.values()) {
            v.sort((a, b) => b.length - a.length);
        }
        return idx;
    }
    const BASE_INDEX = brandIndex(BRANDS);
    // words the shops sometimes give as brand that say nothing
    const NOT_BRAND_WORDS = new Set([
        'bio',
        'vegan',
        'frisch',
        'natur',
        'original',
        'classic',
        'rewe',
        'eis',
        'milch',
        'obst',
        'gemüse',
        'fleisch',
        'wurst',
        'käse',
        'brot',
        'wasser',
        'saft',
        'sonstige',
        'diverse',
        'marke',
    ]);

    /**
     * @param {string[]} words words of the name
     * @param {Map<string, string[][]>} idx brands by first word
     * @returns {number} how many words at the start are a known brand, 0 when none
     */
    function knownBrand(words, idx) {
        for (const w of idx.get((words[0] || '').toLowerCase()) || []) {
            if (w.length < words.length && w.every((x, i) => words[i].toLowerCase() === x.toLowerCase())) {
                return w.length;
            }
        }
        return 0;
    }

    /**
     * @param {unknown} learned brands of the own products ("Kerrygold, Irish Dairy Board")
     * @returns {Map<string, string[][]>} index of the known brands plus these
     */
    let lastLearned = null;
    let lastIndex = BASE_INDEX;
    function indexWith(learned) {
        if (learned === lastLearned) {
            return lastIndex;
        }
        lastLearned = learned;
        lastIndex = indexOf(learned);
        return lastIndex;
    }

    /**
     * @param {unknown} learned brands of the own products
     * @returns {Map<string, string[][]>} index of the known brands plus these
     */
    function indexOf(learned) {
        const extra = (Array.isArray(learned) ? learned : [])
            .flatMap(b => String(b || '').split(/[,;]/))
            .map(b => b.trim())
            .filter(b => b.length >= 3 && b.length <= 40 && !NOT_BRAND_WORDS.has(b.toLowerCase()));
        if (!extra.length) {
            return BASE_INDEX;
        }
        return brandIndex([...BRANDS, ...extra]);
    }

    /**
     * @param {string} w word
     * @returns {boolean} true for a word like "BERTOLLI" or "K-PURLAND"
     */
    function isBrandWord(w) {
        return (
            /^[A-ZÄÖÜ0-9][A-ZÄÖÜ0-9&'’.-]*$/.test(w) &&
            (w.match(/[A-ZÄÖÜ]/g) || []).length >= 2 &&
            !/^[IVX]+$/.test(w) &&
            !NOT_BRAND.has(w)
        );
    }

    /**
     * @param {unknown} text name of the offer
     * @param {unknown} [mark] brand the shop gives for the offer ("marke"), used when the name starts with it
     * @param {unknown} [learned] brands of the own products, taken like the known brands
     * @returns {{ name: string, note: string }} name for the list and note with brand and quoted label, the note is empty when nothing is split off
     */
    function splitBase(text, mark, learned) {
        const full = String(text === undefined || text === null ? '' : text)
            .replace(/\s+/g, ' ')
            .trim();
        let rest = full;
        let label = '';
        const q = rest.match(QUOTED);
        if (q) {
            const without = rest.replace(q[0], ' ').replace(/\s+/g, ' ').trim();
            if (without) {
                label = q[0];
                rest = without;
            }
        }
        const words = rest.split(' ');
        let n = 0;
        const given = String(mark || '')
            .trim()
            .split(/\s+/)
            .filter(Boolean);
        if (
            given.length &&
            given.length < words.length &&
            given.every((g, i) => words[i].toLowerCase() === g.toLowerCase())
        ) {
            n = given.length;
        } else {
            // brand words in capitals, also "BEN & JERRY'S" and "HOHES C"
            while (n < words.length - 1) {
                const w = words[n];
                const joined = /^[&+]$/.test(w) && n > 0 && isBrandWord(words[n + 1] || '');
                const letter = /^[A-ZÄÖÜ]$/.test(w) && n > 0;
                if (!isBrandWord(w) && !joined && !letter) {
                    break;
                }
                n++;
            }
            // a list of brands "CAPTAIN MORGAN, SMIRNOFF oder …" is no brand
            if (n && /[,;]$/.test(words[n] || '') && isBrandWord(words[n].replace(/[,;]+$/, ''))) {
                n = 0;
            }
            // no capitals: a brand that is known ("Bürger Maultaschen"), only when the shop names no other brand
            if (!n && !given.length) {
                n = knownBrand(words, indexWith(learned));
            }
        }
        let tail = words.slice(n).join(' ');
        let brand = words.slice(0, n).join(' ');
        // the own brand of REWE: "REWE Beste Wahl Paprika Mix"
        const own = brand === 'REWE' ? tail.match(/^(Beste Wahl|Feine Welt|to go)\s+(?=\S)/i) : null;
        if (own) {
            brand = `${brand} ${own[1]}`;
            tail = tail.slice(own[0].length);
        }
        let name = tail.replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '');
        if (!name) {
            return { name: full, note: '' };
        }
        // "Philadelphia Natur": a name like "Natur" says nothing, the brand knows what it is
        const kind = BRAND_PRODUCT[brand.toLowerCase()];
        if (kind && WEAK_REST.test(name) && name.split(' ').length <= 2) {
            return { name: kind, note: [brand, name, label].filter(Boolean).join(' ') };
        }
        // "Popp Feinster Fleischsalat": the praise belongs to the note
        const praise = brand && name.match(/^(Feinster|Feinste|Feiner|Feine|Feines)\s+(?=\S)/);
        if (praise) {
            return { name: name.slice(praise[0].length), note: [brand, praise[1], label].filter(Boolean).join(' ') };
        }
        return { name, note: [brand, label].filter(Boolean).join(' ') };
    }

    const CAT_INDEX = new WeakMap();
    const clean = w => w.toLowerCase().replace(/[^a-zäöüß0-9]+/g, '');
    const wordsOf = t => String(t).split(/\s+/).map(clean).filter(Boolean);

    /**
     * The catalog of Bring!: an item may be written "Name, variant" ("Hackfleisch, gemischt").
     *
     * @param {string[]} list names of the catalog
     * @returns {{ base: string, variant: string, bw: string[], vw: string[] }[]} entries
     */
    function catalogIndex(list) {
        let ix = CAT_INDEX.get(list);
        if (!ix) {
            ix = list
                .map(full => {
                    const i = String(full).indexOf(',');
                    const base = (i < 0 ? String(full) : String(full).slice(0, i)).trim();
                    const variant =
                        i < 0
                            ? ''
                            : String(full)
                                  .slice(i + 1)
                                  .trim();
                    return { base, variant, bw: wordsOf(base), vw: wordsOf(variant) };
                })
                .filter(e => e.bw.length);
            CAT_INDEX.set(list, ix);
        }
        return ix;
    }

    /**
     * "Hackfleisch gemischt" with the catalog entry "Hackfleisch, gemischt" (or only "Hackfleisch") gives the name
     * "Hackfleisch" and the note "gemischt". Whole words only: "Tomatenmark" is not "Tomaten".
     *
     * @param {string} name name of the offer
     * @param {string[]} catalog names of the Bring! catalog
     * @param {boolean} [rest] allow a rest of the name that goes into the note (default), otherwise only a whole match counts
     * @returns {{ name: string, note: string } | null} name of the catalog and the rest as note, null without a match
     */
    function catalogSplit(name, catalog, rest = true) {
        if (!Array.isArray(catalog) || !catalog.length) {
            return null;
        }
        const orig = String(name).split(/\s+/).filter(Boolean);
        const nw = orig.map(clean);
        // a long name is a description, not an item
        if (!orig.length || orig.length > 5) {
            return null;
        }
        let best = null;
        for (const e of catalogIndex(catalog)) {
            const pos = e.bw.map(w => nw.indexOf(w));
            if (pos.some(p => p < 0) || (e.bw.join('').length < 4 && nw.length > 1)) {
                continue;
            }
            const vpos = e.vw.length && e.vw.every(w => nw.includes(w)) ? e.vw.map(w => nw.indexOf(w)) : [];
            // more words win, with the same number the later word (the head of a German noun group)
            const score = (e.bw.length + vpos.length) * 10 + Math.max(...pos);
            if (!best || score > best.score) {
                best = { e, score, used: new Set([...pos, ...vpos]), withVariant: vpos.length > 0 };
            }
        }
        if (!best) {
            return null;
        }
        const left = orig.filter((_w, i) => !best.used.has(i));
        if (left.length > 3 || (!rest && left.length)) {
            return null;
        }
        return {
            name: best.e.base,
            note: [best.withVariant ? best.e.variant : '', left.join(' ')].filter(Boolean).join(' '),
        };
    }

    /**
     * @param {unknown} text name of the offer
     * @param {unknown} [mark] brand the shop gives for the offer ("marke")
     * @param {unknown} [learned] brands of the own products
     * @param {string[]} [catalog] names of the Bring! catalog: the name is taken from it, what is left goes first into the note
     * @param {{ brand?: boolean, rest?: boolean }} [opts] brand: false keeps brand and label in the name, rest: false takes the catalog only for a whole match
     * @returns {{ name: string, note: string }} name for the list and note
     */
    function splitOfferName(text, mark, learned, catalog, opts) {
        const o = opts || {};
        const r =
            o.brand === false
                ? {
                      name: String(text === undefined || text === null ? '' : text)
                          .replace(/\s+/g, ' ')
                          .trim(),
                      note: '',
                  }
                : splitBase(text, mark, learned);
        const c = catalog && catalogSplit(r.name, catalog, o.rest !== false);
        if (!c || (c.name === r.name && !c.note)) {
            return r;
        }
        return { name: c.name, note: [c.note, r.note].filter(Boolean).join(' · ') };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { splitOfferName, catalogSplit };
    } else {
        root.splitOfferName = splitOfferName;
        root.catalogSplit = catalogSplit;
    }
})(typeof window !== 'undefined' ? window : globalThis);

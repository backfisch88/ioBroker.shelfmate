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

    // Dairy offers whose name is not in the catalog ("Fassbutter", "Ziegenkäse-Rolle", "Sanella Streichfett"): the head of
    // the German compound word (the last part) tells the item of the catalog, so the item lands with milk and cheese.
    const DAIRY_HEADS = [
        [/^(?:[a-zäöüß]*margarine|[a-zäöüß]*streichfett|sanella|becel|rama|flora|l[aä]tta)$/, 'Margarine'],
        [/^streichzart$/, 'Butter'],
        [/^(?:erdnuss|nuss|mandel|cashew|kakao|shea|schoko|haselnuss)butter$/, ''],
        [/^[a-zäöüß]*butter$/, 'Butter'],
        [/^k[äa]se(?:st[üu]cke|spezialit[äa]ten|scheiben|w[üu]rfel)$/, 'Käse'],
        [/^[a-zäöüß]*(?:pudding|dessert)$/, 'Dessert'],
        [/^[a-zäöüß]*croissants?$/, 'Croissant'],
        [/^leberk[äa]se$/, ''],
        [/^reibe?k[äa]se$/, 'Reibkäse'],
        [/^[a-zäöüß]*frischk[äa]se[a-zäöüß]*$/, 'Frischkäse'],
        [/^(parmesan|feta|mozzarella|gorgonzola|ricotta|mascarpone|burrata)$/, '*'],
        [/^(?:[a-zäöüß]*k[äa]se|camembert|brie|gouda|edamer|emmentaler|cheddar|tilsiter|appenzeller|gruy[eè]re|bergader)$/, 'Käse'],
        [/^[a-zäöüß]*milch$/, 'Milch'],
        [/^[a-zäöüß]*quark$/, 'Quark'],
        [/^[a-zäöüß]*(?:joghurt|jogurt|hurt)$/, 'Joghurt'],
        [/^[a-zäöüß]*sahne$/, 'Sahne'],
        [/^schmand$/, 'Schmand'],
    ];

    /**
     * @param {string} name name of the offer
     * @param {string[]} catalog names of the Bring! catalog
     * @returns {string | null} the item of the catalog for a dairy offer, empty without a rule, null when a rule says to keep the name
     */
    function dairyHead(name, catalog) {
        const has = n => catalog.find(c => String(c).toLowerCase() === n.toLowerCase()) || '';
        if (/kr[äa]uter[\s-]*butter/i.test(name) && has('Kräuterbutter')) {
            return has('Kräuterbutter');
        }
        if (/cr[eè]me[\s-]*fra[iî]che/i.test(name) && has('Creme fraiche')) {
            return has('Creme fraiche');
        }
        const words = String(name)
            .toLowerCase()
            .split(/[\s\-/,]+/)
            .map(w => w.replace(/[^a-zäöüßéèî0-9]/g, ''))
            .filter(Boolean);
        for (let i = words.length - 1; i >= 0; i--) {
            for (const [re, target] of DAIRY_HEADS) {
                if (re.test(words[i])) {
                    const t = target === '*' ? words[i].charAt(0).toUpperCase() + words[i].slice(1) : target;
                    // a rule decided: the item (when the catalog has it) or null, the name stays as it is (nut butter)
                    return (t && has(t)) || null;
                }
            }
        }
        return '';
    }

    // The group of the offer comes from the category of the shop. It decides the section of Bring!, because Bring! sorts by the
    // name of its catalog: an item of the catalog of another section is not taken, and an offer without a hit gets an item of
    // its own section ("Fleisch", "Gemüse", "Getränke" ...) with the real name in the note.
    /** Items of the catalog of Bring! by section, named by the group that has the offers of the section. */
    const GROUP_ITEMS = {
        fruitVeg:
            'Ananas|Aprikosen|Artischocken|Aubergine|Avocado|Bananen|Basilikum|Beeren|Birnen|Blumenkohl|Brokkoli|Brombeeren|Champignons|Cherrytomaten|Datteln|Erbsen|Erdbeeren|Feigen|Fenchel|Obst|Frühlingszwiebeln|Gemüse|Grapefruit|Gurke|Heidelbeeren|Himbeeren|Ingwer|Kaki|Karotten|Kartoffeln|Kirschen|Kiwi|Knoblauch|Kohl|Kohlrabi|Koriander|Kräuter|Kürbis|Lattich|Lauch|Limette|Mais|Mandarinen|Mango|Melone|Nektarine|Oliven|Orange|Passionsfrucht|Chili|Paprika|Petersilie|Pfefferminze|Pfirsich|Pflaumen|Pilze|Radieschen|Rhabarber|Rote Bete|Rucola|Salat|Salbei|Schnittlauch|Sellerie|Spargel|Spinat|Thymian|Tomaten|Trauben|Wassermelone|Zitrone|Zucchini|Zwiebeln|getrocknete Tomaten|Äpfel|Süßkartoffeln|Grüne Bohnen',
        bakery: 'Baguette|Blätterteig|Brot|Brötchen|Croissant|Knäckebrot|Muffins|Pizzateig|Toast|Waffeln',
        dairy: 'Blauschimmelkäse|Butter|Creme fraiche|Eier|Feta|Fonduekäse|Frischkäse|Gorgonzola|Hüttenkäse|Joghurt|Kräuterbutter|Käse|Margarine|Mascarpone|Milch|Mozzarella|Parmesan|Quark|Raclettekäse|Sahne|Reibkäse|Ricotta|Sauerrahm|Sojamilch|Burrata|Schmand',
        meatFish:
            'Aufschnitt|Bratwurst|Fisch|Fleisch|Frankfurter|Garnelen|Hackfleisch|Kalbfleisch|Lachs|Lamm|Muscheln|Hähnchen|Hähnchenbrust|Rindfleisch|Rindergeschnetzeltes|Rohschinken|Salami|Sardellen|Schinken|Schnitzel|Schweinefleisch|Speck|Steak|Thunfisch|Wurst|Kassler',
        frozen: 'Chicken Wings|Chinesisches Essen|Fischstäbchen|Gemüse gefroren|Eis|Indisches Essen|Italienisches Essen|Knödel|Lasagne|Pizza|Pommes Frites|Suppe|Thai Essen',
        grains: 'Basmatireis|Corn Flakes|Couscous|Gnocchi|Grieß|Haferflocken|Kichererbsen|Mehl|Müsli|Nudeln|Penne|Reis|Risottoreis|Spaghetti|Tofu',
        sweets: 'Brezeln|Dessert|Dörrobst|Erdnüsse|Gelee|Getreideriegel|Plätzchen|Honig|Kaugummi|Kekse|Marmelade|Kuchen|Lebkuchen|Nougatcreme|Chips|Pop Corn|Salzstangen|Schokolade|Snacks|Süssigkeiten|Torte|Tortilla Chips',
        drinks: 'Apfelsaft|Bier|Champagner|Cola|Cola Light|Eistee|Energy Drink|Fruchtsaft|Getränke|Gin|Kakao|Light Limonade|Limonade|Mineralwasser|Orangensaft|Sekt|Rotwein|Rum|Schnaps|Sirup|Smoothie|Sportgetränk|Tee|Tonic Water|Wodka|Wasser|Weisswein|Whisky',
        household:
            'Müllsäcke|Alufolie|Backpapier|Badreiniger|Batterien|Blumen|Frischhaltefolie|Klarspüler|Geschirrsalz|Geschirrtabs|Glasreiniger|Glühbirne|Küchenrolle|Kerzen|Putzmittel|Schwamm|Servietten|Spülmittel|Toilettenreiniger|Waschmittel|Weichspüler',
        drugstore:
            'Binden|Bodylotion|Haarspülung|Deo|Duschgel|Feuchttücher|Gesichtscreme|Haargel|Haarspray|Handcreme|Kosmetiktücher|Lippenpflege|Mundspülung|Nagellack|Pflaster|Rasierer|Rasierklingen|Rasierschaum|Seife|Shampoo|Sonnencreme|Tampons|Taschentücher|Vitamine|Toilettenpapier|Wattepads|Wattestäbchen|Windeln|Zahnbürsten|Zahnpasta|Zahnseide',
        pets: 'Fischfutter|Hundefutter|Hundesnack|Katzenfutter|Katzensnack|Katzenstreu|Vogelfutter',
        garden: 'Blumenerde|Grill|Dünger|Töpfe|Gartenwerkzeug|Sämereien|Propangas|Holzkohle|Pflanzen|Rasenmäher',
    };
    // items of another section that a group may still use (coffee is with the spices at Bring!, nuts too)
    const GROUP_ALSO = {
        drinks: 'Kaffee|Kaffeebohnen|Kaffeepads|Kaffeekapseln',
        sweets: 'Nüsse|Mandeln|Walnüsse|Haselnüsse|Kaffee|Kaffeebohnen|Kaffeepads|Kaffeekapseln|Tee|Mandelmus|Marzipan|Dip',
        dairy: 'Dessert',
        frozen: 'Fisch|Fleisch|Hähnchen|Lachs|Garnelen|Gemüse|Kartoffeln|Brötchen|Brot|Waffeln|Croissant',
        meatFish: 'Pizza',
        pantry: '',
        garden: 'Blumen',
        fruitVeg: 'Blumen|Pflanzen|Dip|Sauerkraut',
    };
    // "Drogerie & Haushalt": the shops put cleaning agents and care products in one category
    const SECOND = { drugstore: ['household'], household: ['drugstore'], garden: ['household'] };
    const NAME_KEY = {};
    for (const [g, list] of Object.entries(GROUP_ITEMS)) {
        for (const n of list.split('|')) {
            NAME_KEY[n.toLowerCase()] = g;
        }
    }

    /**
     * Rules per group, the first one that fits gives the item. The name is written folded (ae, oe, ue, ss), so the rules are too.
     * A group without a "default" does not make up a name: "Damen-Hausschuhe" has no item at Bring!.
     */
    const GROUP_RULES = {
        fruitVeg: {
            rules: [
                [/(blumenstrauss|strauss|rosen\b|tulpe|nelken|schnittblume|gerbera|lilie)/, 'Blumen'],
                [/(pflanze|amaryllis|orchidee|stern\b|hyazinthe|veilchen|christrose|topf\b|cyclamen|kaktus|farn|ficus|kalanchoe|primel|narzisse|bonsai|katzengras)/, 'Pflanzen'],
                [/(moehre|mohrrube|karotte)/, 'Karotten'],
                [/(porree|lauch)/, 'Lauch'],
                [/(speiseziebel|zwiebel)/, 'Zwiebeln'],
                [/(kartoffel)/, 'Kartoffeln'],
                [/(tomate)/, 'Tomaten'],
                [/(clementine|mandarine|satsuma|orange)/, 'Mandarinen'],
                [/(apfel|aepfel)/, 'Äpfel'],
                [/(banane)/, 'Bananen'],
                [/(litschi|lychee|papaya|physalis|granatapfel|maracuja|mirabelle|quitte|kumquat|cranberr|johannisbeer|stachelbeer|heidelbeer|obst|frucht|zwetsch|pflaume|nuss)/, 'Obst'],
            ],
            default: 'Gemüse',
        },
        meatFish: {
            rules: [
                [/(kasseler)/, 'Kassler'],
                [/(fisch|lachs|forelle|garnele|prawn|gambas|thunfisch|hering|makrele|dorade|barsch|kabeljau|pangasius|krabbe|surimi|scholle|seelachs|muschel|tintenfisch|pulpo|calamari|matjes|sardine|krebs|meer|tuna|aal\b|karpfen|zander|wels|hecht|filet vom lachs|stremel)/, 'Fisch'],
                [/(wurst|wuerstchen|wiener|lyoner|mett\b|pastete|presskopf|leberkaese|fleischkaese|aufschnitt|corned|sülze|suelze|zunge|pancetta|bacon|jamon|prosciutto|schinken|speck|salami|fuet|chorizo|mortadella|kolbasz|terrine)/, 'Wurst'],
            ],
            default: 'Fleisch',
        },
        dairy: {
            rules: [[/(k(?:ae|a)se|cheese|camembert|brie|roquefort|chambelle|raclette|gouda|edamer)/, 'Käse']],
            default: 'Milch',
        },
        bakery: {
            rules: [
                [/(broetchen|buerli|semmel|laugenstange|laugenbrezel|knueppel|bagel|burger bun)/, 'Brötchen'],
                [/(kuchen|donut|torte|stollen|plunder|schnecke|berliner|streusel|gebaeck|tarte|muffin|kranz|zopf|hefe)/, 'Kuchen'],
                [/(croissant|gipfel|hoernchen)/, 'Croissant'],
                [/(toast|sandwich)/, 'Toast'],
                [/(teig)/, 'Blätterteig'],
            ],
            default: 'Brot',
        },
        frozen: {
            rules: [
                [/(\beis\b|eis$|eiscreme|ice cream|cremissimo|magnum|pirulo|haagen|dazs|\bcornetto|sorbet|solero|nogger|langnese|schoeller|mousse|dessert)/, 'Eis'],
                [/(pizza|flammkuchen|piccolini|backfrische)/, 'Pizza'],
                [/(pommes|kroketten|kartoffel|rosti|wedges)/, 'Pommes Frites'],
                [/(chicken|haehnchen|nugget|wings|stripes)/, 'Chicken Wings'],
                [/(fisch|lachs|garnele|prawn|gambas|backfisch|schlemmerfilet)/, 'Fisch'],
                [/(gans|ente\b|lamm|kaninchen|braten|keule|haxe|steak|hack)/, 'Fleisch'],
                [/(brot|broetchen|baguette|bagel)/, 'Brötchen'],
                [/(knoedel|kloss)/, 'Knödel'],
                [/(lasagne|pasta|nudel|tortellini|ravioli|gnocchi|spaetzle|risotto)/, 'Italienisches Essen'],
                [/(gemuese|pilz|spinat|erbsen|bohnen|brokkoli|pfanne|rahm)/, 'Gemüse gefroren'],
                [/(suppe|eintopf)/, 'Suppe'],
                [/(curry|tikka|tandoori)/, 'Indisches Essen'],
                [/(thai)/, 'Thai Essen'],
                [/(asia|wok|chinesisch|nasi|bami)/, 'Chinesisches Essen'],
                [/(fertiggericht|gericht|menue|auflauf|bowl)/, 'Italienisches Essen'],
            ],
            default: '',
        },
        grains: {
            rules: [
                [/(spaghetti|penne|fusilli|tagliatelle|pasta|nudel|tortellini|ravioli|maccheroni|spaetzle|ramen)/, 'Nudeln'],
                [/(reis)/, 'Reis'],
                [/(muesli|cerealien|flakes|porridge|knusper)/, 'Müsli'],
                [/(mehl)/, 'Mehl'],
            ],
            default: 'Nudeln',
        },
        sweets: {
            rules: [
                [/(kaffee|espresso|\bcrema\b|cappuccino|nescafe|lavazza|tassimo)/, 'Kaffee'],
                [/(\btee\b|tee$|teekanne)/, 'Tee'],
                [/(tiramisu|mousse|pudding|dessert|panna cotta|gruetze)/, 'Dessert'],
                [/(camembert|mozzarella|kaese|saltletts|salzgebaeck|erdnussflips|tapas)/, 'Snacks'],
                [/(chips|tortilla|knabber|snack|cracker|stange|flips|popcorn|pop corn|bake rolls|brezel|salzig|kroketten|nachos)/, 'Snacks'],
                [/(nuss|nuesse|kerne|mandel|walnuss|erdnuss|cashew|pistazie|haselnuss|trockenfruecht)/, 'Nüsse'],
                [/(keks|cookie|oreo|biscuit|waffel|plaetzchen|spekulatius|bretzeli|butterkeks|lebkuchen|gebaeck)/, 'Kekse'],
                [/(schoko|ferrero|milka|lindt|kinder|riegel|toffifee|knoppers|duplo|rocher|raffaello|praline|konfekt|nougat|truffel|trueffel|mars\b|snickers|twix|kitkat|merci|ritter|storck|choco|toffee|pralin|bar\b|küsschen|kuesschen|mozart|ovomaltine|nutella)/, 'Schokolade'],
            ],
            default: 'Süssigkeiten',
        },
        drinks: {
            rules: [
                [/(kaffee|espresso|\bcrema\b|cappuccino|nescafe|lavazza|tassimo|jacobs)/, 'Kaffee'],
                [/(\btee\b|tee$|teekanne)/, 'Tee'],
                [/(energy|monster|red bull)/, 'Energy Drink'],
                [/(whisk|bourbon|scotch|malt\b|single malt|jack daniel|jameson|tullamore|talisker|hibiki|johnnie)/, 'Whisky'],
                [/(\bgin\b|bombay|gordon)/, 'Gin'],
                [/(\brum\b|bacardi)/, 'Rum'],
                [/(wodka|vodka|absolut|smirnoff)/, 'Wodka'],
                [/(likoer|liqueur|cream\b|schnaps|underberg|asbach|korn\b|brand\b|spirituose|jaegermeister|baileys|ramazzotti|aperol|campari|obstler|doppelkorn|weinbrand|cognac|grappa|ouzo|tequila|amaretto|eierlikoer|spezialitaet|hochprozentig)/, 'Schnaps'],
                [/(sekt|prosecco|champagner|cava|secco|cremant|mumm|rotkaeppchen|freixenet)/, 'Sekt'],
                [/(rotwein|\brot\b|barolo|brunello|bordeaux|nero d|amarone|merlot|cabernet|primitivo|spaetburgunder|zweigelt|valpolicella|rioja|tinto|lemberger|dornfelder|rouge|rosso|shiraz|malbec|chianti|negroamaro|montepulciano)/, 'Rotwein'],
                [/(wein|riesling|burgunder|rose\b|cuvee|spaetlese|veltliner|chardonnay|sauvignon|silvaner|scheurebe|muscat|gris\b|blanc|bianco|moselle|pfalz|rheinhessen|qualitaetswein|gluehwein|glühwein|lugana|vinho|vino|rebsort|weissherbst|souvignier)/, 'Weisswein'],
                [/(bier|pils|weissbier|weizen|lager|helles|beer|radler|salitos|brau|export|bock\b|kellerbier|hefe|bitburger|krombacher|warsteiner|paulaner|franziskaner|erdinger|heineken|carlsberg|becks|beck s|alkoholfrei|schlappeseppel|gusti|kapuziner|moenchshof|freibier|kristall)/, 'Bier'],
                [/(cola|fanta|sprite|mezzo|lift\b|limo|brause|pepsi|7up|schwip|mirinda|tonic|bitter lemon|ginger)/, 'Limonade'],
                [/(eistee|ice tea|lipton|nestea)/, 'Eistee'],
                [/(saft|schorle|nektar|hohes c|fruchttiger|multivitamin|granini|valensina|rauch|smoothie|innocent)/, 'Fruchtsaft'],
                [/(wasser|sprudel|quelle|volvic|evian|gerolsteiner|apollinaris|selters|medium|still|naturell)/, 'Mineralwasser'],
            ],
            default: 'Getränke',
        },
        household: {
            rules: [
                [/(batterie|akku\b|knopfzelle)/, 'Batterien'],
                [/(kerze|teelicht|stumpen)/, 'Kerzen'],
                [/(spuelmittel|spuelmaschine|geschirrspuel|somat|finish|calgon|tabs\b|fairy|palmolive spuel)/, 'Geschirrtabs'],
                [/(weichspueler|kuschelweich|softlan|lenor)/, 'Weichspüler'],
                [/(waschmittel|waschpulver|waschgel|waschpads|persil|ariel|vernel|perwoll|coral)/, 'Waschmittel'],
                [/(kuechentuch|kuechenrolle|kuechenpapier|haushaltstuch)/, 'Küchenrolle'],
                [/(blumen|strauss)/, 'Blumen'],
                [/(wc[- ]|toilettenreiniger|wc reiniger|sagrotan|domestos)/, 'Toilettenreiniger'],
                [/(allzweck|reiniger|putz|sidolin|glasreiniger|mr proper|meister proper|swiffer|staubtuch|staubmagnet|schwamm|wischtuch|reinigung|sagrotan|antibakteriell|desinfekt|kalk|backofenreiniger)/, 'Putzmittel'],
                [/(alufolie|backpapier|frischhaltefolie|muellbeutel|muellsaecke|muellsack|serviette)/, '*'],
            ],
            default: '',
        },
        drugstore: {
            rules: [
                [/(proteinriegel|eiweissriegel)/, 'Getreideriegel'],
                [/(deo)/, 'Deo'],
                [/(shampoo)/, 'Shampoo'],
                [/(duschgel|duschbad|dusche|shower)/, 'Duschgel'],
                [/(zahnpasta|zahncreme|zahnputz)/, 'Zahnpasta'],
                [/(zahnbuerste)/, 'Zahnbürsten'],
                [/(seife|handwasch|waschlotion)/, 'Seife'],
                [/(taschentuch|kleenex|tempo\b)/, 'Taschentücher'],
                [/(kosmetiktuch|feuchttuch|reinigungstuch)/, 'Feuchttücher'],
                [/(windel|pampers|pants)/, 'Windeln'],
                [/(binde|slipeinlage|tampon|always|ob\b)/, 'Binden'],
                [/(sonnencreme|sonnenmilch|sonnenschutz)/, 'Sonnencreme'],
                [/(handcreme|handlotion)/, 'Handcreme'],
                [/(bodylotion|koerperlotion|koerpermilch|bodymilk|lotion)/, 'Bodylotion'],
                [/(gesichtscreme|tagescreme|nachtcreme|gesichtspflege|serum|anti[- ]?age)/, 'Gesichtscreme'],
                [/(haarspray|haarlack|taft|schwarzkopf got2b)/, 'Haarspray'],
                [/(haargel|haarwachs|stylinggel)/, 'Haargel'],
                [/(spuelung|conditioner|haarkur)/, 'Haarspülung'],
                [/(rasier)/, 'Rasierer'],
                [/(watte)/, 'Wattepads'],
                [/(pflaster)/, 'Pflaster'],
                [/(vitamin|magnesium|calcium|nahrungsergaenz|multivitamin)/, 'Vitamine'],
                [/(lippenpflege|lippenstift|labello)/, 'Lippenpflege'],
                [/(nagellack)/, 'Nagellack'],
                [/(mundspuel|mundwasser|listerine)/, 'Mundspülung'],
            ],
            default: '',
        },
        pets: {
            rules: [
                [/(katzenstreu|streu\b)/, 'Katzenstreu'],
                [/(katzensnack|dreamies|leckerli.*katze|katzenleckerli)/, 'Katzensnack'],
                [/(hundesnack|hundeleckerli|kaustange|pedigree dentastix|dentastix)/, 'Hundesnack'],
                [/(katze|whiskas|sheba|felix|purina gourmet|gourmet gold|gourmet perle|gourmet mon petit|kitekat|miamor|cat\b)/, 'Katzenfutter'],
                [/(hund|pedigree|beneful|chappi|cesar|dog\b|wow )/, 'Hundefutter'],
                [/(vogel|wellensittich|meise|kanarien)/, 'Vogelfutter'],
                [/(fischfutter|aquarium|zierfisch)/, 'Fischfutter'],
            ],
            default: '',
        },
        garden: {
            rules: [
                [/(duenger)/, 'Dünger'],
                [/(blumenerde|erde\b|substrat)/, 'Blumenerde'],
                [/(holzkohle|briketts|grillkohle)/, 'Holzkohle'],
                [/(pflanze|saat|samen|zwiebelblume)/, 'Pflanzen'],
                [/(topf|toepfe|pflanzgefaess|uebertopf)/, 'Töpfe'],
            ],
            default: '',
        },
    };

    const FOLD_FROM = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', é: 'e', è: 'e', î: 'i', ï: 'i', ô: 'o', â: 'a', ç: 'c', ñ: 'n', ó: 'o', á: 'a' };
    const foldText = t =>
        String(t)
            .toLowerCase()
            .replace(/[äöüßéèîïôâçñóá]/g, c => FOLD_FROM[c])
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();

    /**
     * The item of the catalog for a word that ends with it ("Rinderhackfleisch", "Zitronen", "Eisbergsalat"). Only items of the
     * section of the group, the longest item wins.
     *
     * @param {string} group group of the offer
     * @param {string} name name of the offer
     * @param {string[]} catalog names of the catalog
     * @returns {string} item or empty
     */
    function tailItem(group, name, catalog) {
        const items = (GROUP_ITEMS[group] || '').split('|').filter(i => i && !/\s/.test(i) && i.length >= 4);
        const words = String(name)
            .split(/[\s\-/,]+/)
            .map(foldText)
            .filter(Boolean);
        for (let i = words.length - 1; i >= 0; i--) {
            let best = '';
            for (const item of items) {
                const f = foldText(item);
                const w = words[i];
                const sf = f.replace(/(en|n|e|s)$/, '');
                const hit = w.endsWith(f) || (sf.length >= 4 && w.replace(/(en|n|e|s)$/, '').endsWith(sf));
                if (hit && item.length > best.length) {
                    best = item;
                }
            }
            if (best) {
                return catalog.find(c => String(c).toLowerCase() === best.toLowerCase()) || '';
            }
        }
        return '';
    }

    /**
     * @param {string} group group of the offer (from the category of the shop)
     * @param {string} name name of the offer
     * @param {string[]} catalog names of the catalog
     * @returns {string} item of the catalog in the section of the group, empty when none fits
     */
    function groupItem(group, name, catalog) {
        const def = GROUP_RULES[group];
        if (!def) {
            return '';
        }
        const has = n => (n && catalog.find(c => String(c).toLowerCase() === n.toLowerCase())) || '';
        if (group === 'dairy') {
            const d = dairyHead(name, catalog);
            if (d === null) {
                return '';
            }
            if (d) {
                return d;
            }
        }
        const groups = [group, ...(SECOND[group] || [])];
        for (const g of groups) {
            const t = tailItem(g, name, catalog);
            if (t) {
                return t;
            }
        }
        const f = foldText(name);
        for (const g of groups) {
            for (const [re, target] of GROUP_RULES[g].rules) {
                if (re.test(f)) {
                    if (target === '*') {
                        const w = f.split(' ').find(x => re.test(x)) || '';
                        const t = tailItem('household', w, catalog) || has('Küchenrolle');
                        return t;
                    }
                    if (has(target)) {
                        return has(target);
                    }
                }
            }
        }
        return has(def.default);
    }

    /**
     * @param {string} group group of the offer
     * @param {string} item item of the catalog
     * @returns {boolean} false when the item belongs to the section of another group
     */
    function itemFits(group, item) {
        const own = NAME_KEY[String(item).toLowerCase()];
        if (!own || !GROUP_ITEMS[group] || own === group) {
            return true;
        }
        return String(GROUP_ALSO[group] || '')
            .split('|')
            .some(a => a.toLowerCase() === String(item).toLowerCase());
    }

    /** Groups that the category of a shop does not settle ("Kühlregal", "Frühstück", unknown categories): the name may say more. */
    const WEAK_GROUPS = ['pantry', 'other', 'season'];

    /**
     * The second look at an offer of a weak group: a word of the name that stands alone as an item of the Bring! catalog
     * ("MEGGLE Feine Butter") tells the section. "Buttercroissant" has no such word. Several words from different sections
     * ("Champignons mit Frischkäse") decide nothing.
     *
     * @param {string} name name of the offer
     * @param {string[]} catalog names of the Bring! catalog
     * @returns {string} id of the group of the section, empty when the name does not say
     */
    function catalogGroup(name, catalog) {
        if (!Array.isArray(catalog) || !catalog.length) {
            return '';
        }
        const found = new Set();
        const words = String(name)
            .split(/[\s\-/,]+/)
            .map(clean)
            .filter(Boolean);
        const single = new Map();
        for (const e of catalogIndex(catalog)) {
            if (e.bw.length === 1) {
                single.set(e.bw[0], e.base);
            }
        }
        for (const w of words) {
            const item = single.get(w);
            if (item && NAME_KEY[item.toLowerCase()]) {
                found.add(NAME_KEY[item.toLowerCase()]);
            }
        }
        const c = catalogSplit(name, catalog, true);
        if (c && NAME_KEY[c.name.toLowerCase()]) {
            found.add(NAME_KEY[c.name.toLowerCase()]);
        }
        return found.size === 1 ? [...found][0] : '';
    }

    /**
     * @param {unknown} text name of the offer
     * @param {unknown} [mark] brand the shop gives for the offer ("marke")
     * @param {unknown} [learned] brands of the own products
     * @param {string[]} [catalog] names of the Bring! catalog: the name is taken from it, what is left goes first into the note
     * @param {{ brand?: boolean, rest?: boolean, group?: string }} [opts] brand: false keeps brand and label in the name, rest: false takes the catalog only for a whole match, group: 'dairy' lets a dairy offer find its item by the end of the word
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
        let c = catalog && catalogSplit(r.name, catalog, o.rest !== false);
        // a weak group ("Kühlregal") takes the section of an item that stands alone in the name
        const group = catalog && WEAK_GROUPS.includes(o.group) ? catalogGroup(r.name, catalog) || o.group : o.group;
        // an item of another section is no hit: "Müller Milch Reis" in the dairy products is not rice
        if (c && group && !itemFits(group, c.name)) {
            c = null;
        }
        if (!c && catalog && group && (group === 'dairy' || o.rest !== false)) {
            const item = groupItem(group, r.name, catalog);
            if (item) {
                return { name: item, note: [r.name, r.note].filter(Boolean).join(' · ') };
            }
        }
        if (!c || (c.name === r.name && !c.note)) {
            return r;
        }
        return { name: c.name, note: [c.note, r.note].filter(Boolean).join(' · ') };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { splitOfferName, catalogSplit, catalogGroup };
    } else {
        root.splitOfferName = splitOfferName;
        root.catalogSplit = catalogSplit;
        root.catalogGroup = catalogGroup;
    }
})(typeof window !== 'undefined' ? window : globalThis);

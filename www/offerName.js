/* Name eines Angebots für die Einkaufsliste: "K-PURLAND Hähnchen-Oberkeulenfleisch »Pollo Fino«" wird zu
   Name "Hähnchen-Oberkeulenfleisch" und Notiz "K-PURLAND »Pollo Fino«". Marke (Wörter in Großbuchstaben am Anfang)
   und Bezeichnung in Anführungszeichen kommen in die Notiz. Läuft im Browser und im Adapter. */
(function (root) {
    // capital words that are no brand
    const NOT_BRAND = new Set(['BIO', 'XXL', 'XL', 'XS', 'TK', 'LED', 'USB', 'UHT', 'MHD', 'SB', 'PET', 'DVD', 'TV']);
    const QUOTED = /(»[^«»]{1,40}«|„[^“”„]{1,40}[“”]|“[^“”]{1,40}”|"[^"]{1,40}")/;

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
     * @returns {{ name: string, note: string }} name for the list and note with brand and quoted label, the note is empty when nothing is split off
     */
    function splitOfferName(text, mark) {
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
        }
        let tail = words.slice(n).join(' ');
        let brand = words.slice(0, n).join(' ');
        // the own brand of REWE: "REWE Beste Wahl Paprika Mix"
        const own = brand === 'REWE' ? tail.match(/^(Beste Wahl|Feine Welt|to go)\s+(?=\S)/i) : null;
        if (own) {
            brand = `${brand} ${own[1]}`;
            tail = tail.slice(own[0].length);
        }
        const name = tail.replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '');
        if (!name) {
            return { name: full, note: '' };
        }
        return { name, note: [brand, label].filter(Boolean).join(' ') };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { splitOfferName };
    } else {
        root.splitOfferName = splitOfferName;
    }
})(typeof window !== 'undefined' ? window : globalThis);

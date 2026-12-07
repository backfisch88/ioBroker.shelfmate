'use strict';

/**
 * "All offers": the offers of every shop in one list, with common groups instead of the different categories
 * of the shops, and the suggestion of a search text when an offer is linked to a product.
 */

const { norm, parseExpression, matchesPlan, regexText, splitQuery, hasRegex } = require('./offerSyntax');
const { compileRegex, whereOf } = require('./offerMatch');
const { prepareQuery } = require('./offerRules');

/** Common groups, the first one that fits wins. Words are matched in the normalized category and name. */
const GROUPS = [
    {
        id: 'fruitVeg',
        label: 'Obst & Gemüse',
        re: /\b(obst|gemuese|pflanzen|salat|kartoffel|frische[rs]? obst|tomate|apfel|banane|amaryllis|blume|zauberstern|schnittgruen|strauss|nelken|katzengras|bepflanzt|paprika|broccoli|heidelbeere|zwiebel|karotte|gurke|zitrone|orange|clementine)/,
    },
    {
        id: 'meatFish',
        label: 'Fleisch & Fisch',
        re: /\b(fleisch|gefluegel|wurst|aufschnitt|fisch|schinken|hack|steak|salami|ente\b|forelle|makrele|lachs|rinder|haehnchen|huhn|kebap|roulade|bauchscheibe|schnitzel|kotelett|garnele|prawn|gans\b|kaninchen|burger|bratwurst|metzgerei|meer bar|braten|rippe|jungbullen|dorade|rotbarsch|hering)/,
    },
    {
        id: 'dairy',
        label: 'Milch & Käse',
        re: /\b(molkerei|milch|kaese|joghurt|butter|eier|quark|sahne|fette|margarine|cheddar|gouda|mozzarella|frischkaese|skyr|pudding|froop|actimel|kefir|camembert|parmesan|emmentaler)/,
    },
    { id: 'bakery', label: 'Brot & Gebäck', re: /\b(brot|backwaren|broetchen|baeckerei|toast|kuchen)/ },
    {
        id: 'frozen',
        label: 'Fertig- & Tiefkühlprodukte',
        re: /\b(tiefkuehl|tk |eiscreme|speiseeis|pizza|eis\b|frosta|iglo|frozen|magnum|fertiggericht|langnese|cremissimo)/,
    },
    {
        id: 'drinks',
        label: 'Getränke',
        re: /\b(getraenke|bier|wein|spirituosen|saft|wasser|sekt|limo|cola|schorle|whisky|whiskey|vodka|wodka|likoer|weissbier|pils|radler|eistee|energy|erfrischungsgetraenk|volvic|mineralwasser|prosecco|gin\b|rum\b|qualitaetswein|rotwein|weisswein|bianco|rosso|rouge|blanc de blancs|budweiser|budvar|alkoholfrei|drink|trinkmahlzeit|aperitiv|rioja|reserva|riesling|chardonnay|merlot)/,
    },
    {
        id: 'sweets',
        label: 'Snacks & Süßwaren',
        re: /\b(kaffee|tee|suess|knabber|schokolade|gebaeck|snack|chips|bonbon|praline|popcorn|haribo|merci|dickmann|nimm2|lachgummi|gummi|riegel|kinder ?(bueno|riegel|schoko|country|maxi|happy)|mixed minis|cashew|nuesse|erdnuss|nutella|nuss nugat|keks|kakao|schofrulade|minis\b|heissgetraenk|espresso|cappuccino|lavazza|prodomo|dallmayr|nescafe|oreo|doppelkeks|crema\b)/,
    },
    {
        id: 'grains',
        label: 'Getreideprodukte',
        re: /\b(nudel|reis|muesli|cerealien|teigwaren|gnocchi|pasta|mehl|weetabix|haferflocken|cornflakes|couscous|bulgur|porridge)/,
    },
    {
        id: 'pantry',
        label: 'Zutaten & Gewürze',
        re: /\b(grundnahrung|konserven|feinkost|vorrat|konserve|gewuerz|oel|essig|zucker|oliven|konfituere|marmelade|honig|aufstrich|saucen|sauces|suppe|ketchup|hummus|mus\b|saaten|bowl|matcha|bistro|rusti|zum kochen|einfach schnell|backen|verfeinern|fruehstueck|backmischung|passata|senf|mayonnaise|pasteten|ragout|fonds|wuerzmischung|terrine|pflaumen|schattenmorellen|pillows|kuehlregal|vegan|haltbare)/,
    },
    {
        id: 'pets',
        label: 'Tierbedarf',
        re: /\b(tiernahrung|tierbedarf|tierzubehoer|tier\b|tiere\b|katze|katzen|hund\b|hunde|futter|streu|whiskas|pedigree|sheba|kitekat|vogel|nager)/,
    },
    {
        id: 'drugstore',
        label: 'Pflege & Gesundheit',
        re: /\b(drogerie|koerperpflege|kosmetik|hygiene|baby|haarpflege|zahn|shampoo|duschgel|deo\b|apotheke|gesundheit|vitamin|pflege)/,
    },
    {
        id: 'garden',
        label: 'Baumarkt & Garten',
        re: /\b(garten|baumarkt|werkzeug|heimwerk|bohrer|akkuschrauber|schrauben|duebel|farbe\b|lack\b|duenger|blumenerde|rasen|leiter\b|gartengeraet)/,
    },
    {
        id: 'household',
        label: 'Haushalt',
        re: /\b(heim|haus\b|kueche|reinigung|wasch|elektro|buero|medien|bekleidung|auto|freizeit|spiel|non food|deko|geschirr|spuel|reiniger|tabs\b|somat|fairy|swiffer|leifheit|wohnen|socken|batterien|muellbeutel|schnellkochtopf|punch|spielzeug|kindermode|damenmode|herrenmode|badezimmer|elektronik|weihnachtsdeko)/,
    },
    { id: 'season', label: 'Saison', re: /\b(weihnacht|ostern|saison|grill|halloween|advent)/ },
];
const OTHER = { id: 'other', label: 'Sonstiges' };

/** The order of the groups in the app: the categories of Bring! in the order of its sorting, then the groups Bring! has no category for. */
const DISPLAY_ORDER = [
    'fruitVeg',
    'sweets',
    'meatFish',
    'bakery',
    'dairy',
    'pantry',
    'grains',
    'frozen',
    'drinks',
    'household',
    'drugstore',
    'pets',
    'garden',
    'season',
];

/** Themes of the shops that bring together the best offers: "Highlights der Woche", "Unsere Knüller", "Knaller!" ... */
const HIGHLIGHT_RE = /knueller|knaller|highlight|beste preise|card xtra|app preise|wochenangebote|top angebot/;

const MAX_OFFERS = 6000;
const STOP = new Set([
    'oder',
    'und',
    'mit',
    'ohne',
    'je',
    'der',
    'die',
    'das',
    'den',
    'dem',
    'versch',
    'verschiedene',
    'sorten',
    'sorte',
    'div',
    'pro',
    'von',
    'ca',
    'fett',
    'tr',
    'packg',
    'packung',
]);

/**
 * @param {unknown} s text
 * @returns {string} lower case, umlauts written as ae, oe, ue, single spaces (so "Käse" and "Kaese" are the same)
 */
function fold(s) {
    return String(s === undefined || s === null ? '' : s)
        .toLocaleLowerCase('de-DE')
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue')
        .replace(/ß/g, 'ss')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

const COFFEE_RE = /\b\w*(kaffee|espresso|cappuccino|nescafe|lavazza|dallmayr|prodomo|crema|tee)\b/;

/** Words in the name that decide the group, whatever the category of the shop says (the frozen category stays as it is). */
const NAME_FIRST = [
    // "Pizza Sauce", "Pizzasoße" are not frozen pizza
    { id: 'pantry', re: /\b\w*(sosse|sauce|ketchup|dressing|pesto)\b/ },
    // dough from the fridge is not frozen pizza
    { id: 'bakery', re: /\b\w*(teig|teige)\b/ },
    { id: 'sweets', re: /\b\w*(sticks|stangen|cracker|chips|flips|snack|snacks)\b/ },
];

/**
 * @param {string} name folded name of the offer
 * @returns {string[]} the words of the name and the ends of longer compound words ("steinofenpizza" also gives "pizza")
 */
function wordParts(name) {
    const out = [];
    for (const t of name.split(' ').filter(Boolean)) {
        out.push(t);
        for (let i = 1; t.length - i >= 5; i++) {
            out.push(t.slice(i));
        }
    }
    return out;
}

/**
 * @param {string[]} categories categories of the offer in the shop
 * @param {string} name name of the offer
 * @returns {{ id: string, label: string }} the common group
 */
function groupOf(categories, name) {
    const cat = fold((categories || []).join(' '));
    const n = fold(name);
    const frozen = GROUPS.find(g => g.id === 'frozen');
    if (!frozen.re.test(cat)) {
        for (const r of NAME_FIRST) {
            if (r.re.test(n)) {
                return GROUPS.find(g => g.id === r.id);
            }
        }
    }
    // the shop's own category first, so "Molkereiprodukte, Fette" is not taken for a drink because of "Milch" in the name
    for (const g of GROUPS) {
        if (g.re.test(cat)) {
            return g;
        }
    }
    // coffee and tea are drinks (a mixed category with sweets stays as it is)
    if (!/suess|knabber|gebaeck/.test(cat) && COFFEE_RE.test(n)) {
        return GROUPS.find(g => g.id === 'drinks');
    }
    // pizza is frozen pizza, also when a word like "Salami" in the name would fit another group
    if (/pizza/.test(n)) {
        return frozen;
    }
    const parts = wordParts(n);
    for (const g of GROUPS) {
        if (g.re.test(`${cat} ${n}`) || parts.some(w => g.re.test(w))) {
            return g;
        }
    }
    return OTHER;
}

const FOOD = new Set(['fruitVeg', 'meatFish', 'dairy', 'bakery', 'frozen', 'drinks', 'sweets', 'grains', 'pantry']);
const NON_FOOD = new Set(['drugstore', 'pets', 'garden', 'household']);
/** Flowers and plants stand in the group of fruit and vegetables but are no food ("Blumenkohl" is). */
const PLANT_RE = new RegExp(
    [
        'blume(?!nkohl)',
        // the garden brand of ALDI
        '\\bgardenline\\b',
        '\\b\\w*(pflanze|amaryllis|zauberstern|weihnachtsstern|christrose|christbaum|nordmanntanne|orchidee|phalaenopsis)',
        '\\b\\w*(tulpe|narzisse|hyazinthe|primel|nelken|strauss|schnittgruen|katzengras|bepflanzt|mistel|helleborus)',
        '\\b\\w*(kalanchoe|philodendron|anthurie|azalee|alpenveilchen|zyklame|cyclamen|sukkulente|monstera|calathea)',
        '\\b\\w*(chrysantheme|hortensie|bonsai)',
        // whole words only: "Kaktusfeige" is a fruit
        '\\b(farn|ficus|ilex|kaktus|kakteen|rosen)\\b',
    ].join('|'),
);

/**
 * @param {string} group id of the common group
 * @param {string} name name of the offer
 * @param {string[]} [categories] categories of the offer in the shop
 * @returns {'food' | 'nonfood' | ''} food or not, empty when the group does not say ("Sonstiges", "Saison")
 */
function kindOf(group, name, categories) {
    if (group === 'fruitVeg' || group === 'other' || group === 'season') {
        const cat = fold((categories || []).join(' '));
        // a category of its own for plants, not the common one "Obst, Gemüse, Pflanzen"
        const plantsOnly = /blume(?!nkohl)|pflanze/.test(cat) && !/obst|gemuese|salat/.test(cat);
        if (plantsOnly || PLANT_RE.test(fold(name))) {
            return 'nonfood';
        }
    }
    if (FOOD.has(group)) {
        return 'food';
    }
    return NON_FOOD.has(group) ? 'nonfood' : '';
}

/**
 * Key of an offer, the same offer from several data points counts once. The start day is not part of it:
 * a shop may list the same offer twice with different starts (for example Monday and Thursday).
 *
 * @param {{ name: string, description: string, price: number | null, card?: number | null, cardOnly?: boolean, until: string }} o offer
 * @returns {string} key
 */
function keyOf(o) {
    return `${norm(o.name)}|${norm(o.description).slice(0, 100)}|${o.price}|${o.card ?? ''}|${o.cardOnly ? 1 : 0}|${o.until}`;
}

/**
 * Short hash for the app, so an offer can be named in a command without sending its whole text.
 *
 * @param {string} text key
 * @returns {string} 8 hex digits
 */
function shortHash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * The offers of all shops that are on or start later. Offers that are over are left out.
 *
 * @param {{ label: string, offers: object[] }[]} sources saved offers by data point
 * @param {string} today YYYY-MM-DD
 * @param {{ id: string, fits: (o: object) => boolean }[]} [matchers] the searches of the products, to show which offers are linked
 * @returns {{ updated: string, today: string, groups: { id: string, label: string }[], shops: string[], offers: object[] }} the list for the app
 */
function browse(sources, today, matchers = []) {
    const seen = new Map();
    const shops = [];
    for (const s of sources) {
        if (!shops.includes(s.label)) {
            shops.push(s.label);
        }
        for (const o of s.offers) {
            if (seen.size >= MAX_OFFERS) {
                break;
            }
            if (o.until && o.until < today) {
                continue;
            }
            const key = keyOf(o);
            const old = seen.get(key);
            // with several markets the offer says which of them have it
            const where = whereOf(s, o);
            if (old) {
                for (const name of where) {
                    if (!old.markets.includes(name)) {
                        old.markets.push(name);
                    }
                }
                if (!old.image && o.image) {
                    old.image = o.image;
                }
                // the same offer listed twice: it counts from the earlier start
                if (o.from && (!old.from || o.from < old.from)) {
                    old.from = o.from;
                    old.upcoming = o.from > today;
                }
                continue;
            }
            const g = groupOf(o.categories, o.name);
            seen.set(key, {
                id: shortHash(`${s.label}|${key}`),
                store: s.label,
                markets: where,
                product: o.name,
                description: String(o.description || '').slice(0, 160),
                price: o.price,
                card: o.card,
                cardOnly: !!o.cardOnly,
                bonus: o.bonus || null,
                from: o.from,
                until: o.until,
                unit: o.unit,
                multi: !!o.multi,
                discount: o.discount,
                image: o.image,
                limited: !!o.limited,
                ...(o.brand ? { brand: o.brand } : {}),
                group: g.id,
                kind: kindOf(g.id, o.name, o.categories),
                highlight: HIGHLIGHT_RE.test(fold((o.categories || []).join(' '))),
                upcoming: !!(o.from && o.from > today),
                linked: matchers.filter(m => m.fits(o)).map(m => m.id),
            });
        }
    }
    shops.sort((x, y) => x.localeCompare(y, 'de'));
    const offers = [...seen.values()];
    // an offer that every chosen market has says so instead of naming them all
    const count = new Map(sources.map(s => [s.label, s.marketCount || 0]));
    for (const o of offers) {
        if (!o.markets.length) {
            delete o.markets;
        } else if (o.markets.length >= count.get(o.store)) {
            o.allMarkets = true;
            o.markets = [];
        }
    }
    const used = new Set(offers.map(o => o.group));
    const rank = id => (DISPLAY_ORDER.includes(id) ? DISPLAY_ORDER.indexOf(id) : DISPLAY_ORDER.length);
    const groups = [...GROUPS, OTHER]
        .filter(g => used.has(g.id))
        .sort((a, b) => rank(a.id) - rank(b.id))
        .map(g => ({ id: g.id, label: g.label }));
    return { today, groups, shops, offers };
}

/**
 * @param {string} text offer name
 * @returns {string[]} the words that describe the product (brand and kind), at most four
 */
function keyWords(text) {
    const cut = String(text || '')
        .split(/[,(;]/)[0]
        .replace(/&#x2028;|[\u2028\u2029]/g, ' ');
    const out = [];
    for (const raw of cut.split(/[^\p{L}\p{N}-]+/u)) {
        const w = raw.replace(/^-+|-+$/g, '');
        if (w.length < 3 || /\d/.test(w) || STOP.has(norm(w))) {
            continue;
        }
        if (!out.some(x => norm(x) === norm(w))) {
            out.push(w);
        }
        if (out.length === 4) {
            break;
        }
    }
    return out;
}

/**
 * @param {string} q search text of a product
 * @param {{ name: string, description: string }} offer offer
 * @returns {boolean} true when the search finds the offer
 */
function finds(q, offer) {
    const query = prepareQuery(q);
    const re = compileRegex(query);
    if (re) {
        return re.test(regexText(offer));
    }
    const plan = parseExpression(query);
    const name = norm(offer.name);
    const description = norm(offer.description);
    return matchesPlan(plan, { name, description, both: `${name} ${description}` });
}

/**
 * Suggests the search text for an offer: the words of its name. The text is checked against the offer itself.
 *
 * @param {{ name: string, description?: string }} offer offer
 * @returns {string} search text, empty when no text finds the offer
 */
function suggestQuery(offer) {
    const words = keyWords(offer.name);
    for (const n of [words.length, 3, 2, 1]) {
        const q = words.slice(0, n).join(' ');
        if (q && finds(q, { name: offer.name, description: offer.description || '' })) {
            return q.toLowerCase();
        }
    }
    return '';
}

/**
 * Puts a new search text into the search of a product: as another way to find it ("a | b"). A text that is
 * already in there stays as it is. Next to a regex the text becomes another alternative ("regex:/…/i | b"), the
 * regex is not replaced.
 *
 * @param {string} current search text of the product, may be empty
 * @param {string} add the new search text
 * @returns {string} the search text for the product
 */
function addQuery(current, add) {
    const old = String(current || '').trim();
    const extra = String(add || '').trim();
    if (!old) {
        return extra;
    }
    if (!extra || hasRegex(extra)) {
        return old;
    }
    const parts = hasRegex(old)
        ? (splitQuery(old) || []).filter(x => x.kind === 'text').map(x => norm(x.text))
        : old.split('|').map(x => norm(x));
    if (parts.includes(norm(extra))) {
        return old;
    }
    return `${old} | ${extra}`;
}

module.exports = { fold, GROUPS, groupOf, kindOf, keyOf, browse, keyWords, suggestQuery, addQuery, finds };

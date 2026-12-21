/**
 * The prompt members copy into an AI assistant together with a photo of a grocery receipt. The answer is
 * read by domain/receiptImport.ts. In English, like the other prompts; product names come in both languages.
 */
import { AISLES } from '../../domain/aisles';
import { RECEIPT_FORMAT } from '../../domain/receiptImport';

const EXAMPLE = `{
  "format": "${RECEIPT_FORMAT}",
  "status": "ok",
  "store": { "chain": "BILLA", "branch": "BILLA Neubaugasse", "address": "Neubaugasse 1", "postcode": "1070", "city": "Wien", "country": "AT" },
  "date": "2026-12-19",
  "currency": "EUR",
  "total": 12.83,
  "items": [
    { "text": "JA NAT BIO TOFU 250G", "kind": "product", "name": { "de": "Bio-Tofu natur", "en": "Organic tofu, plain" }, "brand": "Ja! Natürlich", "size": 250, "unit": "g", "qty": 2, "price": 2.29, "lineTotal": 4.58, "generic": "tofu", "aisle": "legumes" },
    { "text": "BANANEN", "kind": "product", "name": { "de": "Bananen", "en": "Bananas" }, "loose": true, "qty": 0.834, "price": 1.99, "lineTotal": 1.66, "generic": "bananas", "aisle": "fruit" },
    { "text": "CL EIER FREIL. 10ST", "kind": "product", "name": { "de": "Freilandeier", "en": "Free-range eggs" }, "brand": "Clever", "size": 10, "unit": "piece", "qty": 1, "price": 2.99, "regular": 3.49, "lineTotal": 2.99, "generic": "egg", "aisle": "dairy" },
    { "text": "SPUELMITTEL 500ML", "kind": "product", "name": { "de": "Spülmittel", "en": "Washing-up liquid" }, "size": 500, "unit": "ml", "qty": 1, "price": 1.49, "lineTotal": 1.49, "aisle": "household" },
    { "text": "PFAND", "kind": "deposit", "lineTotal": 0.75 },
    { "text": "TRAGETASCHE", "kind": "bag", "lineTotal": 0.30 },
    { "text": "BONUS -25%", "kind": "discount", "lineTotal": -0.94 }
  ]
}`;

const RULES = `Rules:
- One entry in "items" per line of the receipt, in the order printed. "text": the line exactly as printed (product part only, without price columns).
- "kind": "product" for anything bought (food, drinks, household, drugstore items); "deposit" (Pfand, also deposit returns as negative), "bag", "fee", "discount" (only discounts that are NOT printed directly under one product), "payment" or "other" for lines that are not a product.
- A discount printed directly under a product (e.g. "Aktion -0,50", "jö Bonus -25%", "Rabatt") belongs to that product: put the price actually paid per pack into "price" and the price before the discount into "regular". Do not list it as its own line.
- "qty": number of packs bought (e.g. "2 x 2,29" → qty 2, price 2.29). For goods sold by weight ("0,834 kg x 1,99 EUR/kg"): "loose": true, "qty": the weight in kg, "price": the price per kg.
- "price": the price per pack (per kg if loose) as a number with a decimal point (2.29, not "2,29"). "lineTotal": the amount printed for the line.
- "name": a clear product name in German and English, with the variety (e.g. "Vollmilch 3,5 %", "Bio-Tofu natur", "Basmatireis"); expand receipt abbreviations; no brand or pack size in the name.
- "brand": the brand, also store brands (e.g. Clever, S-Budget, Ja! Natürlich, Spar Natur*pur, Milfina, Rewe Bio); leave it out for unbranded goods such as loose fruit and vegetables.
- "size" + "unit": the pack size, with unit one of g, kg, ml, l, piece (e.g. 250 g, 1 l, 10 piece). Take it from the receipt text or from your knowledge of the product; leave both out if unknown. Not for loose goods.
- "generic": the plain English food name as in a nutrition database (USDA style), e.g. "tofu", "milk, whole", "rice, basmati", "bananas"; leave it out for non-food.
- "aisle": one of ${AISLES.join(' ')}.
- "store": "chain" as written on the receipt (e.g. BILLA, BILLA PLUS, SPAR, EUROSPAR, INTERSPAR, HOFER, LIDL, PENNY, MPREIS, dm, REWE, EDEKA, ALDI SÜD), the branch name and its address, postcode, city and "country" (ISO 3166 code, e.g. AT, DE).
- "date": the day of purchase as YYYY-MM-DD. "currency": ISO 4217 code (e.g. EUR, CHF). "total": the total to pay.
- Check that the line totals (with deposits, bags and separate discounts) add up to "total".
- If the image is not a shopping receipt, answer with {"format": "${RECEIPT_FORMAT}", "status": "not_a_receipt"}; if you cannot read it, with "status": "unreadable". Never invent lines or prices.
- Plain JSON: double quotes, no comments, no trailing commas. Answer with this one JSON object in a code block and no other text.`;

export function receiptPrompt(): string {
  return `You help a small group of friends compare grocery prices in their app MolEats.

Task: Read the shopping receipt in the photo(s) I attach to this message and convert it into the format below.

Answer format:
${EXAMPLE}

${RULES}`;
}

export function receiptFixPrompt(): string {
  return `Your answer could not be read. Please send it again as ONE JSON object in the format "${RECEIPT_FORMAT}" exactly as described before, in a code block, without any other text. Use double quotes and no comments.`;
}

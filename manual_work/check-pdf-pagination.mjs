import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const quote = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
const printing = readFileSync(new URL('../public/js/printing.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../public/styles/styles.css', import.meta.url), 'utf8');

assert.match(quote, /class="quotation-table"/);
assert.match(quote, /class="pdf-service-row"/);
assert.doesNotMatch(quote, /<strong>Equipment:<\/strong>/);
assert.match(quote, /<tfoot>/);
assert.match(quote, /class="quotation-terms"/);
assert.match(printing, /repeatsTableHeader/);
assert.match(printing, /repeatedEquipmentHeader/);
assert.match(printing, /Never cut through a quotation table row/);
assert.match(printing, /longQuotationTable && termsTopPx/);
assert.match(styles, /display: table-header-group/);

console.log('Multi-page quotation pagination wiring verified.');

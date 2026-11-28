const test = require('node:test');
const assert = require('node:assert');
const { parseCommand, transliterate, nameKey, extractAmount, tokenize } = require('../server/parser');

const cases = [
  // [spoken text, intent, amount, nameKey of]
  ['Ramesh ko 200 udhaar diye', 'credit', 200, 'Ramesh'],
  ['Ramesh ne 100 rupaye diye', 'payment', 100, 'Ramesh'],
  ['रमेश को 200 रुपये उधार दिए', 'credit', 200, 'Ramesh'],
  ['रमेश ने ₹150 जमा किए', 'payment', 150, 'Ramesh'],
  ['Sunita ko 50 rupaye ka doodh diya', 'credit', 50, 'Sunita'],
  ['Sharma ji ke khaate mein do sau likho', 'credit', 200, 'Sharma'],
  ['Sharma ji ne dedh sau lautaye', 'payment', 150, 'Sharma'],
  ['Pappu 500 ka saaman le gaya', 'credit', 500, 'Pappu'],
  ['Mohan se 300 mile', 'payment', 300, 'Mohan'],
  ['Gave Ramesh 250 on credit', 'credit', 250, 'Ramesh'],
  ['Ramesh paid 100', 'payment', 100, 'Ramesh'],
  ['Geeta ko dhai hazaar udhaar', 'credit', 2500, 'Geeta'],
  ['Anil ko 1,200 rupees udhar', 'credit', 1200, 'Anil'],
  ['सुनीता को पाँच सौ रुपये का राशन दिया', 'credit', 500, 'Sunita'],
  ['Ramesh ka hisaab batao', 'query', null, 'Ramesh'],
  ['रमेश का कितना बाकी है', 'query', null, 'Ramesh'],
  ['sabka total batao', 'summary', null, null],
  ['कुल कितना बाकी है', 'summary', null, null],
  ['galat ho gaya, hata do', 'undo', null, null],
  ['Ramesh ko udhaar diya', 'need_amount', null, 'Ramesh'],
];

for (const [text, intent, amount, who] of cases) {
  test(`parses: ${text}`, () => {
    const r = parseCommand(text);
    assert.strictEqual(r.intent, intent, JSON.stringify(r));
    if (amount !== null) assert.strictEqual(r.amount, amount, JSON.stringify(r));
    if (who) assert.strictEqual(nameKey(r.name), nameKey(who), JSON.stringify(r));
  });
}

test('transliterates Devanagari names to match Latin spelling', () => {
  assert.strictEqual(nameKey('रमेश'), nameKey('Ramesh'));
  assert.strictEqual(nameKey('सुनीता'), nameKey('Sunita'));
  assert.strictEqual(nameKey('Sharma ji'), nameKey('शर्मा'));
  assert.strictEqual(transliterate('१२०'), '120');
});

test('picks up the note after "ka" in both scripts', () => {
  assert.strictEqual(parseCommand('Sunita ko 50 rupaye ka doodh diya').note, 'doodh');
  assert.strictEqual(parseCommand('नरेश को पाँच सौ का राशन दिया').note, 'raashan');
});

test('random speech is not mistaken for a balance check', () => {
  assert.strictEqual(parseCommand('kuch bhi random').intent, 'unknown');
  assert.strictEqual(parseCommand('Ramesh').intent, 'query');
});

test('"do" means two only next to sau/rupaye', () => {
  assert.strictEqual(extractAmount(tokenize('do sau')).value, 200);
  assert.strictEqual(extractAmount(tokenize('Ramesh ko de do')), null);
  assert.strictEqual(extractAmount(tokenize('saade teen sau')).value, 350);
});

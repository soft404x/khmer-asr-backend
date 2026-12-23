import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCode} from '../src/stock-code.js';
import {convertNumbers} from '../src/numbers/convert.js';

test('Khmer, Arabic and mixed digits preserve leading zeros', () => {
  for (const text of ['សូន្យ សូន្យ មួយ ពីរ ប្រាំ','០០១២៥','00125','សូន្យ០មួយ២ប្រាំ។','សូនសូនមួយពីរប្រាំ']) {
    assert.deepEqual(parseCode(text).candidates,['00125']);
    assert.equal(parseCode(text).transcript,text);
    assert.ok(parseCode(text).requiresConfirmation);
  }
});
test('joined and separated words can be ambiguous', () => {
  for (const input of ['ប្រាំមួយ','ប្រាំ មួយ','ប្រាំ\u200bមួយ']) {
    assert.deepEqual(parseCode(input).candidates.sort(),['51','6']);
    assert.deepEqual(parseCode(input,{length:2}).candidates,['51']);
    assert.equal(parseCode(input,{catalog:new Set(['6'])}).status,'catalog_match');
  }
  assert.deepEqual(parseCode('ប្រាំមួយប្រាំពីរប្រាំបីប្រាំបួន',{length:4}).candidates,['6789']);
});
test('do not repair, pad or drop unknown syllables', () => {
  for (const input of ['មួយអ្វីពីរ','12.3','1-2','AB00125']) {
    assert.equal(parseCode(input).status,'unrecognized');
  }
  assert.equal(parseCode('00124',{catalog:new Set(['00125'])}).status,'not_in_catalog');
  assert.equal(parseCode('125',{length:5}).status,'length_mismatch');
  assert.equal(parseCode('ប្រាំមួយ'.repeat(20)).status,'repeat_digits');
});

test('spoken amounts are parsed separately from stock codes', () => {
  const amount = text => parseCode(text).quantities;
  assert.deepEqual(amount('ពាន់ប្រាំរយ'),['1500']);
  assert.deepEqual(amount('មួយពាន់ប្រាំរយ'),['1500']);
  assert.deepEqual(amount('ពីរម៉ឺនប្រាំពាន់បីរយម្ភៃមួយ'),['25321']);
  assert.deepEqual(amount('មួយលាន'),['1000000']);
  assert.deepEqual(amount('ដប់ប្រាំ'),['15']);
  assert.deepEqual(amount('ពីរពាន់ប្រាំ').sort(),['2005','2500']);
  assert.equal(parseCode('ពាន់ប្រាំរយ').status,'quantity');
  assert.equal(parseCode('សូន្យ សូន្យ មួយ ពីរ ប្រាំ').quantities,undefined);
  assert.deepEqual(parseCode('ប្រាំមួយ').candidates.sort(),['51','6']);
});

test('amounts inside sentences become Latin digits', () => {
  const text = input => convertNumbers(input).text;
  assert.equal(text('ខ្ញុំទិញ មួយ ពាន់ ប្រាំ រយ ដុល្លារ'),'ខ្ញុំទិញ 1500 ដុល្លារ');
  assert.equal(text('ទិញ ដប់ប្រាំ និង ម្ភៃ'),'ទិញ 15 និង 20');
  assert.equal(text('មួយ ក្បាល'),'មួយ ក្បាល');
  assert.equal(text('ទីបីបួនពាង្គសមួយប្រាំវ៉ៃ។'),'ទី34ពាង្គស15វ៉ៃ។');
  assert.equal(text('សូន្យ សូន្យ មួយ ពីរ ប្រាំ'),'00125');
  assert.equal(text('ប្រាំមួយប្រាំពីរប្រាំបីប្រាំបួន'),'6789');
  assert.equal(text('ប្រាំ មួយ'),'51');
  assert.equal(text('០០១២៥'),'00125');
  assert.equal(text('មួយ។ពី។បី។បួន។ប្រាំ។'),'12345។');
  assert.equal(text('មួយ, ពីរ, បី'),'123');
  assert.equal(text('ខ្ញុំមកពីភ្នំពេញ'),'ខ្ញុំមកពីភ្នំពេញ');
  assert.equal(text('មួយ។ ក្បាល'),'មួយ។ ក្បាល');
  assert.equal(text('មួយទីបីបួន។'),'1234។');
  assert.equal(text('មួយទីបីបុណ្យភាំ។'),'123បុណ្យភាំ។');
  assert.equal(text('ទីមួយ'),'ទីមួយ');
  assert.equal(text('ទីក្រុងភ្នំពេញ'),'ទីក្រុងភ្នំពេញ');
  assert.equal(text('ទីបីបួន'),'ទី34');
  assert.equal(text('មួយពាន់ទីក្រុង'),'1000ទីក្រុង');
  assert.equal(text('ពីរពាន់ប្រាំ'),'ពីរពាន់ប្រាំ');
  assert.equal(text('សែន'),'សែន');
});

test('malformed number runs are never partly converted', () => {
  for (const input of ['មួនប្រាំប្រាំរយហាសិប។','មួយប្រាំរយហាសិប']) {
    const result = convertNumbers(input);
    assert.equal(result.text,input);
    assert.equal(result.numbers[0].status,'unclear');
    assert.deepEqual(result.numbers[0].suggestions,['1550']);
  }
  assert.equal(convertNumbers('ពីរពាន់ប្រាំ').numbers[0].status,'ambiguous');
});

test('words that only contain a number word are left alone', () => {
  for (const input of ['មួយរយៈពេល','ពីរយៈពេល','ពីរយប់','សិប្បកម្ម','កន្លះ','1.5លាន','១២៣.៥']) {
    assert.deepEqual(convertNumbers(input),{text:input,numbers:[]});
  }
});

test('numerals, teens, halves and billions', () => {
  for (const [input,value] of [
    ['១៥ពាន់','15000'],['15 ពាន់ 5 រយ','15500'],['1000ពាន់','1000000'],
    ['ប្រាំដណ្តប់','15'],['មួយដណ្ដប់','11'],['ពីរពាន់ប្រាំដណ្តប់','2015'],
    ['បីពាន់កន្លះ','3500'],['មួយរយកន្លះ','150'],
    ['មួយពាន់លាន','1000000000'],['មួយពាន់ប្រាំរយលាន','1500000000']
  ]) {
    assert.equal(convertNumbers(input).text,value);
    assert.deepEqual(parseCode(input).quantities,[value]);
  }
});

test('separate numbers are never merged into one', () => {
  assert.equal(convertNumbers('មួយរយ, ពីររយ').text,'100, 200');
  for (const input of ['មួយរយ ពីររយ','5 10 ពាន់','មួយលានដប់សែន','ប្រាំពាន់ពីរលាន']) {
    const {text,numbers} = convertNumbers(input);
    assert.equal(text,input);
    assert.equal(numbers[0].status,'unclear');
    assert.equal(parseCode(input).quantities,undefined);
  }
});

test('likely recognizer mistakes are suggested, not applied', () => {
  for (const [input,suggestions] of [
    ['មួយរយប្រាំសិប',['150']],['មួយពាន់ទីរយ',['1200']],['មួយម៉ឺនពីពាន់',['12000']],
    ['ពីរយ',['200']],['មួយពាន់។ ពីររយ',['1200']],['2ពាន់5',['2005','2500']]
  ]) {
    const {text,numbers} = convertNumbers(input);
    assert.equal(text,input);
    assert.deepEqual(numbers[0].suggestions,suggestions);
  }
});

test('spoken decimals', () => {
  for (const [input,value] of [
    ['ដប់ចុចប្រាំ','10.5'],['ដប់ ចុច ប្រាំ','10.5'],['មួយចុចពីរប្រាំ','1.25'],['សូន្យចុចប្រាំ','0.5'],
    ['មួយចុចសូន្យប្រាំ','1.05'],['ដប់ចុចម្ភៃប្រាំ','10.25'],['១០ចុច៥','10.5'],
    ['មួយពាន់ប្រាំរយចុចប្រាំ','1500.5'],['ប្រាំមួយចុចប្រាំបី','6.8'],
    ['មួយចុចប្រាំលាន','1500000'],['សូន្យចុចប្រាំលាន','500000'],['មួយចុចប្រាំពាន់លាន','1500000000'],
    ['មួយចុចពីរបីបួនប្រាំពាន់','1234.5']
  ]) {
    assert.equal(convertNumbers(input).text,value);
    assert.deepEqual(parseCode(input).quantities,[value]);
    assert.deepEqual(parseCode(input).candidates,[]);
  }
  assert.equal(convertNumbers('តម្លៃ ដប់ចុចប្រាំ ដុល្លារ។').text,'តម្លៃ 10.5 ដុល្លារ។');
  assert.equal(convertNumbers('មួយចុចប្រាំ, ពីរចុចប្រាំ').text,'1.5, 2.5');
});

test('press and unclear decimals are not converted', () => {
  for (const input of ['ចុចមួយ','មួយ, ចុចពីរ','មួយចុចពីរដង','សូមចុចប៊ូតុង','មួយចុច']) {
    assert.deepEqual(convertNumbers(input),{text:input,numbers:[]});
  }
  for (const input of ['មួយចុចប្រាំ ពីរចុចប្រាំ','ដប់ចុចប្រាំរយ','សូន្យសូន្យចុចប្រាំ','មួយចុច ពី']) {
    const {text,numbers} = convertNumbers(input);
    assert.equal(text,input);
    assert.equal(numbers[0].status,'unclear');
  }
});

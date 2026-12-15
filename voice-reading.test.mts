import test from 'node:test';
import assert from 'node:assert/strict';
import {applyReadingDictionary,validReading} from './voice-reading-rules.ts';
test('proper names and longest match',()=>assert.equal(applyReadingDictionary('奈央と日本橋',{奈央:'なお',日本:'にほん',日本橋:'にっぽんばし'}),'なおとにっぽんばし'));
test('numbers and English abbreviations',()=>assert.equal(applyReadingDictionary('12時にDNMS',{ '12時':'じゅうにじ',DNMS:'でぃーえぬえむえす'}),'じゅうにじにでぃーえぬえむえす'));
test('replacement does not cascade',()=>assert.equal(applyReadingDictionary('奈央',{奈央:'なお',なお:'べつ'}),'なお'));
test('valid kana and punctuation',()=>assert.ok(validReading('奈央です。','なおです。')));
test('reject incomplete readings',()=>{for(const v of ['奈央','12じ','DNMS','','   '])assert.equal(validReading('奈央',v),false);});
test('context-dependent readings are both valid',()=>{assert.ok(validReading('生物','せいぶつ'));assert.ok(validReading('生物','なまもの'));});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {basicSpeech} from './basic-speech.ts';
const words=JSON.parse(readFileSync(new URL('./dictionary.json',import.meta.url),'utf8')).words;
const ctx={words,learnedWords:['星庭','星庭'],npcName:'NPC001'};
test('語彙数は辞書と教えられた言葉を区別する',()=>{
 const answer=basicSpeech('何単語君は覚えてる？',ctx);
 assert.match(answer,/辞書には\d+個/);
 assert.match(answer,/教えてもらった言葉は1個/);
 const count=new Set(words.map(w=>w.form.normalize('NFKC').replace(/@NPC\d{3}/gi,'').trim().replace(/[。！？!?]+$/,'').trim()).filter(Boolean)).size;
 assert.ok(answer.includes('辞書には'+count+'個'));
});
test('表記違いと短い会話',()=>{
 assert.match(basicSpeech('君は何語覚えてる？',{...ctx,learnedWords:[]})??basicSpeech('君は何単語覚えてる？',{...ctx,learnedWords:[]}),/辞書/);
 assert.equal(basicSpeech('２＋３は何？',ctx),'5だよ。');
 assert.equal(basicSpeech('君は名前は何？',ctx),'私はNPC001だよ。');
 assert.equal(basicSpeech('未対応の難問について',ctx),null);
});

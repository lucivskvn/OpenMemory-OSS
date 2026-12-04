import assert from 'node:assert/strict';
import test from 'node:test';
import { detect_script, script_of_character } from './script_detection.js';
import { assign_language_confidence, detect_code_switching, detect_language } from './language_detection.js';
import { count_multilingual_tokens, tokenize } from './multilingual_tokenizer.js';
import { deterministic_multilingual_embeddings } from './multilingual_embeddings.js';
import { transliterate, transliteration_aliases } from './transliteration.js';
import { normalize_multilingual_text } from './normalization.js';

test('script_of_character classifies ascii, common, and non-latin scripts', () => {
    assert.equal(script_of_character('a'), 'Latin');
    assert.equal(script_of_character('5'), 'Common');
    assert.equal(script_of_character(' '), 'Common');
    assert.equal(script_of_character('न'), 'Devanagari');
    assert.equal(script_of_character('م'), 'Arabic');
    assert.equal(script_of_character('あ'), 'Hiragana');
    assert.equal(script_of_character('가'), 'Hangul');
    assert.equal(script_of_character('Ж'), 'Cyrillic');
    assert.equal(script_of_character('中'), 'Han');
});

test('detect_script fast-paths pure ascii and reports latin vs unknown', () => {
    const latin = detect_script('Hello World');
    assert.equal(latin.script, 'Latin');
    assert.equal(latin.direction, 'ltr');
    assert.equal(latin.confidence, 1);
    const digits = detect_script('12345 !!!');
    assert.equal(digits.script, 'Unknown');
    assert.equal(digits.confidence, 0);
});

test('detect_script identifies non-latin scripts and rtl direction', () => {
    const hindi = detect_script('नमस्ते दुनिया');
    assert.equal(hindi.script, 'Devanagari');
    assert.equal(hindi.direction, 'ltr');
    const arabic = detect_script('مرحبا بالعالم');
    assert.equal(arabic.script, 'Arabic');
    assert.equal(arabic.direction, 'rtl');
    const mixed = detect_script('hello नमस्ते world مرحبا');
    assert.ok(['Mixed', 'Latin', 'Arabic'].includes(mixed.script));
});

test('detect_language maps scripts to languages and scores latin lexicons', () => {
    assert.equal(detect_language('नमस्ते कैसे हो').language, 'hi');
    assert.equal(detect_language('こんにちは世界').language, 'ja');
    assert.equal(detect_language('안녕하세요').language, 'ko');
    assert.equal(detect_language('Привет мир').language, 'ru');
    const english = detect_language('the user prefers this language for the project');
    assert.equal(english.language, 'en');
    assert.ok(english.confidence > 0.5);
    const spanish = detect_language('el usuario prefiere el idioma del proyecto');
    assert.equal(spanish.language, 'es');
});

test('detect_language distinguishes arabic from urdu and reports mixed scripts', () => {
    assert.equal(detect_language('ہیلو، آپ کیسے ہیں؟').language, 'ur');
    assert.equal(detect_language('مرحبا كيف حالك').language, 'ar');
    const mixed = detect_language('hello नमस्ते world');
    assert.ok(mixed.alternatives.length >= 1);
});

test('assign_language_confidence returns 0 for blank and und', () => {
    assert.equal(assign_language_confidence('', 'en'), 0);
    assert.equal(assign_language_confidence('text', 'und'), 0);
});

test('detect_code_switching segments text by script changes', () => {
    const segments = detect_code_switching('hello नमस्ते world');
    assert.ok(segments.length >= 2);
    assert.equal(segments[0].script, 'Latin');
    assert.ok(segments.some((s) => s.script === 'Devanagari'));
    const single = detect_code_switching('just english text');
    assert.equal(single.length, 1);
});

test('tokenize lowercases and reports positions for latin and cjk text', () => {
    const latin = tokenize('Hello, World!');
    assert.deepEqual(latin.map((t) => t.value), ['hello', 'world']);
    assert.equal(latin[0].start, 0);
    const hindi = tokenize('नमस्ते दुनिया', 'hi');
    assert.ok(hindi.length >= 1);
    assert.equal(hindi[0].language, 'hi');
    assert.equal(count_multilingual_tokens('one two three'), 3);
});

test('deterministic_multilingual_embeddings is stable, normalized, and cross-lingual', () => {
    const provider = new deterministic_multilingual_embeddings(8);
    const a = provider.embed('user prefers typescript backend');
    const b = provider.embed('user prefers typescript backend');
    assert.deepEqual(a, b);
    assert.equal(a.length, 8);
    const norm = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
    assert.ok(Math.abs(norm - 1) < 1e-9);
    const hindi = provider.embed('उपयोगकर्ता टाइपस्क्रिप्ट पसंद करता है');
    assert.equal(hindi.length, 8);
    const dot = a.reduce((s, v, i) => s + v * hindi[i], 0);
    assert.ok(dot > 0);
    const empty = provider.embed('');
    assert.equal(empty.length, 8);
    assert.ok(empty.every((v) => v === 0));
});

test('transliterate handles latin identity, cyrillic, arabic, and curated phrases', () => {
    const latin = transliterate('Narendra Modi');
    assert.equal(latin?.scheme, 'identity-latin');
    assert.equal(latin?.text, 'narendra modi');
    const cyrillic = transliterate('Привет');
    assert.equal(cyrillic?.scheme, 'iso-like-cyrillic');
    assert.ok(cyrillic!.text.includes('p'));
    const arabic = transliterate('مرحبا', 'ar');
    assert.equal(arabic?.scheme, 'buckwalter-like');
    const urdu = transliterate('ہیلو', 'ur');
    assert.ok((urdu?.confidence ?? 0) < (arabic?.confidence ?? 0));
    const curated = transliterate('नरेंद्र मोदी');
    assert.equal(curated?.text, 'narendra modi');
    assert.equal(curated?.confidence, 0.99);
    assert.equal(transliterate('你好世界'), null);
});

test('transliteration_aliases emits only changed lowercase aliases', () => {
    const aliases = transliteration_aliases(['Привет', 'hello'], 'ru');
    assert.deepEqual(aliases, ['privet']);
    assert.deepEqual(transliteration_aliases(['hello'], 'en'), []);
});

test('normalize_multilingual_text folds punctuation, whitespace, and diacritics', () => {
    const result = normalize_multilingual_text('  Héllo…   World  ');
    assert.equal(result.normalized_text, 'Héllo... World');
    assert.equal(result.canonical_text, 'héllo... world');
    assert.equal(result.diacritic_folded_text, 'hello... world');
    assert.equal(result.original_text, '  Héllo…   World  ');
    const cjk = normalize_multilingual_text('你好');
    assert.equal(cjk.diacritic_folded_text, null);
    const folded = normalize_multilingual_text('Café');
    assert.equal(folded.canonical_text, 'café');
    assert.equal(folded.diacritic_folded_text, 'cafe');
});

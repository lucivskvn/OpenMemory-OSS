/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ / __ `__ / __ / ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_//____/_/   \__, /
*                      /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/core/i18n/locale_context.test.ts
*  usage  : verifies locale context resolution and direction defaults
*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { create_locale_context } from './locale_context.js';

test('create_locale_context resolves default locales per language', () => {
    assert.equal(create_locale_context('en', 'Latin').locale, 'en-US');
    assert.equal(create_locale_context('hi', 'Devanagari').locale, 'hi-IN');
    assert.equal(create_locale_context('ar', 'Arabic').locale, 'ar-SA');
});

test('create_locale_context honors explicit locale and extracts the region', () => {
    const context = create_locale_context('en', 'Latin', 'en-GB');
    assert.equal(context.locale, 'en-GB');
    assert.equal(context.region, 'GB');
});

test('create_locale_context extracts regions with Intl locale parsing', () => {
    assert.equal(create_locale_context('zh', 'Han', 'zh-Hant-TW').region, 'TW');
    assert.equal(create_locale_context('zh', 'Han', 'zh-Hant').region, null);
});

test('create_locale_context falls back for structurally invalid explicit locales', () => {
    const context = create_locale_context('en', 'Latin', 'en_US');
    assert.equal(context.locale, 'en-US');
    assert.equal(context.region, 'US');
});

test('create_locale_context falls back to und and derives direction from script', () => {
    const unknown = create_locale_context('xx' as never, 'Latin');
    assert.equal(unknown.locale, 'und');
    assert.equal(unknown.region, null);
    assert.equal(unknown.direction, 'ltr');

    const arabic = create_locale_context('ar', 'Arabic');
    assert.equal(arabic.direction, 'rtl');

    const forced = create_locale_context('en', 'Latin', undefined, 'rtl');
    assert.equal(forced.direction, 'rtl');
});

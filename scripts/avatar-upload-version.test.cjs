'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(new URL('../app-main.js', 'file://' + __filename), 'utf8');
const helpers = source.slice(source.indexOf('        function komiSafeAvatarUrl('),
    source.indexOf('        function komiReadCachedAvatar('));
const upload = source.slice(source.indexOf('        async function uploadAvatarToStorage('),
    source.indexOf('        async function updateUserProfile('));

test('avatar version replaces stale t once, preserves other query data, and rejects an invalid storage URL', () => {
    const context = vm.createContext({ URL });
    vm.runInContext(helpers, context);
    const url = new URL(context.komiVersionUploadedAvatar(
        'https://example.test/avatars/user/avatar.jpg?width=320&t=123&token=a%2Fb&t=456#image', 1700000123456));
    assert.deepEqual(url.searchParams.getAll('t'), ['1700000123456']);
    assert.equal(url.searchParams.get('width'), '320');
    assert.equal(url.searchParams.get('token'), 'a/b');
    assert.equal(url.hash, '#image');
    assert.throws(() => context.komiVersionUploadedAvatar('http://example.test/avatar.jpg'), /корректный URL/);
    assert.throws(() => context.komiVersionUploadedAvatar('https://name:password@example.test/avatar.jpg'), /корректный URL/);
});

test('upload returns the versioned storage URL; failed upload never asks for a URL', async () => {
    const recorded = [];
    let shouldFail = false;
    const bucket = {
        async upload(key, file, options) {
            recorded.push({ key, file, options });
            return { error: shouldFail ? { message: 'storage rejected' } : null };
        },
        getPublicUrl(key) {
            recorded.push(key);
            return { data: { publicUrl: 'https://example.test/avatars/' + key + '?width=320' } };
        }
    };
    const context = vm.createContext({
        URL, Date: { now: () => 1700000123456 },
        crypto: { randomUUID: () => 'fresh-avatar' },
        _supabase: { storage: { from(name) { assert.equal(name, 'avatars'); return bucket; } } }
    });
    vm.runInContext(helpers + upload, context);
    const url = await context.uploadAvatarToStorage('fixture', 'owner');
    assert.equal(url, 'https://example.test/avatars/owner/fresh-avatar.jpg?width=320&t=1700000123456');
    assert.equal(recorded[0].options.upsert, false);
    assert.equal(recorded[0].key, 'owner/fresh-avatar.jpg');
    assert.match(source, /draft\.url \|\|= await uploadAvatarToStorage\(blob, authUserId\);\s+fields\.avatar_url = draft\.url;/);
    shouldFail = true;
    await assert.rejects(context.uploadAvatarToStorage('fixture', 'owner'), /storage rejected/);
    assert.equal(recorded.length, 3);
});

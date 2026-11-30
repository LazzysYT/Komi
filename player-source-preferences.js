/* Per-title audio choice plus an optional browser-local global favorite.
 * Source names are labels only; no playback URLs, tokens or account data stored. */
(function (root) {
    'use strict';
    const COUNTS_KEY = 'komi_source_picks_v1';
    const MAX_CHOICES = 80;
    function validName(value) {
        return typeof value === 'string' && value.trim().length > 0 &&
            value.length <= 120 && !/[<>\u0000-\u001f]/.test(value) &&
            !['__proto__','constructor','prototype'].includes(value);
    }
    function validAnimeId(id) {
        return /^[1-9][0-9]{0,14}$/.test(String(id)) && Number.isSafeInteger(Number(id));
    }
    const voiceIdentity = (typeof module === 'object' && module.exports
        ? require('./player-core') : root.KomiPlayerCore).playbackVoiceIdentity;
    function bestMatch(name, choices) {
        if (!validName(name)) return '';
        const options = Array.isArray(choices) ? choices.filter(validName) : [];
        if (options.includes(name)) return name;
        const normalized = voiceIdentity(name);
        return options.find(option => voiceIdentity(option) === normalized) || '';
    }
    function accountSuffix(accountId) {
        return typeof accountId === 'string' && /^[a-f0-9-]{36}$/i.test(accountId) ? ':' + accountId : '';
    }
    function titleChoice(animeId, accountId) {
        if (!validAnimeId(animeId)) return '';
        try {
            const saved = root.localStorage?.getItem('komi_source_' + animeId + accountSuffix(accountId));
            return validName(saved) ? saved : '';
        } catch { return ''; }
    }
    function readCounts(accountId) {
        let data;
        try { data = JSON.parse(root.localStorage?.getItem(COUNTS_KEY + accountSuffix(accountId)) || '{}'); }
        catch { return {}; }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
        return Object.fromEntries(Object.entries(data).slice(0, MAX_CHOICES).filter(([name, count]) =>
            validName(name) && Number.isSafeInteger(count) && count > 0 && count <= 100000));
    }
    function globalFavorite(available, accountId) {
        const choices = Array.isArray(available) ? available.filter(validName) : [];
        const totals = new Map();
        for (const [stored, count] of Object.entries(readCounts(accountId))) {
            const name = bestMatch(stored, choices);
            if (name) totals.set(name, (totals.get(name) || 0) + count);
        }
        const entries = [...totals.entries()].sort((a,b) =>
            b[1] - a[1] || a[0].localeCompare(b[0],'ru'));
        return entries[0]?.[0] || '';
    }
    function preferredFor(animeId, available, accountId) {
        if (!validAnimeId(animeId)) return {name:'',kind:'none'};
        const options = Array.isArray(available) ? available.filter(validName) : [];
        const title = bestMatch(titleChoice(animeId, accountId), options);
        if (title) return {name:title,kind:'title'};
        const global = globalFavorite(options, accountId);
        return global ? {name:global,kind:'global'} : {name:'',kind:'none'};
    }
    function recordChoice(animeId, name, accountId) {
        if (!validAnimeId(animeId) || !validName(name)) return false;
        try {
            root.localStorage?.setItem('komi_source_' + animeId + accountSuffix(accountId), name);
            const counts = readCounts(accountId);
            counts[name] = Math.min(100000, (counts[name] || 0) + 1);
            const entries = Object.entries(counts).sort((a,b) => b[1] - a[1]).slice(0, MAX_CHOICES);
            root.localStorage?.setItem(COUNTS_KEY + accountSuffix(accountId), JSON.stringify(Object.fromEntries(entries)));
            return true;
        } catch { return false; }
    }
    const api = {titleChoice,preferredFor,recordChoice,globalFavorite,readCounts,match:bestMatch};
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.KomiSourcePrefs = api;
})(globalThis);

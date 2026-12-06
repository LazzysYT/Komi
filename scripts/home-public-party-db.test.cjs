'use strict';
// Run with KOMI_TEST_PGLITE=/path/to/pglite/dist/index.cjs or install @electric-sql/pglite.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../supabase/migrations');
const migration=readFileSync(path.join(root,'20261206180000_get_homepage_public_watch_party.sql'),'utf8');
let PGlite;
try {({PGlite}=require(process.env.KOMI_TEST_PGLITE || '@electric-sql/pglite'));} catch {}

test('homepage RPC declares a closed authenticated-only entry point with a public-only projection',()=>{
    assert.match(migration,/returns table \(id uuid, anime_id text, touched_at timestamptz\)/i);
    assert.match(migration,/security definer\s+set search_path = ''/i);
    assert.match(migration,/select room.id, room.anime_id, room.touched_at\s+from public.komi_party_rooms as room/i);
    assert.match(migration,/where \(select auth.uid\(\)\) is not null\s+and room.private is false/i);
    assert.match(migration,/revoke all .* from public, anon, authenticated;/i);
    assert.match(migration,/grant execute .* to authenticated;/i);
});

test('PostgreSQL limits this RPC to the latest twelve public rooms and never returns private-room data', {
    skip: !PGlite && 'Install @electric-sql/pglite or set KOMI_TEST_PGLITE for the in-process PostgreSQL fixture'
},async()=>{
    const db=new PGlite();
    try {
        await db.exec(`
            create role anon;
            create role authenticated;
            create schema auth;
            create table auth.users(id uuid primary key);
            create function auth.uid() returns uuid language sql stable as
            $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
            insert into auth.users values ('00000000-1234-1234-1234-000000000001');
        `);
        await db.exec(readFileSync(path.join(root,'20261109_komi_party_rooms.sql'),'utf8'));
        await db.exec(migration);
        await db.exec(`
            insert into public.komi_party_rooms(host, name, anime_id, private, touched_at, messages, guests)
            select '00000000-1234-1234-1234-000000000001', 'private label', n::text, n=16,
                case when n=15 then statement_timestamp()-interval '3 minutes'
                else statement_timestamp()-make_interval(secs=>n) end,
                '["private message"]', array['00000000-1234-1234-1234-000000000001'::uuid]
            from generate_series(1,16) n;
            set role anon;
        `);
        await assert.rejects(db.query('select * from public.get_homepage_public_watch_party()'),error=>error.code==='42501');
        await db.exec('reset role; set role authenticated;');
        await assert.rejects(db.query('select * from public.komi_party_rooms'),error=>error.code==='42501');
        assert.equal((await db.query('select * from public.get_homepage_public_watch_party()')).rows.length,0);
        await db.exec(`set request.jwt.claim.sub = '00000000-1234-1234-1234-000000000001';`);
        const query='select * from public.get_homepage_public_watch_party()';
        const {rows} = await db.query(query);
        assert.deepEqual(rows.map(row=>row.anime_id),Array.from({length:12},(_,i)=>String(i+1)));
        for (const row of rows) assert.deepEqual(Object.keys(row),['id','anime_id','touched_at']);
        // Make the private room newest and remove enough public rows that a
        // stale or private row would otherwise fit inside the limit.
        await db.exec(`
            reset role;
            delete from public.komi_party_rooms where anime_id::int between 2 and 14;
            update public.komi_party_rooms set touched_at=statement_timestamp() where anime_id='16';
            set role authenticated;
        `);
        assert.deepEqual((await db.query(query)).rows.map(row=>row.anime_id),['1']);
    } finally {
        await db.close();
    }
});

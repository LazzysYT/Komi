'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {sources,prepareOverrides,readOverrides}=require('./build-override-css.cjs');
const root=path.resolve(__dirname,'..');
const html=readFileSync(path.join(root,'index.html'),'utf8');

test('production combines only the adjacent unconditional overrides without reordering rules',()=>{
  const result=readOverrides(root,html);
  const tags=sources.map(file=>'<link rel="stylesheet" href="/'+file+'?v=');
  const start=html.indexOf(tags[0]);
  const end=html.indexOf('>',html.indexOf(tags.at(-1)))+1;
  assert.equal(result.html.replace(/<link rel="stylesheet" href="\/komi\.overrides-[a-f0-9]{16}\.css">/,html.slice(start,end)),html);
  assert.equal(result.css,sources.map(file=>'/* '+file+' */\n'+readFileSync(path.join(root,file),'utf8').trimEnd()+'\n').join('\n'));
});

test('production prevents combination across conditional styles or incompatible declarations',()=>{
  assert.throws(()=>readOverrides(root,html.replace('    <link rel="stylesheet" href="/komi-party-menu.css','    <link rel="stylesheet" media="print" href="/another.css">\n    <link rel="stylesheet" href="/komi-party-menu.css')),/contiguous/);
  for (const directive of ['@import "/feature.css";', '@charset "UTF-8";', '@namespace svg url(http://www.w3.org/2000/svg);']) {
    assert.throws(()=>prepareOverrides(html,()=>directive),/non-combinable/);
  }
});

test('override cache key is stable for the same contents and changes after a CSS edit',()=>{
  const before=prepareOverrides(html,()=>'.example{color:red}');
  assert.match(before.name,/^komi\.overrides-[a-f0-9]{16}\.css$/);
  assert.deepEqual(before,prepareOverrides(html,()=>'.example{color:red}'));
  const after=prepareOverrides(html,()=>'.example{color:blue}');
  assert.notEqual(before.name,after.name);
  assert.ok(after.html.includes('href="/'+after.name+'"'));
});

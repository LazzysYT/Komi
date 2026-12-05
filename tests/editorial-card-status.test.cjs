'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {renderStatusToggle} = require('../catalog-quick-actions.js');
const createNode = name => ({
  name, dataset: {}, attributes: {}, children: [],
  setAttribute(key,value) { this.attributes[key] = value; },
  append(child) { this.children.push(child); },
  replaceChildren(...nodes) { this.children = nodes; }
});
const newToggle = () => Object.assign(createNode('button'),{ownerDocument:{createElementNS:(_,name)=>createNode(name)}});
for (const [raw, kind, icon] of [
  ['Смотрю','watching','check'],['В планах','planned','bookmark'],['Просмотрено','completed','check-check']
]) {
  test('selected status renders accessible monochrome variant: '+raw,()=>{
    const toggle = newToggle();
    toggle.setAttribute('aria-expanded','true');
    assert.equal(renderStatusToggle(toggle,'Аниме',raw),kind);
    assert.equal(toggle.dataset.komiStatusKind,kind);
    assert.equal(toggle.title,raw);
    assert.equal(toggle.attributes['aria-label'],raw+': Аниме. Изменить статус');
    assert.equal(toggle.attributes['aria-expanded'],'true');
    assert.equal(toggle.children.length,1);
    assert.equal(toggle.children[0].attributes['aria-hidden'],'true');
    assert.match(toggle.children[0].children[0].attributes.href,new RegExp('#'+icon+'$'));
    assert.equal(renderStatusToggle(toggle,'Аниме',kind),kind);
  });
}
test('removal resets selected visuals, label and icon to Plus on the same button',()=>{
  const toggle = newToggle();
  for (const raw of ['Смотрю','В планах','Просмотрено']) {
    renderStatusToggle(toggle,'Аниме',raw);
    assert.equal(renderStatusToggle(toggle,'Аниме',null),undefined);
    assert.ok(!Object.hasOwn(toggle.dataset,'komiStatusKind'));
    assert.equal(toggle.title,'В список');
    assert.equal(toggle.attributes['aria-label'],'В список: Аниме');
    const [path] = toggle.children[0].children;
    assert.equal(path.name,'path');
    assert.equal(path.attributes.d,'M12 5v14M5 12h14');
  }
  assert.equal(renderStatusToggle(toggle,'Аниме','Любимые'),undefined);
});

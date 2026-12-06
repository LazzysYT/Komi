'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'..','hybrid-search.js'),'utf8');

function setup(){
  class Element {
    constructor(tag){
      this.tagName=tag;this.className='';this.children=[];
      this.attrs=new Map();this.events=new Map();this.value='';
      this.textContent='';this.isConnected=true;
      this.classList={
        contains:name=>this.className.split(' ').includes(name),
        add:name=>{if(!this.classList.contains(name))this.className=(this.className+' '+name).trim();},
        remove:name=>{this.className=this.className.split(' ').filter(n=>n!==name).join(' ');}
      };
    }
    get firstElementChild(){return this.children[0];}
    get nextSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1];}
    remove(){
      if(!this.parent)return;
      this.parent.children.splice(this.parent.children.indexOf(this),1);
      this.parent=null;
    }
    append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
    replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}
    querySelector(selector){
      for(const n of this.children){
        if(n.classList.contains(selector.slice(1)))return n;
        const found=n.querySelector(selector);
        if(found)return found;
      }
      return null;
    }
    getAttribute(name){return this.attrs.get(name);}
    setAttribute(name,value){this.attrs.set(name,value);}
    addEventListener(name,fn){this.events.set(name,fn);}
    fire(name){this.events.get(name)?.({target:this});}
    focus(){doc.activeElement=this;}
    close(){this.open=false;}
  }
  const field=new Element('input');
  const dropdown=new Element('div');
  const trigger=new Element('button');
  const panel=new Element('dialog');
  const doc={
    createElement:tag=>new Element(tag),
    createElementNS:(_ns,tag)=>new Element(tag),
    getElementById:id=>({searchInput:field,searchDropdown:dropdown,komiSearchTrigger:trigger,komiSearchPanel:panel})[id],
    querySelector(){return null;},
    addEventListener(){}
  };
  const context={document:doc,setTimeout,clearTimeout};
  vm.runInNewContext(script,context);
  return {api:context.KomiHybridSearch,doc,context,dropdown,field,panel,trigger,newElement:tag=>new Element(tag)};
}

test('quick search filters valid distinct years and keeps the selector focused across instant renders',()=>{
  const t=setup();
  const years=[2026,'1999','2023','2026','abc','2022-02'];
  const first=t.newElement('div'),second=t.newElement('div');
  const render=element=>t.api.renderTitleResults(t.dropdown,years,[element]);
  render(first);
  const select=t.dropdown.querySelector('.komi-search-year');
  assert.equal(select.getAttribute('aria-label'),'Год выпуска аниме');
  assert.deepEqual(select.children.map(node=>node.value),['','2026','2023','1999']);
  t.context.showSearchDropdown=()=>render(second);
  select.focus();
  select.value='2023';
  select.fire('change');
  assert.equal(t.api.year,'2023');
  assert.equal(t.doc.activeElement,select);
  assert.equal(t.dropdown.children[1],second);
  assert.equal(t.dropdown.querySelector('.komi-search-year'),select);
  t.api.renderTitleResults(t.dropdown,[2026,2028],[first]);
  assert.deepEqual(select.children.map(node=>node.value),['','2028','2026','2023']);
  assert.equal(select.value,'2023');
  select.value='';
  select.fire('change');
  assert.equal(t.api.year,'');
});

test('year control is not rendered in profile search and is restored when switching back',()=>{
  const t=setup();
  t.api.renderTitleResults(t.dropdown,['2026'],[]);
  const select=t.dropdown.querySelector('.komi-search-year');
  select.value='2026';
  select.fire('change');
  t.api.showUsers({dropdown:t.dropdown,query:'@guest'});
  assert.equal(t.dropdown.querySelector('.komi-search-year'),null);
  assert.match(t.dropdown.children[1].textContent,/Войди/);
  t.dropdown.firstElementChild.firstElementChild.fire('click');
  t.api.renderTitleResults(t.dropdown,['2026'],[]);
  assert.equal(t.dropdown.querySelector('.komi-search-year').value,'2026');
});

test('quick play is a separate labelled native button and never handles an invalid title ID',()=>{
  const t=setup(),calls=[];
  const suggestion=t.newElement('button');
  suggestion.events.set('click',()=>calls.push('title'));
  const play=id=>calls.push(id);
  assert.equal(t.api.titleResultRow(suggestion,{id:'1'}),suggestion);
  assert.equal(t.api.titleResultRow(suggestion,{id:'123;alert(1)'},play),suggestion);
  const row=t.api.titleResultRow(suggestion,{id:'42',title:'Имя тайтла'},play);
  const playButton=row.children[1];
  assert.equal(playButton.tagName,'button');
  assert.equal(playButton.getAttribute('aria-label'),'Смотреть: Имя тайтла');
  assert.equal(playButton.children[0].getAttribute('aria-hidden'),'true');
  t.panel.open=true;
  playButton.fire('click');
  assert.equal(t.panel.open,false);
  assert.deepEqual(calls,['42']);
  suggestion.fire('click');
  assert.deepEqual(calls,['42','title']);
});

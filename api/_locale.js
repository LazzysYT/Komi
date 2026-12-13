'use strict';
const {html,send}=require('./_seo');
const {translate,attributes}=require('../komi-locale');

// Apply translations only to text and presentation attributes. Retain byte
// positions of script bodies, templates, routes, data keys and inline hashes.
async function ukrainianPage(page) {
  const {parse}=await import('parse5');
  const doc=parse(page,{sourceCodeLocationInfo:true,scriptingEnabled:false});
  const edits=[];
  function walk(node) {
    if(['script','style','template','textarea','code','pre'].includes(node.tagName))return;
    const loc=node.sourceCodeLocation;
    const attrs=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
    if(attrs.translate==='no')return;
    const original={};
    if(loc?.startTag){
      for(const key of attributes){
        if(!attrs[key])continue;
        const next=translate(attrs[key]);
        if(next===attrs[key])continue;
        const pos=loc.attrs[key];
        original[key]=attrs[key];
        edits.push([pos.startOffset,pos.endOffset,key+'="'+html(next)+'"']);
      }
    }
    for(const [index,child] of (node.childNodes||[]).entries()){
      if(child.nodeName!=='#text'){walk(child);continue;}
      if(!loc?.startTag||!child.value.trim()||!child.sourceCodeLocation)continue;
      const parentClass=node.parentNode?.attrs?.find(a=>a.name==='class')?.value||'';
      const content=/komi-(discovery-copy|hub-title-text|title-description|title-synopsis)/.test(parentClass)&&node.tagName!=='small'||node.tagName==='h1'&&node.parentNode?.tagName==='article'||attrs.class?.includes('komi-hub-description');
      const next=attrs['data-komi-uk']||(content?child.value:translate(child.value));
      if(next===child.value)continue;
      original[index]=child.value;
      edits.push([child.sourceCodeLocation.startOffset,child.sourceCodeLocation.endOffset,html(next)]);
    }
    if(Object.keys(original).length){
      const at=loc.startTag.startOffset+1+node.tagName.length;
      edits.push([at,at,' data-komi-source="'+html(JSON.stringify(original))+'"']);
    }
  }
  walk(doc);
  let result='',offset=0;
  for(const [start,end,value] of edits.sort((a,b)=>a[0]-b[0])){
    result+=page.slice(offset,start)+value;
    offset=end;
  }
  return (result+page.slice(offset)).replace('<html lang="ru"','<html lang="uk"');
}
async function sendPage(req,res,status,type,page){
  const uk=/(?:^|;\s*)komi_lang=uk(?:;|$)/.test(req.headers?.cookie||'');
  res.setHeader('Vary','Cookie');
  if(!uk)return send(res,status,type,page);
  const localized=page?await ukrainianPage(page):'';
  res.statusCode=status;
  res.setHeader('Content-Type',type);
  res.setHeader('Content-Language','uk');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(localized);
}
module.exports={ukrainianPage,sendPage};

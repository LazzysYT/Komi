const {test}=require('node:test');
const assert=require('node:assert/strict');
const home=require('../api/home');
test('daily response preloads matching assets only for home',()=>{
  function read(url,method='GET'){
    const headers={};
    home({method,url},{setHeader(k,v){headers[k]=v;},end(html){headers.html=html;}});
    return headers;
  }
  const {Link,html}=read('/');
  assert.match(Link,/^<\/assets\/hero\/daily\/[^>]+>; rel=preload; as=image; fetchpriority=high/);
  for(const [,url] of Link.matchAll(/<([^>]+)>/g))assert.ok(html.includes('href="'+url.replace('&','&amp;')+'"'));
  assert.equal(read('/','HEAD').Link,Link);
  for(const url of ['/?anime=123','/?watch-party=1'])assert.equal(read(url).Link,undefined);
});

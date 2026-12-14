'use strict';
// Compare PNGs in two directories. Never generate or update approved files.
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const [reference,current,output]=process.argv.slice(2).map(p=>path.resolve(p));
if(!reference||!current||!output||new Set([reference,current,output]).size!==3)throw Error('Expected reference, current and separate diff directories');
(async()=>{
 const files=fs.readdirSync(reference).filter(f=>f.endsWith('.png'));
 if(!files.length)throw Error('Empty reference directory');
 fs.mkdirSync(output,{recursive:true});
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  for(const file of files){
   const pair=[reference,current].map(folder=>fs.readFileSync(path.join(folder,file)).toString('base64'));
   const {diff,count}=await page.evaluate(async pair=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    const images=await Promise.all(pair.map(async data=>{
     const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();return img;
    }));
    const [a,b]=images;
    if(a.width!==b.width||a.height!==b.height)throw Error('Screenshot geometry changed');
    canvas.width=a.width;canvas.height=a.height;
    const [base,actual]=images.map(img=>{
     ctx.clearRect(0,0,a.width,a.height);ctx.drawImage(img,0,0);
     return ctx.getImageData(0,0,a.width,a.height);
    });
    let count=0;
    for(let i=0;i<actual.data.length;i+=4){
     if([0,1,2,3].some(c=>actual.data[i+c]!==base.data[i+c])){
      count++;actual.data.set([255,30,90,255],i);
     }else actual.data[i+3]=80;
    }
    ctx.putImageData(actual,0,0);
    return {count,diff:count?canvas.toDataURL().split(',')[1]:null};
   },pair);
   console.log(file,count,'changed pixels');
   if(count){
    fs.writeFileSync(path.join(output,file),Buffer.from(diff,'base64'));
    process.exitCode=1;
   }
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

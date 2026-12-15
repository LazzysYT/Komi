'use strict';
// Generate the shared sprite at development time. Keep the license and custom symbols.
const fs=require('fs'),React=require('react'),icons=require('lucide-react'),{renderToStaticMarkup}=require('react-dom/server')
function edit(file,fn){const s=fs.readFileSync(file,'utf8');fs.writeFileSync(file,fn(s))}
const glyphs={Plus:'plus',ArrowRight:'arrow-right',ChevronLeft:'chevron-left',ChevronRight:'chevron-right',Play:'play',Pause:'pause',Info:'info',Bookmark:'bookmark',Search:'search',House:'house',Layers:'layers',User:'user',LibraryBig:'library-big',Tv:'tv',Coins:'coins',Users:'users',Bell:'bell',CalendarDays:'calendar-days'}
edit('assets/navigation-icons.svg',s=>{
 for(const [name,id] of Object.entries(glyphs)){
 const body=renderToStaticMarkup(React.createElement(icons[name])).replace(/^<svg[^>]+>|<\/svg>$/g,'')
 const symbol='<symbol id="'+id+'" viewBox="0 0 24 24">'+body+'</symbol>'
 const re=new RegExp('<symbol id="'+id+'"[^]*?</symbol>')
 s=re.test(s)?s.replace(re,symbol):s.replace('</svg>','  '+symbol+'\n</svg>')
 }
 return s
})

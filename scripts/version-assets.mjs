// Keep each HTML release tied to the actual JS/CSS bytes served by Pages.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const directory=new URL('../dist/',import.meta.url),entry=new URL('index.html',directory);
let count=0;
const html=readFileSync(entry,'utf8').replace(/\b(src|href)="([a-zA-Z0-9_.\-/]+\.(?:js|css))(?:\?v=[a-f0-9]+)?"/g,(_,attribute,file)=>{
  const path=new URL(file,directory);
  if(!path.href.startsWith(directory.href))throw new Error('Asset must remain within dist/: '+file);
  const version=createHash('sha256').update(readFileSync(path)).digest('hex').slice(0,12);
  count++;
  return `${attribute}="${file}?v=${version}"`;
});
if(!count)throw new Error('No application assets were found in dist/index.html.');
writeFileSync(entry,html);
console.log(`Versioned ${count} browser assets by content hash.`);

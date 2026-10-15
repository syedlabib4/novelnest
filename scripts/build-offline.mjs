import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const assets = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes:true })) {
    const file=path.join(dir,entry.name), relative=path.relative("out",file).replaceAll("\\","/");
    if(entry.isDirectory()){if(relative!=="dictionary"&&relative!=="ocr")await walk(file);continue;}
    if(relative==="sw.js"||relative.endsWith(".map")||relative.endsWith(".ts")||relative.startsWith(".openai/")||relative.includes("__next")||relative==="404.html"||relative.startsWith("404/"))continue;
    if(relative.endsWith(".html")){assets.push({url:relative==="index.html"?"/":"/"+relative.replace(/index\.html$/,""),file});}
    else if(!relative.endsWith(".txt") || relative.startsWith("standard_fonts/")) assets.push({url:"/"+relative,file});
  }
}
await walk("out");
const hash=createHash("sha256");for(const asset of assets){hash.update(asset.url);hash.update(await readFile(asset.file));}
const version=hash.digest("hex").slice(0,16);
const sw=`/* Generated from the exact production output. Dictionary lives in IndexedDB. */
const CACHE="novelnest-shell-${version}";
const ASSETS=${JSON.stringify(assets.map(a=>a.url))};
self.addEventListener("install",event=>{event.waitUntil((async()=>{const cache=await caches.open(CACHE);try{for(let i=0;i<ASSETS.length;i+=20){await cache.addAll(ASSETS.slice(i,i+20));}}catch(error){await caches.delete(CACHE);throw error;}await self.skipWaiting();})());});
self.addEventListener("activate",event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith("novelnest-shell-")&&key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim();})());});
self.addEventListener("fetch",event=>{const request=event.request,url=new URL(request.url);if(request.method!=="GET"||url.origin!==self.location.origin||url.pathname.startsWith("/dictionary/"))return;
event.respondWith((async()=>{const cache=await caches.open(CACHE);if(request.mode==="navigate"){let pathname=url.pathname;if(!pathname.endsWith("/")&&!pathname.split("/").pop().includes("."))pathname+="/";const cached=await cache.match(pathname);try{const response=await fetch(request,{cache:"no-cache"});if(response.ok)return response;if(cached)return cached;return response;}catch{if(cached)return cached;return new Response("This page is not saved offline. Open NovelNest from your home screen.",{status:503,headers:{"Content-Type":"text/plain"}});}}
const cached=await cache.match(url.pathname);if(cached)return cached;const response=await fetch(request);if(url.pathname.startsWith("/ocr/")&&response.ok)await cache.put(url.pathname,response.clone());return response;})());});
`;
await writeFile("out/sw.js",sw);
console.log(`Offline shell: ${assets.length} files, cache ${version}. Dictionary excluded from Cache Storage.`);

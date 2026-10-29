import { cp, mkdir, writeFile, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const require = createRequire(import.meta.url);
const pdfRoot = path.dirname(require.resolve("pdfjs-dist/package.json"));
await mkdir("public", { recursive: true });
await cp(path.join(pdfRoot, "build/pdf.worker.min.mjs"), "public/pdf.worker.min.mjs");
for (const folder of ["cmaps", "standard_fonts", "wasm"]) await cp(path.join(pdfRoot, folder), `public/${folder}`, { recursive: true });
// OCR is loaded only when requested; its runtime and language data stay local.
await mkdir("public/ocr/core", { recursive: true });
await cp(path.join(path.dirname(require.resolve("tesseract.js/package.json")), "dist/worker.min.js"), "public/ocr/worker.min.js");
await cp(path.dirname(require.resolve("tesseract.js-core/package.json")), "public/ocr/core", { recursive: true });
await cp(path.join(path.dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int/eng.traineddata.gz"), "public/ocr/eng.traineddata.gz");
await mkdir("public/icons", { recursive: true });

// Small dependency-free PNG encoder for the code-drawn app icon.
const crc32 = bytes => { let crc = 0xffffffff; for (const b of bytes) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; };
const chunk = (name, data) => { const type = Buffer.from(name), size = Buffer.alloc(4), crc = Buffer.alloc(4); size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([type, data]))); return Buffer.concat([size, type, data, crc]); };
function icon(size) {
  const pixels = Buffer.alloc((size * 4 + 1) * size);
  const lineDistance = (x, y, x1, y1, x2, y2) => { const dx = x2-x1, dy = y2-y1; const t = Math.max(0, Math.min(1, ((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy))); return Math.hypot(x-x1-t*dx, y-y1-t*dy); };
  const polygons = [ [[9,12],[18,14],[26,20],[32,26],[20,19],[9,17]], [[55,12],[46,14],[38,20],[32,26],[44,19],[55,17]], [[6,19],[18,20],[26,25],[32,30],[20,25],[6,24]], [[58,19],[46,20],[38,25],[32,30],[44,25],[58,24]], [[6,27],[15,28],[25,32],[25,55],[6,49]], [[58,27],[49,28],[39,32],[39,55],[58,49]], [[26,33],[32,36],[38,33],[38,55],[36,54],[36,43],[35,40],[32,39],[29,40],[28,43],[28,54],[26,55]] ];
  const inside = (x,y,polygon) => { let hit=false; for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const [ax,ay]=polygon[i],[bx,by]=polygon[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)hit=!hit;}return hit; };
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let covered=0;
    for(const dx of [.25,.75])for(const dy of [.25,.75])if(polygons.some(p=>inside((x+dx)*64/size,(y+dy)*64/size,p)))covered++;
    const color=[16,16,20].map((v,i)=>Math.round(v+([217,185,118][i]-v)*covered/4));
    const at=y*(size*4+1)+1+x*4;pixels[at]=color[0];pixels[at+1]=color[1];pixels[at+2]=color[2];pixels[at+3]=255;
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]);
}
for (const size of [192,512]) await writeFile(`public/icons/icon-${size}.png`,icon(size));

const pdf = await PDFDocument.create();
pdf.setTitle("Pride and Prejudice"); pdf.setAuthor("Jane Austen"); pdf.setSubject("Public-domain opening excerpt, typeset for NovelNest");
const body = await pdf.embedFont(StandardFonts.TimesRoman), italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);
const pages = [
  ["Chapter I", "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.", "However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered as the rightful property of some one or other of their daughters.", '"My dear Mr. Bennet," said his lady to him one day, "have you heard that Netherfield Park is let at last?"', "Mr. Bennet replied that he had not.", '"But it is," returned she; "for Mrs. Long has just been here, and she told me all about it."', "Mr. Bennet made no answer.", '\"Do not you want to know who has taken it?\" cried his wife impatiently.', '\"You want to tell me, and I have no objection to hearing it.\"', "This was invitation enough."],
  ['"Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week."', '\"What is his name?\"', '\"Bingley.\"', '\"Is he married or single?\"', '\"Oh! Single, my dear, to be sure! A single man of large fortune; four or five thousand a year. What a fine thing for our girls!\"', '\"How so? How can it affect them?\"', '\"My dear Mr. Bennet,\" replied his wife, \"how can you be so tiresome! You must know that I am thinking of his marrying one of them.\"', '\"Is that his design in settling here?\"'],
  ['"Design! Nonsense, how can you talk so! But it is very likely that he may fall in love with one of them, and therefore you must visit him as soon as he comes."', '\"I see no occasion for that. You and the girls may go, or you may send them by themselves, which perhaps will be still better, for as you are as handsome as any of them, Mr. Bingley might like you the best of the party.\"', '\"My dear, you flatter me. I certainly have had my share of beauty, but I do not pretend to be anything extraordinary now. When a woman has five grown-up daughters, she ought to give over thinking of her own beauty.\"', '\"In such cases, a woman has not often much beauty to think of.\"', '\"But, my dear, you must indeed go and see Mr. Bingley when he comes into the neighbourhood.\"', '\"It is more than I engage for, I assure you.\"']
];
for (const [index, paragraphs] of pages.entries()) {
  const page=pdf.addPage([540,780]);let y=727;
  page.drawText("PRIDE AND PREJUDICE",{x:190,y,size:10,font:italic,color:rgb(.35,.4,.3)});y-=50;
  for (const paragraph of paragraphs) {
    if (paragraph==="Chapter I") {page.drawText(paragraph,{x:235,y,size:18,font:body});y-=45;continue;}
    let line="";
    for (const word of paragraph.split(" ")) {
      const next=line?`${line} ${word}`:word;
      if(body.widthOfTextAtSize(next,13)>420&&line){page.drawText(line,{x:60,y,size:13,font:body});y-=21;line=word;}else line=next;
    }
    if(line){page.drawText(line,{x:60,y,size:13,font:body});y-=21;}
    y-=13;
  }
  page.drawText(String(index+1),{x:267,y:30,size:10,font:body});
}
await writeFile("public/sample.pdf",await pdf.save());
await readFile("public/dictionary/manifest.json");
console.log("PDF.js worker/resources, PWA icons, and sample PDF prepared.");

import {readFile,writeFile,readdir,mkdir,rm,copyFile,lstat,realpath} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {renderIndex,renderArticle,figureImageUrl,localFigureFilename,renderSourceFigures,relatedArticleReference,renderRelatedArticle} from '../web/render.mjs';
import {renderIllustrationSvg,renderArticleThumbnailSvg,articleIllustrationPath} from '../web/illustrations.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
export function publicUrl(s){const u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error('HTTPS URL required');return u.href;}
const icons=new Set(['chat','check','arrow','shoe','shirt','book','headphones','run','clock','home','bolt','train','battery','document']);
const paragraphs=a=>a.body.trim().split(/\r?\n\s*\r?\n/).filter(Boolean);
export function validateReading(a){
 if(a.reading==null)return;
 const r=a.reading;
 const text=(value,max,label)=>{if(typeof value!=='string'||!value.trim()||value.length>max)throw Error(`Invalid reading ${label}`);};
 if(typeof r!=='object'||Array.isArray(r))throw Error('Invalid reading guide');
 if(r.relatedArticle!==undefined&&!relatedArticleReference(a))throw Error('Invalid reading related article: one ID and title required');
 text(r.hook,120,'hook');text(r.action,200,'action');
 if(!Array.isArray(r.takeaways)||r.takeaways.length!==3)throw Error('Three reading takeaways required');
 for(const value of r.takeaways)text(value,90,'takeaway');
 if(!Array.isArray(r.sections)||r.sections.length<2||r.sections.length>6)throw Error('Two to six reading sections required');
 const count=paragraphs(a).length;let previous=-1;
 for(const s of r.sections){text(s.heading,50,'heading');if(!Number.isInteger(s.start)||s.start<=previous||s.start>=count||s.start<0)throw Error('Reading section starts must be ordered body paragraph indexes');previous=s.start;}
 if(r.sections[0].start!==0)throw Error('Reading sections must start at the first paragraph');
 const d=r.diagram;
 if(!d||!['flow','compare'].includes(d.type)||!Array.isArray(d.items)||d.items.length<2||d.items.length>4)throw Error('Reading diagram requires two to four items');
 text(d.title,60,'diagram title');text(d.caption,180,'diagram caption');
 for(const item of d.items){if(!icons.has(item.icon))throw Error('Unknown illustration icon');text(item.label,16,'diagram label');text(item.text,60,'diagram item text');}
 if(r.figures!==undefined){
  if(!Array.isArray(r.figures)||r.figures.length>2)throw Error('Zero to two quoted figures required');
  const sources=new Set((a.sources||[]).map(s=>publicUrl(s.url)));
  for(const f of r.figures){
   if(!f||typeof f!=='object'||Array.isArray(f)||!Number.isInteger(f.after)||f.after<0||f.after>=count)throw Error('Figure position must be an existing body paragraph');
   text(f.url,4096,'figure URL');text(f.sourceUrl,4096,'figure source URL');
   if(!figureImageUrl(f.url))throw Error('Quoted figure image URL must use an approved HTTPS origin');
   if(new URL(publicUrl(f.sourceUrl)).port||!sources.has(publicUrl(f.sourceUrl)))throw Error('Quoted figure source must match an article reference');
   text(f.alt,200,'figure alt');text(f.caption,240,'figure caption');text(f.sourceTitle,200,'figure source title');
   text(f.credit,200,'figure credit');text(f.commentary,360,'figure commentary');
   if(f.usage!==undefined&&!['quote','licensed','original'].includes(f.usage))throw Error('Unknown figure usage');
   if(f.licenseTitle!==undefined||f.licenseUrl!==undefined||f.usage==='licensed'){
    text(f.licenseTitle,120,'figure license title');text(f.licenseUrl,4096,'figure license URL');
    if(new URL(publicUrl(f.licenseUrl)).port)throw Error('Figure license URL must use HTTPS without an alternate port');
   }
  }
 }
}
export function validateDay(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day.date)||!Array.isArray(day.articles)||day.articles.length<1||day.articles.length>3)throw Error('Each day must contain 1 to 3 articles');
 const ids=new Set();
 for(const [i,a] of day.articles.entries()){
  if(a.id!==`${day.date}-${i+1}`||ids.has(a.id))throw Error('Stable daily article IDs required');ids.add(a.id);
  for(const k of ['title','category','summary','body','publishedAt','kind'])if(typeof a[k]!=='string'||!a[k].trim())throw Error(`Missing ${k}`);
  if(a.title.length>200||a.summary.length>600||a.body.length>20000)throw Error('Article is too long');
  if(!['解説','ニュース'].includes(a.kind))throw Error('Article kind required');
  const date=new Date(a.publishedAt);if(!Number.isFinite(date.valueOf()))throw Error('Invalid publication date');
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value]));
  if(`${parts.year}-${parts.month}-${parts.day}`!==day.date)throw Error('Publication date must match Japan date');
  if(!Array.isArray(a.sources)||a.sources.length<1||a.sources.length>8)throw Error('One to eight source links required');
  for(const s of a.sources){if(!s.title||!s.url)throw Error('Source title and URL required');publicUrl(s.url);}
  validateReading(a);
 }
 return day.articles;
}
export function validateRelatedArticles(articles){
 const byId=new Map(articles.map(a=>[a.id,a]));
 for(const a of articles){
  if(a.reading?.relatedArticle===undefined)continue;
  const reference=relatedArticleReference(a);
  if(!reference)throw Error('Invalid reading related article: one ID and title required');
  const target=byId.get(reference.id);
  if(!target)throw Error(`Related article target not found: ${reference.id}`);
  if(target.title!==reference.title)throw Error(`Related article title must match the existing article: ${reference.id}`);
  if(reference.id.slice(0,10)>=a.id.slice(0,10)||!(Date.parse(target.publishedAt)<Date.parse(a.publishedAt)))throw Error('Related article must be from an older edition');
 }
}
export function renderFeedBody(a,base){
 const p=paragraphs(a),r=a.reading;
 const headings=new Map((r?.sections||[]).map(s=>[s.start,s.heading]));
 let full='';
 if(r){
  const thumbnail=new URL(`illustrations/${a.id}-thumb.png`,base).href;
  full+=`<p><img src="${xml(thumbnail)}" alt="${xml(a.title)}のイラスト" width="640" height="360"></p><p><strong>${xml(r.hook)}</strong></p><h2>この記事のポイント</h2><ul>${r.takeaways.map(s=>`<li>${xml(s)}</li>`).join('')}</ul>`;
 }
 full+=p.map((value,i)=>`${headings.has(i)?`<h2>${xml(headings.get(i))}</h2>`:''}<p>${xml(value).replaceAll('\n','<br>')}</p>${renderSourceFigures(a,i)}`).join('');
 full+=renderRelatedArticle(a,base);
 if(r)full+=`<h2>ひとつ試すなら</h2><p>${xml(r.action)}</p>`;
 full+=`<h2>参照元</h2><ul>${a.sources.map(s=>`<li><a href="${xml(publicUrl(s.url))}">${xml(s.title)}</a></li>`).join('')}</ul>`;
 return full;
}
export function renderFeed({title,baseUrl,articles}){
 const base=publicUrl(baseUrl.endsWith('/')?baseUrl:baseUrl+'/');
 const items=articles.slice(0,30).map(a=>{
  const url=new URL(`articles/${a.id}.html`,base).href;
  const full=renderFeedBody(a,base);
  const encoded=full.replaceAll(']]>',']]]]><![CDATA[');
  const thumbnail=a.reading?`<media:thumbnail url="${xml(new URL(`illustrations/${a.id}-thumb.png`,base).href)}" width="640" height="360"/>`:'';
  return `<item><title>${xml(a.title)}</title><link>${xml(url)}</link><guid isPermaLink="true">${xml(url)}</guid><pubDate>${new Date(a.publishedAt).toUTCString()}</pubDate><category>AI作成記事</category><category>${xml(a.category)}</category><description>${xml(a.summary)}</description>${thumbnail}<content:encoded><![CDATA[${encoded}]]></content:encoded></item>`;
 }).join('\n');
 return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(title)}</title><link>${xml(base)}</link><description>JR東日本の動きと仕組みを毎朝3本。何が変わったか、なぜ重要かを出典付きで短く整理します。</description><language>ja</language><atom:link href="${xml(new URL('feed.xml',base).href)}" rel="self" type="application/rss+xml"/>${articles[0]?`<lastBuildDate>${new Date(articles[0].publishedAt).toUTCString()}</lastBuildDate>`:''}\n${items}\n</channel></rss>\n`;
}

function validRasterAsset(name,data){
 if(!data.length||data.length>8*1024*1024)return false;
 if(/\.png$/.test(name))return data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(/\.jpe?g$/.test(name))return data[0]===255&&data[1]===216&&data[2]===255;
 if(/\.webp$/.test(name))return data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WEBP';
 return false;
}

async function copyFigureAssets(articles,projectRoot,output){
 const names=new Set(articles.flatMap(a=>(a.reading?.figures||[]).map(f=>localFigureFilename(f.url)).filter(Boolean)));
 if(!names.size)return;
 const sourceRoot=await realpath(join(projectRoot,'web','figures'));
 if(sourceRoot!==join(await realpath(projectRoot),'web','figures'))throw Error('Quoted image directory must stay inside the project');
 await mkdir(join(output,'figures'),{recursive:true});
 for(const name of names){
  const source=join(sourceRoot,name),info=await lstat(source);
  if(!info.isFile()||info.isSymbolicLink()||info.size>8*1024*1024)throw Error(`Invalid quoted image file: ${name}`);
  const data=await readFile(source);
  if(!validRasterAsset(name,data))throw Error(`Invalid or oversized quoted image asset: ${name}`);
  await writeFile(join(output,'figures',name),data);
 }
}
export async function buildSite({projectRoot=root,output=join(projectRoot,'dist'),baseUrl}={}){
 const config=JSON.parse(await readFile(join(projectRoot,'site.json'),'utf8'));
 const base=publicUrl(baseUrl||process.env.SITE_BASE_URL||config.baseUrl).replace(/\/?$/,'/');
 if(process.env.CI==='true'&&new URL(base).hostname==='example.invalid')throw Error('Configure a real Pages URL before deployment');
 const files=(await readdir(join(projectRoot,'content'))).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
 const articles=[];for(const file of files){const day=JSON.parse(await readFile(join(projectRoot,'content',file),'utf8'));if(file!==`${day.date}.json`)throw Error('Day file/date mismatch');articles.push(...validateDay(day));}
 if(!articles.length)throw Error('At least one complete daily edition is required');
 validateRelatedArticles(articles);
 articles.sort((a,b)=>new Date(b.publishedAt)-new Date(a.publishedAt)||a.id.localeCompare(b.id));
 await rm(output,{recursive:true,force:true});await mkdir(join(output,'articles'),{recursive:true});await mkdir(join(output,'illustrations'),{recursive:true});
 const context={title:config.title,baseUrl:base,articles};
 await copyFigureAssets(articles,projectRoot,output);
 await writeFile(join(output,'index.html'),renderIndex(context));await writeFile(join(output,'feed.xml'),renderFeed(context));
 await writeFile(join(output,'article-search.json'),JSON.stringify(Object.fromEntries(articles.map(({id,body})=>[id,body]))));
 for(const article of articles){
  await writeFile(join(output,'articles',`${article.id}.html`),renderArticle({...context,article}));
  if(article.reading){await writeFile(join(output,articleIllustrationPath(article)),renderIllustrationSvg(article));await writeFile(join(output,'illustrations',`${article.id}-thumb.svg`),renderArticleThumbnailSvg(article));}
 }
 await copyFile(join(projectRoot,'web/style.css'),join(output,'style.css'));
 await copyFile(join(projectRoot,'web/speech.mjs'),join(output,'speech.js'));
 await copyFile(join(projectRoot,'web/audio-player.mjs'),join(output,'audio-player.js'));
 for(const name of ['audio-queue.js','reading-state.js','index-search.mjs','index-search.css','index-listening.mjs','index-listening.css']){
  await copyFile(join(projectRoot,'web',name),join(output,name.replace(/\.mjs$/,'.js')));
 }
 await writeFile(join(output,'robots.txt'),'User-agent: *\nDisallow: /\n');await writeFile(join(output,'.nojekyll'),'');
 return {articles:articles.length,days:files.length,baseUrl:base,output};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)console.log(JSON.stringify(await buildSite()));

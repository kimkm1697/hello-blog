// Runs in the Pages build only. Do not forward cookies, CI variables or authorization headers.
import { get } from 'node:https';
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import { parse } from 'parse5';
import { fields, previewUrl, redirectTo } from './preview-fields.js';

export function publicAddress(address) {
  const ip=ipaddr.parse(address);
  return ip.kind()==='ipv4' && ip.range()==='unicast' && address!=='168.63.129.16';
}

async function readPage(url, signal) {
  const addresses=await lookup(url.hostname,{family:4, all:true});
  if (!addresses.length || addresses.some(a=>!publicAddress(a.address))) throw Error('Non-public host');
  // Pin the validated DNS result while retaining TLS verification against the hostname.
  const res=await new Promise((resolve,reject)=>{
    get(url,{agent:false, family:4, signal, lookup:(_,opts,done)=>done(null,addresses[0].address,4),
      headers:{Accept:'text/html, application/xhtml+xml','user-agent':'KevinsNotes-Pages/1.0 (+https://kimkm1697.github.io/hello-blog/)'}},resolve).on('error',reject);
  });
  try {
    if ([301,302,303,307,308].includes(res.statusCode)) return {location:res.headers.location};
    if (res.statusCode!==200 || !/^(text\/html|application\/xhtml\+xml)\b/i.test(res.headers['content-type']||'')) return {};
    const parts=[];let bytes=0;
    for await (const part of res) {
      parts.push(part.subarray(0,196608-bytes));bytes+=part.length;
      if(bytes>=196608 || /<\/head\s*>/i.test(part.toString())) break;
    }
    return {html:Buffer.concat(parts).toString()};
  } finally {res.destroy();}
}

export async function fetchFields(raw, load=readPage) {
  const signal=AbortSignal.timeout(6500);
  let url=previewUrl(raw);
  for(let i=0;url && i<5;i++) {
    const {html,location}=await load(url,signal);
    if (location) { url=previewUrl(location,url);continue; }
    if(!html)return;
    const head=parse(html).childNodes.find(el=>el.tagName==='html')?.childNodes.find(el=>el.tagName==='head');
    const meta=Object.create(null);
    for (const el of head?.childNodes||[]) {
      if (el.tagName==='title')meta.title=el.childNodes[0]?.value;
      if (el.tagName!=='meta')continue;
      const attrs=Object.fromEntries(el.attrs.map(a=>[a.name,a.value]));
      const key=(attrs.property || attrs.name || attrs['http-equiv'] || '').toLowerCase();
      if(key && attrs.content)meta[key] ||= attrs.content;
    }
    const next=redirectTo(meta.refresh,url);
    if(!next)return fields(meta,url);
    url=next;
  }
}

// Deduplicate lookups within this build. An unavailable site must never break publication.
const jobs=new Map();
const lanes=Array.from({length:4},()=>Promise.resolve());
export function lookupPending(href) {
  const key=previewUrl(href)?.href;
  if(!key || key.startsWith('https://kimkm1697.github.io/'))return;
  if(!jobs.has(key)){
    const lane=jobs.size%lanes.length;
    lanes[lane]=lanes[lane].then(()=>fetchFields(key)).catch(()=>null);
    jobs.set(key,lanes[lane]);
  }
  return jobs.get(key);
}

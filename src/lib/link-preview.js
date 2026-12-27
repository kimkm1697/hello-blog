import { cardImage, publicUrl } from './format.js';

import { previewUrl } from './preview-fields.js';

export const workerEndpoint = 'https://hello-blog-cards.kimkm1697.workers.dev/preview';
const storageKey = 'kevins-notes-link-previews-v1';
const inFlight = new Map();
const ttl = 7 * 86400000;
const clean = (s, n) => typeof s === 'string'
  ? Array.from(s.replace(/[\s\u0000-\u001f]+/g, ' ').replaceAll('<','‹').replaceAll('>','›').trim()).slice(0,n).join('')
  : '';

export function metadata(data) {
  const title = clean(data?.title,180);
  const summary = clean(data?.description,250);
  const image = cardImage(data?.image?.url);
  if (!title && !summary && !image) throw Error('공개된 미리보기 정보가 없습니다.');
  return {title,summary,image};
}

function cache() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || '[]')
      .filter(row => row.expires > Date.now() && row.data && typeof row.key === 'string');
  } catch { return []; }
}

async function request(key) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),10000);
  try {
    const response = await fetch(workerEndpoint, {method:'POST',body:key,credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal:controller.signal});
    if (response.status === 429) throw Error('요청이 많습니다. 잠시 후 다시 시도하세요.');
    if (!response.ok) throw Error('페이지 정보를 불러오지 못했습니다.');
    const result = await response.json();
    if (result.status !== 'success' || result.statusCode >= 400) throw Error('페이지가 공개 정보를 제공하지 않습니다.');
    const data = metadata(result.data);
    try {
      const rows = cache().filter(row => row.key !== key);
      localStorage.setItem(storageKey,JSON.stringify([{key,expires:Date.now()+ttl,data},...rows].slice(0,40)));
    } catch {} // A full or disabled local store must not prevent insertion.
    return data;
  } finally { clearTimeout(timer); }
}

export function createLookup(site, posts) {
  const origin = new URL(site).origin;
  const index = new Map(posts.map(p => [p.path.replace(/\/$/,''),p]));
  return async (value, refresh=false) => {
    const url = publicUrl(value);
    if (!url) throw Error('비공개 또는 제한된 주소는 자동 조회하지 않습니다.');
    if (url.origin === origin || url.origin === location.origin) {
      const post = index.get(url.pathname.replace(/\/$/,''));
      if (!post) throw Error('블로그에 발행된 글을 찾지 못했습니다.');
      return metadata(post);
    }
    const key = previewUrl(value)?.href;
    if (!key) throw Error('공개 HTTPS 주소만 자동 조회할 수 있습니다.');
    const hit = !refresh && cache().find(row => row.key === key);
    if (hit) return metadata({title:hit.data.title,description:hit.data.summary,image:{url:hit.data.image}});
    if (!inFlight.has(key)) inFlight.set(key,request(key).finally(() => inFlight.delete(key)));
    return inFlight.get(key);
  };
}

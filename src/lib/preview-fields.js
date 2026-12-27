import { publicUrl, cardImage } from './format.js';

// Both the Worker and the Pages build validate every hop, including HTML redirects.
export function previewUrl(value, base) {
  try {
    const url = publicUrl(new URL(value,base).href);
    if (!url || url.protocol !== 'https:' || /(^|\.)(workers\.dev|nip\.io|sslip\.io|localtest\.me|localhost\.direct)$/i.test(url.hostname)) return null;
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    return url;
  } catch { return null; }
}

export function redirectTo(content, base) {
  const target = content?.match(/^\s*0\s*;\s*url\s*=\s*(.+?)\s*$/i)?.[1];
  if (!target) return null;
  const next = previewUrl(target.replace(/^['"]|['"]$/g,''),base);
  return next && next.origin === base.origin ? next : null;
}

export function fields(meta, base) {
  const clean = (s,n) => Array.from((s || '').replace(/[\s\u0000-\u001f]+/g,' ').trim()
    .replaceAll('<','‹').replaceAll('>','›')).slice(0,n).join('');
  const title = clean(meta['og:title'] || meta['twitter:title'] || meta.title,180);
  const description = clean(meta['og:description'] || meta['twitter:description'] || meta.description,250);
  const raw = meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'];
  const image = raw ? cardImage(previewUrl(raw,base)?.href) : '';
  return title || description || image ? {title,description,image:{url:image}} : null;
}

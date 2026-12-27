// These are the only inline HTML extensions used by Writing Studio.
export const colors = {green: '초록', blue: '파랑', rust: '적갈색', plum: '보라'};
export const tags = new Map([
  ['<u>', 'underline_open'], ['</u>', 'underline_close'],
  ['</span>', 'ink_close'], ['<br>', 'hardbreak'],
  ...Object.keys(colors).map(name => ['<span class="ink-' + name + '">', 'ink_open'])
]);

export function webUrl(value) {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {}
  return null;
}

export const cardPrefix = 'card:';
export const pendingPrefix = 'card-auto:';
export const localImage = path => /^\/[\w-]+\/images\/[\w.-]+\.(?:jpg|jpeg|webp|gif|avif|png|svg)$/i.test(path);

// Do not submit local hosts, IP literals, credentials, or common private links for previews.
export function publicUrl(value) {
  const url = webUrl(value);
  if (!url || url.href.length > 3000 || url.port) return null;
  const host = url.hostname.replace(/\.$/,'');
  if (!/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(host) ||
      /(^|\.)(localhost|local|intranet|internal|lan|home|corp|test|invalid|onion|localdomain|arpa|example)$/i.test(host)) return null;
  if (/(^|\.)(slack\.com|atlassian\.net|notion\.so|docs\.google\.com|drive\.google\.com|mail\.google\.com|sharepoint\.com)$/i.test(host)) return null;
  if (/(^|\.)(jira|intranet|vpn|admin|staging|devbox|sso|auth)\./i.test(host)) return null;
  if (/\/(login|signin|invite|reset-password|private|oauth|preview|drafts?)(\/|$)/i.test(url.pathname)) return null;
  if ([...url.searchParams.keys()].some(k => /token|password|secret|session|credential|signature|^auth|api.?key|^pass$|^key$|^sig$|^code$|^jwt$|^x-amz-|^x-goog-/i.test(k))) return null;
  url.hash = '';
  return url;
}

export function cardImage(value) {
  if (localImage(value)) return value;
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return '';
  const url = publicUrl(value);
  if (!url || /\.svgz?$/i.test(url.pathname)) return '';
  return url.href.replace(/\(/g,'%28').replace(/\)/g,'%29');
}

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
export const localImage = path => /^\/[\w-]+\/images\/[\w.-]+\.(?:jpg|jpeg|webp|gif|avif|png|svg)$/i.test(path);

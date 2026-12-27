// Keep snapshots flat. A restored draft keeps the current file's SHA.
export function withHistory(doc, previous, manual, now=Date.now()) {
  const versions = [...(previous?.versions || [])];
  const changed = previous && (previous.body !== doc.body ||
    JSON.stringify(previous.meta) !== JSON.stringify(doc.meta));
  if (changed && (manual || previous.checkpoint || !versions.length ||
      now - (previous.versionTime || 0) >= 60000)) {
    versions.unshift({savedAt:previous.savedAt || now,meta:previous.meta,body:previous.body});
  }
  return {...doc,savedAt:now,checkpoint:manual,
    versionTime:versions.length !== (previous?.versions?.length || 0) ? now : previous?.versionTime,
    versions:versions.slice(0,10)};
}

export function readingStats(doc) {
  const body = doc.textBetween(0,doc.content.size,' ',node =>
    node.type.name === 'card' ? node.attrs.title : ' ').replace(/\s+/g,' ').trim();
  const letters = Array.from(body).length;
  // Rough editorial estimate for mixed Korean and English text.
  const cjk = body.match(/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length || 0;
  const words = body.match(/[\p{Script=Latin}0-9]+/gu)?.length || 0;
  const minutes = Math.max(letters ? 1 : 0, Math.ceil(cjk / 450 + words / 220));
  return letters.toLocaleString('ko-KR') + '자 · 약 ' + minutes + '분';
}

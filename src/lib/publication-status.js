const storageKey = 'studio-last-publication-v1';
const workflow = 'https://api.github.com/repos/kimkm1697/hello-blog/actions/workflows/deploy.yml/runs';
const runsPage = 'https://github.com/kimkm1697/hello-blog/actions';
const slug = /^[a-z0-9][a-z0-9_-]{0,179}$/i;
const sha = /^[a-f0-9]{40}$/;
const options = {cache:'no-store', credentials:'omit', redirect:'error'};

function valid(receipt) {
  return receipt && typeof receipt.id === 'string' && slug.test(receipt.id) &&
    (receipt.parent === null || (typeof receipt.parent === 'string' && slug.test(receipt.parent))) &&
    typeof receipt.title === 'string' && sha.test(receipt.file) &&
    (!receipt.commit || sha.test(receipt.commit)) && Number.isFinite(receipt.time);
}

function publicationUrl(base, receipt, stamp) {
  const page = (receipt.parent || receipt.id).toLowerCase();
  const url = new URL(base + '/posts/' + encodeURIComponent(page) + '/', location.origin);
  url.searchParams.set('v', receipt.file.slice(0,10) + '.' + stamp.toString(36));
  if (receipt.parent) url.hash = 'log-' + receipt.id.toLowerCase();
  return url;
}

async function pageReady(url, receipt) {
  try {
    const res = await fetch(url, {...options, signal:AbortSignal.timeout(7000)});
    if (!res.ok) return false;
    const html = await res.text();
    const end = html.indexOf('</head>');
    if (end < 0) return false;
    const head = new DOMParser().parseFromString(html.slice(0,end) + '</head>', 'text/html').head;
    const key = receipt.id.toLowerCase() + ':' + receipt.file;
    return [...head.querySelectorAll('meta[name="studio-version"]')].some(meta => meta.content === key);
  } catch { return false; }
}

async function checkWorkflow(commit) {
  try {
    const url = new URL(workflow);
    url.search = new URLSearchParams({branch:'main', event:'push', head_sha:commit, per_page:'1'});
    const res = await fetch(url, {...options, signal:AbortSignal.timeout(5500)});
    if (res.ok) {
      const {workflow_runs:runs} = await res.json();
      return runs.find(run => run.head_sha === commit && run.head_branch === 'main' && run.event === 'push') ?? null;
    }
  } catch {}
}

export function publicationStatus(base) {
  const el = id => document.getElementById('publication' + (id ? '-' + id : ''));
  const panel = el('');
  let receipt, timer, generation = 0, started = 0, nextWorkflow = 0, lastRun, checking = false;
  function store(value) {
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }
  function stop() {
    clearTimeout(timer);
    checking = false;
    generation++;
  }
  function render(phase, stage, detail, url) {
    const retry = phase === 'unconfirmed' || phase === 'failed';
    panel.hidden = false;
    panel.dataset.phase = phase;
    if (el('stage').textContent !== stage) el('stage').textContent = stage;
    if (el('detail').textContent !== detail) el('detail').textContent = detail;
    el('view').hidden = !url;
    if (url) el('view').href = url.href;
    else el('view').removeAttribute('href');
    el('retry').hidden = !retry;
    el('run').hidden = !retry;
    if (retry) el('run').href = Number.isSafeInteger(lastRun?.id) ? runsPage + '/runs/' + lastRun.id : runsPage;
    el('close').hidden = phase === 'saving';
  }
  async function check() {
    if (!receipt || checking || document.hidden) return;
    clearTimeout(timer);
    checking = true;
    const own = generation;
    const now = Date.now();
    const slow = now - started >= 4 * 60 * 1000;
    const url = publicationUrl(base, receipt, now);
    const readRun = receipt.commit && now >= nextWorkflow && lastRun?.status !== 'completed';
    const [ready, run] = await Promise.all([
      pageReady(url, receipt),
      readRun ? checkWorkflow(receipt.commit) : undefined
    ]);
    if (own !== generation) return;
    checking = false;
    if (readRun) {
      const interval = slow || run === undefined ? 60000 : run?.status === 'in_progress' ? 20000 : 6000;
      nextWorkflow = Date.now() + interval;
      if (run !== undefined) lastRun = run;
    }
    if (ready) {
      render('live', '배포 완료', receipt.title, url);
      return;
    }
    if (lastRun?.status === 'completed' && ['failure','timed_out','action_required','startup_failure'].includes(lastRun.conclusion)) {
      render('failed','GitHub 저장 완료 · 배포 실패',receipt.title);
      return;
    }
    let stage = 'GitHub 저장 완료 · 블로그 반영 확인 중';
    if (lastRun === null || ['queued','waiting','requested','pending'].includes(lastRun?.status)) stage = 'GitHub 저장 완료 · 배포 대기 중';
    if (lastRun?.status === 'in_progress') stage = 'GitHub 저장 완료 · 블로그에 배포 중';
    if (lastRun?.conclusion === 'success') stage = '배포 처리 완료 · 공개 페이지 확인 중';
    render(slow ? 'unconfirmed' : 'pending',stage,receipt.title);
    timer = setTimeout(check, slow ? 30000 : 6000);
  }
  function watch(value) {
    stop();
    receipt = value;
    nextWorkflow = 0;
    lastRun = null;
    started = Date.now();
    store(receipt);
    render('pending','GitHub 저장 완료 · 배포 대기 중',receipt.title);
    void check();
  }
  function clear() {
    stop();
    receipt = null;
    store(null);
    panel.hidden = true;
  }
  el('retry').onclick = () => { if (receipt) watch(receipt); };
  el('close').onclick = clear;
  const resume = () => {
    if (!document.hidden && ['pending','unconfirmed'].includes(panel.dataset.phase)) void check();
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('online', resume);
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (valid(saved) && Date.now() - saved.time < 86400000) watch(saved);
  } catch {}
  return {
    preparing(title) {
      clear();
      render('saving','발행 준비 중 · 초안 동기화',title);
    },
    saving(title) {
      clear();
      render('saving','GitHub에 저장 중',title);
    },
    saved(doc, result) {
      watch({id:doc.id, parent:doc.meta.kind === 'reading-log' ? doc.meta.parent : null,
        title:doc.meta.title, file:result.content.sha, commit:result.commit?.sha, time:Date.now()});
    },
    error(message) { render('error','GitHub 저장 상태를 확인해 주세요',message); },
    clear
  };
}

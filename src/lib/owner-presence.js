import {
  acceptTabSession, createProof, grantTabSession, savedSession, sessionChangeEvent, studioApi
} from './github-login.js';

const channelName = 'kevins-notes-owner-presence';
const verificationTtl = 45_000;
const refreshEvery = 20_000;

// The verifier stays in the requesting Studio tab. A grant on the channel
// cannot be used as a Studio session or redeemed without that verifier.
export async function requestTabSession() {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const { verifier, challenge } = await createProof();
    const id = crypto.randomUUID();
    const channel = new BroadcastChannel(channelName);

    return await new Promise(resolve => {
      const timeout = setTimeout(() => {
        channel.close();
        resolve(undefined);
      }, 2200);
      channel.addEventListener('message', ({ data }) => {
        if (data?.type !== 'handoff-grant' || data.id !== id || typeof data.grant !== 'string') return;
        clearTimeout(timeout);
        channel.close();
        void acceptTabSession(data.grant, verifier).then(resolve, () => resolve(undefined));
      });
      channel.postMessage({ type: 'handoff-request', id, challenge });
    });
  } catch {
    return;
  }
}

export function watchOwnerPresence(editLink = null) {
  let channel;
  let requestId;
  let verification;
  let visibilityTimer;
  let refreshTimer;
  let visibleUntil = 0;

  function verifySession() {
    const session = savedSession();
    if (!session) return Promise.resolve(0);

    const now = Date.now();
    if (verification?.ticket === session.ticket && verification.recheckAt > now) {
      return verification.result;
    }

    const expires = Math.min(now + verificationTtl, session.expiry * 1000);
    const result = fetch(studioApi + '/session', {
      headers: { Authorization: 'Bearer ' + session.ticket },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000)
    }).then(response => {
      if (response.status !== 204 || savedSession()?.ticket !== session.ticket) return 0;
      return expires;
    }).catch(() => 0);

    verification = { ticket: session.ticket, recheckAt: now + 10_000, result };
    return result;
  }

  function hideLink() {
    clearTimeout(visibilityTimer);
    visibleUntil = 0;
    if (editLink) editLink.hidden = true;
  }

  function showLink(expires) {
    if (!editLink || !Number.isFinite(expires)) return;
    const now = Date.now();
    const deadline = Math.min(expires, now + verificationTtl);
    if (deadline <= now || deadline <= visibleUntil) return;

    visibleUntil = deadline;
    editLink.hidden = false;
    clearTimeout(visibilityTimer);
    visibilityTimer = setTimeout(hideLink, deadline - now);
  }

  function refresh() {
    if (!editLink || document.hidden) return;
    const id = crypto.randomUUID();
    requestId = id;
    channel?.postMessage({ type: 'check', id });
    void verifySession().then(expires => {
      if (requestId === id) showLink(expires);
    });
  }

  function refreshAfterChange() {
    verification = undefined;
    requestId = undefined;
    hideLink();
    refresh();
  }

  function receive({ data }) {
    if (data?.type === 'changed') {
      refreshAfterChange();
    } else if (data?.type === 'verified' && requestId && data.id === requestId) {
      showLink(data.expires);
    } else if (data?.type === 'handoff-request' && typeof data.id === 'string' && data.id.length === 36 &&
      typeof data.challenge === 'string' && /^[A-Za-z0-9_-]{43}$/.test(data.challenge)) {
      const session = savedSession();
      if (!session) return;
      const source = channel;
      void grantTabSession(data.challenge, session.ticket).then(grant => {
        if (source && source === channel && savedSession()?.ticket === session.ticket && typeof grant === 'string') {
          source.postMessage({ type: 'handoff-grant', id: data.id, grant });
        }
      }).catch(() => {});
    } else if (data?.type === 'check' && typeof data.id === 'string' && data.id.length === 36) {
      const source = channel;
      void verifySession().then(expires => {
        if (source && source === channel && expires > Date.now()) {
          source.postMessage({ type: 'verified', id: data.id, expires });
        }
      });
    }
  }

  function start() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(channelName);
        channel.addEventListener('message', receive);
        if (savedSession()) channel.postMessage({ type: 'changed' });
      } catch {
        // Same-tab verification still works when cross-tab messaging is unavailable.
      }
    }
    if (!editLink) return;
    refresh();
    refreshTimer = setInterval(refresh, refreshEvery);
  }

  window.addEventListener(sessionChangeEvent, () => {
    channel?.postMessage({ type: 'changed' });
    refreshAfterChange();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener('pagehide', () => {
    const source = channel;
    channel = undefined;
    if (source && savedSession()) source.postMessage({ type: 'changed' });
    source?.close();
    requestId = undefined;
    hideLink();
    clearInterval(refreshTimer);
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) start();
  });
  start();
}

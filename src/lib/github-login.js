// Use a top-level redirect so iOS and Android browsers need neither popups nor third-party cookies.
export const studioApi='https://hello-blog-studio.kimkm1697.workers.dev';
export const sessionChangeEvent='studio-session-change';
const callback='https://kimkm1697.github.io/hello-blog/admin/';
const loginKey='studio-pkce-v1', sessionKey='studio-ticket-v1';
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function createProof(){
  const verifier=random();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  return {verifier,challenge:base64url(new Uint8Array(digest))};
}

async function call(path,options={}) {
  const res=await fetch(studioApi+path,{credentials:'omit',cache:'no-store',redirect:'error',...options});
  const data=await res.json();
  if(!res.ok){
    if(data.message==='owner')throw Error('블로그 소유자 kimkm1697 계정으로 로그인하세요.');
    if(data.message==='installation')throw Error('GitHub 앱 설치 설정에서 hello-blog 저장소 하나만 선택하세요.');
    if(res.status===429)throw Error('로그인 요청이 많습니다. 1분 뒤 다시 시도하세요.');
    throw Error('로그인을 완료하지 못했습니다. GitHub 로그인을 다시 시도하세요.');
  }
  return data;
}

export async function startLogin(document) {
  if(location.origin+location.pathname!==callback)throw Error('블로그의 정식 관리자 주소에서 로그인하세요.');
  let clientId;
  try {({clientId}=await call('/config'));} catch {}
  if(!clientId)throw Error('로그인 서비스에 연결되지 않았습니다. 잠시 후 다시 시도하거나 발행 설정에서 개인 토큰으로 연결하세요.');
  const {verifier,challenge}=await createProof();
  const state=random();
  const query=new URLSearchParams({client_id:clientId,redirect_uri:callback,state,login:'kimkm1697',
    code_challenge:challenge,code_challenge_method:'S256'});
  try {sessionStorage.setItem(loginKey,JSON.stringify({state,verifier,at:Date.now(),document}));}
  catch {throw Error('이 탭의 저장 공간이 부족합니다. 초안을 백업한 후 다시 시도하세요.');}
  location.assign('https://github.com/login/oauth/authorize?'+query);
}

export function savedSession(){
  try {
    const saved=JSON.parse(sessionStorage.getItem(sessionKey));
    if(saved?.ticket&&saved.expiry*1000>Date.now())return saved;
    clearSession();
  }catch{}
}
function rememberSession({ticket,expiry}){
  if(typeof ticket!=='string'||!ticket||!(expiry*1000>Date.now()))throw Error('로그인 세션이 만료되었습니다.');
  const session={ticket,expiry};
  sessionStorage.setItem(sessionKey,JSON.stringify(session));
  window.dispatchEvent(new Event(sessionChangeEvent));
  return session;
}

export async function grantTabSession(challenge,ticket){
  const data=await call('/session/handoff',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ticket},
    body:JSON.stringify({challenge}),signal:AbortSignal.timeout(3000)
  });
  return data.grant;
}

export async function acceptTabSession(grant,verifier){
  const data=await call('/session/accept',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({grant,verifier}),signal:AbortSignal.timeout(4500)
  });
  return rememberSession(data);
}
export function clearSession(){
  try{
    if(sessionStorage.getItem(sessionKey)===null)return;
    sessionStorage.removeItem(sessionKey);
    window.dispatchEvent(new Event(sessionChangeEvent));
  }catch{}
}
export async function logout(ticket){
  clearSession();
  try {return (await call('/logout',{method:'POST',headers:{Authorization:'Bearer '+ticket}})).ok;}
  catch{return false;}
  finally{window.dispatchEvent(new Event(sessionChangeEvent));}
}

export function readRedirect(){
  const params=new URLSearchParams(location.search);
  const returned=params.has('code')||params.has('error')||params.has('state');
  if(returned)history.replaceState(null,'',location.pathname);
  let pending;
  try {
    pending=JSON.parse(sessionStorage.getItem(loginKey));
    sessionStorage.removeItem(loginKey);
  }catch{}
  if(!returned&&!pending)return null;
  return {
    document:pending?.document,
    async exchange(){
      if(!returned||params.has('error'))throw Error('GitHub 로그인을 취소했습니다.');
      if(!pending||pending.state!==params.get('state')||Date.now()-pending.at>600000||!params.get('code'))
        throw Error('로그인 요청이 만료되었거나 일치하지 않습니다. 같은 탭에서 다시 로그인하세요.');
      const data=await call('/login',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({code:params.get('code'),verifier:pending.verifier})});
      return rememberSession(data);
    }
  };
}

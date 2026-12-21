/* NFC visit UI. Never treats URL navigation as a scan. */
(function(){
"use strict";
const API="https://kanatake-api.la-kofu.workers.dev";
const LINK_ORIGIN="https://kimura-jane.github.io", LINK_PATH="/kanatae-app/nfc/";
const el=id=>document.getElementById(id);
let policy=null, device="", reader=null, controller=null, starting=false, scanning=false, busy=false, active=false, generation=0, policySeq=0, expires=0, nativeAvailable=false, nativeBackground=false;
let onRead=null;
let lastRead=null;
let suspended=false, qrActive=false;
function foreground(){return !suspended && !document.hidden && window.top===window.self;}
function webReady(){return active&&!qrActive&&foreground()&&!!onRead&&nfcEnabled()&&!nativeAvailable&&supportsWebNfc();}
function qrAllowed(){return policy?.qr_allowed!==false || policy?.qr_exception===true;}
function nfcEnabled(){return policy?.nfc_enabled===true;}
function supportsWebNfc(){return typeof window.NDEFReader==="function" && window.isSecureContext;}
function bridge(){return window.Capacitor?.Plugins?.KanatakeNfc;}
function parseTagUrl(raw,serial,source){
  // Use the exact written format. URL parsing alone would normalize dot paths,
  // escaped characters, redundant separators or even an empty query.
  const prefix=LINK_ORIGIN+LINK_PATH;
  if(typeof raw!=="string"||!raw.startsWith(prefix))return null;
  const fields=/^#k=([0-9a-f]{64})&m=([0-9a-fA-F]{14})x([0-9a-fA-F]{6})$/.exec(raw.slice(prefix.length));
  if(!fields)return null;
  const [,k,tagUid,counter]=fields;
  const uid=tagUid.toLowerCase();
  if(serial && (typeof serial!=="string" || serial.replace(/[:-]/g,"").toLowerCase()!==uid))return null;
  if(!serial && source!=="ios_background")return null;
  return {checkin_method:"nfc",nfc_uid:uid,nfc_counter:counter.toLowerCase(),nfc_token:k,nfc_source:source};
}
function render(){
  const allowed=qrAllowed(), nfc=nfcEnabled()&&(nativeAvailable||supportsWebNfc())&&!(policy?.qr_exception&&!nativeAvailable&&!supportsWebNfc());
  if(!allowed&&!el("qr-visit-panel").hidden)document.dispatchEvent(new Event("kanatake:stopqr"));
  el("qr-visit-panel").hidden=!allowed;
  el("qr-transition-note").hidden=!allowed;
  const cutoff = Date.parse(policy?.qr_cutoff_jst);
  let note = "現在はQRコードでも受付できます。";
  if (policy?.qr_exception === true) {
    note = "この端末はQRコードでの来店受付が許可されています。";
  } else if (Number.isFinite(cutoff) && Date.parse(policy?.server_time) < cutoff && Date.now() < cutoff) {
    const date = new Date(cutoff + 9 * 3600000);
    note = date.getUTCFullYear() + "年" + (date.getUTCMonth() + 1) + "月" + date.getUTCDate() + "日からはNFCタグで受付します。";
  }
  el("qr-transition-note").textContent = note;
  el("nfc-visit-panel").hidden=!nfc;
  el("nfc-visit-start").hidden=!nfc||scanning||(nativeAvailable&&nativeBackground&&!el("nfc-visit-start").dataset.fallback);
  el("visit-policy-message").textContent=!allowed&&!nfc?"NFC受付には対応端末と最新版のアプリが必要です。QR受付の許可については下記の連絡先へご相談ください。":"";
}
function stop(){
  generation++;controller?.abort();controller=null;reader=null;starting=false;scanning=false;
  render();
}
async function dispatch(payload){
  if(!payload||busy||!nfcEnabled()||!onRead)return;
  busy=true;
  try{await onRead(payload);}finally{busy=false;}
}
async function scan(){
  if(starting||scanning||!foreground()||!nfcEnabled()||!onRead)return;
  const result=el("qr-result");if(result){result.textContent="";result.className="result-text";}
  if(nativeAvailable){
    if(!active)return;
    try{await bridge().scan();}
    catch{el("nfc-visit-message").textContent="NFCを読み取れませんでした。もう一度お試しください。（NFC-99）";}
    return;
  }
  if(!webReady())return;
  const myGeneration=++generation;
  starting=true;
  const ctl=new AbortController();controller=ctl;
  try{
    const instance=new NDEFReader();reader=instance;
    instance.addEventListener("reading",event=>{
      if(myGeneration!==generation||!webReady()||busy||event.isTrusted!==true)return;
      const records=event.message?.records;
      if(records?.length!==1||records[0]?.recordType!=="url"||!records[0].data){el("nfc-visit-message").textContent="店舗のNFCタグを読み取ってください。（NFC-20）";return;}
      const raw=new TextDecoder().decode(records[0].data);
      const payload=parseTagUrl(raw,event.serialNumber,"android_webnfc");
      if(payload){
        // Repeated reader callbacks while the phone is still touching the tag.
        const now=performance.now();
        if(lastRead?.uid===payload.nfc_uid && now-lastRead.time<2500)return;
        lastRead={uid:payload.nfc_uid,time:now};
        dispatch(payload).catch(()=>{el("nfc-visit-message").textContent="受付できませんでした。もう一度タッチしてください。（NFC-21）";});
      } else el("nfc-visit-message").textContent="店舗のNFCタグを読み取ってください。（NFC-20）";
    });
    instance.addEventListener("readingerror",()=>{if(myGeneration===generation)el("nfc-visit-message").textContent="もう一度タグにタッチしてください。（NFC-22）";});
    await instance.scan({signal:ctl.signal});
    if(myGeneration!==generation||!webReady()){ctl.abort();return;}
    scanning=true;el("nfc-visit-message").textContent="お店のマークにスマホをタッチ";
  }catch{
    if(myGeneration===generation){el("nfc-visit-message").textContent="NFCをオンにして読み取りを開始してください。（NFC-23）";ctl.abort();controller=null;reader=null;}
  }finally{if(myGeneration===generation){starting=false;render();}}
}
async function autoScan(){
  // Once permission has been granted, listen on every visible app tab.
  // Never prompt automatically or invoke scan from a URL payload.
  if(!webReady()||starting||scanning)return;
  const seq=generation;
  try{
    const p=await navigator.permissions.query({name:"nfc"});
    if(seq!==generation||!webReady()||starting||scanning)return;
    if(p.state==="granted")await scan();
    else el("nfc-visit-message").textContent=p.state==="denied"
      ?"ブラウザのサイト設定でNFCを許可してください。（NFC-24）"
      :"初回だけNFCの読み取りを許可してください。次からはタッチだけで受付できます。";
  }catch{}
}
function cachedPolicy(){
  try{const c=JSON.parse(localStorage.getItem("kanatake_visit_policy_v1")||"null");
    if(c?.device===device&&typeof c.policy?.qr_allowed==="boolean"&&typeof c.policy?.qr_exception==="boolean"&&typeof c.policy?.nfc_enabled==="boolean")return c.policy;
  }catch{}
  return null;
}
async function refresh(){
  if(!device)return;
  const seq=++policySeq, id=device;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 6000);
  try{
    const res=await fetch(API+"/checkin-policy",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({device_id:id}),cache:"no-store",signal:abort.signal});
    if(!res.ok)return;
    const p=await res.json();
    if(p.ok!==true||typeof p.qr_allowed!=="boolean"||typeof p.qr_exception!=="boolean"||typeof p.nfc_enabled!=="boolean"||!Number.isFinite(Date.parse(p.server_time)))return;
    if(seq!==policySeq||id!==device)return;
    policy=p;
    try{localStorage.setItem("kanatake_visit_policy_v1",JSON.stringify({device,policy}));}catch{}
  }catch{}finally{
    clearTimeout(timer);
    if(seq===policySeq&&id===device){if(!nfcEnabled()&&(starting||scanning))stop();render();autoScan();}
  }
}
async function init(id,callback){
  if(!id)return;
  device=id;onRead=callback;policy=cachedPolicy();
  try{
    if(window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.isPluginAvailable?.("KanatakeNfc")){
      const cap=await bridge().capabilities();
      nativeAvailable=cap.available===true;nativeBackground=cap.background===true;
      if(nativeAvailable){
        await bridge().addListener("tagRead",event=>{
          const source=event.source;
          if(!["ios_reader"].includes(source))return;
          const payload=parseTagUrl(event.url,event.uid||"",source);
          if(payload)dispatch(payload).catch(()=>{});
        });
        // A native pending-read API is required for cold launches; never use window.location as proof.
        const pending=await bridge().takePending();
        await refresh();
        for(const event of pending.events||[]){
          if(!["ios_reader"].includes(event.source))continue;
          const payload=parseTagUrl(event.url,event.uid||"",event.source);
          if(payload)await dispatch(payload);
        }
      }
    }
  }catch{nativeAvailable=false;nativeBackground=false;}
  render();autoScan();await refresh();
}
function enter(){if(!active)qrActive=false;active=true;render();refresh();autoScan();}
function leave(){active=false;stop();}
function prepareQr(){qrActive=true;stop();}
el("nfc-visit-start").addEventListener("click",()=>{qrActive=false;document.dispatchEvent(new Event("kanatake:stopqr"));void scan();});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)stop();
  else if(foreground()){refresh();autoScan();}
});
window.addEventListener("pagehide",()=>{suspended=true;stop();});
window.addEventListener("pageshow",()=>{
  if(!suspended)return;
  suspended=false;
  if(foreground()){refresh();autoScan();}
});
window.addEventListener("online",()=>{if(foreground())refresh();});
window.KanatakeVisit={init,enter,leave,qrAllowed,parseTagUrl,refresh,prepareQr};
})();

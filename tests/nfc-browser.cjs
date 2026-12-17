// From root: node tests/nfc-browser.cjs (Playwright + Chromium installed separately).
// The page and app run in Chromium. No real NFC, accounts, network or store navigation.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const base = 'https://kimura-jane.github.io/kanatae-app/';
const tag = base + 'nfc/#k=' + 'a'.repeat(64) + '&m=04010203040506x0000FC';
const apple = 'https://apps.apple.com/jp/app/id6760612778';
const google = 'https://play.google.com/store/apps/details?id=com.kanatake.app';
const queue = 'kanatake_pending_checkins_v1';

async function session(browser, ua, standalone = false, permission = 'granted') {
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (' + ua + ')', serviceWorkers: 'block',
    viewport: { width: 360, height: 740 }
  });
  const calls = [], errors = [], destinations = [];
  let points = 5, policyEnabled = true;
  await ctx.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.href.startsWith(base)) {
      let name = url.pathname.slice('/kanatae-app/'.length);
      if (!name || name.endsWith('/')) name += 'index.html';
      const file = path.resolve(root, name);
      if (file.startsWith(root + path.sep) && fs.existsSync(file))
        return route.fulfill({ path: file });
      return route.fulfill({status: 404, body: ''});
    }
    if (request.isNavigationRequest()) {
      destinations.push([url.href, request.headers().referer]);
      return route.fulfill({contentType:'text/html',body:'<title>Mock store</title>'});
    }
    if (url.host !== 'kanatake-api.la-kofu.workers.dev') return route.abort();
    const body = request.postDataJSON();
    const p = url.pathname;
    if (p === '/checkin-v2') {
      calls.push(body);
      if (calls.length > 1) return route.fulfill({status:409,json:{error:'already checked in today'}});
      points++;
    }
    const json = p === '/checkin-policy'
      ? {ok:true,nfc_enabled:policyEnabled,qr_allowed:true,qr_exception:false,server_time:new Date().toISOString()}
      : {ok:true,current_points:points,total_redeemed:0,history:[]};
    return route.fulfill({json});
  });
  await ctx.addInitScript(({standalone,permission})=>{
    const mm = window.matchMedia.bind(window);
    window.matchMedia = query=>query.includes('display-mode') ? {matches:standalone} : mm(query);
    if (!location.pathname.endsWith('/kanatae-app/')) return;
    localStorage.setItem('kanatake_device_id', 'dev_existing');
    window.fakeReaders=[];
    navigator.permissions.query=async()=>({state:permission});
    window.NDEFReader=class {
      constructor(){window.fakeReaders.push(this);}
      addEventListener(name,fn){this[name]=fn;}
      async scan({signal}){this.signal=signal;}
    };
    window.readTag=(url,serial='04:01:02:03:04:05:06',trusted=true)=>{
      const record={recordType:'url',data:new TextEncoder().encode(url)};
      window.fakeReaders.at(-1).reading({isTrusted:trusted,serialNumber:serial,message:{records:[record]}});
    };
  },{standalone,permission});
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(6000);
  return {page,calls,destinations,ctx,disable:()=>{policyEnabled=false;},
    finish:async()=>{assert.deepEqual(errors,[]);await ctx.close();}};
}

async function run(browser) {
  for (const [ua,route,store,standalone] of [
    ['Android 16','nfc/',google], ['iPhone','nfc/',apple],
    ['Android 16','nfc/staging/',google,true], ['iPhone','nfc/staging/',apple]
  ]) {
    const s = await session(browser,ua,standalone);
    await s.page.goto(tag.replace('nfc/',route),{waitUntil:'commit'});
    await s.page.waitForURL(url=>url.href.replace(/#$/,'')===store);
    assert.deepEqual(s.destinations,[[store,undefined]]);
    assert.equal(s.calls.length,0);
    await s.finish();
  }
  console.log('Both paths → correct iOS/Android store, no referrer, no credential, no award');
  const d = await session(browser,'Desktop');
  await d.page.goto(tag);
  assert.equal(d.page.url(),base+'nfc/');
  assert.equal(await d.page.locator('nav a').count(),2);
  assert.equal(await d.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(d.calls.length,0);
  await d.finish();

  const t = await session(browser,'Android 16',true);
  await t.page.goto(tag,{waitUntil:'commit'});
  await t.page.waitForSelector('#page-qr.active');
  assert.equal(t.page.url(),base);
  assert.equal(t.calls.length,0);
  assert.equal(t.destinations.length,0);
  await t.finish();
  console.log('Desktop choices and Android standalone launch → clean Visit screen only');

  const m = await session(browser,'Android 16',true,'prompt');
  await m.page.goto(base+'#visit-nfc');
  await m.page.waitForSelector('#nfc-visit-start');
  assert.equal(await m.page.evaluate(()=>fakeReaders.length),0);
  await m.page.locator('#nfc-visit-start').click();
  await m.page.waitForSelector('#nfc-visit-start',{state:'hidden'});
  assert.equal(await m.page.evaluate(()=>fakeReaders.length),1);
  assert.equal(m.calls.length,0);
  await m.finish();
  console.log('First-use permission is explicit, then start button disappears');

  const s = await session(browser,'Android 16',true);
  const p = s.page;
  await p.goto(base);
  await p.waitForFunction(()=>fakeReaders.length===1);
  assert.equal(await p.locator('#page-home').isVisible(),true);
  await p.evaluate(u=>{
    readTag(u,''); readTag(u,'00:11:22:33:44:55:66'); readTag(u,undefined,false);
    readTag(u.replace('/nfc/','/nfc/staging/'));
    readTag(u.replace('/nfc/','/nfc/?k=test'));
    readTag(u.replace('kimura-jane.github.io','example.com'));
    readTag(u.replace('/nfc/','/other/../nfc/'));
    readTag(u+'&extra=1');
    readTag(u.replace('x0000FC','x00ZZ00'));
  },tag);
  await p.waitForTimeout(80);
  assert.equal(s.calls.length,0);
  assert.equal(await p.locator('#page-home').isVisible(),true);
  await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await p.evaluate(()=>fakeReaders.at(-1).signal.aborted),true);
  await p.evaluate(u=>readTag(u),tag);
  assert.equal(s.calls.length,0);
  await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await p.waitForFunction(()=>fakeReaders.length===2);
  await p.evaluate(()=>{switchPage('qr');switchPage('coupon');});
  await p.evaluate(u=>{readTag(u);readTag(u);},tag);
  await p.waitForFunction(()=>document.querySelector('#stamp-current').textContent==='6');
  assert.equal(s.calls.length,1);
  assert.equal(s.calls[0].device_id,'dev_existing');
  assert.equal(s.calls[0].nfc_source,'android_webnfc');
  assert.equal(s.calls[0].nfc_counter,'0000fc');
  assert.equal(s.calls[0].qr_data,'');
  assert.equal(await p.locator('#page-qr').isVisible(),true);
  assert.equal(await p.locator('#nfc-visit-start').isVisible(),false);
  assert.equal(await p.locator('#qr-start-btn').isVisible(),true);
  s.disable();
  await p.evaluate(()=>window.KanatakeVisit.refresh());
  assert.equal(await p.evaluate(()=>fakeReaders.at(-1).signal.aborted),true);
  await p.evaluate(u=>readTag(u),tag);
  assert.equal(s.calls.length,1);
  await s.finish();
  console.log('Foreground listener, invalid inputs, hide/resume, QR, duplicate callbacks and policy off verified');

  const o=await session(browser,'Android 16',true);
  await o.page.goto(base);
  await o.page.waitForFunction(()=>fakeReaders.length===1);
  await o.page.evaluate(()=>Object.defineProperty(navigator,'onLine',{value:false,configurable:true}));
  await o.page.evaluate(u=>readTag(u),tag);
  await o.page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.records.length===1,queue);
  assert.equal(o.calls.length,0);
  const id=await o.page.evaluate(k=>JSON.parse(localStorage.getItem(k)).records[0].id,queue);
  await o.page.reload();
  await o.page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.records.length===0,queue);
  assert.equal(o.calls.length,1);
  assert.equal(o.calls[0].request_id,id);
  await o.page.waitForFunction(()=>fakeReaders.length===1);
  await o.page.evaluate(u=>readTag(u),tag.replace('0000FC','0000FD'));
  await o.page.waitForFunction(()=>document.querySelector('#qr-result').textContent.includes('すでに'));
  assert.equal(await o.page.locator('#stamp-current').textContent(),'6');
  await o.finish();
  console.log('Offline queue → relaunch and sync once → same-day 409 keeps points unchanged');
}

(async()=>{
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  try { await run(browser); } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});


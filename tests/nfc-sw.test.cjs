"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const {createHash} = require("node:crypto");
const base = "https://kimura-jane.github.io/kanatae-app/";
const src = file => readFileSync(path.join(__dirname,"..",file),"utf8");

function makeWorker() {
  const handlers = {}, cache = new Map(), fetches = [], removed = [];
  let online=true;
  vm.runInNewContext(src("sw.js"), {
    URL,Response,Promise,
    self:{ registration:{scope:base}, location:new URL(base),
      addEventListener:(event,fn)=>{ handlers[event]=fn; },clients:{claim:async()=>{}}
    },
    caches:{
      keys:async()=>["kanatake-v23","kanatake-v24","different-app","kanatake-stage"],
      delete:async key=>removed.push(key),
      open:async()=>({put:async(k,v)=>cache.set(k,v),match:async k=>cache.get(k)?.clone()})
    },
    fetch:async(url,options)=>{
      fetches.push({url,options});
      if(!online)throw new Error("offline");
      const file=new URL(url).pathname.slice("/kanatae-app/".length)+"index.html";
      return new Response(src(file));
    }
  });
  return {cache,fetches,removed,offline(){online=false;},
    activate:()=>new Promise(resolve=>handlers.activate({waitUntil:resolve})),
    open:url=>new Promise(resolve=>handlers.fetch({request:{url,method:"GET",mode:"navigate"},respondWith:resolve}))
  };
}
test("NFC landing pages have pinned scripts and explicit no-referrer policy",()=>{
  for(const suffix of ["nfc/","nfc/staging/"]){
    const html=src(suffix+"index.html");
    const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const hash=createHash("sha256").update(script).digest("base64");
    assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
    assert.ok(html.includes('name="referrer" content="no-referrer"'));
    assert.doesNotMatch(script,/fetch\(|localStorage|sessionStorage|\.hash|\.search|\.href|checkin-v2|sendBeacon/);
    assert.match(script,/history\.replaceState/);
  }
});
test("service worker never sends or caches a tag credential or substitutes the app offline",async()=>{
  const sw=makeWorker();
  for(const suffix of ["nfc/","nfc/staging/"]){
    const url=base+suffix;
    const response=await sw.open(url+"?sensitive=fixture#k=fixture");
    assert.equal(await response.text(),src(suffix+"index.html"));
    assert.equal(sw.fetches.at(-1).url,url);
    assert.equal(sw.fetches.at(-1).options.referrerPolicy,"no-referrer");
    assert.equal(sw.fetches.at(-1).options.redirect,"error");
    assert.equal(sw.cache.has(url),true);
  }
  assert.equal(sw.cache.size,2);
  sw.offline();
  assert.equal(await (await sw.open(base+"nfc/#k=other")).text(),src("nfc/index.html"));
  sw.cache.clear();
  sw.cache.set(base+"index.html",new Response("app shell"));
  assert.equal((await sw.open(base+"nfc/staging/#k=fixture")).status,503);
});
test("service worker cache rotation preserves other applications on shared origin",async()=>{
  const sw=makeWorker();
  await sw.activate();
  assert.deepEqual(sw.removed,["kanatake-v23"]);
});

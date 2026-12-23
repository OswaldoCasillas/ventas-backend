import {test} from "node:test";
import assert from "node:assert/strict";
import handler,{makeSession,validSession,safeFile} from "../api/private-pos.js";
const secret="test-only-"+"x".repeat(40),host="https://preview.example.test";
Object.assign(process.env,{POS_API_KEY:secret,GH_TOKEN:"mock-token",POS_PRIVATE_ORIGIN:host,POS_PRIVATE_REPO:"test/private"});
delete process.env.POS_ENABLE_PRIVATE_WRITES;
let calls=[],isPrivate=true;
globalThis.fetch=async (url,options)=>{calls.push(url);assert.equal(options.headers.Authorization,"Bearer mock-token");if(!url.includes("/contents/"))return {ok:true,json:async()=>({private:isPrivate})};return {ok:true,arrayBuffer:async()=>new TextEncoder().encode("test fixture").buffer}};
async function request(file,method="GET",headers={},body){
 calls=[];let r={code:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v},status(s){this.code=s;return this},send(s){this.body=s;return this},end(){return this},json(s){return this.send(s)}};
 await handler({method,query:{file},headers,body,socket:{remoteAddress:"127.0.0.1"}},r);return r;
}
const auth=()=>({cookie:"__Host-nicecream="+makeSession(secret),origin:host});
test("sessions reject tampering, wrong signing key and expiry",()=>{let s=makeSession(secret,1800000000);assert(validSession(s,secret,1800000000));assert(!validSession(s+"x",secret,1800000000));assert(!validSession(s,"other",1800000000));assert(!validSession(s,secret,1800028800));});
test("reject path traversal, secret files and query injection",()=>{for(const p of ["../package.json","%2e%2e/config.js","/index.html","a\\b.js",".env","foo.js?ref=other","a//b.csv"])assert.equal(safeFile(p),null);assert.equal(safeFile("mercado/ventas_detalle.csv"),"csv")});
test("page redirects, raw data rejects before any upstream access",async()=>{assert.equal((await request("index.html")).code,303);assert.equal((await request("ventas_detalle.csv")).code,401);assert.equal((await request("menu.json")).code,401);assert.equal(calls.length,0)});
test("login denies cross origin and bad key, sets secure cookie only for valid key",async()=>{assert.equal((await request("login","POST",{origin:"https://other.test"},{key:secret})).code,403);let bad=await request("login","POST",{origin:host},{key:"wrong"});assert.equal(bad.code,401);assert(!bad.headers["Set-Cookie"]);let good=await request("login","POST",{origin:host},{key:secret});assert.equal(good.code,303);assert.match(good.headers["Set-Cookie"],/HttpOnly; Secure; SameSite=Strict/);assert(!good.headers["Set-Cookie"].includes(secret));});
test("authenticated data requires private source and no-store",async()=>{isPrivate=false;assert.equal((await request("menu.json","GET",auth())).code,503);assert.equal(calls.length,1);isPrivate=true;let r=await request("menu.json","GET",auth());assert.equal(r.code,200);assert.equal(r.body.toString(),"test fixture");assert.equal(calls.length,2);assert.match(r.headers["Cache-Control"],/no-store/);});
test("preview mutation denied and CSRF fails",async()=>{assert.equal((await request("operation","POST",auth(),{})).code,503);assert.equal(calls.length,1);assert.equal((await request("operation","POST",{...auth(),origin:"https://other.test"},{})).code,403);assert.equal(calls.length,0)});
test("logout expires session cookie",async()=>{let r=await request("logout","POST",auth());assert.equal(r.code,303);assert.match(r.headers["Set-Cookie"],/Max-Age=0/)});
test("failed login rate limit",async()=>{let r;for(let i=0;i<12;i++)r=await request("login","POST",{origin:host},{key:"wrong"});assert.equal(r.code,429)});

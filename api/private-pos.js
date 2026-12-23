// Staging only. Set POS_PRIVATE_ORIGIN, POS_PRIVATE_REPO, POS_API_KEY, GH_TOKEN.
// Existing public deploy is unchanged. Enable writes only after reconciliation.
import { createHash, createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import issue from "./create-issue.js";
const COOKIE="__Host-nicecream";
const TTL=8*3600;
const html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NiceCream · Acceso</title><style>body{font:16px system-ui;background:#eef3ef;color:#173e58;display:grid;place-items:center;min-height:94vh;margin:0}main{background:white;border-radius:20px;padding:24px;width:min(82vw,340px)}input,button{font:inherit;box-sizing:border-box;width:100%;padding:14px;margin:10px 0;border-radius:10px;border:1px solid #aab}button{background:#173e58;color:white;border:0;font-weight:bold}a{color:#173e58}</style><main><h1>NiceCream</h1><p>Acceso privado a caja</p><form method="POST" action="/pos/login"><label>Clave<input name="key" type="password" autocomplete="current-password" required maxlength="256"></label><button>Entrar</button></form></main></html>';
const types={html:"text/html; charset=utf-8",js:"application/javascript; charset=utf-8",css:"text/css; charset=utf-8",json:"application/json; charset=utf-8",csv:"text/csv; charset=utf-8",png:"image/png",svg:"image/svg+xml",ico:"image/x-icon"};
const hash=s=>createHash("sha256").update(String(s)).digest();
const equal=(a,b)=>timingSafeEqual(hash(a),hash(b));
function mac(payload,key){return createHmac("sha256",key).update("nicecream-private-pos-v1:"+payload).digest("base64url")}
export function makeSession(key,now=Math.floor(Date.now()/1000)){const payload=(now+TTL)+"."+randomBytes(24).toString("base64url");return payload+"."+mac(payload,key)}
export function validSession(token,key,now=Math.floor(Date.now()/1000)){
 if(typeof token!=="string"||!/^\d{10}\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(token))return false;
 const [expiry,nonce,sig]=token.split(".");
 return +expiry>now&&+expiry<=now+TTL&&equal(sig,mac(expiry+"."+nonce,key));
}
export function safeFile(file){
 if(typeof file!=="string"||file.length>240||!file.split("/").every(s=>/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(s)))return null;
 const ext=file.split(".").pop();return types[ext]?ext:null;
}
function cookie(req){return String(req.headers.cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)}
function headers(res){
 res.setHeader("Cache-Control","private, no-store, max-age=0");
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("X-Frame-Options","DENY");
 res.setHeader("Referrer-Policy","no-referrer");
 res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
}
function send(res,status,body,type="text/plain; charset=utf-8"){res.setHeader("Content-Type",type);return res.status(status).send(body)}
function redirect(res,path){res.setHeader("Location",path);return res.status(303).end()}
function setCookie(res,value,age){res.setHeader("Set-Cookie",COOKIE+"="+value+"; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age="+age)}
const attempts=new Map();
function limited(ip,now=Date.now()){
 for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
 if(attempts.size>=10000&&!attempts.has(ip))return true;
 const v=attempts.get(ip)||{count:0,until:now+600000};
 v.count++;attempts.set(ip,v);return v.count>10;
}
export default async function handler(req,res){
 headers(res);
 const key=process.env.POS_API_KEY||"",token=process.env.GH_TOKEN||"",repo=process.env.POS_PRIVATE_REPO||"",origin=process.env.POS_PRIVATE_ORIGIN||"";
 if(key.length<32||!token||!/^[-\w]+\/[-\w]+$/.test(repo)||!/^https:\/\/[A-Za-z0-9.-]+$/.test(origin))return send(res,503,"Configuración privada pendiente.");
 let file=req.query?.file||"index.html";
 if(file==="login"&&req.method==="GET")return send(res,200,html,types.html);
 if(req.method==="POST"){
  if(req.headers.origin!==origin)return send(res,403,"Origen no autorizado.");
  if(file==="login"){
   if(limited(String(req.headers["x-vercel-forwarded-for"]||req.socket?.remoteAddress||"unknown")))return send(res,429,"Demasiados intentos. Espera 10 minutos.");
   const input=typeof req.body==="string"?new URLSearchParams(req.body).get("key"):req.body?.key;
   if(typeof input!=="string"||input.length>256||!equal(input,key))return send(res,401,"Clave incorrecta. Regresa al acceso.");
   setCookie(res,makeSession(key),TTL);return redirect(res,"/pos/");
  }
  if(file==="logout"){setCookie(res,"",0);return redirect(res,"/pos/login")}
 }
 if(!validSession(cookie(req),key)){
  if(req.method==="GET"&&typeof file==="string"&&file.endsWith(".html"))return redirect(res,"/pos/login");
  return send(res,401,"Acceso requerido.");
 }
 const api="https://api.github.com/repos/"+repo;
 const ghHeaders={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","User-Agent":"nicecream-private-pos"};
 try{
  // Fail closed if target is public or cannot be verified. Never read the public source.
  const metadata=await fetch(api,{headers:ghHeaders,redirect:"error"});
  if(!metadata.ok||(await metadata.json()).private!==true)return send(res,503,"Repositorio privado no disponible.");
  if(file==="operation"){
   if(req.method!=="POST")return send(res,405,"Método no permitido.");
   // Do not enable on a preview until worker and data repo have been migrated.
   const target=(process.env.GH_OWNER||"OswaldoCasillas")+"/"+(process.env.GH_REPO||"Ventas").split("/").pop();
   if(process.env.POS_ENABLE_PRIVATE_WRITES!=="1"||target.toLowerCase()!==repo.toLowerCase())return send(res,503,"Vista de prueba sin movimientos.");
   req.headers.authorization="Bearer "+key;
   return issue(req,res);
  }
  if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,"Método no permitido.");
  const ext=safeFile(file);if(!ext)return send(res,404,"No disponible.");
  if(file==="config.js")return send(res,200,'window.APP_CONFIG={API_URL:"/pos/operation",ORG:'+JSON.stringify(repo.split("/")[0])+',REPO:'+JSON.stringify(repo.split("/")[1])+'};try{sessionStorage.setItem("nicecream.pos.access","server-session")}catch{}',types.js);
  const data=await fetch(api+"/contents/docs/"+file.split("/").map(encodeURIComponent).join("/")+"?ref=main",{headers:{...ghHeaders,Accept:"application/vnd.github.raw+json"},redirect:"error"});
  if(!data.ok)return send(res,data.status===404?404:503,"No disponible.");
  let content=req.method==="HEAD"?"":Buffer.from(await data.arrayBuffer());
  if(ext==="html"&&req.method==="GET")content=content.toString("utf8").replace(/<\/body>/i,'<form action="/pos/logout" method="POST" style="padding:12px;text-align:center"><button type="submit">Cerrar sesión privada</button></form></body>');
  return send(res,200,content,types[ext]);
 }catch{return send(res,503,"Servicio temporalmente no disponible. Conserva tus folios.");}
}

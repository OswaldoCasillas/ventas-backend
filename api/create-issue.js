import { timingSafeEqual } from "node:crypto";

const TYPES = new Set(["venta","merma","produccion","abasto","ajuste","correccion","cancelacion","precio","producto_alta","producto_estado","cierre_mercado"]);
const SCOPES = new Set(["normal","mercado"]);
const PAYMENTS = new Set(["efectivo","tarjeta","transferencia"]);
const idOK = x => typeof x === "string" && /^[A-Za-z0-9_-]{16,120}$/.test(x);
const skuOK = x => typeof x === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(x);
function same(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a).sort();
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && same(a[k],b[k]));
}
function secretOK(given, expected) {
  const a=Buffer.from(given||""), b=Buffer.from(expected||"");
  return b.length >= 12 && a.length === b.length && timingSafeEqual(a,b);
}
export function validate(p) {
  if (p.version !== 2 || !idOK(p.client_txn_id) || !TYPES.has(p.type) || !SCOPES.has(p.scope)) throw Error("Tipo, sucursal o folio inválido");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fecha||"") || Number.isNaN(Date.parse(p.fecha)) || new Date(p.fecha).toISOString().slice(0,10)!==p.fecha) throw Error("Fecha inválida");
  const q={version:2,client_txn_id:p.client_txn_id,type:p.type,scope:p.scope,fecha:p.fecha,notas:String(p.notas||"").slice(0,500)};
  if (["venta","correccion"].includes(q.type)) {
    if (!PAYMENTS.has(p.metodo_pago)) throw Error("Método inválido");
    q.metodo_pago=p.metodo_pago;
  }
  if (["correccion","cancelacion"].includes(q.type)) {
    if (!/^\d+$/.test(String(p.issue_ref)) || !q.notas.trim()) throw Error("Folio original y motivo obligatorios");
    q.issue_ref=String(p.issue_ref);
  }
  const validPrice = n => typeof n==="number" && Number.isFinite(n) && n>=0 && n<=1e6 && Math.abs(n*100-Math.round(n*100))<=1e-6;
  if(q.type==="cierre_mercado"){
    if(q.scope!=="mercado"||!q.notas.trim()||!Array.isArray(p.items)||!p.items.length||p.items.length>200)throw Error("Cierre inválido");
    const seen=new Set(), count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12;
    q.items=p.items.map(i=>{
      if(!i||!skuOK(i.item)||seen.has(i.item)||!(i.item.startsWith("PALETA-")||i.item==="PALETAS-PERRO")||i.item.includes("MINI")||![i.stock_anterior,i.stock_final,i.merma].every(count)||i.stock_final>i.stock_anterior||!Array.isArray(i.ventas)||i.ventas.length>40)throw Error("Conteo inválido");
      seen.add(i.item);
      let total=0;
      const ventas=i.ventas.map(v=>{if(!v||!count(v.cantidad)||v.cantidad===0||!validPrice(v.precio)||!PAYMENTS.has(v.metodo_pago))throw Error("Desglose inválido");total+=v.cantidad;return {cantidad:v.cantidad,precio:v.precio,metodo_pago:v.metodo_pago}});
      if(total+i.merma!==i.stock_anterior-i.stock_final)throw Error("El conteo no cuadra");
      return {item:i.item,stock_anterior:i.stock_anterior,stock_final:i.stock_final,merma:i.merma,ventas};
    });
  }else if(q.type==="producto_alta"){
    if(!skuOK(p.sku)||typeof p.descripcion!=="string"||!p.descripcion.trim()||p.descripcion.length>100||!validPrice(p.precio)||typeof p.control_stock!=="boolean"||!Number.isSafeInteger(p.stock)||p.stock<0||p.stock>1e12||(!p.control_stock&&p.stock!==0)||!q.notas.trim())throw Error("Producto inválido");
    Object.assign(q,{sku:p.sku,descripcion:p.descripcion.trim(),precio:p.precio,control_stock:p.control_stock,stock:p.stock});
  }else if(q.type==="producto_estado"){
    if(!skuOK(p.sku)||typeof p.activo!=="boolean"||typeof p.activo_anterior!=="boolean"||!q.notas.trim())throw Error("Estado inválido");
    Object.assign(q,{sku:p.sku,activo:p.activo,activo_anterior:p.activo_anterior});
  }else if(q.type==="precio"){
    if(!skuOK(p.sku)||!validPrice(p.precio)||!validPrice(p.precio_anterior)||!q.notas.trim())throw Error("Cambio de precio inválido");
    Object.assign(q,{sku:p.sku,precio:p.precio,precio_anterior:p.precio_anterior});
  }else if(q.type==="ajuste"){
    if(!skuOK(p.sku)||!["set","delta"].includes(p.modo)||!Number.isSafeInteger(p.valor)||Math.abs(p.valor)>1e12||!q.notas.trim())throw Error("Ajuste inválido");
    if(p.modo==="set"&&p.valor<0)throw Error("Stock inválido");
    Object.assign(q,{sku:p.sku,modo:p.modo,valor:p.valor});
  }else if(q.type!=="cancelacion"){
    if(!Array.isArray(p.items)||!p.items.length||p.items.length>200)throw Error("Agrega productos");
    q.items=p.items.map(i=>{
      if(!i||!skuOK(i.item)||!Number.isSafeInteger(i.cantidad)||i.cantidad<=0||i.cantidad>1e12)throw Error("Producto o cantidad inválidos");
      const it={item:i.item,cantidad:i.cantidad};
      if(["venta","correccion"].includes(q.type)){
        if(typeof i.precio!=="number"||!Number.isFinite(i.precio)||i.precio<0||i.precio>1e6||Math.abs(i.precio*100-Math.round(i.precio*100))>1e-6)throw Error("Precio inválido");
        it.precio=i.precio;
      }
      return it;
    });
  }
  if(q.type==="abasto"&&q.scope!=="normal")throw Error("El abasto parte del inventario general");
  return q;
}
export default async function handler(req,res) {
  const origin=req.headers.origin||"";
  if(["https://oswaldocasillas.github.io","http://localhost:3000","http://127.0.0.1:3000"].includes(origin))res.setHeader("Access-Control-Allow-Origin",origin);
  res.setHeader("Vary","Origin");
  res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");
  res.setHeader("Cache-Control","no-store");
  if(req.method==="OPTIONS")return res.status(204).end();
  if(req.method!=="POST")return res.status(405).json({error:"Método no permitido"});
  if(!process.env.POS_API_KEY||!process.env.GH_TOKEN)return res.status(503).json({error:"Configura POS_API_KEY y GH_TOKEN en Vercel"});
  if(!secretOK(String(req.headers.authorization||"").replace(/^Bearer /,""),process.env.POS_API_KEY))return res.status(401).json({error:"Clave de acceso incorrecta"});
  const owner=process.env.GH_OWNER||"OswaldoCasillas";
  const repo=(process.env.GH_REPO||"Ventas").includes("/")?(process.env.GH_REPO||"").split("/").pop():process.env.GH_REPO||"Ventas";
  const root="https://api.github.com/repos/"+owner+"/"+repo;
  const headers={Authorization:"Bearer "+process.env.GH_TOKEN,Accept:"application/vnd.github+json","User-Agent":"nicecream-pos-v2","Content-Type":"application/json"};
  async function gh(path,options={}){
    const r=await fetch(root+path,{...options,headers});
    if(!r.ok)throw Error("GitHub HTTP "+r.status);
    return r.json();
  }
  let p=req.body||{};
  try {
    if(p.action==="status"){
      if(!idOK(p.client_txn_id))return res.status(400).json({error:"Folio inválido"});
      const rr=await fetch(root+"/contents/docs/recibos/"+encodeURIComponent(p.client_txn_id)+".json?ref=main",{headers});
      if(rr.status===404)return res.status(200).json({status:"pendiente"});
      if(!rr.ok)throw Error("GitHub HTTP "+rr.status);
      const content=await rr.json();
      const receipt=JSON.parse(Buffer.from(content.content,"base64").toString("utf8"));
      if(receipt && p.expected && !same(receipt.payload,validate(p.expected)))return res.status(409).json({error:"Este folio fue usado con datos diferentes. Revisión manual requerida."});
      if(!receipt)return res.status(200).json({status:"pendiente"});
      const {payload:ignored,...safe}=receipt;
      return res.status(200).json(safe);
    }
    try{p=validate(p)}catch(e){return res.status(400).json({error:e.message});}
    // Best-effort issue dedup; the authoritative worker deduplicates atomically
    // by client_txn_id, even if two requests race or this lookup misses a page.
    const issues=await gh("/issues?state=all&per_page=100&sort=created&direction=desc");
    for(const it of issues){
      if(it.pull_request||it.user?.login!== (process.env.POS_ISSUE_AUTHOR||"OswaldoCasillas"))continue;
      let previous;try{previous=JSON.parse(it.body)}catch{continue}
      if(previous?.client_txn_id!==p.client_txn_id)continue;
      if(!same(previous,p))return res.status(409).json({error:"Folio ya usado con otros datos"});
      return res.status(200).json({ok:true,number:it.number,status:"pendiente"});
    }
    const issue=await gh("/issues",{method:"POST",body:JSON.stringify({title:"POS v2 · "+p.type+" · "+p.scope+" · "+p.fecha,body:JSON.stringify(p,null,2)})});
    return res.status(201).json({ok:true,number:issue.number,status:"pendiente"});
  }catch(e){
    console.error(e.message);
    return res.status(503).json({error:"No se pudo verificar la operación. Conserva el mismo folio y reintenta."});
  }
}




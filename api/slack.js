import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
import {waitUntil} from '@vercel/functions';
import {interpret} from '../sale-language.js';
import {validate} from './create-issue.js';

const env=process.env;
const secret=()=>env.SLACK_SIGNING_SECRET||'';
const token=()=>env.SLACK_BOT_TOKEN||env.SLACK_API_TOKEN||'';
const scopeFor=channel=>{
  if(channel&&(channel===env.SLACK_CHANNEL_VENTAS_BAZAR||channel===env.VENTAS_BAZAR_SLACK_CHANNEL))return 'mercado';
  if(channel&&(channel===env.SLACK_CHANNEL_VENTAS||channel===env.VENTAS_SLACK_CHANNEL))return 'normal';
  return '';
};
const allowed=(user)=>!env.SLACK_ALLOWED_USERS||env.SLACK_ALLOWED_USERS.split(',').map(s=>s.trim()).includes(user);
const sign=s=>createHmac('sha256',secret()).update(s).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[a-f0-9=v]+$/.test(a)&&/^[a-f0-9=v]+$/.test(b)&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const pack=obj=>{let v=Buffer.from(JSON.stringify(obj)).toString('base64url');return v+'.'+sign(v)};
const unpack=v=>{if(typeof v!=='string'||v.length>2000)return null;let [data,sig,...more]=v.split('.');if(more.length||!data||!equal(sign(data),sig))return null;try{return JSON.parse(Buffer.from(data,'base64url').toString())}catch{return null}};
const json=(data,status=200)=>Response.json(data,{status});
const fmt=n=>'$'+Number(n).toFixed(2);
const day=ts=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Number(ts)*1000));
const folio=(team,ch,ts)=>'slack-'+createHash('sha256').update([team,ch,ts].join('|')).digest('hex').slice(0,40);
const label=s=>String(s).slice(0,2800);
const txt=s=>({type:'plain_text',text:label(s)});
const btn=(text,value,action_id,style)=>({type:'button',text:txt(text),value,action_id,...(style?{style}:{})});
async function slack(method,data){
  const r=await fetch('https://slack.com/api/'+method,{method:'POST',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
  const j=await r.json();if(!r.ok||!j.ok)throw Error('Slack '+method+' '+(j.error||r.status));return j;
}
async function reply(channel,thread,text,blocks){return slack('chat.postMessage',{channel,thread_ts:thread,text,...(blocks?{blocks}:{}),unfurl_links:false,unfurl_media:false});}
async function catalog(scope){
  if(!env.GH_TOKEN)throw Error('GH_TOKEN missing');
  let repo=(env.GH_REPO||'Ventas').split('/').pop(),owner=env.GH_OWNER||'OswaldoCasillas',path=scope==='normal'?'menu.json':'menu_mercado.json';
  const r=await fetch('https://api.github.com/repos/'+owner+'/'+repo+'/contents/docs/'+path+'?ref=main',{headers:{Authorization:'Bearer '+env.GH_TOKEN,Accept:'application/vnd.github.raw+json','User-Agent':'nicecream-slack'},signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Catalog HTTP '+r.status);return r.json();
}
async function api(payload){
  // Use a fixed, server-owned endpoint; never a URL taken from Slack.
  const r=await fetch('https://ventas-backend-rose.vercel.app/api/create-issue',{method:'POST',headers:{Authorization:'Bearer '+env.POS_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  const j=await r.json();if(!r.ok)throw Error(j.error||'POS HTTP '+r.status);return j;
}
function payload(d,option,payment){return validate({version:2,type:'venta',scope:d.scope,client_txn_id:d.id,fecha:d.date,metodo_pago:payment,notas:'Venta capturada por Slack; '+d.channel+' '+d.ts,items:option.items});}
async function submit(d,option,payment){
  const p=payload(d,option,payment);
  if(env.SLACK_ENABLE_WRITES!=='1'||env.VERCEL_ENV!=='production'){await reply(d.channel,d.ts,'Modo de prueba: la combinación es válida. No se registró ninguna venta.');return;}
  const result=await api(p);
  await reply(d.channel,d.ts,'Solicitud recibida · folio #'+result.number+'. Aún pendiente de confirmar en inventario.',[{type:'section',text:txt('Solicitud recibida · #'+result.number+' · '+option.label)},{type:'actions',elements:[btn('Consultar estado',pack({id:d.id,scope:d.scope,team:d.team,channel:d.channel,ts:d.ts,user:d.user,expires:d.expires,action:'status'}),'nc_status')]}]);
}
async function event(body){
  const e=body.event||{},scope=scopeFor(e.channel);
  if(!scope||!allowed(e.user)||e.bot_id||e.subtype||!e.user||e.type!=='message'||e.thread_ts||!/^\s*(?:venta\s+)?\$\s*\d/i.test(e.text||''))return;
  const id=folio(body.team_id,e.channel,e.ts),d={id,scope,team:body.team_id,channel:e.channel,ts:e.ts,user:e.user,date:day(e.ts),text:e.text,expires:Date.now()+86400000};
  const status=await api({action:'status',client_txn_id:id});
  if(status.status!=='pendiente')return;
  const interpreted=interpret(e.text,scope,await catalog(scope));
  if(!interpreted.options.length){await reply(e.channel,e.ts,'No registré la venta. '+interpreted.reason);return}
  // No auto-commit by default. Explicitly enable only once the user chooses this policy.
  if(env.SLACK_AUTO_CONFIRM==='1'&&interpreted.options.length===1&&!interpreted.truncated){
    await submit(d,interpreted.options[0],interpreted.payment);return;
  }
  let blocks=[{type:'section',text:txt('Total '+fmt(interpreted.total)+' · '+interpreted.payment+' · '+(scope==='normal'?'General':'Mercado')+'\n'+(interpreted.truncated?'Hay más alternativas; revisa o vuelve a escribir la venta.':'Elige la combinación correcta. Todavía no está registrada.'))}];
  for(let [i,o] of interpreted.options.entries()){
    let value=pack({...d,choice:o.items,index:i});
    if(value.length>2000){await reply(e.channel,e.ts,'La venta es demasiado extensa para confirmar en Slack. Regístrala en la caja.');return}
    blocks.push({type:'section',text:txt((i+1)+'. '+o.label)},{type:'actions',elements:[btn('Elegir opción '+(i+1),value,'nc_choose_'+i,'primary')]});
  }
  await reply(e.channel,e.ts,'Revisar venta de '+fmt(interpreted.total),blocks);
}
async function action(body){
  const a=body.actions?.[0],d=unpack(a?.value);
  if(!d||d.channel!==body.channel?.id||d.team!==body.team?.id||d.user!==body.user?.id||!allowed(body.user?.id)||scopeFor(d.channel)!==d.scope||d.expires<Date.now()||d.id!==folio(d.team,d.channel,d.ts)){
    if(body.channel?.id&&body.user?.id)await slack('chat.postEphemeral',{channel:body.channel.id,user:body.user.id,text:'Esta selección es inválida, venció o pertenece a otro usuario.'});return;
  }
  if(a.action_id==='nc_status'&&d.action==='status'){
    let r=await api({action:'status',client_txn_id:d.id});
    await reply(d.channel,d.ts,'Estado del folio: '+(r.status||'pendiente')+(r.message?' · '+r.message:''));return;
  }
  if(!a.action_id?.startsWith('nc_choose_'))return;
  let r=interpret(d.text,d.scope,await catalog(d.scope));
  let option=r.options.find(o=>JSON.stringify(o.items)===JSON.stringify(d.choice));
  if(!option){await reply(d.channel,d.ts,'El catálogo o las opciones cambiaron. No registré la venta; envía un nuevo mensaje con el detalle.');return}
  await submit(d,option,r.payment);
}
export default {async fetch(request){
  if(request.method!=='POST')return json({ok:false,error:'POST only'},405);
  if(!secret()||!token()||!env.POS_API_KEY||!env.GH_TOKEN)return json({ok:false,error:'Slack not configured'},503);
  const raw=await request.text(),ts=request.headers.get('x-slack-request-timestamp')||'',signature=request.headers.get('x-slack-signature')||'';
  if(!/^\d+$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300||!equal('v0='+sign('v0:'+ts+':'+raw),signature))return json({error:'invalid signature'},401);
  let body;
  try{body=request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')?JSON.parse(new URLSearchParams(raw).get('payload')):JSON.parse(raw)}catch{return json({error:'invalid payload'},400)}
  if(body?.type==='url_verification')return json({challenge:body.challenge});
  if(env.SLACK_TEAM_ID&&body?.team_id!==env.SLACK_TEAM_ID&&body?.team?.id!==env.SLACK_TEAM_ID)return json({error:'workspace not authorized'},403);
  const job=body?.type==='event_callback'?event(body):body?.type==='block_actions'?action(body):Promise.resolve();
  waitUntil(job.catch(async e=>{console.error('Slack request failed:',e.message);let channel=body.event?.channel||body.channel?.id,thread=body.event?.ts||body.message?.thread_ts;if(channel&&thread&&scopeFor(channel))try{await reply(channel,thread,'No pude confirmar el movimiento. Consulta el estado antes de volver a registrar.')}catch{}}));
  return new Response('',{status:200});
}};

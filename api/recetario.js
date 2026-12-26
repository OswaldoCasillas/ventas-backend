import { timingSafeEqual } from 'node:crypto'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
const attempts=new Map()
export default function handler(req,res){
 const origin='https://oswaldocasillas.github.io'
 res.setHeader('Cache-Control','private, no-store')
 if(req.headers.origin!==origin)return res.status(403).end()
 res.setHeader('Access-Control-Allow-Origin',origin)
 if(req.method!=='POST')return res.status(405).end()
 const {RECETARIO_PASSWORD:pw,NC_INITIAL_DATA:data}=process.env
 if(!pw||!data)return res.status(503).end()
 const ip=req.headers['x-real-ip']||'unknown', now=Date.now()
 for(const [id,v] of attempts)if(v.until<now)attempts.delete(id)
 const entry=attempts.get(ip)||{count:0,until:now+60000}
 if(entry.count>=8)return res.status(429).end()
 const value=typeof req.body==='string'?new URLSearchParams(req.body).get('password'):req.body?.password
 if(typeof value!=='string'||Buffer.byteLength(value)!==Buffer.byteLength(pw)||!timingSafeEqual(Buffer.from(value),Buffer.from(pw))){
 entry.count++
 attempts.set(ip,entry)
 return res.status(401).end()
 }
 attempts.delete(ip)
 try{
  const seed=JSON.parse(gunzipSync(Buffer.from(data,'base64')))
  if(process.env.NC_BOOK_V2){
   const more=JSON.parse(brotliDecompressSync(Buffer.from(process.env.NC_BOOK_V2,'base64')))
   seed.recipes.push(...more)
   seed.bookVersion=2
  }
  return res.status(200).json(seed)
 }
 catch{return res.status(503).end()}
}

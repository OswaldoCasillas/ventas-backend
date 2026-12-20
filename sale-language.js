// Interpret text without granting it authority over price, SKU or inventory.
export const norm = s => String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const cents = n => Math.round(Number(n)*100);
const int = n => Number.isSafeInteger(n)&&n>0&&n<=50;
const money = n => '$'+(n/100).toFixed(2);
const mini='PALETA-MINI-MINI-CREMA', cover='EXTRA-COBERTURA-CHOCOLATE';
const waterSA=new Set(['FRESA','FRESA-CHAMOY','GROSELLA','GUANABANA','LIMON','LIMON-CHAMOY','LIMON-MENTA','MANGO']);
const counts={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6};
function priceRows(rows,scope,bySku) {
  let base=rows.flatMap(({item,cantidad,precio})=>Array.from({length:cantidad},()=>({item,precio})));
  if(scope==='normal'){
    const halves=base.filter(x=>/^HELADO-.*-MEDIO-LITRO$/.test(x.item)).sort((a,b)=>a.precio-b.precio);
    for(let i=0;i<Math.floor(halves.length/3);i++) halves[i].precio=0;
  }
  const variants=[base];
  if(scope==='normal'){
    const water=x=>x.item.startsWith('PALETA-AGUA-')&&!/(PREMIUM|CHAMOY|FRUTOS-ROJOS)/.test(x.item);
    const sa=x=>x.item.startsWith('PALETA-SIN-AZUCAR-')&&waterSA.has(x.item.slice("PALETA-SIN-AZUCAR-".length));
    for(const [eligible,n,unit] of [[water,5,2000],[sa,4,3750],[x=>x.item==='PALETA-MINI-MINI-AGUA',5,600]]){
      if(base.filter(eligible).length===n){for(const v of [...variants])variants.push(v.map(x=>eligible(x)?{...x,precio:unit}:x));}
    }
  }
  return variants.map(arr=>{
    let map=new Map();
    for(let x of arr){let key=x.item+'|'+x.precio, prev=map.get(key);if(prev)prev.cantidad++;else map.set(key,{...x,cantidad:1});}
    return [...map.values()].sort((a,b)=>a.item.localeCompare(b.item)||a.precio-b.precio);
  });
}
export function interpret(text, scope, catalog) {
  if(typeof text!=='string'||text.length>500) return {options:[],reason:'Mensaje demasiado largo'};
  if(/\b(cancelar|cancelacion|corrige|corregir|merma|inventario|ajuste|prueba|ayer|manana|no vendi)\b/.test(norm(text)))return {options:[],reason:'No parece una venta nueva'};
  let raw=text.trim();
  // Require a leading explicit amount, optionally after "venta"; no guessing amounts from prose.
  const amount=raw.match(/^(?:venta\s+)?\$\s*(\d{1,6}(?:\.\d{1,2})?)(?=\s|$)/i);
  if(!amount)return {options:[],reason:'Escribe el total al inicio, por ejemplo $80 ferrero selva negra'};
  const total=cents(amount[1]);
  if(total<=0)return {options:[],reason:'El total debe ser mayor que cero'};
  let rest=norm(raw.slice(amount[0].length));
  let methods=[...new Set([...rest.matchAll(/\b(tarjeta|efectivo|transferencia)\b/g)].map(x=>x[1]))];
  if(methods.length>1)return {options:[],reason:'Indica un solo método de pago'};
  const payment=methods[0]||'efectivo';
  rest=rest.replace(/\b(?:con\s+)?(tarjeta|efectivo|transferencia|pagado)\b/g,' ').replace(/\s+/g,' ').trim();
  const bySku=new Map(catalog.filter(p=>String(p.activo??'1')!=='0'&&typeof p.item==='string'&&Number.isFinite(Number(p.precio))&&Number(p.precio)>=0).map(p=>[p.item,p]));
  const aliases=new Map();
  function add(phrase,sku,price,force=false){
    let p=bySku.get(sku), a=norm(phrase);if(!p||!a)return;
    let row={item:sku,cantidad:1,precio:price??cents(p.precio)};
    let list=aliases.get(a)||[];if(!list.some(x=>x.length===1&&x[0].item===sku&&x[0].precio===row.precio))list.push([row]);aliases.set(a,list);
  }
  for(let p of bySku.values()){
    if(p.item.startsWith('EXTRA-'))continue;
    add(p.descripcion,p.item);add(p.item,p.item);
    if(/^PALETA-(AGUA|CREMA|ALCOHOL|SIN-AZUCAR)-/.test(p.item)){
      let flavor=p.item.replace(/^PALETA-(AGUA|CREMA|ALCOHOL|SIN-AZUCAR)-(PREMIUM-)?/,'');
      add(flavor,p.item);add('paleta '+flavor,p.item);if(flavor.includes('-'))add(flavor.replaceAll('-',''),p.item);
      if(p.item.includes('SIN-AZUCAR'))add(flavor+' sin azucar',p.item);
      if(p.item==='PALETA-AGUA-GROSSELLA')add('grosella',p.item);
    }
    if(p.item.startsWith('HELADO-')){
      let m=p.item.match(/^HELADO-(CLASICO|GOURMET|NIEVE|SIN-AZUCAR)-(.*)$/);
      if(m){let [,kind,size]=m;add(size,p.item);add(kind+' '+size,p.item);if(size==='MEGA-DOBLE')add('megadoble',p.item);if(size==='SENCILLO'){add('sencillos',p.item);if(kind==='NIEVE')add('nieve',p.item)}if(size==='MEDIO-LITRO'){for(let a of ['medio','medios','medio litro','medios litros'])add(a,p.item)}}
    }
  }
  for(const [a,s] of Object.entries({'agua':'AGUA-FRESCA-CHICA','agua chica':'AGUA-FRESCA-CHICA','agua grande':'AGUA-FRESCA-GRANDE','perro':'PALETAS-PERRO','perros':'PALETAS-PERRO','mini perro':'PALETA-MINI-MINI-PERRO','minis perro':'PALETA-MINI-MINI-PERRO','minisperro':'PALETA-MINI-MINI-PERRO','mini crema':mini,'mini agua':'PALETA-MINI-MINI-AGUA','danonino':'POSTRE-DANONINO-GRANDE','bolsa sonrics':'BOTANA-BOLSA-SONRICS','dorilocos':'BOTANA-DORILOCOS'}))add(a,s);
  add('agua','AGUA-FRESCA-GRANDE');
  if(scope==='normal'&&bySku.has(mini)&&bySku.has(cover)){
    const price=cents(bySku.get(mini).precio);
    for(const a of ['mini cubierta','mini crema cubierta','mini crema cobertura']){
      aliases.set(a,[ [{item:mini,cantidad:1,precio:price},{item:cover,cantidad:1,precio:500}], [{item:mini,cantidad:1,precio:Math.min(1300,price)},{item:cover,cantidad:1,precio:Math.max(0,1300-price)}] ]);
    }
  }
  // Retain explicit quantities and reject every unconsumed word.
  rest=rest.replace(/\bx\s*(\d+)\b/g,' x$1').replace(/\s+/g,' ').trim();
  const tokens=rest.split(' ').filter(Boolean);
  if(!tokens.length||tokens.length>35)return {options:[],reason:'Indica los productos'};
  const results=new Map();let visited=0,truncated=false;
  function record(rows){
    for(let items of priceRows(rows,scope,bySku)){
      if(items.reduce((s,x)=>s+x.precio*x.cantidad,0)!==total)continue;
      let key=JSON.stringify(items);if(!results.has(key))results.set(key,items);
    }
  }
  function walk(pos,rows){
    if(++visited>15000||results.size>12){truncated=true;return}
    if(pos===tokens.length){record(rows);return}
    if(tokens[pos]==='y'){walk(pos+1,rows);return}
    let start=pos,q=1;
    if(/^\d+$/.test(tokens[pos])||counts[tokens[pos]]){q=counts[tokens[pos]]||Number(tokens[pos]);start++;if(!int(q))return}
    for(let end=start+1;end<=Math.min(tokens.length,start+8);end++){
      let options=aliases.get(tokens.slice(start,end).join(' '));if(!options)continue;
      let next=end,qty=q;
      if(/^x\d+$/.test(tokens[end]||'')){if(q!==1)continue;qty=Number(tokens[end].slice(1));next++;if(!int(qty))continue}
      // Plural "sencillos" implies at least two; an exact total decides the count.
      let plural=['sencillos','medios','medios litros','minis perro','minisperro','perros'].includes(tokens.slice(start,end).join(' '));
      let quantities=plural&&qty===1&&start===pos&&next===end?[2,3,4,5,6]:[qty];
      for(let count of quantities){
        // For plural generic presentations, allow mixed varieties.
        if(options.every(x=>x.length===1)&&count<=6&&options.length>1&&plural){
          const combinations=(idx,left,acc)=>{if(++visited>15000){truncated=true;return}if(!left){walk(next,[...rows,...acc]);return}for(let k=idx;k<options.length;k++)combinations(k,left-1,[...acc,options[k][0]])};
          combinations(0,count,[]);
        }else for(const opt of options)walk(next,[...rows,...opt.map(x=>({...x,cantidad:count}))]);
      }
    }
  }
  walk(0,[]);
  let options=[...results.values()].slice(0,5).map(items=>({items:items.map(x=>({...x,precio:x.precio/100})),label:items.map(x=>x.cantidad+' × '+(bySku.get(x.item)?.descripcion||x.item)+' '+money(x.precio)).join(' + ')}));
  return {total:total/100,payment,options,truncated,reason:options.length?'': 'No encontré una combinación exacta con el catálogo. Especifica presentación, sabores o cantidad.'};
}

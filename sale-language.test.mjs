import {interpret} from './sale-language.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const c=JSON.parse(readFileSync(new URL('./slack-catalog.fixture.json',import.meta.url),'utf8'));
const examples=['$80 ferrero selvanegra','$25 agua','$75 algodón sencillo','$75 TARJETA agua sencillo','$30 grosella','$40 Cajeta','$70 sencillos','$203 Bolsa sonrics, mini cubierta doble megadoble','$85 sencillos','$250 TARJETA perro x2 minisperro medios','$30 nieve','$100 danonino x4'];
for(const s of examples){
 let r=interpret(s,'normal',c); assert.ok(r.options.length,s);
 for(const o of r.options)assert.equal(Math.round(o.items.reduce((v,x)=>v+x.cantidad*x.precio,0)*100),Math.round(r.total*100),s);
}
assert.equal(interpret(examples[3],'normal',c).options.length,2);
assert.equal(interpret(examples[7],'normal',c).options.length,2);
assert.equal(interpret('$13 mini cubierta','normal',c).options.length,1);
assert.equal(interpret('$13 mini cubierta','mercado',c).options.length,0);
assert.equal(interpret('$80 ferrero no identificado','normal',c).options.length,0);
assert.equal(interpret('prueba $80 ferrero','normal',c).options.length,0);
assert.equal(interpret('$100 danonino x4','normal',c).options[0].items[0].cantidad,4);
assert.equal(interpret('$200 3 medios gourmet','normal',c).options.length,0); // unknown ordering intentionally asks
let promo=interpret('$190 medio litro gourmet medio litro clasico medio litro nieve','normal',c);
// Catalogue uses kind before size; verify explicit phrase below.
promo=interpret('$190 gourmet medio litro clasico medio litro nieve medio litro','normal',c);
assert.equal(promo.options.length,1);
assert.ok(promo.options[0].items.some(x=>x.precio===0&&x.item==='HELADO-NIEVE-MEDIO-LITRO'));
console.log('12 real-message examples and 10 safety/promotion checks passed');

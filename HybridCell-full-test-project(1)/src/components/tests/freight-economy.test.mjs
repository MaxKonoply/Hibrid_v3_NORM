import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,sizing,capacity,calculate,optimise,breakEven} from '../src/models/freightEconomy.ts';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`);
test('согласованные сценарии масштабирования',()=>{
 for(const [q,w,d,p] of [[50,1,3,300],[100,1,5,600],[150,2,8,900],[200,2,10,1050],[300,3,15,1650]]){
  const x=sizing({...defaults,visits:q});assert.deepEqual([x.wait,x.dock,x.power],[w,d,p]);
 }
});
test('2 + 4: пропускная способность 82',()=>assert.equal(capacity(defaults,{wait:2,dock:4,power:300}),82));
test('баланс энергии, мощность сети, NPV и время',()=>{
 for(const visits of [0,50,100,150,200,300])for(const gridLimit of [0,300,600,1650]){
  const s={...defaults,visits,gridLimit};const d=sizing(s),r=calculate(s,d);
  assert.ok(r.power<=gridLimit);assert.ok(r.served<=visits);assert.ok(r.energy<=s.target+1e-8);
  close(r.gridEnergy*s.wirelessEff/100,r.delivered);
  assert.ok(r.gridEnergy<=r.power*s.hours*s.days+1e-6);
  assert.ok(r.groups.reduce((a,g)=>a+g.share*g.allocatedKW,0)<=r.perSlot+1e-8);
  for(const g of r.groups){assert.ok(g.energy<=g.need+1e-8);assert.ok(g.allocatedKW<=s.moduleKW+1e-8);assert.ok(g.saved>=0);}
  close(r.opNPV,-r.capex+r.opCF*r.annuity);close(r.hybridNPV-r.baselineNPV,r.carrierNPV);
 }
});
test('перераспределение мощности при нулевой потребности одной группы',()=>{
 const s={...defaults,visits:100};const r=calculate(s,{wait:1,dock:5,power:300});
 assert.equal(r.groups[0].energy,0);assert.ok(r.groups[1].allocatedKW>r.perSlot);assert.ok(r.groups[2].allocatedKW>r.perSlot);
});
test('нет спроса — нет подзарядки и экономии времени',()=>{const r=calculate({...defaults,arrivalSOC:100,nextKm:0,reserve:0},{wait:1,dock:5,power:300});assert.equal(r.energy,0);assert.equal(r.saved,0);});
test('нулевой поток не создаёт подписок или инвестиций в авто',()=>{const s={...defaults,visits:0},r=calculate(s,sizing(s));assert.equal(r.opNPV,0);assert.equal(r.carrierNPV,0);assert.equal(r.carrierCF,0);assert.equal(optimise(s),null);});
test('точка безубыточности с фиксированными модулями',()=>{const c={wait:1,dock:5,power:300};const q=breakEven(defaults,c);assert.ok(q!==null);assert.ok(calculate(defaults,c,q).opNPV>=0);assert.ok(calculate(defaults,c,q-1).opNPV<0);});
test('оптимум соответствует ограничениям',()=>{const s={...defaults,gridLimit:900,marginKm:100},best=optimise(s);assert.ok(best);assert.ok(best.result.carrierNPV>=0);assert.ok(best.result.served>=s.visits);assert.ok(best.config.power<=s.gridLimit);});

test('330 дней и 1,7 посещения в сутки: базовый сценарий и обе стороны',()=>{
 const r=calculate(defaults,sizing(defaults));
 close(r.visitsPerTruck,561);close(r.subscribers,100/1.7);
 assert.ok(r.opNPV>0);assert.ok(r.carrierNPV>0);
 const s={...defaults,days:300,visitsPerDay:2};const a=calculate(s,sizing(s));close(a.visitsPerTruck,600);close(a.subscribers,50);
});
test('при оптимизации NPV обеих сторон неотрицателен',()=>{
 const best=optimise(defaults);assert.ok(best);assert.ok(best.result.opNPV>=0);assert.ok(best.result.carrierNPV>=0);
 assert.equal(optimise({...defaults,visits:1}),null);
});

test('вариант Б установлен по умолчанию',()=>{
 assert.equal(defaults.gridLimit,600);assert.equal(defaults.subscription,85000);assert.equal(defaults.manualPower,600);
 const c=sizing(defaults), r=calculate(defaults,c);
 assert.deepEqual([c.wait,c.dock,c.power],[1,5,600]);
 close(r.energy,40);assert.ok(r.opNPV>0);assert.ok(r.carrierNPV>0);
});

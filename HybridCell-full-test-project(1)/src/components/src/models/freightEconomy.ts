/** Сценарная модель терминала. Все денежные суммы в рублях, мощность на входе из сети. */
export const defaults = {
 visits:100, days:330, hours:16, wait:7, dock:35, utilisation:75, adoption:100, visitsPerDay:1.7,
 target:50, moduleKW:150, gridLimit:600, wirelessEff:80, wiredEff:94, wiredKW:150, wiredOverlap:0,
 battery:400, consumption:1.3, arrivalSOC:35, nextKm:130, reserve:10, lowShare:20, highShare:20,
 speed:50, useful:70, marginKm:35, savedHourCost:0,
 subscription:85000, gridTariff:8, saleTariff:12, wiredTariff:12,
 moduleCost:550000, cabinetCost:1800000, inverterPairCost:1700000, connection300:2200000, designCost:4000000,
 receiverCost:210000, baseMaintenance:2400000, placeMaintenance:150000, royalty:0,
 years:10, discount:12, auto:1, manualWait:2, manualDock:4, manualPower:600,
};
export type Settings=typeof defaults;
export type Config={wait:number;dock:number;power:number};
const div=(a:number,b:number)=>b>0?a/b:0;
export const factor=(years:number,r:number)=>Array.from({length:years},(_,i)=>1/(1+r/100)**(i+1)).reduce((a,b)=>a+b,0);
export function sizing(s:Settings,q=s.visits){
 const eligible=q*s.adoption/100, minutes=s.hours*60*s.utilisation/100;
 const wait=Math.ceil(div(eligible*s.wait,minutes)),dock=Math.ceil(div(eligible*s.dock,minutes));
 const raw=div(eligible*s.target,s.wirelessEff/100*s.hours*s.utilisation/100);
 const power=Math.ceil(raw/150)*150;
 return {wait,dock,raw,power};
}
export function capacity(s:Settings,c:Config){
 const available=s.hours*60*s.utilisation/100;
 const a=c.wait>0&&s.wait>0?Math.floor(c.wait*available/s.wait):Infinity;
 const b=c.dock>0&&s.dock>0?Math.floor(c.dock*available/s.dock):Infinity;
 return (a===Infinity&&b===Infinity)||c.power<=0?0:Math.min(a,b);
}
export function calculate(s:Settings,c:Config,q=s.visits){
 const slots=c.wait+c.dock, activeSlots=(s.wait>0?c.wait:0)+(s.dock>0?c.dock:0), eligible=q*s.adoption/100;
 const power=Math.max(0,Math.min(c.power,s.gridLimit,activeSlots*s.moduleKW)), cap=power>0?capacity(s,c):0;
 const served=Math.min(eligible,cap), subscribers=div(served,s.visitsPerDay);
 const perSlot=Math.min(s.moduleKW,div(power,activeSlots));
 const window=(c.wait?s.wait:0)+(c.dock?s.dock:0);
 const possible=perSlot*s.wirelessEff/100*window/60;
 const needFor=(soc:number)=>Math.min(s.battery*(1-soc/100),Math.max(0,s.nextKm*s.consumption+s.battery*s.reserve/100-s.battery*soc/100));
 const low=Math.min(100,s.arrivalSOC+20),high=Math.max(0,s.arrivalSOC-20);
 const demand=[{label:'Высокий остаток',share:s.lowShare/100,soc:low},{label:'Средний остаток',share:1-(s.lowShare+s.highShare)/100,soc:s.arrivalSOC},{label:'Низкий остаток',share:s.highShare/100,soc:high}].map(g=>({...g,need:needFor(g.soc)}));
 // Распределяем мощность в представительной группе одновременно занятых мест.
 // Каждая категория получает равную долю, пока не достигнет потребности/цели/предела модуля;
 // остаток мощности перераспределяется. Энергия рассчитывается за суммарное окно стоянки.
 const hourFactor=s.wirelessEff/100*window/60;
 const limits=demand.map(g=>Math.min(s.moduleKW,div(Math.min(g.need,s.target),hourFactor)));
 const allocated=limits.map(()=>0); let remaining=perSlot;
 let active=demand.map((_,i)=>i).filter(i=>demand[i].share>0&&limits[i]>0);
 while(active.length&&remaining>1e-8){
  const weight=active.reduce((a,i)=>a+demand[i].share,0), share=remaining/weight;
  let used=0; for(const i of active){const increment=Math.min(share,limits[i]-allocated[i]);allocated[i]+=increment;used+=increment*demand[i].share;}
  remaining=Math.max(0,remaining-used);active=active.filter(i=>allocated[i]+1e-8<limits[i]);
 }
 const groups=demand.map((g,i)=>{
  const need=g.need, energy=Math.min(need,s.target,allocated[i]*hourFactor);
  const wired=Math.max(0,div(need,s.wiredKW*s.wiredEff/100)*60-s.wiredOverlap);
  const hybrid=Math.max(0,div(need-energy,s.wiredKW*s.wiredEff/100)*60-s.wiredOverlap);
  return {...g,need,energy,allocatedKW:allocated[i],wired,hybrid,saved:wired-hybrid};
 });
 const avg=(k:'energy'|'need'|'wired'|'hybrid'|'saved')=>groups.reduce((a,g)=>a+g.share*g[k],0);
 const energy=avg('energy'), need=avg('need'),saved=avg('saved');
 const delivered=served*s.days*energy, gridEnergy=div(delivered,s.wirelessEff/100);
 const installed=slots>0;
 // 1 силовой комплект (шкаф + 2 инвертора) на каждые 300 кВт; цена пары — допущение.
 const blocks=installed?Math.ceil(power/300):0;
 const capex=installed?slots*s.moduleCost+blocks*(s.cabinetCost+s.inverterPairCost)+s.connection300*power/300+s.designCost:0;
 const maintenance=installed?s.baseMaintenance+slots*s.placeMaintenance:0;
 const access=subscribers*s.subscription, sales=delivered*s.saleTariff, electricity=gridEnergy*s.gridTariff;
 const opCF=access+sales-electricity-maintenance-access*s.royalty/100;
 const annuity=factor(s.years,s.discount), opNPV=-capex+opCF*annuity;
 const visitsPerTruck=served>0?s.visitsPerDay*s.days:0;
 const hours=saved/60*visitsPerTruck, additionalKm=hours*s.useful/100*s.speed;
 const extraMargin=additionalKm*s.marginKm, realSavings=hours*(1-s.useful/100)*s.savedHourCost;
 const standardCharge=need*visitsPerTruck*s.wiredTariff;
 const hybridCharge=(energy*s.saleTariff+(need-energy)*s.wiredTariff)*visitsPerTruck;
 const carrierCF=visitsPerTruck>0?extraMargin+realSavings+standardCharge-hybridCharge-s.subscription:0;
 const carrierNPV=visitsPerTruck>0?-s.receiverCost+carrierCF*annuity:0;
 const baselineNPV=-standardCharge*annuity, hybridNPV=baselineNPV+carrierNPV;
 const payback=opCF>0?capex/opCF:Infinity;
 const minSubscription=subscribers>0&&annuity>0&&s.royalty<100?Math.max(0,(capex/annuity+maintenance+electricity-sales)/(subscribers*(1-s.royalty/100))):Infinity;
 const maxSubscription=visitsPerTruck>0?extraMargin+realSavings+standardCharge-hybridCharge-s.receiverCost/annuity:0;
 const energyCap=div(power*s.hours*s.utilisation/100*s.wirelessEff/100,s.target);
 return {cap,served,subscribers,power,perSlot,activeSlots,window,possible,groups,energy,need,saved,wired:avg('wired'),hybrid:avg('hybrid'),delivered,gridEnergy,blocks,capex,maintenance,access,sales,electricity,opCF,annuity,opNPV,hours,additionalKm,extraMargin,realSavings,standardCharge,hybridCharge,carrierCF,carrierNPV,baselineNPV,hybridNPV,payback,minSubscription,maxSubscription,energyCap,visitsPerTruck};
}
export function optimise(s:Settings){
 const d=sizing(s), limit=s.gridLimit;
 if(s.visits*s.adoption<=0||limit<=0)return null;
 // Перебираем конфигурации до расчётного числа мест с запасом в одно место на зону.
 let best: {config:Config; result:ReturnType<typeof calculate>}|null=null;
 for(let wait=0;wait<=Math.min(30,d.wait+1);wait++)for(let dock=0;dock<=Math.min(60,d.dock+1);dock++){
  if(!wait&&!dock)continue;
  const max=Math.min(limit,(wait+dock)*s.moduleKW);
  const powers=new Set([max,...Array.from({length:Math.floor(max/150)},(_,i)=>(i+1)*150)]);
  for(const power of powers){if(power<=0)continue;const config={wait,dock,power},result=calculate(s,config);
   if(result.served+1e-8<s.visits*s.adoption/100||result.carrierNPV<0||result.opNPV<0)continue;
   if(!best||result.opNPV>best.result.opNPV)best={config,result};
  }
 }
 return best;
}
export function breakEven(s:Settings,c:Config){
 if(s.adoption<=0||c.power<=0||capacity(s,c)<=0)return null;
 const max=Math.ceil(capacity(s,c)/(s.adoption/100));
 if(!Number.isFinite(max))return null;
 // Денежный поток линейный по числу визитов до насыщения при фиксированной конфигурации.
 if(calculate(s,c,max).opNPV<0)return null;
 let lo=0,hi=max;while(lo<hi){const mid=Math.floor((lo+hi)/2);if(calculate(s,c,mid).opNPV>=0)hi=mid;else lo=mid+1;}return lo;
}

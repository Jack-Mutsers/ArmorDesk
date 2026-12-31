import load from '../web/vendor/highs.mjs'; import {solve,STATS} from '../web/solver.js';
const h=await load();const T=(...a)=>Object.fromEntries(STATS.map((s,i)=>[s,a[i]]));
const base={must:{},extra:null,cls:'hunter',subclass:'prismatic',slots:5,fragments:{},suggest:true,exotic:true,boosts:{}};
const cases=[[T(100,0,0,100,0,100),{}],[T(100,0,0,100,100,100),{extra:'health'}],[T(200,0,0,200,0,100),{}],[T(200,100,0,150,0,130),{must:{weapons:true}}],[T(103,77,41,99,12,88),{}],[T(0,0,0,0,0,0),{}],[T(200,200,200,200,200,200),{}],[T(100,100,100,100,100,100),{suggest:false}],[T(85,85,85,85,85,85),{suggest:false}],[T(200,0,0,150,0,100),{balancedOnly:true}]];
for(const [t,o] of process.argv[2]?[cases[process.argv[2]]]:cases){
 const s=performance.now();const r=solve(h,{...base,...o,targets:t,...(process.argv[3]?{balancedCount:+process.argv[3]}:{})});
 console.log(Math.round(performance.now()-s)+'ms',r.times.join('+'),r.proven?'proven':'NOT PROVEN','short',r.shortfall,STATS.map(x=>r.totals[x]).join('/'),'swaps',r.tuned,r.pieces.map(p=>p.frame.archetype+'+'+p.frame.tertiary).join(', '),r.suggested.map(f=>f.name).join(','));}

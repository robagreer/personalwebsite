const api = require('./harness');
let pass=0, fail=0;
const ok=(n,c,e='')=>{ if(c){pass++;} else {fail++; console.log('  FAIL:',n,e);} };

api.state.tms = { press: 100, deadlift: 250, bench: 150, squat: 200 };
api.state.units='lb'; api.state.bar=45; api.state.warmups=true; api.state.template='triumvirate';

const s = api.buildSession(api.positionAt(0,0,3));
ok('wk1 main loads', s.sets.filter(x=>x.group==='main').map(x=>x.weight+'x'+x.reps).join(',')==='130x5,150x5,170x5');
ok('warmup loads', s.sets.filter(x=>x.group==='warmup').map(x=>x.weight).join(',')==='80,100,120');
ok('wk3 main loads', api.buildSession(api.positionAt(0,2,3)).sets.filter(x=>x.group==='main').map(x=>x.weight).join(',')==='150,170,190');
ok('deload loads', api.buildSession(api.positionAt(0,3,3)).sets.filter(x=>x.group==='main').map(x=>x.weight).join(',')==='80,100,120');
ok('deload has no all-out set', !api.buildSession(api.positionAt(0,3,3)).sets.some(x=>x.amrap));
ok('triumvirate = 10 assistance sets', s.sets.filter(x=>x.group==='assist').length===10);

ok('plates 185', api.plateText(185, api.state)==='45 + 25 a side', api.plateText(185,api.state));
ok('plates 135', api.plateText(135, api.state)==='45 a side');
ok('plates 100', api.plateText(100, api.state)==='25 + 2.5 a side', api.plateText(100,api.state));
ok('plates 225', api.plateText(225, api.state)==='2×45 a side', api.plateText(225,api.state));
ok('bare bar', api.plateText(45, api.state)==='empty bar');

ok('e1rm 170x8 = 215', api.e1rm(170,8)===215);
ok('e1rm 1 rep = weight', api.e1rm(300,1)===300);
ok('repsToBeat is achievable', (()=>{const r=api.repsToBeat(170,215); return r===9 && api.e1rm(170,r)>215 && api.e1rm(170,r-1)<=215;})(), api.repsToBeat(170,215));
ok('repsToBeat over target = 1', api.repsToBeat(300,215)===1);

const before={...api.state.tms};
for(let i=0;i<16;i++){ const p=api.currentPosition(), sess=api.buildSession(p), done={},reps={};
  sess.sets.forEach(x=>{done[x.key]=true; if(x.amrap)reps[x.key]=x.reps+2;}); api.finishSession(sess,{done,reps}); }
ok('cycle advanced', api.state.cycle===1);
ok('upper +5 / lower +10', JSON.stringify(api.state.tms)==='{"press":105,"deadlift":260,"bench":155,"squat":210}', JSON.stringify(api.state.tms));
ok('16 logged, 12 scored', api.state.history.length===16 && api.state.history.filter(h=>h.e1rm).length===12);
ok('records detected', api.state.history.some(h=>h.pr));
ok('volume computed', api.state.history.every(h=>h.volume>0));
ok('tmLog appended', api.state.tmLog.length===1, api.state.tmLog.length);

const b2={...api.state.tms};
for(let i=0;i<16;i++){ const p=api.currentPosition(), sess=api.buildSession(p), done={},reps={};
  sess.sets.forEach(x=>{done[x.key]=true; if(x.amrap)reps[x.key]= p.lift.id==='bench'? x.reps-1 : x.reps+1;}); api.finishSession(sess,{done,reps}); }
ok('missed lift resets 10%', api.state.tms.bench===api.roundLoad(b2.bench*0.9,api.state), api.state.tms.bench);
ok('unaffected lifts climb', api.state.tms.squat===b2.squat+10 && api.state.tms.press===b2.press+5);

const n=api.nextPosition(api.positionAt(0,3,3));
ok('cycle wraparound', n.cycle===1&&n.weekIdx===0&&n.dayIdx===0);
ok('globalIndex', api.globalIndex(1,0,0)===16 && api.globalIndex(0,2,1)===9);

const lb={...api.state.tms}, histBefore=api.state.history.map(h=>h.e1rm);
api.switchUnits('kg');
ok('kg bar', api.state.bar===20);
ok('kg rounds to 2.5', Object.values(api.state.tms).every(v=>Math.abs(v/2.5-Math.round(v/2.5))<1e-9), JSON.stringify(api.state.tms));
ok('kg conversion sane', Math.abs(api.state.tms.squat-lb.squat*0.4536)<2.5);
ok('history converted too', api.state.history.every((h,i)=>!histBefore[i]||h.e1rm<histBefore[i]));
ok('kg plate math', api.plateText(100,api.state)==='25 + 15 a side', api.plateText(100,api.state));
api.switchUnits('lb');
ok('round trip within one increment', Math.abs(api.state.tms.squat-lb.squat)<=5, api.state.tms.squat+' vs '+lb.squat);

api.state.template='bbb';
const bb=api.buildSession(api.positionAt(0,0,0));
ok('bbb adds 5x10', bb.sets.filter(x=>x.key.startsWith('bbb')).length===5 && bb.sets.find(x=>x.key==='bbb0').reps===10);
api.state.template='none';
ok('no-assistance template', api.buildSession(api.positionAt(0,0,0)).sets.every(x=>x.group!=='assist'));

api.state.tms={press:45,deadlift:45,bench:45,squat:45};
const tiny=api.buildSession(api.positionAt(0,0,0));
ok('never prescribes below the bar', tiny.sets.filter(x=>x.weight).every(x=>x.weight>=api.state.bar), JSON.stringify(tiny.sets.map(x=>x.weight)));

console.log('\n'+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);

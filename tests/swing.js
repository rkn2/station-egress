// Doors that swing in: N seeds (argv, default 5) of the NIST check and scenarios 1 and 2, with no swing, platform and interior.
const S=require('../core.js'),St=require('../station.js');
function run(o){const m=St.create(S,o);let a90;while(!m.done()){St.step(m);if(a90==null&&m.t>=90-1e-6)a90=m.N-m.exited;}
return {all:m.exited===m.N?Math.max(...m.exitT):null,a90,gt:S.summarize(m).gateTotals,gave:m.station.gaveUp||0,sw:m.V.swing.map(d=>[d.timesOpened,Math.round(d.pinnedT)]),wf:m.station.wallFixes,stuck:m.N-m.exited};}
const P={check:{N:420,frontShare:0,preMin:0,preMax:0},s1:{frontShare:0},s2:{frontShare:0.6}};
const seeds=+process.argv[2]||5;
for(const [n,o] of Object.entries(P)) for(const [sn,sw] of [['none',{}],['platform',{platformSwingIn:true}],['interior',{interiorSwingIn:true}]]){
  const R=[];for(let seed=1;seed<=seeds;seed++)R.push(run({...o,...sw,seed}));
  const A=R.map(r=>r.all).filter(x=>x!=null),Q=R.map(r=>r.a90);
  console.log(n.padEnd(6),sn.padEnd(9),'all',Math.round(Math.min(...A)),'-',Math.round(Math.max(...A)),'@90',Math.min(...Q),'-',Math.max(...Q),'stuckRuns',R.filter(r=>r.stuck).length,'gave',R.map(r=>r.gave).join('/'),'opened/pinned',R.map(r=>r.sw.map(x=>x.join(':')).join()).join(' '),'wf',R.reduce((a,r)=>a+r.wf,0),'exits',R[0].gt.join(','));
}

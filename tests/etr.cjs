const assert=require('node:assert/strict');
const E=require('../dist/etr-core.js');
const opts={...E.defaults};
const r={id:'A-01',sample:'A',values:{...E.C1,Th:100,U:200,Hf:10000,Zr:400000,Y:20},lod:{},errors:{},standard:''};
const c=E.calculate(r,opts).values;
for(const e of E.REE)assert.equal(c[e+'_N'],1);
assert.equal(c['Ce/Ce*'],1);assert.equal(c['Eu/Eu*'],1);assert.equal(c['Th/U'],.5);assert.equal(c['Zr/Hf'],40);
assert.equal(c['ΣETR'],Object.values(E.C1).reduce((a,b)=>a+b,0));
const rr=structuredClone(r);rr.values.La=E.C1.La*4;rr.values.Pr=E.C1.Pr*9;rr.values.Ce=E.C1.Ce*12;
assert.equal(E.calculate(rr,opts).values['Ce/Ce*'],2);
assert.equal(E.calculate(rr,{...opts,anomaly:'arithmetic'}).values['Ce/Ce*'],12/6.5);
rr.lod.La=rr.values.La*2;assert.equal(E.calculate(rr,opts).values['Ce/Ce*'],null);
assert.equal(E.calculate(r,{...opts,requireLOD:true}).values['Ce/Ce*'],null);
assert.equal(E.number('').value,null);assert.equal(E.number('inf').state,'Não finito');assert.equal(E.number('0').value,0);assert.equal(E.number('1,25').value,1.25);assert.equal(E.number('1.234,5','comma').value,1234.5);assert.equal(E.number('<0.1').state,'Censurado');
const rows=[['','Ce140_ppm_mean','Hf178_ppm_2SE(int)','Ce_N','Ce/Ce*'],['A'],['A_1',1,2,3,4],['NIST610'],['NIST610-1','','','',''],['NIST610-2',10,20]];
const parsed=E.parse(rows);assert.equal(parsed.records.length,3);assert.equal(parsed.records[1].id,'NIST610-1');assert.equal(parsed.records[1].standard,'NIST610');assert.equal(parsed.records[0].reported['Ce/Ce*'],4);assert.equal(parsed.records[0].values.Ce,1);assert.equal(parsed.records[0].errors.Hf,2);
assert.equal(E.parse(rows,{unit:'ppb'}).records[0].values.Ce,.001);
const a=[{uid:'r1',id:'A',sample:'one'},{uid:'r2',id:'B',sample:'one'}],b=[{uid:'r3',id:'B',sample:'one'},{uid:'r4',id:'A',sample:'one'}];
assert.equal(E.align(a,b)[0].b.uid,'r4');assert.equal(E.align([...a,{uid:'r5',id:'A',sample:'one'}],b)[0].status,'Ambíguo');assert.equal(E.align(a,b,{r1:'r3',r2:'r3'})[0].status,'Ambíguo');
assert.equal(E.compare(100,100.0005,opts).status,'Verificado');assert.equal(E.compare(100,101,opts).status,'Divergente');assert.equal(E.compare(0,1,opts).relative,null);
const tree=(v)=>E.classify({...r,values:{Lu:40,Hf:12000,Y:3000,Yb:400,U:500,...v}},opts);
assert.equal(tree({}).label,'Granitoide <65% SiO₂');assert.equal(tree({Lu:1,Hf:8000}).label,'Kimberlito');assert.equal(tree({Lu:20.71}).label,'Pendente: valor no limiar');assert.match(tree({Lu:null}).label,/Pendente/);
const qc=E.qc([{...r,standard:'GJ1',values:{Hf:6600}},{...r,standard:'GJ1',values:{Hf:6762}}],E.refs,opts)[0];assert.equal(qc.mean,6681);assert.equal(qc.bias,0);assert.equal(qc.n,2);assert.equal(qc.status,'Dentro dos critérios');
const original={...r,uid:'r1',row:2,reported:{}}, processed={...structuredClone(r),uid:'r2',row:3,reported:{'Ce/Ce*':1.5}};
const audit=E.audit([{a:original,b:processed,status:'Alinhado'}],opts);
assert.equal(audit.find(x=>x.key==='Ce/Ce*').status,'Divergente');
assert.equal(audit.find(x=>x.key==='Eu/Eu*').status,'Pendente');
assert.equal(audit.find(x=>x.key==='Th').status,'Verificado');
assert.equal(audit.find(x=>x.kind==='Tempo').status,'Pendente');
console.log('ETR: normalização, anomalias, LOD, parsing, alinhamento, desvios, árvore e QC passaram.');
if(process.env.ETR_PRIVATE_INPUT){const XLSX=require('../dist/vendor/xlsx.full.min.js');const wb=XLSX.read(require('node:fs').readFileSync(process.env.ETR_PRIVATE_INPUT),{type:'buffer'});const rows=XLSX.utils.sheet_to_json(wb.Sheets.Data,{header:1,defval:''});const p=E.parse(rows);assert.equal(p.records.length,217);assert.ok(p.records.some(r=>r.standard==='NIST610'&&Object.values(r.values).every(v=>v===null)));const shifted=[...p.records].reverse();const pairs=E.align(p.records,shifted);assert.equal(pairs.filter(x=>x.a&&x.b).length,213);assert.equal(pairs.filter(x=>x.status==='Ambíguo').length,4);assert.ok(p.records.some(r=>r.sample&&r.values.Ce>0));console.log('Planilha privada: 217 análises preservadas, padrão vazio mantido, 213 pares independentes da ordem e 4 IDs ambíguos sinalizados. Nenhum dado incorporado ao repositório.');}
// Cada folha da árvore curta da Fig. 8, incl. o ramo Y >4433.
for (const [v,expected] of [
 [{Lu:1,Hf:6000},'Sienito'],[{Lu:2,Hf:7000},'Kimberlito'],[{Lu:3,Hf:7000},'Carbonatito'],
 [{Lu:602},'Nefelina-sienito / pegmatito sienítico'],[{Hf:7900},'Basalto'],[{Hf:9100},'Dolerito'],
 [{Yb:500},'Granitoide <65% SiO₂'],[{Yb:502},'Granitoide 70–75% SiO₂'],
 [{Y:4450,U:1148},'Sienito / monzonito'],[{Y:4450,U:1150},'Granitoide >75% SiO₂']
])assert.equal(tree(v).label,expected);

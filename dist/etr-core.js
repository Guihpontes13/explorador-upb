/* Auditoria ETR: funções puras, sem rede ou alteração das planilhas. GPL-3.0 */
(function(root){'use strict';
const VERSION='1.0.0';
const C1={La:.237,Ce:.612,Pr:.095,Nd:.467,Sm:.153,Eu:.058,Gd:.2055,Tb:.0374,Dy:.254,Ho:.0566,Er:.1655,Tm:.0255,Yb:.170,Lu:.0254};
const REE=Object.keys(C1), ELEMENTS=[...REE,'Y','Zr','Hf','Th','U','P','Ti','Ca','Si','Sc','V','Sr','Nb','Ta','Pb','Ba','Fe','Mn','Ni','Rb','Sb','As','Cd','Cr','Se','Ag'];
const DERIVED=[...REE.map(e=>e+'_N'),'Ce/Ce*','Eu/Eu*','Th/U','Zr/Hf','Y/Ho','LaN/YbN','GdN/YbN','YbN/SmN','ΣETR','LREE/HREE'];
const tidy=x=>String(x??'').trim(), norm=x=>tidy(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function number(x,decimal='auto'){
 if(x===null||x===undefined||tidy(x)==='')return {value:null,state:'Em branco'};
 if(typeof x==='number')return {value:Number.isFinite(x)?x:null,state:Number.isFinite(x)?'Válido':'Não finito'};
 let s=tidy(x);if(/^[-+]?(inf(inity)?|∞)$/i.test(s)||/^nan$/i.test(s))return {value:null,state:'Não finito'};
 if(/^#(?:SEM_CACHE|FÓRMULA SEM CACHE)$/i.test(s))return {value:null,state:'Fórmula sem valor armazenado'};
 if(/^#/.test(s))return {value:null,state:'Erro de célula'};
 if(/^[<>≤≥]/.test(s))return {value:null,state:'Censurado'};
 if(decimal==='comma')s=s.replace(/\./g,'').replace(',','.');else if(decimal==='auto'&&s.includes(',')&&!s.includes('.'))s=s.replace(',','.');
 if(!/^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(s))return {value:null,state:'Texto não numérico'};
 const v=Number(s);return {value:Number.isFinite(v)?v:null,state:Number.isFinite(v)?'Válido':'Não finito'};
}
function standard(s){const n=norm(s);if(/^gj1/.test(n))return 'GJ1';if(/^nist(?:srm)?610|^srm610/.test(n))return 'NIST610';if(/^nist(?:srm)?612|^srm612/.test(n))return 'NIST612';if(/durango|bcr2|bhvo|^diam(?:antina)?[0-9]/.test(n))return 'Outro padrão';return '';}
function detect(headers){const map=(!tidy(headers[0])||/^unnamed:?\s*0$/i.test(tidy(headers[0])))?{id:0}:{};headers.forEach((h,i)=>{let n=norm(h),s=tidy(h);if(/^(analysis|analise|analiseid|id|spot|selection|selectionname|nome|identificador)$/.test(n))map.id=i;else if(/^(sample|amostra|grupo|group|sampleid)$/.test(n))map.sample=i;else if(/^(standard|padrao|material)$/.test(n))map.standard=i;else if(/^(start|starttime|inicio|inicios|selectionstart)$/.test(n))map.start=i;else if(/^(end|endtime|fim|fims|selectionend)$/.test(n))map.end=i;
 for(const d of DERIVED){if(n===norm(d)||((d==='Ce/Ce*'||d==='Eu/Eu*')&&n===norm(d).slice(0,2)+'anomalia'))map[d]=i;}
 if(DERIVED.some(d=>map[d]===i))return;
 for(const e of ELEMENTS){const re=new RegExp('^'+e+'(?:[0-9]{2,3})?(?:$|[ _(/])','i');if(re.test(s)||s===e){if(/lod|detection|limite/i.test(s))map[e+':lod']=i;else if(/2se|2sigma|2σ/i.test(s))map[e+':err']=i;else if(/norm|chond|_N$|\bcn\b/i.test(s))map[e+'_N']=i;else if(!/error|sigma|σ|1se|1sd|2sd|ratio|cps/i.test(s))map[e]=i;}}
 });return map;}
function headerIndex(rows){let best=0,score=-1;rows.slice(0,35).forEach((r,i)=>{const n=Object.keys(detect(r)).filter(k=>ELEMENTS.includes(k)).length;if(n>score){score=n;best=i;}});return best;}
function parse(rows,opt={}){const h=opt.header??headerIndex(rows),headers=rows[h]||[],map=opt.map||detect(headers),factor={ppm:1,ppb:.001,percent:10000}[opt.unit||'ppm'];let group='',records=[],structure=[];
 for(let i=h+1;i<rows.length;i++){const r=rows[i]||[],id=tidy(r[map.id]),nonempty=r.filter(v=>tidy(v)!=='');if(!nonempty.length){structure.push({row:i+1,type:'Linha vazia'});continue;}
 if(norm(id)===norm(headers[map.id])&&id){structure.push({row:i+1,type:'Cabeçalho repetido'});continue;}
 // A group heading contains only the identifier and has a following analysis with that prefix.
 const next=rows.slice(i+1,i+5).find(a=>a&&a.some(v=>tidy(v)!==''));const nextId=tidy(next?.[map.id]);
 const groupStem=id.replace(/^[AGZ]_/,''), isGroup=nextId.startsWith(groupStem)&&/^[-_ /]/.test(nextId.slice(groupStem.length)) || (id==='Diamantina'&&/^Diam[-_]/.test(nextId));
 if(nonempty.length===1&&id&&nextId!==id&&isGroup){group=id;structure.push({row:i+1,type:'Grupo',name:id});continue;}
 const rec={uid:'r'+(i+1),row:i+1,id:id||'Linha '+(i+1),missingId:!id,sample:tidy(r[map.sample])||group||'Sem grupo',standard:standard(r[map.standard]||id),values:{},lod:{},errors:{},reported:{},raw:{},states:{},start:tidy(r[map.start]),end:tidy(r[map.end])};
 for(const e of ELEMENTS){for(const [suffix,target] of [['','values'],[':lod','lod'],[':err','errors']]){let col=map[e+suffix];if(col===undefined||col<0)continue;const cell=number(r[col],opt.decimal);rec.raw[e+suffix]=r[col]??'';rec.states[e+suffix]=cell.state;rec[target][e]=factor===undefined?null:cell.value===null?null:cell.value*factor;if(factor===undefined)rec.states[e+suffix]='Unidade não confirmada';}}
 for(const d of DERIVED){if(map[d]!==undefined&&map[d]>=0){const c=number(r[map[d]],opt.decimal);rec.reported[d]=c.value;rec.raw[d]=r[map[d]]??'';rec.states[d]=c.state;}}
 records.push(rec);
 }return {records,structure,headers,map,header:h};}
const defaults={anomaly:'geometric',requireLOD:false,relative:.001,absolute:1e-8,bias:10,rsd:10,timeTolerance:1,primary:'NIST610'};
function hasLOD(r,e){return Object.hasOwn(r.lod,e)&&!(r.lod[e]==null&&r.states?.[e+':lod']==='Em branco');}
function usable(r,e,opt=defaults){const v=r.values[e],l=r.lod[e];return Number.isFinite(v)&&v>0&&(!hasLOD(r,e)?!opt.requireLOD:Number.isFinite(l)&&l>=0&&v>=l);}
// Memória de cálculo compartilhada pela auditoria e pelo painel integrado.
function elementStep(r,e,opt=defaults){
 const ppm=r.values[e],l=r.lod[e],has=hasLOD(r,e),state=r.states?.[e],lv=r.states?.[e+':lod'];
 let reason='';
 if(!Object.hasOwn(r.values,e))reason='Coluna não mapeada';
 else if(!Number.isFinite(ppm))reason=state&&state!=='Válido'?state:'Valor ausente ou não finito';
 else if(ppm<=0)reason='Concentração ≤ 0';
 else if(has&&(!Number.isFinite(l)||l<0))reason='LOD inválido'+(lv&&lv!=='Válido'?': '+lv:'');
 else if(has&&ppm<l)reason='Concentração abaixo do LOD';
 else if(!has&&opt.requireLOD)reason='LOD exigido e não informado';
 const ok=!reason;
 return {element:e,raw:r.raw?.[e]??null,ppm:Number.isFinite(ppm)?ppm:null,c1:C1[e]??null,
  normalized:ok&&C1[e]?ppm/C1[e]:null,lod:Number.isFinite(l)?l:null,ok,
  reason:reason||(!has?'Utilizável; LOD não informado':'Utilizável')};
}
function anomalySteps(r,element,opt=defaults){
 if(element!=='Ce'&&element!=='Eu')throw Error('Anomalia disponível para Ce ou Eu.');
 const [a,b]=element==='Ce'?['La','Pr']:['Sm','Gd'];
 const terms=[element,a,b].map(e=>elementStep(r,e,opt));
 const [n,x,y]=terms.map(t=>t.normalized);
 const geometric=opt.anomaly!=='arithmetic',star=x>0&&y>0?(geometric?Math.sqrt(x*y):(x+y)/2):null;
 const value=n>0&&star>0?n/star:null;
 return {element,a,b,terms,star,value,method:geometric?'geométrica':'aritmética',
  reason:terms.filter(t=>!t.ok).map(t=>t.element+': '+t.reason).join('; ')};
}
function calculate(r,opt=defaults){let out={},notes=[];for(const e of REE)out[e+'_N']=usable(r,e,opt)?r.values[e]/C1[e]:null;
 const ratio=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>0?a/b:null;
 for(const e of ['Ce','Eu'])out[e+'/'+e+'*']=anomalySteps(r,e,opt).value;
 for(const [key,a,b,normalized] of [['Th/U','Th','U'],['Zr/Hf','Zr','Hf'],['Y/Ho','Y','Ho'],['LaN/YbN','La','Yb',true],['GdN/YbN','Gd','Yb',true],['YbN/SmN','Yb','Sm',true]])out[key]=normalized?ratio(out[a+'_N'],out[b+'_N']):usable(r,a,opt)&&usable(r,b,opt)?ratio(r.values[a],r.values[b]):null;
 out['ΣETR']=REE.every(e=>usable(r,e,opt))?REE.reduce((s,e)=>s+r.values[e],0):null;
 out['LREE/HREE']=REE.every(e=>usable(r,e,opt))?ratio(REE.slice(0,6).reduce((s,e)=>s+r.values[e],0),REE.slice(6).reduce((s,e)=>s+r.values[e],0)):null;
 if(REE.some(e=>!Object.hasOwn(r.lod,e)))notes.push('LOD ausente: elegibilidade abaixo do limite de detecção não verificada.');
 return {values:out,notes};}
function align(a,b,manual={},keyMode='id'){const key=r=>r.missingId?'__missing_'+r.uid: keyMode==='sample'?r.sample+'\u241f'+r.id:r.id;const am=new Map(),bm=new Map();for(const [rows,m]of[[a,am],[b,bm]])for(const r of rows){let k=key(r);m.set(k,[...(m.get(k)||[]),r]);}const used=new Set(),pairs=[];const manualTargets=Object.values(manual).filter(Boolean);
 for(const r of a){let p,status;if(manual[r.uid]){p=b.find(x=>x.uid===manual[r.uid]);status=p&&manualTargets.filter(x=>x===p.uid).length===1?'Alinhamento manual':'Ambíguo';}else{const list=bm.get(key(r))||[];status=r.missingId?'ID ausente':am.get(key(r)).length>1||list.length>1?'Ambíguo':list.length===1?'Alinhado':'Sem par';p=status==='Alinhado'?list[0]:null;}
 if(p&&Object.values(manual).includes(p.uid)&&manual[r.uid]!==p.uid){p=null;status='Reservado por alinhamento manual';}
 if(status==='Ambíguo')p=null;if(p){used.add(p.uid);}pairs.push({a:r,b:p,status});}
 for(const p of b)if(!used.has(p.uid))pairs.push({a:null,b:p,status:'Somente processada'});return pairs;}
function compare(a,b,opt){if(!Number.isFinite(a)||!Number.isFinite(b))return {delta:null,relative:null,status:'Pendente'};let delta=b-a,relative=a!==0?100*delta/a:null;return{delta,relative,status:Math.abs(delta)<=opt.absolute+Math.abs(a)*opt.relative/100?'Verificado':'Divergente'};}
function probable(x){if(x.status==='Verificado')return '';if(!Number.isFinite(x.expected)||!Number.isFinite(x.actual))return 'Campo ausente, censurado, não finito ou fórmula sem valor calculado; conferir célula e LOD.';let f=x.actual/x.expected;if([.001,1000,.0001,10000].some(v=>Math.abs(f-v)<=Math.abs(v)*.001))return 'Possível conversão de unidade (ppm, ppb ou %).';if(x.kind==='Derivada')return 'Possível constante de normalização, definição de anomalia, LOD ou arredondamento diferente.';return 'Possível alteração de processamento ou associação incorreta; conferir identificadores e etapas.';}
function audit(pairs,opt=defaults){let out=[];for(const p of pairs){const r=p.a||p.b;if(!p.a||!p.b){out.push({id:r.id,sample:r.sample,standard:r.standard,key:'Alinhamento',kind:'Estrutura',status:p.status,expected:null,actual:null,cause:'Conferir identificador, grupo e análise omitida; não unir pela posição da linha.',rowOriginal:p.a?.row,rowProcessed:p.b?.row});continue;}
 const expected=calculate(p.a,opt).values;
 for(const key of [...new Set([...Object.keys(p.a.values),...Object.keys(p.b.values),...Object.keys(p.b.reported),...DERIVED])]){let kind=DERIVED.includes(key)?'Derivada':'Bruto',x=kind==='Derivada'?expected[key]:p.a.values[key],y=kind==='Derivada'?p.b.reported[key]:p.b.values[key];let v={id:r.id,sample:r.sample,standard:r.standard,key,kind,expected:x??null,actual:y??null,...compare(x,y,opt),rowOriginal:p.a.row,rowProcessed:p.b.row};v.cause=probable(v);out.push(v);}
 for(const k of ['start','end']){const x=time(p.a[k]),y=time(p.b[k]);const v={id:r.id,sample:r.sample,standard:r.standard,key:k==='start'?'Início (s)':'Fim (s)',kind:'Tempo',expected:x,actual:y,rowOriginal:p.a.row,rowProcessed:p.b.row};out.push({...v,delta:x!==null&&y!==null?y-x:null,relative:null,status:x===null||y===null?'Pendente':Math.abs(y-x)<=opt.timeTolerance?'Verificado':'Divergente',cause:x===null||y===null?'Sem horários comparáveis; sincronismo instrumental exige sinais brutos e seleção temporal.':'Comparação de horários exportados; não comprova sincronismo laser–ICP.'});}}
 return out.map((x,i)=>({...x,auditId:'a'+i}));}
function time(x){if(!tidy(x))return null;const n=number(x);if(n.value!==null)return n.value;let t=Date.parse(x);return Number.isFinite(t)?t/1000:null;}
const TREE={n0:['Lu',20.71,1,'n1','n3'],n1:['Hf',.62,10000,'Sienito','n2'],n2:['Lu',2.7,1,'Kimberlito','Carbonatito'],n3:['Lu',601,1,'n4','Nefelina-sienito / pegmatito sienítico'],n4:['Hf',.8,10000,'Basalto','n5'],n5:['Y',4433,1,'n6','n8'],n6:['Hf',1.015,10000,'Dolerito','n7'],n7:['Yb',501,1,'Granitoide <65% SiO₂','Granitoide 70–75% SiO₂'],n8:['U',1149,1,'Sienito / monzonito','Granitoide >75% SiO₂']};
function classify(r,opt=defaults){if(r.standard)return {label:'Não aplicável: padrão',path:[],warnings:[]};let node='n0',path=[],warnings=[];while(TREE[node]){let [e,t,f,lo,hi]=TREE[node],v=r.values[e];if(!usable(r,e,opt))return{label:'Pendente: '+e+' inválido ou LOD',path,warnings};v/=f;const er=r.errors[e];if(Number.isFinite(er)&&er>0&&Math.abs(v-t)<=er/f)warnings.push(e+': intervalo ±2SE cruza o corte');if(!hasLOD(r,e))warnings.push(e+': LOD não disponível');if(!Number.isFinite(er))warnings.push(e+': 2SE não disponível');path.push({node,element:e,value:v,threshold:t,unit:f===10000?'%':'ppm',branch:v<t?'<':v>t?'>':'='});if(v===t)return{label:'Pendente: valor no limiar',path,warnings};node=v<t?lo:hi;}return{label:node,path,warnings};}
const refs=[];function add(std,values,source,kind){for(const[e,v]of Object.entries(values))refs.push({standard:std,element:e,value:v[0],uncertainty:v[1],source,kind});}
add('GJ1',{P:[30,6],Yb:[65,2],Y:[238,5],U:[284,14],Hf:[6681,57]},'Piazolo et al. (2017), GJ-1/81; DOI 10.1016/j.chemgeo.2017.03.001','Literatura; não certificado; dispersão publicada');
add('NIST610',{Pb:[426,1],Sr:[515.5,.5],Th:[457.2,1.2],U:[461.5,1.1],Ba:[453,37],Fe:[458,9],Mn:[457,55],Ni:[458.7,4],Rb:[425.7,.8]},'NIST SRM610, certificado 06/04/2012, tabela 1','Certificado; consultar cobertura e micro-homogeneidade');
add('NIST612',{Pb:[38.57,.2],Sr:[78.4,.2],Th:[37.79,.08],U:[37.38,.08],Ba:[38.6,2.6],Fe:[51,2],Mn:[37.7,3.8],Ni:[38.8,.2],Rb:[31.4,.4]},'NIST SRM612, certificado 18/07/2024, tabela 1','Certificado; U expandida 95%, k=1,96');
function qc(records,references=refs,opt=defaults){let out=[];for(const std of [...new Set(records.map(r=>r.standard).filter(Boolean))])for(const e of ELEMENTS.filter(e=>records.some(r=>r.standard===std&&Object.hasOwn(r.values,e)))){const rs=records.filter(r=>r.standard===std),a=rs.filter(r=>usable(r,e,opt)).map(r=>r.values[e]),ref=references.find(r=>r.standard===std&&r.element===e),mean=a.length?a.reduce((s,v)=>s+v,0)/a.length:null,sd=a.length>1?Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/(a.length-1)):null,rsd=sd!==null&&mean!==0?100*sd/Math.abs(mean):null,bias=ref?.value>0&&mean!==null?100*(mean-ref.value)/ref.value:null;out.push({standard:std,element:e,n:a.length,total:rs.length,mean,rsd,reference:ref?.value??null,uncertainty:ref?.uncertainty??null,recovery:bias===null?null:100+bias,bias,source:ref?.source||'Referência pendente',kind:ref?.kind||'Não avaliado',status:bias===null?'Pendente: referência ou dados':Math.abs(bias)>opt.bias||rsd!==null&&rsd>opt.rsd?'Fora dos critérios':rsd===null?'Pendente: repetibilidade':std===opt.primary?'Dentro dos critérios; calibrante':opt.primary==='unknown'?'Dentro dos critérios; independência pendente':'Dentro dos critérios'});}return out;}
function metrics(rows){const a=rows.filter(r=>r.kind!=='Tempo'&&Number.isFinite(r.delta)),rel=a.filter(r=>Number.isFinite(r.relative));return{n:a.length,rmsd:a.length?Math.sqrt(a.reduce((s,r)=>s+r.delta*r.delta,0)/a.length):null,meanRelative:rel.length?rel.reduce((s,r)=>s+r.relative,0)/rel.length:null};}
const api={VERSION,C1,REE,ELEMENTS,DERIVED,defaults,refs,TREE,number,norm,standard,detect,headerIndex,parse,calculate,align,audit,classify,qc,metrics,usable,compare,elementStep,anomalySteps};if(typeof module!=='undefined')module.exports=api;root.ETR=api;
})(typeof globalThis!=='undefined'?globalThis:this);

/* SPDX-License-Identifier: GPL-3.0-or-later. Cálculos sem DOM, armazenamento ou rede. */
(function (root) {
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const S=node?require('./science'):root.S, I=node?require('./importer'):root.I;
const G=node?require('./filters'):root.G, E=node?require('./etr-core'):root.ETR;
const text=v=>String(v??'').trim().normalize('NFC');
const fold=v=>text(v).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const pos=v=>Number.isFinite(v)&&v>0;
const roles={upb:'U–Pb',original:'ETR original',processed:'ETR processada'};
const settings={ageMode:'auto',cutoff:1200,cutRef:'68',quality:'all',method:'auto',lo:-3.5,hi:4.6,matching:'exact',anomaly:'geometric',requireLOD:false};
const blankSample=s=>/^(?:data|dados|analises|etr|rees?|upb|resultados|planilha\d*|sheet\d*|semgrupo|semdados|tabela\d*)$/.test(fold(s));
function mapping(headers,patterns) {
 const out={}; for(const [k,re] of Object.entries(patterns)){const i=headers.findIndex(v=>re.test(fold(v)));if(i>=0)out[k]=i;}return out;
}
const sharedHeaders={id:/^(?:identifier|id|identificador|spot|spotid|grao|analise|analysis|analysisid|idanalise|selectionname|selecao)$/,sample:/^(?:amostra|sample|sampleid|samplename|nomeamostra|codigodaamostra)$/,
 domain:/^(?:dominio|domain|zoning|zona|dominioanalitico|growthdomain)$/,spot:/^(?:spot|numerospot|spotnumber|numerodoponto|chaveponto|chavedoponto|grainspot)$/,
 depth:/^(?:depth|depthm|profundidade|profundidadem)$/,well:/^(?:well|wellid|poco|borehole)$/,nonZircon:/^(?:naozircao|nonzircon)$/,excluded:/^(?:naousar|excluded|excluir|donotuse|exclusaomanual1)$/,comments:/^(?:comentarios?|comments?|observacoes)$/};
const ageHeaders={best:/^(?:idade|age|idadema|agema|preferredage(?:ma)?|bestage(?:ma)?|idadepreferida(?:ma)?|idadeescolhida(?:ma)?)$/,
 dc:/^(?:dcarmazenado|dcrecalculado)$/,sheetStatus:/^(?:classearmazenada|classeconcordancia)$/,pConc:/^pconcordancia$/,thU:/^thu$/,
 t68:/^(?:idade68ma|t68ma|t206238|age206238(?:ma)?|idade206238(?:ma)?|(?:idade|age)206pb238u(?:ma)?|206pb238u(?:age|idade|ma))$/,
 t76:/^(?:idade76ma|t76ma|t207206|age207206(?:ma)?|idade207206(?:ma)?|(?:idade|age)207pb206pb(?:ma)?|207pb206pb(?:age|idade|ma))$/};
function guess(rows,role,sheet='') {
 if(role==='upb'){
  const base=I.guess(rows);
  let index=base.hi,score=-1;rows.slice(0,50).forEach((h,i)=>{
   const m=I.guess([h],0).map,extra=mapping(h,{...sharedHeaders,...ageHeaders});
   const n=['best','t68','t76','x','y'].filter(k=>(extra[k]??m[k])>=0).length;
   const sc=n*5+((extra.id??m.id)>=0?1:0);
   if(sc>score){index=i;score=sc;}
  });return config(rows,role,index,sheet);
 }
 let index=0,score=-1;
 rows.slice(0,40).forEach((h,i)=>{const m=E.detect(h);
  const n=[...E.ELEMENTS,...E.DERIVED].filter(k=>m[k]>=0).length;if(n>score){index=i;score=n;}
 });return config(rows,role,index,sheet);
}
function config(rows,role,hi,sheet){
 const h=rows[hi]||[],extra=mapping(h,sharedHeaders);
 const common={hi,scope:sheet||'',sampleOverride:'',unit:'unknown',decimal:'auto',stage:'unknown',enabled:false};
 if(role==='upb'){const u=I.guess(rows,hi);const m={...u.map,...mapping(h,ageHeaders),...extra};
  if(u.map.id>=0)m.id=u.map.id;
  if(m.spot===m.id)delete m.spot;
  const errIndex=h.findIndex(v=>/erro.*best.*age|best.*age.*err/i.test(text(v))&&!text(v).includes('%'));
  if(errIndex>=0){m.bestError=errIndex;if(/2\s*(?:σ|sigma|s)/i.test(text(h[errIndex])))u.ageErr=2;}
  const sigmaRatio=h.map((v,j)=>[text(v),j]).filter(([v])=>/erro.*(68|75).*1\s*(?:σ|sigma).*%/i.test(v));
  for(const [v,j] of sigmaRatio)m[/75/.test(v)?'sx':'sy']=j;
  if(sigmaRatio.length)u.err='pct1';
  return {...common,map:m,err:u.err,ageErr:u.ageErr,enabled:['t68','t76','best','x','y'].some(k=>m[k]>=0)};
 }
 const m={...E.detect(h),...extra};
 // Prefer header-declared units. A plain element column requires an explicit choice.
 const fields=E.ELEMENTS.filter(e=>m[e]>=0);
 const declared=fields.map(e=>unitOf(h[m[e]])), known=[...new Set(declared)];
 const unit=known.length===1&&known[0]?known[0]:'unknown';
 return {...common,map:m,unit,enabled:fields.length>0||E.DERIVED.some(k=>m[k]>=0)};
}
function unitOf(header){const s=text(header).toLowerCase();if(/cps|counts[\s/]*s|contagens/.test(s))return 'cps';if(/ppb|ng\s*\/\s*g/.test(s))return 'ppb';if(/ppm|(?:μ|µ|u)g\s*\/\s*g|mg\s*\/\s*kg/.test(s))return 'ppm';if(/wt\s*%|%|porcentagem/.test(s))return 'percent';return '';}
function flag(v){return /^(1|sim|yes|true|verdadeiro|x)$/i.test(text(v));}
function parseSource(src){
 const {rows,cfg,role,sheet,name,uid}=src, m=cfg.map;
 if(!cfg.enabled)return [];
 let records;
 if(role==='upb'){
  records=I.parseSheet({file:name,name:sheet,data:rows,hi:cfg.hi,map:m,err:cfg.err||'pct1',ageErr:cfg.ageErr||1},{stage:cfg.stage,infer:true,excludeReferences:true,respectComments:true}).records;
 }else{
  records=E.parse(rows,{header:cfg.hi,map:m,unit:cfg.unit,decimal:cfg.decimal}).records;
  // Preserve concentrations in mixed-unit worksheets: a recognized unit on an individual
  // column takes precedence over the setting for unlabeled columns, including error/LOD.
  for(const r of records){const row=rows[r.row-1]||[],h=rows[cfg.hi]||[];for(const el of E.ELEMENTS){
   if(!(m[el]>=0))continue;
   const unit=unitOf(h[m[el]])||cfg.unit;
   for(const [suffix,bag] of [['','values'],[':lod','lod'],[':err','errors']]){
    const col=m[el+suffix];if(!(col>=0))continue;
    const u=unitOf(h[col])||unit,k=({ppm:1,ppb:.001,percent:10000})[u];
    const v=E.number(row[col],cfg.decimal);r[bag][el]=k!==undefined&&v.value!==null?v.value*k:null;
    r.states[el+suffix]=k===undefined?(u==='cps'?'CPS: calibre para concentração':'Unidade não confirmada'):v.state;
   }
  }}
 }
 return records.map(r=>{
  const line=role==='upb'?r.line:r.row, cells=rows[line-1]||[], id=text(cells[m.id]);
  const explicit=text(cells[m.sample]), base=r.sample==='Sem grupo'?'':text(r.sample);
  let sample=explicit||base;
  if(!explicit&&((sample===sheet&&blankSample(sheet))||!sample))sample=sheet&&!blankSample(sheet)?sheet:'';
  // A identidade integrada conserva o prefixo literal do poço. O importador
  // geocronológico pode abreviar esse prefixo quando infere o grupo.
  const namedWell=text(sample).match(/^(.+?)[_\s/-]+\d+(?:[.,]\d+)?\s*m?$/i)?.[1];
  const declared=text(cells[m.well]),whole=fold(namedWell),short=fold(declared).replace(/^(?:poco|well)(?=\d)/,'');
  const compatible=whole&&short&&(whole===short||whole.replace(/^\d+(?=[a-z])/,'')===short||(/^\d+$/.test(short)&&whole.match(/[a-z](\d+)$/)?.[1]===short));
  const well=(compatible?namedWell:declared)||(role==='upb'&&namedWell&&/[a-z]/i.test(namedWell)?namedWell:'')||(role==='upb'&&r.well!=='Sem grupo'&&r.well!=='Padrões'?text(r.well):'');
  const depthCell=text(cells[m.depth]);
  if(!explicit&&role!=='upb'&&(!sample||sample===sheet)){
   const prefix=id.match(/^(\d+(?:[.,]\d+)?)[ _-]+\d+(?:\.fin\d*)?$/i);
   if(depthCell||prefix)sample=depthCell||prefix[1];
  }
  const defaultSample=sample&&well&&!fold(sample).includes(fold(well))?well+' / '+sample:sample;
  const std=r.isReference||r.standard||E.standard(cells[m.standard]||id)||I.referenceName(id,cells[m.comments]);
  const isExcluded=r.excluded||flag(cells[m.excluded])||I.excludedComment(cells[m.comments]);
  const groupId=JSON.stringify([uid,well,sample]); const rec={r,role,line,id,spot:text(cells[m.spot]),domain:text(cells[m.domain]),
   file:name,sheet,groupId,sample,defaultSample,well,depthCell,uid:JSON.stringify([uid,line]),src:uid,rawUnit:cfg.unit,sourceMap:m,
   excluded:std?'Padrão':r.nonZircon||flag(cells[m.nonZircon])?'Não zircão':isExcluded?'Não usar':''};
  if(role==='upb'){rec.thU=S.num(cells[m.thU]);G.deriveAges(r);if(!pos(r.t68)&&pos(r.y)&&!Number.isFinite(r.t68)){r.t68=Math.log1p(r.y)/G.constants.L8;r.e68=pos(r.sy)?r.sy/(G.constants.L8*(1+r.y)):NaN;}rec.hasIsotopic=(m.t68>=0||m.t76>=0||m.x>=0||m.y>=0);}
  return rec;
 });
}
function locationOf(r){
 const m=text(r.sample).match(/^(?:(.*?)[\s_/-]+)?(\d+(?:[.,]\d+)?)\s*m?$/i),num=v=>/^\d+(?:[.,]\d+)?$/.test(text(v))?Number(text(v).replace(',','.')):null;
 const d=num(r.depthCell),suffix=m?num(m[2]):null,w=text(r.well),prefix=text(m?.[1]);
 if((d!==null&&suffix!==null&&d!==suffix)||(w&&prefix&&fold(w)!==fold(prefix)))return {well:w,depth:null};
 return {well:w||prefix,depth:d??suffix};
}
function depthPlan(rows){
 const groups=new Map();for(const r of rows)if(!r.excluded){const k=r.groupId,l=locationOf(r);if(!groups.has(k))groups.set(k,{r,...l});else{const g=groups.get(k);if(l.depth!==g.depth||l.well!==g.well)g.depth=null;}}
 const byDepth=new Map(),result=new Map();
 for(const g of groups.values())if(g.r.role==='upb'&&g.depth!==null&&g.well){if(!byDepth.has(g.depth))byDepth.set(g.depth,[]);byDepth.get(g.depth).push(g);}
 for(const g of groups.values())if(g.r.role!=='upb'&&g.depth!==null){const candidates=[...new Set((byDepth.get(g.depth)||[]).filter(t=>!g.well||fold(t.well)===fold(g.well)).map(t=>t.r.defaultSample))];result.set(g.r.groupId,candidates);}
 return result;
}
function canonical(rec,aliases){return Object.hasOwn(aliases,rec.groupId)?text(aliases[rec.groupId]):rec.defaultSample;}
function spotKey(rec,mode){
 if(rec.spot)return rec.spot;
 if(mode!=='suffix'||!rec.id)return rec.id;
 const id=rec.id.replace(/\.fin\d*$/i,'').trim();
 if(/^\d+$/.test(id))return id;
 const m=id.match(/^(.+?)[ _-]+(\d+)$/);
 // Only strip the recognized sample prefix. Never collapse core/rim labels or leading zeros.
 return m&&text(m[1])===rec.sample?m[2]:rec.id;
}
function assemble(upb,traces,aliases={},manual={},mode='exact'){
 const all=[...upb,...traces],byId=new Map(all.map(r=>[r.uid,r])),seen=new Set(),out=[];
 const key=r=>{const s=canonical(r,aliases),id=spotKey(r,mode);return s&&id?JSON.stringify([s,id,r.domain]):'';};
 const add=(u,t,status,detail)=>{if(u)seen.add(u.uid);if(t)seen.add(t.uid);out.push({u,t,sample:canonical(u||t,aliases),status,detail});};
 for(const r of all)if(r.excluded)add(r.role==='upb'?r:null,r.role==='upb'?null:r,'Excluída',r.excluded);
 const held=new Set();for(const [uId,v] of Object.entries(manual)){const u=byId.get(uId),t=byId.get(v.target);if(!u||!t||u.role!=='upb'||t.role==='upb'||u.excluded||t.excluded)continue;
  if(!canonical(u,aliases)||canonical(u,aliases)!==canonical(t,aliases)||!text(v.note))continue;
  if(held.has(t.uid))continue;held.add(t.uid);add(u,t,'Manual',v.note);
 }
 const groups=new Map();for(const r of all){if(seen.has(r.uid))continue;
  const k=key(r);if(!k){add(r.role==='upb'?r:null,r.role==='upb'?null:r,'Sem chave',!canonical(r,aliases)?'Defina a amostra integrada.':'Identificador da análise ausente.');continue;}
  if(!groups.has(k))groups.set(k,[[],[]]);groups.get(k)[r.role==='upb'?0:1].push(r);
 }
 for(const [u,t] of groups.values()){
  if(u.length===1&&t.length===1){add(u[0],t[0],'Pareada','Amostra + chave do ponto + domínio (quando informado)');continue;}
  const ambiguous=u.length>1||t.length>1;
  for(const r of u)add(r,null,ambiguous?'Ambígua':'Só U–Pb',ambiguous?'Chave repetida; conferir arquivo, aba, linha e domínio.':'Sem análise de ETR correspondente.');
  for(const r of t)add(null,r,ambiguous?'Ambígua':'Só ETR',ambiguous?'Chave repetida; conferir arquivo, aba, linha e domínio.':'Sem análise U–Pb correspondente.');
 }
 return out;
}
function age(rec,opt=settings){
 const r=rec.r;const m=opt.ageMode==='auto'?(rec.hasIsotopic?'hybrid':'best'):opt.ageMode;
 const a=S.age(r,m,opt.cutoff,opt.cutRef);
 const method=opt.method==='auto'?(['C','D'].includes(r.sheetStatus)?'sheet':Number.isFinite(r.dc)?'imported':'c'):opt.method;
 const cl=G.classify(r,method,opt.lo,opt.hi);
 const status=cl.status,eligible=!rec.excluded&&pos(a.value)&&(opt.quality==='all'||opt.quality===status);
 return {value:pos(a.value)?a.value:null,err:pos(a.error)?a.error:null,system:a.key||'',method,status,eligible,
  reason:rec.excluded||(!pos(a.value)?'Idade indisponível para o sistema selecionado':!eligible?'Fora do filtro de concordância':'')};
}
function chemistry(rec,opt=settings){
 const r=rec.r,d=E.calculate(r,opt).values,cs=E.elementStep(r,'Ce',opt),th=E.elementStep(r,'Th',opt),u=E.elementStep(r,'U',opt);
 return {Ce:cs.ok?cs.ppm:null,thU:d['Th/U'],ceAn:d['Ce/Ce*'],euAn:d['Eu/Eu*'],CeN:cs.normalized,
  issues:{Ce:cs.ok?'':cs.reason,thU:[th,u].filter(q=>!q.ok).map(q=>q.element+': '+q.reason).join('; '),
   ceAn:E.anomalySteps(r,'Ce',opt).reason,euAn:E.anomalySteps(r,'Eu',opt).reason}};
}
function depth(p,unit,rho,sp,srho){
 const f=({GPa:1e9,kbar:1e8,MPa:1e6})[unit],g=9.80665;
 if(!f||!pos(p)||!pos(rho))return null;
 if((sp!=null&&!(Number.isFinite(sp)&&sp>=0))||(srho!=null&&!(Number.isFinite(srho)&&srho>=0)))return null;
 const km=p*f/(rho*g*1000);
 return {km,sigmaKm:sp!=null&&srho!=null?km*Math.hypot(sp/p,srho/rho):null,g};
}
const api={locationOf,depthPlan,roles,settings,guess,config,parseSource,canonical,spotKey,assemble,age,chemistry,depth,unitOf,mapping,text};
if(node)module.exports=api;else root.ZirconLink=api;
})(typeof globalThis!=='undefined'?globalThis:this);

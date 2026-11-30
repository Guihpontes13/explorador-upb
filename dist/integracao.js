/* SPDX-License-Identifier: GPL-3.0-or-later */
(function(){
'use strict';
const Z=ZirconLink,E=ETR,$=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f=(v,n=7)=>typeof v==='number'?(Number.isFinite(v)?v.toLocaleString('pt-BR',{maximumSignificantDigits:n}):'—'):v??'—';
const unique=a=>[...new Set(a)],sort=a=>a.sort((x,y)=>x.localeCompare(y,'pt-BR',{numeric:true})),positive=v=>Number.isFinite(v)&&v>0;
const labels={thU:'Th/U · ETR (adimensional)',Ce:'Ce medido (ppm)',thUupb:'Th/U · U–Pb (adimensional)',ceAn:'Ce/Ce* (adimensional)',euAn:'Eu/Eu* (adimensional)',CeN:'Ce normalizado ao C1 (adimensional)'};
const qualityLabel={C:'Concordante',D:'Discordante',U:'Não avaliada',E:'Excluída',N:'Não zircão'};
const palette=['#21765c','#ba6547','#4d71a3','#967354','#825d91','#438e95','#ad8443'];
let picked=null;
let overrides=Object.create(null),suggestions=new Map();
let sheets=[],aliases=Object.create(null),manual={original:Object.create(null),processed:Object.create(null)},pressures=Object.create(null);
let synthetic=false,pane='cross',cfg={...Z.settings},all=[],active=[],pairs=[],view=[],U=[],T=[],edit=null,depthUid='',serial=0,ingest=Promise.resolve();
const note=t=>{$('feedback').textContent=t;};
const loc=r=>r.file+' / '+r.sheet+' · L'+r.line;
const sourceLabel=r=>(Z.canonical(r,aliases)||'Sem amostra')+' · '+(r.id||'Sem ID')+(r.domain?' / '+r.domain:'')+' · '+loc(r);
function options(el,data,empty=null){
 const old=el.value;el.innerHTML=(empty===null?'':'<option value="">'+esc(empty)+'</option>')+data.map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');
 if([...el.options].some(o=>o.value===old))el.value=old;
}
function table(data,cols,limit=160){if(!data.length)return '<p class="z-status">Nenhum registro nesta seleção.</p>';return (data.length>limit?'<p class="z-status">Prévia de '+limit+' de '+data.length+' linhas; o CSV contém toda a seleção.</p>':'')+'<table><thead><tr>'+cols.map(c=>'<th>'+esc(c[1])+'</th>').join('')+'</tr></thead><tbody>'+data.slice(0,limit).map(r=>'<tr>'+cols.map(c=>'<td>'+esc(f(r[c[0]]))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
function save(data,name,type){const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);}
function csvCell(v){if(v==null||typeof v==='number'&&!Number.isFinite(v))return '""';let s=String(v);if(typeof v==='string'&&/^\s*[=+@-]/.test(v))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(rows,name){if(!rows.length)return note('Nenhum registro para exportar nesta seleção.');const keys=unique(rows.flatMap(Object.keys));save('\ufeff'+[keys.map(csvCell).join(';'),...rows.map(r=>keys.map(k=>csvCell(r[k])).join(';'))].join('\r\n'),name,'text/csv;charset=utf-8');}
function matrix(ws){
 if(!ws||!ws['!ref'])return [];
 const range=XLSX.utils.decode_range(ws['!ref']);range.s={r:0,c:0};
 if((range.e.r+1)*(range.e.c+1)>5000000)throw Error('Aba com mais de 5 milhões de células na área usada. Exporte as colunas analíticas para uma cópia.');
 const rows=XLSX.utils.sheet_to_json(ws,{header:1,range,raw:true,defval:'',blankrows:true});
 for(const [addr,c] of Object.entries(ws)){if(addr[0]==='!'||!c)continue;if(c.t==='e'||c.f&&(c.v==null||c.v==='')){const {r,c:col}=XLSX.utils.decode_cell(addr);rows[r]??=[];rows[r][col]=c.t==='e'?(c.w||'#ERRO'):'#FÓRMULA SEM CACHE';}else if(c.t==='n'&&/^0\d+$/.test(c.w)&&Number(c.w)===c.v){const p=XLSX.utils.decode_cell(addr);rows[p.r][p.c]=c.w;}}
 return rows;
}
function readBook(bytes,name){
 if(/\.(csv|tsv|txt)$/i.test(name)){let data;try{data=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{data=new TextDecoder('windows-1252').decode(bytes);}return XLSX.read(data.replace(/^\ufeff/,''),{type:'string',raw:true,cellFormula:false});}
 return XLSX.read(new Uint8Array(bytes),{type:'array',raw:true,cellFormula:true,sheetStubs:true});
}
async function fileKey(bytes){
 if(globalThis.crypto?.subtle){const b=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
 return 'arquivo-local-'+(++serial);
}
function makeSheet(role,fileKey,name,sheet,rows,demo=false){
 const cfg=Z.guess(rows,role,sheet);
 // Summary sheets in a workbook may repeat a subset of the complete analyses.
 if(/^(adicionais|comparacao|resumo|summary|metadados|metadata|drs settings|reference material values|controle|padr[oõ]es|checklist)$/i.test(sheet))cfg.enabled=false;
 const src={uid:JSON.stringify([role,fileKey,sheet]),fileKey,role,name,sheet,rows,cfg,demo};
 src.records=Z.parseSource(src);return src;
}
function resetData(){picked=null;overrides=Object.create(null);sheets=[];aliases=Object.create(null);manual={original:Object.create(null),processed:Object.create(null)};pressures=Object.create(null);synthetic=false;depthUid='';$('sample').value='';$('spotSearch').value='';}
async function addInput(files,role){
 const initialDemo=synthetic,hadUP=!synthetic&&all.some(r=>r.role==='upb'),hadTrace=!synthetic&&all.some(r=>r.role!=='upb');const outcome=[];let loaded=0;
 for(const file of files){try{
  if(file.size>30*1024*1024)throw Error('máximo de 30 MB por arquivo');
  const bytes=await file.arrayBuffer(),key=await fileKey(bytes);
  if(sheets.some(s=>s.fileKey===key&&s.role===role)){outcome.push(file.name+': já adicionado neste conjunto');continue;}
  const wb=readBook(bytes,file.name),batch=[];
  for(const sn of wb.SheetNames){const rows=matrix(wb.Sheets[sn]);if(rows.some(r=>r.some(x=>x!==''&&x!=null)))batch.push(makeSheet(role,key,file.name,sn,rows));}
  if(!batch.length)throw Error('arquivo sem linhas de dados');
  if(synthetic)resetData();sheets.push(...batch);loaded+=batch.length;
  outcome.push(file.name+': '+batch.length+' aba(s), '+batch.reduce((n,s)=>n+s.records.length,0)+' análise(s) lida(s)');
 }catch(err){outcome.push(file.name+': '+err.message);}}
 if(loaded&&role!=='upb'&&!sheets.some(s=>s.role===$('useTrace').value&&s.cfg.enabled))$('useTrace').value=role;
 recompute();
 if(loaded&&(initialDemo||!hadUP||!hadTrace)){const hasU=all.some(r=>r.role==='upb'),hasT=all.some(r=>r.role!=='upb');if(hasT&&!hasU)tabs('calc');else if(hasU&&hasT)tabs('cross');}
 note(outcome.join(' · ')+(loaded?'. Confira as abas e unidades reconhecidas.':''));
}
function enqueue(files,role){$('demo').disabled=true;note('Lendo planilhas no navegador…');ingest=ingest.then(()=>addInput(files,role)).catch(e=>note(e.message)).finally(()=>{$('demo').disabled=false;});}
for(const role of Object.keys(Z.roles))$('file-'+role).onchange=e=>{const files=Array.from(e.target.files);e.target.value='';if(files.length)enqueue(files,role);};
$('pasteApply').onclick=()=>{const txt=$('pasteText').value.trim();if(!txt)return note('Cole ao menos o cabeçalho e uma linha.');let name=$('pasteName').value.trim()||'Tabela-'+(sheets.length+1);if(!/\.(csv|tsv|txt)$/i.test(name))name+='.csv';enqueue([new File([txt],name,{type:'text/plain'})],$('pasteRole').value);};
function drawSources(){
 $('sourceCount').textContent='('+sheets.length+' abas)';
 $('sources').innerHTML=sheets.map((s,i)=>'<div class="z-file"><label><input type="checkbox" data-enable="'+i+'" '+(s.cfg.enabled?'checked':'')+'> Incluir</label><span><b>'+esc(s.name)+'</b> / '+esc(s.sheet)+'<small>'+Z.roles[s.role]+' · '+s.records.length+' análises · cabeçalho na linha '+(s.cfg.hi+1)+'</small></span><button data-map="'+i+'">Configurar aba</button><button data-drop="'+i+'">Remover aba</button></div>').join('')||'<p>Adicione arquivos para iniciar.</p>';
}
$('sources').onchange=e=>{if(e.target.dataset.enable===undefined)return;const s=sheets[+e.target.dataset.enable];s.cfg.enabled=e.target.checked;s.records=Z.parseSource(s);recompute();};
$('sources').onclick=e=>{if(e.target.dataset.map!==undefined)openMap(sheets[+e.target.dataset.map]);if(e.target.dataset.drop!==undefined){const [gone]=sheets.splice(+e.target.dataset.drop,1);for(const r of gone.records)delete pressures[r.uid];if(!sheets.length)resetData();recompute();note('Aba removida desta comparação. O arquivo original não foi alterado.');}};
const extraFields=[['spot','Chave do ponto (opcional)'],['domain','Domínio de crescimento (opcional)']];
function openMap(s){edit={s,c:{...s.cfg,map:{...s.cfg.map}}};$('mapName').textContent=Z.roles[s.role]+' · '+s.name+' / '+s.sheet;$('mapHeader').value=s.cfg.hi+1;drawMap();$('mapper').showModal();}
function enumSelect(id,label,vals,v){return '<label>'+label+'<select id="'+id+'">'+vals.map(([k,l])=>'<option value="'+k+'" '+(String(k)===String(v)?'selected':'')+'>'+l+'</option>').join('')+'</select></label>';}
function drawMap(){
 const {s,c}=edit,h=s.rows[c.hi]||[],up=s.role==='upb';
 $('mapUnits').innerHTML='<div class="controls">'+(up?
  enumSelect('stage','Razões de Pb comum',[['unknown','Etapa desconhecida'],['raw','Antes da correção'],['corrected','Após a correção']],c.stage)+enumSelect('ratioUnits','Incerteza das razões',[['pct1','1σ percentual'],['pct2','2σ percentual'],['abs1','1σ absoluta'],['abs2','2σ absoluta']],c.err)+enumSelect('ageUnits','Incerteza das idades em Ma',[[1,'1σ absoluta'],[2,'2σ absoluta']],c.ageErr):
  enumSelect('concUnit','Colunas de concentração sem unidade',[['unknown','Unidade não confirmada'],['ppm','ppm (µg/g)'],['ppb','ppb (ng/g)'],['percent','% de massa']],c.unit)+enumSelect('decimal','Decimal em células de texto',[['auto','Ponto ou vírgula'],['comma','Vírgula; ponto = milhar'],['dot','Ponto']],c.decimal))+'</div>';
 let fields=up?[...I.fields,...extraFields,['thU','Th/U relatado na U–Pb']]:[['id','ID da análise'],['sample','Amostra'],['well','Poço / grupo distinto'],['depth','Profundidade (m)'],['standard','Padrão'],['excluded','Não usar'],['nonZircon','Não zircão'],['comments','Comentários'],...extraFields,...E.ELEMENTS.flatMap(e=>[[e,e+' concentração'],[e+':lod',e+' LOD'],[e+':err',e+' 2SE absoluto']]),...E.DERIVED.map(k=>[k,k+' relatado'])];
 $('mapFields').innerHTML='<table><tr><th>Campo</th><th>Coluna</th></tr>'+fields.map(([k,l])=>'<tr><td>'+esc(l)+'</td><td><select data-field="'+esc(k)+'" aria-label="'+esc(l)+'"><option value="-1">Não mapeada</option>'+h.map((x,i)=>'<option value="'+i+'" '+(c.map[k]===i?'selected':'')+'>'+XLSX.utils.encode_col(i)+' · '+esc(x||'(sem título)')+'</option>').join('')+'</select></td></tr>').join('')+'</table>';
}
$('redetect').onclick=()=>{const h=Number($('mapHeader').value);if(!Number.isInteger(h)||h<1||h>edit.s.rows.length){$('mapName').textContent='Indique uma linha existente.';return;}edit.c=Z.config(edit.s.rows,edit.s.role,h-1,edit.s.sheet);drawMap();};
$('cancelMap').onclick=()=>$('mapper').close();
$('mapForm').onsubmit=e=>{e.preventDefault();const {s,c}=edit;if(+$('mapHeader').value!==c.hi+1){$('mapName').textContent='Use “Redetectar colunas nesta linha” após mudar o cabeçalho.';return;}
 for(const sel of $('mapFields').querySelectorAll('[data-field]'))c.map[sel.dataset.field]=+sel.value;
 if(s.role==='upb'){c.stage=$('stage').value;c.err=$('ratioUnits').value;c.ageErr=+$('ageUnits').value;}else{c.unit=$('concUnit').value;c.decimal=$('decimal').value;}
 c.enabled=true;s.cfg=c;s.records=Z.parseSource(s);
 // A changed mapping can identify a different spot in the same row: invalidate its manual provenance.
 for(const links of Object.values(manual))for(const key of Object.keys(links)){if(JSON.parse(key)[0]===s.uid||JSON.parse(links[key].target)[0]===s.uid)delete links[key];}
 for(const key of Object.keys(pressures)){if(JSON.parse(key)[0]===s.uid)delete pressures[key];}
 depthUid='';$('mapper').close();recompute();note('Aba remapeada. Vínculos manuais e pressões desta aba precisam ser reconferidos.');};
function readCfg(){const n=id=>$(id).value.trim()===''?NaN:Number($(id).value);
 const cutoff=n('cutoff'),lo=n('lo'),hi=n('hi');if(!Number.isFinite(cutoff)||cutoff<0||!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi){note('Informe corte ≥ 0 e limites de dc ordenados. Os resultados mantêm os últimos parâmetros válidos.');return false;}
 cfg={...Z.settings,cutoff,lo,hi,ageMode:$('ageMode').value,cutRef:$('cutRef').value,quality:$('quality').value,method:$('method').value,matching:$('matching').value,anomaly:$('anomaly').value,requireLOD:$('requireLOD').checked};return true;}
function pickLists(){
 const groups=new Map();for(const r of all){let g=groups.get(r.groupId);if(!g){g={r,n:0};groups.set(r.groupId,g);}g.n++;}
 for(const [id,isU] of [['pickU',true],['pickT',false]]){
 const list=[...groups.values()].filter(g=>(g.r.role==='upb')===isU).map(({r,n})=>[r.groupId,(r.sample||'Sem nome')+' · '+(isU?'U–Pb':Z.roles[r.role])+' · '+r.file+' / '+r.sheet+' · n='+n]);list.sort((a,b)=>a[1].localeCompare(b[1],'pt-BR',{numeric:true}));
 options($(id),list,list.length?'Selecione uma amostra':'Nenhuma amostra lida — confira o arquivo e a aba');}
 if(picked&&(!groups.has(picked.u)||!groups.has(picked.t)))picked=null;
 return groups;
}
$('comparePicked').onclick=()=>{const u=$('pickU').value,t=$('pickT').value,r=all.find(r=>r.groupId===t);if(!u||!r)return;$('useTrace').value=r.role;picked={u,t};$('spotSearch').value='';recompute();};
$('releasePicked').onclick=()=>{picked=null;recompute();};
function updatePickButton(){$('comparePicked').disabled=!$('pickU').value||!$('pickT').value;}
$('pickU').onchange=$('pickT').onchange=updatePickButton;
function recompute(){if(!readCfg())return;all=sheets.flatMap(s=>s.records);const traceRole=$('useTrace').value;
 const pickGroups=pickLists();updatePickButton();active=all.filter(r=>(r.role==='upb'||r.role===traceRole)&&(!picked||r.groupId===picked.u||r.groupId===picked.t));suggestions=Z.depthPlan(all);aliases=Object.create(null);
 const useDepth=$('depthMatch').checked;
 if(useDepth)for(const [k,names] of suggestions)if(names.length===1)aliases[k]=names[0];
 Object.assign(aliases,overrides);
 if(picked){const name=pickGroups.get(picked.u).r.defaultSample||'Amostra escolhida';aliases[picked.u]=aliases[picked.t]=name;}
 if(useDepth||picked)cfg.matching='suffix';
 for(const id of ['wellFilter','sample','depthMatch','useTrace','matching'])$(id).disabled=!!picked;
 $('releasePicked').hidden=!picked;
 if(picked){$('wellFilter').value='';$('sample').value='';}
 const namesAt=new Map();for(const r of all.filter(x=>x.role==='upb'&&!x.excluded)){const w=Z.locationOf(r).well;if(w)namesAt.set(r.defaultSample,w);}
 const wellOf=r=>namesAt.get(Z.canonical(r,aliases))||Z.locationOf(r).well||'Sem poço identificado';
 options($('wellFilter'),sort(unique(active.map(wellOf))).map(w=>[w,w]),'Todos os poços');
 const scope=active.filter(r=>!$('wellFilter').value||wellOf(r)===$('wellFilter').value);
 const samples=sort(unique(scope.map(r=>Z.canonical(r,aliases)).filter(Boolean)));
 const previous=$('sample').value;
 const renamed=unique(scope.filter(r=>r.defaultSample===previous).map(r=>Z.canonical(r,aliases)));
 options($('sample'),samples.map(s=>[s,s]),'Todas as amostras');
 if(previous&&!samples.includes(previous)&&renamed.length===1&&samples.includes(renamed[0]))$('sample').value=renamed[0];
 const f=$('sample').value;const selected=!f?scope:scope.filter(r=>Z.canonical(r,aliases)===f);
 const groupsETR=new Map(active.filter(r=>r.role===traceRole&&!r.excluded).map(r=>[r.groupId,r]));
 const plans=[...groupsETR.keys()].map(k=>suggestions.get(k)||[]);
 const noU=!active.some(r=>r.role==='upb'&&!r.excluded);
 $('depthInfo').textContent=useDepth?(noU?'Nenhuma análise U–Pb disponível para o vínculo. Importe a planilha em Idades U–Pb e confira as abas e as colunas de idade.':'Grupos ETR por profundidade: '+plans.filter(v=>v.length===1).length+' com candidata única; '+plans.filter(v=>v.length>1).length+' ambíguos; '+plans.filter(v=>!v.length).length+' sem candidata. Confira as equivalências em Amostras e vínculos.'):'Ative para comparar um nome completo com uma profundidade abreviada. Os IDs originais são preservados.';
 U=selected.filter(r=>r.role==='upb');T=selected.filter(r=>r.role!== 'upb');
 const fullPairs=Z.assemble(U,T,aliases,manual[traceRole],cfg.matching),query=$('spotSearch').value.trim().toLocaleLowerCase('pt-BR');
 pairs=!query?fullPairs:fullPairs.filter(p=>[p.u,p.t].some(r=>r&&[r.id,r.spot].some(k=>k&&k.toLocaleLowerCase('pt-BR').includes(query))));
 if(query){const found=new Set(pairs.flatMap(p=>[p.u?.uid,p.t?.uid]));U=U.filter(r=>found.has(r.uid));T=T.filter(r=>found.has(r.uid));}
 view=pairs.map(p=>({...p,age:p.u?Z.age(p.u,cfg):null,chem:p.t&&!p.t.excluded?Z.chemistry(p.t,cfg):null}));
 $('dataBadge').textContent=synthetic?'EXEMPLO SINTÉTICO':sheets.length?'DADOS IMPORTADOS':'SEM ARQUIVOS';
 const activeFiles=unique(sheets.filter(s=>s.cfg.enabled).map(s=>s.fileKey)).length,p=view.filter(x=>x.u&&x.t).length;
 $('pickedStatus').textContent=picked?'Comparação manual: '+(pickGroups.get(picked.u).r.sample||'U–Pb')+' ↔ '+(pickGroups.get(picked.t).r.sample||'ETR')+'. '+p+' par(es) de pontos na seleção.'+(p?'':' As amostras estão selecionadas. Se os IDs dos pontos diferem, use Amostras e vínculos → vínculo manual entre pontos.'):'A seleção manual independe do poço e da profundidade.';
 $('depthInfo').hidden=!!picked;
 $('stats').innerHTML=[['Arquivos ativos',activeFiles],['Análises U–Pb',U.length],['Análises ETR',T.length],['Pares únicos',p],['Registros sem par¹',pairs.filter(x=>!(x.u&&x.t)&&x.status!=='Excluída').length]].map(([l,n])=>'<div class="stat"><b>'+n+'</b><span>'+l+'</span></div>').join('');
 drawSources();refreshPane();
}
const selectedTraces=()=>T.filter(r=>!r.excluded);
function tabs(id){pane=id;document.querySelectorAll('[data-pane]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.pane===id)));document.querySelectorAll('[role=tabpanel]').forEach(s=>s.hidden=s.id!==id);refreshPane();}
function refreshPane(){if(pane==='cross')drawCross();else if(pane==='spiderPane')drawSpider();else if(pane==='calc')drawCalc();else if(pane==='match')drawMatch();else if(pane==='pressure')drawPressure();}
document.querySelectorAll('[data-pane]').forEach(b=>b.onclick=()=>tabs(b.dataset.pane));
for(const id of ['wellFilter','depthMatch','sample','quality','useTrace','matching','ageMode','cutoff','cutRef','method','lo','hi','anomaly','requireLOD'])$(id).onchange=recompute;
$('spotSearch').oninput=recompute;
for(const id of ['metric','ageBars','scale'])$(id).onchange=drawCross;
function plot(id,traces,layout,empty){const gd=$(id);gd.dataset.empty=String(!traces.length);const prefix=synthetic?'Exemplo sintético':'Dados importados';
 Plotly.react(gd,traces,{font:{family:'system-ui',color:'#21473c',size:13},paper_bgcolor:'#fff',plot_bgcolor:'#fbfcfa',margin:{l:78,r:24,t:52,b:76},showlegend:true,legend:{orientation:'h',y:-.22},hovermode:'closest',annotations:traces.length?[]:[{text:esc(empty),xref:'paper',yref:'paper',x:.5,y:.55,showarrow:false,font:{color:'#506b5d',size:14}}],...layout},{responsive:true,displaylogo:false,toImageButtonOptions:{format:'svg',filename:'geoquimica-zircao'}}).catch(e=>note('Gráfico indisponível: '+e.message));
 for(const b of document.querySelectorAll('[data-export="'+id+'"]'))b.disabled=!traces.length;gd.setAttribute('aria-label',prefix+' · '+(layout.title?.text||id));
}
function drawCrossDual(){
 const valid=view.filter(v=>v.u&&v.t&&v.age?.eligible),groups=sort(unique(valid.map(v=>v.sample))),tr=[],ns={thU:0,Ce:0},used=new Set();
 for(const [idx,k] of ['thU','Ce'].entries())for(const [i,g] of groups.entries()){
  const pts=valid.filter(v=>v.sample===g&&positive(v.chem?.[k]));if(!pts.length)continue;ns[k]+=pts.length;
  const axes=idx?'2':'';
  tr.push({type:'scatter',mode:'markers',xaxis:'x'+axes,yaxis:'y'+axes,name:esc(g),legendgroup:'s'+i,showlegend:!used.has(g),x:pts.map(v=>v.age.value),y:pts.map(v=>v.chem[k]),marker:{size:8,color:palette[i%palette.length],symbol:pts.map(v=>({C:'circle',D:'x',U:'diamond-open'})[v.age.status]||'circle')},
   error_x:{type:'data',array:pts.map(v=>v.age.err??0),visible:$('ageBars').checked&&pts.some(v=>v.age.err!==null),thickness:1},customdata:pts.map(v=>[esc(v.u.id),esc(v.t.id),esc(v.age.system),esc(qualityLabel[v.age.status]),esc(loc(v.u)),esc(loc(v.t))]),hovertemplate:'%{customdata[0]} ↔ %{customdata[1]}<br>Idade (%{customdata[2]}): %{x:.6g} Ma<br>'+labels[k]+': %{y:.6g}<br>%{customdata[3]}<br>%{customdata[4]}<br>%{customdata[5]}<extra></extra>'});
  used.add(g);
 }
 const narrow=window.innerWidth<730,ax={title:{text:'Idade U–Pb (Ma)'},rangemode:'tozero'},type=$('scale').value;
 $('ageChart').style.height=narrow?'675px':'460px';
 plot('ageChart',tr,{title:{text:'Idade × Th/U e idade × Ce'+(synthetic?' · exemplo sintético':''),subtitle:{text:esc(Z.roles[$('useTrace').value])+' · Th/U: n = '+ns.thU+' · Ce: n = '+ns.Ce}},
  xaxis:{...ax,anchor:'y',domain:narrow?[0,1]:[0,.44]},xaxis2:{...ax,matches:'x',anchor:'y2',domain:narrow?[0,1]:[.57,1]},yaxis:{type,domain:narrow?[.6,1]:[0,1],anchor:'x',title:{text:'Th/U (adimensional)'}},yaxis2:{type,anchor:'x2',domain:narrow?[0,.41]:[0,1],title:{text:'Ce medido (ppm)'}}},valid.length?'Há idades pareadas, mas nenhum valor de Th/U ou Ce passou pelos critérios geoquímicos.':'Nenhum par com idade elegível. Confira amostras, IDs e filtro U–Pb.');
 $('plotInfo').textContent='Th/U: '+ns.thU+' pontos; Ce (ppm): '+ns.Ce+' pontos. Mesmos critérios de idade e vínculo, com um eixo de idade comum. Cada gráfico usa apenas os valores válidos da sua variável. Círculo: concordante; ×: discordante; losango aberto: não avaliada. ¹Sem par = contagem por registro.';
 const noLOD=(v,els)=>els.some(e=>!Number.isFinite(v.t.r.lod[e]));
 const missingTh=valid.filter(v=>positive(v.chem?.thU)&&noLOD(v,['Th','U'])).length,missingCe=valid.filter(v=>positive(v.chem?.Ce)&&noLOD(v,['Ce'])).length;
 $('plotInfo').textContent+=' Pares com idade elegível: '+valid.length+'. Pontos exibidos sem LOD informado: Th/U '+missingTh+'; Ce '+missingCe+'.';
 $('pointsTable').innerHTML=table(valid.filter(v=>positive(v.chem.thU)||positive(v.chem.Ce)).map(v=>({s:v.sample,u:v.u.id,t:v.t.id,a:v.age.value,e:v.age.err,k:v.age.system,th:v.chem.thU,ce:v.chem.Ce,q:qualityLabel[v.age.status]})),[['s','Amostra'],['u','Ponto U–Pb'],['t','Ponto ETR'],['a','Idade (Ma)'],['e','±1σ (Ma)'],['k','Sistema'],['th','Th/U'],['ce','Ce (ppm)'],['q','Concordância']]);
}

function drawCross(){
 if($('metric').value==='dual'){drawCrossDual();return;} $('ageChart').style.height='';
 const k=$('metric').value,standalone=k==='thUupb',points=view.filter(v=>v.age?.eligible&&(standalone?positive(v.u?.thU):v.u&&v.t&&positive(v.chem?.[k])));
 const groups=sort(unique(points.map(p=>p.sample||'Sem amostra'))),statuses={C:'circle',D:'x',U:'diamond-open'};
 const traces=groups.map((g,i)=>{const vs=points.filter(v=>(v.sample||'Sem amostra')===g);return {name:esc(g),type:'scatter',mode:'markers',x:vs.map(v=>v.age.value),y:vs.map(v=>standalone?v.u.thU:v.chem[k]),customdata:vs.map(v=>[esc(v.u.id),esc(v.t?.id||'—'),esc(qualityLabel[v.age.status]),esc(loc(v.u)),esc(v.t?loc(v.t):'—'),esc(v.age.system)]),marker:{color:palette[i%palette.length],size:9,symbol:vs.map(v=>statuses[v.age.status]||'circle')},error_x:{type:'data',array:vs.map(v=>v.age.err??0),visible:$('ageBars').checked&&vs.some(v=>v.age.err!=null),thickness:1},hovertemplate:'U–Pb: %{customdata[0]} · ETR: %{customdata[1]}<br>%{x:.6g} Ma (%{customdata[5]}) · %{y:.6g}<br>%{customdata[2]}<br>%{customdata[3]}<br>%{customdata[4]}<extra></extra>'};});
 plot('ageChart',traces,{title:{text:'Idade × '+labels[k]+(synthetic?' · exemplo sintético':'')},xaxis:{title:{text:'Idade U–Pb (Ma)'},rangemode:'tozero'},yaxis:{title:{text:labels[k]},type:$('scale').value}},standalone?'Nenhuma idade com Th/U U–Pb válido nesta seleção.':'Sem pares válidos. Confira os vínculos ou o filtro de concordância.');
 const potential=standalone?view.filter(v=>v.u&&!v.u.excluded).length:view.filter(v=>v.u&&v.t).length;
 $('plotInfo').textContent=points.length+' de '+potential+(standalone?' análises U–Pb elegíveis':' pares de análises')+' com idade e '+labels[k]+' exibidos. '+(standalone?'Esta razão vem diretamente da planilha U–Pb.':'Círculo: concordante; ×: discordante; losango aberto: não avaliada. ')+'¹Contagem por registro, incluindo ambiguidades; consulte Amostras e vínculos.';
 $('pointsTable').innerHTML=table(points.map(v=>({s:v.sample,id:v.u.id,t:v.t?.id,age:v.age.value,sys:v.age.system,err:v.age.err,result:standalone?v.u.thU:v.chem[k],qc:qualityLabel[v.age.status]})),[['s','Amostra'],['id','Ponto U–Pb'],['t','Ponto ETR'],['age','Idade (Ma)'],['sys','Sistema'],['err','±1σ (Ma)'],['result',labels[k]],['qc','Concordância']]);}
function selectSpots(el,rows){options(el,rows.map(r=>[r.uid,sourceLabel(r)]),rows.length?null:'Sem análises');}
function drawSpider(){const rs=selectedTraces(),tr=[];
 for(const r of rs){const c=E.calculate(r.r,cfg).values,y=E.REE.map(e=>positive(c[e+'_N'])?c[e+'_N']:null);if(!y.some(positive))continue;
 tr.push({type:'scatter',mode:'lines+markers',connectgaps:false,name:esc(Z.canonical(r,aliases)+' · '+r.id),x:E.REE,y,hovertemplate:'%{x}: %{y:.5g} × C1<extra>%{fullData.name}</extra>'});}
 plot('spiderChart',tr,{title:{text:'ETR / condrito C1 · '+Z.roles[$('useTrace').value]},xaxis:{type:'category',categoryorder:'array',categoryarray:E.REE},yaxis:{type:'log',title:{text:'Concentração / C1'}},showlegend:tr.length<=20},'Nenhum ETR positivo e utilizável para a seleção.');
 $('spiderCount').textContent=tr.length+' de '+rs.length+' análises ETR representadas.';}
function drawCalc(){const rs=selectedTraces(),traces=[];for(const [e,color] of [['Ce','#19795f'],['Eu','#b45e44']]){
 const vs=rs.map((r,i)=>({r,index:i+1,q:E.anomalySteps(r.r,e,cfg)})).filter(x=>positive(x.q.value));if(!vs.length)continue;
 traces.push({name:e+'/'+e+'*',type:'scatter',mode:'markers',x:vs.map(x=>x.index),y:vs.map(x=>x.q.value),customdata:vs.map(x=>[esc(sourceLabel(x.r)),x.r.uid]),marker:{size:8,color,symbol:e==='Eu'?'diamond-open':'circle'},hovertemplate:'%{customdata[0]}<br>'+e+'/'+e+'* = %{y:.6g}<extra></extra>'});}
 plot('anomalyChart',traces,{title:{text:'Anomalias recalculadas · '+Z.roles[$('useTrace').value]+(synthetic?' · teste sintético':'')},xaxis:{title:{text:'Análise (índice na seleção; veja o ID no ponto)'}},yaxis:{type:'log',title:{text:'Anomalia / C1 (adimensional)'}},shapes:[{type:'line',xref:'paper',x0:0,x1:1,y0:1,y1:1,line:{dash:'dot',color:'#70877c'}}]},'Nenhuma anomalia calculável. Confira os seis elementos e suas unidades.');
 selectSpots($('inspectSpot'),rs);drawSteps();const summary=rs.map(r=>{const q=Z.chemistry(r,cfg);return{s:Z.canonical(r,aliases),id:r.id,ce:q.ceAn,eu:q.euAn,l:loc(r)};});$('anomalyList').innerHTML=table(summary,[['s','Amostra'],['id','Análise'],['ce','Ce/Ce*'],['eu','Eu/Eu*'],['l','Origem']]);
 const gd=$('anomalyChart');if(typeof gd.on==='function'&&!gd.dataset.bound){gd.dataset.bound='1';gd.on('plotly_click',ev=>{const uid=ev.points?.[0]?.customdata?.[1];if(uid){$('inspectSpot').value=uid;drawSteps();}});}}
function calcArticle(rec,element){
 const z=E.anomalySteps(rec.r,element,cfg),[n,x,y]=z.terms,geo=cfg.anomaly==='geometric';
 const withInput=z.terms.map(t=>({...t,unit:Z.unitOf(sheets.find(s=>s.uid===rec.src)?.rows[sheets.find(s=>s.uid===rec.src)?.cfg.hi]?.[rec.sourceMap[t.element]])||rec.rawUnit,division:t.normalized==null?'—':f(t.ppm)+' / '+f(t.c1)+' = '+f(t.normalized)}));
 let expected=geo?'√('+f(x.normalized)+' × '+f(y.normalized)+')':'('+f(x.normalized)+' + '+f(y.normalized)+') / 2';
 const reported=rec.r.reported[element+'/'+element+'*'];const warn=z.terms.some(t=>t.ok&&t.lod===null)?'<small>Há termo sem LOD informado: a detecção não foi verificada nesse termo.</small>':'';
 return '<article><h4>'+element+'/'+element+'*</h4>'+table(withInput,[['element','ETR'],['raw','Célula original'],['unit','Unidade'],['lod','LOD (ppm)'],['division','ppm / C1 = Xₙ'],['reason','Qualidade']])+'<p class="formula"><b>'+element+'* normalizado</b> = '+esc(expected)+' = '+esc(f(z.star))+'</p>'+(z.value===null?'<p><b>Sem cálculo:</b> '+esc(z.reason||'Termo indisponível')+'</p>':'<p class="formula">'+element+'/'+element+'* = '+f(n.normalized)+' / '+f(z.star)+' = <strong class="result-number">'+f(z.value)+'</strong></p>')+warn+(reported!=null?'<p>Valor relatado nesta aba: '+f(reported)+' · relatado − recalculado: '+f(z.value==null?null:reported-z.value)+'</p>':'')+'</article>';
}
function drawSteps(){const rec=T.find(r=>r.uid===$('inspectSpot').value);$('calcSteps').innerHTML=rec?'<p><b>'+esc(rec.id||'Sem ID')+'</b> · '+esc(loc(rec))+' · interpolação '+(cfg.anomaly==='geometric'?'geométrica':'aritmética')+' · C1, Sun &amp; McDonough (1989)</p><div class="lab-formula">'+calcArticle(rec,'Ce')+calcArticle(rec,'Eu')+'</div>':'<p>Carregue ETR e selecione uma análise.</p>';}
$('inspectSpot').onchange=drawSteps;
function median(a){const s=a.filter(Number.isFinite).sort((x,y)=>x-y),n=s.length;return n?(s[(n-1)>>1]+s[n>>1])/2:null;}
function drawMatch(){
 const ss=sort(unique(view.map(p=>p.sample))),data=ss.map(s=>{const a=view.filter(p=>p.sample===s),ages=a.filter(p=>p.age?.eligible).map(p=>p.age.value),ces=a.map(p=>p.chem?.Ce).filter(positive),th=a.map(p=>p.chem?.thU).filter(positive);return {s:s||'Sem amostra',u:a.filter(p=>p.u).length,t:a.filter(p=>p.t).length,n:a.filter(p=>p.u&&p.t).length,nA:ages.length,age:median(ages),nC:ces.length,ce:median(ces),nR:th.length,th:median(th)};});
 $('sampleTable').innerHTML=table(data,[['s','Amostra'],['u','U–Pb'],['t','ETR'],['n','Pares'],['nA','n idades'],['age','Idade mediana (Ma)'],['nC','n Ce'],['ce','Ce mediano (ppm)'],['nR','n Th/U'],['th','Th/U mediano']]);
 const groups=new Map();for(const r of active){if(r.excluded)continue;if(!groups.has(r.groupId))groups.set(r.groupId,{r,n:0});groups.get(r.groupId).n++;}
 const choices=sort(unique([...groups.values()].map(x=>Z.canonical(x.r,aliases)).filter(Boolean)));
 $('aliasTable').innerHTML='<datalist id="groupOptions">'+choices.map(x=>'<option value="'+esc(x)+'"></option>').join('')+'</datalist><table><thead><tr><th>Conjunto / arquivo / aba</th><th>Amostra original</th><th>Poço</th><th>n</th><th>Candidatas por profundidade</th><th>Nome integrado</th></tr></thead><tbody>'+[...groups.values()].map(({r,n})=>'<tr><td>'+esc(Z.roles[r.role]+' · '+r.file+' / '+r.sheet)+'</td><td>'+esc(r.sample||'Sem amostra')+'</td><td>'+esc(Z.locationOf(r).well)+'</td><td>'+n+'</td><td>'+esc((suggestions.get(r.groupId)||[]).join(' ou '))+'</td><td><input list="groupOptions" aria-label="Nome da amostra integrada" data-alias="'+esc(r.groupId)+'" value="'+esc(Z.canonical(r,aliases))+'"></td></tr>').join('')+'</tbody></table>';
 selectSpots($('manualU'),U.filter(r=>!r.excluded));selectSpots($('manualT'),T.filter(r=>!r.excluded));const links=pairs.filter(p=>p.status==='Manual');
 $('manualList').innerHTML=links.map(p=>'<p>'+esc(p.u.id+' ↔ '+p.t.id+' · '+p.detail)+' <button data-unlink="'+esc(p.u.uid)+'">Remover vínculo</button></p>').join('');
 drawMatchRows();
}
function drawMatchRows(){const tag=$('matchFilter').value;const a=view.filter(v=>!tag||(tag==='issues'?!v.t||!v.u:tag==='paired'?v.u&&v.t:v.status==='Excluída')).filter(v=>tag!=='issues'||v.status!=='Excluída');
 $('matchTable').innerHTML=table(a.map(v=>({s:v.sample,u:v.u?.id,t:v.t?.id,du:v.u?.domain,dt:v.t?.domain,state:v.status,note:v.detail,ou:v.u?loc(v.u):'',ot:v.t?loc(v.t):''})),[['s','Amostra'],['u','ID U–Pb'],['t','ID ETR'],['du','Domínio U–Pb'],['dt','Domínio ETR'],['state','Vínculo'],['note','Motivo / evidência'],['ou','Origem U–Pb'],['ot','Origem ETR']]);}
$('matchFilter').onchange=drawMatchRows;
$('applyAliases').onclick=()=>{for(const x of $('aliasTable').querySelectorAll('[data-alias]')){const r=active.find(r=>r.groupId===x.dataset.alias);if(r&&Z.text(x.value)!==Z.canonical(r,aliases))overrides[x.dataset.alias]=Z.text(x.value);}
 $('sample').value='';recompute();note('Nomes integrados atualizados. Revise os pares, especialmente os de mesmo número de spot.');};
$('link').onclick=()=>{const a=U.find(r=>r.uid===$('manualU').value),b=T.find(r=>r.uid===$('manualT').value),why=$('manualNote').value.trim();
 if(!a||!b||!why)return note('Escolha os dois pontos e registre a evidência.');if(!Z.canonical(a,aliases)||Z.canonical(a,aliases)!==Z.canonical(b,aliases))return note('Os pontos precisam ter a mesma amostra integrada.');
 const entries=manual[$('useTrace').value];if(entries[a.uid]||Object.values(entries).some(v=>v.target===b.uid))return note('Um dos registros já tem vínculo manual. Remova-o antes.');
 entries[a.uid]={target:b.uid,note:why};$('manualNote').value='';recompute();note('Vínculo manual registrado com a evidência.');};
$('manualList').onclick=e=>{if(e.target.dataset.unlink){delete manual[$('useTrace').value][e.target.dataset.unlink];recompute();note('Vínculo manual removido; regra automática reaplicada.');}};
function formPressure(fill){
 const uid=$('depthSpot').value,record=pressures[uid];if(fill){$('pValue').value=record?.p??'';$('pUnit').value=record?.unit||'GPa';$('density').value=record?.rho??2700;$('pSigma').value=record?.sp??'';$('rSigma').value=record?.srho??'';$('pSource').value=record?.source||'';$('pConfirm').checked=!!record;depthUid=uid;}
 $('depthOutput').textContent=record?f(record.km,5)+' km'+(record.sigmaKm===null?' (incerteza não estimada)':' ± '+f(record.sigmaKm,3)+' km (1σ)')+' · profundidade litostática equivalente. Fonte: '+record.source:'Indeterminada sem pressão independente aplicável ao domínio.';
}
const depthRows=()=>view.filter(v=>v.status!=='Excluída').map(v=>v.t||v.u);
function drawPressure(){selectSpots($('depthSpot'),depthRows());formPressure(depthUid!==$('depthSpot').value);}
$('depthSpot').onchange=()=>formPressure(true);
for(const id of ['pValue','pUnit','density','pSigma','rSigma','pSource','pConfirm'])$(id).oninput=()=>{$('depthOutput').textContent='Entradas editadas; clique em calcular para registrar a estimativa. Nenhuma profundidade é inferida de Ce, Eu ou da idade.';};
$('pCompute').onclick=()=>{const r=depthRows().find(r=>r.uid===$('depthSpot').value),get=id=>$(id).value.trim()===''?null:Number($(id).value),p=get('pValue'),rho=get('density'),sp=get('pSigma'),srho=get('rSigma'),unit=$('pUnit').value,source=$('pSource').value.trim();
 if(!r||!source||!$('pConfirm').checked){$('depthOutput').textContent='Indeterminada: selecione o ponto, identifique a fonte da pressão e confirme o mesmo evento.';return;}
 const z=Z.depth(p,unit,rho,sp,srho);if(!z){$('depthOutput').textContent='Informe pressão e densidade positivas; incertezas, se fornecidas, devem ser não negativas.';return;}
 pressures[r.uid]={p,unit,rho,sp,srho,source,...z};formPressure(false);};
$('pRemove').onclick=()=>{const uid=$('depthSpot').value;if(!pressures[uid])return note('Não há estimativa registrada para este ponto.');delete pressures[uid];formPressure(true);note('Estimativa retirada da rodada. Nenhuma célula de origem foi modificada.');};
$('depthCSV').onclick=()=>csv(depthRows().filter(r=>pressures[r.uid]).map(r=>({amostra:Z.canonical(r,aliases),id:r.id,dominio:r.domain,origem:loc(r),conjunto:Z.roles[r.role],...pressures[r.uid],modelo:'z=(P-P0)/(rho*g); pressão independente; densidade constante',sintetico:synthetic})),'profundidades-equivalentes.csv');
function comparisonData(){return view.map(v=>({amostra_integrada:v.sample,selecao_manual_de_amostras:!!picked,alinhamento:v.status,evidencia:v.detail,metodo_chave:cfg.matching,filtro_amostra:$('sample').value||'Todas',busca_id:$('spotSearch').value,
 origem_upb:v.u?loc(v.u):'',grupo_upb:v.u?.sample,id_upb:v.u?.id,spot_upb:v.u?Z.spotKey(v.u,cfg.matching):'',dominio_upb:v.u?.domain,
 origem_etr:v.t?loc(v.t):'',tipo_etr:v.t?Z.roles[v.t.role]:'',grupo_etr:v.t?.sample,id_etr:v.t?.id,spot_etr:v.t?Z.spotKey(v.t,cfg.matching):'',dominio_etr:v.t?.domain,
 idade_Ma:v.age?.value,erro_1sigma_Ma:v.age?.err,sistema:v.age?.system,classe:qualityLabel[v.age?.status],metodo_concordancia:v.age?.method,idade_admitida:v.age?.eligible??false,restricao_idade:v.age?.reason,
 estado_LOD_Th:v.t?.r.states?.['Th:lod']||'Não informado',estado_LOD_U:v.t?.r.states?.['U:lod']||'Não informado',estado_LOD_Ce:v.t?.r.states?.['Ce:lod']||'Não informado',Th_ppm_etr:v.t?.r.values.Th,U_ppm_etr:v.t?.r.values.U,Th_U_etr:v.chem?.thU,Th_U_upb_relatado:v.u?.thU,Ce_ppm_etr:v.chem?.Ce,Ce_N:v.chem?.CeN,Ce_Ce_estrela:v.chem?.ceAn,Eu_Eu_estrela:v.chem?.euAn,
 causa_Th_U:v.chem?.issues.thU,causa_Ce:v.chem?.issues.Ce,causa_Ce_an:v.chem?.issues.ceAn,causa_Eu_an:v.chem?.issues.euAn,modo_idade:cfg.ageMode,corte_Ma:cfg.cutoff,base_corte:cfg.cutRef,limite_inf_dc:cfg.lo,limite_sup_dc:cfg.hi,filtro:cfg.quality,
 interpolacao:cfg.anomaly,LOD_obrigatorio:cfg.requireLOD,normalizador:'C1 Sun & McDonough 1989, tabela 1',sintetico:synthetic}));}
$('pairedCSV').onclick=$('allCSV').onclick=()=>csv(comparisonData(),'comparacao-upb-etr.csv');
$('stepsCSV').onclick=()=>{const out=[];for(const r of selectedTraces())for(const el of ['Ce','Eu']){
 const c=E.anomalySteps(r.r,el,cfg);for(const t of c.terms){const src=sheets.find(s=>s.uid===r.src),col=r.sourceMap[t.element];out.push({amostra:Z.canonical(r,aliases),ponto:r.id,dominio:r.domain,arquivo:r.file,aba:r.sheet,linha:r.line,conjunto:Z.roles[r.role],anomalia:el,termo:t.element,coluna:col>=0?XLSX.utils.encode_col(col):'',valor_da_celula:t.raw,unidade_original:Z.unitOf(src.rows[src.cfg.hi]?.[col])||src.cfg.unit,ppm:t.ppm,LOD_ppm:t.lod,C1_ppm:t.c1,X_N:t.normalized,qualidade:t.reason,esperado_interpolado:c.star,anomalia_recalculada:c.value,anomalia_relatada:r.r.reported[el+'/'+el+'*'],metodo:c.method,impedimento:c.reason,LOD_obrigatorio:cfg.requireLOD,fonte_C1:'Sun & McDonough 1989, tabela 1',sintetico:synthetic});}}
 csv(out,'calculos-anomalias-etr.csv');};
for(const b of document.querySelectorAll('[data-export]'))b.onclick=()=>Plotly.downloadImage($(b.dataset.export),{format:b.dataset.format,width:1400,height:840,filename:(synthetic?'sintetico-':'')+(b.dataset.export==='ageChart'?'idade-'+$('metric').value:b.dataset.export==='spiderChart'?'aranhagrama-C1':'anomalias-'+$('useTrace').value)}).catch(e=>note(e.message));
function demoRows(){
 const up=[['Amostra','Identifier','Best age (Ma)','t68','t76','e68','e76','dc','Th/U','Dominio']];
 const te=[['Amostra','Análise','Domínio',...['La','Ce','Pr','Sm','Eu','Gd','Th','U'].flatMap(e=>[e+'_ppm_mean',e+'_ppm_LOD_Howell'])]];
 for(let i=0;i<14;i++){
  const sample=i<8?'Amostra Alfa':'Amostra Beta',id='Z-'+String((i<8?i:i-8)+1).padStart(2,'0'),domain=i%3===0?'Borda':'Núcleo',age=[345,550,865,1120,1200,1410,2120,2670,395,762,1050,1680,1940,2860][i];
  up.push([sample,id,age,age*.99,age*1.015,age*.012,age*.016,i%6===3?6.1:1.2,.25+.09*(i%6),domain]);
  if(i===7)continue;
  let c=[.21+i*.016,3.7+i*1.2,.19+i*.018,2.4+i*.14,.23+i*.019,5.7+i*.46,80+i*18,220+i*12];
  if(i===2)c[0]=.0001;if(i===4)c[4]='inf';
  te.push([sample,id,domain,...c.flatMap(v=>[v,.001])]);
 }
 te.push(['Amostra Beta','ETR-extra','Borda',.3,.001,13,.001,.2,.001,3,.001,.24,.001,6,.001,85,.001,230,.001]);
 const proc=[te[0].concat(['Ce/Ce*','Eu/Eu*'])];const parsed=E.parse(te);
 for(let i=0;i<parsed.records.length;i++){const d=E.calculate(parsed.records[i]).values;proc.push(te[i+1].concat([d['Ce/Ce*']==null?'':d['Ce/Ce*']*(i===1?1.12:1),d['Eu/Eu*']??'']));}
 return {upb:up,original:te,processed:proc};
}
function demo(){resetData();const sets=demoRows();for(const [role,rows] of Object.entries(sets))sheets.push(makeSheet(role,'sintetico-'+role,'sintetico-'+role+'.xlsx','Dados',rows,true));
 synthetic=true;$('useTrace').value='original';recompute();note('Exemplo sintético: há pontos sem par, uma La abaixo do LOD e um Eu não finito. Seu primeiro arquivo substitui o exemplo; os próximos são acrescentados.');}
$('demo').onclick=demo;
$('templates').onclick=()=>{const role=$('pasteRole').value,wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(demoRows()[role]),'Dados');XLSX.writeFile(wb,'modelo-sintetico-'+role+'.xlsx');};
demo();
PonteZircao.receive(files=>{for(const role of Object.keys(Z.roles)){const part=files.filter(f=>f.role===role).map(f=>f.file);if(part.length)enqueue(part,role);}});
})();

/* Passagem explícita dos arquivos em memória entre módulos do mesmo site. GPL-3.0-or-later. */
(function(root){
 const prefix='zircon-geo-v1-';
 function send(files,notice){
  if(!files.length){notice('Nenhum arquivo importado para levar. Abra U–Pb × ETR para carregar as planilhas.');return;}
  if(!/^https?:$/.test(location.protocol)||!root.BroadcastChannel||!root.crypto?.getRandomValues){notice('Abra U–Pb × ETR e adicione os arquivos nessa página. A transferência entre abas requer o site em HTTP(S).');return;}
  const key=Array.from(crypto.getRandomValues(new Uint8Array(20)),n=>n.toString(16).padStart(2,'0')).join(''),channel=new BroadcastChannel(prefix+key);
  const timer=setTimeout(()=>channel.close(),90000);channel.onmessage=e=>{
   if(e.data==='ready'){channel.postMessage({type:'files',files});}
   if(e.data==='received'){clearTimeout(timer);channel.close();}
  };
  window.open('integracao.html#sessao='+key,'_blank','noopener');notice('O painel integrado abre em outra aba com os arquivos para nova conferência do mapeamento. Se a abertura for bloqueada, use o link U–Pb × ETR.');}
 function receive(handler){
  const m=location.hash.match(/^#sessao=([a-f0-9]{40})$/);if(!m||!root.BroadcastChannel)return;
  history.replaceState(null,'',location.pathname+location.search);
  const channel=new BroadcastChannel(prefix+m[1]),timer=setTimeout(()=>channel.close(),90000);channel.onmessage=e=>{
   if(e.data?.type!=='files'||!Array.isArray(e.data.files))return;
   const files=e.data.files.filter(v=>['upb','original','processed'].includes(v?.role)&&v.file instanceof Blob&&typeof v.file.name==='string');
   channel.postMessage('received');clearTimeout(timer);channel.close();handler(files);
  };channel.postMessage('ready');}
 root.PonteZircao={send,receive};
})(window);

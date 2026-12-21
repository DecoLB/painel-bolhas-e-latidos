// Compartilhado pela aprovação, entrada programada e entrada direta.
const el=id=>document.getElementById(id);
const label=(r)=>r.tutor_nome+' · '+r.pet_nome;
const date=d=>d?d.split('-').reverse().join('/'):'';
export function packageSelection(select){
 const [pet,ciclo]=String(select?.value||'').split('|');
 return {pet:pet||null,ciclo:ciclo||null};
}
export async function findPackages(db,{tutor,pet,service,day,booking}){
 const {data,error}=await db.rpc('p31_opcoes',{p_tutor:tutor||null,p_pet:pet||null,p_servico:service||null,p_data:day||null,p_solicitacao:booking||null});
 if(error)throw Error(error.message);return data||[];
}
export function fillChoices(select,rows){
 select.replaceChildren(new Option('Sem vínculo CRM / atendimento avulso ou pacote legado',''));
 const seen=new Set();
 for(const r of rows){
  if(!seen.has(r.pet_id)){select.add(new Option(label(r)+' — vincular sem baixar pacote',r.pet_id+'|'));seen.add(r.pet_id);}
  if(r.ciclo_id){const opt=new Option(label(r)+' — '+r.pacote+' · '+(r.reservado?'reserva confirmada':r.disponivel+' disponível(is)')+' · até '+date(r.fim)+' · '+(r.transporte?'com transporte':'sem transporte'),r.pet_id+'|'+r.ciclo_id);
   opt.disabled=!r.reservado&&r.disponivel<=0;select.add(opt);}
 }
}
export async function choosePackage(db,params,title){
 const rows=await findPackages(db,params);
 if(!rows.length)return {pet:null,ciclo:null};
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='p31-dialog';
  const h=document.createElement('h2');h.textContent=title;
  const p=document.createElement('p');p.textContent='Confirme o tutor, pet e a cobertura do serviço. A alternativa sem pacote não baixa uma sessão.';
  const s=document.createElement('select');s.setAttribute('aria-label','Escolha do pacote');fillChoices(s,rows);s.add(new Option('Selecione a opção de vínculo','__choice__'),0);s.value='__choice__';
  const a=document.createElement('div');a.className='p31-actions';
  const ok=document.createElement('button');ok.className='btn btn-primary';ok.textContent='Confirmar vínculo';
  const cancel=document.createElement('button');cancel.className='btn btn-outline';cancel.textContent='Voltar';
  a.append(ok,cancel);d.append(h,p,s,a);document.body.append(d);
  const done=v=>{d.close();d.remove();resolve(v)};
  ok.onclick=()=>{if(s.value==='__choice__'){s.focus();return;}done(packageSelection(s));};cancel.onclick=()=>done(null);
  d.addEventListener('cancel',e=>{e.preventDefault();done(null)});d.showModal();
 });
}
export function mountEntryPackage({db,notify,today}){
 const s=el('p31EntryChoice'),b=el('p31EntryFind'),hint=el('p31EntryHint'),flag=el('entryPackagePrepaid');
 if(!s||!b)return;
 let revision=0;
 function clear(){revision++;s.replaceChildren();s.hidden=true;hint.textContent='Informe os nomes cadastrados e serviço. Vincule o pacote para baixar uma sessão na entrada.';flag.disabled=false;}
 for(const id of ['animalName','tutorName','entryService'])el(id).addEventListener('input',clear);
 window.addEventListener('bolhas:entrada-reset',clear);
 b.onclick=async()=>{
  if(!el('animalName').value.trim()||!el('tutorName').value.trim()||!el('entryService').value)return notify('Informe tutor, pet e serviço para consultar o CRM.','error');
  b.disabled=true;const rev=++revision;
  try{const rows=await findPackages(db,{tutor:el('tutorName').value,pet:el('animalName').value,service:el('entryService').value,day:today()});if(rev!==revision)return;fillChoices(s,rows);s.hidden=false;flag.disabled=false;hint.textContent=rows.length?'Selecione o vínculo. O saldo será validado no registro da entrada.':'Nenhum cadastro correspondente. Confira os nomes ou siga pelo controle legado.';}catch(e){notify(e.message,'error')}finally{b.disabled=false;}
 };
 s.onchange=()=>{const {ciclo}=packageSelection(s);if(ciclo){flag.value='sim';flag.disabled=true;}else flag.disabled=false;};
}

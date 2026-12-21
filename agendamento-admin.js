import {supabase,state,notify,esc,today,fetchAllRows} from './app.js?v=321';
import {choosePackage} from './pacotes-v31-core.js?v=321';
import {makeXlsx,makePdf,downloadBookingFile} from './agendamento-export.js?v=1';

let solicitacoes=[], programados=new Map(), selectedDate=null, loading=false, channel=null,lastBookingLoadOk=false;
const byId=id=>document.getElementById(id);
const plusDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const pretty=iso=>new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));
const longDate=iso=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'full',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));
const weekday=iso=>new Intl.DateTimeFormat('pt-BR',{weekday:'short',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z')).replace('.','');
let agendaAdmin=new Map();
const diaRegra=iso=>agendaAdmin.get(iso);
const cutoffLabel=iso=>diaRegra(iso)?.corte?.slice(0,5)||'';
const statusData=r=>({disponivel:'Aberto',fechado:'Fechado',fora_janela:'Fora da janela',encerrado:'Encerrado',lotado:'Lotado'})[r?.status]||'Sem configuração';
const serviceName=id=>state.services.find(s=>s.id===id)?.nome||'Serviço cadastrado';
const extrasNames=ids=>(ids||[]).map(id=>state.additionalCatalog.find(x=>x.id===id)?.nome||'Adicional indisponível').join(', ')||'Nenhum';
const tutorCollator=new Intl.Collator("pt-BR",{sensitivity:"base"});
const porDataETutor=(a,b)=>String(a.data_desejada||"").localeCompare(String(b.data_desejada||""))||tutorCollator.compare((a.tutor_nome||"").trim(),(b.tutor_nome||"").trim())||tutorCollator.compare(a.pet_nome||"",b.pet_nome||"")||String(a.id||"").localeCompare(String(b.id||""));
const formatadorSolicitacao=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const dataSolicitacao=iso=>{if(!iso)return 'Não informada';const d=new Date(iso);return Number.isNaN(d.getTime())?'Não informada':formatadorSolicitacao.format(d).replace(', ',' às ');};
const allowed=()=>state.role==='admin';
const ranges=()=>({start:plusDays(today(),1),end:plusDays(today(),30),current:today()});
const isVisible=()=>!byId('admin-agendamentos').hidden && !byId('page-admin').hidden;
const bookingUrl=()=>new URL('./agendamento.html',window.location.href).href;
const statusLabels={recusado_administracao:'Recusado na aprovação',programado:'Aguardando entrada',entrada_realizada:'Entrada realizada',recusado:'Recusado na entrada'};
const reasonLabels={tutor_cancelou:'Tutor cancelou',nao_compareceu:'Não compareceu',coleta_nao_realizada:'Coleta não realizada',outro:'Outro'};
const sizeLabels={pequeno:'Pequeno',medio:'Médio',grande:'Grande'};
const speciesLabel=r=>r.especie==='gato'?'Gato':r.especie==='cachorro'?'Cachorro':'Não informada';
const breedLabel=r=>r.raca||'Não informada';
const transportLabel=r=>r.transporte_bolhas===true?'Sim · Bolhas & Latidos':r.transporte_bolhas===false?'Não · Responsabilidade do tutor':'Não informado';
const addressOf=r=>{
  if(r.transporte_bolhas===false)return 'Não solicitado, transporte por conta do tutor';
  if(!r.rua&&!r.cep)return 'Não informado';
  return [r.rua+(r.numero?', '+r.numero:''),r.complemento,r.bairro,
    (r.cidade||'')+(r.uf?' / '+r.uf:''),
    r.cep?'CEP '+r.cep.slice(0,5)+'-'+r.cep.slice(5):''].filter(Boolean).join(' · ');
};

function initPrintDate(){
  const select=byId('printBookingDate'),{current,end}=ranges();
  select.removeAttribute('min');select.max=end;
  if(!select.value || select.value>end)select.value=current;
}
async function loadBookings(){
  if(!allowed()||!supabase||loading)return;
  loading=true;lastBookingLoadOk=false;
  try {
    initPrintDate();
    const {current,start,end}=ranges();
    const historicalStart=[current,byId('exportBookingFrom').value,byId('printBookingDate').value].filter(Boolean).sort()[0];
    const [reqs,schedule,agenda]=await Promise.all([
      fetchAllRows(()=>supabase.from('solicitacoes_agendamento').select('*')
        .gte('data_desejada',historicalStart).lte('data_desejada',end)
        .order('data_desejada',{ascending:true}).order('tutor_nome',{ascending:true}).order('id')),
      fetchAllRows(()=>supabase.from('programacao').select('*')
        .gte('data_programada',historicalStart).lte('data_programada',end).order('data_programada').order('id')),
      supabase.rpc('crm_disponibilidade',{p_inicio:current,p_fim:end})
    ]);
    if(reqs.error)throw reqs.error;
    if(schedule.error)throw schedule.error;
    if(agenda.error)throw agenda.error;
    agendaAdmin=new Map((agenda.data||[]).map(r=>[r.data,r]));
    solicitacoes=reqs.data||[];
    programados=new Map((schedule.data||[]).map(r=>[r.solicitacao_id,r]));
    if(selectedDate && (selectedDate<current||selectedDate>end))selectedDate=null;
    initExportDates();
    lastBookingLoadOk=true;render();
  }catch(e){notify('Erro ao consultar agendamentos: '+e.message,'error');}
  finally{loading=false;}
}
function render(){
  if(!allowed())return;
  const {start,current}=ranges();
  const upcoming=solicitacoes.filter(r=>r.data_desejada>=current);
  const pending=upcoming.filter(r=>r.status==='pendente').sort(porDataETutor);
  const approved=upcoming.filter(r=>r.status==='aprovado' && programados.has(r.id)).sort(porDataETutor);
  byId('bookingPendingCount').textContent=pending.length;
  byId('bookingApprovedCount').textContent=approved.length;
  const tab=byId('bookingTabCount');tab.hidden=pending.length===0;tab.textContent=pending.length;
  const hub=byId('groupBookingCount');if(hub){hub.hidden=pending.length===0;hub.textContent=pending.length;hub.setAttribute('aria-label',pending.length+' solicitações pendentes');}

  let grid='';
  for(let i=-1;i<30;i++){
    const iso=plusDays(start,i);
    const dayP=pending.filter(r=>r.data_desejada===iso).length;
    const dayA=approved.filter(r=>r.data_desejada===iso).length;
    const r=diaRegra(iso);
    const counts=(dayP?'<small aria-label="'+dayP+' aguardando aprovação">⏳ '+dayP+'</small>':'')
      +(dayA?'<small class="ok" aria-label="'+dayA+' aprovados">✓ '+dayA+'</small>':'')
      +'<small class="booking-vespera-status">'+esc(statusData(r))+(r?.limite!=null?' · '+r.ocupadas+'/'+r.limite:'')+(r?.corte?' · até '+esc(r.corte.slice(0,5)):'')+'</small>';
    grid+='<button type="button" class="appointment-day'+(selectedDate===iso?' selected':'')
      +'" data-booking-day="'+iso+'" aria-pressed="'+(selectedDate===iso)+'" aria-label="'+esc(pretty(iso))+'">'
      +'<div><span class="weekday">'+esc(weekday(iso))+'</span><br><strong>'
      +esc(iso.slice(8,10)+'/'+iso.slice(5,7))+'</strong></div>'
      +'<div class="day-counts">'+counts+'</div></button>';
  }
  byId('bookingCalendar').innerHTML=grid;
  const exceptions=byId('bookingSundayExceptions');
  const blocked=upcoming.filter(r=>r.status!=='recusado'&&diaRegra(r.data_desejada)?.aberto===false);
  exceptions.hidden=!blocked.length;
  exceptions.textContent=blocked.length?'Existem '+blocked.length+' pedidos em datas atualmente fechadas. Os pedidos anteriores permanecem no calendário para análise.':'';
  byId('bookingSelectedFilter').textContent=selectedDate
    ? 'Filtrado por '+pretty(selectedDate)+' · Tutores em ordem alfabética · Clique novamente no dia para ver todos'
    : 'Ordenação: data de agendamento crescente, depois tutor A–Z · Clique numa data para filtrar';
  const scopedPending=selectedDate?pending.filter(r=>r.data_desejada===selectedDate):pending;
  const scopedApproved=selectedDate?approved.filter(r=>r.data_desejada===selectedDate):approved;
  byId('bookingPendingList').innerHTML=scopedPending.length
    ? scopedPending.map(r=>card(r,true)).join('')
    : '<div class="booking-empty">Nenhuma solicitação pendente neste período.</div>';
  byId('bookingApprovedList').innerHTML=scopedApproved.length
    ? scopedApproved.map(r=>card(r,false)).join('')
    : '<div class="booking-empty">Nenhum atendimento aprovado neste período.</div>';
  const rejected=upcoming.filter(r=>r.status==='recusado'&&(!selectedDate||r.data_desejada===selectedDate)).sort(porDataETutor);
  byId('bookingRejectedCount').textContent=rejected.length;
  byId('bookingRejectedList').innerHTML=rejected.length?rejected.map(r=>card(r,false)).join(''):'<div class="booking-empty">Nenhuma solicitação recusada no período.</div>';
  updateExportSummary();
}
function contactHtml(r){
  const tel=String(r.telefone_tutor||"");
  if(!/^[1-9][0-9]{9,10}$/.test(tel))return '<div class="booking-card-meta"><b>Contato do tutor:</b> Não informado (solicitação anterior)</div>';
  const label='('+tel.slice(0,2)+') '+tel.slice(2,-4)+'-'+tel.slice(-4);
  const wa=r.whatsapp_autorizado===true;
  return '<div class="booking-card-meta"><b>Contato do tutor:</b> <a href="tel:+55'+tel+'">'+esc(label)+'</a></div>'
    +'<div class="booking-card-meta"><b>WhatsApp:</b> '+(wa?'Autorizado':r.whatsapp_autorizado===false?'Não autorizado':'Não informado')
    +(wa?' · <a href="https://wa.me/55'+tel+'" target="_blank" rel="noopener noreferrer">Abrir conversa</a>':'')+'</div>';
}
function card(r,pending){
  const prog=programados.get(r.id);
  const status=r.status==='recusado'?'recusado_administracao':prog?.status||'programado';
  const stateLabel=pending?'Aguardando análise':status==='recusado_administracao'?'Recusado na aprovação':status==='recusado'?'Recusado':status==='entrada_realizada'?'Entrada registrada':'Aprovado';
  const badgeColor=pending?'warning':['recusado','recusado_administracao'].includes(status)?'danger':'success';
  const badge=(label)=>'<span class="tag farol-tag status-'+badgeColor+'"><span class="farol-dot" aria-hidden="true"></span>'+esc(label)+'</span>';
  const actions=pending
    ? '<div class="booking-actions"><button type="button" class="btn btn-primary" data-approve-booking="'+esc(r.id)+'">✓ Aprovar</button>'
      +'<button type="button" class="btn btn-danger" data-reject-booking="'+esc(r.id)+'">✕ Recusar</button></div>'
    : '<div class="booking-status-foot">'+badge(statusLabels[status]||'Programado')
      +(status==='recusado_administracao'?'<small>Recusado em: '+esc(dataSolicitacao(r.recusado_em))+'</small>':'')
      +(status==='recusado'?'<small>Justificativa: '+esc(reasonLabels[prog.motivo_recusa]||'')+
        (prog.justificativa_outro?' · '+esc(prog.justificativa_outro):'')+'</small>':'')+'</div>';
  return '<article class="booking-card farol-card farol-'+badgeColor+'">'
    +'<div class="booking-card-head"><strong>'+esc(r.pet_nome)+'</strong>'+badge(stateLabel)+'</div>'
    +'<div class="booking-card-meta"><b>Tutor:</b> '+esc(r.tutor_nome)+'</div>'+contactHtml(r)
    +'<div class="booking-card-meta"><b>Data do agendamento:</b> '+esc(pretty(r.data_desejada))+(cutoffLabel(r.data_desejada)?' · solicitações até '+esc(cutoffLabel(r.data_desejada)):'')+'</div>'
    +'<div class="booking-card-meta"><b>Solicitado em:</b> '+esc(dataSolicitacao(r.criado_em))+' <small>(horário de Brasília)</small></div>'
    +'<div class="booking-card-meta"><b>Porte:</b> '+esc(sizeLabels[r.porte]||r.porte)+'</div>'
    +(diaRegra(r.data_desejada)?.aberto===false?'<div class="booking-sunday-inline"><strong>Agenda fechada:</strong> pedido anterior preservado.</div>':'')
    +'<div class="booking-card-meta"><b>Espécie:</b> '+esc(speciesLabel(r))+' · <b>Raça:</b> '+esc(breedLabel(r))+'</div>'
    +'<div class="booking-card-meta"><b>Transporte:</b> '+esc(transportLabel(r))+'</div>'
    +'<div class="booking-card-meta"><b>Serviço:</b> '+esc(serviceName(r.servico_id))+' · <b>Pelagem:</b> '+esc(r.pelagem||'Não informada')+'</div>'
    +'<div class="booking-card-meta"><b>Adicionais:</b> '+esc(extrasNames(r.adicionais))+'</div>'
    +'<div class="booking-card-meta"><b>Endereço:</b> '+esc(addressOf(r))+'</div>'+(r.crm_ciclo_pacote_id?'<div class="p31-reserved">Pacote vinculado ao agendamento</div>':'')+actions+'<button type="button" class="btn btn-outline" data-crm-booking="'+esc(r.id)+'">'+(r.crm_pet_id?'Revisar vínculo CRM':'Vincular ao CRM')+'</button></article>';
}
async function decide(id,decision){
  if(!allowed()||loading)return;
  const r=solicitacoes.find(x=>x.id===id && x.status==='pendente');
  if(!r)return notify('Essa solicitação já foi analisada ou não está disponível.','error');
  if(decision==='reject' && !window.confirm(
    'Recusar a solicitação de '+r.pet_nome+'? O pedido será mantido no histórico e a vaga liberada.'
  ))return;
  let choice={pet:null,ciclo:null};
  if(decision==='approve'){
    try{choice=await choosePackage(supabase,{booking:id},'Vincular pacote antes da aprovação');if(!choice)return;}catch(e){return notify('Consulta CRM: '+e.message,'error');}
  }
  const fn=decision==='approve'?'p31_aprovar':'recusar_solicitacao_agendamento';
  const {error}=await supabase.rpc(fn,decision==='approve'?{p_id:id,p_pet:choice.pet,p_ciclo:choice.ciclo}:{p_id:id});
  if(error){notify('Não foi possível processar: '+error.message,'error');await loadBookings();return;}
  notify(decision==='approve'
    ? (choice.ciclo?'Solicitação aprovada, sessão reservada.':'Solicitação aprovada e adicionada à programação (pré-cadastro).')
    : 'Solicitação recusada e mantida no histórico.','success');
  await loadBookings();
}
function printSchedule(){
  if(!allowed())return;
  initPrintDate();
  const date=byId('printBookingDate').value;
  if(!date || date>plusDays(today(),30))return notify('Selecione uma data válida para impressão.','error');
  const list=solicitacoes.filter(r=>r.data_desejada===date && r.status==='aprovado' && programados.has(r.id)).sort(porDataETutor);
  const counters={programado:0,entrada_realizada:0,recusado:0};
  for(const r of list){const status=programados.get(r.id).status;if(status in counters)counters[status]++;}
  const rows=list.map((r,i)=>{
    const prog=programados.get(r.id),st=prog.status;
    const related=state.attendances.find(a=>a.agendamento_id===r.id||a.id===prog.atendimento_id);
    const packageText=related?.pacote_pre_pago===true?'Sim':related?.pacote_pre_pago===false?'Não':'Não informado';
    const status=esc(statusLabels[st]||'Programado')+
      (st==='entrada_realizada'?'<div><b>Pacote pré-pago:</b> '+esc(packageText)+'</div>':'')+
      (st==='programado'?'<div>Pacote pré-pago: a definir na entrada</div>':'')+
      (st==='recusado'
      ?'<div class="booking-print-reason">'+esc(reasonLabels[prog.motivo_recusa]||'')+
        (prog.justificativa_outro?' · '+esc(prog.justificativa_outro):'')+'</div>':'');
    return '<tr><td>'+(i+1)+'</td><td><b>'+esc(r.pet_nome)+'</b><div>'+esc(r.tutor_nome)+'</div>'
      +'<div>'+esc(speciesLabel(r))+' · '+esc(breedLabel(r))+'</div>'
      +'<div>Adicionais: '+esc(extrasNames(r.adicionais))+'</div></td>'
      +'<td>'+esc(sizeLabels[r.porte]||r.porte)+'</td>'
      +'<td>'+esc(serviceName(r.servico_id))+'</td>'
      +'<td>'+esc(transportLabel(r))+'</td>'
      +'<td>'+esc(addressOf(r))+'</td><td>'+status+'</td></tr>';
  }).join('');
  const sheet=byId('bookingPrintSheet');
  sheet.innerHTML='<header class="booking-print-header"><div><h1>Bolhas & Latidos</h1>'
    +'<h2>Ficha da programação do dia</h2><p>'+esc(longDate(date))+'</p></div>'
    +'<div class="booking-print-counts"><b>Total: '+list.length+'</b>'
    +'<span>Aguardando entrada: '+counters.programado+'</span>'
    +'<span>Entradas: '+counters.entrada_realizada+'</span>'
    +'<span>Recusados: '+counters.recusado+'</span></div></header>'
    +'<table class="booking-print-table"><thead><tr><th>#</th><th>Pet / Tutor</th>'
    +'<th>Porte</th><th>Serviço</th><th>Transporte</th><th>Endereço</th><th>Situação</th></tr></thead>'
    +'<tbody>'+(rows||'<tr><td colspan="7">Nenhum agendamento aprovado nesta data.</td></tr>')+'</tbody></table>'
    +'<footer class="booking-print-footer">Versão 3.2.1 · Desenvolvido por SUMMIT ADVISORY TECNOLOGIA E INFORMÁTICA LTDA · Relatório de programação · Impresso em '
    +esc(new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date()))
    +'</footer>';
  sheet.hidden=false;
  document.body.classList.add('print-schedule');
  window.print();
}
function cleanPrint(){
  byId('bookingPrintSheet').hidden=true;
  document.body.classList.remove('print-schedule');
}
window.addEventListener('afterprint',cleanPrint);
byId('printBookingSchedule').addEventListener('click',async()=>{
  if(!allowed())return;
  await loadBookings();
  printSchedule();
});
byId('bookingCalendar').addEventListener('click',event=>{
  if(!allowed())return;
  const button=event.target.closest('[data-booking-day]');
  if(!button)return;
  selectedDate=selectedDate===button.dataset.bookingDay?null:button.dataset.bookingDay;
  if(selectedDate)byId('printBookingDate').value=selectedDate;
  byId('exportBookingFrom').value=selectedDate||ranges().current;
  byId('exportBookingTo').value=selectedDate||ranges().end;
  render();
});
byId('bookingPendingList').addEventListener('click',event=>{
  if(!allowed())return;
  const approve=event.target.closest('[data-approve-booking]');
  const reject=event.target.closest('[data-reject-booking]');
  if(approve)decide(approve.dataset.approveBooking,'approve');
  else if(reject)decide(reject.dataset.rejectBooking,'reject');
});
byId('copyBookingLink').addEventListener('click',async()=>{
  if(!allowed())return;
  try{await navigator.clipboard.writeText(bookingUrl());notify('Link público copiado para compartilhar com os tutores.','success');}
  catch{notify('Copie o endereço ao abrir o formulário público.','error');}
});
document.querySelectorAll('[data-admin-tab="agendamentos"]').forEach(button=>button.addEventListener('click',()=>{
  if(!allowed())return;
  loadBookings();
  if(!channel){
    channel=supabase.channel('pedidos-agendamento-admin')
      .on('postgres_changes',{event:'*',schema:'public',table:'solicitacoes_agendamento'},()=>{
        if(allowed() && isVisible())loadBookings();
      }).subscribe();
  }
}));
supabase?.auth.onAuthStateChange(event=>{
  if(event==='SIGNED_OUT'){
    solicitacoes=[];programados=new Map();selectedDate=null;cleanPrint();
    resetExportFilters();updateExportSummary();
    if(channel){supabase.removeChannel(channel);channel=null;}
  }
});

const exportIds=['exportBookingFrom','exportBookingTo','exportBookingStatus','exportBookingTransport','exportBookingSearch','exportBookingSort'];
const dateBr=iso=>iso?iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4):'';
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const telOf=r=>/^[1-9][0-9]{9,10}$/.test(r.telefone_tutor||'')?'('+r.telefone_tutor.slice(0,2)+') '+r.telefone_tutor.slice(2,-4)+'-'+r.telefone_tutor.slice(-4):'Não informado';
const waOf=r=>r.whatsapp_autorizado===true?'Autorizado':r.whatsapp_autorizado===false?'Não autorizado':'Não informado';
const bookingState=r=>r.status==='recusado'?'recusado_administracao':r.status==='pendente'?'pendente':(programados.get(r.id)?.status||'programado');
const bookingStateLabel=r=>bookingState(r)==='pendente'?'Pendente de aprovação':bookingState(r)==='programado'?'Aprovado / aguardando entrada':statusLabels[bookingState(r)]||'Aprovado';
const reasonOf=r=>{if(r.status==='recusado')return 'Recusado na aprovação em '+dataSolicitacao(r.recusado_em);const p=programados.get(r.id);return p?.status==='recusado'?[reasonLabels[p.motivo_recusa]||'',p.justificativa_outro||''].filter(Boolean).join(' · '):'';};
const exportTransport=r=>r.transporte_bolhas===true?'Bolhas & Latidos':r.transporte_bolhas===false?'Por conta do tutor':'Não informado';
function initExportDates(){
  const {current,end}=ranges();
  for(const [id,fallback] of [['exportBookingFrom',current],['exportBookingTo',end]]){
    const el=byId(id);el.removeAttribute('min');el.max=end;
    if(!el.value||el.value>end)el.value=fallback;
  }
}
function resetExportFilters(){
  byId('exportBookingFrom').value=ranges().current;
  byId('exportBookingTo').value=ranges().end;
  byId('exportBookingStatus').value='todos';
  byId('exportBookingTransport').value='todos';
  byId('exportBookingSearch').value='';
  byId('exportBookingSort').value='data';
}
function filteredExport(){
  const from=byId('exportBookingFrom').value,to=byId('exportBookingTo').value;
  const status=byId('exportBookingStatus').value,transport=byId('exportBookingTransport').value;
  const raw=byId('exportBookingSearch').value,query=norm(raw),digits=raw.replace(/\D/g,'');
  const sort=byId('exportBookingSort').value;
  const valid=!!from&&!!to&&from<=to&&to<=ranges().end;
  const list=!valid?[]:solicitacoes.filter(r=>
    r.data_desejada>=from&&r.data_desejada<=to&&
    (status==='todos'||(status==='aprovados'?r.status==='aprovado':bookingState(r)===status))&&
    (transport==='todos'||(transport==='sim'?r.transporte_bolhas===true:transport==='nao'?r.transporte_bolhas===false:r.transporte_bolhas==null))&&
    (!query||norm([r.tutor_nome,r.pet_nome,r.raca,r.rua,r.numero,r.bairro,r.cidade,r.cep,telOf(r),serviceName(r.servico_id)].join(' ')).includes(query)||
    (digits.length>=3&&/^[\d()+\s.-]+$/.test(raw)&&String(r.telefone_tutor||'').includes(digits))));
  list.sort(sort==='rota'?(a,b)=>a.data_desejada.localeCompare(b.data_desejada)||tutorCollator.compare(a.cidade||'',b.cidade||'')||tutorCollator.compare(a.bairro||'',b.bairro||'')||tutorCollator.compare(a.rua||'',b.rua||'')||porDataETutor(a,b):porDataETutor);
  return {from,to,valid,list,status,transport,sort};
}
function updateExportSummary(){
  const f=filteredExport(),count=f.list.length,transport=f.list.filter(r=>r.transporte_bolhas===true).length;
  byId('exportBookingSummary').textContent=!f.valid?'Informe um período válido.':count+' agendamento(s) no relatório · '+transport+' com transporte da loja · '+f.list.filter(r=>r.status==='pendente').length+' pendente(s)';
  for(const id of ['exportBookingExcel','exportBookingPdf'])byId(id).disabled=!allowed()||!f.valid||!count;
}
async function exportBookings(kind){
  if(!allowed())return;
  if(loading)return notify('Aguarde a atualização dos agendamentos e tente novamente.','error');
  await loadBookings();
  if(!allowed()||!lastBookingLoadOk)return;
  const f=filteredExport();
  if(!f.valid||!f.list.length)return notify('Nenhum agendamento para exportar com os filtros selecionados.','error');
  const day=f.from===f.to?f.from:f.from+'-a-'+f.to;
  try{
    if(kind==='xlsx'){
      const headers=['Data do agendamento','Horário limite','Tutor','Pet','Telefone','WhatsApp','Situação','Transporte','CEP','Rua','Número','Complemento','Bairro','Cidade','UF','Porte','Espécie','Raça','Pelagem','Serviço','Adicionais','Solicitado em (Brasília)','Motivo da recusa'];
      const rows=f.list.map(r=>[r.data_desejada,cutoffLabel(r.data_desejada)||'Não definido',r.tutor_nome,r.pet_nome,telOf(r),waOf(r),bookingStateLabel(r),exportTransport(r),r.cep||'',r.rua||'',r.numero||'',r.complemento||'',r.bairro||'',r.cidade||'',r.uf||'',sizeLabels[r.porte]||r.porte,speciesLabel(r),breedLabel(r),r.pelagem||'',serviceName(r.servico_id),extrasNames(r.adicionais),dataSolicitacao(r.criado_em),reasonOf(r)]);
      const blob=makeXlsx(headers,rows,[20,18,30,24,20,20,35,22,14,32,12,25,24,24,8,14,16,28,15,30,42,27,40]);
      downloadBookingFile(blob,'bolhas-agendamentos-'+day+'.xlsx');
    }else{
      const headers=['Data / limite','Tutor / pet','Contato / WhatsApp','Serviço / porte','Transporte','Endereço de coleta','Situação','Solicitado em'];
      const rows=f.list.map(r=>[dateBr(r.data_desejada)+(cutoffLabel(r.data_desejada)?'\nAté '+cutoffLabel(r.data_desejada):''),r.tutor_nome+'\nPet: '+r.pet_nome+'\n'+breedLabel(r),telOf(r)+'\nWhatsApp: '+waOf(r),serviceName(r.servico_id)+'\n'+(sizeLabels[r.porte]||r.porte)+'\n'+extrasNames(r.adicionais),exportTransport(r),r.transporte_bolhas===true?addressOf(r):r.transporte_bolhas===false?'Não solicitado':addressOf(r),bookingStateLabel(r)+(reasonOf(r)?'\n'+reasonOf(r):''),dataSolicitacao(r.criado_em)]);
      const label=id=>byId(id).selectedOptions[0]?.textContent||'';
      const summary=dateBr(f.from)+' a '+dateBr(f.to)+' | '+f.list.length+' registros | Transporte: '+f.list.filter(r=>r.transporte_bolhas===true).length+' | '+label('exportBookingStatus')+' | '+label('exportBookingTransport')+' | '+label('exportBookingSort')+(byId('exportBookingSearch').value?' | Busca: '+byId('exportBookingSearch').value:'')+' | Emitido em '+dataSolicitacao(new Date().toISOString());
      downloadBookingFile(makePdf(headers,rows,summary,[62,116,97,108,72,175,80,80]),'bolhas-agendamentos-'+day+'.pdf');
    }
    notify('Relatório exportado com '+f.list.length+' agendamento(s).','success');
  }catch(e){notify('Não foi possível exportar: '+e.message,'error');}
}
for(const id of exportIds)byId(id).addEventListener(id==='exportBookingSearch'?'input':'change',()=>{if(id==='exportBookingFrom'||id==='exportBookingTo')void loadBookings();else updateExportSummary();});
byId('resetBookingExport').addEventListener('click',()=>{resetExportFilters();updateExportSummary();});
byId('exportBookingExcel').addEventListener('click',()=>exportBookings('xlsx'));
byId('exportBookingPdf').addEventListener('click',()=>exportBookings('pdf'));
initExportDates();

initPrintDate();
setInterval(()=>{if(allowed() && isVisible())loadBookings();},45000);

window.addEventListener('bolhas:agenda-configurada',()=>{if(allowed())void loadBookings();});
document.addEventListener('click',e=>{const btn=e.target.closest('[data-crm-booking]');if(!btn||!allowed())return;const r=solicitacoes.find(a=>a.id===btn.dataset.crmBooking);if(r)window.dispatchEvent(new CustomEvent('bolhas:crm-vinculo',{detail:r}));});

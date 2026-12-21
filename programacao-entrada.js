import {supabase,state,notify,esc,today,refresh} from './app.js?v=322';

import {choosePackage} from './pacotes-v31-core.js?v=322';
const byId=id=>document.getElementById(id);
const plusDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const pretty=iso=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'full',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));
const labels={tutor_cancelou:'Tutor cancelou',nao_compareceu:'Não compareceu',coleta_nao_realizada:'Coleta não realizada',outro:'Outro'};
const porteLabels={pequeno:'Pequeno',medio:'Médio',grande:'Grande'};
const speciesLabel=r=>r.especie==='gato'?'Gato':r.especie==='cachorro'?'Cachorro':'Não informada';
const breedLabel=r=>r.raca||'Não informada';
const transportLabel=r=>r.transporte_bolhas===true?'Sim · Bolhas & Latidos':r.transporte_bolhas===false?'Não · Tutor':'Não informado';
const serviceName=id=>state.services.find(s=>s.id===id)?.nome||'Serviço cadastrado';
const additionalNames=ids=>(ids||[]).map(id=>state.additionalCatalog.find(x=>x.id===id)?.nome||'Adicional indisponível').join(', ')||'Nenhum';
const packageOptions='<option value="">Selecione</option><option value="sim">Sim</option><option value="nao">Não</option>';
const packageLabel=a=>a?.pacote_pre_pago===true?'Sim':a?.pacote_pre_pago===false?'Não':'Não informado';
const manejoOptions='<option value="">Selecione o manejo</option><option value="nao_se_aplica">Não se aplica</option><option value="ansioso">Pet Ansioso</option><option value="agressivo">Pet Agressivo</option><option value="idoso">Pet Idoso</option>';
let bookings=[],reservas=new Map(),busy=false,refreshing=false;
const preSelections=new Map();
function plannedRows(r){
 const service=serviceName(r.servico_id);
 const norm=service.toLocaleLowerCase('pt-BR');
 const primary=norm.includes('banho')&&norm.includes('tosa')?
 [{key:'principal:1',nome:'Banho'},{key:'principal:2',
   nome:norm.includes('máquina')||norm.includes('maquina')?'Tosa na Máquina':
    norm.includes('tesoura')?'Tosa na Tesoura':norm.includes('higi')?'Tosa Higiênica':'Tosa'}]:
 [{key:'principal:1',nome:service}];
 const extras=(r.adicionais||[]).map(id=>({key:'adicional:'+id,
   nome:state.additionalCatalog.find(a=>a.id===id)?.nome||'Adicional'}));
 return '<div class="v23-entry-plan"><h3>Profissionais previstos por atividade (opcional)</h3>'
   +[...primary,...extras].map(stage=>
    '<div class="v23-plan-item"><strong>'+esc(stage.nome)+'</strong><div class="v23-person-grid">'
    +state.professionals.filter(p=>p.ativo).map(p=>
      '<label class="v23-person"><input data-v23-preplan="'+esc(r.programacao_id)+'"'
      +' data-v23-plan-key="'+esc(stage.key)+'" type="checkbox" value="'+esc(p.id)+'"'
      +(preSelections.get(r.programacao_id+':'+stage.key)?.includes(p.id)?' checked':'')+'>'
      +'<span>'+esc(p.sigla)+' · '+esc(p.nome)+'</span></label>').join('')
    +'</div></div>').join('')+'</div>';
}

function permitted(){return state.role==='admin'||state.role==='operacional'}
function datePicker(){
  const el=byId('programacaoEntradaData');
  const t=today(),max=plusDays(t,30);
  el.min=t;el.max=max;
  if(!el.value || el.value<t || el.value>max)el.value=t;
  return el.value;
}
function addressOf(r){
  if(r.transporte_bolhas===false)return 'Não solicitado · transporte por conta do tutor';
  if(!r.rua&&!r.cep)return 'Não informado';
  return [r.rua+(r.numero?', '+r.numero:''),r.complemento,r.bairro,
    (r.cidade||'')+(r.uf?' / '+r.uf:''),r.cep?'CEP '+r.cep.slice(0,5)+'-'+r.cep.slice(5):'']
    .filter(Boolean).join(' · ');
}
async function loadBookings(){
  if(!permitted() || refreshing || busy)return;
  refreshing=true;
  const day=datePicker();
  try{
    const [{data,error},reserve]=await Promise.all([supabase.rpc('listar_programacao_entrada_v3',{p_data:day}),supabase.rpc('p31_reservas',{p_data:day})]);
    if(error)throw error;if(reserve.error)throw reserve.error;reservas=new Map((reserve.data||[]).map(r=>[r.agendamento_id,r]));
    if(byId('programacaoEntradaData').value!==day)return;
    bookings=data||[];
    render(day);
  }catch(e){
    byId('programacaoEntradaList').innerHTML='<div class="empty">Não foi possível carregar a programação.</div>';
    notify('Programação: '+e.message,'error');
  }finally{refreshing=false;}
}
function render(day=datePicker()){
  const current=day===today();
  const summary=bookings.reduce((a,b)=>{a[b.status]=(a[b.status]||0)+1;return a;},{});
  byId('preentradaNotice').textContent=
    (current?'Hoje · ':'Prévia futura · ')+pretty(day)+
    ' · '+(summary.programado||0)+' aguardando entrada, '+
    (summary.entrada_realizada||0)+' entrada(s) confirmada(s), '+
    (summary.recusado||0)+' recusa(s).'+
    (current?' Confira a chegada e registre a decisão no cartão.':' Ações liberadas somente no dia.');
  if(!bookings.length){
    byId('programacaoEntradaList').innerHTML=
      '<div class="empty">Nenhum agendamento aprovado para esta data.</div>';
    return;
  }
  byId('programacaoEntradaList').innerHTML=bookings.map(r=>{
    let badge='';
    const tone=r.status==='recusado'?'danger':'success';
    const statusText=r.status==='programado'?'Aprovado · Pré-cadastrado':r.status==='entrada_realizada'?'Entrada confirmada':'Recusado';
    badge='<span class="tag farol-tag status-'+tone+'"><span class="farol-dot" aria-hidden="true"></span>'+statusText+'</span>';
    let footer='';const reserved=reservas.get(r.solicitacao_id);
    if(r.status==='programado' && current){
      footer='<div class="preentrada-actions">'
        +'<label class="preentrada-manejo-label">Manejo especial (somente informativo)'
        +'<select data-checkin-manejo="'+esc(r.programacao_id)+'" required>'+manejoOptions+'</select></label>'
        +'<label class="preentrada-manejo-label">Utilizou pacote pré-pago? (obrigatório)'
        +'<select data-checkin-pacote="'+esc(r.programacao_id)+'" required'+(reserved?' disabled':'')+'>'+(reserved?'<option value="sim" selected>Sim — sessão reservada</option>':packageOptions)+'</select></label>'+
        plannedRows(r)+
        '<button type="button" class="btn btn-primary" data-checkin="'+esc(r.programacao_id)+'">✓ Dar entrada</button>'+
        '<button type="button" class="btn btn-danger" data-open-reject="'+esc(r.programacao_id)+'">Recusar atendimento</button>'+
        '</div><div class="reject-form" data-reject-form="'+esc(r.programacao_id)+'" hidden>'+
        '<label>Justificativa da recusa <b>*</b></label>'+
        '<select data-reject-reason="'+esc(r.programacao_id)+'"><option value="">Selecione o motivo</option>'+
        '<option value="tutor_cancelou">Tutor cancelou</option>'+
        '<option value="nao_compareceu">Não compareceu</option>'+
        '<option value="coleta_nao_realizada">Coleta não realizada</option>'+
        '<option value="outro">Outro</option></select>'+
        '<div data-reject-other="'+esc(r.programacao_id)+'" hidden>'+
        '<label>Detalhe da justificativa <b>*</b> <small>(até 200 caracteres)</small></label>'+
        '<textarea rows="3" maxlength="200" data-reject-note="'+esc(r.programacao_id)+'" placeholder="Descreva o motivo"></textarea>'+
        '<small class="counter"><span data-reject-length="'+esc(r.programacao_id)+'">0</span>/200</small></div>'+
        '<div class="preentrada-actions">'+
        '<button type="button" class="btn btn-danger" data-confirm-reject="'+esc(r.programacao_id)+'">Confirmar recusa</button>'+
        '<button type="button" class="btn btn-outline" data-close-reject="'+esc(r.programacao_id)+'">Voltar</button>'+
        '</div></div>';
    }else if(r.status==='programado'){
      footer='<div class="preentrada-info">Pré-cadastro disponível para conferência. Entrada e recusa liberadas em '+esc(pretty(day))+'.</div>';
    }else if(r.status==='entrada_realizada'){
      const recorded=state.attendances.find(a=>a.id===r.atendimento_id||a.agendamento_id===r.solicitacao_id);
      footer='<div class="preentrada-info">Entrada realizada. Pacote pré-pago: <b>'+esc(packageLabel(recorded))+'</b>. Animal enviado para a fila do prestador.</div>';
    }else{
      footer='<div class="preentrada-info"><strong>Recusa:</strong> '+esc(labels[r.motivo_recusa]||'Outro')+
        (r.justificativa_outro?' · '+esc(r.justificativa_outro):'')+'</div>';
    }
    return '<article class="preentrada-card farol-card farol-'+tone+'">'+
      '<div class="preentrada-card-head"><strong>'+esc(r.pet_nome)+'</strong>'+badge+'</div>'+
      '<div class="preentrada-detail"><b>Tutor:</b> '+esc(r.tutor_nome)+'</div>'+
      '<div class="preentrada-detail"><b>Porte:</b> '+esc(porteLabels[r.porte]||r.porte)+' · <b>Serviço:</b> '+esc(serviceName(r.servico_id))+'</div>'+
      '<div class="preentrada-detail"><b>Espécie:</b> '+esc(speciesLabel(r))+' · <b>Raça:</b> '+esc(breedLabel(r))+'</div>'+
      '<div class="preentrada-detail"><b>Transporte:</b> '+esc(transportLabel(r))+'</div>'+
      '<div class="preentrada-detail"><b>Pelagem:</b> '+esc(r.pelagem||'Não informada')+'</div>'+
      '<div class="preentrada-detail"><b>Adicionais:</b> '+esc(additionalNames(r.adicionais))+'</div>'+
      '<div class="preentrada-detail"><b>Data:</b> '+esc(pretty(day))+'</div>'+
      '<div class="preentrada-detail"><b>Endereço:</b> '+esc(addressOf(r))+'</div>'+(reserved?'<div class="p31-reserved">Sessão reservada: '+esc(reserved.pacote)+'</div>':'')+footer+'</article>';
  }).join('');
}
async function checkin(id){
  if(busy || datePicker()!==today())return notify('A entrada somente pode ser registrada na data agendada.','error');
  const r=bookings.find(x=>x.programacao_id===id);
  if(!r || r.status!=='programado')return;
  const manejo=byId('programacaoEntradaList').querySelector('[data-checkin-manejo="'+id+'"]')?.value;
  const pacoteValue=byId('programacaoEntradaList').querySelector('[data-checkin-pacote="'+id+'"]')?.value;
  if(!manejo){notify('Selecione o manejo especial (ou Não se aplica) para registrar a entrada.','error');return;}
  if(!['sim','nao'].includes(pacoteValue)){
    notify('Informe se este atendimento utiliza pacote pré-pago (Sim ou Não).','error');return;
  }
  if(!confirm('Confirmar a chegada de '+r.pet_nome+' e enviar para a fila de espera?'))return;
  busy=true;
  try{
    const choice=reservas.has(r.solicitacao_id)?{pet:null,ciclo:null}:await choosePackage(supabase,{booking:r.solicitacao_id},'Vincular serviço à entrada');
    if(!choice)return;
    const {data:registroId,error}=await supabase.rpc('p31_checkin',{
      p_programacao:id,p_manejo:manejo,p_legado:pacoteValue==='sim',p_pet:choice.pet,p_ciclo:choice.ciclo
    });
    if(error)throw error;
    // A entrada é definitiva; eventual falha no planejamento não apaga o registro.
    try{
      const {data:created,error:etapaErr}=await supabase.from('atendimento_etapas')
        .select('id,tipo,ordem,adicional_id').eq('atendimento_id',registroId);
      if(etapaErr)throw etapaErr;
      for(const e of created||[]){
        const key=e.tipo==='principal'?'principal:'+e.ordem:'adicional:'+e.adicional_id;
        const selected=preSelections.get(id+':'+key)||[];
        if(selected.length){
          const {error:planErr}=await supabase.rpc('planejar_etapa_v23',{p_etapa_id:e.id,p_profissionais:selected});
          if(planErr)throw planErr;
        }
      }
      for(const key of [...preSelections.keys()])if(key.startsWith(id+':'))preSelections.delete(key);
      notify('Entrada confirmada e atividades encaminhadas à fila.','success');
    }catch(planErr){notify('Entrada confirmada, mas o planejamento precisa ser revisado: '+planErr.message,'error');}
    await refresh();
  }catch(e){notify('Não foi possível registrar a entrada: '+e.message,'error');}
  finally{busy=false;await loadBookings();}
}
async function reject(id){
  if(busy || datePicker()!==today())return notify('A recusa operacional só pode ser registrada no dia agendado.','error');
  const r=bookings.find(x=>x.programacao_id===id);
  if(!r || r.status!=='programado')return;
  const root=byId('programacaoEntradaList');
  const select=root.querySelector('[data-reject-reason="'+id+'"]');
  const motive=select?.value||'';
  const detail=root.querySelector('[data-reject-note="'+id+'"]')?.value.trim()||'';
  if(!labels[motive])return notify('Selecione a justificativa da recusa.','error');
  if(motive==='outro' && (!detail||detail.length>200))
    return notify('Descreva a justificativa Outro (até 200 caracteres).','error');
  if(!confirm('Recusar o atendimento programado de '+r.pet_nome+'? A justificativa ficará registrada.'))return;
  busy=true;
  try{
    const {error}=await supabase.rpc('recusar_entrada_programada',{
      p_programacao_id:id,p_motivo:motive,p_outro:motive==='outro'?detail:null
    });
    if(error)throw error;
    notify('Recusa registrada com justificativa.','success');
  }catch(e){notify('Não foi possível registrar a recusa: '+e.message,'error');}
  finally{busy=false;await loadBookings();}
}
const container=byId('programacaoEntradaList');
container.addEventListener('click',event=>{
  const check=event.target.closest('[data-checkin]');
  if(check)return checkin(check.dataset.checkin);
  const open=event.target.closest('[data-open-reject]');
  const close=event.target.closest('[data-close-reject]');
  if(open || close){
    const id=open?.dataset.openReject||close.dataset.closeReject;
    const form=container.querySelector('[data-reject-form="'+id+'"]');
    if(form)form.hidden=Boolean(close);
    return;
  }
  const rejectBtn=event.target.closest('[data-confirm-reject]');
  if(rejectBtn)reject(rejectBtn.dataset.confirmReject);
});
container.addEventListener('change',event=>{
  const planned=event.target.closest('[data-v23-preplan]');
  if(planned){
    const k=planned.dataset.v23Preplan+':'+planned.dataset.v23PlanKey;
    const ids=[...container.querySelectorAll('[data-v23-preplan="'+planned.dataset.v23Preplan+'"][data-v23-plan-key="'+planned.dataset.v23PlanKey+'"]:checked')].map(x=>x.value);
    preSelections.set(k,ids);
    return;
  }
  const sel=event.target.closest('[data-reject-reason]');
  if(!sel)return;
  const id=sel.dataset.rejectReason;
  const other=container.querySelector('[data-reject-other="'+id+'"]');
  if(other)other.hidden=sel.value!=='outro';
});
container.addEventListener('input',event=>{
  const txt=event.target.closest('[data-reject-note]');
  if(!txt)return;
  const counter=container.querySelector('[data-reject-length="'+txt.dataset.rejectNote+'"]');
  if(counter)counter.textContent=String(txt.value.length);
});
byId('programacaoEntradaData').addEventListener('change',()=>{datePicker();loadBookings();});
document.querySelectorAll('[data-page="entrada"]').forEach(button=>
  button.addEventListener('click',()=>queueMicrotask(()=>{if(permitted())loadBookings();}))
);
window.addEventListener('bolhas:authenticated',()=>{if(permitted())loadBookings();});
supabase?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){bookings=[];byId('programacaoEntradaList').innerHTML='';}});
setInterval(()=>{if(permitted() && !byId('page-entrada').hidden)loadBookings();},30000);
datePicker();
if(permitted() && !byId("page-entrada").hidden)loadBookings();

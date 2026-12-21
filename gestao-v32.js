import {supabase,state,today,esc,notify,fetchAllRows,refresh} from './app.js?v=320';
import {makeModel,aggregate,labels,plusDays} from './gestao-v32-core.js?v=320';
import {makeXlsx,makePdf,downloadBookingFile} from './agendamento-export.js?v=320';

const $=id=>document.getElementById(id);
const root=$('managerDashboard');
const number=n=>new Intl.NumberFormat('pt-BR').format(n);
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
const dur=n=>n===null?'—':n>=60?Math.floor(n/60)+'h '+(n%60)+'m':n+' min';
const date=d=>d?d.split('-').reverse().join('/'):'—';
const stamp=v=>v?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(v)):'—';
const fields={tutor:'Tutor / cliente',pet:'Pet',professional:'Profissional',service:'Serviço principal',extra:'Serviço adicional',species:'Espécie',size:'Porte',breed:'Raça',transport:'Transporte',package:'Pacote',status:'Status do atendimento'};
const control=(key,label)=>'<label>'+label+'<select id="g32-'+key+'" data-g32-field="'+key+'"><option value="">Todos</option></select></label>';
root.innerHTML=`<div class="g32-heading"><div><h2>Visão gerencial</h2><p>Desempenho da operação, relacionamento e consumo de serviços.</p></div><button type="button" class="g32-button" id="g32-refresh">↻ Atualizar dados</button></div>
 <section class="g32-surface g32-filters" aria-label="Filtros gerenciais">
 <div class="g32-filter-header"><h3>Filtros</h3><button type="button" class="g32-link" id="g32-clear">Limpar filtros</button></div>
 <div class="g32-filter-grid">
 <label>Período<select id="g32-period"><option value="today">Hoje</option><option value="7">Últimos 7 dias</option><option value="30" selected>Últimos 30 dias</option><option value="month">Este mês</option><option value="future">Próximos 30 dias</option><option value="all">Todo o histórico</option><option value="custom">Personalizado</option></select></label>
 <label>De<input id="g32-from" type="date"></label><label>Até<input id="g32-to" type="date"></label>
 ${['tutor','pet','professional','service'].map(k=>control(k,fields[k])).join('')}
 </div><details class="g32-more" id="g32-more"><summary>Mais filtros</summary><div class="g32-filter-grid">${['extra','species','size','breed','transport','package','status'].map(k=>control(k,fields[k])).join('')}</div></details>
 <p class="g32-filter-summary" id="g32-scope" role="status" aria-live="polite"></p><p class="g32-warning" id="g32-warning" hidden role="status"></p></section>
 <div id="g32-kpis" class="g32-metrics" aria-live="polite"></div>
 <div class="g32-overview-grid"><section class="g32-surface"><div class="g32-section-head"><div><h3>Evolução da operação</h3><p>Entradas e conclusões por período · selecione uma barra para detalhar.</p></div></div><div class="g32-legend"><span><i class="g32-entry"></i> Entradas</span><span><i class="g32-done"></i> Conclusões</span></div><div id="g32-trend" class="g32-trend"></div></section>
 <section class="g32-surface g32-operational"><h3>Organização da operação</h3><p class="g32-muted">Fila atual (sem filtro de período)</p><div id="g32-queue"></div><hr><h4>Agendamentos por data do serviço</h4><div id="g32-bookings"></div><hr><h4>Pacotes e transporte</h4><div id="g32-consume"></div></section></div>
 <section class="g32-surface g32-financial"><div class="g32-section-head"><div><h3>Indicadores financeiros</h3><p>Valores de referência e recebimentos são conceitos distintos. Ao filtrar profissional, os valores são integrais dos atendimentos vinculados, não rateios ou comissões.</p></div><button class="g32-link" type="button" data-g32-open="financeiro">Abrir financeiro ›</button></div><div id="g32-money" class="g32-three"></div></section>
 <div class="g32-charts" id="g32-ranks"></div>
 <section class="g32-surface g32-records"><div class="g32-section-head"><div><h3>Atendimentos filtrados</h3><p>Registros com entrada, início ou conclusão no período.</p></div><div class="g32-actions"><button type="button" class="g32-button" id="g32-xlsx">Excel</button><button type="button" class="g32-button" id="g32-pdf">PDF</button></div></div>
 <div class="table-scroll"><table><thead><tr><th>Entrada</th><th>Tutor</th><th>Pet</th><th>Serviço</th><th>Profissional(is)</th><th>Status</th><th>Execução</th><th>Pacote</th><th>Transporte</th></tr></thead><tbody id="g32-table"></tbody></table></div><div class="g32-pagination"><span id="g32-page-info"></span><div><button type="button" class="g32-button" id="g32-prev">‹ Anterior</button><button type="button" class="g32-button" id="g32-next">Próxima ›</button></div></div></section>`;
const rankTitles={service:['Serviços mais utilizados','Atendimentos concluídos'],professional:['Atividades por profissional','Etapas concluídas por executor; legados contam como um atendimento'],tutor:['Clientes mais atendidos','Atendimentos concluídos'],pet:['Pets mais atendidos','Atendimentos concluídos'],extra:['Adicionais mais utilizados','Adicionais dos atendimentos concluídos'],species:['Espécies atendidas','Atendimentos concluídos'],size:['Portes mais atendidos','Atendimentos concluídos'],breed:['Raças mais atendidas','Atendimentos concluídos']};
const filterKey={service:'service',professional:'professional',tutor:'tutor',pet:'pet',extra:'extra',species:'species',size:'size',breed:'breed'};
let extra={},available={},model=null,result=null,page=0,loadedAt=0,loading=false,generation=0,loadErrors=[];
const visible=()=>state.role==='admin'&&state.page==='admin'&&!$('admin-gerencial').hidden&&!$('appShell').hidden;
const currentFilters=()=>Object.fromEntries([['from',$('g32-from').value],['to',$('g32-to').value],...Object.keys(fields).map(k=>[k,$('g32-'+k).value])]);
function setPeriod(){
 const d=today(),p=$('g32-period').value;
 if(p==='custom')return;
 $('g32-from').value=p==='all'?'':p==='month'?d.slice(0,7)+'-01':p==='future'?d:plusDays(d,-(p==='today'?0:Number(p)-1));
 $('g32-to').value=p==='all'?'':p==='future'?plusDays(d,30):d;
}
setPeriod();
const options=(key,values)=>{
 const el=$('g32-'+key),prev=el.value;
 const arr=[...values].sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'pt-BR'));
 el.innerHTML='<option value="">Todos</option>'+arr.map(([k,l])=>'<option value="'+esc(k)+'">'+esc(l)+'</option>').join('');
 if([...el.options].some(x=>x.value===prev))el.value=prev;
};
function renderOptions(){
 options('tutor',model.tutorOptions);
 const tutor=$('g32-tutor').value;
 options('pet',[...model.petOptions].filter(([,x])=>!tutor||tutor===x.tutorKey).map(([k,x])=>[k,x.label]));
 options('professional',[...model.staff].map(([k,v])=>[k,v.nome]));
 options('service',[...model.services].map(([k,v])=>[k,v.nome]));
 options('extra',[...model.extras].map(([k,v])=>[k,v.nome]));
 for(const [k,d] of [['species','especie'],['size','porte'],['transport','transporte'],['package','pacote'],['status','status']])options(k,Object.entries(labels[d]));
 options('breed',[...new Set([...model.rows,...model.bookings].map(r=>r.raca))].map(x=>[x,x]));
}
function rebuild(){
 if(!visible())return;
 model=makeModel({...state,...extra,available});renderOptions();render();
}
const requests=[
 ['tutores','crm_tutores','id,nome','id'],['pets','crm_pets','id,tutor_id,nome','id'],
 ['bookings','solicitacoes_agendamento','id,tutor_nome,pet_nome,crm_pet_id,crm_ciclo_pacote_id,servico_id,especie,porte,raca,adicionais,transporte_bolhas,data_desejada,status','id'],
 ['programacao','programacao','id,solicitacao_id,data_programada,status','id'],
 ['values','producao_valores','atendimento_id,valor_referencia_centavos,cobertura','atendimento_id'],
 ['payments','financeiro_pagamentos','id,atendimento_id,valor_centavos,recebido_em,status','id'],
 ['uses','crm_usos_pacotes','id,agendamento_id,atendimento_id,data_servico,status','id']
];
const sectionNames={tutores:'clientes',pets:'pets',bookings:'agendamentos',programacao:'programação',values:'produção',payments:'recebimentos',uses:'pacotes'};
async function load(force=false){
 if(!visible()||!supabase||loading)return;
 if(!force&&Date.now()-loadedAt<60000){rebuild();return;}
 loading=true;const token=generation;const button=$('g32-refresh');button.disabled=true;button.textContent='Atualizando…';
 try{
  const settled=await Promise.all(requests.map(async([key,table,cols,order])=>{try{const r=await fetchAllRows(()=>supabase.from(table).select(cols).order(order));return {key,...r}}catch(error){return {key,error}}}));
  if(token!==generation||state.role!=='admin')return;
  loadErrors=[];for(const r of settled){
    available[r.key]=!r.error;
    if(r.error){delete extra[r.key];loadErrors.push(sectionNames[r.key]);}
    else extra[r.key]=r.data||[];
  }
  loadedAt=Date.now();
  if(available.bookings){const pending=extra.bookings.filter(r=>r.status==='pendente'&&r.data_desejada>=today()).length;for(const id of ['groupBookingCount','bookingTabCount']){const badge=$(id);if(badge){badge.hidden=!pending;badge.textContent=pending;badge.setAttribute('aria-label',pending+' solicitações pendentes');}}}
  rebuild();
 }finally{if(token===generation){loading=false;button.disabled=false;button.textContent='↻ Atualizar dados';}}
}
const metric=(label,value,hint,tone='blue')=>'<article class="g32-metric" data-tone="'+tone+'"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(hint)+'</small></article>';
const item=(label,value)=>'<div class="g32-statline"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';
function render(){
 if(!model||!visible())return;
 const f=currentFilters();const warning=$('g32-warning');
 if(f.from&&f.to&&f.from>f.to){
  warning.hidden=false;warning.textContent='A data inicial precisa ser anterior ou igual à final.';result=null;$('g32-scope').textContent='Ajuste o período para consultar os dados.';for(const id of ['kpis','queue','bookings','consume','money','trend','ranks','table','page-info'])$('g32-'+id).innerHTML='';$('g32-prev').disabled=$('g32-next').disabled=$('g32-xlsx').disabled=$('g32-pdf').disabled=true;return;
 }
 result=aggregate(model,f);const r=result,avail=available;
 warning.hidden=loadErrors.length===0;warning.textContent=loadErrors.length?'Não foi possível consultar: '+loadErrors.join(', ')+'. Indicadores dependentes podem estar indisponíveis; atualize para tentar novamente.':'';
 const active=Object.keys(fields).filter(k=>f[k]).map(k=>fields[k]+': '+$('g32-'+k).selectedOptions[0]?.textContent);
 $('g32-scope').textContent=(f.from||f.to?(f.from?date(f.from):'Início do histórico')+' até '+(f.to?date(f.to):'Último registro'):'Todo o histórico')+' · '+number(r.rows.length)+' atendimento(s)'+(active.length?' · '+active.join(' · '):'')+(loadedAt?'':' · Dados complementares carregando');
 $('g32-kpis').innerHTML=[
  metric('Entradas',number(r.entries.length),'Pela data de entrada','blue'),metric('Concluídos',number(r.done.length),'Pela data de conclusão','teal'),
  metric('Clientes atendidos',number(r.clients),'Identificação disponível','violet'),metric('Pets atendidos',number(r.pets),'Identificações distintas','violet'),
  metric('Espera média',dur(r.wait),'Atendimentos iniciados','amber'),metric('Execução média',dur(r.execution),'Atendimentos concluídos','teal'),
  metric('Tempo total médio',dur(r.total),'Da entrada à conclusão','blue'),metric('Profissionais em atividade',number(r.activeStaff),'Com início ou conclusão de atividade','teal')
 ].join('');
 $('g32-queue').innerHTML=item('Aguardando',number(r.waiting.length))+item('Em execução',number(r.active.length))+item('Clientes com 2+ conclusões no período',number(r.recurring));
 $('g32-bookings').innerHTML=avail.bookings&&avail.programacao?(f.status?'<p class="g32-muted">Remova o filtro de status do atendimento para ver agendamentos.</p>':item('Pendente',number(r.appointmentCounts.pendente||0))+item('Aprovado / aguardando entrada',number(r.appointmentCounts.aprovado||0))+item('Entrada realizada',number(r.appointmentCounts.entrada_realizada||0))+item('Recusado',number((r.appointmentCounts.recusado||0)+(r.appointmentCounts.recusado_entrada||0)))): '<p class="g32-muted">Dados de agendamentos indisponíveis.</p>';
 $('g32-consume').innerHTML=item('Entradas via agendamento',number(r.booked))+item('Transporte Bolhas',number(r.transport))+item('Entradas com pacote informado',number(r.prepaid))+item('Sessões consumidas',avail.uses?number(r.consumed):'—')+item('Sessões reservadas',avail.uses&&avail.bookings?number(r.reserved):'—');
 $('g32-money').innerHTML=metric('Produção de referência',avail.values?money(r.production):'—','Só concluídos com preço de referência completo','blue')+metric('Sem preço de referência completo',avail.values?number(r.unpriced):'—','Concluídos com preço ausente ou parcial','amber')+metric('Ticket médio de referência',avail.values&&r.pricedCount?money(r.production/r.pricedCount):'—','Média dos concluídos com preço completo','violet')+metric('Recebimentos registrados',avail.payments?money(r.received):'—','Pagamentos confirmados na data do recebimento; não inclui pagamentos do SimplesVet','teal');
 const max=Math.max(1,...r.trend.flatMap(x=>[x.entry,x.done]));
 $('g32-trend').innerHTML=r.trend.length?r.trend.map(x=>{
  const caption=r.granularity==='year'?x.key:r.granularity==='month'?x.key.split('-').reverse().join('/'):date(x.key).slice(0,5);
  return '<button type="button" class="g32-trend-row" data-g32-date="'+esc(x.key)+'" title="'+esc(x.key+': '+x.entry+' entradas, '+x.done+' conclusões')+'"><span>'+esc(caption)+'</span><span class="g32-trend-bars"><span><i class="g32-entry" style="width:'+100*x.entry/max+'%"></i><b>'+x.entry+'</b></span><span><i class="g32-done" style="width:'+100*x.done/max+'%"></i><b>'+x.done+'</b></span></span></button>';
 }).join(''):'<p class="g32-empty">Sem entradas ou conclusões no período.</p>';
 $('g32-ranks').innerHTML=Object.entries(rankTitles).map(([key,[title,desc]])=>{
  const list=r.rankings[key],max=Math.max(1,...list.map(x=>x.count));
  return '<section class="g32-surface g32-rank" data-rank="'+key+'"><h3>'+title+'</h3><p class="g32-muted">'+desc+' · selecione para filtrar</p>'+
    (list.length?'<div class="g32-rank-list">'+list.slice(0,8).map(x=>'<button type="button" class="g32-rank-row" data-g32-rank="'+key+'" data-g32-value="'+esc(x.key)+'"><span class="g32-rank-label">'+esc(x.label)+'</span><span class="g32-rank-track"><i style="width:'+(x.count/max*100)+'%"></i></span><strong>'+x.count+'</strong></button>').join('')+'</div>':'<div class="g32-empty">Sem registros no período.</div>')+
    (list.length>8?'<small class="g32-muted">8 de '+list.length+' categorias · use os filtros para consultar as demais.</small>':'')+'</section>';
 }).join('');
 renderTable();
}
const pageSize=25;
const tableRow=r=>[stamp(r.criado_em),r.tutorName,r.petName,r.serviceLabel,r.staffNames.join(', ')||'A definir',labels.status[r.status]||r.status,dur(r.iniciado_em&&r.concluido_em?Math.max(0,Math.round((new Date(r.concluido_em)-new Date(r.iniciado_em))/60000)):null),labels.pacote[r.package],labels.transporte[r.transport]];
function renderTable(){
 if(!result)return;
 const rows=result.rows,max=Math.max(0,Math.ceil(rows.length/pageSize)-1);page=Math.min(page,max);
 $('g32-table').innerHTML=rows.slice(page*pageSize,(page+1)*pageSize).map(r=>'<tr>'+tableRow(r).map((v,i)=>'<td>'+(i===5?'<span class="g32-status" data-state="'+esc(r.status)+'">'+esc(v)+'</span>':esc(v))+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="9" class="g32-empty">Nenhum atendimento corresponde aos filtros.</td></tr>';
 $('g32-page-info').textContent=rows.length?number(page*pageSize+1)+'–'+number(Math.min(rows.length,(page+1)*pageSize))+' de '+number(rows.length):'0 registros';
 $('g32-prev').disabled=page===0;$('g32-next').disabled=page===max;$('g32-xlsx').disabled=$('g32-pdf').disabled=!rows.length;
}
function exportData(format){
 if(!result?.rows.length||state.role!=='admin')return;
 const headers=['Entrada','Tutor','Pet','Serviço','Profissional(is)','Status','Execução','Pacote','Transporte'];
 const rows=result.rows.map(tableRow);
 try{const file=format==='xlsx'?makeXlsx(headers,rows,[22,24,20,30,30,20,15,18,22]):makePdf(headers,rows,[$('g32-scope').textContent], [76,92,80,100,108,71,55,65,75],'Relatório gerencial · Bolhas & Latidos'); downloadBookingFile(file,'bolhas-gestao-'+today()+'.'+format);}
 catch(e){notify('Não foi possível exportar: '+e.message,'error');}
}
root.addEventListener('change',e=>{
 if(e.target.id==='g32-period')setPeriod();
 if(['g32-from','g32-to'].includes(e.target.id))$('g32-period').value='custom';
 if(e.target.id==='g32-tutor'&&model)renderOptions();
 page=0;render();
});
root.addEventListener('click',async e=>{
 const btn=e.target.closest('button');if(!btn)return;
 if(btn.id==='g32-clear'){$('g32-period').value='30';setPeriod();for(const k of Object.keys(fields))$('g32-'+k).value='';if(model)renderOptions();page=0;render();}
 if(btn.id==='g32-refresh'){try{await refresh();await load(true);}catch(e){notify('Não foi possível atualizar: '+e.message,'error');}}
 if(btn.id==='g32-prev'){page--;renderTable();}if(btn.id==='g32-next'){page++;renderTable();}
 if(btn.id==='g32-xlsx')exportData('xlsx');if(btn.id==='g32-pdf')exportData('pdf');
 if(btn.dataset.g32Open)document.querySelector('[data-admin-tab="'+btn.dataset.g32Open+'"]')?.click();
 if(btn.dataset.g32Rank){
   const k=filterKey[btn.dataset.g32Rank],v=btn.dataset.g32Value;
   if(k==='pet'){const tutor=model.petOptions.get(v)?.tutorKey;if(tutor){$('g32-tutor').value=tutor;renderOptions();}}
   const select=$('g32-'+k);if([...select.options].some(o=>o.value===v)){select.value=select.value===v?'':v;if(k==='tutor')renderOptions();if(['extra','species','size','breed'].includes(k))$('g32-more').open=true;page=0;render();}
 }
 if(btn.dataset.g32Date){
  const k=btn.dataset.g32Date;let from=k,to=k;
  if(k.length===4){from=k+'-01-01';to=k+'-12-31';}
  if(k.length===7){from=k+'-01';const d=new Date(from+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);to=d.toISOString().slice(0,10);}
  const f=currentFilters();$('g32-from').value=f.from&&f.from>from?f.from:from;$('g32-to').value=f.to&&f.to<to?f.to:to;$('g32-period').value='custom';page=0;render();
 }
});
const activate=()=>{if(visible()){rebuild();void load();}};
window.addEventListener('bolhas:authenticated',activate);
window.addEventListener('bolhas:refreshed',activate);
window.addEventListener('bolhas:admin-visible',activate);
window.addEventListener('bolhas:admin-tab',e=>{if(e.detail==='gerencial')activate();});
window.addEventListener('bolhas:session-ended',()=>{generation++;loading=false;loadedAt=0;extra={};available={};model=result=null;loadErrors=[];$('g32-refresh').disabled=false;$('g32-refresh').textContent='↻ Atualizar dados';for(const k of Object.keys(fields))$('g32-'+k).innerHTML='<option value="">Todos</option>';for(const id of ['kpis','queue','bookings','consume','money','trend','ranks','table','page-info','scope','warning'])$('g32-'+id).textContent='';for(const id of ['groupBookingCount','bookingTabCount']){const badge=$(id);if(badge){badge.hidden=true;badge.textContent='0';}}});
activate();

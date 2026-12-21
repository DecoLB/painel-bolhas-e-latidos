// Módulo compartilhado pela aplicação e pelo ambiente local com dados fictícios.
// A segurança de produção é aplicada pelas permissões/RLS da migração.
export function mountCRM({db,isAdmin,notify,today,afterChange=async()=>{}}){
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const currency=c=>c==null?'—':(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const dateBr=d=>d?d.split('-').reverse().join('/'):'—';
  const plus=(d,i)=>{let t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+i);return t.toISOString().slice(0,10)};
  const checked=v=>v?' checked':'';
  const options=(rows,value,label,selected)=>rows.map(r=>'<option value="'+esc(r[value])+'"'+(String(r[value])===String(selected)?' selected':'')+'>'+esc(r[label])+'</option>').join('');
  const msg=(e)=>notify(e.message||String(e),'error');
  async function query(q){if(!isAdmin()||!db)throw Error('Acesso não autorizado');const r=await q;if(r.error)throw Error(r.error.message);return r.data;}
  const agendaPanel=$('admin-agenda-config'), cadastroPanel=$('admin-cadastros'), crmPanel=$('admin-crm');
  if(!agendaPanel||!cadastroPanel||!crmPanel)return;
  agendaPanel.innerHTML=`<section class="panel crm-panel"><div class="crm-title"><div><h2>Disponibilidade pública</h2><p>Selecione um dia ou intervalo e libere, bloqueie ou personalize a agenda.</p></div><button type="button" class="btn btn-outline" id="crmAgendaReload">Atualizar</button></div>
    <div class="crm-summary" id="crmAgendaSummary"></div>
    <div class="crm-agenda-toolbar"><div><strong id="crmAgendaMonth">Calendário</strong><small>Selecione uma data para editar</small></div><div class="crm-actions"><button type="button" class="btn btn-outline" id="crmAgendaPrev">‹ Anterior</button><button type="button" class="btn btn-outline" id="crmAgendaToday">Hoje</button><button type="button" class="btn btn-outline" id="crmAgendaNext">Próximo ›</button></div></div>
    <div class="crm-calendar" id="crmAgendaCalendar" aria-live="polite"></div>
    <div class="crm-box crm-date-box"><div class="crm-title"><div><h3>Gerenciar datas</h3><p>Use as ações rápidas para mudar somente a disponibilidade.</p></div><span id="crmSelectedCount" class="crm-selection-count"></span></div>
    <form id="crmDateForm"><div class="crm-form-row"><label>De<input name="inicio" type="date" required></label><label>Até<input name="fim" type="date" required></label></div>
     <div class="crm-agenda-quick"><button type="button" class="btn crm-open" id="crmOpenDates">✓ Liberar seleção</button><button type="button" class="btn crm-close" id="crmCloseDates">⊘ Bloquear seleção</button></div>
     <details class="crm-agenda-detail" id="crmAgendaSettings" open><summary>Configuração das datas selecionadas</summary><div data-rule-fields></div>
       <label class="crm-check"><input name="data_especial" type="checkbox"> Data especial</label><label id="crmSpecialMessageLabel" hidden>Mensagem pública da data especial<textarea name="mensagem_especial" maxlength="400" rows="2" placeholder="Ex.: Feliz Natal! Confira nossos horários especiais."></textarea></label>
       <div class="crm-actions"><button type="submit" class="btn btn-primary">Salvar configurações</button><button type="button" id="crmRestoreWeekly" class="btn btn-outline">Restaurar regra semanal</button></div>
     </details></form></div>
    <details class="crm-box crm-weekly-box"><summary>Configuração semanal padrão</summary><p class="crm-note">Opção avançada: aplica a regra a todas as semanas, exceto datas específicas.</p><form id="crmWeeklyForm"><label>Dia da semana<select name="dia" required><option value="1">Segunda-feira</option><option value="2">Terça-feira</option><option value="3">Quarta-feira</option><option value="4">Quinta-feira</option><option value="5">Sexta-feira</option><option value="6">Sábado</option><option value="7">Domingo</option></select></label><div data-rule-fields></div><button type="submit" class="btn btn-primary">Salvar regra semanal</button></form></details>
    <p class="crm-note">As exceções prevalecem sobre a regra semanal. Bloquear datas ou reduzir capacidade não cancela pedidos existentes. O limite considera pendentes e aprovados; o horário de corte usa o fuso de Brasília. O calendário público mostra até 30 dias à frente.</p></section>`;
  const ruleFields=`<label class="crm-check"><input type="checkbox" name="aberto"> Disponível ao público</label>
  <div class="crm-form-row"><label>Limite de pedidos<input type="number" name="limite" min="1" max="10000" placeholder="Sem limite"></label><label>Antecedência (dias)<input type="number" name="antecedencia" required min="0" max="30" value="1"></label></div>
  <div class="crm-form-row"><label>Horário de corte (opcional)<input name="corte" type="time"></label><label class="crm-check"><input type="checkbox" name="transporte" checked> Transporte disponível</label></div>
  <label>Mensagem de indisponibilidade<textarea name="mensagem" maxlength="400" rows="2" placeholder="Usar mensagem padrão"></textarea></label>`;
  agendaPanel.querySelectorAll('[data-rule-fields]').forEach(n=>n.innerHTML=ruleFields);
  let agenda=[],semanas=[],datas=[],anchor=today(),agendaLoad=0,busyAgenda=false,agendaReady=false;
  const wf=$('crmWeeklyForm'),df=$('crmDateForm');
  function syncSpecial(){const enabled=df.elements.data_especial.checked;$('crmSpecialMessageLabel').hidden=!enabled;df.elements.mensagem_especial.disabled=!enabled;}
  function setRule(form,r={}){const f=form.elements;f.aberto.checked=r.aberto===true;f.limite.value=r.limite??'';f.antecedencia.value=r.antecedencia??1;f.corte.value=r.corte?.slice(0,5)||'';f.transporte.checked=r.transporte!==false;f.mensagem.value=r.mensagem||'';if(f.data_especial){f.data_especial.checked=r.data_especial===true;f.mensagem_especial.value=r.mensagem_especial||'';syncSpecial();}}
  const rule=form=>({aberto:form.elements.aberto.checked,limite:form.elements.limite.value?Number(form.elements.limite.value):null,antecedencia:Number(form.elements.antecedencia.value),corte:form.elements.corte.value||null,transporte:form.elements.transporte.checked,mensagem:form.elements.mensagem.value.trim(),atualizado_em:new Date().toISOString(),...(form.elements.data_especial?{data_especial:form.elements.data_especial.checked,mensagem_especial:form.elements.data_especial.checked?form.elements.mensagem_especial.value.trim():''}:{})});
  const effective=d=>datas.find(r=>r.data===d)||semanas.find(r=>r.dia===(new Date(d+'T12:00:00Z').getUTCDay()||7))||{};
  function highlight(){
    const s=df.elements.inicio.value,e=df.elements.fim.value;
    const count=s&&e&&e>=s?Math.round((new Date(e)-new Date(s))/86400000)+1:0;
    $('crmSelectedCount').textContent=count?count+' data(s) selecionada(s)':'Selecione um período';
    $('crmAgendaCalendar').querySelectorAll('[data-crm-date]').forEach(b=>{const on=count>0&&b.dataset.crmDate>=s&&b.dataset.crmDate<=e;b.classList.toggle('crm-day-selected',on);b.setAttribute('aria-pressed',String(on));});
  }
  function selectDay(d){df.elements.inicio.value=df.elements.fim.value=d;setRule(df,effective(d));highlight();}
  async function loadAgenda(){
    if(!isAdmin()||!db)return;
    const token=++agendaLoad;agendaReady=false;
    try{
      const end=plus(anchor,30);
      const [a,s,d]=await Promise.all([query(db.rpc('crm_disponibilidade_v323',{p_inicio:anchor,p_fim:end})),query(db.from('crm_agenda_semanal').select('*').order('dia')),query(db.from('crm_agenda_datas').select('*').gte('data',anchor).lte('data',end).order('data'))]);
      if(token!==agendaLoad||!isAdmin())return;agenda=a;semanas=s;datas=d;agendaReady=true;
      const labels={disponivel:'Disponível',fechado:'Bloqueado',fora_janela:'Fora da janela',encerrado:'Encerrado',lotado:'Lotado'};
      $('crmAgendaMonth').textContent=dateBr(anchor)+' a '+dateBr(end);$('crmAgendaPrev').disabled=anchor<=today();
      $('crmAgendaSummary').innerHTML=[['Dias configurados como liberados',agenda.filter(r=>r.aberto).length],['Dias bloqueados',agenda.filter(r=>!r.aberto).length],['Pedidos registrados',agenda.reduce((a,r)=>a+Number(r.ocupadas||0),0)]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
      $('crmAgendaCalendar').innerHTML=agenda.map(r=>'<button type="button" class="crm-day '+esc(r.status)+'" data-crm-date="'+esc(r.data)+'" aria-pressed="false"><strong>'+esc(dateBr(r.data).slice(0,5))+'</strong><span>'+esc(labels[r.status]||r.status)+'</span><small>'+esc(r.limite==null?r.ocupadas+' pedidos':r.ocupadas+'/'+r.limite)+' · '+esc(r.origem==='excecao'?'Exceção':'Semana')+'</small>'+(r.corte?'<small>Até '+esc(r.corte.slice(0,5))+'</small>':'')+(r.transporte===false?'<small class="crm-no-transport">Sem transporte</small>':'')+(r.data_especial?'<small class="crm-special-badge">★ Data especial</small>':'')+'</button>').join('');
      setRule(wf,semanas.find(r=>r.dia===Number(wf.elements.dia.value)));
      df.elements.inicio.min=df.elements.fim.min=today();
      if(!df.elements.inicio.value||df.elements.inicio.value<anchor||df.elements.inicio.value>end)selectDay(anchor);else{setRule(df,effective(df.elements.inicio.value));highlight();}
    }catch(e){if(token===agendaLoad){$('crmAgendaCalendar').textContent='Agenda indisponível. Verifique a conexão.';msg(e);}}
  }
  wf.elements.dia.addEventListener('change',()=>setRule(wf,semanas.find(r=>r.dia===Number(wf.elements.dia.value))));
  $('crmAgendaReload').onclick=loadAgenda;$('crmAgendaToday').onclick=()=>{anchor=today();void loadAgenda();};
  $('crmAgendaPrev').onclick=()=>{anchor=[plus(anchor,-31),today()].sort().at(-1);void loadAgenda();};
  $('crmAgendaNext').onclick=()=>{anchor=plus(anchor,31);void loadAgenda();};
  $('crmAgendaCalendar').addEventListener('click',e=>{const b=e.target.closest('[data-crm-date]');if(b)selectDay(b.dataset.crmDate);});
  df.elements.inicio.addEventListener('change',()=>{const k=df.elements.inicio.value;if(k){if(!df.elements.fim.value||df.elements.fim.value<k)df.elements.fim.value=k;if(k<anchor||k>plus(anchor,30)){anchor=k;void loadAgenda();}else setRule(df,effective(k));}highlight();});
  df.elements.fim.addEventListener('change',highlight);df.elements.data_especial.addEventListener('change',syncSpecial);
  function interval(){const start=df.elements.inicio.value,end=df.elements.fim.value;if(!start||!end||start<today()||end<start||end>plus(start,365))throw Error('Informe um intervalo futuro válido de até 366 dias.');return [start,end];}
  async function submitWith(form,fn){const b=form.querySelector('[type="submit"],button:not([type])');if(b)b.disabled=true;try{await fn();}catch(e){msg(e);}finally{if(b)b.disabled=false;}}
  async function savedAgenda(start){if(start&&(start<anchor||start>plus(anchor,30)))anchor=start;notify('Disponibilidade atualizada.','success');await loadAgenda();window.dispatchEvent(new Event('bolhas:agenda-configurada'));}
  async function agendaAction(fn){if(busyAgenda)return;busyAgenda=true;const buttons=[...df.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{await fn();}catch(e){msg(e);}finally{busyAgenda=false;buttons.forEach(b=>b.disabled=false);}}
  function setOpen(aberto){void agendaAction(async()=>{const [start,end]=interval();if(!confirm((aberto?'Liberar':'Bloquear')+' '+(start===end?dateBr(start):dateBr(start)+' a '+dateBr(end))+'? Os demais parâmetros e pedidos existentes serão preservados.'))return;await query(db.rpc('crm_definir_abertura_v323',{p_inicio:start,p_fim:end,p_aberto:aberto}));await savedAgenda(start);});}
  $('crmOpenDates').onclick=()=>setOpen(true);$('crmCloseDates').onclick=()=>setOpen(false);
  wf.onsubmit=e=>{e.preventDefault();void submitWith(wf,async()=>{if(!confirm('Publicar esta regra semanal? Exceções por data continuam prevalecendo.'))return;await query(db.from('crm_agenda_semanal').upsert({dia:Number(wf.elements.dia.value),...rule(wf)}));await savedAgenda();});};
  df.onsubmit=e=>{e.preventDefault();void agendaAction(async()=>{if(!agendaReady)throw Error('Aguarde a consulta das regras da agenda.');const [start,end]=interval();const rows=[];const r=rule(df);for(let d=start;d<=end;d=plus(d,1))rows.push({data:d,...r});if(!confirm('Aplicar as mesmas configurações a '+rows.length+' data(s)? Isso substitui a configuração dessas datas, mantendo os pedidos existentes.'))return;await query(db.from('crm_agenda_datas').upsert(rows));await savedAgenda(start);});};
  $('crmRestoreWeekly').onclick=()=>void agendaAction(async()=>{const [start,end]=interval();if(!confirm('Remover as exceções selecionadas, inclusive mensagens especiais, e voltar à regra semanal?'))return;await query(db.from('crm_agenda_datas').delete().gte('data',start).lte('data',end));await savedAgenda(start);});

  // Cadastros com regras e campos explicitamente definidos; nunca um editor de tabelas arbitrárias.
  let services=[],tutores=[],pets=[],racas=[],grupos=[];
  async function refs(){[services,tutores,pets,racas,grupos]=await Promise.all([
    query(db.from('servicos').select('id,nome,ativo').order('nome')),
    query(db.from('crm_tutores').select('*').order('nome')),
    query(db.from('crm_pets').select('*').order('nome')),
    query(db.from('catalogo_racas').select('*').order('nome')),
    query(db.from('grupos_precificacao').select('*').order('ordem'))
  ]);}
  const f=(key,label,type='text',extra={})=>({key,label,type,...extra});
  const active=f('ativo','Ativo','checkbox');
  const configs={
    produtos:{table:'crm_produtos',title:'Produtos',fields:[f('nome','Nome','text',{required:true,max:120}),f('categoria','Categoria','text',{required:true,max:80}),f('tipo','Tipo','select',{choices:[['revenda','Revenda'],['consumo','Consumo']]}),f('codigo','Código','text',{max:50}),f('preco_centavos','Preço (R$)','money',{required:true}),f('custo_centavos','Custo (R$)','money'),active]},
    pacotes:{table:'crm_modelos_pacotes',title:'Modelos de pacotes',fields:[f('nome','Nome','text',{required:true,max:120}),f('servico_id','Serviço','select',{choices:()=>services.map(r=>[r.id,r.nome])}),f('sessoes','Sessões','number',{required:true,min:1,max:365}),f('validade_dias','Validade (dias)','number',{required:true,min:1,max:3650}),f('preco_centavos','Preço (R$)','money',{required:true}),f('transporte','Inclui transporte','checkbox'),active]},
    colaboradores:{table:'profissionais',title:'Colaboradores',fields:[f('nome','Nome','text',{required:true,max:100}),f('sigla','Sigla','text',{required:true,max:12}),f('crm_funcao','Função','text',{max:100}),f('crm_especialidades','Especialidades','text',{max:300}),active]},
    servicos:{table:'servicos',title:'Serviços',fields:[f('nome','Nome','text',{required:true,max:100}),f('crm_descricao','Descrição','textarea',{max:500}),f('crm_duracao_min','Duração estimada (min)','number',{min:1,max:1440}),active]},
    adicionais:{table:'catalogo_adicionais',title:'Adicionais',fields:[f('nome','Nome','text',{required:true,max:100}),active]},
    racas:{table:'catalogo_racas',title:'Raças',keys:['especie','nome'],fields:[f('nome','Raça','text',{required:true,max:100}),f('especie','Espécie','select',{choices:[['cachorro','Cachorro'],['gato','Gato']]}),active]},
    grupos:{table:'grupos_precificacao',title:'Grupos de preços',keys:['codigo'],fields:[f('codigo','Código','text',{required:true,max:80}),f('nome','Nome','text',{required:true,max:100}),f('criterio','Critério','select',{choices:[['raca','Raça especial'],['porte','Porte'],['especie','Espécie']]}),f('especie','Espécie','select',{choices:[['cachorro','Cachorro'],['gato','Gato']]}),f('ordem','Ordem','number',{min:0,max:999,required:true})]},
    veterinario:{table:'catalogo_veterinario',title:'Veterinário',fields:[f('nome','Nome','text',{required:true,max:120}),f('categoria','Categoria','select',{choices:[['Vacinas','Vacinas'],['Consultas','Consultas'],['Exames','Exames']]}),f('modalidade','Modalidade','select',{choices:[['fixo','Fixo'],['a_partir','A partir de'],['sob_consulta','Sob consulta']]}),f('valor_centavos','Valor (R$)','money'),f('observacao','Observações','textarea',{max:500}),active]},
    tutores:{table:'crm_tutores',title:'Tutores',fields:[f('nome','Nome','text',{required:true,max:120}),f('telefone','Telefone com DDD','tel',{max:20}),f('email','E-mail','email',{max:254}),f('whatsapp_autorizado','Autorização confirmada para contato via WhatsApp','checkbox'),f('observacao','Observação','textarea',{max:500}),active]},
    pets:{table:'crm_pets',title:'Pets',fields:[f('nome','Nome','text',{required:true,max:120}),f('tutor_id','Tutor','select',{choices:()=>tutores.filter(r=>r.ativo).map(r=>[r.id,r.nome+' · '+(r.telefone||'sem telefone')])}),f('especie','Espécie','select',{choices:[['cachorro','Cachorro'],['gato','Gato']]}),f('raca','Raça','select',{choices:()=>racas.filter(r=>r.ativo).map(r=>[r.nome,r.nome+' ('+r.especie+')'])}),f('porte','Porte','select',{choices:[['pequeno','Pequeno'],['medio','Médio'],['grande','Grande']]}),f('pelagem','Pelagem','select',{choices:[['','Não informado'],['curto','Curta'],['medio','Média'],['longo','Longa']]}),f('nascimento','Nascimento','date'),f('observacao','Observação','textarea',{max:500}),active]}
  };
  const catalogKinds=['produtos','adicionais','colaboradores','grupos','pacotes','racas','servicos','veterinario'];
  const peopleKinds=['tutores','pets'];
  function fieldHtml(field,r,locked){const v=r[field.key]??(field.key==='ativo'?true:'');const name=esc(field.key),label=esc(field.label);if(field.type==='checkbox')return '<label class="crm-check"><input type="checkbox" name="'+name+'"'+checked(v)+'> '+label+'</label>';const attrs=(field.required?' required':'')+(locked?' disabled':'');
    if(field.type==='select')return '<label>'+label+'<select name="'+name+'"'+attrs+' required>'+((typeof field.choices==='function'?field.choices():field.choices)||[]).map(([k,l])=>'<option value="'+esc(k)+'"'+(String(k)===String(v)?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
    if(field.type==='textarea')return '<label>'+label+'<textarea name="'+name+'" rows="2" maxlength="'+(field.max||500)+'"'+attrs+'>'+esc(v)+'</textarea></label>';
    const type=field.type==='money'?'number':field.type;let value=field.type==='money'&&v!==''?Number(v)/100:v;
    return '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'"'+attrs+(type==='number'?' min="'+(field.min??0)+'" max="'+(field.type==='money'?1000000:field.max??1000000)+'" step="'+(field.type==='money'?'0.01':'1')+'"':field.max?' maxlength="'+field.max+'"':'')+'></label>';}
  function valueOf(el,field){if(field.type==='checkbox')return el.checked;if(field.type==='money')return el.value===''?null:Math.round(Number(el.value)*100);if(field.type==='number')return el.value===''?null:Number(el.value);if(field.key==='telefone')return el.value.replace(/\D/g,'')||null;return el.value.trim()||null;}
  const panels=new Map();
  function editor(panel,kinds,id,title,description){
    panel.innerHTML='<section class="panel crm-panel"><div class="crm-title"><div><h2>'+title+'</h2><p>'+description+'</p></div></div><nav class="crm-nav">'+[...kinds].sort((a,b)=>configs[a].title.localeCompare(configs[b].title,'pt-BR')).map(k=>'<button type="button" data-crm-kind="'+k+'">'+configs[k].title+'</button>').join('')+'</nav><div class="crm-link-banner" hidden></div><div class="crm-two"><div class="crm-box"><label>Buscar<input type="search" class="crm-search" placeholder="Nome, telefone ou categoria"></label><div class="crm-entity-list"></div></div><div class="crm-box"><h3 class="crm-form-title">Novo cadastro</h3><form class="crm-editor"></form><div class="crm-detail"></div></div></div></section>';
    let k=kinds[0],rows=[],current=null,request=null;
    const list=panel.querySelector('.crm-entity-list'),form=panel.querySelector('.crm-editor'),search=panel.querySelector('.crm-search'),detail=panel.querySelector('.crm-detail'),banner=panel.querySelector('.crm-link-banner');
    function paintList(){let term=search.value.trim().toLowerCase();list.innerHTML='<button type="button" class="btn btn-outline" data-crm-new>Novo cadastro</button>'+rows.filter(r=>[r.nome,r.telefone,r.categoria,r.sigla,r.codigo,r.especie].some(v=>String(v??'').toLowerCase().includes(term))).map(r=>'<button type="button" class="crm-entity" data-crm-record="'+rows.indexOf(r)+'"><span><strong>'+esc(r.nome)+'</strong><small>'+esc(r.telefone||r.categoria||r.sigla||r.especie||r.codigo||'')+'</small></span><small>'+ (r.ativo===false?'Inativo':r.preco_centavos!=null?currency(r.preco_centavos):'')+'</small></button>').join('');}
    function paintForm(r=null){current=r;const c=configs[k];panel.querySelector('.crm-form-title').textContent=(r?'Editar':'Novo')+' · '+c.title;form.innerHTML=c.fields.map(field=>fieldHtml(field,r||{},!!r&&(c.keys||[]).includes(field.key))).join('')+'<button class="btn btn-primary">Salvar cadastro</button>';detail.innerHTML='';
      if(k==='pets'){
       if(request&&r)detail.innerHTML='<button type="button" class="btn btn-outline" data-crm-link-pet>Vincular este pet à solicitação</button>';
       if(r&&!request)void history(r);
      }
      if(k==='racas'&&r?.especie==='cachorro')void breedGroup(r);
    }
    async function history(r){try{const [a,b]=await Promise.all([query(db.from('solicitacoes_agendamento').select('id,data_desejada,status').eq('crm_pet_id',r.id).order('data_desejada',{ascending:false}).limit(50)),query(db.from('atendimentos').select('id,status,criado_em').eq('crm_pet_id',r.id).order('criado_em',{ascending:false}).limit(50))]);if(current!==r)return;detail.innerHTML='<h3>Histórico vinculado disponível</h3><p class="crm-note">Últimos 50 agendamentos e 50 atendimentos vinculados; os registros anteriores permanecem na base.</p>'+a.map(x=>'<p>'+esc(dateBr(x.data_desejada))+' · Agendamento '+esc(x.status)+'</p>').join('')+b.map(x=>'<p>'+esc(new Date(x.criado_em).toLocaleDateString('pt-BR'))+' · Atendimento '+esc(x.status)+'</p>').join('')+(!a.length&&!b.length?'<p>Nenhum registro vinculado.</p>':'');}catch(e){msg(e);}}
    async function breedGroup(r){try{const mappings=await query(db.from('racas_grupos_precificacao').select('*').eq('especie',r.especie).eq('raca',r.nome));if(current!==r)return;detail.innerHTML='<h3>Tabela especial aplicada</h3><label>Grupo<select class="crm-breed-group"><option value="">Usar tabela geral do porte</option>'+options(grupos.filter(x=>x.especie==='cachorro'&&x.criterio==='raca'),'codigo','nome',mappings[0]?.grupo_codigo)+'</select></label><button type="button" class="btn btn-outline" data-crm-save-group>Salvar associação</button>';}catch(e){msg(e);}}
    async function load(next=k){if(!isAdmin()||!db)return;k=next;try{await refs();rows=await query(db.from(configs[k].table).select('*').order('nome').limit(1000));panel.querySelectorAll('[data-crm-kind]').forEach(x=>x.classList.toggle('active',x.dataset.crmKind===k));paintList();paintForm();}catch(e){list.textContent='Não foi possível carregar os cadastros.';msg(e);}}
    panel.addEventListener('click',async e=>{let b=e.target.closest('button');if(!b)return;
      if(b.dataset.crmKind){search.value='';await load(b.dataset.crmKind);}
      if('crmNew' in b.dataset)paintForm();
      if('crmRecord' in b.dataset)paintForm(rows[Number(b.dataset.crmRecord)]);
      if('crmLinkPet' in b.dataset&&request&&current){try{if(!confirm('Confirmar que '+current.nome+' pertence à solicitação de '+request.tutor_nome+'?'))return;await query(db.rpc('crm_vincular_pet',{p_solicitacao:request.id,p_pet:current.id}));request=null;banner.hidden=true;notify('Pet vinculado ao agendamento.','success');window.dispatchEvent(new Event('bolhas:agenda-configurada'));paintForm(current);}catch(e){msg(e);}}
      if('crmSaveGroup' in b.dataset&&current){try{let group=detail.querySelector('select').value;const id={especie:current.especie,raca:current.nome};if(group)await query(db.from('racas_grupos_precificacao').upsert({...id,grupo_codigo:group}));else await query(db.from('racas_grupos_precificacao').delete().eq('especie',id.especie).eq('raca',id.raca));notify('Associação atualizada.','success');await afterChange();}catch(e){msg(e);}}
    });
    search.oninput=paintList;
    form.onsubmit=e=>{e.preventDefault();void submitWith(form,async()=>{const c=configs[k],data={};for(const field of c.fields)if(!form.elements[field.key].disabled)data[field.key]=valueOf(form.elements[field.key],field);
      if(k==='tutores'){if(data.telefone&&!/^[1-9][0-9]{9,10}$/.test(data.telefone))throw Error('Informe telefone com DDD (10 ou 11 dígitos).');if(data.whatsapp_autorizado&&!data.telefone)throw Error('Telefone obrigatório para autorizar WhatsApp.');data.consentimento_em=data.whatsapp_autorizado?(current?.whatsapp_autorizado&&current.telefone===data.telefone?current.consentimento_em:new Date().toISOString()):null;}
      if(k==='pets'&&!racas.some(r=>r.especie===data.especie&&r.nome===data.raca&&r.ativo))throw Error('Selecione raça compatível com a espécie.');
      if(k==='racas'&&current?.especie==='gato'&&current?.nome==='Gato/Felino'&&data.ativo===false)throw Error('A raça padrão felina é necessária à operação.');
      if(k==='veterinario'&&data.modalidade!=='sob_consulta'&&data.valor_centavos===null)throw Error('Informe um valor.');
      if(k==='grupos'&&current&&['porte_p','porte_m','porte_g','felino'].includes(current.codigo)){if(data.criterio!==current.criterio||data.especie!==current.especie)throw Error('O grupo padrão não pode mudar de critério ou espécie.');}
      if(current){let q=db.from(c.table).update(data);for(const key of c.keys||['id'])q=q.eq(key,current[key]);await query(q);}else await query(db.from(c.table).insert(data));
      notify('Cadastro salvo.','success');await load();await afterChange();
    });};
    panels.set(id,{load,setRequest:async r=>{request=r;banner.hidden=false;banner.innerHTML='<strong>Vincular solicitação:</strong> '+esc(r.tutor_nome)+' · '+esc(r.pet_nome)+' · '+esc(r.telefone_tutor||'sem telefone')+'<p>Localize ou cadastre o tutor e o pet após confirmar a identidade. Depois selecione o pet e clique em Vincular.</p>';await load('pets');}});
  }
  // Ficha única: busca de tutor e seus pets, sem trocar de aba.
  function peopleEditor(panel){
    panel.innerHTML=`<section class="panel crm-panel crm-person-v323"><div class="crm-title"><div><h2>Clientes e pets</h2><p>Pesquise por tutor, telefone ou pet. Gerencie toda a família na mesma ficha.</p></div><button type="button" class="btn btn-primary" id="crmNewTutor">+ Novo tutor e pet</button></div>
      <div id="crmPeopleBanner" class="crm-link-banner" hidden></div>
      <div class="crm-person-layout"><aside class="crm-box"><label>Buscar tutor ou pet<input type="search" id="crmPeopleSearch" placeholder="Nome do tutor, telefone ou nome do pet"></label><label class="crm-check"><input type="checkbox" id="crmShowInactivePeople"> Exibir tutores inativos</label><div id="crmPeopleCount" class="crm-note" role="status"></div><div id="crmPeopleList" class="crm-entity-list"></div></aside>
      <div class="crm-person-content"><div class="crm-box"><h3 id="crmTutorTitle">Novo tutor e pet</h3><form id="crmTutorForm"></form></div><section class="crm-box" id="crmPetsSection" hidden><div class="crm-title"><div><h3>Pets do tutor</h3><p>Adicione, edite ou inative os pets sem perder o histórico.</p></div><button type="button" class="btn btn-outline" id="crmAddPet">+ Adicionar pet</button></div><div id="crmPetList" class="crm-pet-list"></div><div id="crmPetEditor" hidden><h3 id="crmPetTitle">Novo pet</h3><form id="crmPetForm"></form></div><div id="crmPetHistory" class="crm-detail"></div></section></div></div></section>`;
    const list=$('crmPeopleList'),search=$('crmPeopleSearch'),tf=$('crmTutorForm'),pf=$('crmPetForm'),banner=$('crmPeopleBanner');
    let selected=null,editing=null,request=null,seq=0,historySeq=0;
    const sortName=(a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR',{sensitivity:'base'})||String(a.id).localeCompare(String(b.id));
    const tutorFields=configs.tutores.fields,petFields=configs.pets.fields.filter(x=>!['tutor_id','ativo'].includes(x.key));
    function prefixed(fields,values,prefix){return fields.map(field=>fieldHtml({...field,key:prefix+field.key,choices:field.key==='pelagem'?[['','Não informado'],['curto','Curta'],['medio','Média'],['longo','Longa']]:field.choices},{[prefix+field.key]:values[field.key]??(field.key==='ativo'?true:'')},false)).join('');}
    function petHtml(p={},prefix='p_'){
      const breed=racas.filter(x=>x.especie===(p.especie||'cachorro')&&(x.ativo||x.nome===p.raca)).sort(sortName);
      return prefixed(petFields.map(field=>field.key==='raca'?{...field,choices:[['','Selecione a raça'],...breed.map(x=>[x.nome,x.nome])]}:field),{especie:'cachorro',porte:'pequeno',...p},prefix).replace(/(<select name="p_pelagem"[^>]*?) required>/,'$1>');
    }
    const read=(form,fields,prefix)=>Object.fromEntries(fields.map(field=>[field.key,valueOf(form.elements[prefix+field.key],field)]));
    function fixBreeds(form,keep=''){
      const species=form.elements.p_especie?.value,sel=form.elements.p_raca;if(!sel)return;
      const old=keep||sel.value;
      const rows=racas.filter(x=>x.especie===species&&(x.ativo||(!x.ativo&&x.nome===old&&editing?.especie===species&&editing?.raca===old))).sort(sortName);
      sel.innerHTML='<option value="">Selecione a raça</option>'+rows.map(x=>'<option value="'+esc(x.nome)+'">'+esc(x.nome)+(x.ativo?'':' (inativa)')+'</option>').join('');
      if(rows.some(x=>x.nome===old))sel.value=old;else if(species==='gato'&&rows.some(x=>x.nome==='Gato/Felino'))sel.value='Gato/Felino';
    }
    function validTutor(data,old){if(data.telefone&&!/^[1-9][0-9]{9,10}$/.test(data.telefone))throw Error('Informe telefone com DDD (10 ou 11 dígitos).');if(data.whatsapp_autorizado&&!data.telefone)throw Error('Telefone obrigatório para autorizar WhatsApp.');data.consentimento_em=data.whatsapp_autorizado?(old?.whatsapp_autorizado&&old.telefone===data.telefone?old.consentimento_em:new Date().toISOString()):null;return data;}
    function validPet(data,old){if(!racas.some(x=>x.nome===data.raca&&x.especie===data.especie&&(x.ativo||(old?.raca===data.raca&&old?.especie===data.especie))))throw Error('Selecione raça compatível com a espécie.');return data;}
    function currentTutor(){return tutores.find(t=>t.id===selected);}
    const norm=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
    function paintList(){
      const term=norm(search.value),digits=term.replace(/\D/g,''),byTutor=new Map();
      for(const p of pets){if(!byTutor.has(p.tutor_id))byTutor.set(p.tutor_id,[]);byTutor.get(p.tutor_id).push(p);}
      const matches=tutores.filter(t=>(t.ativo||$('crmShowInactivePeople').checked)&&(!term||norm(t.nome).includes(term)||(digits&&/^[\d().\s-]+$/.test(term)&&String(t.telefone||'').includes(digits))||(byTutor.get(t.id)||[]).some(p=>norm(p.nome).includes(term)))).sort(sortName);
      $('crmPeopleCount').textContent=matches.length+' tutor(es) encontrado(s)';
      list.innerHTML=matches.map(t=>{const activePets=(byTutor.get(t.id)||[]).filter(p=>p.ativo);return '<button type="button" class="crm-entity'+(t.id===selected?' crm-selected':'')+'" data-tutor-select="'+esc(t.id)+'" aria-pressed="'+String(t.id===selected)+'"><span><strong>'+esc(t.nome)+'</strong><small>'+esc(t.telefone||'Sem telefone')+'</small><small>'+esc(activePets.map(p=>p.nome).join(', ')||'Sem pets ativos')+'</small></span><small>'+activePets.length+' pet(s)'+(t.ativo?'':' · Inativo')+'</small></button>';}).join('')||'<p class="crm-note">Nenhum tutor encontrado. Cadastre um novo ou ajuste a busca.</p>';
    }
    function paintPets(){
      const t=currentTutor();$('crmPetsSection').hidden=!t;if(!t)return;
      $('crmAddPet').disabled=!t.ativo;
      const rows=pets.filter(p=>p.tutor_id===selected).sort((a,b)=>Number(b.ativo)-Number(a.ativo)||sortName(a,b));
      $('crmPetList').innerHTML=rows.map(p=>'<article class="crm-pet-card'+(p.ativo?'':' crm-pet-inactive')+'"><div><strong>'+esc(p.nome)+'</strong><small>'+esc(p.especie==='gato'?'Gato':'Cachorro')+' · '+esc(p.raca)+' · '+esc(p.porte)+(p.ativo?'':' · Inativo')+'</small></div><div class="crm-actions"><button type="button" class="btn btn-outline" data-pet-edit="'+esc(p.id)+'">Editar</button><button type="button" class="btn btn-outline" data-pet-history="'+esc(p.id)+'">Histórico</button><button type="button" class="btn btn-outline" data-pet-status="'+esc(p.id)+'">'+(p.ativo?'Excluir pet':'Reativar')+'</button>'+(request&&p.ativo&&t.ativo?'<button type="button" class="btn btn-primary" data-pet-link="'+esc(p.id)+'">Vincular à solicitação</button>':'')+'</div></article>').join('')||'<p class="crm-note">Nenhum pet cadastrado para este tutor.</p>';
    }
    function editPet(p=null){editing=p;historySeq++;$('crmPetHistory').textContent='';$('crmPetEditor').hidden=false;$('crmPetTitle').textContent=p?'Editar '+p.nome:'Novo pet de '+currentTutor().nome;
      pf.innerHTML='<div class="crm-form-row crm-person-fields">'+petHtml(p||{})+'</div><div class="crm-actions"><button type="submit" class="btn btn-primary">Salvar pet</button><button type="button" class="btn btn-outline" data-pet-cancel>Cancelar</button></div>';
      fixBreeds(pf,p?.raca);
    }
    function paintTutor(){
      const t=currentTutor();historySeq++;editing=null;$('crmPetEditor').hidden=true;$('crmPetHistory').textContent='';
      $('crmTutorTitle').textContent=t?t.nome:'Novo tutor e primeiro pet';
      const vals=t||{nome:request?.tutor_nome||'',telefone:request?.telefone_tutor||'',ativo:true};
      const fields=t?tutorFields:tutorFields.filter(f=>f.key!=='ativo');
      tf.innerHTML='<div class="crm-form-row crm-person-fields">'+prefixed(fields,vals,'t_')+'</div>'+
        (t?'':'<fieldset class="crm-first-pet"><legend>Primeiro pet</legend><div class="crm-form-row crm-person-fields">'+petHtml({nome:request?.pet_nome||''})+'</div></fieldset>')+
        '<button type="submit" class="btn btn-primary">'+(t?'Salvar dados do tutor':'Cadastrar tutor e pet')+'</button>';
      if(!t)fixBreeds(tf);paintList();paintPets();
    }
    async function pages(table){const rows=[];for(let from=0;;from+=500){const q=db.from(table).select('*').order(table==='catalogo_racas'?'especie':'id');if(table==='catalogo_racas')q.order('nome');const batch=await query(q.range(from,from+499));rows.push(...batch);if(batch.length<500)return rows;}}
    async function load(keep=selected){
      if(!isAdmin()||!db)return;
      const token=++seq;try{const [ts,ps,rs]=await Promise.all([pages('crm_tutores'),pages('crm_pets'),pages('catalogo_racas')]);if(token!==seq||!isAdmin())return;
        tutores=ts;pets=ps;racas=rs;selected=tutores.some(t=>t.id===keep)?keep:null;paintTutor();
      }catch(e){if(token===seq){list.textContent='Não foi possível consultar os clientes.';msg(e);}}
    }
    search.oninput=paintList;$('crmShowInactivePeople').onchange=paintList;
    $('crmNewTutor').onclick=()=>{selected=null;paintTutor();};
    $('crmAddPet').onclick=()=>{if(currentTutor()?.ativo)editPet();};
    tf.onchange=e=>{if(e.target.name==='p_especie')fixBreeds(tf);};
    pf.onchange=e=>{if(e.target.name==='p_especie')fixBreeds(pf);};
    tf.onsubmit=e=>{e.preventDefault();void submitWith(tf,async()=>{
      const old=currentTutor(),fields=old?tutorFields:tutorFields.filter(f=>f.key!=='ativo');
      const t=validTutor(read(tf,fields,'t_'),old);let id=selected;
      if(old){await query(db.from('crm_tutores').update(t).eq('id',id));}
      else{const p=validPet(read(tf,petFields,'p_'));id=await query(db.rpc('crm_cadastrar_tutor_pet_v323',{p_tutor:t,p_pet:p}));if(!id)throw Error('Não foi possível identificar o cadastro salvo.');}
      notify(old?'Dados do tutor atualizados.':'Tutor e primeiro pet cadastrados.','success');search.value='';if(t.ativo===false)$('crmShowInactivePeople').checked=true;await load(id);await afterChange();
    });};
    pf.onsubmit=e=>{e.preventDefault();void submitWith(pf,async()=>{
      const tutor=currentTutor();if(!tutor||(!editing&&!tutor.ativo))throw Error('Selecione um tutor ativo.');
      const p=validPet(read(pf,petFields,'p_'),editing);p.tutor_id=tutor.id;
      if(editing)await query(db.from('crm_pets').update(p).eq('id',editing.id).eq('tutor_id',tutor.id));else await query(db.from('crm_pets').insert({...p,ativo:true}));
      notify('Pet salvo.','success');await load(tutor.id);await afterChange();
    });};
    panel.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
      if(b.dataset.tutorSelect){selected=b.dataset.tutorSelect;paintTutor();return;}
      if('petCancel'in b.dataset){$('crmPetEditor').hidden=true;editing=null;return;}
      const id=b.dataset.petEdit||b.dataset.petStatus||b.dataset.petHistory||b.dataset.petLink,p=pets.find(x=>x.id===id&&x.tutor_id===selected);if(!p)return;
      if(b.dataset.petEdit){editPet(p);return;}
      if(b.dataset.petStatus){
        if(!confirm(p.ativo?'Excluir '+p.nome+' da lista de pets ativos? O histórico, os pacotes e os agendamentos existentes serão preservados.':'Reativar '+p.nome+'?'))return;
        try{if(!p.ativo&&!currentTutor()?.ativo)throw Error('Reative o tutor primeiro.');await query(db.from('crm_pets').update({ativo:!p.ativo}).eq('id',p.id).eq('tutor_id',selected));notify(p.ativo?'Pet inativado; histórico preservado.':'Pet reativado.','success');await load(selected);await afterChange();}catch(e){msg(e);}return;
      }
      if(b.dataset.petLink&&request){try{if(!p.ativo||!currentTutor()?.ativo)throw Error('Selecione um pet ativo.');if(!confirm('Confirmar vínculo de '+p.nome+' à solicitação de '+request.tutor_nome+'?'))return;
        await query(db.rpc('crm_vincular_pet',{p_solicitacao:request.id,p_pet:p.id}));request=null;banner.hidden=true;notify('Pet vinculado ao agendamento.','success');paintPets();window.dispatchEvent(new Event('bolhas:agenda-configurada'));await afterChange();
      }catch(e){msg(e);}return;}
      if(b.dataset.petHistory){const token=++historySeq;const h=$('crmPetHistory');h.textContent='Consultando histórico…';try{
        const [a,c]=await Promise.all([query(db.from('solicitacoes_agendamento').select('id,data_desejada,status').eq('crm_pet_id',p.id).order('data_desejada',{ascending:false}).limit(50)),query(db.from('atendimentos').select('id,status,criado_em').eq('crm_pet_id',p.id).order('criado_em',{ascending:false}).limit(50))]);
        if(token!==historySeq)return;h.innerHTML='<h3>Histórico · '+esc(p.nome)+'</h3><p class="crm-note">Últimos 50 registros de cada tipo; os demais permanecem na base.</p>'+a.map(x=>'<p>'+esc(dateBr(x.data_desejada))+' · Agendamento '+esc(x.status)+'</p>').join('')+c.map(x=>'<p>'+esc(new Date(x.criado_em).toLocaleDateString('pt-BR'))+' · Atendimento '+esc(x.status)+'</p>').join('')+(!a.length&&!c.length?'<p>Nenhum registro vinculado.</p>':'');
      }catch(e){if(token===historySeq){h.textContent='Histórico indisponível.';msg(e);}}}
    });
    panels.set('crm',{load,setRequest:async r=>{request=r;banner.hidden=false;banner.innerHTML='<strong>Vincular solicitação:</strong> '+esc(r.tutor_nome)+' · '+esc(r.pet_nome)+' · '+esc(r.telefone_tutor||'sem telefone')+'<p>Confirme a identidade e selecione o pet na ficha do tutor, ou cadastre ambos.</p>';selected=null;search.value=r.tutor_nome||'';await load(null);}});
    paintTutor();
  }

  peopleEditor(crmPanel);
  editor(cadastroPanel,catalogKinds,'cadastros','Cadastros CRM','Gerencie o catálogo e os colaboradores. Os preços por porte, raça e pelagem permanecem na guia Serviços e preços.');
  cadastroPanel.insertAdjacentHTML('beforeend','<section class="panel crm-panel"><div class="crm-title"><h2>Auditoria comercial e de agenda</h2><button type="button" class="btn btn-outline" id="crmAuditReload">Consultar</button></div><div class="table-scroll"><table><thead><tr><th>Quando</th><th>Cadastro</th><th>Ação</th><th>Administrador</th><th>Alteração</th></tr></thead><tbody id="crmAuditRows"></tbody></table></div></section>');
  $('crmAuditReload').onclick=async()=>{try{const a=await query(db.from('crm_auditoria').select('*').order('registrado_em',{ascending:false}).limit(50));$('crmAuditRows').innerHTML=a.map(x=>'<tr><td>'+esc(new Date(x.registrado_em).toLocaleString('pt-BR'))+'</td><td>'+esc(x.tabela)+'</td><td>'+esc(x.evento)+'</td><td>'+esc(x.administrador_id||'Sistema')+'</td><td><details><summary>Ver antes/depois</summary><pre>'+esc(JSON.stringify({antes:x.anterior,depois:x.posterior},null,2))+'</pre></details></td></tr>').join('');}catch(e){msg(e)}};
  document.querySelectorAll('[data-admin-tab]').forEach(b=>b.addEventListener('click',()=>{let k=b.dataset.adminTab;if(k==='agenda-config')void loadAgenda();if(panels.has(k))void panels.get(k).load();}));
  window.addEventListener('bolhas:crm-vinculo',e=>{if(!isAdmin())return;document.querySelector('[data-admin-tab="crm"]')?.click();void panels.get('crm').setRequest(e.detail);});
  return {loadAgenda,loadCadastros:()=>panels.get('cadastros').load(),loadCRM:()=>panels.get('crm').load()};
}

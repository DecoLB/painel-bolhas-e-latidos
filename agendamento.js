const byId=id=>document.getElementById(id);
const base=window.BOLHAS_CONFIG?.SUPABASE_URL;
const endpoint=base?base.replace(/\/$/,"")+"/functions/v1/solicitar-agendamento":null;
const timezone="America/Sao_Paulo";
const dateIso=()=>new Intl.DateTimeFormat("sv-SE",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:timezone}).format(new Date());
const addDays=(iso,n)=>{const d=new Date(iso+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const pretty=iso=>new Intl.DateTimeFormat("pt-BR",{timeZone:"UTC",day:"2-digit",month:"long",year:"numeric",weekday:"long"}).format(new Date(iso+"T12:00:00Z"));
const weekday=iso=>new Intl.DateTimeFormat("pt-BR",{weekday:"short",timeZone:"UTC"}).format(new Date(iso+"T12:00:00Z")).replace(".","");
const dateLabel=iso=>iso.slice(8,10)+"/"+iso.slice(5,7);
const isSunday=iso=>/^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(iso+"T12:00:00Z").getUTCDay()===0;
let agenda=new Map();
const regraDia=iso=>agenda.get(iso);
const dataPermitida=iso=>regraDia(iso)?.disponivel===true;
function unavailableMessage(iso){
  return regraDia(iso)?.mensagem||"Selecione uma data disponível no calendário.";
}
function labelDia(r){
  return ({fechado:"Fechado",fora_janela:"Fora da janela",encerrado:"Encerrado",lotado:"Lotado"})[r.status]
    ||(r.limite!=null?r.restantes+"/"+r.limite+" vagas":"Disponível");
}
function showCalendarNotice(iso,message=unavailableMessage(iso)){
  const box=byId("calendarNotice");box.textContent=(iso?dateLabel(iso)+" — ":"")+message;box.hidden=false;
}
function hideCalendarNotice(){const box=byId("calendarNotice");box.hidden=true;box.textContent="";}
function renderSpecialNotice(iso){const r=regraDia(iso),box=byId("specialDateNotice");box.hidden=!r?.data_especial;box.textContent=r?.data_especial?dateLabel(iso)+" · "+(r.mensagem_especial||"Data especial no Bolhas & Latidos!"):"";}
function updateSeasonalTheme(){
  const hasChristmas=dateIso()<='2026-12-24'&&[...agenda.values()].some(r=>r.data_especial&&/natal/i.test(r.mensagem_especial||"")&&r.data>=dateIso()&&r.data<='2026-12-24');
  document.title=hasChristmas?'Edição de Natal | Bolhas & Latidos':'Agendamento | Bolhas & Latidos';
  const pets=document.querySelector('.natal-pets'),tag=document.querySelector('.natal-edition'),title=document.querySelector('h1'),hint=byId('natalPlayMessage');
  if(pets)pets.hidden=!hasChristmas;if(tag)tag.textContent=hasChristmas?'Edição de Natal':'Agendamento online';
  if(title)title.textContent=hasChristmas?'Seu pet pronto para o Natal!':'Um cuidado especial para o seu pet!';
  if(hint&&(!hasChristmas||!hint.dataset.christmas)){hint.textContent=hasChristmas?'Toque nos bichinhos e nos enfeites para descobrir uma surpresa de Natal!':'Escolha uma data no calendário e solicite seu atendimento.';hint.dataset.christmas=hasChristmas?'1':'';}
}
async function refreshAvailability(){
  if(!endpoint)return;
  const previous=byId("desiredDate").value,oldTransport=regraDia(previous)?.transporte;
  try{
    const response=await fetch(endpoint+"?disponibilidade=1",{cache:"no-store"});
    const data=await response.json();
    if(!response.ok||!Array.isArray(data.agenda))throw Error("Disponibilidade indisponível");
    agenda=new Map(data.agenda.map(r=>[r.data,r]));
  }catch{agenda=new Map();}
  renderCalendar();updateSeasonalTheme();
  const current=byId("desiredDate").value;
  if(previous!==current||oldTransport!==regraDia(current)?.transporte){updateTransport();scheduleEstimate();}
}
let racas=[],adicionais=[],tabelasRacas=[],nomesTabelas=[];
let estimateToken=0,estimateTimer=null;
const checkExtras=()=>[...document.querySelectorAll('#bookingAdditionalList input[type="checkbox"]:checked')].map(x=>x.value);
function updateIncluded(){
  const label=byId('servicoPet').selectedOptions[0]?.textContent.toLowerCase()||'';
  byId('includedNotice').hidden=!(label.includes('banho')||label.includes('tosa'));
}
const money=cents=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function scheduleEstimate(){
  clearTimeout(estimateTimer);
  // A prévia básica aparece ao escolher serviço/porte/pelagem; transporte só a ajusta.
  const required=['especiePet','racaPet','portePet','pelagemPet','servicoPet'];
  if(required.some(id=>!byId(id).value)){
    ++estimateToken;
    byId('estimateTotal').textContent='Selecione raça, serviço e pelagem';
    byId('estimateInfo').textContent='A prévia será calculada automaticamente.';
    return;
  }
  const token=++estimateToken;
  byId('estimateTotal').textContent='Calculando estimativa...';
  estimateTimer=setTimeout(async()=>{
    try{
      const body={
        acao:'estimar',especie:byId('especiePet').value,
        raca:byId('especiePet').value==='gato'?'Gato/Felino':byId('racaPet').value,
        porte:byId('portePet').value,
        pelagem:byId('pelagemPet').value,servico_id:byId('servicoPet').value,
        transporte_bolhas:byId('transporteBolhas').value==='sim',
        adicionais:checkExtras()
      };
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
      const result=await response.json();
      if(token!==estimateToken)return;
      if(!response.ok)throw Error(result.erro||'Estimativa indisponível');
      byId('estimateTotal').textContent=result.sob_consulta
        ? (result.tem_parcial?'Estimativa parcial: '+money(result.total_estimado_centavos):'Valor sob consulta')
        : 'Total estimado: '+money(result.total_estimado_centavos);
      byId('estimateInfo').textContent=(result.sob_consulta
        ? 'Há itens ou condições sem preço final definido. A equipe confirmará o valor completo.'
        : 'Estimativa para o conjunto de serviços selecionados.')
        +(byId('transporteBolhas').value===''?' Informe se precisará de transporte; isso pode alterar a estimativa.':'');
    }catch(e){
      if(token!==estimateToken)return;
      byId('estimateTotal').textContent='Estimativa indisponível';
      byId('estimateInfo').textContent='O valor será confirmado pela equipe.';
    }
  },250);
}
const addressIds=["cep","rua","numero","complemento","bairro","cidade","uf"];
const requiredAddressIds=["cep","rua","numero","cidade","uf"];
function selectedPriceGroup(){
  const species=byId('especiePet').value,breed=byId('racaPet').value;
  if(species==='gato')return 'felino';
  const group=tabelasRacas.find(row=>row.raca===breed)?.grupo_codigo;
  return group||({pequeno:'porte_p',medio:'porte_m',grande:'porte_g'})[byId('portePet').value]||'';
}
function syncExtraVisibility(){
  const group=selectedPriceGroup();
  for(const label of byId('bookingAdditionalList').querySelectorAll('label.extra-item')){
    const checkbox=label.querySelector('input[type="checkbox"]');
    if(!checkbox)continue;
    const name=adicionais.find(a=>a.id===checkbox.value)?.nome;
    const available=name!=='Hotelzinho'||group==='bernardo_samoieda_terra_bernese';
    label.hidden=!available;
    checkbox.disabled=!available;
    if(!available)checkbox.checked=false;
  }
  if(byId('especiePet').value==='cachorro'&&byId('racaPet').value){
    const name=nomesTabelas.find(x=>x.codigo===group)?.nome;
    byId('racaMessage').textContent=name
      ? 'Tabela de preços aplicada: '+name+'.'
      : 'A precificação será aplicada conforme porte e pelagem.';
  }
}
function updateSpecies(){
  const specie=byId("especiePet").value,select=byId("racaPet");
  select.innerHTML='<option value="">Selecione a raça</option>';
  if(specie==="gato"){
    select.innerHTML='<option value="Gato/Felino">Gato/Felino</option>';
    select.value="Gato/Felino";select.disabled=true;
    byId("racaMessage").textContent="Gato/Felino identificado automaticamente.";
  }else if(specie==="cachorro"){
    select.disabled=false;
    for(const item of racas.filter(r=>r.especie==="cachorro")){
      const opt=document.createElement("option");opt.value=item.nome;opt.textContent=item.nome;select.append(opt);
    }
    byId("racaMessage").textContent="Selecione uma das raças cadastradas.";
  }else{
    select.disabled=true;byId("racaMessage").textContent="Selecione primeiro a espécie do pet.";
  }
  syncExtraVisibility();
}
function updateTransport(){
  const transportSelect=byId("transporteBolhas");
  const especial=regraDia(byId("desiredDate").value)?.transporte===false;
  if(especial)transportSelect.value="nao";
  else if(transportSelect.disabled)transportSelect.value="";
  transportSelect.disabled=especial;
  const aviso=byId("natalTransportNotice");
  if(aviso)aviso.hidden=!especial;
  const mode=transportSelect.value;
  const show=mode==="sim";
  byId("transportAddressSection").hidden=!show;
  byId("transportMessage").textContent=especial?"Nesta data, o tutor deverá levar o pet diretamente à loja.":show?
    "Informe o endereço de coleta do pet para o transporte do Bolhas & Latidos.":
    mode==="nao"?"Sem transporte do Bolhas & Latidos: o transporte é por conta do tutor.":
    "Selecione uma opção para informar como o pet chegará ao atendimento.";
  for(const id of addressIds){
    const field=byId(id);field.disabled=!show;field.required=show&&requiredAddressIds.includes(id);
    if(!show)field.value="";
  }
  if(!show){++cepLoad;byId("cepMessage").textContent="Ao digitar 8 números, buscaremos o endereço.";}
}
byId("especiePet").addEventListener("change",()=>{updateSpecies();scheduleEstimate();});
byId("racaPet").addEventListener("change",()=>{syncExtraVisibility();scheduleEstimate();});
byId("transporteBolhas").addEventListener("change",()=>{updateTransport();scheduleEstimate();});
function error(message){byId("publicError").textContent=message;byId("publicError").hidden=false;byId("publicError").scrollIntoView({behavior:"smooth",block:"nearest"});}
function clearError(){byId("publicError").hidden=true;}
function renderCalendar(){
  const today=dateIso(), previous=byId("desiredDate").value;
  const calendar=byId("calendarRange");
  calendar.innerHTML="";
  for(const [iso,r] of agenda){
    if(iso<today)continue;
    const available=dataPermitida(iso);
    const b=document.createElement("button");b.type="button";b.className="calendar-day";
    b.dataset.available=String(available);
    b.setAttribute("aria-pressed",String(available&&iso===previous));
    const d=document.createElement("strong");d.textContent=dateLabel(iso);
    const w=document.createElement("small");w.textContent=weekday(iso);
    const note=document.createElement("small");note.textContent=labelDia(r)+(r.corte?" · até "+r.corte.slice(0,5):"")+(r.transporte===false?" · Sem transporte":"");
    b.append(d,w,note);
    if(r.data_especial){const special=document.createElement("small");special.className="calendar-special-tag";special.textContent="★ Data especial";b.append(special);}
    if(!available)b.classList.add("calendar-day-unavailable");
    b.setAttribute("aria-label",pretty(iso)+" · "+note.textContent+(r.data_especial?" · Data especial":""));
    // Datas indisponíveis continuam clicáveis apenas para exibir o aviso; não são selecionáveis.
    b.addEventListener("click",()=>{
      if(!dataPermitida(iso,dateIso())){
        byId("desiredDate").value="";
        for(const c of calendar.querySelectorAll("button"))c.setAttribute("aria-pressed","false");
        byId("selectedDay").textContent=calendar.querySelector('[data-available="true"]')?"Nenhuma data selecionada.":"Não há mais datas disponíveis no momento.";
        showCalendarNotice(iso);renderSpecialNotice(iso);updateTransport();scheduleEstimate();return;
      }
      hideCalendarNotice();clearError();
      byId("desiredDate").value=iso;
      for(const c of calendar.querySelectorAll("button"))c.setAttribute("aria-pressed",String(c===b));
      byId("selectedDay").textContent="Data desejada: "+pretty(iso)+(r.corte?" · solicitações até "+r.corte.slice(0,5):"");
      renderSpecialNotice(iso);updateTransport();scheduleEstimate();
    });
    calendar.append(b);
  }
  if(!dataPermitida(previous,today)){
    byId("desiredDate").value="";
    byId("selectedDay").textContent="Nenhuma data selecionada.";
    if(previous)showCalendarNotice(previous);
  }else{byId("selectedDay").textContent="Data desejada: "+pretty(previous)+(regraDia(previous)?.corte?" · solicitações até "+regraDia(previous).corte.slice(0,5):"");}
  renderSpecialNotice(previous);
  if(!calendar.querySelector('[data-available="true"]'))byId("selectedDay").textContent="Não há mais datas disponíveis no momento.";
}
async function loadServices(){
  const select=byId("servicoPet");
  if(!endpoint){select.innerHTML='<option value="">Agendamento indisponível</option>';error("Serviço de agendamento não configurado.");return;}
  try{
    const res=await fetch(endpoint,{method:"GET",cache:"no-store"});
    const data=await res.json();
    if(!res.ok || !Array.isArray(data.servicos)||!Array.isArray(data.racas)||!Array.isArray(data.adicionais))throw Error(data.erro||"Não foi possível consultar os serviços e raças.");
    agenda=new Map((data.agenda||[]).map(r=>[r.data,r]));renderCalendar();updateSeasonalTheme();updateTransport();
    racas=data.racas;adicionais=data.adicionais;
    tabelasRacas=Array.isArray(data.tabelas_racas)?data.tabelas_racas:[];
    nomesTabelas=Array.isArray(data.nomes_tabelas)?data.nomes_tabelas:[];
    updateSpecies();
    const extraList=byId('bookingAdditionalList');
    extraList.innerHTML='';
    for(const additional of adicionais){
      const label=document.createElement('label');label.className='extra-item';
      const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=additional.id;
      checkbox.addEventListener('change',scheduleEstimate);
      const span=document.createElement('span');span.textContent=additional.nome;
      label.append(checkbox,span);extraList.append(label);
    }
    select.innerHTML='<option value="">Selecione o serviço</option>';
    for(const s of data.servicos){
      const o=document.createElement("option");o.value=s.id;o.textContent=s.nome;select.append(o);
    }
    if(data.servicos.length===0)throw Error("Nenhum serviço disponível para agendamento.");
    syncExtraVisibility();updateIncluded();scheduleEstimate();
  }catch(e){error(e.message||"Não foi possível carregar os serviços.");select.innerHTML='<option value="">Serviços indisponíveis</option>';}
}
let cepLoad=0;
async function lookupCep(){
  const cep=byId("cep").value.replace(/\D/g,"").slice(0,8);
  if(cep.length!==8 || byId("transporteBolhas").value!=="sim")return;
  const current=++cepLoad;
  const msg=byId("cepMessage");msg.textContent="Consultando CEP...";
  try{
    const response=await fetch("https://viacep.com.br/ws/"+cep+"/json/",{cache:"no-store"});
    if(!response.ok)throw Error("CEP não localizado.");
    const result=await response.json();
    if(current!==cepLoad)return;
    if(result.erro)throw Error("CEP não encontrado. Confira os números.");
    byId("rua").value=result.logradouro||"";
    byId("bairro").value=result.bairro||"";
    byId("cidade").value=result.localidade||"";
    byId("uf").value=result.uf||"";
    msg.textContent="Endereço preenchido. Confirme rua, número e complemento.";
    byId(result.logradouro?"numero":"rua").focus();
  }catch(e){if(current!==cepLoad)return;msg.textContent=e.message+" Você pode preencher manualmente."; }
}
const telefoneDigitos=()=>byId("tutorTelefone").value.replace(/\D/g,"");
function validarTelefone(){
  const input=byId("tutorTelefone"), raw=input.value.trim(), digits=telefoneDigitos();
  const valid=/^[0-9() .-]+$/.test(raw)&&/^[1-9][0-9]{9,10}$/.test(digits);
  input.setCustomValidity(valid||!raw?"":"Informe um telefone com DDD de 10 ou 11 dígitos.");
  return valid;
}
byId("tutorTelefone").addEventListener("input",validarTelefone);
function values(){
  const transport=regraDia(byId("desiredDate").value)?.transporte!==false&&byId("transporteBolhas").value==="sim";
  return {tutor_nome:byId("tutorNome").value.trim(),pet_nome:byId("petNome").value.trim(),telefone_tutor:telefoneDigitos(),whatsapp_autorizado:byId("tutorWhatsapp").checked,
    especie:byId("especiePet").value,
    raca:byId("especiePet").value==="gato"?"Gato/Felino":byId("racaPet").value,
    porte:byId("portePet").value,pelagem:byId("pelagemPet").value,
    servico_id:byId("servicoPet").value,adicionais:checkExtras(),data_desejada:byId("desiredDate").value,
    transporte_bolhas:transport,
    cep:transport?byId("cep").value.replace(/\D/g,""):null,
    rua:transport?byId("rua").value.trim():null,numero:transport?byId("numero").value.trim():null,
    complemento:transport?byId("complemento").value.trim():null,
    bairro:transport?byId("bairro").value.trim():null,
    cidade:transport?byId("cidade").value.trim():null,
    uf:transport?byId("uf").value.trim().toUpperCase():null,website:byId("website").value};
}
byId("cep").addEventListener("input",()=>{
  const v=byId("cep").value.replace(/\D/g,"").slice(0,8);
  byId("cep").value=v.length>5?v.slice(0,5)+"-"+v.slice(5):v;
  if(v.length===8)lookupCep(); else byId("cepMessage").textContent="Digite o CEP completo para buscar o endereço.";
});
byId("bookingForm").addEventListener("submit",async event=>{
  event.preventDefault();clearError();
  const iso=byId("desiredDate").value,hoje=dateIso();
  if(!dataPermitida(iso,hoje)){
    error(unavailableMessage(iso));renderCalendar();updateTransport();scheduleEstimate();return;
  }
  if(regraDia(iso)?.transporte===false)updateTransport();
  if(!validarTelefone()){byId("tutorTelefone").reportValidity();error("Informe um telefone válido com DDD.");return;}
  if(!byId("bookingForm").reportValidity())return;
  if(!byId('pelagemPet').value){error('Selecione o tipo de pelagem.');return;}
  if(!byId("especiePet").value || (byId("especiePet").value==="cachorro"&&!byId("racaPet").value)){
    error("Selecione a espécie e a raça do pet.");return;
  }
  if(!["sim","nao"].includes(byId("transporteBolhas").value)){
    error("Informe se precisa de transporte do Bolhas & Latidos.");return;
  }
  const button=byId("sendBooking");button.disabled=true;button.textContent="Enviando solicitação...";
  try{
    const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values())});
    const data=await res.json();
    if(!res.ok||!data.ok){
      if(data.codigo==="agenda_indisponivel"||data.codigo==="agenda_lotada"){
        await refreshAvailability();showCalendarNotice(iso,data.erro||unavailableMessage(iso));return;
      }
      throw Error(data.erro||"Não foi possível enviar a solicitação.");
    }
    void refreshAvailability();
    byId("requestCard").hidden=true;byId("bookingSuccess").hidden=false;byId("bookingSuccess").scrollIntoView({behavior:"smooth",block:"start"});
  }catch(e){error(e.message||"Não foi possível enviar a solicitação.");void refreshAvailability();}
  finally{button.disabled=false;button.textContent="Enviar solicitação de agendamento";}
});
byId("newBooking").addEventListener("click",()=>{
  byId("bookingForm").reset();byId("tutorTelefone").setCustomValidity("");byId("desiredDate").value="";hideCalendarNotice();renderCalendar();updateSpecies();updateTransport();updateIncluded();scheduleEstimate();
  byId("bookingSuccess").hidden=true;byId("requestCard").hidden=false;clearError();
  byId("requestCard").scrollIntoView({behavior:"smooth",block:"start"});
});
for(const id of ['portePet','pelagemPet','servicoPet']){
  byId(id).addEventListener('change',()=>{syncExtraVisibility();updateIncluded();scheduleEstimate();});
}
renderCalendar();
updateTransport();
updateSpecies();
loadServices();
scheduleEstimate();
setInterval(refreshAvailability,30000);
window.addEventListener("focus",refreshAvailability);

// As datas especiais configuradas orientam a comunicação pública, sem alterar a disponibilidade.
updateSeasonalTheme();
// Interações decorativas: não alteram os dados ou as regras do agendamento.
const natalMensagens={
 dog:["Au au! Um cafuné especial para o seu melhor amigo!","Rabinho abanando! Que venha um Natal cheio de carinho!"],
 cat:["Miau! Seu gatinho merece um Natal cheio de ronronados!","Um carinho recebido e muitas patinhas felizes!"],
 tree:["As luzes de Natal estão acesas para receber seu pet!","Que o Natal brilhe com muitas patinhas felizes!"],
 gift:["Surpresa: um Feliz Natal cheio de amor, saúde e patinhas!","O melhor presente é o carinho que damos aos nossos pets!"]
};
const natalClicks={};
for(const pet of document.querySelectorAll(".natal-pet")){
 pet.addEventListener("click",()=>{
  const key=pet.dataset.natal, messages=natalMensagens[key];
  if(!messages)return;
  const n=natalClicks[key]||0;natalClicks[key]=n+1;
  byId("natalPlayMessage").textContent=messages[n%messages.length];
  pet.classList.remove("natal-active");void pet.offsetWidth;pet.classList.add("natal-active");
  const layer=document.querySelector(".natal-sparkles");
  if(layer&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
   layer.replaceChildren();
   for(let i=0;i<12;i++){const star=document.createElement("i");star.textContent=["✨","⭐","🐾","❄️"][i%4];star.style.setProperty("--x",(8+(i*23)%84)+"%");star.style.setProperty("--y",(20+(i*17)%65)+"%");layer.append(star);}
  }
 });
 pet.addEventListener("animationend",e=>{if(e.animationName==="natal-celebrate")pet.classList.remove("natal-active");});
}

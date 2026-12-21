// Dados gerenciais: agregação pura, sem alterações no banco.
const formatter = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export const dayOf=v=>{if(!v)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;const d=new Date(v);return Number.isNaN(+d)?'':formatter.format(d)};
export const plusDays=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const inRange=(d,f)=>!!d&&(!f.from||d>=f.from)&&(!f.to||d<=f.to);
const normalize=v=>String(v||'').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
const truth=v=>v===true?'sim':v===false?'nao':'ni';
const minutes=(a,b)=>a&&b&&Number.isFinite(+new Date(b)-+new Date(a))&&+new Date(b)>=+new Date(a)?Math.round((+new Date(b)-+new Date(a))/60000):null;
const avg=xs=>{xs=xs.filter(v=>v!==null);return xs.length?Math.round(xs.reduce((a,b)=>a+b,0)/xs.length):null};
const index=(rows,key='id')=>new Map((rows||[]).map(r=>[r[key],r]));
const push=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v)};
export const rank=(map)=>[...map].map(([key,x])=>({key,label:x.label,count:x.count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'pt-BR'));
const tally=(m,k,l,n=1)=>{if(!k)return;const x=m.get(k)||{label:l,count:0};x.count+=n;m.set(k,x)};
export const labels={especie:{cachorro:'Cachorro',gato:'Gato',ni:'Não informada'},porte:{pequeno:'Pequeno',medio:'Médio',grande:'Grande',ni:'Não informado'},transporte:{sim:'Bolhas & Latidos',nao:'Tutor',ni:'Não informado'},pacote:{sim:'Com pacote',nao:'Avulso',ni:'Não informado'},status:{aguardando:'Aguardando',em_execucao:'Em execução',concluido:'Concluído'},agenda:{pendente:'Pendente',aprovado:'Aprovado',recusado:'Recusado',entrada_realizada:'Entrada realizada',recusado_entrada:'Recusado na entrada'}};
export function makeModel(data){
 const tutors=index(data.tutores),pets=index(data.pets),services=index(data.services),staff=index(data.professionals),extras=index(data.additionalCatalog);
 const steps=new Map(),workers=new Map(),byBooking=new Map(),tutorOptions=new Map(),petOptions=new Map();
 for(const e of data.etapas||[])push(steps,e.atendimento_id,e);
 for(const p of data.etapaProfissionais||[])if(['confirmado','em_execucao'].includes(p.papel))push(workers,p.etapa_id,p);
 const serviceLabel=id=>services.get(id)?.nome||'Serviço não identificado';
 const staffLabel=id=>staff.get(id)?.nome||'Profissional não identificado';
 const identity=(r,booking=false)=>{
   const p=pets.get(r.crm_pet_id),t=tutors.get(p?.tutor_id);
   const tutorName=t?.nome||String((booking?r.tutor_nome:r.tutor)||'').trim()||'Tutor não informado';
   const petName=p?.nome||String((booking?r.pet_nome:r.animal_nome)||'').trim()||'Pet não informado';
   const tutorKey=p?.tutor_id?'id:'+p.tutor_id:r.crm_pet_id?'petvinc:'+r.crm_pet_id:'nome:'+normalize(tutorName);
   const petKey=r.crm_pet_id?'id:'+r.crm_pet_id:'nome:'+JSON.stringify([normalize(tutorName),normalize(petName)]);
   const tutorLabel=tutorName+(p?.tutor_id?'':' · sem identificação CRM');
   const petLabel=petName+' · '+tutorName+(r.crm_pet_id?'':' (sem vínculo)');
   tutorOptions.set(tutorKey,tutorLabel);petOptions.set(petKey,{label:petLabel,tutorKey});
   return {tutorKey,petKey,tutorName,petName,tutorLabel,petLabel};
 };
 for(const t of tutors.values())tutorOptions.set('id:'+t.id,t.nome);
 for(const p of pets.values())petOptions.set('id:'+p.id,{label:p.nome+' · '+(tutors.get(p.tutor_id)?.nome||'Tutor não informado'),tutorKey:'id:'+p.tutor_id});
 const decorate=(r,booking=false)=>{
   const stages=booking?[]:steps.get(r.id)||[];
   const ids=[...new Set(stages.length?stages.flatMap(e=>(workers.get(e.id)||[]).map(p=>p.profissional_id)):[r.profissional_id].filter(Boolean))];
   return {...r,...identity(r,booking),staffIds:ids,staffNames:ids.map(staffLabel),steps:stages,serviceLabel:serviceLabel(r.servico_id),
    especie:r.especie||'ni',porte:r.porte||'ni',raca:r.raca||'Não informada',transport:truth(r.transporte_bolhas),package:r.crm_ciclo_pacote_id?'sim':truth(r.pacote_pre_pago),extraIds:r.adicionais||[],
    entry:booking?'':dayOf(r.criado_em),start:dayOf(r.iniciado_em),end:dayOf(r.concluido_em)};
 };
 const rows=(data.attendances||[]).map(r=>decorate(r));
 for(const r of rows)if(r.agendamento_id)byBooking.set(r.agendamento_id,r);
 const program=index(data.programacao,'solicitacao_id');
 const bookings=(data.bookings||[]).map(r=>{const b=decorate(r,true),linked=byBooking.get(r.id),p=program.get(r.id);return {...b,staffIds:linked?.staffIds||[],package:linked?.package||b.package,date:p?.data_programada||r.data_desejada,agendaStatus:r.status==='recusado'?'recusado':p?.status==='recusado'?'recusado_entrada':p?.status==='entrada_realizada'?'entrada_realizada':r.status}});
 // Homônimos vinculados ao CRM recebem sufixo de identificação para que sejam selecionáveis.
 const duplicateLabels=(map,getLabel,setLabel)=>{const groups=new Map();for(const [k,v] of map)push(groups,normalize(getLabel(v)),k);for(const keys of groups.values())if(keys.length>1)for(const k of keys)setLabel(k,k.slice(-8));};
 duplicateLabels(tutorOptions,v=>v,(k,id)=>tutorOptions.set(k,tutorOptions.get(k)+' · '+id));
 duplicateLabels(petOptions,v=>v.label,(k,id)=>petOptions.get(k).label+=' · '+id);
 return {rows,bookings,steps,workers,tutorOptions,petOptions,services,staff,extras,serviceLabel,staffLabel,byId:index(rows),byBooking,bookingById:index(bookings),values:index(data.values,'atendimento_id'),payments:data.payments||[],uses:data.uses||[],available:data.available||{}};
}
export function aggregate(m,f={}){
 const matches=(r,booking=false)=>['tutor','pet','service','species','size','breed','transport','package','extra','professional','status'].every(k=>{
  if(!f[k])return true;
  if(k==='professional')return r.staffIds.includes(f[k]);
  if(k==='extra')return r.extraIds.includes(f[k]);
  if(k==='status')return !booking&&r.status===f[k];
  return ({tutor:r.tutorKey,pet:r.petKey,service:r.servico_id,species:r.especie,size:r.porte,breed:r.raca,transport:r.transport,package:r.package})[k]===f[k];
 });
 const scoped=m.rows.filter(r=>matches(r)),ids=new Set(scoped.map(r=>r.id));
 const entries=scoped.filter(r=>inRange(r.entry,f)),started=scoped.filter(r=>inRange(r.start,f)),done=scoped.filter(r=>r.status==='concluido'&&inRange(r.end,f));
 const rows=scoped.filter(r=>[r.entry,r.start,r.end].some(d=>inRange(d,f))).sort((a,b)=>String(b.criado_em).localeCompare(String(a.criado_em)));
 const clientVisits=new Map();for(const r of done)if(r.tutorName!=='Tutor não informado')clientVisits.set(r.tutorKey,(clientVisits.get(r.tutorKey)||0)+1);
 const waiting=scoped.filter(r=>r.status==='aguardando'),active=scoped.filter(r=>r.status==='em_execucao');
 const appointments=m.bookings.filter(r=>matches(r,true)&&inRange(r.date,f));
 const appointmentCounts={};for(const r of appointments)appointmentCounts[r.agendaStatus]=(appointmentCounts[r.agendaStatus]||0)+1;
 const uses=m.uses.filter(u=>inRange(u.data_servico,f)&&((u.atendimento_id&&ids.has(u.atendimento_id))||(!u.atendimento_id&&m.bookingById.has(u.agendamento_id)&&matches(m.bookingById.get(u.agendamento_id),true))));
 const ranks={service:new Map(),professional:new Map(),tutor:new Map(),pet:new Map(),species:new Map(),size:new Map(),breed:new Map(),extra:new Map()};
 for(const r of done){
  tally(ranks.service,r.servico_id,r.serviceLabel);tally(ranks.tutor,r.tutorKey,m.tutorOptions.get(r.tutorKey));tally(ranks.pet,r.petKey,m.petOptions.get(r.petKey)?.label);
  for(const [type,key] of [['species','especie'],['size','porte'],['breed','raca']])tally(ranks[type],r[key],type==='species'?labels.especie[r[key]]||r[key]:type==='size'?labels.porte[r[key]]||r[key]:r[key]);
  for(const id of new Set(r.extraIds))tally(ranks.extra,id,m.extras.get(id)?.nome||'Adicional não identificado');
 }
 const activeStaff=new Set();
 for(const r of scoped){
  if(r.steps.length){
   for(const e of r.steps){
    for(const p of m.workers.get(e.id)||[]){
     if(f.professional&&p.profissional_id!==f.professional)continue;
     if(inRange(dayOf(e.iniciado_em),f)||inRange(dayOf(e.concluido_em),f))activeStaff.add(p.profissional_id);
     if(e.status==='concluido'&&p.papel==='confirmado'&&inRange(dayOf(e.concluido_em),f))tally(ranks.professional,p.profissional_id,m.staffLabel(p.profissional_id));
    }
   }
  } else for(const id of r.staffIds){if(inRange(r.start,f)||inRange(r.end,f))activeStaff.add(id);if(r.status==='concluido'&&inRange(r.end,f))tally(ranks.professional,id,m.staffLabel(id));}
 }
 const complete=done.map(r=>m.values.get(r.id)).filter(v=>v?.cobertura==='completo'&&v.valor_referencia_centavos!=null);
 const paid=m.payments.filter(p=>p.status==='confirmado'&&ids.has(p.atendimento_id)&&inRange(dayOf(p.recebido_em),f));
 const days=[...entries.map(r=>r.entry),...done.map(r=>r.end)].sort();
 const from=f.from||days[0],to=f.to||days.at(-1);
 const span=from&&to?Math.round((+new Date(to)-+new Date(from))/86400000)+1:0;
 const granularity=span>370?'year':span>45?'month':'day';
 const buckets=new Map();
 const key=d=>granularity==='year'?d.slice(0,4):granularity==='month'?d.slice(0,7):d;
 if(span>0&&span<=45)for(let d=from;d<=to;d=plusDays(d,1))buckets.set(d,{entry:0,done:0});
 for(const [list,field,k] of [[entries,'entry','entry'],[done,'end','done']])for(const r of list){const d=key(r[field]);if(!buckets.has(d))buckets.set(d,{entry:0,done:0});buckets.get(d)[k]++;}
 return {rows,entries,done,waiting,active,appointments,appointmentCounts,uses,activeStaff:activeStaff.size,clients:new Set(rows.filter(r=>r.tutorName!=='Tutor não informado').map(r=>r.tutorKey)).size,pets:new Set(rows.map(r=>r.petKey)).size,
 wait:avg(started.map(r=>minutes(r.criado_em,r.iniciado_em))),execution:avg(done.map(r=>minutes(r.iniciado_em,r.concluido_em))),total:avg(done.map(r=>minutes(r.criado_em,r.concluido_em))),
 transport:entries.filter(r=>r.transport==='sim').length,prepaid:entries.filter(r=>r.package==='sim').length,booked:entries.filter(r=>r.agendamento_id).length,
 consumed:uses.filter(u=>u.status==='consumido').length,reserved:uses.filter(u=>u.status==='reservado').length,
 production:complete.reduce((a,v)=>a+Number(v.valor_referencia_centavos),0),pricedCount:complete.length,unpriced:done.length-complete.length,received:paid.reduce((a,p)=>a+Number(p.valor_centavos),0),
 recurring:[...clientVisits.values()].filter(n=>n>=2).length,
 rankings:Object.fromEntries(Object.entries(ranks).map(([k,v])=>[k,rank(v)])),trend:[...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({key,...v})),granularity};
}

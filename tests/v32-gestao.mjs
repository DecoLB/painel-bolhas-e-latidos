import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const src=await readFile(new URL('../gestao-v32-core.js',import.meta.url),'utf8');
const {makeModel,aggregate,dayOf,plusDays}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const d='2026-12-21';
const before='2026-12-20T23:30:00-03:00',entry=d+'T09:00:00-03:00',start=d+'T09:15:00-03:00',end=d+'T10:00:00-03:00';
const base={status:'concluido',servico_id:'s',especie:'cachorro',porte:'pequeno',raca:'Poodle',criado_em:entry,iniciado_em:start,concluido_em:end,adicionais:['ex'],transporte_bolhas:true,pacote_pre_pago:false};
const data={tutores:[{id:'t1',nome:'Ana'},{id:'t2',nome:'Ana'}],pets:[{id:'p1',tutor_id:'t1',nome:'Mel'},{id:'p2',tutor_id:'t2',nome:'Mel'}],services:[{id:'s',nome:'Banho'}],professionals:[{id:'pr1',nome:'A'},{id:'pr2',nome:'B'}],additionalCatalog:[{id:'ex',nome:'Hidratação'}],attendances:[
 {...base,id:'a1',crm_pet_id:'p1',profissional_id:'pr1',agendamento_id:'b1',crm_ciclo_pacote_id:'c'},
 {...base,id:'a2',crm_pet_id:'p2',profissional_id:'pr2',criado_em:before},
 {...base,id:'a3',tutor:'Ana',animal_nome:'Mel',profissional_id:'pr1'},
 {...base,id:'a4',crm_pet_id:'p1',status:'aguardando',criado_em:before,iniciado_em:null,concluido_em:null,profissional_id:null},
 {...base,id:'a5',crm_pet_id:'p1',profissional_id:'pr1'},
],etapas:[{id:'e1',atendimento_id:'a1',status:'concluido',iniciado_em:start,concluido_em:end}],etapaProfissionais:[{etapa_id:'e1',profissional_id:'pr2',papel:'confirmado'},{etapa_id:'e1',profissional_id:'pr1',papel:'previsto'}],
bookings:[{id:'b1',crm_pet_id:'p1',tutor_nome:'Ana',pet_nome:'Mel',servico_id:'s',data_desejada:d,status:'aprovado',crm_ciclo_pacote_id:'c'},{id:'b2',crm_pet_id:'p2',tutor_nome:'Ana',pet_nome:'Mel',servico_id:'s',data_desejada:d,status:'pendente'}],
programacao:[{solicitacao_id:'b1',data_programada:d,status:'entrada_realizada'}],
values:[{atendimento_id:'a1',cobertura:'completo',valor_referencia_centavos:7000},{atendimento_id:'a2',cobertura:'parcial',valor_referencia_centavos:6000},{atendimento_id:'a3',cobertura:'completo',valor_referencia_centavos:7000},{atendimento_id:'a5',cobertura:'completo',valor_referencia_centavos:9000}],
payments:[{atendimento_id:'a1',status:'confirmado',valor_centavos:7000,recebido_em:end},{atendimento_id:'a2',status:'cancelado',valor_centavos:5000,recebido_em:end},{atendimento_id:'a3',status:'confirmado',valor_centavos:7000,recebido_em:before}],
uses:[{atendimento_id:'a1',data_servico:d,status:'consumido'},{agendamento_id:'b2',data_servico:d,status:'reservado'}]};
const m=makeModel(data),f={from:d,to:d},r=aggregate(m,f);
assert.equal(dayOf(before),'2026-12-20');assert.equal(plusDays('2026-12-31',1),'2027-01-01');
assert.equal(r.entries.length,3);assert.equal(r.done.length,4);assert.equal(r.rows.length,4);assert.equal(r.waiting.length,1);
assert.equal(r.clients,3);assert.equal(r.recurring,1);assert.equal(r.pets,3);assert.equal(r.execution,45);assert.equal(r.activeStaff,2);
assert.equal(r.production,23000);assert.equal(r.pricedCount,3);assert.equal(r.unpriced,1);assert.equal(r.received,7000);
assert.equal(r.consumed,1);assert.equal(r.reserved,1);assert.equal(r.appointmentCounts.entrada_realizada,1);assert.equal(r.appointmentCounts.pendente,1);
assert.equal(r.rankings.professional.find(x=>x.key==='pr2').count,2);
assert.equal(aggregate(m,{...f,tutor:'id:t1'}).done.length,2);
assert.equal(aggregate(m,{...f,tutor:'id:t2'}).done.length,1);
assert.equal(aggregate(m,{...f,professional:'pr2'}).done.length,2);
assert.equal(aggregate(m,{...f,professional:'pr2'}).appointments.length,1);
assert.equal(aggregate(m,{...f,package:'sim'}).consumed,1);
assert.equal(aggregate(m,{...f,extra:'ex'}).done.length,4);
assert.equal(aggregate(m,{...f,from:'2026-12-22',to:'2026-12-22'}).done.length,0);
assert.equal(aggregate(m,{...f,status:'aguardando'}).appointments.length,0);
assert.notEqual(m.tutorOptions.get('id:t1'),m.tutorOptions.get('id:t2'));
assert.equal(r.trend[0].entry,3);assert.equal(r.trend[0].done,4);
console.log('V3.2: 29 verificações de agregação, datas, identidade, etapas, pacotes, pagamentos e filtros OK.');

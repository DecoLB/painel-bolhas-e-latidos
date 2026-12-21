import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
const stages=await readFile(new URL('../etapas-v23.js',import.meta.url),'utf8');
// Exercita as funções reais com DOM mínimo, sem acessar nem alterar a produção.
const take=(source,from,to)=>source.slice(source.indexOf(from),source.indexOf(to,source.indexOf(from)));
const dom=new Map(),handlers={};
const el=id=>{if(!dom.has(id))dom.set(id,{id,innerHTML:'',textContent:'',dataset:{}});return dom.get(id);};
for(const k of ['tvActive','tvWaiting']){
 const node=el(k);
 Object.defineProperty(node,'innerHTML',{get(){return this.content||''},set(value){this.content=value;dom.set(k==='tvActive'?'v23TvActive':'v23TvWaiting',{innerHTML:'',textContent:'',dataset:{}});}});
}
const state={role:'admin',attendances:[{id:'p',animal_nome:'Pet teste',status:'em_execucao'},{id:'l',animal_nome:'Legado',status:'em_execucao'}],etapas:[{id:'e',atendimento_id:'p',nome:'Banho',status:'em_execucao'}]};
const ctx=vm.createContext({state,byId:el,$:el,canOperate:()=>true,photoMarkup:()=>'',esc:v=>String(v??''),racaLabel:()=>'',additionalNames:()=>'',manejoLabel:()=>'',pacoteLabel:()=>'',serviceName:()=>'',professionalName:()=>'',hourOf:()=>'',statusBadge:()=>'',tvGroup:(x,active)=>'TV '+x.nome+' '+active,activityCard:x=>'PRESTADOR '+x.nome,Event:class{constructor(type){this.type=type}},window:{dispatchEvent(e){handlers[e.type]?.()},addEventListener(t,fn){handlers[t]=fn}}});
vm.runInContext(take(app,'function renderTV()','async function runUpdate')+'\n'+take(stages,'function queueSnapshot()','async function operate')+'\n'+stages.match(/window\.addEventListener\('bolhas:tv-rendered',renderTVStages\);/)[0],ctx);
vm.runInContext('renderQueues(); renderTV();',ctx);
assert.match(el('v23ActiveTasks').innerHTML,/PRESTADOR Banho/);
assert.match(el('v23TvActive').innerHTML,/TV Banho true/);
assert.match(el('tvActive').innerHTML,/Legado/);
assert.equal(el('tvActiveCount').textContent,'2');assert.equal(el('activeCount').textContent,'2');
// A reabertura do telão já recria os cartões por etapas, sem refresh e sem tocar na seleção do prestador.
el('v23ActiveTasks').innerHTML='Seleção de executores preservada';
vm.runInContext('renderTV();',ctx);
assert.match(el('v23TvActive').innerHTML,/TV Banho true/);
assert.equal(el('tvActiveCount').textContent,'2');
assert.equal(el('v23ActiveTasks').innerHTML,'Seleção de executores preservada');
state.etapas[0].status='aguardando';state.attendances[0].status='aguardando';
vm.runInContext('renderQueues(); renderTV();',ctx);
assert.match(el('v23TvWaiting').innerHTML,/TV Banho false/);assert.equal(el('tvWaitingCount').textContent,'1');assert.equal(el('tvActiveCount').textContent,'1');
state.attendances=[];state.etapas=[];vm.runInContext('renderQueues(); renderTV();',ctx);
assert.match(el('v23TvActive').innerHTML,/Nenhum atendimento/);assert.equal(el('tvActiveCount').textContent,'0');assert.equal(el('tvWaitingCount').textContent,'0');
console.log('V3.2.1: prestador, telão, etapas, legado, troca de aba, contadores e fila vazia OK.');

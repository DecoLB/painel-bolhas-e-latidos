// SOMENTE HML: dados fictícios, nenhum acesso de rede ou ao Supabase.
export const DEMO_DATE='2026-12-21';
const plus=(d,n)=>{let x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
export function seed(){
  const base={aberto:false,limite:null,antecedencia:1,corte:null,transporte:true,mensagem:''};
  return {crm_agenda_semanal:Array.from({length:7},(_,i)=>({dia:i+1,...base})),crm_agenda_datas:Array.from({length:7},(_,i)=>({data:plus('2026-12-18',i),...base,aberto:true,transporte:i!==2,...(i===6?{limite:20,antecedencia:0,corte:'11:00'}:{})})),
  servicos:[{id:'00000000-0000-4000-8000-000000000001',nome:'Banho',ativo:true,crm_duracao_min:45},{id:'00000000-0000-4000-8000-000000000002',nome:'Banho + Tosa',ativo:true}],
  profissionais:[{id:'00000000-0000-4000-8000-000000000003',nome:'Profissional Teste',sigla:'PT',ativo:true,crm_funcao:'Banho'}],
  catalogo_racas:[{especie:'cachorro',nome:'SRD',ativo:true},{especie:'gato',nome:'Gato/Felino',ativo:true}],
  grupos_precificacao:[{codigo:'porte_p',nome:'P',especie:'cachorro',criterio:'porte',ordem:1},{codigo:'felino',nome:'Felinos',especie:'gato',criterio:'especie',ordem:2}],
  racas_grupos_precificacao:[],catalogo_adicionais:[],catalogo_veterinario:[],
  crm_produtos:[],crm_modelos_pacotes:[],crm_auditoria:[],
  crm_tutores:[{id:'00000000-0000-4000-8000-000000000004',nome:'Tutor Demonstração',telefone:'11900000000',ativo:true,whatsapp_autorizado:false}],
  crm_pets:[{id:'00000000-0000-4000-8000-000000000005',tutor_id:'00000000-0000-4000-8000-000000000004',nome:'Pet Demonstração',especie:'cachorro',raca:'SRD',porte:'pequeno',ativo:true}],
  solicitacoes_agendamento:[{id:'00000000-0000-4000-8000-000000000006',tutor_nome:'Tutor Demonstração',pet_nome:'Pet Demonstração',data_desejada:'2026-12-24',status:'pendente',telefone_tutor:'11900000000'}],atendimentos:[]};
}
export function availability(data,start,end,nowIso=DEMO_DATE+'T09:00:00'){
  let out=[],today=nowIso.slice(0,10);
  for(let day=start;day<=end&&day<=plus(start,30);day=plus(day,1)){
    const exception=data.crm_agenda_datas.find(r=>r.data===day);
    const r=exception||data.crm_agenda_semanal.find(r=>r.dia===(new Date(day+'T12:00:00Z').getUTCDay()||7));
    const count=data.solicitacoes_agendamento.filter(a=>a.data_desejada===day&&['pendente','aprovado'].includes(a.status)).length;
    const status=!r?.aberto?'fechado':day<plus(today,r.antecedencia)||day>plus(today,30)?'fora_janela':r.corte&&nowIso>=day+'T'+r.corte.slice(0,5)+':00'?'encerrado':r.limite!=null&&count>=r.limite?'lotado':'disponivel';
    out.push({...r,data:day,data_especial:!!exception?.data_especial,mensagem_especial:exception?.data_especial?(exception.mensagem_especial||'Data especial no Bolhas & Latidos!'):'',origem:exception?'excecao':'semanal',ocupadas:count,restantes:r.limite==null?null:Math.max(0,r.limite-count),status,disponivel:status==='disponivel',mensagem:status==='disponivel'?'':r.mensagem||'Desculpe, esta data não está disponível. Escolha outra data.'});
  }return out;
}
export function localDB(data=seed(),persist=()=>{}){
  class Query{
    constructor(t){this.t=t;this.match=[];this.mode='select';this.rows=[];this.n=Infinity;this.offset=0}
    select(){return this} order(k,opts={}){this.sort=[k,opts.ascending!==false];return this} limit(n){this.n=n;return this} range(from,to){this.offset=from;this.n=to-from+1;return this}
    eq(k,v){this.match.push(r=>r[k]===v);return this} gte(k,v){this.match.push(r=>r[k]>=v);return this} lte(k,v){this.match.push(r=>r[k]<=v);return this}
    insert(r){this.mode='insert';this.rows=Array.isArray(r)?r:[r];return this} upsert(r){this.mode='upsert';this.rows=Array.isArray(r)?r:[r];return this} update(r){this.mode='update';this.rows=r;return this} delete(){this.mode='delete';return this}
    then(resolve,reject){try{let list=data[this.t];if(!list)throw Error('Tabela indisponível no HML');let filtered=list.filter(r=>this.match.every(fn=>fn(r)));
      if(this.mode==='update')filtered.forEach(r=>Object.assign(r,this.rows));
      if(this.mode==='delete')data[this.t]=list.filter(r=>!filtered.includes(r));
      if(['insert','upsert'].includes(this.mode)){let keys=({crm_agenda_datas:['data'],crm_agenda_semanal:['dia'],catalogo_racas:['especie','nome'],grupos_precificacao:['codigo'],racas_grupos_precificacao:['especie','raca']})[this.t]||['id'];for(const row of this.rows){const existing=list.find(r=>keys.every(k=>row[k]!=null&&r[k]===row[k]));if(existing&&this.mode==='upsert')Object.assign(existing,row);else if(existing)throw Error('Cadastro duplicado');else list.push({...row,id:row.id||crypto.randomUUID()});}}
      if(this.mode!=='select'){persist(data);return resolve({data:null,error:null})}
      if(this.sort){let [k,asc]=this.sort;filtered.sort((a,b)=>String(a[k]??'').localeCompare(String(b[k]??''))*(asc?1:-1));}
      return resolve({data:structuredClone(filtered.slice(this.offset,this.offset+this.n)),error:null});
    }catch(e){return resolve({data:null,error:{message:e.message}})}}
  }
  return {from:t=>new Query(t),rpc:async(name,args)=>{if(['crm_disponibilidade','crm_disponibilidade_v323'].includes(name))return {data:availability(data,args.p_inicio,args.p_fim),error:null};if(name==='crm_definir_abertura_v323'){let n=0;for(let d=args.p_inicio;d<=args.p_fim;d=plus(d,1)){let row=data.crm_agenda_datas.find(x=>x.data===d);if(!row){const week=data.crm_agenda_semanal.find(x=>x.dia===(new Date(d+'T12:00:00Z').getUTCDay()||7));row={...week,data:d,data_especial:false,mensagem_especial:''};delete row.dia;data.crm_agenda_datas.push(row);}row.aberto=args.p_aberto;n++;}persist(data);return {data:n,error:null};}
  if(name==='crm_cadastrar_tutor_pet_v323'){const t=args.p_tutor,p=args.p_pet;if(!t?.nome||!p?.nome||!data.catalogo_racas.some(r=>r.nome===p.raca&&r.especie===p.especie&&r.ativo))return {error:{message:'Dados do tutor ou pet inválidos'}};const id=crypto.randomUUID();data.crm_tutores.push({...t,id,ativo:true});data.crm_pets.push({...p,id:crypto.randomUUID(),tutor_id:id,ativo:true});persist(data);return {data:id,error:null};}if(name==='crm_vincular_pet'){const r=data.solicitacoes_agendamento.find(x=>x.id===args.p_solicitacao);if(!r)return {error:{message:'Pedido não localizado'}};r.crm_pet_id=args.p_pet;persist(data);return {data:null,error:null};}return {error:{message:'RPC não disponível no HML'}};}};
}

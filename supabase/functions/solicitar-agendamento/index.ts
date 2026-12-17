// Solicitação pública de agendamento — sem login do tutor.
// Apenas ações GET (serviços ativos) e POST (nova solicitação pendente).
// O segredo de serviço permanece exclusivamente no ambiente da Edge Function.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const ALLOWED_ORIGIN = "https://decolb.github.io";
const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};
const respond = (data:unknown,status=200) => new Response(JSON.stringify(data),{
  status, headers:{...cors,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}
});
const text = (v:unknown,max:number) => typeof v === "string" ? v.trim().slice(0,max+1) : "";
const plusDays = (iso:string,days:number) => {
  const d = new Date(iso+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
};
const isSunday=(iso:string)=>/^\d{4}-\d{2}-\d{2}$/.test(iso) &&
  new Date(iso+"T12:00:00Z").getUTCDay()===0;
const brazilToday=()=>new Intl.DateTimeFormat("sv-SE",{
  year:"numeric",month:"2-digit",day:"2-digit",timeZone:"America/Sao_Paulo"
}).format(new Date());
const VESPERA = "2026-12-24";
const DIA_LOTADO = "2026-12-23";
const MENSAGEM_LOTADO = "Desculpe, neste dia não temos mais vagas disponíveis para agendamento. Esperamos atendê-lo em outra data! Entre em contato conosco ou utilize o calendário para selecionar outro dia e solicitar seu agendamento.";
const lotado = () => respond({erro:MENSAGEM_LOTADO,codigo:"agenda_lotada"},409);
const cutoff = new Date("2026-12-24T11:00:00-03:00");
const hex = (bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");

Deno.serve(async (req:Request):Promise<Response>=>{
  const origin = req.headers.get("origin");
  if(origin && origin!==ALLOWED_ORIGIN) return respond({erro:"Origem não autorizada."},403);
  if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
  if(!["GET","POST"].includes(req.method)) return respond({erro:"Método não permitido."},405);
  const url=Deno.env.get("SUPABASE_URL");
  const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url || !secret) return respond({erro:"Serviço temporariamente indisponível."},503);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});

  if(req.method==="GET"){
    // A consulta pública divulga somente números agregados, nunca dados de tutores.
    const availability = async () => {
      const {count,error}=await db.from("solicitacoes_agendamento").select("id",{count:"exact",head:true}).eq("data_desejada",VESPERA);
      if(error || count==null) return {data:VESPERA,limite:20,restantes:null,encerrado:Date.now()>=cutoff.getTime()};
      return {data:VESPERA,limite:20,restantes:Math.max(0,20-count),encerrado:Date.now()>=cutoff.getTime()};
    };
    if(new URL(req.url).searchParams.get("disponibilidade")==="1") return respond({vespera:await availability()});
    const [services,breeds,extras,mappings,groups,vespera]=await Promise.all([
      db.from("servicos").select("id,nome").eq("ativo",true).order("nome"),
      db.from("catalogo_racas").select("especie,nome").order("nome"),
      db.from("catalogo_adicionais").select("id,nome").eq("ativo",true).order("nome"),
      db.from("racas_grupos_precificacao").select("raca,grupo_codigo").eq("especie","cachorro"),
      db.from("grupos_precificacao").select("codigo,nome"), availability()
    ]);
    if(services.error||breeds.error||extras.error||mappings.error||groups.error)
      return respond({erro:"Não foi possível carregar os dados do formulário."},503);
    // Somente associação raça/grupo; nenhum preço unitário é enviado ao navegador.
    return respond({servicos:services.data||[],racas:breeds.data||[],
      adicionais:extras.data||[],tabelas_racas:mappings.data||[],nomes_tabelas:groups.data||[],vespera});
  }

  let input:Record<string,unknown>;
  try {
    if(Number(req.headers.get("content-length")||"0")>14000) return respond({erro:"Dados muito extensos."},413);
    const raw=await req.text();
    if(raw.length>14000) return respond({erro:"Dados muito extensos."},413);
    input=JSON.parse(raw);
    if(!input || typeof input!=="object" || Array.isArray(input)) throw Error();
  }catch{return respond({erro:"Dados inválidos."},400);}

  // Prévia de preço computada no servidor. Nunca devolve preços unitários.
  // Solicitações de orçamento não consomem a cota de pedidos de agendamento.
  const isEstimate=input.acao==="estimar";
  const validId=(id:unknown)=>typeof id==="string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const selExtras=input.adicionais;
  const selected=Array.isArray(selExtras)?selExtras:[];
  if(!Array.isArray(selExtras) || selected.length>12 ||
    selected.some(x=>!validId(x)) || new Set(selected).size!==selected.length){
    return respond({erro:"Seleção de serviços adicionais inválida."},400);
  }
  const coat=text(input.pelagem,8);
  if(!["curto","medio","longo"].includes(coat))return respond({erro:"Informe a pelagem do pet."},400);
  if(isEstimate){
    const especie=text(input.especie,10),raca=text(input.raca,100),porte=text(input.porte,7);
    if(!["cachorro","gato"].includes(especie) ||
      !["pequeno","medio","grande"].includes(porte) ||
      !raca || (especie==="gato"&&raca!=="Gato/Felino") ||
      !validId(input.servico_id) || typeof input.transporte_bolhas!=="boolean"){
      return respond({erro:"Escolha espécie, raça, porte, serviço e transporte para a estimativa."},400);
    }
    const [{data:breed,error:breedError},{data:override,error:groupError}]=await Promise.all([
      db.from("catalogo_racas").select("nome").eq("especie",especie).eq("nome",raca).maybeSingle(),
      especie==="cachorro"?
        db.from("racas_grupos_precificacao").select("grupo_codigo").eq("especie","cachorro").eq("raca",raca).maybeSingle():
        Promise.resolve({data:null,error:null})
    ]);
    if(breedError||groupError)return respond({erro:"Não foi possível localizar a tabela desta raça."},503);
    if(!breed)return respond({erro:"Raça não cadastrada."},400);
    const grupo=especie==="gato"?"felino":override?.grupo_codigo||
      ({pequeno:"porte_p",medio:"porte_m",grande:"porte_g"} as Record<string,string>)[porte];
    const special=grupo!=="porte_p"&&grupo!=="porte_m"&&grupo!=="porte_g";
    const ids=selected.length?selected:["00000000-0000-0000-0000-000000000000"];
    const [service,rate,availableExtras,extraRates]=await Promise.all([
      db.from("servicos").select("id").eq("id",input.servico_id).eq("ativo",true).maybeSingle(),
      special?
        db.from("precos_servicos_grupos").select("valor_centavos")
          .eq("grupo_codigo",grupo).eq("servico_id",input.servico_id).maybeSingle():
        db.from("precos_servicos").select("valor_centavos")
          .eq("servico_id",input.servico_id).eq("especie",especie)
          .eq("porte",porte).eq("pelagem",coat).maybeSingle(),
      db.from("catalogo_adicionais").select("id,nome").eq("ativo",true).in("id",ids),
      grupo==="porte_p"?
        db.from("precos_adicionais").select("adicional_id,valor_centavos,modalidade").in("adicional_id",ids):
        db.from("precos_adicionais_grupos").select("adicional_id,valor_centavos,modalidade")
          .eq("grupo_codigo",grupo).in("adicional_id",ids)
    ]);
    if(service.error||rate.error||availableExtras.error||extraRates.error)
      return respond({erro:"Não foi possível calcular a estimativa no momento."},503);
    if(!service.data || availableExtras.data?.length!==selected.length)
      return respond({erro:"Verifique os serviços selecionados."},400);
    // Hotelzinho foi recebido apenas para o grupo São Bernardo / Samoieda / Terra Nova / Bernese.
    if(availableExtras.data?.some(x=>x.nome==="Hotelzinho")&&grupo!=="bernardo_samoieda_terra_bernese")
      return respond({erro:"Hotelzinho não consta da tabela desta raça."},400);
    let total=rate.data?.valor_centavos??0;
    let sob_consulta=!rate.data;
    let tem_minimo=false;
    for(const id of selected){
      const item=extraRates.data?.find(x=>x.adicional_id===id);
      if(!item||item.modalidade==="sob_consulta"||item.valor_centavos==null){
        sob_consulta=true;continue;
      }
      total+=item.valor_centavos;
      if(item.modalidade==="a_partir"){tem_minimo=true;sob_consulta=true;}
    }
    if(input.transporte_bolhas)sob_consulta=true;
    return respond({
      total_estimado_centavos:total,
      tem_parcial:rate.data!=null,
      sob_consulta,tem_minimo,
      aviso:"Os valores apresentados são uma prévia, que será confirmada quando entrarem em contato."
    });
  }
  if(input.acao && input.acao!=="solicitar")return respond({erro:"Operação inválida."},400);

  // Campo invisível honeypot: bots costumam preencher.
  if(input.website) return respond({ok:true,mensagem:"Solicitação recebida para análise."},202);

  const tutor_nome=text(input.tutor_nome,120), pet_nome=text(input.pet_nome,120);
  const telefone_tutor=text(input.telefone_tutor,11);
  const whatsapp_autorizado=input.whatsapp_autorizado;
  if(!/^[1-9][0-9]{9,10}$/.test(telefone_tutor)||typeof whatsapp_autorizado!=="boolean"){
    return respond({erro:"Informe um telefone válido com DDD (10 ou 11 dígitos) e a preferência de contato por WhatsApp."},400);
  }
  const porte=text(input.porte,7), servico_id=text(input.servico_id,36);
  const especie=text(input.especie,10),raca=text(input.raca,100);
  // Obrigatório no formulário novo. Somente 'true' requer endereço.
  const transporte_bolhas=input.transporte_bolhas;
  const data_desejada=text(input.data_desejada,10);
  const cep=text(input.cep,9).replace(/\D/g,"");
  const rua=text(input.rua,180),numero=text(input.numero,20);
  const complemento=text(input.complemento,180);
  const bairro=text(input.bairro,120),cidade=text(input.cidade,120),uf=text(input.uf,2).toUpperCase();
  if(data_desejada===DIA_LOTADO)return lotado();
  const hoje=brazilToday(), minimo=plusDays(hoje,1), maximo=plusDays(hoje,30);
  if(data_desejada===VESPERA && Date.now()>=cutoff.getTime())
    return respond({erro:"Agenda de 24/12 encerrada às 11h (horário de Brasília)."},409);
  const minDate=data_desejada===VESPERA?hoje:minimo;
  const shortNames = tutor_nome.length>=2 && tutor_nome.length<=120 && pet_nome.length>=2 && pet_nome.length<=120;
  const endOk=/^\d{8}$/.test(cep) && rua.length>0 && rua.length<=180 &&
    numero.length>0 && numero.length<=20 && complemento.length<=180 &&
    bairro.length<=120 && cidade.length>0 && cidade.length<=120 &&
    /^[A-Z]{2}$/.test(uf);
  if(!shortNames || !["pequeno","medio","grande"].includes(porte) ||
    !["cachorro","gato"].includes(especie) ||
    !raca || (especie==="gato" && raca!=="Gato/Felino") ||
    typeof transporte_bolhas!=="boolean" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(servico_id) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data_desejada) || data_desejada<minDate || data_desejada>maximo || data_desejada<"2026-12-18" || data_desejada>VESPERA ||
    (transporte_bolhas===true && !endOk)){
    return respond({erro:"Confira espécie, raça, transporte e data (de 18 a 24/12/2026, a partir de amanhã; em 24/12 até 11h). Para transporte do Bolhas, informe o endereço completo."},400);
  }

  if(data_desejada==="2026-12-20" && transporte_bolhas!==false){
    return respond({erro:"No domingo 20/12 não haverá transporte da loja. O tutor deverá levar o pet até a loja."},400);
  }
  if(isSunday(data_desejada)&&data_desejada!=="2026-12-20"){
    return respond({erro:"Edição de Natal: o único domingo disponível é 20/12/2026."},400);
  }

  // Proteção contra envios repetidos por IP (sem armazenar o IP em texto puro).
  const ip=(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || req.headers.get("x-real-ip") || "nao-identificado").slice(0,90);
  const fingerprint=hex(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(secret+":"+ip)));
  const {data:permitted,error:quotaError}=await db.rpc("reservar_cota_agendamento",{p_fingerprint:fingerprint});
  if(quotaError) {
    console.error("Falha na cota de agendamentos");
    return respond({erro:"Não foi possível processar o pedido. Tente novamente."},503);
  }
  if(!permitted) return respond({erro:"Limite temporário de solicitações atingido. Tente novamente mais tarde."},429);

  const {data:servico,error:lookupError}=await db.from("servicos").select("id")
    .eq("id",servico_id).eq("ativo",true).maybeSingle();
  if(lookupError || !servico) return respond({erro:"O serviço selecionado não está disponível."},400);
  const {data:validBreed,error:breedError}=await db.from("catalogo_racas")
    .select("nome").eq("especie",especie).eq("nome",raca).maybeSingle();
  if(breedError || !validBreed)return respond({erro:"A raça selecionada não está disponível."},400);
  const hotelIds=selected.length?await db.from("catalogo_adicionais")
    .select("id").eq("nome","Hotelzinho").in("id",selected):{data:[],error:null};
  if(hotelIds.error)return respond({erro:"Não foi possível validar os adicionais."},503);
  if(hotelIds.data?.length){
    const {data:grupoRaca,error:grupoErr}=await db.from("racas_grupos_precificacao")
      .select("grupo_codigo").eq("especie",especie).eq("raca",raca).maybeSingle();
    if(grupoErr)return respond({erro:"Não foi possível validar a categoria da raça."},503);
    if(grupoRaca?.grupo_codigo!=="bernardo_samoieda_terra_bernese")
      return respond({erro:"Hotelzinho não está disponível para a raça selecionada."},400);
  }

  const {error}=await db.from("solicitacoes_agendamento").insert({
    tutor_nome,pet_nome,telefone_tutor,whatsapp_autorizado,porte,especie,raca,transporte_bolhas,servico_id,data_desejada,
    pelagem:coat,adicionais:selected,
    cep:transporte_bolhas?cep:null,rua:transporte_bolhas?rua:null,
    numero:transporte_bolhas?numero:null,
    complemento:transporte_bolhas?(complemento||null):null,
    bairro:transporte_bolhas?(bairro||null):null,
    cidade:transporte_bolhas?cidade:null,uf:transporte_bolhas?uf:null,
    status:"pendente"
  });
  if(error){
    if(data_desejada===DIA_LOTADO || (data_desejada===VESPERA && (error.message.includes("20 vagas") || error.code==="23505"))) return lotado();
    if(data_desejada===VESPERA && error.message.includes("encerrada")) return respond({erro:"Agenda de 24/12 encerrada às 11h (horário de Brasília)."},409);
    console.error("Erro ao criar solicitação:",error.code);
    return respond({erro:"Não foi possível registrar a solicitação. Tente novamente."},503);
  }
  return respond({
    ok:true,
    mensagem:"Solicitação de agendamento enviada. Ela será analisada e respondida por um colaborador do Bolhas & Latidos."
  },202);
});

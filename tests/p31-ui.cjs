const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const day='2026-12-21';
const d={
 crm_tutores:[{id:'t',nome:'Tutora fictícia',telefone:'11912345678',whatsapp_autorizado:true,ativo:true}],
 crm_pets:[{id:'p',tutor_id:'t',nome:'Pet fictício',ativo:true}],
 crm_modelos_pacotes:[{id:'m',nome:'Quinzenal',servico_id:'s',preco_centavos:15000,sessoes:2,validade_dias:30,transporte:true,ativo:true}],
 crm_contratos_pacotes:[{id:'c',pet_id:'p',modelo_id:'m',nome:'Quinzenal',servico_id:'s',preco_centavos:15000,sessoes:2,validade_dias:30,transporte:true,dia_vencimento:20,recorrente:true,ativo:true}],
 crm_ciclos_pacotes:[{id:'x',contrato_id:'c',pacote_nome:'Quinzenal',servico_id:'s',sessoes:2,preco_centavos:15000,inicio:'2026-12-05',fim:'2027-01-03',vencimento:'2026-12-20',transporte:true}],
 crm_usos_pacotes:[{id:'u',ciclo_id:'x',status:'consumido',atendimento_id:'a',data_servico:day,adicionais:[],transporte:true,atualizado_em:'2026-12-21T12:00:00Z'}],
 crm_ajustes_cobranca:[{id:'j',ciclo_id:'x',valor_centavos:1000,descricao:'Extra fictício'}],
 servicos:[{id:'s',nome:'Banho',ativo:true}],
 crm_servicos_cliente:[{id:'h',atendimento_id:'a',pet_id:'p',ciclo_id:'x',servico_id:'s',servico_nome:'Banho',data_servico:day,transporte:true,adicionais:[{nome:'Hidratação'}]}]
};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{}),args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/p31-fixture.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel=stylesheet href="/styles.css"><link rel=stylesheet href="/crm-v30.css"><link rel=stylesheet href="/pacotes-v31.css"><button data-admin-tab="pacotes">Gestão de pacotes</button><main id="admin-pacotes"></main><script type=module src="/pacotes-v31.js?v=310"></script>'}));
 await page.route('**/app.js?v=310',r=>r.fulfill({contentType:'application/javascript',body:'const d='+JSON.stringify(d)+';export const state={role:"admin"};export const today=()=>'+JSON.stringify(day)+';export const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");export const notify=(m)=>console.log(m);export const supabase={auth:{onAuthStateChange(){}},from(t){return{select(){return this},order(){return this},range(){return Promise.resolve({data:d[t]||[],error:null})}}},rpc(){return Promise.resolve({data:1,error:null})}};'}));
 await page.goto('http://127.0.0.1:8766/p31-fixture.html');
 await page.getByRole('button',{name:'Gestão de pacotes'}).click();
 await page.getByText('Tutora fictícia / Pet fictício').waitFor();
 assert.match(await page.locator('#p31Content').innerText(),/Hidratação/);
 await page.getByRole('button',{name:'Cobranças',exact:true}).click();
 assert.match(await page.locator('#p31Content').innerText(),/160,00/);
 await page.getByRole('button',{name:'Mensagem',exact:true}).click();
 assert.match(await page.locator('#p31Msg').inputValue(),/160,00/);
 await page.getByRole('button',{name:'Fechar',exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar Excel'}).click();assert.match((await download).suggestedFilename(),/xlsx$/);
 const pdf=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar PDF'}).click();assert.match((await pdf).suggestedFilename(),/pdf$/);
 await page.getByRole('button',{name:'Contratos',exact:true}).click();
 await page.locator('#p31ContractForm [name=model]').selectOption('m');assert.equal(await page.locator('#p31ContractForm [name=price]').inputValue(),'150');
 await page.getByRole('button',{name:'Consumo e estornos'}).click();assert.match(await page.locator('#p31Content').innerText(),/Consumido/);
 await page.getByRole('button',{name:'Importação'}).click();assert.match(await page.locator('#p31Content').innerText(),/Modelo CSV/);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Dashboard'}).click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile overflow');
 assert.deepEqual(errors,[]);await browser.close();console.log('V3.1 UI: dashboard, contratos, cobranças, mensagem, XLSX/PDF, consumo, importação e mobile OK');
})().catch(e=>{console.error(e);process.exit(1)});

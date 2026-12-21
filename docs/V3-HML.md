# Bolhas & Latidos — V3.0 Fundação CRM

**Atualização 21/12/2026:** o responsável autorizou publicar a V3.0 no projeto existente, mantendo a URL atual como ambiente de validação. A branch de desenvolvimento continua isolada; a configuração de main conecta ao projeto original. A migração foi validada em transações revertidas no PostgreSQL de produção (capacidade, CRUD administrativo, auditoria, RLS e bloqueio de acesso sem perfil). Não se gravaram pedidos de teste. A homologação visual, concorrência simultânea real e aceite funcional permanecem pendentes. Não foi produzido backup físico por falta de ferramenta de exportação; a baseline e as definições anteriores de SQL estão registradas nas migrações do Git.
Baseline: main ca8f70221251e1ed43f84b24f91962772fcd49bc (V2.7.0).
Branch: desenvolvimento/v3-crm. A branch de desenvolvimento conserva o simulador local; não usar suas credenciais para produção.

## Homologação local (sem custo e sem banco remoto)
O usuário decidiu não criar outro projeto Supabase. O arquivo config.js nesta branch está desligado para impedir que uma execução de HML escreva em produção. O workflow Pages só publica main. 
1. Baixe/clone a branch. Na raiz, execute `python -m http.server 8766`.
2. Abra `http://localhost:8766/hml/`. O simulador usa apenas dados fictícios e localStorage, cenário fixo de 21/12/2026. A mesma interface CRM/agenda é usada pela aplicação.
3. Execute `node tests/hml-rules.mjs`. Para teste de navegação, com Playwright/Chromium instalados, execute `node tests/hml-ui.cjs` (servidor ativo e playwright resolvível).
4. O simulador NÃO substitui testes no PostgreSQL. Para homologação real local, instale Supabase CLI + Docker e configure uma instância local sem dados do cliente. Aplique as migrações 001–038 na ordem do repositório, conferindo as dependências de cron/storage/realtime da instância. Cadastre utilizadores fictícios admin e operador, aplique as funções Edge na instância local; execute tests/hml-db.sql APENAS na instância de testes. CORS da Edge usa a origem pública atual e deverá ser parametrizado para a origem local de teste. Não use chaves de produção.
5. Testar concorrência real: com uma vaga restante, enviar duas solicitações válidas simultaneamente, verificar que apenas uma é registrada; repetir recusa e reenvio. Testar acesso anon, operador, admin, usuários sem perfil; aprovação, exportações, entrada, prestador e financeiro.
6. Nenhum backup físico da produção foi realizado por este desenvolvimento. Antes de publicar, criar e verificar backup exportável do banco e configuração (proteger os arquivos e não armazenar dados do cliente em GitHub).

## Implementação
- 038: regras semanais e exceções por data, limite/antecedência/horário/transporte/mensagem, bloqueio por padrão fora de 18–24/12/2026, 23/12 reaberto, 24/12 20 pedidos até 11h no próprio dia. Pedidos existentes preservados; aprovação administrativa separada da janela de solicitação. Slots e lock por dia; alteração de configuração bloqueia novas inserções durante a transação.
- Edge: lê disponibilidade agregada, valida no recebimento; trigger valida novamente. Admin: calendário de aprovação inclui datas fechadas e pedidos existentes, exportação com horário de corte dinâmico.
- Cadastros: produtos revenda/consumo (sem estoque), modelos de pacote (sem saldo), serviços/duração, colaboradores/funções, adicionais, raças, grupos, veterinário; tabelas de preços existentes continuam em Serviços e preços. Auditoria de configuração e valores antes/depois, sem cópia de dados pessoais de tutor/pet.
- CRM: tutor/pet, confirmação de autorização WhatsApp, vínculo manual com solicitação e herança no check-in. Não há identificação automática por telefone nem importação permanente de dados públicos, envio WhatsApp ou alteração da retenção.
- Roles e RLS: CRM somente admin, de acordo com o perfil existente. Dados de CRM não expostos ao público.

## Pendências antes do aceite
- Aplicação real da migração em banco isolado, teste de RPCs, Edge e concorrência, permissões/advisors, validação de integração completa e interface em navegador; simulador é apenas primeira etapa.
- Definir e aprovar retenção do cadastro histórico CRM e consentimento; a purga operacional de 7 dias segue inalterada. A seção histórico apresenta somente registros vinculados ainda disponíveis.
- Configuração dinâmica de meios de pagamento, preço de transporte, espécies/portes configuráveis, vigência futura de preços, etapas parametrizadas e horários de funcionamento detalhados ficam pendentes; preservar as regras atuais até homologação. Não alterar automaticamente faixa de peso, regra P/M/G ou composição das etapas existentes.
- Definir agenda semanal depois de 24/12 com cliente; o seed não abre dias adicionais sem ação do administrador.
- Testar que o código da branch não aponta para produção; configurar URLs/keys de HML local.

## Cutover (somente depois da aprovação)
1. Verificar se main divergiu da baseline e fazer merge/testes de regressão em branch; salvar backup e plano de restauração.
2. Fazer implantação em janela controlada com formulários públicos temporariamente indisponíveis; migração substitui as regras legadas e exige a Edge nova. Não abrir a agenda antes de validar o conjunto.
3. Aplicar 038, publicar a Edge nova, restaurar config.js de produção e mudar rótulo HML para V3.0.0 no commit de release; publicar frontend.
4. Verificar estado do calendário e pedidos reais sem criar pedido falso; confirmar operação e exportações. 
5. Em incidente, suspender entrada pública e restaurar versão/Edge **em conjunto** com a camada de agenda, preservando pedidos recebidos depois da migração. Não reverter SQL por drop cego nem restaurar backup sobre transações novas sem reconciliação.

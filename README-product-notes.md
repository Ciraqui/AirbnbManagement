# Airbnb Web Control - Product Notes

Data: 2026-05-29

## Escopo

Especificacao objetiva da camada de produto e dados para controle de operacao Airbnb do Gabriel OS. O app deve organizar quatro apartamentos, reservas, custos simulados e precificacao financeira sem depender de integracoes externas nesta fase.

## Dependencia Externa Permitida

A unica conexao externa continua deve ser o calendario iCal dos anuncios Airbnb ja registrados no Gabriel OS. O sistema pode apenas "escutar" o Airbnb por meio dos arquivos iCal sincronizados periodicamente ou manualmente.

Regras:

- iCal define calendario, reservas, bloqueios, check-in, check-out e ocupacao.
- O app nao deve depender de API oficial Airbnb, scraping, login ou automacoes no app do Airbnb.
- CSV/PDF financeiros podem ser importados manualmente como historico, mas nao sao dependencia operacional continua.
- Alteracoes manuais internas ficam no banco local do Gabriel OS e nao tentam escrever de volta no Airbnb.
- Se Gabriel alterar reservas no Airbnb, o fluxo correto e sincronizar/reimportar iCal localmente.

## Personas de Uso

### Gestor Operacional

Responsavel pela rotina diaria da operacao: reservas, limpeza, check-ins, check-outs, apoio ao hospede e conflitos de calendario.

Prioridades:

- Enxergar proximas entradas e saidas.
- Identificar trocas no mesmo dia.
- Ver perfil do hospede e observacoes de atendimento.
- Registrar reservas por fora, bloqueios internos e status operacional.
- Reimportar iCal apos alteracoes no Airbnb.

Telas mais importantes:

- Visao geral operacional.
- Calendario.
- Reservas e mini CRM do hospede.

### Proprietario

Responsavel por acompanhar performance, prestacao de contas e simulacoes financeiras sem precisar operar a agenda todos os dias.

Prioridades:

- Ver receita, repasse, liquido estimado e ocupacao.
- Comparar apartamentos.
- Simular diaria, desconto e liquido.
- Consultar relatorios e historico de reservas.

Telas mais importantes:

- Visao geral financeira.
- Financas.
- Relatorios e simulacoes.

## Premissas Operacionais

- Carteira inicial com 4 apartamentos ativos.
- Check-in padrao: 13:00.
- Check-out padrao: 10:00.
- Diaria base: R$334.
- Taxa unica por reserva: valor configuravel, cobrado uma vez por reserva.
- Custos sao simulados para planejamento e acompanhamento gerencial, nao representam lancamentos contabeis definitivos.

## Entidades

### Apartamentos

Representam as unidades disponiveis para hospedagem.

Campos principais:

- `apartment_id`: identificador unico.
- `nome`: nome operacional da unidade, exemplo `Apartamento 1`.
- `status_operacional`: `ativo`, `pausado`, `manutencao` ou `indisponivel`.
- `capacidade_hospedes`: limite de hospedes.
- `endereco_resumido`: referencia curta da localizacao.
- `check_in`: horario padrao, inicialmente `13:00`.
- `check_out`: horario padrao, inicialmente `10:00`.
- `diaria_base`: valor padrao da diaria, inicialmente `R$334`.
- `observacoes`: regras internas, restricoes ou particularidades da unidade.

Regras:

- Cada reserva pertence a exatamente um apartamento.
- Apartamentos em `manutencao` ou `indisponivel` nao devem aceitar novas reservas.
- A disponibilidade e calculada por apartamento e por intervalo de datas.

### Reservas

Representam uma estadia vendida, bloqueada ou cancelada.

Campos principais:

- `reservation_id`: identificador unico.
- `apartment_id`: apartamento reservado.
- `codigo_externo`: codigo de referencia do Airbnb ou outro canal, quando houver.
- `hospede_nome`: nome do hospede principal.
- `canal`: `airbnb`, `direto`, `outro`.
- `data_check_in`: data de entrada.
- `hora_check_in`: padrao `13:00`, editavel por excecao.
- `data_check_out`: data de saida.
- `hora_check_out`: padrao `10:00`, editavel por excecao.
- `noites`: diferenca entre check-out e check-in em dias.
- `status_reserva`: estado atual da reserva.
- `diaria_aplicada`: diaria usada na reserva.
- `taxa_unica`: taxa cobrada uma vez.
- `desconto`: abatimento manual, quando houver.
- `receita_bruta`: valor antes de custos simulados.
- `custos_simulados_total`: soma dos custos estimados da reserva.
- `receita_liquida_simulada`: resultado apos custos simulados.

Regras:

- `noites` deve ser maior que zero.
- Reservas confirmadas nao podem sobrepor outra reserva confirmada ou em hospedagem no mesmo apartamento.
- Cancelamentos preservam historico financeiro e datas originais.

### Custos

Representam estimativas operacionais associadas a uma reserva ou apartamento.

Tipos sugeridos:

- `limpeza`: custo pos-estadia.
- `lavanderia_enxoval`: reposicao e lavagem de roupas de cama e banho.
- `manutencao_simulada`: reserva gerencial para pequenos reparos.
- `contas_rateadas`: energia, agua, internet ou condominio quando aplicavel.
- `taxa_plataforma`: percentual ou valor fixo estimado do canal.
- `outros`: ajuste manual justificado.

Campos principais:

- `cost_id`: identificador unico.
- `reservation_id`: reserva relacionada, quando o custo for por estadia.
- `apartment_id`: apartamento relacionado, quando o custo for recorrente ou rateado.
- `tipo`: categoria do custo.
- `valor`: valor estimado.
- `metodo`: `fixo`, `por_noite`, `percentual_receita` ou `manual`.
- `descricao`: justificativa curta.

Regras:

- Custos simulados podem ser recalculados sem alterar o valor cobrado do hospede.
- Custos por noite usam `noites` como multiplicador.
- Custos percentuais usam `receita_bruta` como base.

### Precificacao

Define como o app calcula preco e resultado financeiro de cada reserva.

Parametros principais:

- `diaria_base`: `R$334`.
- `diaria_aplicada`: diaria base com possivel ajuste manual por reserva.
- `taxa_unica`: valor cobrado uma vez por reserva.
- `desconto`: abatimento manual.
- `noites`: quantidade de diarias cobradas.

Formulas:

- `subtotal_diarias = noites * diaria_aplicada`
- `receita_bruta = subtotal_diarias + taxa_unica - desconto`
- `custos_simulados_total = soma(custos_simulados)`
- `receita_liquida_simulada = receita_bruta - custos_simulados_total`
- `margem_liquida_simulada = receita_liquida_simulada / receita_bruta`

Regras:

- Quando nao houver ajuste manual, `diaria_aplicada = R$334`.
- A taxa unica nao multiplica por noite.
- Desconto nao pode tornar `receita_bruta` negativa.

## Estados de Reserva

- `rascunho`: reserva criada internamente, ainda sem validacao de disponibilidade.
- `pendente`: aguardando confirmacao do canal, pagamento ou revisao manual.
- `confirmada`: estadia validada e bloqueando calendario.
- `em_hospedagem`: check-in iniciado e check-out ainda nao concluido.
- `concluida`: estadia encerrada.
- `cancelada`: reserva cancelada antes ou durante a estadia.
- `no_show`: hospede nao compareceu.

Transicoes principais:

- `rascunho -> pendente`
- `pendente -> confirmada`
- `confirmada -> em_hospedagem`
- `em_hospedagem -> concluida`
- `pendente -> cancelada`
- `confirmada -> cancelada`
- `confirmada -> no_show`

## Fluxos Principais

### Cadastro e Manutencao de Apartamentos

1. Criar os 4 apartamentos iniciais.
2. Definir status operacional, capacidade, horarios padrao e diaria base.
3. Marcar unidade como `manutencao` ou `indisponivel` quando necessario.
4. Reativar unidade para permitir novas reservas.

### Criacao de Reserva

1. Selecionar apartamento.
2. Informar datas de check-in e check-out.
3. Calcular `noites`.
4. Aplicar diaria base de R$334 ou ajuste manual.
5. Adicionar taxa unica e desconto, se houver.
6. Simular custos.
7. Validar conflito de calendario.
8. Salvar como `pendente` ou `confirmada`.

### Check-in e Check-out

1. Reserva `confirmada` passa para `em_hospedagem` no dia de entrada.
2. Horario padrao de check-in: 13:00.
3. Reserva `em_hospedagem` passa para `concluida` no check-out.
4. Horario padrao de check-out: 10:00.
5. Custos finais simulados podem ser revisados apos conclusao.

### Cancelamento

1. Selecionar reserva pendente ou confirmada.
2. Registrar motivo do cancelamento.
3. Mudar estado para `cancelada`.
4. Liberar calendario quando aplicavel.
5. Preservar valores originais para historico e metricas.

### Revisao Financeira

1. Filtrar periodo, apartamento ou status.
2. Consolidar receitas, custos simulados e margens.
3. Comparar desempenho entre os 4 apartamentos.
4. Identificar reservas com baixa margem ou custo alto.

## Metricas Financeiras

Metricas por apartamento e por periodo:

- `receita_bruta_total`: soma de `receita_bruta` das reservas validas.
- `receita_liquida_simulada_total`: soma de `receita_liquida_simulada`.
- `custos_simulados_total`: soma dos custos simulados.
- `noites_ocupadas`: soma de noites de reservas `confirmada`, `em_hospedagem` e `concluida`.
- `noites_disponiveis`: quantidade de noites do periodo multiplicada pelos apartamentos ativos.
- `taxa_ocupacao = noites_ocupadas / noites_disponiveis`
- `adr = receita_bruta_total / noites_ocupadas`
- `revpar = receita_bruta_total / noites_disponiveis`
- `ticket_medio_reserva = receita_bruta_total / quantidade_reservas_validas`
- `custo_medio_por_reserva = custos_simulados_total / quantidade_reservas_validas`
- `margem_liquida_simulada = receita_liquida_simulada_total / receita_bruta_total`
- `lucro_operacional_simulado = receita_bruta_total - custos_simulados_total`

Regras de consolidacao:

- Reservas `cancelada` e `no_show` devem aparecer em contagem operacional, mas nao entram em ocupacao realizada salvo regra manual.
- Reservas `rascunho` nao entram em metricas financeiras.
- Reservas `pendente` podem aparecer em pipeline, mas devem ser separadas das metricas realizadas.
- Indicadores financeiros realizados usam reservas `confirmada`, `em_hospedagem` e `concluida`.

## Visao Inicial Recomendada

- Dashboard com os 4 apartamentos lado a lado.
- Calendario por apartamento com conflitos visiveis.
- Lista de reservas com status, datas, noites, receita bruta e margem simulada.
- Painel financeiro por periodo com receita, custos, ocupacao, ADR, RevPAR e lucro operacional simulado.

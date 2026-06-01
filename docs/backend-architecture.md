# Airbnb Control - Backend Architecture

## Objetivo

O backend foi reorganizado para funcionar localmente hoje e migrar para VPS/container depois sem reescrever a aplicacao.

## Camadas

- `server.js`: ponto de entrada minimo.
- `src/app.js`: cria o servidor HTTP e conecta API + arquivos estaticos.
- `src/http`: roteamento, resposta JSON, leitura de body e arquivos estaticos.
- `src/services/state-service.js`: regras de negocio de reservas, importacao, settings e resumo financeiro.
- `src/domain`: calculos de datas e precificacao.
- `src/repositories`: persistencia atual em JSON.
- `src/config.js`: caminhos, defaults, status, tags e variaveis de ambiente.

## Entidades atuais

- `Apartment`: unidades `apt-01` a `apt-04`.
- `Reservation`: reserva, bloqueio ou hospedagem externa.
- `Guest`: ainda derivado de `guestName`, mas preparado para virar entidade propria.
- `FinancialLiveSummary`: camada viva que soma relatorio validado + reservas manuais.
- `Settings`: premissas financeiras editaveis.
- `ActivityLog`: historico operacional.

## Preparacao para VPS/container

- `HOST`, `PORT` e `AIRBNB_DATA_DIR` sao configuraveis por ambiente.
- `/api/health` verifica liveness sem tocar na persistencia.
- `/api/ready` valida persistencia e estado carregavel.
- `Dockerfile`, `docker-compose.yml` e `docker-compose.prod.yml` rodam a app na porta `4178`, vinculada apenas ao loopback da VPS.
- O diretorio `data` deve ser montado como volume para nao perder reservas ao recriar container.
- O container `airbnb-ical-sync` baixa os quatro iCal em intervalo configuravel. Os links privados ficam fora da imagem em `/ical-secrets/sources.private.json`.
- O painel le `/imports` como somente leitura; apenas o sincronizador grava os arquivos iCal processados.

## Persistencia atual

- Driver: JSON local com escrita atomica por arquivo temporario + `rename`.
- Backup imediato: `airbnb-control-state.json.bak` antes de cada alteracao.
- Seed validado: nenhum relatorio real entra na imagem. O baseline historico e provisionado externamente em `imports/airbnb/`; estado vivo e links privados ficam fora do build.
- Evolucao prevista: substituir `src/repositories/state-repository.js` por Postgres quando existirem multiplos usuarios, concorrencia de escrita ou necessidade de auditoria transacional.

## Proximo passo natural

Quando a operacao crescer, trocar apenas o repositorio `src/repositories/state-repository.js` por Postgres/MySQL/SQLite. A API e o front podem continuar usando o mesmo contrato.

# Deploy na VPS Hostinger

## Modelo de isolamento

O container roda como o usuario sem privilegios `node`, com filesystem raiz somente leitura, capabilities removidas e `no-new-privileges`. Somente `/data` e gravavel. A porta da aplicacao fica publicada em `127.0.0.1:4178`, acessivel pelo reverse proxy local, mas nao diretamente pela internet.

O volume Docker `gabriel-airbnb-control-data` persiste:

- `airbnb-control-state.json`
- `airbnb-control-state.json.bak`

Os imports iCal e financeiros entram no painel em `/imports` como somente leitura. Um segundo container isolado, `airbnb-ical-sync`, le os links privados em `/ical-secrets/sources.private.json`, baixa os quatro iCal periodicamente e grava somente os arquivos processados em `/imports/airbnb`.

## Pre-requisitos

- VPS Linux com Docker Engine e o plugin Docker Compose instalados.
- Reverse proxy com HTTPS, como Nginx ou Caddy.
- Autenticacao ou politica de acesso configurada no reverse proxy.
- Firewall permitindo publicamente apenas SSH, HTTP e HTTPS.

Use a documentacao oficial do Docker para instalar ou atualizar o Engine: <https://docs.docker.com/engine/install/>.

## Preparar diretorios

Copie este diretorio do projeto para `/opt/airbnb-control/app` e crie a arvore de imports:

```bash
sudo mkdir -p /opt/airbnb-control/app
sudo mkdir -p /opt/airbnb-control/imports/airbnb/processed
sudo mkdir -p /opt/airbnb-control/secrets
sudo chown -R "$USER":"$USER" /opt/airbnb-control
cd /opt/airbnb-control/app
cp .env.example .env
```

Preencha `/opt/airbnb-control/imports` com esta estrutura:

```text
imports/
`-- airbnb/
    |-- reservas-airbnb-ical.json
    |-- calendar-overrides.json
    |-- verified-report-abril-maio-2026.json
    `-- processed/
        |-- airbnb_finance_reservas.csv
        `-- airbnb_finance_summary.json
```

Crie `/opt/airbnb-control/secrets/sources.private.json` usando `imports/sources.example.json` como modelo e inclua os quatro links iCal privados. Proteja o arquivo:

```bash
chmod 600 /opt/airbnb-control/secrets/sources.private.json
```

Nao versione, nao envie ao Notion e nao inclua esse arquivo em imagens Docker.

Arquivos ausentes sao tratados pela aplicacao como imports vazios. Para manter a operacao previsivel, envie os arquivos historicos antes do primeiro deploy. O relatorio validado com nomes, codigos e valores nao entra na imagem Docker: provisione `/opt/airbnb-control/imports/airbnb/verified-report-abril-maio-2026.json` fora do build quando quiser preservar o baseline historico.

## Validar e subir

```bash
cd /opt/airbnb-control/app
docker compose -f docker-compose.yml -f docker-compose.prod.yml config
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
curl --fail --silent --show-error http://127.0.0.1:4178/api/health
curl --fail --silent --show-error http://127.0.0.1:4178/api/ready
```

O `healthcheck` interno chama `/api/health`, que verifica apenas se o processo responde. Use `/api/ready` para conferir leitura da persistencia. O status esperado em `docker compose ps` e `healthy`.

O servico `airbnb-ical-sync` atualiza o calendario a cada hora por padrao e, quando o download termina com sucesso, solicita a reconciliacao do estado operacional no backend. Para sincronizar imediatamente:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm airbnb-ical-sync node scripts/sync-ical.js
```

## Reverse proxy Nginx

A aplicacao nao implementa login proprio. Nao publique o dashboard sem uma camada de autenticacao no reverse proxy. Para Nginx com autenticacao basica, crie o arquivo de senhas fora do diretorio da aplicacao:

```bash
sudo apt-get install apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd airbnb-admin
```

Use um dominio com HTTPS. Exemplo do bloco de proxy dentro do `server` HTTPS:

```nginx
location / {
    auth_basic "Airbnb Control";
    auth_basic_user_file /etc/nginx/.htpasswd;

    proxy_pass http://127.0.0.1:4178;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Nao altere `AIRBNB_BIND_ADDRESS` para `0.0.0.0` quando houver reverse proxy no mesmo host. O TLS deve terminar no reverse proxy.

## Atualizar a aplicacao

Depois de enviar a nova versao:

```bash
cd /opt/airbnb-control/app
docker compose -f docker-compose.yml -f docker-compose.prod.yml config
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
curl --fail --silent --show-error http://127.0.0.1:4178/api/health
```

O volume nomeado nao e removido por `up -d`. Nao execute `docker compose down -v`, pois `-v` apaga os dados persistentes.

## Backup

Crie o diretorio uma vez:

```bash
sudo mkdir -p /var/backups/airbnb-control
sudo chown "$USER":"$USER" /var/backups/airbnb-control
```

Para obter um snapshot consistente, pare a aplicacao durante os poucos segundos do backup:

```bash
cd /opt/airbnb-control/app
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop airbnb-control
docker run --rm \
  --mount type=volume,src=gabriel-airbnb-control-data,dst=/data,readonly \
  --mount type=bind,src=/var/backups/airbnb-control,dst=/backup \
  alpine:3.20 \
  sh -c 'tar -czf /backup/airbnb-control-$(date +%F-%H%M%S).tar.gz -C /data .'
docker compose -f docker-compose.yml -f docker-compose.prod.yml start airbnb-control
```

Copie os backups para outro servidor ou storage externo e configure uma rotina diaria com retencao. O arquivo `.bak` interno ajuda na recuperacao imediata, mas nao substitui backup externo.

## Restaurar

Revise o nome do arquivo antes de executar:

```bash
cd /opt/airbnb-control/app
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop airbnb-control
docker run --rm \
  --mount type=volume,src=gabriel-airbnb-control-data,dst=/data \
  --mount type=bind,src=/var/backups/airbnb-control,dst=/backup,readonly \
  alpine:3.20 \
  sh -c 'rm -rf /data/* && tar -xzf /backup/ARQUIVO-DE-BACKUP.tar.gz -C /data'
docker compose -f docker-compose.yml -f docker-compose.prod.yml start airbnb-control
curl --fail --silent --show-error http://127.0.0.1:4178/api/health
```

## Diagnostico

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=200 airbnb-control
docker inspect --format '{{json .State.Health}}' gabriel-airbnb-control
```

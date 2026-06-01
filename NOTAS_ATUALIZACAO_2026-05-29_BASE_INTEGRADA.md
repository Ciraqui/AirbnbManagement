# Atualizacao - Base financeira integrada

## Problema corrigido

As reservas manuais estavam salvas na base local, mas o dashboard principal e a aba de financas continuavam priorizando os valores estaticos do relatorio validado. Isso fazia novas hospedagens externas aparecerem na lista de reservas, mas nao alterarem faturamento total, lucro bruto e resumo financeiro.

## Nova regra

O backend agora calcula uma camada `financialLiveSummary`:

- Relatorio validado Abril/Maio preservado como baseline.
- Reservas manuais entram como adicionais.
- Hospedagens externas manuais aumentam `directReceived`.
- Lucro bruto integrado soma o lucro bruto validado + liquido estimado das reservas manuais.
- Premissas operacionais podem ser editadas pelo front-end e recalculam as reservas cadastradas manualmente.

## Totais atuais

- Reservas integradas: 18.
- Diarias integradas: 32.
- Faturamento integrado: R$ 7.709,00.
- Recebido por fora: R$ 2.220,00.
- Lucro bruto integrado: R$ 6.127,34.

## Como usar

Abra `http://localhost:4178`, va em `Financas` e edite `Premissas operacionais` para atualizar diaria base, taxa de administracao, limpeza, lavanderia, energia, agua, internet, IPTU e condominio.

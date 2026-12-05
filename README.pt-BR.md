# Ergon

*Suas tarefas, feitas.*

**Ergon** (grego *ἔργον*: obra, tarefa, a função própria de algo) é um cliente desktop de código
aberto para o **Microsoft To Do**, para Linux e Windows. [Read in English](README.md).

> **Estado:** inicial (v0.x, veja o [changelog](CHANGELOG.md)). Desde a 0.2 o Ergon é um cliente nativo
> sobre a API Microsoft Graph; a 0.1 era um fork do [Kuro](https://github.com/davidsmorais/kuro) (que veio
> do [Ao](https://github.com/klaussinani/ao)) que abria o To Do da web numa janela.

## O que faz

| Área | O quê |
|---|---|
| Login | Sua conta Microsoft (pessoal, de trabalho ou de escola) no navegador do sistema, OAuth com PKCE; o refresh token fica no chaveiro do sistema |
| Sincronização | Consultas delta do Microsoft Graph: o que muda no celular ou na web aparece em segundos com o Ergon aberto |
| Offline | Tudo fica em cache local; o que você muda sem rede entra numa fila e sobe quando a conexão volta |
| Tarefas | Listas, etapas, importância, prazo, lembrete, repetição, anotação, mover entre listas, busca |
| Listas inteligentes | Meu Dia, Importante, Planejado (atrasadas, hoje, amanhã, esta semana, depois) e Todas |
| Captura rápida | Um atalho global abre uma caixinha em qualquer lugar: `pagar luz amanhã 9h ! #casa` define data, lembrete, estrela e lista. Português e inglês |
| Desktop | Bandeja, iniciar com o sistema, notificação de lembrete, atalhos de teclado, temas claro e escuro, interface em português e inglês |
| Copilot (opcional) | Claude, qualquer API compatível com OpenAI ou Ollama local: quebrar tarefa em etapas, sugerir prazo e importância, planejar o dia, criar tarefas a partir de um texto colado, resumir uma lista. Desligado por padrão; você vê o texto exato antes de enviar, e nada é gravado sem a sua confirmação |
| Agentes (MCP) | `ergon --mcp` deixa o Claude Code e outros agentes lerem, buscarem, criarem e concluírem tarefas pelo Ergon. Gravação só nas listas que você liberar; toda gravação fica num registro de auditoria local |

O "Meu Dia" fica no seu computador: o Microsoft Graph não expõe esse dado para outros apps.

## Roteiro

| Fase | O quê |
|---|---|
| Próxima | Integrações | Calendário, issues do GitHub/Azure DevOps, várias contas |

Princípios: nada vai para um provedor de IA sem você ligar; sem telemetria; seus dados vão só para a
Microsoft (sua conta do To Do) e para os provedores que você escolher.

## Copilot e agentes

**Copilot:** Configurações › Copilot. Escolha o provedor, cole a chave da API (fica no chaveiro do
sistema, uma por provedor) e os botões aparecem no detalhe da tarefa, no Meu Dia e no topo de cada
lista. Com Claude, o modelo padrão é `claude-opus-5-5`; Ollama não precisa de chave.

**Claude Code (MCP):**

```bash
claude mcp add ergon -- ergon --mcp
```

O Ergon precisa ter feito login uma vez; se não estiver aberto, a ponte o inicia em segundo plano.
Ferramentas: `list_lists`, `list_tasks`, `search_tasks`, `get_task`, `create_task`, `update_task`,
`complete_task`, `add_step`. Para gravar, marque a lista em Configurações › Agentes; o botão
"Abrir registro de auditoria" mostra o que cada agente fez (sem o conteúdo das tarefas).

## Instalar

### APT (Debian, Ubuntu e derivados), com atualização automática

```bash
curl -fsSL https://github.com/JMS-Forge/ergon/releases/latest/download/ergon-archive-keyring.gpg -o ergon.gpg
gpg --show-keys --with-colons ergon.gpg | grep -q '^fpr:::::::::0DC1DCC935ABC46471C261F029CBFDA511C2A221:' \
  && sudo install -m 644 ergon.gpg /usr/share/keyrings/ergon-archive-keyring.gpg && rm ergon.gpg
echo "deb [signed-by=/usr/share/keyrings/ergon-archive-keyring.gpg] https://github.com/JMS-Forge/ergon/releases/latest/download/ ./" \
  | sudo tee /etc/apt/sources.list.d/ergon.list
sudo apt update && sudo apt install ergon
```

Versões novas chegam com `sudo apt upgrade`. O repositório é assinado com a chave
`0DC1 DCC9 35AB C464 71C2  61F0 29CB FDA5 11C2 A221` (também em [`packaging/ergon-archive-keyring.asc`](packaging/ergon-archive-keyring.asc)).

AppImage e instalador do Windows: na página do [último release](https://github.com/JMS-Forge/ergon/releases/latest).

## Créditos

O Ergon se apoia no trabalho de **Klaus Sinani** ([Ao](https://github.com/klaussinani/ao)) e
**David Morais** ([Kuro](https://github.com/davidsmorais/kuro)). O histórico deles está preservado
neste repositório e o copyright, em [license.md](license.md).

## Licença

[MIT](license.md). Microsoft To Do é marca da Microsoft Corporation. O Ergon é um projeto
independente, sem vínculo nem aval da Microsoft.

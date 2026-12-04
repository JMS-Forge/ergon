# Ergon

*Suas tarefas, feitas.*

**Ergon** (grego *ἔργον*: obra, tarefa, a função própria de algo) é um cliente desktop de código
aberto para o **Microsoft To Do**, para Linux e Windows. [Read in English](README.md).

> **Estado:** inicial (v0.x, veja o [changelog](CHANGELOG.md)). O Ergon nasce como fork do
> [Kuro](https://github.com/davidsmorais/kuro), que por sua vez veio do [Ao](https://github.com/klaussinani/ao):
> hoje ele abre o To Do da web numa janela desktop, com temas, bandeja e atalhos globais.
> Está sendo refeito como cliente nativo sobre a API Microsoft Graph (veja o roteiro).

## O que já faz

- Microsoft To Do em janela própria, com ícone na bandeja e início junto com o sistema
- Temas: claro, escuro, preto, sépia, Dracula e modo noturno automático
- Atalhos globais para mostrar a janela, buscar e criar tarefa
- Linux (`.deb`, AppImage) e Windows (instalador)

## Roteiro

| Fase | O quê |
|---|---|
| 1. Cliente nativo | Interface própria sobre a API To Do do Microsoft Graph: listas, tarefas, etapas, prazos, lembretes, recorrência, Meu Dia. Login OAuth (PKCE), tokens no chaveiro do sistema. Cache offline e sincronização |
| 2. Copilot (opcional) | Claude, qualquer API compatível com OpenAI ou Ollama local: quebrar tarefa em etapas, planejar o dia, transformar anotações ou e-mails em tarefas. Toda mudança aparece antes de ser gravada |
| 3. Servidor MCP | `ergon mcp` deixa agentes como o Claude Code lerem e criarem tarefas pelo Ergon, gravando só onde você permitir |
| 4. Integrações | Calendário, issues do GitHub/Azure DevOps, captura rápida de qualquer lugar |

Princípios: nada vai para um provedor de IA sem você ligar; sem telemetria; seus dados vão só para a
Microsoft (sua conta do To Do) e para os provedores que você escolher.

## Créditos

O Ergon se apoia no trabalho de **Klaus Sinani** ([Ao](https://github.com/klaussinani/ao)) e
**David Morais** ([Kuro](https://github.com/davidsmorais/kuro)). O histórico deles está preservado
neste repositório e o copyright, em [license.md](license.md).

## Licença

[MIT](license.md). Microsoft To Do é marca da Microsoft Corporation. O Ergon é um projeto
independente, sem vínculo nem aval da Microsoft.

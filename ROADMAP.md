# Starvault Video Creator: roadmap de lançamento

Editor de vídeo e imagem no navegador para criadores de conteúdo de STARVAULT, com servidor MCP para agentes.
Este arquivo é a estratégia. O andamento de cada item fica no quadro kanban do mantenedor.

## Estado em 2026-12-19

Versão 0.1.0 pronta localmente e ainda não publicada. Edição, exportação, projeto em arquivo e MCP foram testados no Chrome, contra o build de produção.

## Antes de publicar

- [ ] Criar o repositório e ligar o GitHub Pages com GitHub Actions como origem.
- [ ] Testar a conexão do MCP no endereço https publicado. O Chrome pode pedir permissão para o site acessar este dispositivo.

## Depois do lançamento

- [ ] Testar no Firefox, no Safari e em um celular de verdade.
- [ ] Completar a biblioteca com as partes 004 e 012 do kit.
- [ ] Acompanhar heróis, habilidades e itens novos do jogo (`scripts/catalog.py`).
- [ ] Ouvir criadores e decidir as próximas cenas.

## Limites conhecidos

- O GitHub Pages aceita sites de até 1 GB e 100 GB de tráfego por mês (limite flexível). O site tem cerca de 640 MB, quase tudo vídeo. Se o tráfego crescer, mover `public/kit/video` para outro serviço.
- Limpar os dados do navegador apaga os projetos. O arquivo de projeto é a cópia de segurança.

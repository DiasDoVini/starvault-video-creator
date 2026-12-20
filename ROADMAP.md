# Starvault Video Creator: roadmap de lançamento

Editor de vídeo e imagem no navegador para criadores de conteúdo de STARVAULT, com servidor MCP para agentes.
Este arquivo é a estratégia. O andamento de cada item fica no quadro kanban do mantenedor.

## Estado em 2026-12-19

Versão 0.1.0 publicada em https://diasdovini.github.io/starvault-video-creator/. Edição, exportação, projeto em arquivo e MCP foram testados no Chrome, no site publicado.

## Depois do lançamento

- [ ] Testar no Firefox, no Safari e em um celular de verdade.
- [ ] Completar a biblioteca com as partes 004 e 012 do kit.
- [ ] Confirmar com os devs as imagens de Haste e Vitality, que chegaram trocadas em relação às descrições (`ITEM_ART` em `scripts/catalog.py`).
- [ ] Acompanhar heróis, habilidades e itens novos do jogo (`scripts/catalog.py`).
- [ ] Ouvir criadores e decidir as próximas cenas.

## Limites conhecidos

- O GitHub Pages aceita sites de até 1 GB e 100 GB de tráfego por mês (limite flexível). O site tem cerca de 640 MB, quase tudo vídeo. Se o tráfego crescer, mover `public/kit/video` para outro serviço.
- Limpar os dados do navegador apaga os projetos. O arquivo de projeto é a cópia de segurança.

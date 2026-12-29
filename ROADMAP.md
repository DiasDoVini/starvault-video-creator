# Starvault Video Creator: roadmap de lançamento

Editor de vídeo e imagem no navegador para criadores de conteúdo de STARVAULT, com servidor MCP para agentes.
Este arquivo é a estratégia. O andamento de cada item fica no quadro kanban do mantenedor.

## Estado em 2026-12-20

Versão 0.1.0 publicada em https://diasdovini.github.io/starvault-video-creator/. Edição, exportação, projeto em arquivo e MCP foram testados no Chrome, no site publicado.

## Depois do lançamento

- [x] Adaptar o editor e o site para celular e tablet (testado no Chrome com toque simulado, `tests/phone.mjs`).
- [ ] Testar em um Android e em um iPhone de verdade, no Firefox e no Safari.
- [ ] Incluir o herói Nitro quando os devs mandarem retrato, render e ícones das habilidades (pedido feito em 2026-12-20).
- [x] Abrir mais rápido em internet fraca: telas e bibliotecas pesadas carregam só quando usadas (primeiro acesso de 442 KB para 201 KB compactados).
- [x] Botão para instalar como app, com o passo a passo no iPhone.
- [x] Tela de erro com os detalhes para copiar e links para avisar no GitHub ou no Discord.
- [x] Enviar cenas à galeria também pelo Discord, para quem não tem conta no GitHub.
- [x] Contador de visitas com GoatCounter (grátis, sem cookies, sem script de fora; só o tipo de tela). Pending: create the GoatCounter account `starvault-video-creator` at goatcounter.com.
- [ ] Botões de enviar ao YouTube (exige domínio próprio e verificação do Google) e ao TikTok (exige servidor pequeno e revisão do app): só se houver procura.
- [ ] Completar a biblioteca com as partes 004 e 012 do kit.
- [ ] Confirmar com os devs as imagens de Haste e Vitality, que chegaram trocadas em relação às descrições (`ITEM_ART` em `scripts/catalog.py`).
- [ ] Acompanhar heróis, habilidades e itens novos do jogo (`scripts/catalog.py`).
- [ ] Ouvir criadores e decidir as próximas cenas.

## Ideias, por ordem de prioridade

Tamanho: P (até um dia), M (alguns dias), G (uma semana ou mais).

### Primeiro: ajudam quase todo criador

- [x] **Vídeos prontos para preencher** (M). Sequências completas: guia de herói em 30 s, top 5, notas de atualização, resumo de torneio. Hoje existem só cenas soltas.
- [x] **Todos os formatos de uma vez** (P). Gerar cópias vertical, horizontal e quadrada do mesmo projeto, com o gameplay sobre fundo desfocado quando não couber.
- [x] **Marca do canal** (P). Nome, @, logo e cores salvos uma vez e usados em todas as cenas.
- [x] **Gravar narração** (P). Microfone direto na linha do tempo, com a música baixando sozinha durante a fala.
- [x] **Legendas automáticas** (G). Transcrever a fala no próprio navegador, com destaque palavra por palavra.

### Só fazem sentido para STARVAULT

- [x] **Trazer builds da Calculadora Starvault** (M). A calculadora não gera link de build: ela salva no navegador, no mesmo endereço do editor, que pode ler dali.
- [x] **Estratégia, times e alcance da calculadora** (M). A estratégia vira quadro tático em vídeo, os times viram versus e escalações, o alcance vira imagem; a página `#/calculator` recebe um link da calculadora. Falta: o alcance dos ataques (a calculadora não salva) e as rotas planejadas dos heróis.
- [x] **Prancheta tática** (M). Mapa do jogo com heróis, setas e rotas animadas.
- [x] **Antes e depois de atualização** (P). Comparar valores de um herói ou item entre versões.
- [x] **Pacote de torneio** (M). Chaveamento, placar, escalação dos times e tarjas animadas com fundo transparente para OBS.

### Edição

- [x] **Marcar melhores momentos** (P). Uma tecla marca durante a reprodução e um botão corta e junta os trechos.
- [x] **Congelar quadro, câmera lenta gradual e zoom automático no lance** (M).
- [x] **Ondas e batidas da música** (M). Cortes que encaixam no ritmo.
- [x] **Fundo verde e máscaras** (M). Câmera do criador sobre o gameplay.
- [x] **Exportar GIF e vídeo com transparência** (M). Figurinhas para Discord e alertas de live.
- [x] **Selecionar vários itens com o dedo e zoom na prévia** (P).

### Publicação e comunidade

- [x] **Assistente de publicação** (P). Título, descrição, hashtags, capítulos tirados da linha do tempo e aviso de duração por rede.
- [x] **Prévia da thumbnail** (P). Como ela aparece pequena, no celular e ao lado de outras.
- [x] **Galeria de cenas da comunidade** (G). Salvar uma cena como modelo e compartilhar por arquivo ou link.
- [x] **Trocar o idioma do vídeo** (P). Duplicar o projeto em inglês ou português com os nomes e descrições oficiais.

### Segurança do trabalho

- [x] **Cópia automática numa pasta do computador e lembrete de backup** (M).
- [x] **Abrir sem internet** (M). O editor e as mídias já usadas ficam guardados no aparelho.

## Limites conhecidos

- O GitHub Pages aceita sites de até 1 GB e 100 GB de tráfego por mês (limite flexível). O site tem cerca de 640 MB, quase tudo vídeo. Se o tráfego crescer, mover `public/kit/video` para outro serviço.
- Limpar os dados do navegador apaga os projetos. O arquivo de projeto é a cópia de segurança.

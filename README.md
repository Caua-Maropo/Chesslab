# ChessLab

ChessLab é um aplicativo web de análise de partidas de xadrez, com interface responsiva para celular e desktop.

## Tecnologias
- React + TypeScript + Vite
- chess.js para leitura de PGN e regras
- Stockfish WebAssembly para análise local
- API pública do Lichess para importar partidas
- localStorage para histórico e revisões no dispositivo

## Recursos
- Importar PGN por texto ou arquivo
- Navegar pelos lances da partida
- Analisar a posição atual com Stockfish no navegador
- Revisar uma partida inteira, avaliando cada posição em sequência
- Comparar o lance jogado com a primeira escolha do motor
- Classificar lances como melhor lance, bom, imprecisão, erro ou blunder
- Mostrar a perda estimada em centipawns e a alternativa principal do motor
- Estatísticas acumuladas das partidas revisadas, incluindo perda média e dados separados por cor
- Importar partidas públicas recentes do Lichess
- Salvar partidas e revisões no armazenamento local do navegador

## Como funciona a revisão completa
A revisão executa uma análise Stockfish em cada posição da partida. A classificação compara a avaliação da posição antes e depois do lance, na perspectiva do jogador que moveu. Os limites de classificação são heurísticos e a avaliação pode mudar com a profundidade escolhida; não equivalem a uma porcentagem oficial de precisão.

A revisão é executada localmente no navegador. O tempo de processamento depende do tamanho da partida, da profundidade e do dispositivo. O histórico não tem um limite fixo de 30 partidas, mas continua sujeito à capacidade de armazenamento local do navegador.

## Limitações atuais
- O histórico e as estatísticas ficam no dispositivo/browser em que foram criados; ainda não há sincronização em nuvem.
- As explicações atuais resumem a perda de avaliação e mostram a alternativa do Stockfish. O treinador com explicações estratégicas em linguagem natural ainda será uma etapa separada.
- A integração atual com Lichess importa partidas públicas recentes; OAuth e histórico privado ainda não estão implementados.

## Executar localmente
```bash
npm install
npm run dev
```

## Gerar build
```bash
npm run build
```

Stockfish é distribuído sob GPL-3.0. Consulte e cumpra os termos das dependências antes de redistribuir.

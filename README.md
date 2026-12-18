# ChessLab

ChessLab é um aplicativo web de análise de partidas de xadrez, com interface responsiva para celular e desktop.

## Tecnologias
- React + TypeScript + Vite
- chess.js para leitura de PGN e regras
- Stockfish WebAssembly para análise local
- API pública do Lichess para importar partidas
- localStorage para histórico local

## Executar localmente
```bash
npm install
npm run dev
```

## Gerar build
```bash
npm run build
```

## Recursos da primeira versão
- Importar PGN por texto ou arquivo
- Navegar pelos lances da partida
- Analisar a posição atual com Stockfish no navegador
- Importar partidas públicas recentes do Lichess
- Salvar histórico localmente

Esta versão ainda não faz análise automática completa lance a lance. Isso será desenvolvido nas próximas etapas.

Stockfish é distribuído sob GPL-3.0. Consulte e cumpra os termos das dependências antes de redistribuir.
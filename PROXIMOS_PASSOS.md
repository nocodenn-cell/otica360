# Próximos passos — Ótica 360

## P0 — Quebrado/travado

## P1 — Falta para lançar (MVP)
- Validar o movimento em Safari/iOS e em dispositivos de baixo desempenho (perfil de FPS no Chrome DevTools) antes do lançamento.
- Testar manualmente o `prefers-reduced-motion` no Windows/macOS (Ver animações: desligado) em todas as telas principais.

## P2 — Melhoria
- Animações de saída em modais e toasts (hoje só há entrada; a saída exige `AnimatePresence` do `framer-motion`, já instalado e ainda não usado).
- Contagem animada (count-up) nos valores dos KPIs do dashboard.
- Feedback de sucesso (ícone de confirmação) em botões de salvar.
- Estados de carregamento com skeleton, quando houver carregamento assíncrono (hoje os dados são locais e síncronos).
- Decidir se o GSAP será adotado: não está instalado; o movimento atual usa CSS e `framer-motion` já presente, sem nova dependência.
- Aviso de WebSocket do HMR (`ws://localhost:3000`) no console em desenvolvimento: configuração do Vite, não afeta o build.

## Feito
- 2026-11-28 — Sistema de movimento em CSS (tokens de easing/duração, transições de página, entrada de modais, toasts, feedback de pressão em botões, entrada escalonada e elevação dos KPIs, gráficos com animação curta) e suporte a `prefers-reduced-motion`.

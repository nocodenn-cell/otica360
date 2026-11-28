# Próximos passos — Ótica 360

## P0 — Quebrado/travado

## P1 — Falta para lançar (MVP)
- Revisar visualmente as telas de Leads, Pós-venda, Mensagens, Marketing, Produtos e Relatórios com dados reais (hoje o app abre sem dados, então só as telas vazias foram conferidas no navegador).
- Validar o movimento em Safari/iOS e em dispositivos de baixo desempenho (perfil de FPS no Chrome DevTools) antes do lançamento.
- Testar manualmente o `prefers-reduced-motion` no Windows/macOS (Ver animações: desligado) em todas as telas principais.

## P2 — Melhoria
- Decidir o nome da marca: a sidebar mostra "Ateliê da Ótica" (texto original) e o projeto se chama "Ótica 360".
- Redesenhar tela de login no novo padrão visual (hoje só herdou a paleta e a tipografia).
- Adotar GSAP para timelines de entrada do dashboard, se fizer sentido: não está instalado; o movimento atual usa CSS e `framer-motion` já presente.
- Animações de saída em modais e toasts (hoje só há entrada; a saída exige `AnimatePresence` do `framer-motion`, já instalado e ainda não usado).
- Contagem animada (count-up) nos valores dos KPIs do dashboard.
- Feedback de sucesso (ícone de confirmação) em botões de salvar.
- Estados de carregamento com skeleton, quando houver carregamento assíncrono (hoje os dados são locais e síncronos).
- Aviso de WebSocket do HMR (`ws://localhost:3000`) no console em desenvolvimento: configuração do Vite, não afeta o build.

## Feito
- 2026-11-28 — Reformulação visual: identidade em tokens (paleta slate + azul de marca, raio, sombras), sidebar escura agrupada por fluxo (Comercial, Relacionamento, Gestão), cabeçalho com trilha do módulo, dashboard reorganizado em indicador principal, KPIs de apoio, gráficos com legenda, operação e últimas vendas; cartões, tabelas e modais padronizados em todas as telas. Sem mudança de regras de negócio, rotas ou dados.
- 2026-11-28 — Sistema de movimento em CSS (tokens de easing/duração, transições de página, entrada de modais, toasts, feedback de pressão em botões, entrada escalonada e elevação dos KPIs, gráficos com animação curta) e suporte a `prefers-reduced-motion`.

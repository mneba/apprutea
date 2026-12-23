// =====================================================================
// SERVIÇO DA ÁREA DE RELATÓRIOS
// =====================================================================
//
// Duas chamadas, duas RPCs. Nenhum cálculo aqui: a agregação inteira mora no
// Postgres (ver sql/2026-10-01_fn_liquidacoes_periodo.sql e
// sql/2026-10-01_fn_estrutura_visivel.sql).
//
// Isso não é preguiça — é a regra do projeto. Caixa e carteira somam entre
// rotas mas não entre dias; a ganancia é rateio proporcional sobre o abatido;
// o percentual é recalculado e nunca promediado. Refazer qualquer uma dessas
// contas aqui criaria uma segunda verdade, que é exatamente o que custou a
// este projeto quatro correções em frentes diferentes.

import { createClient } from '@/lib/supabase/client';
import type {
  ClientesRelatorio, CobrancaPeriodo, ConsolidadoDia, EstruturaVisivel, FiltrosClientes,
  FiltrosCobranca, FiltrosMovimentacoes, FiltrosVendas, LiquidacoesPeriodo,
  MovimentacoesPeriodo, ResumoSemanal, VendasPeriodo,
} from '@/types/relatorios';

const supabase = createClient();

const VAZIA: EstruturaVisivel = { sucesso: false, paises: [] };

export const relatoriosService = {
  /**
   * Uma linha por rota num dia: caixa inicial, cobrado, vendas, saídas,
   * entradas, caixa final, carteira e microsseguro. A tela manda todas as rotas
   * que o usuário enxerga (para o status do topo) e mostra só as marcadas.
   * Ver sql/2026-12-23_consolidado_do_dia.sql.
   */
  async buscarConsolidadoDia(rotaIds: string[], dia: string): Promise<ConsolidadoDia> {
    const { data, error } = await supabase.rpc('fn_consolidado_dia', {
      p_rotas: rotaIds,
      p_dia: dia,
    });
    if (error) {
      console.error('Erro ao buscar o consolidado do dia:', error);
      return { sucesso: false, mensagem: error.message, linhas: [] };
    }
    const r = (data ?? {}) as ConsolidadoDia;
    return { ...r, linhas: r.linhas ?? [] };
  },

  /**
   * Uma linha por rota e semana (segunda a domingo, pela data da liquidação).
   * A tela monta as colunas e a aba Total; a conta é toda do banco — ver
   * sql/2026-12-16_resumo_semanal.sql.
   */
  async buscarResumoSemanal(rotaIds: string[], de: string, ate: string): Promise<ResumoSemanal> {
    const { data, error } = await supabase.rpc('fn_resumo_semanal', {
      p_rotas: rotaIds,
      p_de: de,
      p_ate: ate,
    });
    if (error) {
      console.error('Erro ao buscar resumo semanal:', error);
      return { sucesso: false, mensagem: error.message, rotas: [], linhas: [] };
    }
    const r = (data ?? {}) as ResumoSemanal;
    return { ...r, rotas: r.rotas ?? [], linhas: r.linhas ?? [] };
  },

  /**
   * A árvore país › estado › cidade › empresa › rota que o usuário pode ver.
   * Já recortada pelo perfil — a tela não decide quem vê o quê.
   */
  async buscarEstrutura(): Promise<EstruturaVisivel> {
    const { data, error } = await supabase.rpc('fn_estrutura_visivel');

    if (error) {
      console.error('Erro ao buscar estrutura visível:', error);
      return { ...VAZIA, mensagem: error.message };
    }

    const r = (data ?? VAZIA) as EstruturaVisivel;
    return { ...r, paises: r.paises ?? [] };
  },

  /**
   * Consolidado, série diária e quebra por rota de um intervalo.
   *
   * `detalhe` liga a lista por empréstimo, que num mês de país inteiro são
   * milhares de linhas — por isso só é pedida quando o usuário abre o modal
   * da ganancia.
   */
  async buscarLiquidacoesPeriodo(
    rotaIds: string[],
    de: string,
    ate: string,
    detalhe = false
  ): Promise<LiquidacoesPeriodo | null> {
    const { data, error } = await supabase.rpc('fn_liquidacoes_periodo', {
      p_rotas: rotaIds,
      p_de: de,
      p_ate: ate,
      p_detalhe: detalhe,
    });

    if (error) {
      console.error('Erro ao buscar liquidações do período:', error);
      return null;
    }

    const r = data as LiquidacoesPeriodo | null;
    if (!r) return null;

    // A função devolve `[]` nas listas, mas um payload truncado não pode
    // derrubar a tela inteira.
    return {
      ...r,
      por_dia: r.por_dia ?? [],
      por_rota: r.por_rota ?? [],
      por_emprestimo: r.por_emprestimo ?? [],
    };
  },

  /**
   * A listagem atrás do total cobrado: pagamentos e não pagos na mesma lista.
   *
   * Os totais devolvidos são do FILTRO inteiro, não da página — o rodapé
   * precisa dizer o universo, senão o usuário lê o subtotal como total.
   */
  async buscarCobranca(
    rotaIds: string[],
    de: string,
    ate: string,
    filtros: FiltrosCobranca = {}
  ): Promise<CobrancaPeriodo | null> {
    const { data, error } = await supabase.rpc('fn_cobranca_periodo', {
      p_rotas: rotaIds,
      p_de: de,
      p_ate: ate,
      // String vazia tem de virar NULL: o filtro do banco testa `IS NULL`, e
      // '' passaria a ser um termo de busca que não casa com nada.
      p_busca: filtros.busca?.trim() || null,
      p_tipo: filtros.tipo || null,
      p_forma: filtros.forma || null,
      p_limite: filtros.limite ?? 500,
      p_offset: filtros.offset ?? 0,
    });

    if (error) {
      console.error('Erro ao buscar a cobrança do período:', error);
      return null;
    }

    const r = data as CobrancaPeriodo | null;
    if (!r) return null;

    return { ...r, linhas: r.linhas ?? [] };
  },

  /**
   * A listagem atrás do total emprestado, com a renovação classificada em
   * MAIOR/IGUAL/MENOR contra o empréstimo anterior do cliente.
   */
  async buscarVendas(
    rotaIds: string[],
    de: string,
    ate: string,
    filtros: FiltrosVendas = {}
  ): Promise<VendasPeriodo | null> {
    const { data, error } = await supabase.rpc('fn_vendas_periodo', {
      p_rotas: rotaIds,
      p_de: de,
      p_ate: ate,
      p_busca: filtros.busca?.trim() || null,
      p_tipo: filtros.tipo || null,
      p_classe: filtros.classe || null,
      p_limite: filtros.limite ?? 100,
      p_offset: filtros.offset ?? 0,
    });

    if (error) {
      console.error('Erro ao buscar as vendas do período:', error);
      return null;
    }

    const r = data as VendasPeriodo | null;
    if (!r) return null;

    return { ...r, linhas: r.linhas ?? [] };
  },

  /**
   * As movimentações do período — a lista do painel de Entradas e Saídas.
   *
   * Não inclui empréstimo nem cobrança de parcela: esses dois têm painel
   * próprio no mesmo relatório, e contá-los aqui mostraria o mesmo dinheiro
   * duas vezes na mesma tela.
   *
   * `por_categoria` vem como lista aberta: a RPC agrupa pelo que existir em
   * `financeiro`, sem nomes fixos. Aporte e retirada aparecem por si.
   */
  async buscarMovimentacoes(
    rotaIds: string[],
    de: string,
    ate: string,
    filtros: FiltrosMovimentacoes = {}
  ): Promise<MovimentacoesPeriodo | null> {
    const { data, error } = await supabase.rpc('fn_movimentacoes_periodo', {
      p_rotas: rotaIds,
      p_de: de,
      p_ate: ate,
      p_busca: filtros.busca?.trim() || null,
      p_tipo: filtros.tipo || null,
      p_categoria: filtros.categoria || null,
      p_limite: filtros.limite ?? 100,
      p_offset: filtros.offset ?? 0,
      // A mesma RPC serve os dois cards: a única diferença entre eles é de
      // qual conta o dinheiro saiu ou entrou.
      p_tipo_conta: filtros.tipoConta ?? 'ROTA',
    });

    if (error) {
      console.error('Erro ao buscar as movimentações do período:', error);
      return null;
    }

    const r = data as MovimentacoesPeriodo | null;
    if (!r) return null;

    return { ...r, por_categoria: r.por_categoria ?? [], linhas: r.linhas ?? [] };
  },

  /**
   * O relatório de clientes. Uma função, filtros combináveis — ver
   * sql/2026-10-09_fn_clientes.sql.
   *
   * `null` em cada filtro é "ignore este", não "zero". Por isso os `?? null`
   * em vez de `|| 0`: `atrasoMin: 0` significaria "atraso de pelo menos
   * zero", que é todo mundo, e `0 || null` daria null por acidente.
   */
  async buscarClientes(
    rotaIds: string[],
    data: string,
    filtros: FiltrosClientes = {}
  ): Promise<ClientesRelatorio | null> {
    const { data: d, error } = await supabase.rpc('fn_clientes', {
      p_rotas: rotaIds,
      p_data: data,
      p_situacao: filtros.situacao ?? 'COM_ABERTO',
      p_atraso_min: filtros.atrasoMin ?? null,
      p_sem_contato_dias: filtros.semContatoDias ?? null,
      p_vence_de_dias: filtros.venceDeDias ?? null,
      p_vence_ate_dias: filtros.venceAteDias ?? null,
      p_pagou_de: filtros.pagouDe ?? null,
      p_pagou_ate: filtros.pagouAte ?? null,
      p_principal_min: filtros.principalMin ?? null,
      p_taxa_min: filtros.taxaMin ?? null,
      p_taxa_max: filtros.taxaMax ?? null,
      // Array vazio vira nulo: a funcao trata os dois como todas, e mandar
      // [] seria pedir nenhuma periodicidade.
      p_frequencias: filtros.frequencias?.length ? filtros.frequencias : null,
      p_ordenar: filtros.ordenar ?? 'ATRASO',
      p_busca: filtros.busca?.trim() || null,
      p_limite: filtros.limite ?? 100,
      p_offset: filtros.offset ?? 0,
    });

    if (error) {
      console.error('Erro ao buscar o relatório de clientes:', error);
      return null;
    }

    const r = d as ClientesRelatorio | null;
    if (!r) return null;

    return { ...r, faixas: r.faixas ?? [], linhas: r.linhas ?? [] };
  },
};

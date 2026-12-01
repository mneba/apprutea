// =====================================================
// SERVICE DO MÓDULO DE CLIENTES - SISTEMA APPRUTEA
// Integrado com Functions do Supabase
// =====================================================

import { createClient } from '@/lib/supabase/client';
import type {
  ClienteComTotais,
  Cliente,
  Emprestimo,
  Parcela,
  Segmento,
  RotaSimples,
  ContagemClientes,
  FiltrosClientes,
  NovaVendaInput,
  RenovacaoInput,
  PagamentoInput,
  AtualizarClienteInput,
  RespostaNovaVenda,
  RespostaPagamento,
  ProximaParcela,
  EmprestimoHistorico,
  ParcelaView,
  LinhaExportacaoEmprestimo,
  HistoricoCliente,
} from '@/types/clientes';

// =====================================================
// SERVICE PRINCIPAL
// =====================================================

export const clientesService = {
  // Suspender ou reativar cliente. 'REATIVAR' recalcula ATIVO/INATIVO
  // conforme empréstimos vivos (regra no banco). Retorna o novo status.
  //
  // O motivo é OBRIGATÓRIO para SUSPENDER e opcional para REATIVAR — a
  // exigência vive no banco, não aqui, porque é lá que a linha do
  // histórico é gravada. A mensagem de recusa vem de lá e pode ir direta
  // para a tela.
  async definirStatusCliente(
    clienteId: string,
    acao: 'SUSPENDER' | 'REATIVAR',
    motivo?: string
  ): Promise<string> {
    const supabase = createClient();
    const { data, error } = await supabase.rpc('fn_definir_status_cliente', {
      p_cliente_id: clienteId,
      p_acao: acao,
      p_motivo: motivo?.trim() || null,
    });
    if (error) {
      console.error('Erro ao definir status do cliente:', error);
      throw error;
    }
    return data as string;
  },

  // A vida do cadastro, mais recente primeiro: criação, alterações de
  // campo e suspensões.
  //
  // Vazia para cliente mexido antes de 16/10/2026 (status) e 18/10/2026
  // (campos): o histórico começa onde começou o registro, e não há de onde
  // deduzir o que passou.
  async buscarHistoricoCliente(clienteId: string): Promise<HistoricoCliente[]> {
    const supabase = createClient();
    const { data, error } = await supabase.rpc('fn_cliente_historico', {
      p_cliente_id: clienteId,
    });
    if (error) {
      console.error('Erro ao buscar histórico do cliente:', error);
      return [];
    }
    return (data || []) as HistoricoCliente[];
  },

  // ==================================================
  // BUSCAR CLIENTES (LISTAGEM)
  // ==================================================
  async buscarClientes(filtros: FiltrosClientes): Promise<ClienteComTotais[]> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_buscar_clientes', {
      p_empresa_id: filtros.empresa_id,
      p_rota_id: filtros.rota_id || null,
      p_status: filtros.status || null,
      p_busca: filtros.busca || null,
      p_limite: filtros.limite || 1000,
      p_offset: filtros.offset || 0,
      p_frequencias: (filtros as any).frequencias && (filtros as any).frequencias.length > 0
        ? (filtros as any).frequencias
        : null,
    });
    
    if (error) {
      console.error('Erro ao buscar clientes:', error);
      return [];
    }
    
    return (data || []).map((c: any) => ({
      ...c,
      rotas_ids: c.rotas_ids || [],
    }));
  },

  // ==================================================
  // BUSCAR DETALHES DO CLIENTE
  // ==================================================
  async buscarClienteDetalhes(clienteId: string): Promise<Cliente | null> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_buscar_cliente_detalhes', {
      p_cliente_id: clienteId,
    });
    
    if (error) {
      console.error('Erro ao buscar detalhes do cliente:', error);
      return null;
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    if (!resultado) return null;
    
    return {
      ...resultado,
      rotas_ids: resultado.rotas_ids || [],
    };
  },

  // ==================================================
  // BUSCAR EMPRÉSTIMOS DO CLIENTE (Query Direta)
  // ==================================================
  async buscarEmprestimosCliente(
    clienteId: string, 
    apenasAtivos: boolean = false
  ): Promise<Emprestimo[]> {
    const supabase = createClient();
    
    let query = supabase
      .from('emprestimos')
      .select(`
        *,
        rotas:rota_id (nome),
        vendedores:vendedor_id (nome)
      `)
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false });
    
    if (apenasAtivos) {
      query = query.eq('status', 'ATIVO');
    }
    
    const { data, error } = await query;
    
    if (error) {
      console.error('Erro ao buscar empréstimos:', error);
      return [];
    }
    
    return (data || []).map((e: any) => ({
      ...e,
      rota_nome: e.rotas?.nome,
      vendedor_nome: e.vendedores?.nome,
      percentual_pago: e.valor_total > 0 ? Math.round((e.valor_pago / e.valor_total) * 100) : 0,
    }));
  },

  // ==================================================
  // BUSCAR ÚLTIMO EMPRÉSTIMO DO CLIENTE
  // ==================================================
  async buscarUltimoEmprestimo(clienteId: string): Promise<Emprestimo | null> {
    const supabase = createClient();
    
    const { data, error } = await supabase
      .from('emprestimos')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();
    
    if (error) {
      console.error('Erro ao buscar último empréstimo:', error);
      return null;
    }
    
    return data;
  },

  // ==================================================
  // BUSCAR PARCELAS DO EMPRÉSTIMO (Query Direta)
  // ==================================================
  async buscarParcelasEmprestimo(emprestimoId: string): Promise<Parcela[]> {
    const supabase = createClient();
    
    const { data, error } = await supabase
      .from('emprestimo_parcelas')
      .select('*')
      .eq('emprestimo_id', emprestimoId)
      .order('numero_parcela', { ascending: true });
    
    if (error) {
      console.error('Erro ao buscar parcelas:', error);
      return [];
    }
    
    return (data || []).map((p: any) => ({
      ...p,
      valor_total_parcela: p.valor_parcela + (p.valor_multa || 0),
      esta_atrasada: new Date(p.data_vencimento) < new Date() && ['PENDENTE', 'PARCIAL'].includes(p.status),
    }));
  },

  // ==================================================
  // CONTAR PARCELAS PAGAS
  // ==================================================
  async contarParcelasPagas(emprestimoId: string): Promise<number> {
    const supabase = createClient();
    
    const { data, error } = await supabase
      .from('emprestimo_parcelas')
      .select('status')
      .eq('emprestimo_id', emprestimoId);
    
    if (error) {
      console.error('Erro ao contar parcelas:', error);
      return 0;
    }
    
    return (data || []).filter((p: any) => p.status?.toUpperCase() === 'PAGO').length;
  },

  // ==================================================
  // BUSCAR PRÓXIMA PARCELA A PAGAR (RPC Existente)
  // ==================================================
  async buscarProximaParcela(emprestimoId: string): Promise<ProximaParcela | null> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_buscar_proxima_parcela_a_pagar', {
      p_emprestimo_id: emprestimoId,
    });
    
    if (error) {
      console.error('Erro ao buscar próxima parcela:', error);
      return null;
    }
    
    // Retorna o primeiro resultado se for array
    const resultado = Array.isArray(data) ? data[0] : data;
    return resultado || null;
  },

  // ==================================================
  // CONSULTAR PARCELA PARA PAGAMENTO (RPC Existente)
  // ==================================================
  async consultarParcelaPagamento(parcelaId: string): Promise<any> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_consultar_parcela_para_pagamento', {
      p_parcela_id: parcelaId,
    });
    
    if (error) {
      console.error('Erro ao consultar parcela:', error);
      return null;
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    return resultado || null;
  },

  // ==================================================
  // BUSCAR SEGMENTOS
  // ==================================================
  async buscarSegmentos(): Promise<Segmento[]> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_buscar_segmentos');
    
    if (error) {
      console.error('Erro ao buscar segmentos:', error);
      return [];
    }
    
    return data || [];
  },

  // ==================================================
  // BUSCAR ROTAS DA EMPRESA
  // ==================================================
  async buscarRotasEmpresa(empresaId: string): Promise<RotaSimples[]> {
    const supabase = createClient();
    
    // Rotas tem vendedor_id diretamente
    const { data, error } = await supabase
      .from('rotas')
      .select(`
        id,
        nome,
        descricao,
        status,
        quantidade_clientes,
        vendedor_id,
        vendedores (
          id,
          nome
        )
      `)
      .eq('empresa_id', empresaId)
      .eq('status', 'ATIVA')
      .order('nome');
    
    if (error) {
      console.error('Erro ao buscar rotas:', error);
      return [];
    }
    
    return (data || []).map((r: any) => ({
      id: r.id,
      nome: r.nome,
      codigo: '',
      cidade_nome: undefined,
      qtd_clientes: r.quantidade_clientes || 0,
      status: r.status,
      vendedor_id: r.vendedor_id,
      vendedor_nome: r.vendedores?.nome,
    }));
  },

  // ==================================================
  // CONTAR CLIENTES
  // ==================================================
  async contarClientes(
    empresaId: string, 
    rotaId?: string
  ): Promise<ContagemClientes> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_contar_clientes', {
      p_empresa_id: empresaId,
      p_rota_id: rotaId || null,
    });
    
    if (error) {
      console.error('Erro ao contar clientes:', error);
      return {
        total: 0,
        ativos: 0,
        inativos: 0,
        suspensos: 0,
        com_emprestimo_ativo: 0,
        com_parcelas_atrasadas: 0,
      };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    return resultado || {
      total: 0,
      ativos: 0,
      inativos: 0,
      suspensos: 0,
      com_emprestimo_ativo: 0,
      com_parcelas_atrasadas: 0,
    };
  },

  // ==================================================
  // NOVA VENDA COMPLETA (CLIENTE + EMPRÉSTIMO)
  // ==================================================
  async novaVendaCompleta(input: NovaVendaInput): Promise<RespostaNovaVenda> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_nova_venda_completa', {
      p_cliente_id: input.cliente_id || null,
      p_cliente_nome: input.cliente_nome || null,
      p_cliente_documento: input.cliente_documento || null,
      p_cliente_telefone: input.cliente_telefone || null,
      p_cliente_telefone_fixo: input.cliente_telefone_fixo || null,
      p_cliente_email: input.cliente_email || null,
      p_cliente_endereco: input.cliente_endereco || null,
      p_cliente_endereco_comercial: input.cliente_endereco_comercial || null,
      p_cliente_segmento_id: input.cliente_segmento_id || null,
      p_cliente_foto_url: input.cliente_foto_url || null,
      p_cliente_observacoes: input.cliente_observacoes || null,
      p_valor_principal: input.valor_principal,
      p_numero_parcelas: input.numero_parcelas,
      p_taxa_juros: input.taxa_juros,
      p_frequencia: input.frequencia,
      p_data_primeiro_vencimento: input.data_primeiro_vencimento,
      p_dia_semana_cobranca: input.dia_semana_cobranca || null,
      p_dias_semana_cobranca: input.dias_semana_cobranca || null,
      p_dia_mes_cobranca: input.dia_mes_cobranca || null,
      p_dias_mes_cobranca: input.dias_mes_cobranca || null,
      p_iniciar_proximo_mes: input.iniciar_proximo_mes || false,
      p_observacoes: input.observacoes || null,
      p_empresa_id: input.empresa_id,
      p_rota_id: input.rota_id,
      p_vendedor_id: input.vendedor_id || null,
      p_user_id: input.user_id,
      p_latitude: input.latitude || null,
      p_longitude: input.longitude || null,
      p_microseguro_valor: input.microseguro_valor || null,
    });
    
    if (error) {
      console.error('Erro na nova venda:', error);
      return { success: false, error: error.message };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    
    if (!resultado) {
      return { success: false, error: 'Resposta vazia do servidor' };
    }
    
    // A função retorna 'sucesso' (português)
    return {
      success: resultado.sucesso === true,
      cliente_id: resultado.cliente_id,
      emprestimo_id: resultado.emprestimo_id,
      error: resultado.mensagem || resultado.error,
    };
  },

  // ==================================================
  // RENOVAR EMPRÉSTIMO
  // ==================================================
  async renovarEmprestimo(input: RenovacaoInput): Promise<RespostaNovaVenda> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_renovar_emprestimo', {
      p_cliente_id: input.cliente_id,
      p_valor_principal: input.valor_principal,
      p_numero_parcelas: input.numero_parcelas,
      p_taxa_juros: input.taxa_juros,
      p_frequencia: input.frequencia,
      p_data_primeiro_vencimento: input.data_primeiro_vencimento,
      p_empresa_id: input.empresa_id,
      p_rota_id: input.rota_id,
      p_vendedor_id: input.vendedor_id || null,
      p_user_id: input.user_id,
      p_dia_semana_cobranca: input.dia_semana_cobranca || null,
      p_dias_semana_cobranca: input.dias_semana_cobranca || null,
      p_dia_mes_cobranca: input.dia_mes_cobranca || null,
      p_dias_mes_cobranca: input.dias_mes_cobranca || null,
      p_iniciar_proximo_mes: input.iniciar_proximo_mes || false,
      p_observacoes: input.observacoes || null,
      p_latitude: input.latitude || null,
      p_longitude: input.longitude || null,
      p_microseguro_valor: input.microseguro_valor || null,
    });
    
    if (error) {
      console.error('Erro na renovação:', error);
      return { success: false, error: error.message };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    
    // A função retorna 'sucesso' (português)
    return {
      success: resultado?.sucesso === true,
      cliente_id: resultado?.cliente_id,
      emprestimo_id: resultado?.emprestimo_id,
      error: resultado?.mensagem || resultado?.error,
    };
  },

  // ==================================================
  // VENDA ADICIONAL (SEGUNDO EMPRÉSTIMO)
  // ==================================================
  async vendaAdicional(input: RenovacaoInput): Promise<RespostaNovaVenda> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_nova_venda_adicional', {
      p_cliente_id: input.cliente_id,
      p_valor_principal: input.valor_principal,
      p_numero_parcelas: input.numero_parcelas,
      p_taxa_juros: input.taxa_juros,
      p_frequencia: input.frequencia,
      p_data_primeiro_vencimento: input.data_primeiro_vencimento,
      p_empresa_id: input.empresa_id,
      p_rota_id: input.rota_id,
      p_vendedor_id: input.vendedor_id || null,
      p_user_id: input.user_id,
      p_dia_semana_cobranca: input.dia_semana_cobranca || null,
      p_dias_semana_cobranca: input.dias_semana_cobranca || null,
      p_dia_mes_cobranca: input.dia_mes_cobranca || null,
      p_dias_mes_cobranca: input.dias_mes_cobranca || null,
      p_iniciar_proximo_mes: input.iniciar_proximo_mes || false,
      p_observacoes: input.observacoes || null,
      p_latitude: input.latitude || null,
      p_longitude: input.longitude || null,
      p_microseguro_valor: input.microseguro_valor || null,
    });
    
    if (error) {
      console.error('Erro na venda adicional:', error);
      return { success: false, error: error.message };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    
    // A função retorna 'sucesso' (português)
    return {
      success: resultado?.sucesso === true,
      cliente_id: resultado?.cliente_id,
      emprestimo_id: resultado?.emprestimo_id,
      error: resultado?.mensagem || resultado?.error,
    };
  },

  // ==================================================
  // REGISTRAR PAGAMENTO
  // ==================================================
  async registrarPagamento(input: PagamentoInput): Promise<RespostaPagamento> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_registrar_pagamento', {
      p_parcela_id: input.parcela_id,
      p_valor_pagamento: input.valor_pagamento,
      p_valor_credito: input.valor_credito || 0,
      p_forma_pagamento: input.forma_pagamento,
      p_observacoes: input.observacoes || null,
      p_latitude: input.latitude || null,
      p_longitude: input.longitude || null,
      p_precisao_gps: input.precisao_gps || null,
      p_liquidacao_id: input.liquidacao_id || null,
    });
    
    if (error) {
      console.error('Erro no pagamento:', error);
      return { success: false, error: error.message };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    
    return {
      success: resultado?.success !== false,
      parcela_id: resultado?.parcela_id,
      emprestimo_quitado: resultado?.emprestimo_quitado,
      error: resultado?.error,
    };
  },

  // ==================================================
  // ATUALIZAR CLIENTE
  // ==================================================
  async atualizarCliente(input: AtualizarClienteInput): Promise<{ success: boolean; error?: string }> {
    const supabase = createClient();
    
    const { data, error } = await supabase.rpc('fn_atualizar_cliente', {
      p_cliente_id: input.cliente_id,
      p_nome: input.nome || null,
      p_documento: input.documento || null,
      p_telefone_celular: input.telefone_celular || null,
      p_telefone_fixo: input.telefone_fixo || null,
      p_email: input.email || null,
      p_endereco: input.endereco || null,
      p_endereco_comercial: input.endereco_comercial || null,
      p_segmento_id: input.segmento_id || null,
      p_foto_url: input.foto_url || null,
      p_observacoes: input.observacoes || null,
      p_status: input.status || null,
    });
    
    if (error) {
      console.error('Erro ao atualizar cliente:', error);
      return { success: false, error: error.message };
    }
    
    const resultado = Array.isArray(data) ? data[0] : data;
    
    return {
      success: resultado?.success !== false,
      error: resultado?.error,
    };
  },

  // ==================================================
  // ATUALIZAR PERMITE EMPRESTIMO ADICIONAL
  // ==================================================
  async atualizarPermiteEmprestimoAdicional(
    clienteId: string, 
    permite: boolean
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = createClient();
    
    const { error } = await supabase
      .from('clientes')
      .update({ permite_emprestimo_adicional: permite })
      .eq('id', clienteId);
    
    if (error) {
      console.error('Erro ao atualizar permissão adicional:', error);
      return { success: false, error: error.message };
    }
    
    return { success: true };
  },

  // ==================================================
  // ATUALIZAR PERMITE RENEGOCIAÇÃO
  // ==================================================
  async atualizarPermiteRenegociacao(
    clienteId: string, 
    permite: boolean
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = createClient();
    
    const { error } = await supabase
      .from('clientes')
      .update({ permite_renegociacao: permite })
      .eq('id', clienteId);
    
    if (error) {
      console.error('Erro ao atualizar permissão de renegociação:', error);
      return { success: false, error: error.message };
    }
    
    return { success: true };
  },

  // ==================================================
  // BUSCAR HISTÓRICO DE EMPRÉSTIMOS DO CLIENTE (via view)
  // ==================================================
  async buscarHistoricoEmprestimosCliente(clienteId: string): Promise<{
    ativos: EmprestimoHistorico[];
    finalizados: EmprestimoHistorico[];
  }> {
    const supabase = createClient();
    
    // Buscar empréstimos ativos (ATIVO ou VENCIDO - ainda em cobrança)
    const { data: ativos, error: errorAtivos } = await supabase
      .from('vw_historico_emprestimos_cliente')
      .select('*')
      .eq('cliente_id', clienteId)
      .in('emprestimo_status', ['ATIVO', 'VENCIDO'])
      .order('data_emprestimo', { ascending: false });
    
    if (errorAtivos) {
      console.error('Erro ao buscar empréstimos ativos:', errorAtivos);
    }
    
    // Buscar empréstimos finalizados (QUITADO, CANCELADO, RENEGOCIADO)
    const { data: finalizados, error: errorFinalizados } = await supabase
      .from('vw_historico_emprestimos_cliente')
      .select('*')
      .eq('cliente_id', clienteId)
      .in('emprestimo_status', ['QUITADO', 'CANCELADO', 'RENEGOCIADO'])
      .order('data_emprestimo', { ascending: false });
    
    if (errorFinalizados) {
      console.error('Erro ao buscar empréstimos finalizados:', errorFinalizados);
    }
    
    return {
      ativos: ativos || [],
      finalizados: finalizados || [],
    };
  },

  // ==================================================
  // TOTAL PAGO REAL (em lote) — dinheiro efetivamente recebido
  // Corrige a inflação de emprestimo_parcelas.valor_pago (que conta o crédito
  // em dobro). Fonte: pagamentos_parcelas, descontando crédito usado, só não
  // estornados. Ver BRIEFING_correcao_total_pago_webapp.md.
  // NOTA: correção de LEITURA no front. A raiz é a view
  // vw_historico_emprestimos_cliente (total_pago_parcelas); corrigir lá quando
  // o corpo da view estiver disponível.
  // ==================================================
  // ==================================================
  // ATRASO DO CLIENTE com o crédito parado abatido (30/11/2026)
  // `fn_atraso_cliente`: por parcela em aberto dos empréstimos em aberto, o
  // saldo depois de o crédito cobrir as mais antigas e se está atrasada contra
  // o dia operacional da rota. Falha devolve null: a tela cai na régua antiga.
  // ==================================================
  async buscarAtrasoCliente(clienteId: string): Promise<{
    parcelas: Record<string, boolean>;
    emprestimos: Record<string, boolean>;
  } | null> {
    const supabase = createClient();
    const { data, error } = await supabase.rpc('fn_atraso_cliente', { p_cliente_id: clienteId });
    if (error) {
      console.error('❌ atraso do cliente:', error.message);
      return null;
    }
    const parcelas: Record<string, boolean> = {};
    const emprestimos: Record<string, boolean> = {};
    for (const r of (data || []) as any[]) {
      parcelas[r.parcela_id] = !!r.atrasada;
      emprestimos[r.emprestimo_id] = (emprestimos[r.emprestimo_id] || false) || !!r.atrasada;
    }
    return { parcelas, emprestimos };
  },

  async buscarTotalPagoRealLote(emprestimoIds: string[]): Promise<Record<string, number>> {
    if (!emprestimoIds || emprestimoIds.length === 0) return {};
    const supabase = createClient();

    const { data, error } = await supabase
      .from('pagamentos_parcelas')
      .select('emprestimo_id, valor_pago_atual, valor_credito_usado')
      .in('emprestimo_id', emprestimoIds)
      .eq('estornado', false);

    if (error) {
      console.error('Erro ao buscar total pago real:', error);
      return {};
    }

    const mapa: Record<string, number> = {};
    (data || []).forEach((pp: any) => {
      const real = (Number(pp.valor_pago_atual) || 0) - (Number(pp.valor_credito_usado) || 0);
      mapa[pp.emprestimo_id] = (mapa[pp.emprestimo_id] || 0) + real;
    });
    return mapa;
  },

  // ==================================================
  // BUSCAR PARCELAS DE UM EMPRÉSTIMO (via view)
  // ==================================================
  async buscarParcelasViaView(emprestimoId: string): Promise<ParcelaView[]> {
    const supabase = createClient();
    
    const { data, error } = await supabase
      .from('vw_parcelas_emprestimo')
      .select('*')
      .eq('emprestimo_id', emprestimoId)
      .order('numero_parcela', { ascending: true });
    
    if (error) {
      console.error('Erro ao buscar parcelas:', error);
      return [];
    }
    
    return data || [];
  },

  // ==================================================
  // BUSCAR PAGAMENTOS DAS PARCELAS (inclui estornados)
  // Para o DetalhesPopup do webapp (histórico por parcela).
  // ==================================================
  async buscarPagamentosParcelas(parcelaIds: string[]): Promise<any[]> {
    if (!parcelaIds || parcelaIds.length === 0) return [];
    const supabase = createClient();

    const { data, error } = await supabase
      .from('pagamentos_parcelas')
      .select('id, parcela_id, valor_pago_atual, valor_credito_usado, valor_credito_gerado, liquidacao_id, forma_pagamento, estornado, created_at, data_pagamento, motivo_estorno, estornado_por, data_estorno')
      .in('parcela_id', parcelaIds)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Erro ao buscar pagamentos das parcelas:', error);
      return [];
    }
    return data || [];
  },

  // ==================================================
  // BUSCAR DATAS DAS LIQUIDAÇÕES (id -> data)
  // Regra de fuso: data_liquidacao (DATE) tem precedência; senão
  // data_abertura truncada por substring(0,10). Nunca usar new Date() aqui.
  // ==================================================
  async buscarDatasLiquidacoes(liqIds: string[]): Promise<Record<string, string>> {
    if (!liqIds || liqIds.length === 0) return {};
    const supabase = createClient();

    const { data, error } = await supabase
      .from('liquidacoes_diarias')
      .select('id, data_abertura, data_liquidacao')
      .in('id', liqIds);

    if (error) {
      console.error('Erro ao buscar datas das liquidações:', error);
      return {};
    }

    const mapa: Record<string, string> = {};
    (data || []).forEach((l: any) => {
      const bruto = l.data_liquidacao || l.data_abertura || '';
      mapa[l.id] = typeof bruto === 'string' ? bruto.slice(0, 10) : '';
    });
    return mapa;
  },
  async buscarClienteCompleto(clienteId: string): Promise<{
    cliente: Cliente | null;
    emprestimos: { ativos: EmprestimoHistorico[]; finalizados: EmprestimoHistorico[] };
  }> {
    const supabase = createClient();
    
    // Buscar dados do cliente
    const { data: cliente, error } = await supabase
      .from('clientes')
      .select('*')
      .eq('id', clienteId)
      .single();
    
    if (error) {
      console.error('Erro ao buscar cliente:', error);
      return { cliente: null, emprestimos: { ativos: [], finalizados: [] } };
    }
    
    // Buscar empréstimos
    const emprestimos = await this.buscarHistoricoEmprestimosCliente(clienteId);
    
    return { cliente, emprestimos };
  },

  // ==================================================
  // BUSCAR MICROSEGUROS DO CLIENTE
  // ==================================================
  async buscarMicrosegurosCliente(clienteId: string): Promise<{
    id: string;
    valor: number;
    data_venda: string;
    emprestimo_id?: string;
  }[]> {
    const supabase = createClient();
    
    const { data, error } = await supabase
      .from('microseguro_vendas')
      .select('id, valor, data_venda, emprestimo_id')
      .eq('cliente_id', clienteId)
      .order('data_venda', { ascending: false });
    
    if (error) {
      console.error('Erro ao buscar microseguros do cliente:', error);
      return [];
    }
    
    return data || [];
  },

  // ==================================================
  // HELPERS - CÁLCULOS DE EMPRÉSTIMO
  // ==================================================
  calcularEmprestimo(valorPrincipal: number, taxaJuros: number, numeroParcelas: number) {
    const valorJuros = valorPrincipal * (taxaJuros / 100);
    const valorTotal = valorPrincipal + valorJuros;
    const valorParcela = valorTotal / numeroParcelas;
    
    return {
      valor_principal: valorPrincipal,
      valor_juros: Math.round(valorJuros * 100) / 100,
      valor_total: Math.round(valorTotal * 100) / 100,
      valor_parcela: Math.round(valorParcela * 100) / 100,
      taxa_juros: taxaJuros,
      numero_parcelas: numeroParcelas,
    };
  },

  // ==================================================
  // EXPORTAÇÃO — uma linha por EMPRÉSTIMO
  // ==================================================
  //
  // Origem das exportações CSV e Excel da tela de Clientes. Espelha o
  // relatório do sistema legado do cliente, que é por empréstimo (`ID. VENTA`)
  // e não por cliente — um cliente com dois empréstimos gera duas linhas.
  //
  // A RPC devolve dados crus: `frequencia_pagamento` e os dias de cobrança vêm
  // separados, porque quem monta "Semanal (Sábado)" / "Semanal (Sábado)" é o
  // front, que sabe o idioma da sessão.
  async exportarEmprestimos(
    empresaId: string,
    rotaId?: string | null,
    incluirQuitados = false,
  ): Promise<LinhaExportacaoEmprestimo[]> {
    const supabase = createClient();

    const { data, error } = await supabase.rpc('fn_exportar_emprestimos', {
      p_empresa_id: empresaId,
      p_rota_id: rotaId || null,
      p_incluir_quitados: incluirQuitados,
    });

    if (error) {
      console.error('Erro ao exportar empréstimos:', error);
      throw error;
    }
    return (data || []) as LinhaExportacaoEmprestimo[];
  },

  // Calcular data do primeiro vencimento baseado na frequência
  calcularPrimeiroVencimento(
    frequencia: string, 
    diasAPartirDeHoje: number = 1
  ): string {
    const data = new Date();
    data.setDate(data.getDate() + diasAPartirDeHoje);
    return data.toISOString().split('T')[0];
  },
};

// =====================================================
// HOOKS AUXILIARES
// =====================================================

export const clientesKeys = {
  all: ['clientes'] as const,
  lista: (empresaId: string, filtros?: Partial<FiltrosClientes>) => 
    [...clientesKeys.all, 'lista', empresaId, filtros] as const,
  detalhes: (clienteId: string) => 
    [...clientesKeys.all, 'detalhes', clienteId] as const,
  emprestimos: (clienteId: string) => 
    [...clientesKeys.all, 'emprestimos', clienteId] as const,
  parcelas: (emprestimoId: string) => 
    [...clientesKeys.all, 'parcelas', emprestimoId] as const,
  contagem: (empresaId: string, rotaId?: string) => 
    [...clientesKeys.all, 'contagem', empresaId, rotaId] as const,
  segmentos: () => [...clientesKeys.all, 'segmentos'] as const,
  rotas: (empresaId: string) => [...clientesKeys.all, 'rotas', empresaId] as const,
};
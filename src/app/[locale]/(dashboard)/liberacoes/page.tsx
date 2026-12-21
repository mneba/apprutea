'use client';

import { limitarCasas } from '@/utils/moeda';
import { formatarDataHora as formatarDataHoraRegua } from '@/utils/dateFormat';
import { moeda } from '@/utils/moeda';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  FileText, 
  Clock, 
  CheckCircle2, 
  XCircle,
  Ban, 
  AlertTriangle,
  Filter,
  Search,
  ChevronDown,
  Loader2,
  Calendar,
  User,
  MapPin,
  DollarSign,
  RefreshCw,
  PlusCircle,
  Eye,
  X
} from 'lucide-react';
import { useUser } from '@/contexts/UserContext';
import { InputNumero } from '@/components/ui/InputNumero';
import { createClient } from '@/lib/supabase/client';
import { comCache, chave, temCache, invalidarCache, TTL_CURTO } from '@/lib/cacheDados';
import { solicitacoesService, TIPO_SOLICITACAO_LABELS, STATUS_SOLICITACAO_COLORS, type Solicitacao } from '@/services/solicitacoes';
import { ModalDetalhesCliente } from '@/components/clientes';

// Labels e ícones por tipo de solicitação
const TIPO_CONFIG: Record<string, { titulo: string; subtitulo: string; icone: string; cor: string }> = {
  'ABERTURA_RETROATIVA': { 
    titulo: 'Abertura de Liquidação', 
    subtitulo: 'Abertura Retroativa',
    icone: '📅',
    cor: 'amber'
  },
  'ABERTURA_DIAS_FALTANTES': { 
    titulo: 'Abertura de Liquidação', 
    subtitulo: 'Dias Faltantes',
    icone: '📅',
    cor: 'amber'
  },
  'ESTORNO_PAGAMENTO': { 
    titulo: 'Exclusão de Parcela', 
    subtitulo: 'Estorno de Pagamento',
    icone: '🗑️',
    cor: 'red'
  },
  'VENDA_EXCEDE_LIMITE': { 
    titulo: 'Limite Excedido', 
    subtitulo: 'Venda',
    icone: '💰',
    cor: 'blue'
  },
  'RENOVACAO_EXCEDE_LIMITE': { 
    titulo: 'Limite Excedido', 
    subtitulo: 'Renovação',
    icone: '🔄',
    cor: 'blue'
  },
  'RENOVACAO_EXCEDE_ANTERIOR': { 
    titulo: 'Renovação Excede Último Empréstimo', 
    subtitulo: 'Valor acima do anterior',
    icone: '📈',
    cor: 'amber'
  },
  'VENDA_TAXA_ZERO': {
    titulo: 'Venda a 0% de juros',
    subtitulo: 'Cliente novo, sem juros',
    icone: '0%',
    cor: 'amber'
  },
  'ADICIONAL_EXCEDE_ANTERIOR': {
    titulo: 'Adicional Excede Último Empréstimo',
    subtitulo: 'Valor acima do anterior',
    icone: '📈',
    cor: 'amber'
  },
  'PAGAMENTO_EXCEDE_PARCELAS': {
    titulo: 'Parcelas do dia excedidas',
    subtitulo: 'Pagamento ou quitação acima do limite',
    icone: '🧾',
    cor: 'amber'
  },
  'RENOVACAO_TAXA_ZERO': {
    titulo: 'Empréstimo a 0% de juros',
    subtitulo: 'Renovação ou adicional, sem juros',
    icone: '0%',
    cor: 'amber'
  },
  'DESPESA_EXCEDE_LIMITE': { 
    titulo: 'Limite Excedido', 
    subtitulo: 'Despesa',
    icone: '📤',
    cor: 'red'
  },
  'RECEITA_EXCEDE_LIMITE': { 
    titulo: 'Limite Excedido', 
    subtitulo: 'Receita',
    icone: '📥',
    cor: 'green'
  },
  'CANCELAR_EMPRESTIMO': { 
    titulo: 'Cancelar Empréstimo', 
    subtitulo: 'Cancelamento',
    icone: '❌',
    cor: 'red'
  },
  'REABRIR_LIQUIDACAO': { 
    titulo: 'Reabrir Liquidação', 
    subtitulo: 'Reabertura',
    icone: '🔓',
    cor: 'amber'
  },
  'QUITAR_COM_DESCONTO': { 
    titulo: 'Quitação com Desconto', 
    subtitulo: 'Desconto',
    icone: '💵',
    cor: 'green'
  },
  'CLIENTE_OUTRA_ROTA': { 
    titulo: 'Cliente de Outra Rota', 
    subtitulo: 'Incluir cliente na rota do vendedor',
    icone: '🔀',
    cor: 'purple'
  },
  'RENEGOCIACAO': { 
    titulo: 'Renegociação', 
    subtitulo: 'Autorização de Renegociação',
    icone: '🔄',
    cor: 'blue'
  },
  'EMPRESTIMO_ADICIONAL': { 
    titulo: 'Empréstimo Adicional', 
    subtitulo: 'Autorização de Empréstimo Adicional',
    icone: '➕',
    cor: 'green'
  },
};

// Modal de Detalhes/Ação
function ModalDetalhesSolicitacao({
  solicitacao,
  onClose,
  onAprovar,
  onRejeitar,
  onVendaResolvida,
  loading,
  descreverOrigem,
}: {
  solicitacao: Solicitacao;
  onClose: () => void;
  onAprovar: (motivo?: string) => void;
  onRejeitar: (motivo: string) => void;
  onVendaResolvida?: () => void;
  loading: boolean;
  /** País › Estado › Cidade da empresa; string vazia quando não resolvido */
  descreverOrigem: (s: Solicitacao) => string;
}) {
  const [motivoRejeicao, setMotivoRejeicao] = useState('');
  const [motivoAprovacao, setMotivoAprovacao] = useState('');
  const [mostrarMotivoRejeicao, setMostrarMotivoRejeicao] = useState(false);
  const [mostrarConfirmacao, setMostrarConfirmacao] = useState(false);
  const [detalhesEmprestimo, setDetalhesEmprestimo] = useState<any>(null);
  const [loadingDetalhes, setLoadingDetalhes] = useState(false);
  // Venda pendente (VENDA_EXCEDE_LIMITE)
  const [vendaPendente, setVendaPendente] = useState<any>(null);
  const [loadingVenda, setLoadingVenda] = useState(false);
  const [editVenda, setEditVenda] = useState<any>(null);
  // Renovação pendente (RENOVACAO_EXCEDE_ANTERIOR)
  const [renovacaoPendente, setRenovacaoPendente] = useState<any>(null);
  const [loadingRenovacao, setLoadingRenovacao] = useState(false);
  const [editRenovacao, setEditRenovacao] = useState<any>(null);
  // Se a rota trabalha aos domingos — controla se "Domingo" pode ser
  // escolhido como dia de cobrança semanal
  const [trabalhaDomingo, setTrabalhaDomingo] = useState(true);

  const [movimentacaoPendente, setMovimentacaoPendente] = useState<any>(null);
  const [movimentacaoId, setMovimentacaoId] = useState<string | null>(null);
  // Modal de detalhes do cliente
  const [mostrarDetalhesCliente, setMostrarDetalhesCliente] = useState(false);
  const [clienteParaModal, setClienteParaModal] = useState<any>(null);
  const [loadingCliente, setLoadingCliente] = useState(false);

  // Buscar dados completos do cliente para o modal
  const abrirDetalhesCliente = async () => {
    if (!solicitacao.cliente_id) return;
    
    setLoadingCliente(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('clientes')
        .select('*')
        .eq('id', solicitacao.cliente_id)
        .single();
      
      if (error) throw error;
      
      if (data) {
        setClienteParaModal(data);
        setMostrarDetalhesCliente(true);
      }
    } catch (err) {
      console.error('Erro ao buscar cliente:', err);
    } finally {
      setLoadingCliente(false);
    }
  };

  const statusColors = STATUS_SOLICITACAO_COLORS[solicitacao.status] || STATUS_SOLICITACAO_COLORS['PENDENTE'];
  const tipoConfig = TIPO_CONFIG[solicitacao.tipo_solicitacao] || { 
    titulo: solicitacao.tipo_solicitacao, 
    subtitulo: '', 
    icone: '📋',
    cor: 'gray'
  };

  // Timestamp do banco -> fuso da rota (utils/dateFormat.ts).
  const formatarDataHora = (data: string | null) => formatarDataHoraRegua(data) || '-';

  const formatarDataSimples = (data: string | null) => {
    if (!data) return '-';
    const [ano, mes, dia] = data.split('-');
    return `${dia}/${mes}/${ano}`;
  };

  // Converte timestamp/Date para "YYYY-MM-DD" (formato aceito por <input type="date">)
  const paraDataInput = (input: string | Date) => {
    const d = input instanceof Date ? input : new Date(input);
    const ano = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
  };

  // Limita uma data "YYYY-MM-DD" ao intervalo [min, max] (comparação lexicográfica funciona por ser ISO)
  const clampDataInput = (data: string, min?: string, max?: string) => {
    if (min && data < min) return min;
    if (max && data > max) return max;
    return data;
  };

  const formatarMoeda = (valor: number | null) => {
    if (valor === null || valor === undefined) return '-';
    return moeda(valor);
  };

  // Verificar tipo de solicitação
  const isAbertura = ['ABERTURA_RETROATIVA', 'ABERTURA_DIAS_FALTANTES'].includes(solicitacao.tipo_solicitacao);
  const isExclusaoParcela = solicitacao.tipo_solicitacao === 'ESTORNO_PAGAMENTO';
  const isRenegociacao = solicitacao.tipo_solicitacao === 'RENEGOCIACAO';
  const isEmprestimoAdicional = solicitacao.tipo_solicitacao === 'EMPRESTIMO_ADICIONAL';
  const isAutorizacaoCliente = isRenegociacao || isEmprestimoAdicional;
  // VENDA_TAXA_ZERO / RENOVACAO_TAXA_ZERO (27/11/2026) usam as MESMAS tabelas de
  // pendência e as mesmas RPCs de detalhe e de resolver; só o rótulo muda.
  const isVendaExcedeLimite = ['VENDA_EXCEDE_LIMITE', 'VENDA_TAXA_ZERO'].includes(solicitacao.tipo_solicitacao);
  // ADICIONAL_EXCEDE_ANTERIOR (06/12/2026): mesma pendência e mesmas RPCs.
  const isRenovacaoExcedeAnterior = ['RENOVACAO_EXCEDE_ANTERIOR', 'RENOVACAO_TAXA_ZERO', 'ADICIONAL_EXCEDE_ANTERIOR'].includes(solicitacao.tipo_solicitacao);
  const isAdicionalExcede = solicitacao.tipo_solicitacao === 'ADICIONAL_EXCEDE_ANTERIOR';
  const isMovimentacaoExcedeLimite =
    solicitacao.tipo_solicitacao === 'DESPESA_EXCEDE_LIMITE' ||
    solicitacao.tipo_solicitacao === 'RECEITA_EXCEDE_LIMITE';

  // Carregar detalhes do empréstimo para renegociação
  useEffect(() => {
    const carregarDetalhesEmprestimo = async () => {
      if (!isRenegociacao || !solicitacao.emprestimo_id) return;
      
      setLoadingDetalhes(true);
      try {
        const supabase = createClient();
        
        // Usar RPC para evitar problemas de RLS
        const { data, error } = await supabase.rpc('fn_buscar_detalhes_emprestimo_solicitacao', {
          p_emprestimo_id: solicitacao.emprestimo_id
        });

        if (error) {
          console.error('Erro ao buscar empréstimo:', error);
          setLoadingDetalhes(false);
          return;
        }

        if (data && data.length > 0) {
          setDetalhesEmprestimo(data[0]);
        }
      } catch (err) {
        console.error('Erro ao carregar detalhes do empréstimo:', err);
      } finally {
        setLoadingDetalhes(false);
      }
    };

    carregarDetalhesEmprestimo();
  }, [isRenegociacao, solicitacao.emprestimo_id]);

  // Se a rota trabalha aos domingos — filtra a opção "Domingo" do seletor
  // de dia de cobrança semanal quando a rota não atende nesse dia.
  useEffect(() => {
    const carregarTrabalhaDomingo = async () => {
      if (!solicitacao.rota_id) return;
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('rotas')
          .select('trabalha_domingo')
          .eq('id', solicitacao.rota_id)
          .single();

        if (error) {
          console.error('Erro ao buscar configuração da rota:', error);
          return;
        }

        setTrabalhaDomingo(data?.trabalha_domingo !== false);
      } catch (err) {
        console.error('Erro ao carregar configuração da rota:', err);
      }
    };

    carregarTrabalhaDomingo();
  }, [solicitacao.rota_id]);

  // Se a rota não trabalha domingo, domingo sai do conjunto carregado (dado
  // antigo, ou pedido feito antes da rota mudar de configuração). Sobrando
  // nada, a seleção fica vazia de propósito: o admin tem de escolher.
  //
  // O escalar acompanha o primeiro do conjunto porque `fn_resolver_*_pendente`
  // grava os DOIS a partir do jsonb — deixá-los divergir aqui seria mandar
  // para o banco um dia que a tela não mostra.
  const semDomingo = (prev: any) => {
    const dias: number[] = (prev?.dias_semana_cobranca ?? []).filter((d: number) => d !== 0);
    return { ...prev, dias_semana_cobranca: dias, dia_semana_cobranca: dias.length > 0 ? dias[0] : null };
  };

  useEffect(() => {
    if (trabalhaDomingo) return;
    if ((editVenda?.dias_semana_cobranca ?? []).includes(0)) {
      setEditVenda((prev: any) => (prev ? semDomingo(prev) : prev));
    }
  }, [trabalhaDomingo, editVenda?.dias_semana_cobranca]);

  useEffect(() => {
    if (trabalhaDomingo) return;
    if ((editRenovacao?.dias_semana_cobranca ?? []).includes(0)) {
      setEditRenovacao((prev: any) => (prev ? semDomingo(prev) : prev));
    }
  }, [trabalhaDomingo, editRenovacao?.dias_semana_cobranca]);

  /** Liga/desliga um dia. O último marcado não desliga: o Postgres recusa
   *  semanal sem dia e o aviso só chegaria no aprovar. */
  const alternarDiaPendente = (atual: number[] | null | undefined, dia: number): number[] => {
    const base = atual ?? [];
    if (base.includes(dia)) return base.length === 1 ? base : base.filter(d => d !== dia);
    return [...base, dia].sort((a, b) => a - b);
  };

  const DIAS_SEMANA_OPCOES = [
    { value: '0', label: 'Domingo' },
    { value: '1', label: 'Segunda-feira' },
    { value: '2', label: 'Terça-feira' },
    { value: '3', label: 'Quarta-feira' },
    { value: '4', label: 'Quinta-feira' },
    { value: '5', label: 'Sexta-feira' },
    { value: '6', label: 'Sábado' },
  ];
  const diasSemanaDisponiveis = trabalhaDomingo
    ? DIAS_SEMANA_OPCOES
    : DIAS_SEMANA_OPCOES.filter((d) => d.value !== '0');

  // Carregar detalhes da venda pendente (VENDA_EXCEDE_LIMITE)
  useEffect(() => {
    const carregarVendaPendente = async () => {
      if (!isVendaExcedeLimite || !(solicitacao as any).venda_pendente_id) return;

      setLoadingVenda(true);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc('fn_buscar_detalhes_venda_pendente', {
          p_venda_pendente_id: (solicitacao as any).venda_pendente_id,
        });

        if (error) {
          console.error('Erro ao buscar venda pendente:', error);
          setLoadingVenda(false);
          return;
        }

        if (data && data.length > 0) {
          const vp = data[0];
          setVendaPendente(vp);
          // Estado editável inicializado com os valores atuais
          setEditVenda({
            cliente_nome: vp.cliente_nome ?? '',
            cliente_telefone: vp.cliente_telefone ?? '',
            cliente_telefone_fixo: vp.cliente_telefone_fixo ?? '',
            cliente_email: vp.cliente_email ?? '',
            cliente_endereco: vp.cliente_endereco ?? '',
            cliente_endereco_comercial: vp.cliente_endereco_comercial ?? '',
            cliente_observacoes: vp.cliente_observacoes ?? '',
            valor_principal: vp.valor_principal ?? 0,
            numero_parcelas: vp.numero_parcelas ?? 1,
            taxa_juros: vp.taxa_juros ?? 0,
            frequencia: vp.frequencia ?? 'DIARIO',
            data_primeiro_vencimento: vp.data_primeiro_vencimento ?? '',
            dia_semana_cobranca: vp.dia_semana_cobranca ?? null,
            dias_semana_cobranca: vp.dias_semana_cobranca ?? (vp.dia_semana_cobranca != null ? [vp.dia_semana_cobranca] : []),
            dia_mes_cobranca: vp.dia_mes_cobranca ?? null,
            iniciar_proximo_mes: vp.iniciar_proximo_mes ?? false,
            observacoes_emprestimo: vp.observacoes_emprestimo ?? '',
            microseguro_valor: vp.microseguro_valor ?? null,
          });
        }
      } catch (err) {
        console.error('Erro ao carregar venda pendente:', err);
      } finally {
        setLoadingVenda(false);
      }
    };

    carregarVendaPendente();
  }, [isVendaExcedeLimite, (solicitacao as any).venda_pendente_id]);

  // Carregar detalhes da renovação pendente (RENOVACAO_EXCEDE_ANTERIOR)
  useEffect(() => {
    const carregarRenovacaoPendente = async () => {
      if (!isRenovacaoExcedeAnterior || !(solicitacao as any).renovacao_pendente_id) return;

      setLoadingRenovacao(true);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc('fn_buscar_detalhes_renovacao_pendente', {
          p_renovacao_pendente_id: (solicitacao as any).renovacao_pendente_id,
        });

        if (error) {
          console.error('Erro ao buscar renovação pendente:', error);
          setLoadingRenovacao(false);
          return;
        }

        if (data && data.length > 0) {
          const rp = data[0];
          setRenovacaoPendente(rp);
          setEditRenovacao({
            valor_principal: rp.valor_principal ?? 0,
            numero_parcelas: rp.numero_parcelas ?? 1,
            taxa_juros: rp.taxa_juros ?? 0,
            frequencia: rp.frequencia ?? 'DIARIO',
            data_primeiro_vencimento: rp.data_primeiro_vencimento ?? '',
            dia_semana_cobranca: rp.dia_semana_cobranca ?? null,
            dias_semana_cobranca: rp.dias_semana_cobranca ?? (rp.dia_semana_cobranca != null ? [rp.dia_semana_cobranca] : []),
            dia_mes_cobranca: rp.dia_mes_cobranca ?? null,
            iniciar_proximo_mes: rp.iniciar_proximo_mes ?? false,
            observacoes_emprestimo: rp.observacoes_emprestimo ?? '',
            microseguro_valor: rp.microseguro_valor ?? null,
          });
        }
      } catch (err) {
        console.error('Erro ao carregar renovação pendente:', err);
      } finally {
        setLoadingRenovacao(false);
      }
    };

    carregarRenovacaoPendente();
  }, [isRenovacaoExcedeAnterior, (solicitacao as any).renovacao_pendente_id]);

  // Carrega a movimentação pendente (despesa/receita) vinculada à solicitação
  useEffect(() => {
    const carregarMovimentacao = async () => {
      if (!isMovimentacaoExcedeLimite || !solicitacao.id) return;
      try {
        const mp = await solicitacoesService.buscarMovimentacaoPendente(solicitacao.id);
        if (mp) {
          setMovimentacaoPendente(mp);
          setMovimentacaoId(mp.id);
        }
      } catch (err) {
        console.error('Erro ao carregar movimentação pendente:', err);
      }
    };
    carregarMovimentacao();
  }, [isMovimentacaoExcedeLimite, solicitacao.id]);

  // Handler para confirmar aprovação de autorização de cliente
  const handleConfirmarAprovacao = () => {
    if (isAutorizacaoCliente) {
      setMostrarConfirmacao(true);
    } else {
      onAprovar(motivoAprovacao || undefined);
    }
  };

  const handleAprovacaoConfirmada = () => {
    setMostrarConfirmacao(false);
    onAprovar(motivoAprovacao || undefined);
  };

  // Handlers específicos para VENDA_EXCEDE_LIMITE (chamam a RPC fn_resolver_venda_pendente)
  const [salvandoVenda, setSalvandoVenda] = useState(false);

  const handleAprovarVenda = async () => {
    if (!(solicitacao as any).venda_pendente_id || !editVenda) return;
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;

      const { data, error } = await supabase.rpc('fn_resolver_venda_pendente', {
        p_venda_pendente_id: (solicitacao as any).venda_pendente_id,
        p_acao: 'APROVAR',
        p_admin_user_id: adminId,
        p_motivo: motivoAprovacao || null,
        p_dados_editados: editVenda,
      });

      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res && res.sucesso === false) {
        alert(res.mensagem || 'Erro ao aprovar venda');
        return;
      }
      // Avisa o pai que terminou — ele fecha o modal e recarrega a lista.
      // (NÃO chamar onClose aqui antes do onAprovar, senão o pai perde a referência da solicitação)
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao aprovar venda:', err);
      alert(err.message || 'Erro ao aprovar venda');
    } finally {
      setSalvandoVenda(false);
    }
  };

  const handleRejeitarVenda = async () => {
    if (!(solicitacao as any).venda_pendente_id) return;
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;

      const { data, error } = await supabase.rpc('fn_resolver_venda_pendente', {
        p_venda_pendente_id: (solicitacao as any).venda_pendente_id,
        p_acao: 'REJEITAR',
        p_admin_user_id: adminId,
        p_motivo: motivoRejeicao,
        p_dados_editados: null,
      });

      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res && res.sucesso === false) {
        alert(res.mensagem || 'Erro ao rejeitar venda');
        return;
      }
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao rejeitar venda:', err);
      alert(err.message || 'Erro ao rejeitar venda');
    } finally {
      setSalvandoVenda(false);
    }
  };

  const handleAprovarRenovacao = async () => {
    if (!(solicitacao as any).renovacao_pendente_id || !editRenovacao) return;
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;

      const { data, error } = await supabase.rpc('fn_resolver_renovacao_pendente', {
        p_renovacao_pendente_id: (solicitacao as any).renovacao_pendente_id,
        p_acao: 'APROVAR',
        p_admin_user_id: adminId,
        p_motivo: motivoAprovacao || null,
        p_dados_editados: editRenovacao,
      });

      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res && res.sucesso === false) {
        alert(res.mensagem || 'Erro ao aprovar o pedido');
        return;
      }
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao aprovar renovação:', err);
      alert(err.message || 'Erro ao aprovar o pedido');
    } finally {
      setSalvandoVenda(false);
    }
  };

  const handleRejeitarRenovacao = async () => {
    if (!(solicitacao as any).renovacao_pendente_id) return;
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;

      const { data, error } = await supabase.rpc('fn_resolver_renovacao_pendente', {
        p_renovacao_pendente_id: (solicitacao as any).renovacao_pendente_id,
        p_acao: 'REJEITAR',
        p_admin_user_id: adminId,
        p_motivo: motivoRejeicao,
        p_dados_editados: null,
      });

      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res && res.sucesso === false) {
        alert(res.mensagem || 'Erro ao rejeitar o pedido');
        return;
      }
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao rejeitar renovação:', err);
      alert(err.message || 'Erro ao rejeitar o pedido');
    } finally {
      setSalvandoVenda(false);
    }
  };

  const handleAprovarMovimentacao = async () => {
    if (!movimentacaoId) {
      alert('Movimentação não encontrada.');
      return;
    }
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;
      if (!adminId) throw new Error('Usuário não autenticado');

      const res = await solicitacoesService.aprovarMovimentacaoPendente(movimentacaoId, adminId);
      if (!res.success) {
        alert(res.message || 'Erro ao aprovar movimentação');
        return;
      }
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao aprovar movimentação:', err);
      alert(err.message || 'Erro ao aprovar movimentação');
    } finally {
      setSalvandoVenda(false);
    }
  };

  const handleRejeitarMovimentacao = async () => {
    if (!movimentacaoId) {
      alert('Movimentação não encontrada.');
      return;
    }
    setSalvandoVenda(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const adminId = userData.user?.id;
      if (!adminId) throw new Error('Usuário não autenticado');

      const res = await solicitacoesService.rejeitarMovimentacaoPendente(
        movimentacaoId,
        adminId,
        motivoRejeicao
      );
      if (!res.success) {
        alert(res.message || 'Erro ao rejeitar movimentação');
        return;
      }
      onVendaResolvida?.();
    } catch (err: any) {
      console.error('Erro ao rejeitar movimentação:', err);
      alert(err.message || 'Erro ao rejeitar movimentação');
    } finally {
      setSalvandoVenda(false);
    }
  };

  // No celular a caixa encosta embaixo e ocupa quase toda a altura: é onde o
  // polegar alcança, e um modal centralizado de 90vh deixa uma faixa morta em
  // cima que não serve para nada. No desktop, centralizado como sempre foi.
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      
      <div className="relative bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-lg h-[92vh] sm:h-auto sm:max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{tipoConfig.icone}</span>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">{tipoConfig.titulo}</h2>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusColors.bg} ${statusColors.text}`}>
                {statusColors.label}
              </span>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-200 rounded-lg transition-colors">
            <XCircle className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          
          {/* === ABERTURA DE LIQUIDAÇÃO === */}
          {isAbertura && (
            <>
              {/* Info Grid */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Vendedor</span>
                  <div className="text-right">
                    <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                    <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-start gap-3">
                  <span className="text-sm text-gray-500">Empresa</span>
                  <div className="text-right min-w-0">
                    <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                    {descreverOrigem(solicitacao) && (
                      <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                    )}
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Rota</span>
                  <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Data</span>
                  <p className="font-medium text-gray-900 text-lg">{formatarDataSimples(solicitacao.data_solicitada)}</p>
                </div>
              </div>

              {/* Motivo */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-medium text-gray-700">{tipoConfig.subtitulo}</span>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                  <p className="text-xs text-amber-600 mb-1">Comentário do vendedor:</p>
                  <p className="text-sm text-amber-900 whitespace-pre-wrap">
                    {solicitacao.motivo_solicitacao || 'Nenhum motivo informado'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* === EXCLUSÃO DE PARCELA === */}
          {isExclusaoParcela && (
            <>
              {/* Info Grid */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Vendedor</span>
                  <div className="text-right">
                    <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                    <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-start gap-3">
                  <span className="text-sm text-gray-500">Empresa</span>
                  <div className="text-right min-w-0">
                    <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                    {descreverOrigem(solicitacao) && (
                      <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                    )}
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Rota</span>
                  <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Cliente</span>
                  <p className="font-medium text-gray-900">{solicitacao.cliente_nome || '-'}</p>
                </div>
                {solicitacao.valor_solicitado !== null && (
                  <>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Valor</span>
                      <p className="font-semibold text-red-600 text-lg">{formatarMoeda(solicitacao.valor_solicitado)}</p>
                    </div>
                  </>
                )}
              </div>

              {/* Motivo */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-medium text-gray-700">{tipoConfig.subtitulo}</span>
                </div>
                <div className="bg-red-50 border border-red-200 rounded-xl p-4">
                  <p className="text-xs text-red-600 mb-1">Comentário do vendedor:</p>
                  <p className="text-sm text-red-900 whitespace-pre-wrap">
                    {solicitacao.motivo_solicitacao || 'Nenhum motivo informado'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* === RENEGOCIAÇÃO ou EMPRÉSTIMO ADICIONAL === */}
          {isAutorizacaoCliente && (
            <>
              {/* Info Grid */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Cliente</span>
                  <p className="font-medium text-gray-900 text-lg">{solicitacao.cliente_nome || '-'}</p>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Vendedor</span>
                  <div className="text-right">
                    <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                    <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-start gap-3">
                  <span className="text-sm text-gray-500">Empresa</span>
                  <div className="text-right min-w-0">
                    <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                    {descreverOrigem(solicitacao) && (
                      <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                    )}
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Rota</span>
                  <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                </div>
              </div>

              {/* Detalhes do Empréstimo (apenas para renegociação) */}
              {isRenegociacao && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                  <h4 className="text-sm font-medium text-blue-800 mb-3 flex items-center gap-2">
                    <RefreshCw className="w-4 h-4" />
                    Empréstimo a Renegociar
                  </h4>
                  {loadingDetalhes ? (
                    <div className="flex items-center justify-center py-4">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                    </div>
                  ) : detalhesEmprestimo ? (
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-blue-600">Valor Principal:</span>
                        <span className="font-medium text-blue-900">{formatarMoeda(detalhesEmprestimo.valor_principal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-blue-600">Valor Total:</span>
                        <span className="font-medium text-blue-900">{formatarMoeda(detalhesEmprestimo.valor_total)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-blue-600">Saldo Devedor:</span>
                        <span className="font-semibold text-blue-900">{formatarMoeda(detalhesEmprestimo.valor_saldo)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-blue-600">Data do Empréstimo:</span>
                        <span className="text-blue-900">{formatarDataSimples(detalhesEmprestimo.data_emprestimo)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-blue-600">Status:</span>
                        <span className={`font-medium ${detalhesEmprestimo.status === 'VENCIDO' ? 'text-red-600' : 'text-blue-900'}`}>
                          {detalhesEmprestimo.status}
                        </span>
                      </div>
                      {detalhesEmprestimo.parcelas_vencidas > 0 && (
                        <div className="flex justify-between">
                          <span className="text-blue-600">Parcelas Vencidas:</span>
                          <span className="font-medium text-red-600">{detalhesEmprestimo.parcelas_vencidas}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-blue-600">Detalhes do empréstimo não disponíveis</p>
                  )}
                </div>
              )}

              {/* Info para Empréstimo Adicional */}
              {isEmprestimoAdicional && (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4">
                  <h4 className="text-sm font-medium text-green-800 mb-2 flex items-center gap-2">
                    <PlusCircle className="w-4 h-4" />
                    Empréstimo Adicional
                  </h4>
                  <p className="text-sm text-green-700">
                    O cliente já possui um empréstimo ativo e o vendedor está solicitando autorização para conceder um empréstimo adicional.
                  </p>
                </div>
              )}

              {/* Motivo */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-medium text-gray-700">Motivo da Solicitação</span>
                </div>
                <div className={`${isRenegociacao ? 'bg-blue-50 border-blue-200' : 'bg-green-50 border-green-200'} border rounded-xl p-4`}>
                  <p className={`text-xs ${isRenegociacao ? 'text-blue-600' : 'text-green-600'} mb-1`}>Comentário do vendedor:</p>
                  <p className={`text-sm ${isRenegociacao ? 'text-blue-900' : 'text-green-900'} whitespace-pre-wrap`}>
                    {solicitacao.motivo_solicitacao || 'Nenhum motivo informado'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* === OUTROS TIPOS (layout genérico) === */}
          {!isAbertura && !isExclusaoParcela && !isAutorizacaoCliente && !isVendaExcedeLimite && !isRenovacaoExcedeAnterior && (
            <>
              {/* Info Grid */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Vendedor</span>
                  <div className="text-right">
                    <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                    <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-start gap-3">
                  <span className="text-sm text-gray-500">Empresa</span>
                  <div className="text-right min-w-0">
                    <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                    {descreverOrigem(solicitacao) && (
                      <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                    )}
                  </div>
                </div>
                <div className="border-t border-gray-200" />
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-500">Rota</span>
                  <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                </div>
                {solicitacao.cliente_nome && (
                  <>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Cliente</span>
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-gray-900">{solicitacao.cliente_nome}</p>
                        {solicitacao.cliente_id && (
                          <button
                            onClick={abrirDetalhesCliente}
                            disabled={loadingCliente}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50"
                            title="Ver detalhes do cliente"
                          >
                            {loadingCliente ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
                {solicitacao.data_solicitada && (
                  <>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Data</span>
                      <p className="font-medium text-gray-900">{formatarDataSimples(solicitacao.data_solicitada)}</p>
                    </div>
                  </>
                )}
                {solicitacao.valor_solicitado !== null && (
                  <>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Valor Solicitado</span>
                      <p className="font-semibold text-gray-900">{formatarMoeda(solicitacao.valor_solicitado)}</p>
                    </div>
                  </>
                )}
                {solicitacao.valor_limite !== null && (
                  <>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Limite</span>
                      <p className="font-medium text-gray-900">{formatarMoeda(solicitacao.valor_limite)}</p>
                    </div>
                  </>
                )}
              </div>

              {/* Motivo */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-medium text-gray-700">{tipoConfig.subtitulo || 'Motivo'}</span>
                </div>
                <div className="bg-gray-100 border border-gray-200 rounded-xl p-4">
                  <p className="text-xs text-gray-500 mb-1">{solicitacao.tipo_solicitacao === 'CLIENTE_OUTRA_ROTA' ? 'Situação do cliente (montada pelo sistema):' : 'Comentário do vendedor:'}</p>
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">
                    {solicitacao.motivo_solicitacao || 'Nenhum motivo informado'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* === VENDA EXCEDE LIMITE === */}
          {isVendaExcedeLimite && (
            <>
              {loadingVenda ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
                </div>
              ) : vendaPendente && editVenda ? (
                <>
                  {/* Cabeçalho: vendedor / rota / limite */}
                  <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Vendedor</span>
                      <div className="text-right">
                        <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                        <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                      </div>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-start gap-3">
                      <span className="text-sm text-gray-500">Empresa</span>
                      <div className="text-right min-w-0">
                        <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                        {descreverOrigem(solicitacao) && (
                          <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                        )}
                      </div>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Rota</span>
                      <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Limite do vendedor</span>
                      <p className="font-medium text-gray-900">{formatarMoeda(vendaPendente.valor_limite)}</p>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Valor solicitado</span>
                      <p className="font-semibold text-blue-700 text-lg">{formatarMoeda(vendaPendente.valor_principal)}</p>
                    </div>
                  </div>

                  {/* Bloco CLIENTE */}
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="bg-blue-50 px-4 py-2 border-b border-gray-200">
                      <h3 className="text-sm font-semibold text-blue-900">Dados do Cliente</h3>
                    </div>
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Nome</label>
                        <input
                          type="text"
                          value={editVenda.cliente_nome}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_nome: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">
                          Documento <span className="text-gray-400">(não editável)</span>
                        </label>
                        <input
                          type="text"
                          value={vendaPendente.cliente_documento || ''}
                          disabled
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-gray-100 text-gray-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Segmento</label>
                        <input
                          type="text"
                          value={vendaPendente.cliente_segmento_nome || '-'}
                          disabled
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-gray-100 text-gray-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Telefone</label>
                        <input
                          type="text"
                          value={editVenda.cliente_telefone}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_telefone: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Telefone fixo</label>
                        <input
                          type="text"
                          value={editVenda.cliente_telefone_fixo}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_telefone_fixo: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Email</label>
                        <input
                          type="text"
                          value={editVenda.cliente_email}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_email: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Endereço residencial</label>
                        <input
                          type="text"
                          value={editVenda.cliente_endereco}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_endereco: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Endereço comercial</label>
                        <input
                          type="text"
                          value={editVenda.cliente_endereco_comercial}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_endereco_comercial: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Observações do cliente</label>
                        <textarea
                          value={editVenda.cliente_observacoes}
                          onChange={(e) => setEditVenda({ ...editVenda, cliente_observacoes: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          rows={2}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Bloco EMPRÉSTIMO */}
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="bg-emerald-50 px-4 py-2 border-b border-gray-200">
                      <h3 className="text-sm font-semibold text-emerald-900">Dados do Empréstimo</h3>
                    </div>
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Valor principal</label>
                        <InputNumero
                          step="0.01"
                          casas={2}
                          valor={editVenda.valor_principal}
                          vazio={0}
                          onChange={(n) => setEditVenda({ ...editVenda, valor_principal: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nº de parcelas</label>
                        <InputNumero
                          valor={editVenda.numero_parcelas}
                          vazio={1}
                          inteiro
                          onChange={(n) => setEditVenda({ ...editVenda, numero_parcelas: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Taxa de juros (%)</label>
                        <InputNumero
                          step="0.01"
                          valor={editVenda.taxa_juros}
                          vazio={0}
                          onChange={(n) => setEditVenda({ ...editVenda, taxa_juros: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Frequência</label>
                        <select
                          value={editVenda.frequencia}
                          onChange={(e) => setEditVenda({ ...editVenda, frequencia: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 bg-white"
                        >
                          <option value="DIARIO">Diário</option>
                          <option value="SEMANAL">Semanal</option>
                          <option value="QUINZENAL">Quinzenal</option>
                          <option value="MENSAL">Mensal</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">1º vencimento</label>
                        <input
                          type="date"
                          value={editVenda.data_primeiro_vencimento}
                          onChange={(e) => setEditVenda({ ...editVenda, data_primeiro_vencimento: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Microseguro</label>
                        <input
                          type="number"
                          step="0.01"
                          value={editVenda.microseguro_valor ?? ''}
                          onChange={(e) => setEditVenda({ ...editVenda, microseguro_valor: e.target.value === '' ? null : parseFloat(limitarCasas(e.target.value)) })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      {editVenda.frequencia === 'SEMANAL' && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Dias da semana</label>
                          <div className="flex flex-wrap gap-1">
                            {diasSemanaDisponiveis.map((d) => {
                              const num = parseInt(d.value);
                              const marcado = (editVenda.dias_semana_cobranca ?? []).includes(num);
                              return (
                                <button
                                  key={d.value}
                                  type="button"
                                  disabled={solicitacao.status !== 'PENDENTE'}
                                  onClick={() => {
                                    const dias = alternarDiaPendente(editVenda.dias_semana_cobranca, num);
                                    setEditVenda({ ...editVenda, dias_semana_cobranca: dias, dia_semana_cobranca: dias.length > 0 ? dias[0] : null });
                                  }}
                                  className={`px-3 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-60 ${
                                    marcado
                                      ? 'bg-blue-600 border-blue-600 text-white font-medium'
                                      : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                                  }`}
                                >
                                  {d.label.slice(0, 3)}
                                </button>
                              );
                            })}
                          </div>
                          {(editVenda.dias_semana_cobranca ?? []).length > 1 && (
                            <p className="text-xs text-blue-600 mt-1">
                              {editVenda.dias_semana_cobranca.length} dias por semana: termina mais cedo, com as mesmas parcelas.
                            </p>
                          )}
                          {!trabalhaDomingo && (
                            <p className="text-xs text-gray-400 mt-1">Esta rota não atende aos domingos.</p>
                          )}
                        </div>
                      )}
                      {(editVenda.frequencia === 'MENSAL' || editVenda.frequencia === 'QUINZENAL') && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Dia do mês (1 a 31)</label>
                          <input
                            type="number" min="1" max="31"
                            value={editVenda.dia_mes_cobranca ?? ''}
                            onChange={(e) => {
                              if (e.target.value === '') {
                                setEditVenda({ ...editVenda, dia_mes_cobranca: null });
                                return;
                              }
                              let v = parseInt(e.target.value);
                              if (isNaN(v)) return;
                              if (v < 1) v = 1;
                              if (v > 31) v = 31;
                              setEditVenda({ ...editVenda, dia_mes_cobranca: v });
                            }}
                            disabled={solicitacao.status !== 'PENDENTE'}
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                      )}
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Observações do empréstimo</label>
                        <textarea
                          value={editVenda.observacoes_emprestimo}
                          onChange={(e) => setEditVenda({ ...editVenda, observacoes_emprestimo: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          rows={2}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Motivo do vendedor */}
                  {solicitacao.motivo_solicitacao && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                      <p className="text-xs text-amber-600 mb-1">Comentário do vendedor:</p>
                      <p className="text-sm text-amber-900 whitespace-pre-wrap">{solicitacao.motivo_solicitacao}</p>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center py-8 text-sm text-gray-400">
                  Não foi possível carregar os dados da venda.
                </div>
              )}
            </>
          )}

          {/* === RENOVAÇÃO EXCEDE ÚLTIMO EMPRÉSTIMO === */}
          {isRenovacaoExcedeAnterior && (
            <>
              {loadingRenovacao ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
                </div>
              ) : renovacaoPendente && editRenovacao ? (
                <>
                  {/* Cabeçalho: vendedor / rota / cliente / valor anterior */}
                  <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Vendedor</span>
                      <div className="text-right">
                        <p className="font-medium text-gray-900">{solicitacao.vendedor_nome}</p>
                        <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                      </div>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-start gap-3">
                      <span className="text-sm text-gray-500">Empresa</span>
                      <div className="text-right min-w-0">
                        <p className="font-medium text-gray-900">{solicitacao.empresa_nome || '-'}</p>
                        {descreverOrigem(solicitacao) && (
                          <p className="text-xs text-gray-500">{descreverOrigem(solicitacao)}</p>
                        )}
                      </div>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Rota</span>
                      <p className="font-medium text-gray-900">{solicitacao.rota_nome}</p>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Cliente</span>
                      <p className="font-medium text-gray-900">
                        {renovacaoPendente.cliente_nome || solicitacao.cliente_nome || '-'}
                      </p>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">{isAdicionalExcede ? 'Último empréstimo' : 'Último empréstimo (quitado)'}</span>
                      <p className="font-medium text-gray-900">{formatarMoeda(renovacaoPendente.valor_limite)}</p>
                    </div>
                    <div className="border-t border-gray-200" />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-500">Valor solicitado</span>
                      <p className="font-semibold text-amber-700 text-lg">{formatarMoeda(renovacaoPendente.valor_principal)}</p>
                    </div>
                  </div>

                  {/* Bloco EMPRÉSTIMO (editável) */}
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="bg-emerald-50 px-4 py-2 border-b border-gray-200">
                      <h3 className="text-sm font-semibold text-emerald-900">{isAdicionalExcede ? 'Dados do Empréstimo Adicional' : 'Dados da Renovação'}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Valor principal</label>
                        <InputNumero
                          step="0.01"
                          casas={2}
                          valor={editRenovacao.valor_principal}
                          vazio={0}
                          onChange={(n) => setEditRenovacao({ ...editRenovacao, valor_principal: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nº de parcelas</label>
                        <InputNumero
                          valor={editRenovacao.numero_parcelas}
                          vazio={1}
                          inteiro
                          onChange={(n) => setEditRenovacao({ ...editRenovacao, numero_parcelas: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Taxa de juros (%)</label>
                        <InputNumero
                          step="0.01"
                          valor={editRenovacao.taxa_juros}
                          vazio={0}
                          onChange={(n) => setEditRenovacao({ ...editRenovacao, taxa_juros: n })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Frequência</label>
                        <select
                          value={editRenovacao.frequencia}
                          onChange={(e) => setEditRenovacao({ ...editRenovacao, frequencia: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 bg-white"
                        >
                          <option value="DIARIO">Diário</option>
                          <option value="SEMANAL">Semanal</option>
                          <option value="QUINZENAL">Quinzenal</option>
                          <option value="MENSAL">Mensal</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">1º vencimento</label>
                        {(() => {
                          // Mínimo: data da liquidação em que o vendedor pediu a renovação
                          // (dia em que o empréstimo será registrado). Máximo: hoje + 2 meses.
                          const dataMin = paraDataInput(renovacaoPendente.created_at);
                          const hoje = new Date();
                          const dataMax = paraDataInput(new Date(hoje.getFullYear(), hoje.getMonth() + 2, hoje.getDate()));
                          return (
                            <input
                              type="date"
                              value={editRenovacao.data_primeiro_vencimento}
                              min={dataMin}
                              max={dataMax}
                              onChange={(e) => setEditRenovacao({
                                ...editRenovacao,
                                data_primeiro_vencimento: clampDataInput(e.target.value, dataMin, dataMax),
                              })}
                              disabled={solicitacao.status !== 'PENDENTE'}
                              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                            />
                          );
                        })()}
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Microseguro</label>
                        <input
                          type="number"
                          step="0.01"
                          value={editRenovacao.microseguro_valor ?? ''}
                          onChange={(e) => setEditRenovacao({ ...editRenovacao, microseguro_valor: e.target.value === '' ? null : parseFloat(limitarCasas(e.target.value)) })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      {editRenovacao.frequencia === 'SEMANAL' && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Dias da semana</label>
                          <div className="flex flex-wrap gap-1">
                            {diasSemanaDisponiveis.map((d) => {
                              const num = parseInt(d.value);
                              const marcado = (editRenovacao.dias_semana_cobranca ?? []).includes(num);
                              return (
                                <button
                                  key={d.value}
                                  type="button"
                                  disabled={solicitacao.status !== 'PENDENTE'}
                                  onClick={() => {
                                    const dias = alternarDiaPendente(editRenovacao.dias_semana_cobranca, num);
                                    setEditRenovacao({ ...editRenovacao, dias_semana_cobranca: dias, dia_semana_cobranca: dias.length > 0 ? dias[0] : null });
                                  }}
                                  className={`px-3 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-60 ${
                                    marcado
                                      ? 'bg-blue-600 border-blue-600 text-white font-medium'
                                      : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                                  }`}
                                >
                                  {d.label.slice(0, 3)}
                                </button>
                              );
                            })}
                          </div>
                          {(editRenovacao.dias_semana_cobranca ?? []).length > 1 && (
                            <p className="text-xs text-blue-600 mt-1">
                              {editRenovacao.dias_semana_cobranca.length} dias por semana: termina mais cedo, com as mesmas parcelas.
                            </p>
                          )}
                          {!trabalhaDomingo && (
                            <p className="text-xs text-gray-400 mt-1">Esta rota não atende aos domingos.</p>
                          )}
                        </div>
                      )}
                      {(editRenovacao.frequencia === 'MENSAL' || editRenovacao.frequencia === 'QUINZENAL') && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">Dia do mês (1 a 31)</label>
                          <input
                            type="number" min="1" max="31"
                            value={editRenovacao.dia_mes_cobranca ?? ''}
                            onChange={(e) => {
                              if (e.target.value === '') {
                                setEditRenovacao({ ...editRenovacao, dia_mes_cobranca: null });
                                return;
                              }
                              let v = parseInt(e.target.value);
                              if (isNaN(v)) return;
                              if (v < 1) v = 1;
                              if (v > 31) v = 31;
                              setEditRenovacao({ ...editRenovacao, dia_mes_cobranca: v });
                            }}
                            disabled={solicitacao.status !== 'PENDENTE'}
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                      )}
                      <div className="col-span-2">
                        <label className="block text-xs text-gray-500 mb-1">Observações do empréstimo</label>
                        <textarea
                          value={editRenovacao.observacoes_emprestimo}
                          onChange={(e) => setEditRenovacao({ ...editRenovacao, observacoes_emprestimo: e.target.value })}
                          disabled={solicitacao.status !== 'PENDENTE'}
                          rows={2}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm disabled:bg-gray-50"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Motivo do vendedor */}
                  {solicitacao.motivo_solicitacao && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                      <p className="text-xs text-amber-600 mb-1">Comentário do vendedor:</p>
                      <p className="text-sm text-amber-900 whitespace-pre-wrap">{solicitacao.motivo_solicitacao}</p>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center py-8 text-sm text-gray-400">
                  Não foi possível carregar os dados da renovação.
                </div>
              )}
            </>
          )}

          {/* Solicitado em */}
          <p className="text-xs text-gray-400 text-center">
            Solicitado em: {formatarDataHora(solicitacao.created_at)}
          </p>

          {/* Resolução (se já foi resolvida) */}
          {solicitacao.status !== 'PENDENTE' && solicitacao.resolvido_por_nome && (
            <div className="bg-gray-50 rounded-xl p-4 mt-2">
              <h3 className="text-sm font-medium text-gray-700 mb-2">Resolução</h3>
              <div className="space-y-1 text-sm">
                <p><span className="text-gray-500">Por:</span> {solicitacao.resolvido_por_nome}</p>
                <p><span className="text-gray-500">Em:</span> {formatarDataHora(solicitacao.data_resolucao)}</p>
                {solicitacao.motivo_resolucao && (
                  <p><span className="text-gray-500">Obs:</span> {solicitacao.motivo_resolucao}</p>
                )}
              </div>
            </div>
          )}

          {/* Ações (se pendente) */}
          {solicitacao.status === 'PENDENTE' && (
            <div className="space-y-3 pt-2">
              {/* Campo de observação para aprovação */}
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Observação (opcional)
                </label>
                <textarea
                  value={motivoAprovacao}
                  onChange={(e) => setMotivoAprovacao(e.target.value)}
                  placeholder="Adicione uma observação..."
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm resize-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={2}
                />
              </div>

              {/* Campo de motivo para rejeição */}
              {mostrarMotivoRejeicao && (
                <div>
                  <label className="block text-xs font-medium text-red-600 mb-1">
                    Motivo da Rejeição *
                  </label>
                  <textarea
                    value={motivoRejeicao}
                    onChange={(e) => setMotivoRejeicao(e.target.value)}
                    placeholder="Informe o motivo..."
                    className="w-full px-3 py-2 rounded-lg border border-red-200 text-sm resize-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    rows={2}
                    autoFocus
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer.
            No celular, Aprovar e Rejeitar crescem para dividir a largura e
            Cancelar sai de cena — o X do cabeçalho e o toque fora já fecham, e
            três alvos numa linha de telefone deixam todos pequenos demais,
            sendo dois deles irreversíveis. */}
        {solicitacao.status === 'PENDENTE' && !mostrarConfirmacao && (
          <div className="flex items-center justify-end gap-2 px-4 sm:px-6 py-3 sm:py-4 border-t border-gray-200 bg-gray-50">
            <button
              onClick={onClose}
              className="hidden sm:block px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors text-sm"
            >
              Cancelar
            </button>
            
            {!mostrarMotivoRejeicao ? (
              <>
                <button
                  onClick={() => setMostrarMotivoRejeicao(true)}
                  disabled={loading}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-3 sm:py-2 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 transition-colors disabled:opacity-50 text-sm font-medium"
                >
                  <XCircle className="w-4 h-4" />
                  Rejeitar
                </button>
                <button
                  onClick={isVendaExcedeLimite ? handleAprovarVenda : isRenovacaoExcedeAnterior ? handleAprovarRenovacao : isMovimentacaoExcedeLimite ? handleAprovarMovimentacao : handleConfirmarAprovacao}
                  disabled={loading || salvandoVenda}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-5 py-3 sm:py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 text-sm font-medium"
                >
                  {(loading || salvandoVenda) ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {isAutorizacaoCliente ? 'Aprovar e Ativar Autorização' : isVendaExcedeLimite ? 'Aprovar Venda' : isRenovacaoExcedeAnterior ? (isAdicionalExcede ? 'Aprovar Adicional' : 'Aprovar Renovação') : isMovimentacaoExcedeLimite ? 'Aprovar' : 'Aprovar'}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setMostrarMotivoRejeicao(false)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors text-sm"
                >
                  Voltar
                </button>
                <button
                  onClick={isVendaExcedeLimite ? handleRejeitarVenda : isRenovacaoExcedeAnterior ? handleRejeitarRenovacao : isMovimentacaoExcedeLimite ? handleRejeitarMovimentacao : () => onRejeitar(motivoRejeicao)}
                  disabled={loading || salvandoVenda || !motivoRejeicao.trim()}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-5 py-3 sm:py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 text-sm font-medium"
                >
                  {(loading || salvandoVenda) ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                  Confirmar Rejeição
                </button>
              </>
            )}
          </div>
        )}

        {/* Modal de Confirmação para Autorização de Cliente */}
        {mostrarConfirmacao && (
          <div className="px-6 py-4 border-t border-gray-200 bg-amber-50">
            <div className="mb-4">
              <div className="flex items-center gap-2 text-amber-800 mb-2">
                <AlertTriangle className="w-5 h-5" />
                <span className="font-medium">Confirmar Autorização</span>
              </div>
              <p className="text-sm text-amber-700">
                Tem certeza que deseja autorizar o cliente <strong>{solicitacao.cliente_nome}</strong> a {' '}
                {isRenegociacao ? 'renegociar seu empréstimo' : 'obter um empréstimo adicional'}?
              </p>
              <p className="text-xs text-amber-600 mt-2">
                Esta autorização será válida até que o vendedor a utilize.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setMostrarConfirmacao(false)}
                className="px-4 py-2 text-gray-600 hover:bg-amber-100 rounded-lg transition-colors text-sm"
              >
                Voltar
              </button>
              <button
                onClick={handleAprovacaoConfirmada}
                disabled={loading}
                className="flex items-center gap-1.5 px-5 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 text-sm font-medium"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Sim, Autorizar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal de Detalhes do Cliente */}
      {mostrarDetalhesCliente && clienteParaModal && (
        <ModalDetalhesCliente
          isOpen={true}
          cliente={clienteParaModal}
          onClose={() => {
            setMostrarDetalhesCliente(false);
            setClienteParaModal(null);
          }}
        />
      )}
    </div>
  );
}

// Badge de Status
function BadgeStatus({ status }: { status: string }) {
  const colors = STATUS_SOLICITACAO_COLORS[status] || STATUS_SOLICITACAO_COLORS['PENDENTE'];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${colors.bg} ${colors.text}`}>
      {colors.label}
    </span>
  );
}

// Página Principal
export default function LiberacoesPage() {
  const { user, isSuperAdmin, localizacao } = useUser();
  const [loading, setLoading] = useState(true);
  const [todasSolicitacoes, setTodasSolicitacoes] = useState<Solicitacao[]>([]);
  // Teto de segurança da paginação foi atingido: os filtros locais podem
  // estar varrendo um conjunto incompleto e o usuário precisa saber.
  const [listaTruncada, setListaTruncada] = useState(false);
  const [solicitacaoSelecionada, setSolicitacaoSelecionada] = useState<Solicitacao | null>(null);
  const [loadingAcao, setLoadingAcao] = useState(false);

  // Filtros
  const [filtroStatus, setFiltroStatus] = useState<string>('PENDENTE');
  const [filtroTipo, setFiltroTipo] = useState<string>('');
  const [filtroCategoria, setFiltroCategoria] = useState<string>(''); // '', 'ENTRADAS', 'SAIDAS', 'LIQUIDACAO'
  const [filtroCliente, setFiltroCliente] = useState<string>('');
  const [filtroData, setFiltroData] = useState<string>(''); // YYYY-MM-DD
  const [filtroEmpresa, setFiltroEmpresa] = useState<string>(''); // empresa_id (só SUPER_ADMIN)

  // CONTEXTO DO CABEÇALHO (pedido do Julio, 12/10/2026): a Central abre só com
  // as solicitações da rota escolhida no topo — ou da empresa, sem rota. A
  // etiqueta com ✕ desliga, para quem quer a fila inteira; trocar de rota ou
  // empresa no topo liga de novo. A RPC já filtrava por rota e empresa; a tela
  // é que não mandava.
  const [usarContexto, setUsarContexto] = useState(true);
  useEffect(() => { setUsarContexto(true); }, [localizacao?.rota_id, localizacao?.empresa_id]);
  const ctxRotaId = usarContexto ? (localizacao?.rota_id || null) : null;
  const ctxEmpresaId = usarContexto && !ctxRotaId ? (localizacao?.empresa_id || null) : null;
  const ctxNome = ctxRotaId
    ? (localizacao?.rota?.nome || 'rota do topo')
    : ctxEmpresaId ? (localizacao?.empresa?.nome || 'empresa do topo') : null;
  const [busca, setBusca] = useState('');

  // Categorias de tipos
  const CATEGORIAS: Record<string, string[]> = {
    'LIQUIDACAO': ['ABERTURA_RETROATIVA', 'ABERTURA_DIAS_FALTANTES', 'REABRIR_LIQUIDACAO'],
    'ENTRADAS': ['VENDA_EXCEDE_LIMITE', 'RENOVACAO_EXCEDE_LIMITE', 'RECEITA_EXCEDE_LIMITE', 'VENDA_TAXA_ZERO', 'RENOVACAO_TAXA_ZERO', 'ADICIONAL_EXCEDE_ANTERIOR', 'PAGAMENTO_EXCEDE_PARCELAS'],
    'SAIDAS': ['DESPESA_EXCEDE_LIMITE', 'ESTORNO_PAGAMENTO', 'CANCELAR_EMPRESTIMO', 'QUITAR_COM_DESCONTO'],
    'CLIENTES': ['RENEGOCIACAO', 'EMPRESTIMO_ADICIONAL', 'CLIENTE_OUTRA_ROTA'],
  };

  // Texto digitado só vai ao servidor depois que o usuário para de digitar
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [clienteAplicado, setClienteAplicado] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 350);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    const t = setTimeout(() => setClienteAplicado(filtroCliente.trim()), 350);
    return () => clearTimeout(t);
  }, [filtroCliente]);

  // Tipos a enviar ao banco. Junta o filtro por categoria com os tipos cujo
  // RÓTULO casa com o termo buscado — o dicionário de rótulos é do front, e
  // duplicá-lo em SQL seria uma armadilha de manutenção. Assim a busca por
  // "renovação" continua encontrando RENOVACAO_EXCEDE_LIMITE, como antes.
  const tiposDoFiltro = useMemo(() => {
    const daCategoria = filtroCategoria ? (CATEGORIAS[filtroCategoria] || []) : null;

    let porRotulo: string[] | null = null;
    if (buscaAplicada) {
      const termo = buscaAplicada.toLowerCase();
      porRotulo = Object.entries(TIPO_SOLICITACAO_LABELS)
        .filter(([, rotulo]) => rotulo.toLowerCase().includes(termo))
        .map(([codigo]) => codigo);
    }

    if (daCategoria && porRotulo) {
      // Interseção: precisa satisfazer os dois
      const set = new Set(porRotulo);
      return daCategoria.filter((t) => set.has(t));
    }
    return daCategoria || porRotulo;
  }, [filtroCategoria, buscaAplicada]);

  // Todos os filtros vão ao banco. A lista que chega já é o resultado final —
  // a tela não filtra mais nada em memória, então não há como um registro
  // existente sumir por estar fora de um recorte carregado.
  const carregarSolicitacoes = async (opts?: { forcar?: boolean }) => {
    if (!user) return;

    const filtros = {
      status: filtroStatus || null,
      tipo: filtroTipo || null,
      tipos: tiposDoFiltro,
      empresa_id: filtroEmpresa || ctxEmpresaId,
      rota_id: ctxRotaId,
      cliente: clienteAplicado || null,
      data_solicitada: filtroData || null,
      busca: buscaAplicada || null,
    };

    // TTL curto de propósito: esta é uma fila de trabalho e ver uma
    // solicitação já resolvida (ou não ver uma nova) é pior do que esperar.
    // Toda aprovação/rejeição invalida a chave logo abaixo.
    const k = chave(
      'liberacoes:lista', user.id, filtroStatus, filtroTipo,
      tiposDoFiltro || undefined, filtroEmpresa, clienteAplicado, filtroData, buscaAplicada,
      ctxRotaId || '', ctxEmpresaId || ''
    );
    if (!temCache(k)) setLoading(true);
    try {
      // O conjunto filtrado é pequeno, mas ainda paginamos até esgotar para
      // que a tabela nunca mostre um recorte silencioso.
      const { itens, truncado } = await comCache(
        k,
        () => solicitacoesService.listarTodasCompleto(user.id, filtros),
        { ttlMs: TTL_CURTO, forcar: opts?.forcar }
      );
      setTodasSolicitacoes(itens);
      setListaTruncada(truncado);
    } catch (err) {
      console.error('Erro ao carregar solicitações:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    carregarSolicitacoes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, filtroStatus, filtroTipo, tiposDoFiltro, filtroEmpresa, clienteAplicado, filtroData, buscaAplicada, ctxRotaId, ctxEmpresaId]);

  // Contadores dos cards. Seguem os mesmos filtros da lista, EXCETO status:
  // trocar de empresa muda os números, mas clicar em "Pendentes" não pode
  // zerar os outros cards. Antes eram contados sobre a lista já carregada.
  const [contadores, setContadores] = useState({ pendentes: 0, aprovadas: 0, rejeitadas: 0, canceladas: 0, total: 0 });

  const carregarContadores = useCallback(async (opts?: { forcar?: boolean }) => {
    if (!user) return;
    const filtrosContagem = {
      tipo: filtroTipo || null,
      tipos: tiposDoFiltro,
      empresa_id: filtroEmpresa || ctxEmpresaId,
      rota_id: ctxRotaId,
      cliente: clienteAplicado || null,
      data_solicitada: filtroData || null,
      busca: buscaAplicada || null,
    };
    try {
      const totais = await comCache(
        chave(
          'liberacoes:contadores', user.id, filtroTipo,
          tiposDoFiltro || undefined, filtroEmpresa, clienteAplicado, filtroData, buscaAplicada,
          ctxRotaId || '', ctxEmpresaId || ''
        ),
        () => solicitacoesService.contarCentral(user.id, filtrosContagem),
        { ttlMs: TTL_CURTO, forcar: opts?.forcar }
      );
      setContadores(totais);
    } catch (err) {
      console.error('Erro ao carregar contadores:', err);
    }
  }, [user, filtroTipo, tiposDoFiltro, filtroEmpresa, clienteAplicado, filtroData, buscaAplicada, ctxRotaId, ctxEmpresaId]);

  useEffect(() => { carregarContadores(); }, [carregarContadores]);

  // ============================================
  // EMPRESAS DO FILTRO
  // ============================================
  // Só as que têm alguma solicitação — o cadastro inteiro polui, e derivar
  // da lista carregada faria o dropdown encolher a cada filtro aplicado.
  // A permissão é aplicada dentro da própria RPC.
  const [empresasComSolicitacao, setEmpresasComSolicitacao] = useState<Array<{ id: string; nome: string; total: number }>>([]);

  useEffect(() => {
    if (!user) return;
    let ativo = true;
    (async () => {
      try {
        const lista = await comCache(
          chave('liberacoes:empresas', user.id),
          () => solicitacoesService.listarEmpresasComSolicitacoes(user.id),
          { ttlMs: TTL_CURTO }
        );
        if (ativo) setEmpresasComSolicitacao(lista);
      } catch (err) {
        // Sem a lista o dropdown fica vazio; o resto da tela funciona
        console.error('Erro ao carregar empresas do filtro:', err);
      }
    })();
    return () => { ativo = false; };
  }, [user]);

  /**
   * "Brasil › São Paulo › Campinas" — agora vem pronto da RPC, que faz o
   * JOIN com hierarquias e cidades. Não depende mais de índice no cliente.
   */
  const descreverOrigem = useCallback((s: Solicitacao): string => {
    return [s.pais, s.estado, s.cidade_nome].filter(Boolean).join(' › ');
  }, []);

  // Aprovar solicitação
  const handleAprovar = async (motivo?: string) => {
    if (!solicitacaoSelecionada || !user) return;
    console.log('[APROVAR] tipo=', solicitacaoSelecionada.tipo_solicitacao, '| parcela_id=', (solicitacaoSelecionada as any).parcela_id);
    setLoadingAcao(true);
    try {
      let resultado;
      
      // Para RENEGOCIACAO e EMPRESTIMO_ADICIONAL, usar função especial
      if (['RENEGOCIACAO', 'EMPRESTIMO_ADICIONAL'].includes(solicitacaoSelecionada.tipo_solicitacao)) {
        resultado = await solicitacoesService.aprovarAutorizacaoCliente(solicitacaoSelecionada, user.id);
      } else if (solicitacaoSelecionada.tipo_solicitacao === 'CLIENTE_OUTRA_ROTA') {
        // Aprovar = incluir o cliente na rota de quem pediu (20/11/2026).
        resultado = await solicitacoesService.aprovarClienteOutraRota(solicitacaoSelecionada.id, motivo);
      } else if (solicitacaoSelecionada.tipo_solicitacao === 'ESTORNO_PAGAMENTO') {
        // Estorno: aprovar efetiva o estorno de fato (reverte a parcela)
        console.log('[APROVAR] entrando no ramo ESTORNO_PAGAMENTO');
        resultado = await solicitacoesService.aprovarEstornoPagamento(solicitacaoSelecionada, user.id);
        console.log('[APROVAR] resultado estorno=', resultado);
      } else {
        resultado = await solicitacoesService.aprovar(solicitacaoSelecionada.id, user.id, motivo);
      }
      
      if (resultado.success) {
        setSolicitacaoSelecionada(null);
        invalidarCache('liberacoes:');
        carregarSolicitacoes({ forcar: true });
        carregarContadores({ forcar: true });
      } else {
        alert(resultado.message);
      }
    } catch (err) {
      console.error('Erro ao aprovar:', err);
      alert('Erro ao aprovar solicitação');
    } finally {
      setLoadingAcao(false);
    }
  };

  // Rejeitar solicitação
  const handleRejeitar = async (motivo: string) => {
    if (!solicitacaoSelecionada || !user) return;
    if (!motivo.trim()) {
      alert('Informe o motivo da rejeição');
      return;
    }
    setLoadingAcao(true);
    try {
      const resultado = await solicitacoesService.rejeitar(solicitacaoSelecionada.id, user.id, motivo);
      if (resultado.success) {
        setSolicitacaoSelecionada(null);
        invalidarCache('liberacoes:');
        carregarSolicitacoes({ forcar: true });
        carregarContadores({ forcar: true });
      } else {
        alert(resultado.message);
      }
    } catch (err) {
      console.error('Erro ao rejeitar:', err);
      alert('Erro ao rejeitar solicitação');
    } finally {
      setLoadingAcao(false);
    }
  };

  // A lista já vem filtrada do banco — nada mais é descartado aqui.
  const solicitacoesFiltradas = todasSolicitacoes;

  // Limpar todos os filtros
  const limparFiltros = () => {
    setFiltroStatus('');
    setFiltroTipo('');
    setFiltroCategoria('');
    setFiltroCliente('');
    setFiltroData('');
    setFiltroEmpresa('');
    setBusca('');
  };

  // Verificar se há filtros ativos
  const temFiltrosAtivos = filtroStatus || filtroTipo || filtroCategoria || filtroCliente || filtroData || filtroEmpresa || busca;

  // O que está ATIVO E ESCONDIDO — sem o status, que no celular tem seletor
  // próprio, à vista. É isto que o ponto no botão Filtros sinaliza: avisar
  // sobre um filtro que a pessoa está olhando seria ruído, e o ponto perderia
  // o sentido justamente quando precisasse dele.
  const temFiltrosOcultos = filtroTipo || filtroCategoria || filtroCliente || filtroData || filtroEmpresa || busca;

  // Filtro de empresa é exclusivo do SUPER_ADMIN (só ele vê várias empresas)
  const ehSuperAdmin = isSuperAdmin;

  // Empresas do dropdown: vêm do cadastro (já restrito por permissão), não
  // das solicitações carregadas. Antes a lista era derivada do resultado, o
  // que a fazia encolher a cada filtro aplicado e escondia empresas cuja
  // solicitação estivesse fora da página carregada.
  const empresasDisponiveis = empresasComSolicitacao;

  // Combobox de empresa: texto digitado filtra a lista
  const [buscaEmpresa, setBuscaEmpresa] = useState('');
  const [dropdownEmpresaAberto, setDropdownEmpresaAberto] = useState(false);

  // NO CELULAR, A LISTA É A TELA.
  //
  // A primeira versão responsiva empilhou cabeçalho, quatro cartões e cinco
  // filtros antes da lista — sobrava uma faixa de 5% da altura para aquilo que
  // a pessoa abriu a tela para ver. Quem autoriza da rua quer a fila de
  // solicitações; filtro é exceção, e exceção não ocupa o espaço da regra.
  //
  // Então: os cartões viram um seletor de status (a mesma informação, uma
  // linha), e os filtros ficam atrás de um botão. No desktop nada muda.
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);

  const empresasFiltradas = useMemo(() => {
    const termo = buscaEmpresa.trim().toLowerCase();
    if (!termo) return empresasDisponiveis;
    return empresasDisponiveis.filter((e) => e.nome.toLowerCase().includes(termo));
  }, [empresasDisponiveis, buscaEmpresa]);

  const nomeEmpresaSelecionada = filtroEmpresa
    ? (empresasDisponiveis.find((e) => e.id === filtroEmpresa)?.nome || 'Empresa selecionada')
    : '';

  const formatarData = (data: string) => formatarDataHoraRegua(data);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 space-y-4 pb-4 border-b border-gray-200">
        {/* AUTORIZAR NA RUA.
            Esta tela é usada do celular, no meio da rota, por quem precisa
            liberar uma venda enquanto o vendedor espera. Daí o `sm:`/`lg:` em
            tudo: a largura de referência é a de um telefone, e o desktop é que
            ganha o arranjo mais largo — não o contrário. */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Central de Solicitações</h1>
            <p className="text-sm text-gray-500 mt-1 hidden sm:block">
              Gerencie as solicitações de autorização dos vendedores
            </p>
          </div>
          <button
            onClick={() => { invalidarCache('liberacoes:'); carregarSolicitacoes({ forcar: true }); carregarContadores({ forcar: true }); }}
            disabled={loading}
            className="flex items-center gap-2 px-3 sm:px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </button>
        </div>

        {/* Aviso de conjunto incompleto — os filtros desta tela são locais,
            então é preciso dizer quando eles não estão vendo tudo. */}
        {listaTruncada && (
          <div className="flex items-start gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-amber-800">
              Exibindo as {todasSolicitacoes.length} solicitações mais recentes. Há registros
              mais antigos que não foram carregados — os filtros e a busca abaixo consideram
              apenas as exibidas. Use o filtro de tipo para reduzir o conjunto.
            </p>
          </div>
        )}

        {/* Estatísticas — respeitam empresa/tipo/cliente/data/busca, mas não
            o status, senão selecionar um card zeraria os demais. */}
        {/* Os cartões são do desktop. No celular a mesma informação está no
            seletor logo abaixo — quatro cartões custariam metade da altura
            útil para mostrar quatro números. */}
        <div className="hidden lg:grid grid-cols-5 gap-4">
          <button
            onClick={() => setFiltroStatus('')}
            className={`p-4 rounded-xl border-2 transition-colors ${
              !filtroStatus
                ? 'border-blue-500 bg-blue-50'
                : 'border-gray-200 bg-white hover:border-blue-300'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
                <FileText className="w-5 h-5 text-blue-600" />
              </div>
              <div className="text-left">
                <p className="text-2xl font-bold text-blue-600">{contadores.total}</p>
                <p className="text-sm text-gray-600">Total</p>
              </div>
            </div>
          </button>

          <button
            onClick={() => setFiltroStatus('PENDENTE')}
            className={`p-4 rounded-xl border-2 transition-colors ${
              filtroStatus === 'PENDENTE' 
                ? 'border-amber-500 bg-amber-50' 
                : 'border-gray-200 bg-white hover:border-amber-300'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-100 flex items-center justify-center">
                <Clock className="w-5 h-5 text-amber-600" />
              </div>
              <div className="text-left">
                <p className="text-2xl font-bold text-amber-600">{contadores.pendentes}</p>
                <p className="text-sm text-gray-600">Pendentes</p>
              </div>
            </div>
          </button>

          <button
            onClick={() => setFiltroStatus('APROVADO')}
            className={`p-4 rounded-xl border-2 transition-colors ${
              filtroStatus === 'APROVADO' 
                ? 'border-green-500 bg-green-50' 
                : 'border-gray-200 bg-white hover:border-green-300'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-green-600" />
              </div>
              <div className="text-left">
                <p className="text-2xl font-bold text-green-600">{contadores.aprovadas}</p>
                <p className="text-sm text-gray-600">Aprovadas</p>
              </div>
            </div>
          </button>

          <button
            onClick={() => setFiltroStatus('REJEITADO')}
            className={`p-4 rounded-xl border-2 transition-colors ${
              filtroStatus === 'REJEITADO' 
                ? 'border-red-500 bg-red-50' 
                : 'border-gray-200 bg-white hover:border-red-300'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-100 flex items-center justify-center">
                <XCircle className="w-5 h-5 text-red-600" />
              </div>
              <div className="text-left">
                <p className="text-2xl font-bold text-red-600">{contadores.rejeitadas}</p>
                <p className="text-sm text-gray-600">Rejeitadas</p>
              </div>
            </div>
          </button>

          {/* Canceladas (22/11/2026): sem este quadro o Total não fechava com a
              soma dos outros — as canceladas entravam no Total e em lugar
              nenhum mais. */}
          <button
            onClick={() => setFiltroStatus('CANCELADO')}
            className={`p-4 rounded-xl border-2 transition-colors ${
              filtroStatus === 'CANCELADO'
                ? 'border-gray-500 bg-gray-50'
                : 'border-gray-200 bg-white hover:border-gray-400'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center">
                <Ban className="w-5 h-5 text-gray-500" />
              </div>
              <div className="text-left">
                <p className="text-2xl font-bold text-gray-600">{contadores.canceladas}</p>
                <p className="text-sm text-gray-600">Canceladas</p>
              </div>
            </div>
          </button>
        </div>

        {/* ── CELULAR: a barra de uma linha ───────────────────────────────
            O seletor carrega o que os quatro cartões diziam, com os mesmos
            números; o botão abre os filtros e mostra um ponto quando algum
            está ligado — sem ele, filtro ativo escondido viraria "sumiram as
            solicitações" sem explicação na tela. */}
        <div className="flex lg:hidden items-center gap-2">
          <select
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-gray-200 bg-white text-sm font-medium"
          >
            <option value="">Todas ({contadores.total})</option>
            <option value="PENDENTE">Pendentes ({contadores.pendentes})</option>
            <option value="APROVADO">Aprovadas ({contadores.aprovadas})</option>
            <option value="REJEITADO">Rejeitadas ({contadores.rejeitadas})</option>
            <option value="CANCELADO">Canceladas ({contadores.canceladas})</option>
          </select>

          <button
            onClick={() => setFiltrosAbertos((v) => !v)}
            className={`relative shrink-0 flex items-center gap-1.5 px-3 py-2.5 rounded-lg border text-sm ${
              filtrosAbertos || temFiltrosOcultos
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-200 bg-white text-gray-600'
            }`}
          >
            <Search className="w-4 h-4" />
            Filtros
            {temFiltrosOcultos && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-blue-600" />
            )}
          </button>
        </div>

        {ctxNome && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-500">Mostrando só</span>
            <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-blue-50 text-blue-700 font-medium border border-blue-200">
              {ctxRotaId ? 'Rota' : 'Empresa'} {ctxNome}
              <button
                type="button"
                onClick={() => setUsarContexto(false)}
                className="p-0.5 rounded-full hover:bg-blue-100"
                aria-label="Mostrar solicitações de todas as rotas"
                title="Mostrar todas"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          </div>
        )}
        {!usarContexto && (localizacao?.rota_id || localizacao?.empresa_id) && (
          <div className="text-sm">
            <button type="button" onClick={() => setUsarContexto(true)} className="text-blue-600 hover:underline">
              Voltar a mostrar só {localizacao?.rota_id ? `a rota ${localizacao?.rota?.nome || ''}` : `a empresa ${localizacao?.empresa?.nome || ''}`}
            </button>
          </div>
        )}

        {/* Filtros — no celular só quando pedidos. */}
        <div className={`${filtrosAbertos ? 'block' : 'hidden'} lg:block space-y-3`}>
          {/* Linha 1: Busca geral + Cliente + Data */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por vendedor, rota..."
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>

            <div className="relative flex-1 min-w-[180px]">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={filtroCliente}
                onChange={(e) => setFiltroCliente(e.target.value)}
                placeholder="Filtrar por cliente..."
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>

            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="date"
                value={filtroData}
                onChange={(e) => setFiltroData(e.target.value)}
                className="pl-10 pr-4 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm bg-white min-w-[160px]"
              />
            </div>
          </div>

          {/* Linha 2: Categoria + Tipo + Limpar */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={filtroCategoria}
              onChange={(e) => { setFiltroCategoria(e.target.value); setFiltroTipo(''); }}
              className="px-4 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-sm min-w-[160px]"
            >
              <option value="">Todas categorias</option>
              <option value="LIQUIDACAO">📅 Liquidação</option>
              <option value="ENTRADAS">📥 Entradas</option>
              <option value="SAIDAS">📤 Saídas</option>
              <option value="CLIENTES">👤 Clientes</option>
            </select>

            <select
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              className="px-4 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-sm min-w-[200px]"
            >
              <option value="">Todos os tipos</option>
              {filtroCategoria && CATEGORIAS[filtroCategoria] ? (
                // Mostrar apenas tipos da categoria selecionada
                CATEGORIAS[filtroCategoria].map((tipo) => (
                  <option key={tipo} value={tipo}>{TIPO_SOLICITACAO_LABELS[tipo]}</option>
                ))
              ) : (
                // Mostrar todos os tipos
                Object.entries(TIPO_SOLICITACAO_LABELS).map(([tipo, label]) => (
                  <option key={tipo} value={tipo}>{label}</option>
                ))
              )}
            </select>

            {ehSuperAdmin && empresasDisponiveis.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setDropdownEmpresaAberto((v) => !v); setBuscaEmpresa(''); }}
                  className="flex items-center justify-between gap-2 px-4 py-2 rounded-lg border border-gray-200 bg-white text-sm min-w-[200px] hover:border-gray-300"
                >
                  <span className={filtroEmpresa ? 'text-gray-900 truncate' : 'text-gray-500'}>
                    {filtroEmpresa ? nomeEmpresaSelecionada : 'Todas as empresas'}
                  </span>
                  <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                </button>

                {dropdownEmpresaAberto && (
                  <>
                    {/* Camada para fechar ao clicar fora */}
                    <div className="fixed inset-0 z-40" onClick={() => setDropdownEmpresaAberto(false)} />
                    <div className="absolute left-0 top-full mt-1 w-72 bg-white rounded-lg shadow-lg border border-gray-200 z-50">
                      <div className="p-2 border-b border-gray-100">
                        <div className="relative">
                          <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            autoFocus
                            value={buscaEmpresa}
                            onChange={(e) => setBuscaEmpresa(e.target.value)}
                            placeholder="Digite para filtrar..."
                            className="w-full pl-8 pr-2 py-1.5 text-sm border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div className="max-h-64 overflow-y-auto py-1">
                        <button
                          type="button"
                          onClick={() => { setFiltroEmpresa(''); setDropdownEmpresaAberto(false); }}
                          className={`w-full text-left px-3 py-2 text-sm hover:bg-gray-50 ${!filtroEmpresa ? 'text-blue-600 font-medium' : 'text-gray-700'}`}
                        >
                          Todas as empresas
                        </button>

                        {empresasFiltradas.map((emp) => (
                          <button
                            key={emp.id}
                            type="button"
                            onClick={() => { setFiltroEmpresa(emp.id); setDropdownEmpresaAberto(false); }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-gray-50 ${filtroEmpresa === emp.id ? 'text-blue-600 font-medium' : 'text-gray-700'}`}
                          >
                            <span className="truncate text-left">{emp.nome}</span>
                            <span className="text-xs text-gray-400 flex-shrink-0">{emp.total}</span>
                          </button>
                        ))}

                        {empresasFiltradas.length === 0 && (
                          <p className="px-3 py-3 text-sm text-gray-400 text-center">
                            Nenhuma empresa encontrada
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {temFiltrosAtivos && (
              <button
                onClick={limparFiltros}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors text-sm flex items-center gap-1"
              >
                <XCircle className="w-4 h-4" />
                Limpar filtros
              </button>
            )}

            <div className="flex-1" />

            <span className="text-sm text-gray-500">
              {solicitacoesFiltradas.length} resultado{solicitacoesFiltradas.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Lista */}
      <div className="flex-1 overflow-auto pt-4">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
          </div>
        ) : solicitacoesFiltradas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-gray-400">
            <FileText className="w-12 h-12 mb-3 opacity-50" />
            <p className="text-lg font-medium">Nenhuma solicitação encontrada</p>
            <p className="text-sm">Ajuste os filtros ou aguarde novas solicitações</p>
          </div>
        ) : (
          <>
          {/* ── CELULAR: cartões ──────────────────────────────────────────
              Sete colunas num telefone viram rolagem horizontal, e quem está
              na rua lê com uma mão só. O cartão mostra o que decide — tipo,
              quem pediu, quando, status — e põe a ação num botão de linha
              inteira, que é o alvo que o polegar acerta.

              É a MESMA lista, com a mesma ordem e os mesmos filtros: o que
              muda é o arranjo, não o conteúdo. */}
          <div className="lg:hidden space-y-3">
            {solicitacoesFiltradas.map((solicitacao) => {
              const naoVista = !solicitacao.ja_visualizada && solicitacao.status === 'PENDENTE';
              return (
                <div
                  key={solicitacao.id}
                  onClick={() => setSolicitacaoSelecionada(solicitacao)}
                  className={`bg-white rounded-xl border p-4 ${
                    naoVista ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {naoVista && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                      <p className="font-medium text-gray-900 truncate">
                        {TIPO_SOLICITACAO_LABELS[solicitacao.tipo_solicitacao] || solicitacao.tipo_solicitacao}
                      </p>
                    </div>
                    <BadgeStatus status={solicitacao.status} />
                  </div>

                  <div className="mt-2 space-y-0.5">
                    <p className="text-sm text-gray-900">
                      {solicitacao.vendedor_nome}
                      <span className="text-gray-400"> · {solicitacao.vendedor_codigo}</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      {solicitacao.rota_nome}
                      {solicitacao.empresa_nome ? ` · ${solicitacao.empresa_nome}` : ''}
                    </p>
                    {descreverOrigem(solicitacao) && (
                      <p className="text-xs text-gray-400">{descreverOrigem(solicitacao)}</p>
                    )}
                    <p className="text-xs text-gray-400">{formatarData(solicitacao.created_at)}</p>
                  </div>

                  <button
                    onClick={(e) => { e.stopPropagation(); setSolicitacaoSelecionada(solicitacao); }}
                    className={`mt-3 w-full py-2.5 rounded-lg text-sm font-medium ${
                      solicitacao.status === 'PENDENTE'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {solicitacao.status === 'PENDENTE' ? 'Resolver' : 'Detalhes'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* ── DESKTOP: a tabela de sempre ── */}
          {/* O `sticky` do cabeçalho já estava aqui e nunca funcionou: o
              `overflow-hidden` deste div anula o `sticky` de qualquer
              descendente, fazendo-o grudar num elemento que não rola. Como a
              lista costumava ser curta, ninguém reparou.
              Ele só recortava os cantos; o arredondamento das pontas do
              cabeçalho faz o mesmo. */}
          <div className="hidden lg:block bg-white rounded-xl border border-gray-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50 rounded-tl-xl">Tipo</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Vendedor</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Empresa</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Rota</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Data</th>
                  <th className="px-4 py-3 text-center font-semibold text-gray-700 bg-gray-50">Status</th>
                  <th className="px-4 py-3 text-center font-semibold text-gray-700 bg-gray-50 rounded-tr-xl">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {solicitacoesFiltradas.map((solicitacao) => (
                  <tr 
                    key={solicitacao.id} 
                    className={`hover:bg-gray-50 transition-colors cursor-pointer ${
                      !solicitacao.ja_visualizada && solicitacao.status === 'PENDENTE' ? 'bg-amber-50/50' : ''
                    }`}
                    onClick={() => setSolicitacaoSelecionada(solicitacao)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {!solicitacao.ja_visualizada && solicitacao.status === 'PENDENTE' && (
                          <span className="w-2 h-2 rounded-full bg-amber-500 flex-shrink-0" />
                        )}
                        <span className="font-medium text-gray-900">
                          {TIPO_SOLICITACAO_LABELS[solicitacao.tipo_solicitacao] || solicitacao.tipo_solicitacao}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-gray-900">{solicitacao.vendedor_nome}</p>
                      <p className="text-xs text-gray-500">{solicitacao.vendedor_codigo}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-gray-600">{solicitacao.empresa_nome || '-'}</p>
                      {descreverOrigem(solicitacao) && (
                        <p className="text-xs text-gray-400">{descreverOrigem(solicitacao)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{solicitacao.rota_nome}</td>
                    <td className="px-4 py-3 text-gray-600">{formatarData(solicitacao.created_at)}</td>
                    <td className="px-4 py-3 text-center">
                      <BadgeStatus status={solicitacao.status} />
                    </td>
                    <td className="px-4 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => setSolicitacaoSelecionada(solicitacao)}
                        className="px-3 py-1.5 text-sm font-medium text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      >
                        {solicitacao.status === 'PENDENTE' ? 'Resolver' : 'Detalhes'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Modal de Detalhes */}
      {solicitacaoSelecionada && (
        <ModalDetalhesSolicitacao
          solicitacao={solicitacaoSelecionada}
          onClose={() => setSolicitacaoSelecionada(null)}
          onAprovar={handleAprovar}
          onRejeitar={handleRejeitar}
          onVendaResolvida={() => {
            setSolicitacaoSelecionada(null);
            invalidarCache('liberacoes:');
            carregarSolicitacoes({ forcar: true });
            carregarContadores({ forcar: true });
          }}
          loading={loadingAcao}
          descreverOrigem={descreverOrigem}
        />
      )}
    </div>
  );
}
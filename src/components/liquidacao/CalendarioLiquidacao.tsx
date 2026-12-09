'use client';

import { moeda } from '@/utils/moeda';
import { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { LiquidacaoDiaria } from '@/types/liquidacao';

// =====================================================
// TIPOS
// =====================================================

export interface DiaCalendario {
  data: Date;
  diaDoMes: number;
  isHoje: boolean;
  isMesAtual: boolean;
  liquidacao?: LiquidacaoDiaria;
}

interface CalendarioLiquidacaoProps {
  rotaId: string;
  liquidacoesMes: LiquidacaoDiaria[];
  dataSelecionada: Date;
  onSelecionarData: (data: Date) => void;
  onMesChange: (ano: number, mes: number) => void;
  loading?: boolean;
}

// =====================================================
// HELPERS
// =====================================================

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

function formatarDataYmd(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function formatarMoeda(valor: number | null | undefined): string {
  return moeda(valor || 0);
}

function gerarDiasDoMes(ano: number, mes: number): Date[] {
  const dias: Date[] = [];
  const primeiroDia = new Date(ano, mes - 1, 1);
  const ultimoDia = new Date(ano, mes, 0);

  const diaSemanaInicio = primeiroDia.getDay();
  for (let i = diaSemanaInicio - 1; i >= 0; i--) {
    const d = new Date(ano, mes - 1, -i);
    dias.push(d);
  }

  for (let dia = 1; dia <= ultimoDia.getDate(); dia++) {
    dias.push(new Date(ano, mes - 1, dia));
  }

  const diasRestantes = 7 - (dias.length % 7);
  if (diasRestantes < 7) {
    for (let i = 1; i <= diasRestantes; i++) {
      dias.push(new Date(ano, mes, i));
    }
  }

  return dias;
}

// =====================================================
// COMPONENTE PRINCIPAL — Calendário
// =====================================================

export function CalendarioLiquidacao({
  rotaId,
  liquidacoesMes,
  dataSelecionada,
  onSelecionarData,
  onMesChange,
  loading = false,
}: CalendarioLiquidacaoProps) {
  const [anoAtual, setAnoAtual] = useState(dataSelecionada.getFullYear());
  const [mesAtual, setMesAtual] = useState(dataSelecionada.getMonth() + 1);

  const hoje = useMemo(() => new Date(), []);
  const hojeStr = formatarDataYmd(hoje);

  // O calendário PEDE o mês que está mostrando (22/11/2026). Antes quem
  // carregava era a tela, pelo mês do RELÓGIO, e o calendário abria no mês do
  // dia operacional: num dia de outro mês (retroativo) ele aparecia vazio,
  // como se a rota não tivesse trabalhado, até trocar de mês ou clicar num dia
  // — relato do Julio de 05/11. Ao montar (o modal monta ao abrir) e quando o
  // dia selecionado muda de mês.
  useEffect(() => {
    onMesChange(anoAtual, mesAtual);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const novoAno = dataSelecionada.getFullYear();
    const novoMes = dataSelecionada.getMonth() + 1;
    if (novoAno !== anoAtual || novoMes !== mesAtual) {
      setAnoAtual(novoAno);
      setMesAtual(novoMes);
      onMesChange(novoAno, novoMes);
    }
  }, [dataSelecionada]);

  const diasCalendario = useMemo(() => {
    const dias = gerarDiasDoMes(anoAtual, mesAtual);

    const liquidacoesPorData = new Map<string, LiquidacaoDiaria>();
    // Normaliza a data para 'YYYY-MM-DD' pegando os 10 primeiros chars da string
    // do banco. Funciona tanto para data_liquidacao (DATE, "2026-07-30") quanto
    // para data_abertura (timestamp "2026-07-31 02:42:13" — separador é espaço,
    // não 'T', por isso split('T') falhava e a chave ficava malformada).
    const ymd = (v: any): string | null => {
      if (!v || typeof v !== 'string') return null;
      const s = v.slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
    };
    liquidacoesMes.forEach((liq) => {
      const dataStr = ymd((liq as any).data_liquidacao) || ymd(liq.data_abertura);
      if (dataStr) {
        liquidacoesPorData.set(dataStr, liq);
      }
    });

    return dias.map((data): DiaCalendario => {
      const dataStr = formatarDataYmd(data);
      const isMesAtual = data.getMonth() + 1 === mesAtual;

      return {
        data,
        diaDoMes: data.getDate(),
        isHoje: dataStr === hojeStr,
        isMesAtual,
        liquidacao: liquidacoesPorData.get(dataStr),
      };
    });
  }, [anoAtual, mesAtual, liquidacoesMes, hojeStr]);

  const irParaMesAnterior = () => {
    let novoMes = mesAtual - 1;
    let novoAno = anoAtual;
    if (novoMes < 1) {
      novoMes = 12;
      novoAno--;
    }
    setMesAtual(novoMes);
    setAnoAtual(novoAno);
    onMesChange(novoAno, novoMes);
  };

  const irParaProximoMes = () => {
    let novoMes = mesAtual + 1;
    let novoAno = anoAtual;
    if (novoMes > 12) {
      novoMes = 1;
      novoAno++;
    }
    setMesAtual(novoMes);
    setAnoAtual(novoAno);
    onMesChange(novoAno, novoMes);
  };

  const irParaHoje = () => {
    const novoMes = hoje.getMonth() + 1;
    const novoAno = hoje.getFullYear();
    setMesAtual(novoMes);
    setAnoAtual(novoAno);
    onMesChange(novoAno, novoMes);
    onSelecionarData(hoje);
  };

  const isDataSelecionada = (data: Date) => {
    return formatarDataYmd(data) === formatarDataYmd(dataSelecionada);
  };

  const getClasseDia = (dia: DiaCalendario) => {
    if (!dia.isMesAtual) {
      return 'text-gray-300';
    }

    if (dia.liquidacao) {
      switch (dia.liquidacao.status) {
        case 'ABERTO':
          return 'bg-green-100 text-green-800 hover:bg-green-200';
        case 'FECHADO':
        case 'APROVADO':
          return 'bg-blue-100 text-blue-800 hover:bg-blue-200';
        case 'REABERTO':
          return 'bg-amber-100 text-amber-800 hover:bg-amber-200';
        default:
          return 'bg-gray-100 text-gray-700 hover:bg-gray-200';
      }
    }

    if (dia.isHoje) {
      return 'bg-blue-600 text-white hover:bg-blue-700';
    }
    return 'text-gray-700 hover:bg-gray-100';
  };

  const getIconeDia = (dia: DiaCalendario) => {
    if (!dia.liquidacao) return null;
    switch (dia.liquidacao.status) {
      case 'ABERTO':
        return <Clock className="w-2.5 h-2.5 text-green-600" />;
      case 'FECHADO':
      case 'APROVADO':
        return <Lock className="w-2.5 h-2.5 text-blue-600" />;
      case 'REABERTO':
        return <RotateCcw className="w-2.5 h-2.5 text-amber-600" />;
      default:
        return null;
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-blue-600" />
            <h3 className="font-semibold text-gray-900">Calendário</h3>
          </div>
          <button
            onClick={irParaHoje}
            className="text-xs text-blue-600 hover:text-blue-700 font-medium"
          >
            Hoje
          </button>
        </div>
      </div>

      {/* Navegação do mês */}
      <div className="px-4 py-2 flex items-center justify-between border-b border-gray-100">
        <button
          onClick={irParaMesAnterior}
          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
        >
          <ChevronLeft className="w-5 h-5 text-gray-600" />
        </button>
        <span className="font-medium text-gray-900">
          {MESES[mesAtual - 1]} {anoAtual}
        </span>
        <button
          onClick={irParaProximoMes}
          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
        >
          <ChevronRight className="w-5 h-5 text-gray-600" />
        </button>
      </div>

      {/* Grade */}
      <div className="p-3">
        <div className="grid grid-cols-7 mb-1">
          {DIAS_SEMANA.map((dia) => (
            <div
              key={dia}
              className="text-center text-xs font-medium text-gray-500 py-1"
            >
              {dia}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {diasCalendario.map((dia, index) => (
            <button
              key={index}
              onClick={() => dia.isMesAtual && onSelecionarData(dia.data)}
              disabled={!dia.isMesAtual || loading}
              className={`
                relative aspect-square flex flex-col items-center justify-center
                rounded-lg text-sm font-medium transition-all
                ${getClasseDia(dia)}
                ${isDataSelecionada(dia.data) ? 'ring-2 ring-blue-500 ring-offset-1' : ''}
                ${!dia.isMesAtual ? 'cursor-default' : 'cursor-pointer'}
              `}
            >
              <span>{dia.diaDoMes}</span>
              <div className="absolute bottom-0.5">{getIconeDia(dia)}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Legenda */}
      <div className="px-4 py-3 border-t border-gray-100 bg-gray-50">
        <p className="text-xs text-gray-500 mb-2">Legenda:</p>
        <div className="flex flex-wrap gap-3 text-xs">
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-full border-2 border-green-500" />
            <span className="text-gray-600">Aberto</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-full border-2 border-blue-500" />
            <span className="text-gray-600">Fechado</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-full border-2 border-amber-500" />
            <span className="text-gray-600">Reaberto</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-full border-2 border-gray-300" />
            <span className="text-gray-600">Sem registro</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// RESUMO DO DIA — Balanço didático com somas explícitas
// =====================================================

interface ResumoDiaCalendarioProps {
  liquidacao?: LiquidacaoDiaria;
  data: Date;
  loading?: boolean;
}

export function ResumoDiaCalendario({ liquidacao, data, loading }: ResumoDiaCalendarioProps) {
  // ⚠ HOOKS ANTES DOS RETORNOS ANTECIPADOS. Este componente tem dois logo
  // abaixo (`loading` e "sem registro neste dia"), e hook declarado depois
  // deles dá React #310 — "Rendered more hooks than during the previous
  // render" —, que neste projeto já virou tela branca no Financeiro. Ver
  // CLAUDE.md, "Retorno antecipado vem DEPOIS de todos os hooks".
  const [clientesDoDia, setClientesDoDia] = useState<{ naLista: number; pagaram: number; parcelasPagas: number } | null>(null);

  // NÃO PAGOS CONTEMPLA TODOS OS QUE APARECEM NO DIA — regra do Mauricio em
  // 21/10/2026: os que vencem naquele dia E os que só estão na lista por
  // parcela vencida. Não há campo gravado que dê isso (`pagamentos_nao_pagos`
  // é cópia de `clientes_iniciais`), então sai de duas leituras.
  //
  // Duas consultas num seletor de data são aceitáveis porque este resumo é de
  // UM dia, o que o usuário acabou de clicar — não roda para o mês inteiro.
  useEffect(() => {
    const liqId = liquidacao?.id;
    if (!liqId) { setClientesDoDia(null); return; }

    // `vivo` descarta resposta de um dia que o usuário já abandonou: clicar
    // rápido em três datas dispara três cargas, e sem isso a última a chegar
    // vence, não a última pedida.
    let vivo = true;
    (async () => {
      const supabase = createClient();
      const [listaRes, pagosRes] = await Promise.all([
        supabase.rpc('fn_clientes_da_liquidacao', { p_liquidacao_id: liqId }),
        // `status_parcela_atual` é o retrato gravado NO ATO do pagamento, e é
        // ele que diz se aquela parcela FECHOU no dia. Vem na mesma consulta
        // que já estava aqui — "Parcelas pagas" passou a ser derivado sem
        // custo nenhum.
        supabase.from('pagamentos_parcelas').select('cliente_id, status_parcela_atual')
          .eq('liquidacao_id', liqId).eq('estornado', false),
      ]);
      if (!vivo) return;

      // Distintos por CLIENTE: a RPC devolve uma linha por PARCELA — 84 linhas
      // para 24 clientes na Barcelona 10/10.
      const naLista = new Set<string>(
        ((listaRes.data || []) as any[]).map((r) => r.cliente_id).filter(Boolean)
      );
      const pagaram = new Set<string>(
        ((pagosRes.data || []) as any[]).map((r) => r.cliente_id).filter(Boolean)
      );
      // Quem pagou entra no universo mesmo sem estar na lista — empréstimo
      // criado e pago no mesmo dia cai aí, e sem a união os não pagos ficariam
      // negativos.
      pagaram.forEach((id) => naLista.add(id));

      // Parcelas que FECHARAM no dia. Era `liquidacoes_diarias.pagamentos_pagos`,
      // e o acumulador erra: medido em 01/11/2026, 21 dias divergem, e os dois
      // piores são dias de IMPORTAÇÃO, onde ele fica em **0** com 55 e 25
      // parcelas pagas de verdade (7.2 SeuGiro e 7.3 SeuGiro2, ambas em 14/10).
      // É o mesmo padrão que o CLAUDE.md registra para `clientes_pagos`: a
      // carga escreve direto na tabela e não passa por quem incrementa.
      const parcelasPagas = ((pagosRes.data || []) as any[])
        .filter((r) => r.status_parcela_atual === 'PAGO').length;

      setClientesDoDia({ naLista: naLista.size, pagaram: pagaram.size, parcelasPagas });
    })().catch(() => { if (vivo) setClientesDoDia(null); });

    return () => { vivo = false; };
  }, [liquidacao?.id]);

  // SUSPENSOS E REATIVADOS NA CARTEIRA (Julio, 03/12/2026). Desde 30/11 o
  // suspenso sai da carteira ativa, e o resumo não dizia de onde vinha a
  // queda. `fn_carteira_suspensoes_dia` soma o saldo de quem foi suspenso ou
  // reativado enquanto este dia estava aberto. Falha esconde as linhas: o
  // resto do resumo não depende delas.
  const [suspensoesDia, setSuspensoesDia] = useState<{
    suspensos: number; qtdSuspensos: number; reativados: number; qtdReativados: number;
  } | null>(null);

  useEffect(() => {
    const liqId = liquidacao?.id;
    if (!liqId) { setSuspensoesDia(null); return; }
    let vivo = true;
    createClient()
      .rpc('fn_carteira_suspensoes_dia', { p_liquidacao_id: liqId })
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) { console.error('❌ suspensões do dia:', error.message); setSuspensoesDia(null); return; }
        const r = (Array.isArray(data) ? data[0] : data) as any;
        setSuspensoesDia(r ? {
          suspensos: Number(r.out_suspensos || 0),
          qtdSuspensos: Number(r.out_qtd_suspensos || 0),
          reativados: Number(r.out_reativados || 0),
          qtdReativados: Number(r.out_qtd_reativados || 0),
        } : null);
      }, () => { if (vivo) setSuspensoesDia(null); });
    return () => { vivo = false; };
  }, [liquidacao?.id]);

  const dataFormatada = data.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-center py-12">
          <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (!liquidacao) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <p className="text-sm text-gray-500 capitalize mb-4">{dataFormatada}</p>
        <div className="flex flex-col items-center justify-center py-12 text-gray-400">
          <div className="w-12 h-12 rounded-full border-2 border-dashed border-gray-300 flex items-center justify-center mb-3">
            <span className="text-2xl">–</span>
          </div>
          <p className="text-sm">Sem registro neste dia</p>
        </div>
      </div>
    );
  }

  const statusConfig: Record<string, { bg: string; text: string; label: string }> = {
    ABERTO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Aberto' },
    FECHADO: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Fechado' },
    APROVADO: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Aprovado' },
    REABERTO: { bg: 'bg-amber-100', text: 'text-amber-700', label: 'Reaberto' },
  };
  const status = statusConfig[liquidacao.status] || statusConfig.ABERTO;

  // ============================================================
  // CÁLCULOS DO BALANÇO
  // ============================================================

  // CAIXA
  const caixaInicial = Number(liquidacao.caixa_inicial || 0);
  const caixaFinal = Number(liquidacao.caixa_final || 0);
  const recebido = Number(liquidacao.valor_recebido_dia || 0);
  //const outrasReceitas = Number(liquidacao.total_receitas_dia || 0) - recebido;
  const outrasReceitas = Number((liquidacao as any).total_receitas_dia || 0) - recebido;
  // total_receitas_dia já inclui cobranças (valor_recebido_dia). Subtraio pra
  // separar "Recebido" (cobranças) de "Outras receitas".
  const outrasReceitasSafe = outrasReceitas > 0 ? outrasReceitas : 0;
  const despesas = Number(liquidacao.total_despesas_dia || 0);
  const emprestimos = Number(liquidacao.total_emprestado_dia || 0);

  // CARTEIRA
  const carteiraInicial = Number(liquidacao.carteira_inicial || 0);
  // `carteira_atual` primeiro: o `carteira_final` gravado e acumulador e nao
  // desce com pagamento enquanto o dia esta aberto. Ver
  // sql/2026-09-16_carteira_derivada.sql.
  const carteiraFinal = Number((liquidacao as any).carteira_atual ?? liquidacao.carteira_final ?? 0);
  const jurosDia = Number(liquidacao.total_juros_dia || 0);

  // MICROSEGURO
  const microInicial = Number((liquidacao as any).microseguro_inicial || 0);
  const microFinal = Number((liquidacao as any).microseguro_final || 0);
  const microseguroDia = Number(liquidacao.total_microseguro_dia || 0);
  const temMicroseguro = microInicial > 0 || microFinal > 0 || microseguroDia > 0;

  // PAGAMENTOS
  // As duas linhas desta seção são DERIVADAS dos pagamentos vivos do dia.
  // `pagamentos_pagos` saiu em 01/11/2026 — ver `clientesDoDia` acima; e
  // `pagamentos_nao_pagos` saiu antes, por ser cópia de `clientes_iniciais`.
  // Nenhum acumulador de `liquidacoes_diarias` alimenta mais esta seção.

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-5">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between pb-3 border-b border-gray-100">
        <div>
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-0.5">Resumo do Dia</p>
          <p className="text-sm font-medium text-gray-700 capitalize">{dataFormatada}</p>
        </div>
        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${status.bg} ${status.text}`}>
          {status.label}
        </span>
      </div>

      {/* CAIXA */}
      <SecaoBalanco titulo="Caixa">
        <Linha label="Saldo inicial" valor={formatarMoeda(caixaInicial)} />
        {recebido > 0 && (
          <Linha label="(+) Recebido" valor={`+ ${formatarMoeda(recebido)}`} cor="text-green-600" />
        )}
        {outrasReceitasSafe > 0 && (
          <Linha label="(+) Outras receitas" valor={`+ ${formatarMoeda(outrasReceitasSafe)}`} cor="text-green-600" />
        )}
        {despesas > 0 && (
          <Linha label="(−) Despesas" valor={`− ${formatarMoeda(despesas)}`} cor="text-red-600" />
        )}
        {emprestimos > 0 && (
          <Linha label="(−) Empréstimos" valor={`− ${formatarMoeda(emprestimos)}`} cor="text-red-600" />
        )}
        <LinhaTotal label="Saldo final" valor={formatarMoeda(caixaFinal)} />
      </SecaoBalanco>

      {/* CARTEIRA — A RECEBER */}
      <SecaoBalanco titulo="Carteira (A Receber)">
        <Linha label="Saldo inicial" valor={formatarMoeda(carteiraInicial)} />
        {emprestimos > 0 && (
          <Linha label="(+) Vendas do dia" valor={`+ ${formatarMoeda(emprestimos)}`} cor="text-green-600" />
        )}
        {jurosDia > 0 && (
          <Linha label="(+) Juros das vendas" valor={`+ ${formatarMoeda(jurosDia)}`} cor="text-green-600" />
        )}
        {recebido > 0 && (
          <Linha label="(−) Recaudo do dia" valor={`− ${formatarMoeda(recebido)}`} cor="text-red-600" />
        )}
        {suspensoesDia && suspensoesDia.suspensos > 0 && (
          <Linha label={`(−) Clientes suspensos (${suspensoesDia.qtdSuspensos})`} valor={`− ${formatarMoeda(suspensoesDia.suspensos)}`} cor="text-red-600" />
        )}
        {suspensoesDia && suspensoesDia.reativados > 0 && (
          <Linha label={`(+) Clientes reativados (${suspensoesDia.qtdReativados})`} valor={`+ ${formatarMoeda(suspensoesDia.reativados)}`} cor="text-green-600" />
        )}
        <LinhaTotal label="Saldo final" valor={formatarMoeda(carteiraFinal)} />
      </SecaoBalanco>

      {/* MICROSEGURO (se houver) */}
      {temMicroseguro && (
        <SecaoBalanco titulo="Microseguro" cor="purple">
          <Linha label="Saldo inicial" valor={formatarMoeda(microInicial)} />
          {microseguroDia > 0 && (
            <Linha
              label="(+) Vendas do dia"
              valor={`+ ${formatarMoeda(microseguroDia)}`}
              cor="text-purple-600"
            />
          )}
          {microseguroDia === 0 && (
            <Linha label="(=) Sem movimentação" valor="—" cor="text-gray-400" />
          )}
          <LinhaTotal label="Saldo final" valor={formatarMoeda(microFinal)} cor="text-purple-700" />
        </SecaoBalanco>
      )}

      {/* PAGAMENTOS DO DIA — refeito em 21/10/2026.

          O que estava errado:

          · "❌ Não pagos — N cliente(s)" lia `pagamentos_nao_pagos`, que é
            CÓPIA de `clientes_iniciais` em 626 das 721 liquidações fechadas.
            Mostrava o número de clientes PREVISTOS com rótulo de não pagos —
            na Barcelona 10/10 dizia "19 cliente(s) não pagos" num dia em que
            17 pagaram. O CONCEITO era válido; o campo não. Agora o número é
            derivado, e contempla todos os que aparecem no dia: os que vencem
            nele e os que só estão ali por parcela vencida.

          · "✅ Pagos" mostrava `pagamentos_pagos` ao lado de um valor em
            dinheiro, e `pagamentos_pagos` são PARCELAS, não clientes — 34
            numa Barcelona de 17 clientes. O rótulo fazia ler 34 clientes.

          · Aquele valor em dinheiro era a TERCEIRA aparição de `recebido` na
            mesma tela: já está em "(+) Recebido" no Caixa e em "(−) Recaudo
            do dia" na Carteira. Saiu.

          As duas linhas que ficaram dizem uma coisa cada, e "de N" deixa o
          universo à vista em vez de o leitor ter de supô-lo. */}
      <SecaoBalanco titulo="Pagamentos do Dia">
        {clientesDoDia && (
          <Linha
            label="✅ Parcelas pagas"
            valor={
              <span>
                <span className="text-green-600 font-bold">{clientesDoDia.parcelasPagas}</span>
                <span className="text-gray-400 ml-1 text-xs">parcela(s)</span>
              </span>
            }
          />
        )}
        {clientesDoDia && (
          <Linha
            label="❌ Não pagos"
            valor={
              <span>
                <span className="text-red-600 font-bold">
                  {Math.max(0, clientesDoDia.naLista - clientesDoDia.pagaram)}
                </span>
                <span className="text-gray-400 ml-1 text-xs">
                  de {clientesDoDia.naLista} cliente(s)
                </span>
              </span>
            }
          />
        )}
      </SecaoBalanco>
    </div>
  );
}

// =====================================================
// COMPONENTES AUXILIARES DO RESUMO
// =====================================================

function SecaoBalanco({
  titulo,
  cor = 'gray',
  children,
}: {
  titulo: string;
  cor?: 'gray' | 'purple';
  children: React.ReactNode;
}) {
  const corClasse = cor === 'purple' ? 'text-purple-700' : 'text-gray-700';
  return (
    <div>
      <p className={`text-xs font-bold uppercase tracking-wide mb-2 ${corClasse}`}>
        {titulo}
      </p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function Linha({
  label,
  valor,
  cor,
}: {
  label: string;
  valor: React.ReactNode;
  cor?: string;
}) {
  return (
    <div className="flex items-center justify-between text-sm py-0.5">
      <span className={cor || 'text-gray-600'}>{label}</span>
      <span className={`font-medium tabular-nums ${cor || 'text-gray-900'}`}>{valor}</span>
    </div>
  );
}

function LinhaTotal({
  label,
  valor,
  cor,
}: {
  label: string;
  valor: string;
  cor?: string;
}) {
  return (
    <div className="flex items-center justify-between text-sm pt-2 mt-1 border-t border-gray-200">
      <span className={`font-bold ${cor || 'text-gray-900'}`}>{label}</span>
      <span className={`font-bold tabular-nums ${cor || 'text-gray-900'}`}>{valor}</span>
    </div>
  );
}
'use client';

import { limitarCasas } from '@/utils/moeda';
import { formatarDataHora as formatarDataHoraRegua, formatarHora, hojeNoFuso } from '@/utils/dateFormat';
import { moeda } from '@/utils/moeda';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Play,
  Square,
  Clock,
  Users,
  AlertCircle,
  Loader2,
  Shield,
  Wallet,
  TrendingUp,
  Calendar,
  Banknote,
  CreditCard,
  Target,
  Receipt,
  DollarSign,
  MapPin,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileText,
  RotateCcw,
  AlertTriangle,
  Search,
  MessageSquare,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  CheckCircle2,
  Check,
  RefreshCw,
  Undo2,
  Plus,
  ArrowDownAZ,
  ListOrdered,
  Ban,
  CircleDashed,
  Table2,
} from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useUser } from '@/contexts/UserContext';
import { liquidacaoService } from '@/services/liquidacao';
import { TIPO_SOLICITACAO_LABELS } from '@/services/solicitacoes';
import { ModalCalendarioLiquidacao } from '@/components/liquidacao/ModalCalendarioLiquidacao';
import { ModalDetalhesCliente } from '@/components/clientes/ModalDetalhesCliente';
import { ModalExtratoLiquidacao } from '@/components/liquidacao/ModalExtratoLiquidacao';
import { FaixaLiquidacaoReaberta } from '@/components/liquidacao/FaixaLiquidacaoReaberta';
import { RodapeCarteiraSuspensos } from '@/components/liquidacao/CarteiraSuspensos';
import { ModalNotasCliente, ModalNotasLiquidacao } from '@/components/liquidacao/NotasLiquidacao';
import {
  ModalEmprestimos,
  ModalDespesas,
  ModalMicroseguros,
} from '@/components/liquidacao/CardsFinanceiros';
import type {
  LiquidacaoDiaria,
  VendedorLiquidacao,
  RotaLiquidacao,
  ClienteDoDia,
  EstatisticasClientesDia,
} from '@/types/liquidacao';
import type { ClienteComTotais } from '@/types/clientes';
import { useTrabalhaCredito } from '@/hooks/useTrabalhaCredito';

// =====================================================
// HELPERS
// =====================================================

function formatarMoeda(valor: number | null | undefined): string {
  return moeda(valor || 0);
}

// Timestamp do banco (UTC, às vezes sem fuso) -> fuso da rota.
function formatarDataHora(data: string | null | undefined): string {
  return formatarDataHoraRegua(data) || '-';
}

function calcularPercentual(atual: number, meta: number): number {
  if (meta === 0) return 0;
  return Math.round((atual / meta) * 100);
}

function validarPermissaoRota(
  tipoUsuario: string | undefined,
  rotaId: string,
  userProfile: any
): boolean {
  if (!tipoUsuario || !rotaId) return false;
  if (tipoUsuario === 'SUPER_ADMIN') return true;
  if (tipoUsuario === 'ADMIN') {
    const empresasPermitidas = userProfile?.empresas_ids || [];
    return empresasPermitidas.length > 0;
  }
  if (tipoUsuario === 'MONITOR' || tipoUsuario === 'USUARIO_PADRAO') {
    const rotasPermitidas = userProfile?.rotas_ids || [];
    return rotasPermitidas.includes(rotaId);
  }
  if (tipoUsuario === 'VENDEDOR') return true;
  return false;
}

/**
 * Dia OPERACIONAL da liquidação — o dia a que ela se refere.
 *
 * NÃO confundir com `data_abertura`, que é QUANDO a liquidação foi aberta.
 * Numa abertura retroativa as duas divergem: no dia 03/09 abre-se a liquidação
 * do dia 25/08. Foi o que produziu o aviso "reabrir a liquidação do dia 03/09"
 * enquanto o admin visualizava a de 25/08 — relatado pelo campo em 12/08 e
 * 07/09 de 2026.
 *
 * `data_abertura` ainda é timestamp UTC: `.split('T')[0]` devolve o dia UTC, e
 * uma abertura às 19h na Colômbia (UTC−5) já cai no dia seguinte.
 *
 * O fallback existe para linhas anteriores à migration que criou
 * `data_liquidacao`. Ver a seção "A liquidação é a régua do tempo" no CLAUDE.md.
 */
const diaOperacional = (liq: any): string =>
  liq?.data_liquidacao?.substring(0, 10) || liq?.data_abertura?.split('T')[0] || '';

/** O mesmo, como Date. Meio-dia local — evita o deslocamento de fuso ao parsear. */
const diaOperacionalDate = (liq: any): Date => {
  const d = diaOperacional(liq);
  return d ? new Date(d + 'T12:00:00') : new Date();
};

// =====================================================
// COMPONENTES AUXILIARES
// =====================================================

function BadgeStatus({ status }: { status: string }) {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    ABERTO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Aberto' },
    FECHADO: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Fechado' },
    APROVADO: { bg: 'bg-purple-100', text: 'text-purple-700', label: 'Aprovado' },
    REABERTO: { bg: 'bg-amber-100', text: 'text-amber-700', label: 'Reaberto' },
  };
  const cfg = config[status] || config.ABERTO;

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.text}`}>
      {cfg.label}
    </span>
  );
}

// Card compacto Caixa ou Carteira
function CardSaldo({
  titulo,
  inicial,
  final,
  icone: Icone,
  corBase,
  rodape,
}: {
  titulo: string;
  inicial: number;
  final: number;
  icone: React.ElementType;
  corBase: 'blue' | 'purple';
  rodape?: React.ReactNode;
}) {
  const delta = final - inicial;
  const percent = inicial !== 0 ? (delta / inicial) * 100 : 0;
  const subiu = delta > 0;
  const desceu = delta < 0;
  const corDelta = subiu ? 'text-green-600' : desceu ? 'text-red-600' : 'text-gray-500';
  const IconDelta = subiu ? ArrowUpRight : desceu ? ArrowDownRight : Minus;

  const corBgIcone = corBase === 'blue' ? 'bg-blue-50' : 'bg-purple-50';
  const corIcone = corBase === 'blue' ? 'text-blue-600' : 'text-purple-600';

  return (
    <div className="bg-white rounded-lg border border-gray-200">
      <div className="px-3 py-2.5 flex items-center gap-3">
        <div className={`w-9 h-9 ${corBgIcone} rounded-md flex items-center justify-center flex-shrink-0`}>
          <Icone className={`w-4 h-4 ${corIcone}`} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] text-gray-500 uppercase tracking-wide font-semibold mb-0.5">{titulo}</p>
          {/* `flex-wrap` e o que faz o cartao caber em tela de 13 polegadas.
              Sem ele a linha tem largura minima igual a SOMA dos cinco spans
              (~230px) e empurra o delta para fora do cartao -- reclamacao do
              Mauricio em 28/10/2026, num MacBook Air. Quando sobra espaco o
              resultado e identico; so quando falta e que "Final" desce. */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[10px] text-gray-400">Inicial</span>
            <span className="text-xs font-medium text-gray-700 tabular-nums">{formatarMoeda(inicial)}</span>
            <span className="text-gray-300">·</span>
            <span className="text-[10px] text-gray-400">Final</span>
            <span className="text-sm font-bold text-gray-900 tabular-nums">{formatarMoeda(final)}</span>
          </div>
          {/* A variação numa linha PRÓPRIA, embaixo (22/11/2026). Ela era uma
              coluna à direita com valor em cima e % embaixo; quando "Final"
              quebrava de linha, a % ficava na altura do valor final e parecia
              pertencer a ele — relato do Julio de 12/10. */}
          <div className={`flex items-center gap-1 mt-0.5 text-[11px] font-medium ${corDelta}`}>
            <IconDelta className="w-3 h-3 flex-shrink-0" />
            <span className="tabular-nums">{subiu && '+'}{formatarMoeda(delta)}</span>
            <span className="tabular-nums text-[10px] opacity-80">({subiu && '+'}{percent.toFixed(2).replace('.', ',')}%)</span>
          </div>
        </div>
      </div>
      {rodape}
    </div>
  );
}

function ProgressBar({ percentual, cor }: { percentual: number; cor?: string }) {
  const corBarra = cor || (percentual >= 100 ? 'bg-green-500' : percentual >= 70 ? 'bg-blue-500' : percentual >= 50 ? 'bg-amber-500' : 'bg-red-500');
  return (
    <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
      <div className={`h-full ${corBarra} transition-all duration-500`} style={{ width: `${Math.min(100, percentual)}%` }} />
    </div>
  );
}

// A rosca dos clientes da lista, nos DOIS grupos que a lista já filtra: os do
// dia e os vencidos de outro dia. É a mesma divisão do seletor DIA /
// CARREGADOS logo abaixo, para o resumo e a lista nunca discordarem.
//
// O centro é o TOTAL de quem pagou e a legenda é a divisão; a fatia cinza é
// quem ficou faltando. Sem percentual escrito: a área já é a proporção.
function RoscaClientes({ doDiaPagaram, vencidosPagaram, naoPagaram, lado = 88 }: {
  doDiaPagaram: number; vencidosPagaram: number; naoPagaram: number; lado?: number;
}) {
  const grossura = 12;
  const total = doDiaPagaram + vencidosPagaram + naoPagaram;
  const raio = (lado - grossura) / 2 - 1;
  const volta = 2 * Math.PI * raio;

  const fatias = [
    { v: doDiaPagaram,    cor: '#059669' }, // emerald-600 — pagou, e vencia hoje
    { v: vencidosPagaram, cor: '#0284c7' }, // sky-600     — pagou atraso de outro dia
    { v: naoPagaram,      cor: '#e5e7eb' }, // gray-200    — não pagou
  ];

  let andado = 0;
  return (
    <div className="relative grid place-items-center flex-shrink-0" style={{ width: lado, height: lado }}>
      <svg width={lado} height={lado} viewBox={`0 0 ${lado} ${lado}`} className="-rotate-90">
        <circle cx={lado / 2} cy={lado / 2} r={raio} fill="none" stroke="#f3f4f6" strokeWidth={grossura} />
        {total > 0 && fatias.map((f, i) => {
          const arco = volta * (f.v / total);
          const inicio = -andado;
          andado += arco;
          if (f.v <= 0) return null;
          return (
            <circle
              key={i}
              cx={lado / 2} cy={lado / 2} r={raio}
              fill="none" stroke={f.cor} strokeWidth={grossura}
              /* 1,5px de respiro entre fatias, sem comer a menor delas */
              strokeDasharray={`${Math.max(arco - 1.5, 0.5)} ${volta}`}
              strokeDashoffset={inicio}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center content-center text-center">
        <span className="text-xl font-bold text-gray-900 tabular-nums leading-none">{doDiaPagaram + vencidosPagaram}</span>
        <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 leading-tight">de {total}</span>
      </div>
    </div>
  );
}

// =====================================================
// SKELETONS
// =====================================================

function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`bg-gray-200 rounded animate-pulse ${className}`} />;
}

function TelaSkeleton() {
  return (
    <div className="h-full flex flex-col gap-3 p-1 overflow-clip">
      <SkeletonBlock className="h-12 w-full" />
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[35%_65%] gap-4">
        <div className="space-y-3">
          <SkeletonBlock className="h-24 rounded-lg" />
          <SkeletonBlock className="h-24 rounded-lg" />
          <SkeletonBlock className="h-32 rounded-lg" />
          <SkeletonBlock className="h-32 rounded-lg" />
        </div>
        <SkeletonBlock className="rounded-lg" />
      </div>
    </div>
  );
}

// =====================================================
// MODAL DE ABERTURA
// =====================================================

function ModalAbrirLiquidacao({
  isOpen, onClose, onConfirmar, loading, saldoSugerido,
}: {
  isOpen: boolean; onClose: () => void; onConfirmar: (caixaInicial: number) => void; loading: boolean; saldoSugerido: number;
}) {
  const [caixaInicial, setCaixaInicial] = useState(saldoSugerido.toString());
  useEffect(() => { setCaixaInicial(saldoSugerido.toString()); }, [saldoSugerido]);
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center"><Play className="w-5 h-5 text-green-600" /></div>
          <div><h2 className="text-lg font-bold text-gray-900">Abrir Liquidação</h2><p className="text-sm text-gray-500">Iniciar sessão de trabalho</p></div>
        </div>
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">Caixa Inicial</label>
          <input type="number" value={caixaInicial} onChange={(e) => setCaixaInicial(limitarCasas(e.target.value))} className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 text-lg font-semibold" placeholder="0,00" />
          <p className="mt-2 text-xs text-gray-500">Saldo sugerido: {formatarMoeda(saldoSugerido)}</p>
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} disabled={loading} className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">Cancelar</button>
          <button onClick={() => onConfirmar(parseFloat(caixaInicial) || 0)} disabled={loading} className="flex-1 px-4 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}Abrir
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// MODAL DE FECHAMENTO
// =====================================================

function ModalFecharLiquidacao({
  isOpen, onClose, onConfirmar, loading, liquidacao,
}: {
  isOpen: boolean; onClose: () => void; onConfirmar: (observacoes: string) => void; loading: boolean; liquidacao: LiquidacaoDiaria | null;
}) {
  const [observacoes, setObservacoes] = useState('');
  if (!isOpen || !liquidacao) return null;
  const isReaberta = liquidacao.status === 'REABERTO';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className={`w-10 h-10 ${isReaberta ? 'bg-amber-100' : 'bg-blue-100'} rounded-lg flex items-center justify-center`}>
            <Square className={`w-5 h-5 ${isReaberta ? 'text-amber-600' : 'text-blue-600'}`} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900">{isReaberta ? 'Fechar Liquidação Reaberta' : 'Fechar Liquidação'}</h2>
            <p className="text-sm text-gray-500">{isReaberta ? 'Finalizar correções e fechar' : 'Encerrar sessão de trabalho'}</p>
          </div>
        </div>
        <div className="space-y-2 mb-6 text-sm bg-gray-50 rounded-lg p-4">
          <div className="flex justify-between"><span className="text-gray-600">Caixa Inicial</span><span className="font-medium">{formatarMoeda(liquidacao.caixa_inicial)}</span></div>
          <div className="flex justify-between"><span className="text-gray-600">Caixa Final</span><span className="font-medium">{formatarMoeda(liquidacao.caixa_final)}</span></div>
          <div className="flex justify-between pt-2 border-t"><span className="text-gray-600">Recebido</span><span className="font-medium text-green-600">{formatarMoeda(liquidacao.valor_recebido_dia)}</span></div>
        </div>
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">Observações (opcional)</label>
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none text-sm" rows={3} placeholder={isReaberta ? "Descreva as correções realizadas..." : "Alguma observação sobre o dia..."} />
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} disabled={loading} className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">Cancelar</button>
          <button onClick={() => onConfirmar(observacoes)} disabled={loading} className={`flex-1 px-4 py-2.5 ${isReaberta ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'} text-white rounded-lg font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2`}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />}Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// MODAL DE REABERTURA
// =====================================================

function ModalReabrirLiquidacao({
  isOpen, onClose, onConfirmar, loading, dataLiquidacao, diaPosteriorAberto,
}: {
  isOpen: boolean; onClose: () => void; onConfirmar: (motivo: string) => Promise<void>; loading: boolean; dataLiquidacao: string;
  /** Data de um dia aberto DEPOIS deste, se houver. Com ele, só o Resetar
   *  cliente corrige o caixa do dia posterior; o resto deixa diferença lá. */
  diaPosteriorAberto?: string | null;
}) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');

  const handleConfirmar = async () => {
    if (!motivo.trim()) { setErro('O motivo da reabertura é obrigatório'); return; }
    if (motivo.trim().length < 10) { setErro('O motivo deve ter pelo menos 10 caracteres'); return; }
    setErro('');
    await onConfirmar(motivo);
    setMotivo('');
  };

  const handleClose = () => { setMotivo(''); setErro(''); onClose(); };
  if (!isOpen) return null;

  const dataFormatada = dataLiquidacao
    ? new Date(dataLiquidacao + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 bg-amber-100 rounded-xl flex items-center justify-center"><RotateCcw className="w-6 h-6 text-amber-600" /></div>
          <div><h2 className="text-lg font-bold text-gray-900">Reabrir Liquidação</h2><p className="text-sm text-gray-500">Permitir edições nesta liquidação</p></div>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-amber-800 mb-1">Atenção!</p>
              <p className="text-amber-700">Você está prestes a reabrir a liquidação do dia:</p>
              <p className="font-semibold text-amber-900 mt-1 flex items-center gap-2"><Calendar className="w-4 h-4" />{dataFormatada}</p>
            </div>
          </div>
        </div>
        {diaPosteriorAberto && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4 text-sm text-red-800">
            <p className="font-medium mb-1">
              O dia {new Date(diaPosteriorAberto + 'T12:00:00').toLocaleDateString('pt-BR')} já está aberto depois deste.
            </p>
            <p>
              Aqui, <strong>só o Resetar cliente</strong> corrige o caixa do dia seguinte sozinho.
              Qualquer outro lançamento neste dia vai deixar diferença de caixa no dia {new Date(diaPosteriorAberto + 'T12:00:00').toLocaleDateString('pt-BR')}.
            </p>
          </div>
        )}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-2">Motivo da Reabertura <span className="text-red-500">*</span></label>
          <textarea value={motivo} onChange={(e) => { setMotivo(e.target.value); if (erro) setErro(''); }} className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 resize-none text-sm ${erro ? 'border-red-300 bg-red-50' : 'border-gray-300'}`} rows={3} placeholder="Descreva o motivo (mínimo 10 caracteres)..." disabled={loading} />
          {erro && <p className="mt-1 text-sm text-red-600">{erro}</p>}
          <p className="mt-1 text-xs text-gray-400">{motivo.length}/10 caracteres mínimos</p>
        </div>
        <div className="flex gap-3">
          <button onClick={handleClose} disabled={loading} className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">Cancelar</button>
          <button onClick={handleConfirmar} disabled={loading || !motivo.trim()} className="flex-1 px-4 py-2.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {loading ? <><Loader2 className="w-4 h-4 animate-spin" />Reabrindo...</> : <><RotateCcw className="w-4 h-4" />Reabrir</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// TELA SEM LIQUIDAÇÃO ABERTA
// =====================================================

function TelaIniciarDia({
  vendedor, rota, saldoConta, onAbrir, loading, onAbrirCalendario, dataProxima,
}: {
  vendedor: VendedorLiquidacao | null;
  rota: RotaLiquidacao;
  saldoConta: number;
  onAbrir: () => void;
  loading: boolean;
  onAbrirCalendario: () => void;
  dataProxima?: Date | null;
}) {
  const dataFormatada = dataProxima
    ? dataProxima.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    : null;
  const dataCurta = dataProxima
    ? dataProxima.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Liquidação Diária</h1>
          <p className="text-gray-500 text-sm flex items-center gap-2 mt-1">
            <MapPin className="w-4 h-4" />{rota.nome}
            {vendedor && <><span className="text-gray-300">•</span>{vendedor.nome}</>}
          </p>
        </div>
        <button onClick={onAbrirCalendario} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors">
          <CalendarDays className="w-4 h-4" />Calendário
        </button>
      </div>
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="bg-white rounded-xl border border-gray-200 p-8 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-gradient-to-br from-green-500 to-green-600 rounded-full flex items-center justify-center mx-auto mb-6"><Play className="w-8 h-8 text-white" /></div>
          <h2 className="text-xl font-bold text-gray-900 mb-1">Iniciar o Dia</h2>
          {dataFormatada && (
            <p className="text-base font-semibold text-green-700 capitalize mb-2">{dataFormatada}</p>
          )}
          <p className="text-gray-500 text-sm mb-6">Nenhuma liquidação aberta. Inicie sua sessão de trabalho.</p>
          <div className="bg-gray-50 rounded-lg p-4 mb-6 text-left">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center"><span className="text-sm font-bold text-blue-600">{vendedor?.nome?.charAt(0) || rota.nome.charAt(0)}</span></div>
              <div>
                <p className="font-medium text-gray-900 text-sm">{vendedor?.nome || 'Vendedor não vinculado'}</p>
                <p className="text-xs text-gray-500">{rota.nome}</p>
              </div>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-gray-500">Saldo disponível:</span>
              <span className="font-semibold text-green-600">{formatarMoeda(saldoConta)}</span>
            </div>
          </div>
          <button onClick={onAbrir} disabled={loading} className="w-full px-6 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-lg font-semibold hover:from-green-600 hover:to-green-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Play className="w-5 h-5" />Abrir Liquidação{dataCurta && ` (${dataCurta})`}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// MODAL DE CONFIRMAÇÃO DE DIAS PULADOS
// =====================================================

function ModalDiasPulados({
  isOpen, onClose, onConfirmar, diasPulados, dataProxima,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirmar: () => void;
  diasPulados: string[];
  dataProxima: Date | null;
}) {
  if (!isOpen) return null;

  const formatarData = (iso: string) => {
    return new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', {
      day: '2-digit', month: '2-digit', year: 'numeric',
    });
  };
  const dataProximaFmt = dataProxima
    ? dataProxima.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 bg-amber-100 rounded-xl flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-amber-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900">Dias pulados detectados</h2>
            <p className="text-sm text-gray-500">Confirme antes de abrir o dia</p>
          </div>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4">
          <p className="text-sm text-amber-900 mb-2">
            Você está prestes a abrir a liquidação do dia <strong>{dataProximaFmt}</strong>,
            mas {diasPulados.length === 1 ? 'há 1 dia trabalhável que não foi fechado' : `há ${diasPulados.length} dias trabalháveis que não foram fechados`}:
          </p>
          <ul className="text-sm text-amber-900 mt-2 space-y-0.5">
            {diasPulados.map((d) => (
              <li key={d} className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 bg-amber-600 rounded-full" />
                {formatarData(d)}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-gray-500 mb-4">
          Caso prossiga, esses dias permanecerão sem registro. Você pode abri-los depois pelo calendário.
        </p>

        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirmar}
            className="flex-1 px-4 py-2.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 transition-colors"
          >
            OK, abrir mesmo assim
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// CARD DE ABRIR LIQUIDAÇÃO RETROATIVA (dia passado)
// =====================================================

function CardAbrirRetroativo({
  data, saldoConta, onAbrir, loading,
}: {
  data: Date;
  saldoConta: number;
  onAbrir: () => void;
  loading: boolean;
}) {
  const dataFormatada = data.toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });
  const dataCurta = data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <div className="bg-white rounded-xl border border-amber-200 p-8 max-w-md w-full text-center">
        <div className="w-16 h-16 bg-gradient-to-br from-amber-500 to-amber-600 rounded-full flex items-center justify-center mx-auto mb-6">
          <Play className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-1">Abrir Liquidação Retroativa</h2>
        <p className="text-base font-semibold text-amber-700 capitalize mb-2">{dataFormatada}</p>
        <p className="text-gray-500 text-sm mb-4">
          Este dia ainda não foi trabalhado e é um dia útil. Você pode abri-lo agora.
        </p>
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-6 text-xs text-amber-800">
          <AlertTriangle className="w-4 h-4 inline mr-1" />
          Abertura retroativa. Use com cuidado.
        </div>
        <div className="bg-gray-50 rounded-lg p-4 mb-6">
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-500">Saldo disponível:</span>
            <span className="font-semibold text-green-600">{formatarMoeda(saldoConta)}</span>
          </div>
        </div>
        <button
          onClick={onAbrir}
          disabled={loading}
          className="w-full px-6 py-3 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-lg font-semibold hover:from-amber-600 hover:to-amber-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Play className="w-5 h-5" />Abrir Liquidação ({dataCurta})</>}
        </button>
      </div>
    </div>
  );
}

// =====================================================
// CARD DE DIA NÃO TRABALHÁVEL
// =====================================================

type MotivoBloqueio =
  | { tipo: 'DOMINGO' }
  | { tipo: 'FERIADO'; descricao: string }
  | { tipo: 'FUTURO' }
  | { tipo: 'MUITO_ANTIGO' }
  | { tipo: 'OUTRA_ABERTA'; dataLiquidacaoAtiva: string };

function CardDiaNaoTrabalhavel({ data, motivo }: { data: Date; motivo: MotivoBloqueio }) {
  const dataFormatada = data.toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });

  let titulo = 'Dia não trabalhável';
  let mensagem = '';
  let icone = <CalendarDays className="w-8 h-8 text-gray-400" />;
  let corFundo = 'bg-gray-100';

  switch (motivo.tipo) {
    case 'DOMINGO':
      titulo = 'Domingo';
      mensagem = 'Esta rota não trabalha aos domingos. Não é possível abrir liquidação neste dia.';
      break;
    case 'FERIADO':
      titulo = 'Feriado';
      mensagem = `Este dia está marcado como feriado: "${motivo.descricao}". Não é possível abrir liquidação.`;
      break;
    case 'FUTURO':
      titulo = 'Data futura';
      mensagem = 'Não é possível abrir liquidação para uma data no futuro. Aguarde até o dia chegar.';
      corFundo = 'bg-blue-100';
      icone = <CalendarDays className="w-8 h-8 text-blue-400" />;
      break;
    case 'MUITO_ANTIGO':
      titulo = 'Data muito antiga';
      mensagem = 'Não é possível abrir liquidação para mais de 30 dias atrás.';
      break;
    case 'OUTRA_ABERTA': {
      const dataAtivaFmt = new Date(motivo.dataLiquidacaoAtiva + 'T12:00:00').toLocaleDateString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
      });
      titulo = 'Liquidação já aberta';
      mensagem = `Existe uma liquidação aberta para o dia ${dataAtivaFmt}. Para abrir um novo dia, é necessário fechar a liquidação atual primeiro.`;
      corFundo = 'bg-amber-100';
      icone = <AlertTriangle className="w-8 h-8 text-amber-500" />;
      break;
    }
  }

  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <div className="bg-white rounded-xl border border-gray-200 p-8 max-w-md w-full text-center">
        <div className={`w-16 h-16 ${corFundo} rounded-full flex items-center justify-center mx-auto mb-6`}>
          {icone}
        </div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">{titulo}</h2>
        <p className="text-base font-medium text-gray-600 capitalize mb-3">{dataFormatada}</p>
        <p className="text-sm text-gray-500">{mensagem}</p>
      </div>
    </div>
  );
}

// =====================================================
// PÁGINA PRINCIPAL
// =====================================================

type FiltroLista = 'TODOS' | 'PAGOS' | 'PARCIAIS' | 'NAO_PAGOS' | 'NOVOS' | 'RENOVADOS' | 'RENEGOCIADOS' | 'QUITADOS';

interface EventoCliente {
  // `PAGOU_PARCIAL` é tipo PRÓPRIO, não uma flag dentro de `PAGOU`. Era
  // `isParcial`, e o parcial precisa de chip e de contagem próprios — o
  // Julio pediu os dois em 12/10/2026 —, o que uma flag não dá.
  tipo: 'PAGOU' | 'PAGOU_PARCIAL' | 'NAO_PAGOU' | 'NOVO' | 'RENOVACAO' | 'RENEGOCIACAO' | 'QUITADO' | 'CANCELADO';
  parcelasPagas?: number;
  totalParcelas?: number;
  numeroParcelaPaga?: number;
  valorPago?: number;
  // Quanto a parcela seguiu devendo DEPOIS do pagamento daquele dia. Sai de
  // `pagamentos_parcelas.valor_saldo`, que é o retrato gravado no ato — e não
  // do saldo atual da parcela, que pagamento posterior já mudou.
  valorFalta?: number;
  valorEmprestimo?: number;
  numeroParcelasEmprestimo?: number;
  // Quantas parcelas a quitação baixou. É isto que explica o salto de número
  // do dia: na Barcelona 10/10 duas quitações baixaram 10 e 9 parcelas.
  parcelasQuitadasDia?: number;
}

// ============================================================
// CACHE DOS DADOS DA LIQUIDAÇÃO (escopo de módulo)
// ============================================================
// A página desmonta ao navegar para outro módulo e remonta na volta, o que
// refazia as ~13 queries do dia toda vez. Como o módulo continua carregado
// durante a navegação client-side, guardamos aqui o resultado por liquidação.
// Um dia fechado praticamente não muda; para o resto existe o botão Atualizar,
// e toda ação que altera o dia recarrega com { forcar: true }.
// Os números CONTADOS do dia, derivados dos pagamentos vivos em vez de lidos
// dos acumuladores de `liquidacoes_diarias`.
//
// Por que derivar, e não ler o campo: `clientes_pagos` fica em 0 nos dias de
// importação (Barcelona 18/07 tem 34.048,50 recebidos e 0 clientes pagos) e
// `pagamentos_nao_pagos` é cópia de `clientes_iniciais` em 626 das 721
// liquidações fechadas. Ver sql/2026-10-09_fechamento_cobranca_so_parcela.sql.
// São ~40 linhas por dia numa consulta que entra na onda que já existe.
//
// `operacao_id` é o que o vendedor fez numa chegada — 1 para 1 com o
// lançamento em `financeiro` — e está preenchido em 100% dos 19.698
// pagamentos do sistema, desde 2024. É ele que separa "recebimento" de
// "parcela", que era a distinção que a tela não fazia.
// ⚠ A TELA TEM QUATRO UNIVERSOS DE CLIENTE, e confundi-los foi o defeito que
// este bloco existe para fechar. Medido na Barcelona em 10/10/2026:
//
//   24  a lista que o vendedor percorre (`fn_clientes_da_liquidacao`) — tudo
//       que está em aberto, em 84 LINHAS, porque um cliente com três
//       empréstimos vem três vezes;
//   19  `clientes_iniciais`, congelado na abertura. O comentário de
//       `fn_abrir_liquidacao_diaria` é literal: "APENAS clientes com parcela
//       vencendo HOJE";
//   17  quem pagou — 10 deles ATRASADOS, que não estavam no plano do dia;
//   10  os que, na lista, têm parcela vencendo no próprio dia.
//
// A rosca fecha na LISTA, não no plano, porque é o único par que se sustenta
// em qualquer dia: o plano nunca foi guardado como CONJUNTO, só como
// contagem — recalcular a Barcelona 10/10 hoje dá 11 em vez de 19, porque 8
// daqueles empréstimos já não são ATIVO/VENCIDO. Para dia fechado, "era do
// plano e pagou" é irrecuperável.
//
// Por que derivar em vez de ler o campo: `clientes_pagos` fica em 0 nos dias
// de importação e `pagamentos_nao_pagos` é cópia de `clientes_iniciais` em
// 626 das 721 liquidações fechadas. Ver
// sql/2026-10-09_fechamento_cobranca_so_parcela.sql.
//
// `operacao_id` é o que o vendedor fez numa chegada — 1 para 1 com o
// lançamento em `financeiro` — e está preenchido em 100% dos 19.698
// pagamentos do sistema, desde 2024. É ele que separa "recebimento" de
// "parcela".
interface ResumoDia {
  // QUEM pagou, não quantos: a divisão em "do dia" e "vencidos" é feita na
  // renderização, por `ehDoDia`, que é a MESMA função do filtro DIA /
  // CARREGADOS da lista. Contar aqui exigiria repetir o critério dela — e
  // `idsDoDia` trata dois casos que uma comparação ingênua de data perde:
  // venda do próprio dia (`status_dia === 'NOVO'`) e linha sem vencimento.
  // Duas definições de "do dia" divergem, e o resumo passaria a contradizer a
  // lista que está logo abaixo dele na tela.
  pagantes: Set<string>;
  clientesQuitaram: number;

  // O DETALHE por cliente, que a lista de "Clientes do Dia" usa para
  // classificar o evento. Ela classificava pelo `status_dia` da RPC, e
  // `status_dia` NÃO consegue dizer "pagou em parte": o gatilho
  // `atualizar_saldo_parcela` grava `VENCIDO` em parcela paga pela metade
  // cujo vencimento passou, nunca `PARCIAL` (medido em 01/11/2026: 15
  // parcelas `PARCIAL` em 45.834, 0,03%). Por isso o parcial caía em
  // "Não pagou" — dinheiro recebido contado como não recebido.
  // É a mesma regra que o extrato passou a usar em 21/10/2026: a verdade do
  // dia está nos pagamentos vivos, não no status da parcela.
  porCliente: Map<string, {
    recebido: number;         // líquido do dia, já sem crédito usado
    parcelasTocadas: number;
    parcelasQuitadas: number; // destas, as que zeraram
    temQuitacao: boolean;     // houve operação de QUITACAO no dia
    // A parcela que seguiu devendo. Só a primeira: a linha da lista mostra
    // uma, e quem pagou parte de duas parcelas no mesmo dia é raro.
    parcial?: { numero: number; falta: number };
  }>;

  // o que o vendedor fez
  recebimentos: number;      // operações
  recebQuitacao: number;     // quantas foram quitação de empréstimo
  parcelasTocadas: number;   // parcelas distintas que receberam dinheiro
  parcelasQuitadas: number;  // destas, as que zeraram o saldo
  parcelasParciais: number;  // e as que seguiram devendo

  // o dinheiro, separado pelo VENCIMENTO da parcela que ele pagou.
  // "A meta é somente das parcelas que realmente vencem no dia" — decisão do
  // Mauricio em 20/10/2026. Só `recebidoDoDia` entra no percentual; vencidas
  // e futuras são dinheiro real, mas de outro dia.
  recebidoDoDia: number;
  recebidoVencidas: number;
  recebidoFuturas: number;
  creditoUsado: number;      // não é dinheiro novo: crédito que o cliente tinha
}

const RESUMO_DIA_VAZIO: ResumoDia = {
  pagantes: new Set<string>(),
  porCliente: new Map(),
  clientesQuitaram: 0, recebimentos: 0, recebQuitacao: 0, parcelasTocadas: 0,
  parcelasQuitadas: 0, parcelasParciais: 0, recebidoDoDia: 0,
  recebidoVencidas: 0, recebidoFuturas: 0, creditoUsado: 0,
};

interface DadosLiquidacaoCache {
  clientesDia: ClienteDoDia[];
  estatisticas: EstatisticasClientesDia | null;
  emprestimos: { total: number; quantidade: number; novos: number; renovacoes: number; juros: number };
  receitasDia: { total: number; qtd: number; itens: any[] };
  ajustesDia: { total: number; qtd: number; itens: any[] };
  cobrancasDia: { total: number; qtd: number; itens: any[] };
  resumoDia: ResumoDia;
  ordemRotaMap: Map<string, number>;
  qtdNotasLiquidacao: number;
  emprestimosDoDia: any[];
  fotosClientes: Map<string, string>;
  notasClientes: Map<string, { liquidacao: number; outras: boolean }>;
}

const cacheDadosLiquidacao = new Map<string, DadosLiquidacaoCache>();

export default function LiquidacaoDiariaPage() {
  const { profile, localizacao } = useUser();
  const userId = profile?.user_id;
  const rotaIdContexto = localizacao?.rota_id;
  // Rota sem crédito à vista: a linha "pagos com crédito" do resumo some.
  const mostrarCredito = useTrabalhaCredito({ rotaId: rotaIdContexto });
  const empresaId = localizacao?.empresa_id;

  const [vendedor, setVendedor] = useState<VendedorLiquidacao | null>(null);
  const [rota, setRota] = useState<RotaLiquidacao | null>(null);
  const [empresaNome, setEmpresaNome] = useState<string>('');
  const [liquidacao, setLiquidacao] = useState<LiquidacaoDiaria | null>(null);
  const [liquidacaoAtiva, setLiquidacaoAtiva] = useState<LiquidacaoDiaria | null>(null);

  // Espelho em ref: `carregarDados` precisa saber se já há algo na tela para
  // decidir se mostra o "carregando", mas colocar `liquidacao` nas dependências
  // do useCallback criaria um laço (ele próprio chama setLiquidacao).
  const liquidacaoRef = useRef<LiquidacaoDiaria | null>(null);
  liquidacaoRef.current = liquidacao;
  const [saldoConta, setSaldoConta] = useState(0);
  const [clientesDia, setClientesDia] = useState<ClienteDoDia[]>([]);
  const [estatisticas, setEstatisticas] = useState<EstatisticasClientesDia | null>(null);
  const [semRotaSelecionada, setSemRotaSelecionada] = useState(false);

  const [emprestimos, setEmprestimos] = useState({ total: 0, quantidade: 0, novos: 0, renovacoes: 0, juros: 0 });
  const [metaDia, setMetaDia] = useState(0);

  // `liquidacao_id` é o que separa as duas metades desta lista: os empréstimos
  // CRIADOS nesta liquidação (novo, renovação, renegociação) e os que só estão
  // aqui porque o cliente quitou algo — estes últimos são buscados por status
  // ATUAL e podem ter nascido meses antes.
  const [emprestimosDoDia, setEmprestimosDoDia] = useState<Array<{
    id: string; cliente_id: string; valor_principal: number; numero_parcelas: number; tipo_emprestimo: string; status: string; liquidacao_id?: string | null; clientes?: { nome: string };
  }>>([]);

  const [dataSelecionada, setDataSelecionada] = useState<Date>(new Date());
  const [liquidacoesMes, setLiquidacoesMes] = useState<LiquidacaoDiaria[]>([]);
  const [mostrarCalendario, setMostrarCalendario] = useState(false);
  const [visualizandoOutroDia, setVisualizandoOutroDia] = useState(false);
  const [previsaoDia, setPrevisaoDia] = useState<any>(null);

  const [loading, setLoading] = useState(true);
  const [loadingCalendario, setLoadingCalendario] = useState(false);
  const [loadingAcao, setLoadingAcao] = useState(false);
  const [modalAbrir, setModalAbrir] = useState(false);
  const [modalFechar, setModalFechar] = useState(false);
  const [modalPendencias, setModalPendencias] = useState(false);
  const [pendenciasEncerramento, setPendenciasEncerramento] = useState<any[]>([]);
  const [observacoesFechamento, setObservacoesFechamento] = useState<string>('');
  const [modalExtrato, setModalExtrato] = useState(false);
  const [modalReabrir, setModalReabrir] = useState(false);

  const [clienteSelecionado, setClienteSelecionado] = useState<ClienteComTotais | null>(null);
  const [modalClienteAberto, setModalClienteAberto] = useState(false);

  const [filtroLista, setFiltroLista] = useState<FiltroLista>('TODOS');
  // 'DIA' = só quem tem parcela vencendo na data da liquidação (mesma base de
  // `clientes_iniciais`). 'CARREGADOS' inclui os atrasados de dias anteriores,
  // que também vão para a rota. Começa em CARREGADOS para não mudar o que o
  // usuário já via nesta tela.
  const [escopoLista, setEscopoLista] = useState<'DIA' | 'CARREGADOS'>('CARREGADOS');
  const [buscaCliente, setBuscaCliente] = useState('');
  // Ordenação da lista: 'ROTA' (ordem_rota_cliente) ou 'ALFABETICA'
  const [ordenacao, setOrdenacao] = useState<'ROTA' | 'ALFABETICA'>('ROTA');
  const [ordemRotaMap, setOrdemRotaMap] = useState<Map<string, number>>(new Map());

  // Contagem de notas
  const [qtdNotasLiquidacao, setQtdNotasLiquidacao] = useState(0);
  const [notasClientes, setNotasClientes] = useState<Map<string, { liquidacao: number; outras: boolean }>>(new Map());
  const [fotosClientes, setFotosClientes] = useState<Map<string, string>>(new Map());
  const [modalNotasCliente, setModalNotasCliente] = useState<{ aberto: boolean; clienteId: string; clienteNome: string }>({
    aberto: false, clienteId: '', clienteNome: '',
  });
  const [modalNotasLiquidacao, setModalNotasLiquidacao] = useState(false);

  const [modalEmprestimos, setModalEmprestimos] = useState(false);
  const [modalDespesas, setModalDespesas] = useState(false);
  const [modalMicroseguros, setModalMicroseguros] = useState(false);
  const [modalReceitas, setModalReceitas] = useState(false);
  const [receitasDia, setReceitasDia] = useState<{ total: number; qtd: number; itens: any[] }>({ total: 0, qtd: 0, itens: [] });
  const [modalAjustes, setModalAjustes] = useState(false);
  const [ajustesDia, setAjustesDia] = useState<{ total: number; qtd: number; itens: any[] }>({ total: 0, qtd: 0, itens: [] });
  const [modalCobrancas, setModalCobrancas] = useState(false);
  // Busca por cliente dentro de "Cobranças do Dia" (Julio, 14/11/2026): é por
  // essa lista que se acha o pagamento a estornar. Zera ao abrir o modal.
  const [buscaCobrancas, setBuscaCobrancas] = useState('');
  const [estornandoId, setEstornandoId] = useState<string | null>(null);
  const [resetandoId, setResetandoId] = useState<string | null>(null);
  const [cobrancasDia, setCobrancasDia] = useState<{ total: number; qtd: number; itens: any[] }>({ total: 0, qtd: 0, itens: [] });
  const [resumoDia, setResumoDia] = useState<ResumoDia>(RESUMO_DIA_VAZIO);

  // Info pra abertura de nova liquidação (data prevista + dias pulados)
  const [proximaInfo, setProximaInfo] = useState<{
    dataProxima: Date | null;
    diasPulados: string[];
  }>({ dataProxima: null, diasPulados: [] });
  const [modalDiasPulados, setModalDiasPulados] = useState(false);
  // Pedidos de abertura pendentes para OUTRO dia, detectados na hora de abrir.
  const [solicConflito, setSolicConflito] = useState<any[]>([]);
  const [modalSolicConflito, setModalSolicConflito] = useState(false);
  const [caixaInicialPendente, setCaixaInicialPendente] = useState<number | null>(null);
  // Data alvo p/ abrir (pode ser hoje ou retroativo)
  const [dataAlvoAbertura, setDataAlvoAbertura] = useState<Date | null>(null);
  // Estado de "dia trabalhável" pro card retroativo
  // null = ainda checando ou trabalhável; objeto = motivo de bloqueio
  const [motivoBloqueio, setMotivoBloqueio] = useState<MotivoBloqueio | null>(null);
  const [diaTrabalhavel, setDiaTrabalhavel] = useState<boolean | null>(null);

  // Última data fechada da rota (pra validar se pode reabrir)
  const [ultimaDataFechada, setUltimaDataFechada] = useState<string | null>(null);
  // Data de um dia ABERTO/REABERTO posterior à última fechada, se houver.
  // Quem reabre a última fechada com este dia existindo precisa saber que
  // só o Resetar cliente reencadeia; o resto deixa diferença de caixa lá.
  const [diaPosteriorAberto, setDiaPosteriorAberto] = useState<string | null>(null);

  const podeReabrir = profile?.tipo_usuario === 'SUPER_ADMIN' || profile?.tipo_usuario === 'ADMIN';
  const isLiquidacaoReaberta = liquidacao?.status === 'REABERTO';
  // Estorno de quitação (27/11/2026): dia ABERTO ou REABERTO, só SUPER_ADMIN e
  // ADMIN veem o botão; `fn_pode_estornar_quitacao` decide de verdade no banco.
  const diaAbertoOuReaberto = liquidacao?.status === 'ABERTO' || liquidacao?.status === 'REABERTO';
  const podeEstornarQuitacao = profile?.tipo_usuario === 'SUPER_ADMIN' || profile?.tipo_usuario === 'ADMIN';

  // Joga um payload (recém-buscado ou vindo do cache) nos states da tela
  const aplicarDadosLiquidacao = useCallback((d: DadosLiquidacaoCache) => {
    setClientesDia(d.clientesDia);
    setEstatisticas(d.estatisticas);
    setEmprestimos(d.emprestimos);
    setReceitasDia(d.receitasDia);
    setAjustesDia(d.ajustesDia);
    setCobrancasDia(d.cobrancasDia);
    setResumoDia(d.resumoDia);
    setOrdemRotaMap(d.ordemRotaMap);
    setQtdNotasLiquidacao(d.qtdNotasLiquidacao);
    setEmprestimosDoDia(d.emprestimosDoDia as any);
    setFotosClientes(d.fotosClientes);
    setNotasClientes(d.notasClientes);
    setBuscaCliente('');
    setFiltroLista('TODOS');
  }, []);

  const carregarDadosLiquidacao = useCallback(async (
    liq: LiquidacaoDiaria,
    rotaId: string,
    opts?: { forcar?: boolean }
  ) => {
    // Cache hit: reaplica o que já foi carregado, sem nenhuma query
    if (!opts?.forcar && liq.id) {
      const emCache = cacheDadosLiquidacao.get(liq.id);
      if (emCache) {
        aplicarDadosLiquidacao(emCache);
        return;
      }
    }

    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();

      // ── ONDA 1: tudo que NÃO depende de outra query roda em paralelo ──
      const [
        clientes,
        emps,
        empsNovosRes,
        receitasRes,
        ajustesRes,
        cobrancasRes,
        ordemRes,
        countNotasRes,
        pagamentosRes,
      ] = await Promise.all([
        liq.id
          ? liquidacaoService.buscarClientesDaLiquidacao(liq.id)
          : liquidacaoService.buscarClientesDoDia(rotaId, diaOperacional(liq)),
        liquidacaoService.buscarEmprestimosDoDia(liq.id),
        supabase
          .from('emprestimos')
          .select('id, cliente_id, valor_principal, numero_parcelas, tipo_emprestimo, status, liquidacao_id, clientes!inner(nome)')
          .eq('liquidacao_id', liq.id),
        supabase
          .from('financeiro')
          .select('id, categoria, descricao, valor, forma_pagamento, data_lancamento, created_at')
          .eq('liquidacao_id', liq.id).eq('tipo', 'RECEBER').eq('status', 'PAGO')
          .neq('categoria', 'COBRANCA_PARCELAS').order('created_at', { ascending: false }),
        supabase
          .from('financeiro')
          .select('id, categoria, descricao, valor, forma_pagamento, observacoes, created_at')
          .eq('liquidacao_id', liq.id).eq('tipo', 'AJUSTE').eq('status', 'PAGO')
          .neq('categoria', 'AJUSTE_ABERTURA').order('created_at', { ascending: false }),
        supabase
          .from('financeiro')
          .select('id, categoria, descricao, valor, forma_pagamento, cliente_nome, data_lancamento, created_at, ref_parcela_id, ref_emprestimo_id')
          .eq('liquidacao_id', liq.id).eq('tipo', 'RECEBER').eq('status', 'PAGO')
          .eq('categoria', 'COBRANCA_PARCELAS').order('created_at', { ascending: false }),
        supabase.from('ordem_rota_cliente').select('cliente_id, ordem').eq('rota_id', rotaId),
        supabase.from('notas').select('id', { count: 'exact', head: true })
          .eq('liquidacao_id', liq.id).eq('status', 'ATIVA'),
        // Os pagamentos vivos do dia, só as colunas que as contagens da Meta
        // do Dia precisam. Sem `liq.id` (dia consultado por data, sem
        // liquidação) não há o que contar, e `eq('liquidacao_id', null)` não é
        // consulta válida — por isso o atalho em vez de deixar o postgrest ir.
        liq.id
          ? supabase
              .from('pagamentos_parcelas')
              // `data_vencimento` vem da parcela porque é ele que decide se o
              // dinheiro é DO DIA, de atrasada ou de futura — e a meta é só do
              // dia. O FK é nomeado explicitamente, como em
              // ModalExtratoLiquidacao, para o postgrest não ter de adivinhar.
              // `valor_saldo` e `numero_parcela` são da LINHA DE PAGAMENTO, não
              // da parcela: são o retrato do ato, e é só isso que permite dizer
              // "faltou X" num dia já fechado. A parcela em si já mudou — a do
              // Francisco Joilson hoje marca 300,00 pagos numa parcela de
              // 150,00, porque ele pagou mais depois de 10/10.
              .select(`
                cliente_id, parcela_id, operacao_id, tipo_operacao,
                status_parcela_atual, valor_pago_atual, valor_credito_usado,
                valor_saldo, numero_parcela,
                emprestimo_parcelas!pagamentos_parcelas_parcela_id_fkey(data_vencimento)
              `)
              .eq('liquidacao_id', liq.id)
              .eq('estornado', false)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const estatisticasCalc = liquidacaoService.calcularEstatisticasClientesDia(clientes);
      setClientesDia(clientes);
      setEstatisticas(estatisticasCalc);
      setEmprestimos(emps);

      const empsNovos = empsNovosRes.data;

      // Receitas
      const receitasItens = receitasRes.data || [];
      const receitasDiaCalc = {
        total: receitasItens.reduce((s: number, r: any) => s + Number(r.valor || 0), 0),
        qtd: receitasItens.length, itens: receitasItens,
      };
      setReceitasDia(receitasDiaCalc);

      // Ajustes
      const ajustesItens = ajustesRes.data || [];
      const ajustesDiaCalc = {
        total: ajustesItens.reduce((s: number, r: any) => s + Number(r.valor || 0), 0),
        qtd: ajustesItens.length, itens: ajustesItens,
      };
      setAjustesDia(ajustesDiaCalc);

      // Cobranças — enriquecer com número da parcela e total de parcelas do empréstimo
      const cobrancasItens = cobrancasRes.data || [];
      const parcelaIdsCob = Array.from(new Set(cobrancasItens.map((c: any) => c.ref_parcela_id).filter(Boolean)));
      const empIdsCob = Array.from(new Set(cobrancasItens.map((c: any) => c.ref_emprestimo_id).filter(Boolean)));
      let mapaParcela: Record<string, number> = {};
      let mapaTotalParc: Record<string, number> = {};
      if (parcelaIdsCob.length > 0) {
        const { data: parcRows } = await supabase
          .from('emprestimo_parcelas')
          .select('id, numero_parcela, emprestimo_id')
          .in('id', parcelaIdsCob);
        (parcRows || []).forEach((p: any) => { mapaParcela[p.id] = p.numero_parcela; });
      }
      if (empIdsCob.length > 0) {
        const { data: empRows } = await supabase
          .from('emprestimos')
          .select('id, numero_parcelas')
          .in('id', empIdsCob);
        (empRows || []).forEach((e: any) => { mapaTotalParc[e.id] = e.numero_parcelas; });
      }
      const cobrancasEnriquecidas = cobrancasItens.map((c: any) => ({
        ...c,
        numero_parcela: c.ref_parcela_id ? (mapaParcela[c.ref_parcela_id] ?? null) : null,
        total_parcelas: c.ref_emprestimo_id ? (mapaTotalParc[c.ref_emprestimo_id] ?? null) : null,
      }));
      const cobrancasDiaCalc = {
        total: cobrancasEnriquecidas.reduce((s: number, r: any) => s + Number(r.valor || 0), 0),
        qtd: cobrancasEnriquecidas.length, itens: cobrancasEnriquecidas,
      };
      setCobrancasDia(cobrancasDiaCalc);

      // ── Resumo contado do dia ──
      // Tudo em Set porque a mesma parcela pode receber dinheiro duas vezes no
      // dia (duas chegadas do vendedor) — contar linhas daria 2 parcelas onde
      // há 1.
      const diaRef = diaOperacional(liq);
      const pagsDoDia = ((pagamentosRes as any)?.data || []) as any[];
      const ops = new Set<string>();
      const opsQuit = new Set<string>();
      const parcTocadas = new Set<string>();
      const parcQuitadas = new Set<string>();
      const cliPagaram = new Set<string>();
      const cliQuitaram = new Set<string>();
      const detPorCliente = new Map<string, ResumoDia['porCliente'] extends Map<string, infer V> ? V : never>();
      let creditoUsadoDia = 0;
      let recebidoDoDia = 0;
      let recebidoVencidas = 0;
      let recebidoFuturas = 0;

      pagsDoDia.forEach((p) => {
        if (p.operacao_id) ops.add(p.operacao_id);
        if (p.parcela_id) parcTocadas.add(p.parcela_id);
        if (p.cliente_id) cliPagaram.add(p.cliente_id);
        // `status_parcela_atual` é o retrato gravado NO ATO do pagamento, e não
        // o status da tabela — que o trigger escreve comparando com
        // CURRENT_DATE e por isso não serve (ver "A liquidação é a régua do
        // tempo" no CLAUDE.md).
        if (p.status_parcela_atual === 'PAGO' && p.parcela_id) parcQuitadas.add(p.parcela_id);
        if (p.tipo_operacao === 'QUITACAO') {
          if (p.operacao_id) opsQuit.add(p.operacao_id);
          if (p.cliente_id) cliQuitaram.add(p.cliente_id);
        }
        creditoUsadoDia += Number(p.valor_credito_usado || 0);

        // Detalhe por cliente, para a lista classificar pelo DINHEIRO.
        if (p.cliente_id) {
          const d = detPorCliente.get(p.cliente_id) || {
            recebido: 0, parcelasTocadas: 0, parcelasQuitadas: 0, temQuitacao: false,
          };
          d.recebido += Number(p.valor_pago_atual || 0) - Number(p.valor_credito_usado || 0);
          d.parcelasTocadas += 1;
          if (p.status_parcela_atual === 'PAGO') d.parcelasQuitadas += 1;
          else if (!d.parcial) {
            // Ficou devendo. `valor_saldo` da linha é o que sobrou NO ATO.
            d.parcial = { numero: Number(p.numero_parcela || 0), falta: Number(p.valor_saldo || 0) };
          }
          if (p.tipo_operacao === 'QUITACAO') d.temQuitacao = true;
          detPorCliente.set(p.cliente_id, d);
        }

        // Crédito usado sai do líquido: não é dinheiro novo, é crédito que o
        // cliente já tinha sendo consumido. É a mesma fórmula de
        // `valor_recebido_dia` (CLAUDE.md), para os dois concordarem.
        const liquido = Number(p.valor_pago_atual || 0) - Number(p.valor_credito_usado || 0);
        // O embed de um-para-um do postgrest vem como OBJETO (é como
        // ModalExtratoLiquidacao já lê `p.clientes?.nome` na mesma tabela), mas
        // a guarda de array fica porque a falha aqui seria MUDA: sem
        // vencimento, todo o dinheiro escapa das três gavetas e a meta mostra
        // 0% sem nenhum erro no console.
        const parc = Array.isArray(p.emprestimo_parcelas) ? p.emprestimo_parcelas[0] : p.emprestimo_parcelas;
        const venc = String(parc?.data_vencimento || '').substring(0, 10);
        // Comparação de 'YYYY-MM-DD' como texto: a ordem lexicográfica é a
        // cronológica, e não há fuso para deslocar nada.
        if (!venc) {
          // parcela sem vencimento não entra em nenhum dos três
        } else if (venc === diaRef) {
          recebidoDoDia += liquido;
        } else if (venc < diaRef) {
          recebidoVencidas += liquido;
        } else {
          recebidoFuturas += liquido;
        }
      });

      const resumoDiaCalc: ResumoDia = {
        pagantes: cliPagaram,
        porCliente: detPorCliente,
        clientesQuitaram: cliQuitaram.size,
        recebimentos: ops.size,
        recebQuitacao: opsQuit.size,
        parcelasTocadas: parcTocadas.size,
        parcelasQuitadas: parcQuitadas.size,
        parcelasParciais: parcTocadas.size - parcQuitadas.size,
        recebidoDoDia,
        recebidoVencidas,
        recebidoFuturas,
        creditoUsado: creditoUsadoDia,
      };
      setResumoDia(resumoDiaCalc);

      // Ordem dos clientes na rota
      const novoOrdemMap = new Map<string, number>();
      (ordemRes.data || []).forEach((o: any) => {
        if (o.cliente_id != null) novoOrdemMap.set(o.cliente_id, Number(o.ordem ?? 0));
      });
      setOrdemRotaMap(novoOrdemMap);

      // Contagem de notas
      setQtdNotasLiquidacao(countNotasRes.count || 0);

      // ── ONDA 2: queries que dependem dos resultados da onda 1 ──
      //
      // Aqui havia uma terceira consulta, e ela SAIU em 01/11/2026 junto com a
      // `fn_clientes_parcela_status_liquidacao` que a alimentava. Ela buscava
      // os empréstimos `QUITADO` dos clientes do dia para rotular a quitação —
      // mas por status ATUAL do empréstimo, porque a função decidia com
      // `WHEN e.status = 'QUITADO'`. Resultado: todo cliente cujo empréstimo
      // esteja quitado HOJE era rotulado "Quitou empréstimo" numa liquidação
      // de semanas atrás, e saía de "Pagos".
      //
      // Medido em 25 liquidações de outubro: a 9.1 Yorge em 21/10 marcava 10
      // clientes assim com ZERO quitações no dia; a 13.1 Alpha em 19/10, 9 com
      // zero; a Barcelona em 10/10, 11 contra 2 reais.
      //
      // Agora a quitação sai de `temQuitacao` — a operação `QUITACAO` dos
      // pagamentos daquele dia, que a página já carregava. As duas consultas
      // não tinham mais trabalho: medido nas mesmas 25 liquidações, os
      // empréstimos que elas traziam acrescentavam **0 clientes** à lista em
      // todas, porque quem pagou já vem pelo braço B de
      // `fn_clientes_da_liquidacao`.
      const clienteIds = [...new Set(clientes.map(c => c.cliente_id))];

      const [fotosRes, notasLiqRes, notasOutrasRes] = await Promise.all([
        clienteIds.length > 0
          ? supabase.from('clientes').select('id, foto_url').in('id', clienteIds)
          : Promise.resolve({ data: [] as any[] }),
        clienteIds.length > 0
          ? supabase.from('notas').select('cliente_id').eq('liquidacao_id', liq.id).eq('status', 'ATIVA').in('cliente_id', clienteIds)
          : Promise.resolve({ data: [] as any[] }),
        clienteIds.length > 0
          ? supabase.from('notas').select('cliente_id').neq('liquidacao_id', liq.id).eq('status', 'ATIVA').in('cliente_id', clienteIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      // Só os empréstimos CRIADOS nesta liquidação. Os quitados saíram daqui
      // junto com a consulta deles — ver o comentário na onda 2.
      const empsTodos = [...(empsNovos || [])];
      setEmprestimosDoDia(empsTodos as any);

      // Fotos
      const mapaFotos = new Map<string, string>();
      (fotosRes.data || []).forEach((f: any) => { if (f.foto_url) mapaFotos.set(f.id, f.foto_url); });
      setFotosClientes(mapaFotos);

      // Notas por cliente
      const mapaNotas = new Map<string, { liquidacao: number; outras: boolean }>();
      (notasLiqRes.data || []).forEach((n: any) => {
        const atual = mapaNotas.get(n.cliente_id) || { liquidacao: 0, outras: false };
        mapaNotas.set(n.cliente_id, { ...atual, liquidacao: atual.liquidacao + 1 });
      });
      (notasOutrasRes.data || []).forEach((n: any) => {
        const atual = mapaNotas.get(n.cliente_id) || { liquidacao: 0, outras: false };
        mapaNotas.set(n.cliente_id, { ...atual, outras: true });
      });
      setNotasClientes(mapaNotas);

      setBuscaCliente('');
      setFiltroLista('TODOS');

      // Guardar para a próxima visita à tela sem refazer as queries
      if (liq.id) {
        cacheDadosLiquidacao.set(liq.id, {
          clientesDia: clientes,
          estatisticas: estatisticasCalc,
          emprestimos: emps,
          receitasDia: receitasDiaCalc,
          ajustesDia: ajustesDiaCalc,
          cobrancasDia: cobrancasDiaCalc,
          resumoDia: resumoDiaCalc,
          ordemRotaMap: novoOrdemMap,
          qtdNotasLiquidacao: countNotasRes.count || 0,
          emprestimosDoDia: empsTodos,
          fotosClientes: mapaFotos,
          notasClientes: mapaNotas,
        });
      }
    } catch (error) {
      console.error('Erro ao carregar dados da liquidação:', error);
    }
  }, [aplicarDadosLiquidacao]);

  // Estornar uma cobrança (parcela paga) — versão WEB (permite liquidação fechada)
  // ESTORNO DE QUITAÇÃO (27/11/2026). A linha de quitação em Cobranças do Dia
  // é UM lançamento sem `ref_parcela_id`; o estorno por parcela a recusa de
  // propósito. `fn_estornar_quitacao` desfaz a OPERAÇÃO inteira: anula o
  // lançamento uma vez, reabre as parcelas, devolve o crédito, volta o
  // empréstimo a ativo e reencadeia os dias seguintes. Bloqueia, nomeando, se
  // o cliente já tem empréstimo posterior na rota. A operação sai dos
  // pagamentos que apontam para este lançamento.
  const handleEstornarQuitacao = useCallback(async (c: any) => {
    const supabase = (await import('@/lib/supabase/client')).createClient();
    const desc = c.cliente_nome || c.descricao || 'quitação';
    let operacaoId: string | null = null;
    try {
      const { data: pgs, error } = await supabase
        .from('pagamentos_parcelas')
        .select('operacao_id')
        .eq('financeiro_id', c.id)
        .eq('estornado', false)
        .limit(1);
      if (error) throw error;
      operacaoId = pgs?.[0]?.operacao_id ?? null;
    } catch (e: any) {
      alert('Não foi possível identificar a quitação deste lançamento. ' + (e?.message || ''));
      return;
    }
    if (!operacaoId) {
      alert('Este lançamento não tem pagamento ativo ligado a ele (já foi estornado?).');
      return;
    }
    if (!confirm(
      `Estornar a quitação de ${desc} (${formatarMoeda(Number(c.valor || 0))})?\n\n` +
      `As parcelas voltam a aberto, o empréstimo volta a ativo, o lançamento é anulado e o dinheiro sai do caixa deste dia. ` +
      `Os dias seguintes são reencadeados.\n\nA execução fica registrada com seu usuário.`
    )) return;
    const motivo = prompt('Motivo do estorno (obrigatório):');
    if (motivo === null) return;
    if (!motivo.trim()) { alert('O motivo é obrigatório para estornar.'); return; }

    setEstornandoId(c.id);
    try {
      const { data, error } = await supabase.rpc('fn_estornar_quitacao', {
        p_operacao_id: operacaoId,
        p_motivo: motivo.trim(),
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (!res || res.sucesso === false) {
        alert(res?.mensagem || 'Não foi possível estornar a quitação.');
        return;
      }
      alert(res.mensagem || 'Quitação estornada.');
      if (liquidacao && rota) {
        await carregarDadosLiquidacao(liquidacao, rota.id, { forcar: true });
      }
    } catch (e: any) {
      console.error('Erro ao estornar quitação:', e);
      alert(e?.message || 'Erro ao estornar a quitação. Tente novamente.');
    } finally {
      setEstornandoId(null);
    }
  }, [liquidacao, rota, carregarDadosLiquidacao]);

  const handleEstornarCobranca = useCallback(async (c: any) => {
    if (!c?.ref_parcela_id) {
      alert('Esta cobrança não está vinculada a uma parcela e não pode ser estornada por aqui.');
      return;
    }
    const nome = c.cliente_nome || c.descricao || 'esta cobrança';
    const desc = c.numero_parcela
      ? `${nome} — parcela ${c.numero_parcela}${c.total_parcelas ? `/${c.total_parcelas}` : ''}`
      : nome;

    const supabase = (await import('@/lib/supabase/client')).createClient();

    // A linha que o admin clicou É UMA OPERAÇÃO: ela vem de `financeiro`, e
    // `pagamentos_parcelas.financeiro_id` aponta para ela. Sem mandar a
    // operação, a função estorna TODOS os pagamentos vivos da parcela — e a
    // parcela pode ter pagamento de outro dia. Era o mecanismo do desastre
    // de 02/10/2026, e em 14/11 eram 270 parcelas alcançáveis por aqui,
    // 839.325,05 de colateral. Ver sql/2026-11-14_estorno_mira_a_operacao.sql
    let operacaoId: string | null = null;
    let vivos = 0;
    let sobram = 0;
    let valorSobra = 0;
    try {
      const { data: pgs } = await supabase
        .from('pagamentos_parcelas')
        .select('operacao_id, financeiro_id, valor_pago_atual')
        .eq('parcela_id', c.ref_parcela_id)
        .eq('estornado', false);
      const lista = pgs || [];
      vivos = lista.length;
      operacaoId = (lista.find((p: any) => p.financeiro_id === c.id)?.operacao_id) ?? null;
      if (operacaoId) {
        const resto = lista.filter((p: any) => p.operacao_id !== operacaoId);
        sobram = resto.length;
        valorSobra = resto.reduce((s: number, p: any) => s + Number(p.valor_pago_atual || 0), 0);
      }
    } catch {
      // Falhou a consulta: segue no caminho antigo (parcela inteira). É
      // degradação, não regressão — mas o aviso abaixo deixa de aparecer.
    }

    // Quem decide apertar lê ESTA tela, então ela diz o que vai acontecer
    // com o que NÃO foi clicado.
    const aviso = operacaoId
      ? (sobram > 0
          ? `\n\nSerá desfeito SÓ este recebimento. Ficam ${sobram} pagamento(s) nesta parcela, somando ${formatarMoeda(valorSobra)}.`
          : '')
      : (vivos > 1
          ? `\n\n⚠ Não foi possível identificar o recebimento desta linha, então TODOS os ${vivos} pagamentos vivos desta parcela serão estornados — inclusive de outros dias.`
          : '');

    if (!confirm(`Estornar o pagamento de ${desc} (${formatarMoeda(Number(c.valor || 0))})?\n\nIsto reverterá o valor da conta e os indicadores da liquidação.${aviso}`)) {
      return;
    }
    const motivo = prompt('Motivo do estorno (obrigatório):');
    if (motivo === null) return; // cancelou
    if (!motivo.trim()) { alert('O motivo é obrigatório para estornar.'); return; }

    setEstornandoId(c.id);
    try {
      const { data, error } = await supabase.rpc('fn_estornar_pagamento_web', {
        p_parcela_id: c.ref_parcela_id,
        p_motivo: motivo.trim(),
        p_vendedor_id: vendedor?.id || null,
        p_user_id: userId || null,
        p_operacao_id: operacaoId,
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res && res.sucesso === false) {
        alert(res.mensagem || 'Não foi possível estornar o pagamento.');
        return;
      }
      // Recarrega os dados da liquidação para refletir o estorno
      if (liquidacao && rota) {
        await carregarDadosLiquidacao(liquidacao, rota.id, { forcar: true });
      }
    } catch (e: any) {
      console.error('Erro ao estornar cobrança:', e);
      alert(e?.message || 'Erro ao estornar o pagamento. Tente novamente.');
    } finally {
      setEstornandoId(null);
    }
  }, [vendedor, userId, liquidacao, rota, carregarDadosLiquidacao]);

  // "RESETAR CLIENTE" NO WEB, SÓ EM DIA REABERTO (16/11/2026)
  //
  // Quitação errada (6 parcelas, UM lançamento) não se desfaz pelo estorno por
  // parcela: a linha de quitação do extrato nem tem `ref_parcela_id`, e as
  // funções de estorno agora RECUSAM recebimento de várias parcelas. Quem
  // desfaz um recebimento inteiro é `fn_reset_cliente_liquidacao` — que só
  // existia no app, embora `authenticated` sempre tenha tido EXECUTE nela.
  // Faltava onde clicar. Mesma regra do app desde 27/10: "reabrir o dia
  // existe PARA corrigir", então o botão aparece apenas em REABERTO.
  //
  // O texto NÃO menciona backup nem "pode ser desfeito": dizer que há rede de
  // proteção muda o peso do clique (decisão de 09/11 no reset de rota).
  const handleResetarCliente = useCallback(async (cliente: any) => {
    if (!liquidacao || liquidacao.status !== 'REABERTO' || !rota) return;
    const dataStr = String((liquidacao as any).data_liquidacao || '').slice(0, 10);
    const [y, m, d] = dataStr.split('-');
    const diaFmt = d && m && y ? `${d}/${m}/${y}` : dataStr;
    const msg =
      `Resetar ${cliente.nome} no dia ${diaFmt}?\n\n` +
      `Isto desfaz TUDO o que este cliente fez neste dia — pagamentos, quitações, ` +
      `empréstimos criados e microseguros —, corrige o caixa deste dia e reencadeia os dias seguintes.\n\n` +
      `Não pode ser desfeito. A execução fica registrada com seu usuário.`;
    if (!confirm(msg)) return;

    setResetandoId(cliente.cliente_id);
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      const { data, error } = await supabase.rpc('fn_reset_cliente_liquidacao', {
        p_cliente_id: cliente.cliente_id,
        p_liquidacao_id: liquidacao.id,
        p_user_id: userId || null,
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (!res || res.sucesso === false) {
        alert(res?.mensagem || 'Não foi possível resetar o cliente.');
        return;
      }
      alert(res.mensagem || 'Reset concluído.');
      await carregarDadosLiquidacao(liquidacao, rota.id, { forcar: true });
    } catch (e: any) {
      console.error('Erro ao resetar cliente:', e);
      alert(e?.message || 'Erro ao resetar o cliente. Tente novamente.');
    } finally {
      setResetandoId(null);
    }
  }, [liquidacao, rota, userId, carregarDadosLiquidacao]);

  // `forcar` ignora o cache. Usado por toda ação que altera o dia e pelo botão
  // Atualizar; a montagem da tela chama sem forçar, aproveitando o cache.
  const carregarDados = useCallback(async (opts?: { forcar?: boolean }) => {
    if (!userId) return;
    // Só mostra o "carregando" quando ainda não há nada na tela. Se a página
    // já está montada com dados, uma reexecução (troca de aba, refresh de
    // token, efeito que redisparou) acontece em silêncio.
    if (!liquidacaoRef.current) setLoading(true);
    setSemRotaSelecionada(false);
    const tipoUsuario = profile?.tipo_usuario;
    try {
      let rotaId: string | null = null;
      let vendedorData: VendedorLiquidacao | null = null;
      let rotaData: RotaLiquidacao | null = null;

      if (tipoUsuario === 'VENDEDOR') {
        vendedorData = await liquidacaoService.buscarVendedorPorUserId(userId);
        if (vendedorData) {
          rotaData = await liquidacaoService.buscarRotaVendedor(vendedorData.id);
          rotaId = rotaData?.id || null;
        }
      }

      if (!rotaId && rotaIdContexto) {
        const temPermissao = validarPermissaoRota(tipoUsuario, rotaIdContexto, profile);
        if (!temPermissao) { setSemRotaSelecionada(true); setLoading(false); return; }
        rotaId = rotaIdContexto;
        rotaData = await liquidacaoService.buscarRotaPorId(rotaIdContexto, empresaId || undefined);
        if (rotaData) vendedorData = await liquidacaoService.buscarVendedorDaRota(rotaIdContexto);
      }

      if (!rotaId && profile?.ultima_rota_id) {
        const ultimaRotaId = profile.ultima_rota_id;
        const temPermissao = validarPermissaoRota(tipoUsuario, ultimaRotaId, profile);
        if (temPermissao) {
          rotaId = ultimaRotaId;
          rotaData = await liquidacaoService.buscarRotaPorId(ultimaRotaId, empresaId || undefined);
          if (rotaData) vendedorData = await liquidacaoService.buscarVendedorDaRota(ultimaRotaId);
        }
      }

      if (!rotaId || !rotaData) { setSemRotaSelecionada(true); setLoading(false); return; }

      // Só troca a referência se a rota/vendedor mudou de fato. Vários
      // useEffect desta tela dependem de `rota` e `vendedor`; reatribuir um
      // objeto novo com o mesmo conteúdo fazia todos redispararem à toa.
      setVendedor((atual) => (atual?.id === vendedorData?.id ? atual : vendedorData));
      setRota((atual) => (atual?.id === rotaData?.id ? atual : rotaData));

      const supabase = (await import('@/lib/supabase/client')).createClient();

      // Independentes entre si → paralelo (empresa, saldo, liquidação aberta, meta)
      const [empresaRes, contaData, liquidacaoData, meta] = await Promise.all([
        rotaData?.empresa_id
          ? supabase.from('empresas').select('nome').eq('id', rotaData.empresa_id).single()
          : Promise.resolve({ data: null } as any),
        liquidacaoService.buscarSaldoContaRota(rotaId),
        liquidacaoService.buscarLiquidacaoAberta(rotaId),
        liquidacaoService.buscarMetaRota(rotaId),
      ]);

      setEmpresaNome(empresaRes?.data?.nome || '');
      setSaldoConta(contaData?.saldo_atual || 0);
      setMetaDia(meta);

      // ⭐ CORREÇÃO: Se não há liquidação aberta, verificar se há fechada HOJE (no timezone da empresa)
      if (!liquidacaoData) {
        const { data: statusHoje, error: errStatus } = await supabase.rpc('fn_status_liquidacao_hoje', {
          p_rota_id: rotaId
        });
        
        if (!errStatus && statusHoje?.status === 'FECHADA_HOJE' && statusHoje?.liquidacao_id) {
          // Carregar a liquidação fechada de hoje para mostrar com botão "Reabrir"
          const liqFechadaHoje = await liquidacaoService.buscarLiquidacaoPorId(statusHoje.liquidacao_id);
          if (liqFechadaHoje) {
            setLiquidacao(liqFechadaHoje);
            setLiquidacaoAtiva(null); // Não há liquidação ativa (aberta)
            setVisualizandoOutroDia(false); // É hoje, não outro dia
            await carregarDadosLiquidacao(liqFechadaHoje, rotaId, opts);
            setDataSelecionada(diaOperacionalDate(liqFechadaHoje));
            setLoading(false);
            return; // Importante: sair aqui
          }
        }
      }
      
      setLiquidacao(liquidacaoData);
      setLiquidacaoAtiva(liquidacaoData);

      // O dia salvo tem PRECEDÊNCIA sobre a liquidação aberta. Se o usuário
      // estava vendo outro dia e saiu do módulo, ao voltar ele continua nesse
      // dia. Antes isto só valia quando não havia liquidação aberta — havendo,
      // a tela pulava de volta para a aberta e a seleção se perdia.
      // A chave é limpa ao voltar para a liquidação ativa (voltarParaLiquidacaoAtiva)
      // e ao selecionar o próprio dia ativo no calendário.
      let dataSalva: string | null = null;
      try { dataSalva = sessionStorage.getItem(`liq_ultima_data_${rotaId}`); } catch {}

      if (dataSalva) {
        const liqSalva = await liquidacaoService.buscarLiquidacaoPorData(rotaId, dataSalva);
        if (liqSalva) {
          setLiquidacao(liqSalva);
          setVisualizandoOutroDia(true);
          await carregarDadosLiquidacao(liqSalva, rotaId, opts);
          const [a, m, d] = dataSalva.split('-').map(Number);
          setDataSelecionada(new Date(a, m - 1, d));
          return;
        }
        // data salva não corresponde mais a uma liquidação → descartar
        try { sessionStorage.removeItem(`liq_ultima_data_${rotaId}`); } catch {}
      }

      if (liquidacaoData) {
        setVisualizandoOutroDia(false);
        await carregarDadosLiquidacao(liquidacaoData, rotaId, opts);
        setDataSelecionada(diaOperacionalDate(liquidacaoData));
      }
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      setLoading(false);
    }
  }, [userId, rotaIdContexto, empresaId, profile, carregarDadosLiquidacao]);

  // Só a resposta MAIS RECENTE escreve no calendário (22/11/2026). Ao trocar
  // de rota, ou de mês rápido, a resposta antiga podia chegar depois da nova e
  // pôr no calendário os dias de outra rota/mês — parte do relato do Julio de
  // 05/11 ("o calendário não carrega as datas em que a rota já trabalhou").
  const reqCalendarioRef = useRef(0);
  const carregarDadosCalendario = useCallback(async (rotaId: string, ano: number, mes: number) => {
    const req = ++reqCalendarioRef.current;
    setLoadingCalendario(true);
    try {
      const liquidacoes = await liquidacaoService.buscarLiquidacoesMes(rotaId, ano, mes);
      if (req === reqCalendarioRef.current) setLiquidacoesMes(liquidacoes);
    } catch (error) {
      console.error('Erro ao carregar dados do calendário:', error);
    } finally {
      if (req === reqCalendarioRef.current) setLoadingCalendario(false);
    }
  }, []);

  const handleMesChange = useCallback((ano: number, mes: number) => {
    if (rota) carregarDadosCalendario(rota.id, ano, mes);
  }, [rota, carregarDadosCalendario]);

  const handleSelecionarData = useCallback(async (data: Date) => {
    if (!rota) return;
    setDataSelecionada(data);
    setLoadingCalendario(true);
    const dataStr = `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
    // Usar data_liquidacao (dia operacional), não data_abertura (timestamp de criação).
    // Importante pra liquidações retroativas: data_abertura pode ser hoje, mas
    // data_liquidacao é o dia ao qual a liquidação se refere.
    const dataLiquidacaoAtiva = (liquidacaoAtiva as any)?.data_liquidacao
      || liquidacaoAtiva?.data_abertura?.split('T')[0];

    try {
      if (dataLiquidacaoAtiva && dataStr === dataLiquidacaoAtiva) {
        setLiquidacao(liquidacaoAtiva);
        setVisualizandoOutroDia(false);
        setPrevisaoDia(null);
        try { sessionStorage.removeItem(`liq_ultima_data_${rota.id}`); } catch {}
        if (liquidacaoAtiva) await carregarDadosLiquidacao(liquidacaoAtiva, rota.id);
        setLoadingCalendario(false);
        return;
      }

      const liqData = await liquidacaoService.buscarLiquidacaoPorData(rota.id, dataStr);
      if (liqData) {
        setLiquidacao(liqData);
        setVisualizandoOutroDia(true);
        // Lembrar o dia visualizado (por rota) para reabrir ao voltar à tela
        try { sessionStorage.setItem(`liq_ultima_data_${rota.id}`, dataStr); } catch {}
        await carregarDadosLiquidacao(liqData, rota.id);
        setPrevisaoDia(null);
      } else {
        setLiquidacao(null);
        setVisualizandoOutroDia(true);
        try { sessionStorage.removeItem(`liq_ultima_data_${rota.id}`); } catch {}
        const previsao = await liquidacaoService.buscarPrevisaoDia(rota.id, dataStr);
        setPrevisaoDia(previsao);
        const clientes = await liquidacaoService.buscarClientesDoDia(rota.id, dataStr);
        setClientesDia(clientes);
      }
    } catch (error) {
      console.error('Erro ao selecionar data:', error);
    } finally {
      setLoadingCalendario(false);
    }
  }, [rota, liquidacaoAtiva, carregarDadosLiquidacao]);

  const handleConfirmarDataCalendario = useCallback(async (data: Date) => {
    if (!rota) return;
    await handleSelecionarData(data);
  }, [rota, handleSelecionarData]);

  const voltarParaLiquidacaoAtiva = useCallback(async () => {
    if (rota) { try { sessionStorage.removeItem(`liq_ultima_data_${rota.id}`); } catch {} }
    if (liquidacaoAtiva && rota) {
      setDataSelecionada(diaOperacionalDate(liquidacaoAtiva));
      setLiquidacao(liquidacaoAtiva);
      setVisualizandoOutroDia(false);
      setPrevisaoDia(null);
      await carregarDadosLiquidacao(liquidacaoAtiva, rota.id);
    } else {
      setDataSelecionada(new Date());
      setVisualizandoOutroDia(false);
      setPrevisaoDia(null);
      await carregarDados();
    }
  }, [liquidacaoAtiva, rota, carregarDadosLiquidacao, carregarDados]);

  const [atualizando, setAtualizando] = useState(false);

  const handleAtualizar = useCallback(async () => {
    setAtualizando(true);
    try {
      await carregarDados({ forcar: true });
    } finally {
      setAtualizando(false);
    }
  }, [carregarDados]);

  useEffect(() => { carregarDados(); }, [carregarDados]);
  // Trocou de rota: o mês da rota ANTERIOR sai na hora, em vez de ficar na
  // tela até a nova resposta chegar. O mês certo o próprio calendário pede ao
  // abrir; este carregamento só adianta o mês corrente.
  const rotaIdCalendario = rota?.id;
  useEffect(() => {
    setLiquidacoesMes([]);
    if (rotaIdCalendario) {
      const agora = new Date();
      carregarDadosCalendario(rotaIdCalendario, agora.getFullYear(), agora.getMonth() + 1);
    }
  }, [rotaIdCalendario, carregarDadosCalendario]);

  // Data da ÚLTIMA liquidação FECHADA da rota (FECHADO ou APROVADO).
  // Serve para liberar a reabertura: só o último dia FECHADO pode ser
  // reaberto. Um dia posterior ABERTO não bloqueia.
  //
  // ⚠ Esta regra já existiu, foi trocada e voltou — e as duas decisões têm
  // motivo. Em 18/08/2026 a consulta passou a olhar QUALQUER status porque,
  // com 16/07 fechado e 17/07 aberto, reabrir o 16 e mexer no caixa dele
  // deixava o 17 com um `caixa_inicial` velho (o degrau de 05/10). Em
  // 16/11/2026 o Mauricio decidiu voltar a "último dia fechado", porque a
  // regra de qualquer status deixava a joyce (quitação errada no 14/11,
  // com o 16/11 já aberto) sem NENHUM caminho de correção — nem web, nem
  // app. O que mudou entre as duas datas: o RESET de cliente passou a
  // reencadear os dias posteriores sozinho (sql/2026-11-16_reset_reencadeia
  // _e_estorno_recusa_multi.sql). Então o reset num dia do meio é seguro;
  // qualquer OUTRO lançamento num dia do meio ainda deixa degrau no dia
  // aberto — e é isso que `diaPosteriorAberto` avisa no modal.
  useEffect(() => {
    if (!rota) {
      setUltimaDataFechada(null);
      setDiaPosteriorAberto(null);
      return;
    }
    (async () => {
      try {
        const supabase = (await import('@/lib/supabase/client')).createClient();
        const [fechada, qualquer] = await Promise.all([
          supabase
            .from('liquidacoes_diarias')
            .select('data_liquidacao')
            .eq('rota_id', rota.id)
            .in('status', ['FECHADO', 'APROVADO'])
            .order('data_liquidacao', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('liquidacoes_diarias')
            .select('data_liquidacao, status')
            .eq('rota_id', rota.id)
            .order('data_liquidacao', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
        if (fechada.error) {
          console.error('Erro ao buscar última data fechada:', fechada.error);
          setUltimaDataFechada(null);
          setDiaPosteriorAberto(null);
          return;
        }
        const ultimaFechada = (fechada.data as any)?.data_liquidacao || null;
        const ultimaQualquer = (qualquer.data as any)?.data_liquidacao || null;
        setUltimaDataFechada(ultimaFechada);
        // Há um dia DEPOIS da última fechada? Só pode estar aberto/reaberto.
        setDiaPosteriorAberto(
          ultimaFechada && ultimaQualquer && ultimaQualquer > ultimaFechada ? ultimaQualquer : null
        );
      } catch (err) {
        console.error('Erro inesperado ao buscar última data fechada:', err);
        setUltimaDataFechada(null);
        setDiaPosteriorAberto(null);
      }
    })();
  }, [rota, liquidacao]);  // Recarrega quando a liquidação muda (após fechar uma, atualiza)

  // Busca info de próxima liquidação a abrir (quando não há liquidação ativa)
  useEffect(() => {
    if (!rota || liquidacao || visualizandoOutroDia) {
      setProximaInfo({ dataProxima: null, diasPulados: [] });
      return;
    }
    (async () => {
      try {
        const supabase = (await import('@/lib/supabase/client')).createClient();
        
        // ⭐ CORREÇÃO: Usar data "hoje" do servidor no timezone da empresa
        const { data: dataHojeResp } = await supabase.rpc('fn_data_hoje_rota', {
          p_rota_id: rota.id
        });
        const hojeStr = dataHojeResp || hojeNoFuso();
        
        const { data, error } = await supabase.rpc('fn_proxima_liquidacao_info', {
          p_rota_id: rota.id,
          p_data_atual: hojeStr,
        });
        if (error) {
          console.error('Erro ao buscar info próxima liquidação:', error);
          const hoje = new Date(hojeStr + 'T12:00:00');
          setProximaInfo({ dataProxima: hoje, diasPulados: [] });
          return;
        }
        const dataProxStr = (data as any)?.data_proxima as string | null;
        const dias = ((data as any)?.dias_pulados as string[] | null) || [];
        const hojeDate = new Date(hojeStr + 'T12:00:00');
        const dataProx = dataProxStr ? new Date(dataProxStr + 'T12:00:00') : hojeDate;
        setProximaInfo({ dataProxima: dataProx, diasPulados: dias });
      } catch (err) {
        console.error('Erro inesperado em fn_proxima_liquidacao_info:', err);
        setProximaInfo({ dataProxima: new Date(), diasPulados: [] });
      }
    })();
  }, [rota, liquidacao, visualizandoOutroDia]);

  // Quando seleciona um dia sem liquidação, verifica se é trabalhável e identifica motivo
  useEffect(() => {
    if (!rota || liquidacao || !visualizandoOutroDia) {
      setDiaTrabalhavel(null);
      setMotivoBloqueio(null);
      return;
    }

    // Se já existe uma liquidação ATIVA em outro dia, não permite abrir outra
    if (liquidacaoAtiva) {
      const dataLiqAtivaStr = (liquidacaoAtiva as any).data_liquidacao
        || liquidacaoAtiva.data_abertura?.split('T')[0];
      setDiaTrabalhavel(false);
      setMotivoBloqueio({ tipo: 'OUTRA_ABERTA', dataLiquidacaoAtiva: dataLiqAtivaStr });
      return;
    }

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const sel = new Date(dataSelecionada);
    sel.setHours(0, 0, 0, 0);
    const diffDays = Math.round((hoje.getTime() - sel.getTime()) / (1000 * 60 * 60 * 24));

    // Data futura
    if (diffDays < 0) {
      setDiaTrabalhavel(false);
      setMotivoBloqueio({ tipo: 'FUTURO' });
      return;
    }

    // Data muito antiga (>30 dias atrás)
    if (diffDays > 30) {
      setDiaTrabalhavel(false);
      setMotivoBloqueio({ tipo: 'MUITO_ANTIGO' });
      return;
    }

    // Verifica domingo + feriado via banco
    (async () => {
      try {
        const dataStr = `${sel.getFullYear()}-${String(sel.getMonth() + 1).padStart(2, '0')}-${String(sel.getDate()).padStart(2, '0')}`;
        const supabase = (await import('@/lib/supabase/client')).createClient();

        // Check 1: domingo (DOW = 0) e rota não trabalha aos domingos
        const ehDomingo = sel.getDay() === 0;
        if (ehDomingo && !(rota as any).trabalha_domingo) {
          setDiaTrabalhavel(false);
          setMotivoBloqueio({ tipo: 'DOMINGO' });
          return;
        }

        // Check 2: feriado da rota
        const { data: feriadoData } = await supabase
          .from('feriados_rota')
          .select('descricao')
          .eq('rota_id', rota.id)
          .eq('data', dataStr)
          .maybeSingle();

        if (feriadoData) {
          setDiaTrabalhavel(false);
          setMotivoBloqueio({ tipo: 'FERIADO', descricao: feriadoData.descricao || 'Feriado' });
          return;
        }

        // Trabalhável
        setDiaTrabalhavel(true);
        setMotivoBloqueio(null);
      } catch (err) {
        console.error('Erro ao verificar dia trabalhável:', err);
        setDiaTrabalhavel(false);
        setMotivoBloqueio({ tipo: 'MUITO_ANTIGO' });
      }
    })();
  }, [rota, liquidacao, liquidacaoAtiva, visualizandoOutroDia, dataSelecionada]);

  const handleAbrirLiquidacao = async (caixaInicial: number) => {
    if (!rota || !userId) return;
    // Se for abertura HOJE e tem dias pulados, pede confirmação antes
    const ehHoje = !dataAlvoAbertura || (() => {
      const hoje = new Date();
      return dataAlvoAbertura.toDateString() === hoje.toDateString();
    })();
    if (ehHoje && proximaInfo.diasPulados.length > 0) {
      setCaixaInicialPendente(caixaInicial);
      setModalAbrir(false);
      setModalDiasPulados(true);
      return;
    }

    // Pedido de abrir OUTRO dia ainda sem resposta.
    //
    // Este é o único momento em que esse pedido vira contradição: ele foi
    // feito justamente porque não havia dia aberto, e agora se está abrindo
    // outro. Sem esta pergunta ele fica PENDENTE para sempre — a limpeza de
    // solicitações mora no FECHAMENTO, e um pedido sem liquidação não tem a
    // que se prender.
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      const dataAlvoStr = dataAlvoAbertura
        ? `${dataAlvoAbertura.getFullYear()}-${String(dataAlvoAbertura.getMonth() + 1).padStart(2, '0')}-${String(dataAlvoAbertura.getDate()).padStart(2, '0')}`
        : null;
      const { data } = await supabase.rpc('fn_solicitacoes_abertura_pendentes', {
        p_rota_id: rota.id,
        p_data_alvo: dataAlvoStr,
      });
      if (Array.isArray(data) && data.length > 0) {
        setCaixaInicialPendente(caixaInicial);
        setSolicConflito(data);
        setModalAbrir(false);
        setModalSolicConflito(true);
        return;
      }
    } catch (err) {
      // Falha na verificação não pode impedir a abertura do dia: o campo para
      // se isto travar. Segue, e o pedido fica para a próxima.
      console.error('Erro ao verificar solicitações de abertura:', err);
    }

    await abrirLiquidacaoEfetivamente(caixaInicial);
  };

  // "Rejeitar e abrir": encerra cada pedido e segue com a abertura.
  const rejeitarSolicitacoesEAbrir = async () => {
    if (!userId || caixaInicialPendente === null) return;
    setLoadingAcao(true);
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      for (const sol of solicConflito) {
        await supabase.rpc('fn_encerrar_solicitacao_abertura', {
          p_solicitacao_id: sol.id,
          p_user_id: userId,
          p_motivo: 'Rejeitada pelo administrador ao abrir outro dia',
        });
      }
    } catch (err) {
      console.error('Erro ao encerrar solicitações:', err);
    } finally {
      setLoadingAcao(false);
    }
    const caixa = caixaInicialPendente;
    setModalSolicConflito(false);
    setSolicConflito([]);
    await abrirLiquidacaoEfetivamente(caixa);
  };

  const abrirLiquidacaoEfetivamente = async (caixaInicial: number) => {
    if (!rota || !userId) return;

    // Captura referências locais antes de qualquer mudança de state
    const dataAlvo = dataAlvoAbertura;
    const ehRetroativa = !!dataAlvo;

    // Fecha os modais IMEDIATAMENTE — antes do await — pra UI responder
    setModalAbrir(false);
    setModalDiasPulados(false);
    setCaixaInicialPendente(null);
    setDataAlvoAbertura(null);

    setLoadingAcao(true);
    try {
      // Define data_liquidacao se for retroativo
      let dataLiqStr: string | undefined;
      if (dataAlvo) {
        dataLiqStr = `${dataAlvo.getFullYear()}-${String(dataAlvo.getMonth() + 1).padStart(2, '0')}-${String(dataAlvo.getDate()).padStart(2, '0')}`;
      }

      const resultado = await liquidacaoService.abrirLiquidacao({
        vendedor_id: vendedor?.id || '',
        rota_id: rota.id,
        caixa_inicial: caixaInicial,
        user_id: userId,
        ...(dataLiqStr ? { data_liquidacao: dataLiqStr } : {}),
      } as any);

      if (!resultado.sucesso || !resultado.liquidacao_id) {
        alert(resultado.mensagem || 'Erro ao abrir liquidação');
        return;
      }

      // Carrega a liquidação recém-criada DIRETAMENTE pelo ID
      const novaLiquidacao = await liquidacaoService.buscarLiquidacaoPorId(resultado.liquidacao_id);
      if (!novaLiquidacao) {
        // Fallback: usa carregarDados normal
        await carregarDados();
        return;
      }

      // Atualiza states de modo coordenado
      const dataAberturaLiq = diaOperacionalDate(novaLiquidacao);
      setLiquidacao(novaLiquidacao);

      if (ehRetroativa && dataAlvo) {
        // Retroativa: NÃO marca como liquidação ativa, mantém visualização do dia escolhido
        setVisualizandoOutroDia(true);
        setDataSelecionada(dataAlvo);
      } else {
        // Hoje: torna a nova liquidação a "ativa"
        setLiquidacaoAtiva(novaLiquidacao);
        setVisualizandoOutroDia(false);
        setDataSelecionada(dataAberturaLiq);
      }

      // Carregar dados da liquidação (clientes, empréstimos, etc)
      await carregarDadosLiquidacao(novaLiquidacao, rota.id, { forcar: true });

      // Atualizar saldo de conta da rota (caixa pode ter mudado)
      try {
        const contaData = await liquidacaoService.buscarSaldoContaRota(rota.id);
        setSaldoConta(contaData?.saldo_atual || 0);
      } catch (e) { /* silencioso */ }

      // Recarregar liquidações do mês pro calendário refletir
      try {
        const ano = (dataAlvo || dataAberturaLiq).getFullYear();
        const mes = (dataAlvo || dataAberturaLiq).getMonth() + 1;
        await carregarDadosCalendario(rota.id, ano, mes);
      } catch (e) { /* silencioso */ }

    } catch (error) {
      console.error('Erro ao abrir liquidação:', error);
      alert('Erro ao abrir liquidação');
    } finally {
      setLoadingAcao(false);
    }
  };

  // Inicia fluxo de abertura retroativa (de um dia passado selecionado no calendário)
  const handleAbrirRetroativo = () => {
    setDataAlvoAbertura(new Date(dataSelecionada));
    setModalAbrir(true);
  };

  // Executa o fechamento de fato (RPC de fechar)
  const executarFechamento = async (observacoes: string) => {
    if (!liquidacao || !userId) return;
    setLoadingAcao(true);
    try {
      const resultado = liquidacao.status === 'REABERTO'
        ? await liquidacaoService.fecharLiquidacaoReaberta({ liquidacao_id: liquidacao.id, user_id: userId, observacoes })
        : await liquidacaoService.fecharLiquidacao({ liquidacao_id: liquidacao.id, user_id: userId, observacoes });
      if (resultado.sucesso) {
        const liqFechada = liquidacao;
        await carregarDados({ forcar: true });
        await recarregarCalendarioDaLiquidacao(liqFechada);
        setModalFechar(false);
        setModalPendencias(false);
      }
      else alert(resultado.mensagem);
    } catch (error) { console.error('Erro ao fechar liquidação:', error); alert('Erro ao fechar liquidação'); }
    finally { setLoadingAcao(false); }
  };

  const handleFecharLiquidacao = async (observacoes: string) => {
    if (!liquidacao || !userId) return;
    const rotaId = (liquidacao as any).rota_id || rotaIdContexto;
    // ══ SOLICITAÇÕES ABERTAS NA ROTA, ANTES DE FECHAR ═════════════════════
    // Pedido do campo (25/09/2026), decisão do Mauricio (19/11/2026): pendente
    // trava o fechamento; aprovada e ainda não usada só avisa, todo dia, até
    // ser usada ou cancelada. Cancelar APAGA (dupla confirmação) — a versão
    // anterior REJEITAVA, e isso registrava uma rejeição que ninguém fez.
    // A régua é do banco (fn_solicitacoes_do_fechamento), a mesma do app.
    if (rotaId) {
      try {
        const supabase = (await import('@/lib/supabase/client')).createClient();
        const { data, error } = await supabase.rpc('fn_solicitacoes_do_fechamento', { p_rota_id: rotaId });
        if (error) throw error;
        if (Array.isArray(data) && data.length > 0) {
          setObservacoesFechamento(observacoes);
          setPendenciasEncerramento(data);
          setModalFechar(false);
          setModalPendencias(true);
          return;
        }
      } catch (err) {
        // Sem a lista não se fecha: fechar por cima de pendência é o defeito
        // que este passo existe para impedir.
        console.error('Erro ao verificar solicitações da rota:', err);
        alert('Não foi possível verificar as solicitações da rota. Tente de novo.');
        return;
      }
    }
    await executarFechamento(observacoes);
  };

  // "Cancelar todas" no modal: segunda confirmação, apaga e fecha
  const handleCancelarPendenciasEEncerrar = async () => {
    if (!liquidacao || !userId) return;
    if (!window.confirm('As solicitações serão APAGADAS: não ficará registro delas e terão de ser refeitas.\n\nContinuar?')) return;
    const rotaId = (liquidacao as any).rota_id || rotaIdContexto;
    setLoadingAcao(true);
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      const { data, error } = await supabase.rpc('fn_cancelar_solicitacoes_do_fechamento', { p_rota_id: rotaId, p_ids: null });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row?.sucesso) {
        alert(row?.mensagem || error?.message || 'Erro ao cancelar solicitações');
        setLoadingAcao(false);
        return;
      }
    } catch (err: any) {
      console.error('Erro ao cancelar solicitações:', err);
      alert('Erro ao cancelar solicitações');
      setLoadingAcao(false);
      return;
    }
    await executarFechamento(observacoesFechamento);
  };

  /**
   * Recarrega o mês do calendário correspondente a uma liquidação.
   *
   * Fechar e reabrir mudam o status do dia, mas `carregarDados` não toca em
   * `liquidacoesMes` — o calendário ficava com o retrato anterior até trocar
   * de mês ou recarregar a página. Era por isso que um dia recém-fechado
   * continuava aparecendo como Aberto (verde).
   */
  const recarregarCalendarioDaLiquidacao = useCallback(async (liq: LiquidacaoDiaria | null) => {
    if (!rota || !liq) return;
    const dataIso = (liq as any).data_liquidacao || liq.data_abertura?.split('T')[0];
    if (!dataIso) return;
    const [ano, mes] = dataIso.split('-').map(Number);
    if (!ano || !mes) return;
    try {
      await carregarDadosCalendario(rota.id, ano, mes);
    } catch (e) { /* silencioso: o calendário é secundário à ação */ }
  }, [rota, carregarDadosCalendario]);

  const handleReabrirLiquidacao = async (motivo: string) => {
    if (!liquidacao || !userId) return;
    setLoadingAcao(true);
    try {
      const resultado = await liquidacaoService.reabrirLiquidacao({ liquidacao_id: liquidacao.id, user_id: userId, motivo });
      if (resultado.sucesso) {
        const liqReaberta = liquidacao;
        await carregarDados({ forcar: true });
        await recarregarCalendarioDaLiquidacao(liqReaberta);
        setModalReabrir(false);
      }
      else alert(resultado.mensagem);
    } catch (error) { console.error('Erro ao reabrir liquidação:', error); alert('Erro ao reabrir liquidação'); }
    finally { setLoadingAcao(false); }
  };

  const handleAbrirModalCliente = (cliente: ClienteDoDia) => {
    const clienteParaModal: ClienteComTotais = {
      id: cliente.cliente_id,
      codigo_cliente: parseInt(cliente.consecutivo) || 0,
      nome: cliente.nome,
      documento: '', telefone_celular: cliente.telefone_celular || '', telefone_fixo: '',
      email: '', endereco: cliente.endereco || '', endereco_comercial: '', foto_url: '',
      empresa_id: '', status: 'ATIVO', created_at: '', updated_at: '',
      qtd_emprestimos_ativos: 1, qtd_emprestimos_total: 0,
      valor_total_emprestimos: cliente.valor_principal || 0, valor_total_pago: 0,
      valor_saldo_devedor: cliente.saldo_emprestimo || 0,
      parcelas_atrasadas: cliente.total_parcelas_vencidas || 0, parcelas_pendentes: 0,
      data_cadastro: '', rotas_ids: [cliente.rota_id],
      permite_emprestimo_adicional: cliente.permite_emprestimo_adicional ?? false,
    };
    setClienteSelecionado(clienteParaModal);
    setModalClienteAberto(true);
  };

  const recarregarContagemNotas = useCallback(async () => {
    if (!liquidacao?.id) return;
    const supabase = (await import('@/lib/supabase/client')).createClient();
    const { count } = await supabase
      .from('notas').select('id', { count: 'exact', head: true })
      .eq('liquidacao_id', liquidacao.id).eq('status', 'ATIVA');
    setQtdNotasLiquidacao(count || 0);

    const clienteIds = [...new Set(clientesDia.map(c => c.cliente_id))];
    if (clienteIds.length > 0) {
      const { data: notasLiq } = await supabase
        .from('notas').select('cliente_id').eq('liquidacao_id', liquidacao.id).eq('status', 'ATIVA').in('cliente_id', clienteIds);
      const { data: notasOutras } = await supabase
        .from('notas').select('cliente_id').neq('liquidacao_id', liquidacao.id).eq('status', 'ATIVA').in('cliente_id', clienteIds);
      const mapaNotas = new Map<string, { liquidacao: number; outras: boolean }>();
      (notasLiq || []).forEach((n: any) => { const a = mapaNotas.get(n.cliente_id) || { liquidacao: 0, outras: false }; mapaNotas.set(n.cliente_id, { ...a, liquidacao: a.liquidacao + 1 }); });
      (notasOutras || []).forEach((n: any) => { const a = mapaNotas.get(n.cliente_id) || { liquidacao: 0, outras: false }; mapaNotas.set(n.cliente_id, { ...a, outras: true }); });
      setNotasClientes(mapaNotas);
    }
  }, [liquidacao?.id, clientesDia]);

  const handleAbrirNotas = () => {
    setModalNotasLiquidacao(true);
  };

  // Uma linha por cliente para a lista: a da parcela em pauta (abaixo).
  const pautaPorCliente = useMemo(() => {
    // A parcela "em pauta" é a MAIS ANTIGA em aberto do cliente — a que ele
    // deve primeiro. `fn_clientes_da_liquidacao` devolve uma linha por parcela
    // em aberto, ordenada pelo id da parcela (uuid, ou seja, sorteio), e pegar
    // "a primeira linha" mostrava uma qualquer: relato do Julio de 12/10/2026,
    // Cristiano Pereira com 14 de 20 pagas aparecendo "Não pagou parcela 19/20".
    // Desempate: vencimento, depois número. Paga só entra sem nenhuma aberta.
    // Número e total saem da MESMA linha (com dois empréstimos, não se mistura
    // a parcela de um com o total do outro).
    const mapa = new Map<string, typeof clientesDia[number]>();
    const antes = (a: typeof clientesDia[number], b: typeof clientesDia[number]) => {
      const abertaA = a.status_parcela !== 'PAGO', abertaB = b.status_parcela !== 'PAGO';
      if (abertaA !== abertaB) return abertaA;
      const va = a.data_vencimento || '9999-12-31', vb = b.data_vencimento || '9999-12-31';
      if (va !== vb) return va < vb;
      return (a.numero_parcela ?? Infinity) < (b.numero_parcela ?? Infinity);
    };
    for (const c of clientesDia) {
      if (c.numero_parcela == null) continue;
      const atual = mapa.get(c.cliente_id);
      if (!atual || antes(c, atual)) mapa.set(c.cliente_id, c);
    }
    return mapa;
  }, [clientesDia]);

  // Máscara de evento por cliente
  const eventosPorCliente = useMemo(() => {
    const mapa = new Map<string, EventoCliente>();
    if (!clientesDia.length && !emprestimosDoDia.length) return mapa;

    const empPorCliente = new Map<string, typeof emprestimosDoDia[number]>();
    // Score de desempate quando o cliente tem +1 empréstimo no dia.
    // CANCELADO fica abaixo de QUALQUER empréstimo ativo: assim, quando há
    // renovação no mesmo dia, mostra a renovação (ativa) e não o cancelado.
    // Se o único empréstimo do cliente for cancelado, ele continua aparecendo como CANCELADO.
    const scoreEmp = (e: typeof emprestimosDoDia[number]) => {
      if (e.status === 'CANCELADO') return -1;
      if (e.status === 'QUITADO') return 4;
      const prioridade: Record<string, number> = { NOVO: 3, RENOVACAO: 2, RENEGOCIACAO: 1 };
      return prioridade[e.tipo_emprestimo] || 0;
    };
    for (const emp of emprestimosDoDia) {
      const existente = empPorCliente.get(emp.cliente_id);
      if (!existente || scoreEmp(emp) > scoreEmp(existente)) empPorCliente.set(emp.cliente_id, emp);
    }

    // Quem pagou e QUANTO sai de `resumoDia.porCliente`, que é somado dos
    // pagamentos vivos da liquidação. Da lista vem só o que ela sabe melhor:
    // o total de parcelas do empréstimo e qual parcela está em pauta, para o
    // rótulo poder dizer "2/4".
    //
    // Antes a classificação saía de `c.status_dia`, e três coisas quebravam:
    //   · parcial virava "Não pagou" — `status_dia` não tem como ser
    //     'PARCIAL' depois do vencimento (ver o comentário em `ResumoDia`);
    //   · o valor exibido era `c.valor_pago_parcela`, que é o ACUMULADO da
    //     parcela e não o do dia. A parcela 2 do Francisco Joilson hoje
    //     marca 300,00 numa parcela de 150,00;
    //   · a lista discordava do extrato, que já contava pelo dinheiro.
    const pagPorCliente = resumoDia.porCliente;
    const totalParcPorCliente = new Map<string, number>();
    const parcelaEmPauta = new Map<string, number>();
    const naoPagosPorCliente = new Map<string, { numero: number; total: number }>();

    for (const c of clientesDia) {
      const pauta = pautaPorCliente.get(c.cliente_id);
      if (!totalParcPorCliente.has(c.cliente_id)) {
        const total = pauta?.numero_parcelas ?? c.numero_parcelas;
        if (total != null) totalParcPorCliente.set(c.cliente_id, total);
      }
      if (pauta?.numero_parcela != null && !parcelaEmPauta.has(c.cliente_id)) {
        parcelaEmPauta.set(c.cliente_id, pauta.numero_parcela);
      }
      // Não pagou = não entrou dinheiro dele no dia. Nada de status.
      if (!pagPorCliente.has(c.cliente_id) && !naoPagosPorCliente.has(c.cliente_id)) {
        naoPagosPorCliente.set(c.cliente_id, {
          numero: pauta?.numero_parcela ?? c.numero_parcela ?? 0,
          total: pauta?.numero_parcelas ?? c.numero_parcelas,
        });
      }
    }

    const todosClienteIds = new Set([
      ...clientesDia.map(c => c.cliente_id),
      ...emprestimosDoDia.map(e => e.cliente_id),
    ]);

    for (const cid of todosClienteIds) {
      const emp = empPorCliente.get(cid);
      const pagDoCliente = pagPorCliente.get(cid);
      // Operação de empréstimo só manda no rótulo se ela aconteceu NESTE dia.
      // Sem esta guarda, os 9 clientes da Barcelona 10/10 que apenas pagaram
      // uma parcela — e cujo empréstimo foi quitado SEMANAS DEPOIS — apareciam
      // como quitação ou como renovação, e desapareciam de "Pagos". Era a
      // terceira causa do "Pagos 12 contra 17 do extrato" que o Julio relatou.
      const empDoDia = emp && emp.liquidacao_id && emp.liquidacao_id === liquidacao?.id ? emp : undefined;
      // ⭐ Empréstimo cancelado: mostrar como cancelado
      if (empDoDia?.status === 'CANCELADO') { mapa.set(cid, { tipo: 'CANCELADO', valorEmprestimo: Number(empDoDia.valor_principal || 0), numeroParcelasEmprestimo: empDoDia.numero_parcelas }); continue; }
      // Quitação mostra o RECEBIDO NO DIA e quantas parcelas baixou, não o
      // principal do empréstimo. O Cleber quitou um empréstimo de 400,00
      // pagando 240,00 e o Wesley um de 300,00 pagando 110,00 — relatado pelo
      // Julio em 12/10/2026, e eram 330,00 de dinheiro que nunca entrou.
      //
      // E `valor_principal` aqui nem era confiável: a consulta traz TODOS os
      // empréstimos `QUITADO` do cliente e `scoreEmp` empata entre eles, então
      // qual aparecia era sorte. O Cleber tem dois — o de 400,00 que ele quitou
      // e a renovação de 500,00 que pegou no mesmo dia e quitou depois.
      // Mostrar o dinheiro do dia tira a ambiguidade em vez de escolher.
      // Quem manda aqui é `temQuitacao`, dos pagamentos do dia — NÃO o status
      // do empréstimo. O empréstimo quitado nasceu antes desta liquidação
      // (o do Cleber é de 28/09), então `empDoDia` não serve para detectá-lo.
      if (pagDoCliente?.temQuitacao) {
        mapa.set(cid, {
          tipo: 'QUITADO',
          valorPago: pagDoCliente.recebido,
          parcelasQuitadasDia: pagDoCliente.parcelasTocadas,
        });
        continue;
      }
      if (empDoDia?.tipo_emprestimo === 'NOVO') { mapa.set(cid, { tipo: 'NOVO', valorEmprestimo: Number(empDoDia.valor_principal || 0), numeroParcelasEmprestimo: empDoDia.numero_parcelas }); continue; }
      if (empDoDia?.tipo_emprestimo === 'RENOVACAO') { mapa.set(cid, { tipo: 'RENOVACAO', valorEmprestimo: Number(empDoDia.valor_principal || 0), numeroParcelasEmprestimo: empDoDia.numero_parcelas }); continue; }
      if (empDoDia?.tipo_emprestimo === 'RENEGOCIACAO') { mapa.set(cid, { tipo: 'RENEGOCIACAO', valorEmprestimo: Number(empDoDia.valor_principal || 0), numeroParcelasEmprestimo: empDoDia.numero_parcelas }); continue; }
      const pag = pagDoCliente;
      if (pag && pag.recebido > 0) {
        const total = totalParcPorCliente.get(cid);
        // Parcial só quando NENHUMA parcela foi quitada no dia. Quem quitou
        // duas e deixou uma terceira pela metade pagou — e cabe em "Pagos",
        // senão o chip Parciais passaria a significar "tocou numa parcela sem
        // fechá-la", que não é a pergunta do vendedor.
        if (pag.parcial && pag.parcelasQuitadas === 0) {
          mapa.set(cid, {
            tipo: 'PAGOU_PARCIAL',
            numeroParcelaPaga: pag.parcial.numero || parcelaEmPauta.get(cid),
            totalParcelas: total,
            valorPago: pag.recebido,
            valorFalta: pag.parcial.falta,
          });
        } else {
          mapa.set(cid, {
            tipo: 'PAGOU',
            parcelasPagas: pag.parcelasTocadas,
            totalParcelas: total,
            numeroParcelaPaga: parcelaEmPauta.get(cid),
            valorPago: pag.recebido,
          });
        }
        continue;
      }
      const np = naoPagosPorCliente.get(cid);
      if (np) mapa.set(cid, { tipo: 'NAO_PAGOU', numeroParcelaPaga: np.numero, totalParcelas: np.total });
    }

    return mapa;
    // `resumoDia.porCliente` TEM de estar aqui: é dele que sai a classificação
    // agora. Sem a dependência o memo não recalcula e a lista congela na
    // classificação do carregamento anterior, sem erro nenhum — é a mesma
    // armadilha que o resumo do mobile pagou (ver CLAUDE.md).
  }, [clientesDia, emprestimosDoDia, resumoDia.porCliente, liquidacao?.id, pautaPorCliente]);

  const clientesComEvento = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ cliente: ClienteDoDia; evento?: EventoCliente }> = [];
    for (const c of clientesDia) {
      if (seen.has(c.cliente_id)) continue;
      seen.add(c.cliente_id);
      // a linha da parcela em pauta, não a primeira que veio (ordem por uuid)
      items.push({ cliente: pautaPorCliente.get(c.cliente_id) ?? c, evento: eventosPorCliente.get(c.cliente_id) });
    }
    // Quem SÓ recebeu empréstimo no dia, sem parcela a cobrar nem pagamento,
    // não entra mais (18/12/2026): a lista é a mesma do app — quem tem parcela
    // a cobrar no dia, mais quem pagou no dia. A venda segue no Extrato.
    return items;
  }, [clientesDia, eventosPorCliente, pautaPorCliente]);

  // ============================================================
  // ESCOPO DA LISTA: do dia x carregados
  // ============================================================
  // A lista da liquidação traz, além dos clientes com parcela vencendo na
  // data, os atrasados de dias anteriores — eles precisam ser cobrados, mas
  // NÃO entram em `clientes_iniciais`, que por definição conta só o dia.
  // O seletor deixa essa diferença explícita, em vez de ela parecer erro
  // quando alguém compara a lista com o número do extrato.
  const dataDaLiquidacao = (liquidacao as any)?.data_liquidacao
    || liquidacao?.data_abertura?.split('T')[0]
    || null;

  // Ids de quem tem ALGUMA parcela vencendo na data. Precisa varrer
  // `clientesDia` inteiro: a lista traz uma linha por parcela/empréstimo e o
  // agrupamento por cliente guarda só a primeira. Um cliente com dois
  // empréstimos — um vencendo hoje, outro atrasado — era julgado pela linha
  // retida e, se viesse a atrasada primeiro, sumia do escopo "Do dia".
  const idsDoDia = useMemo(() => {
    const ids = new Set<string>();
    for (const c of clientesDia) {
      // Venda do próprio dia: é operação desta liquidação, não carregada de outro dia
      if (c.status_dia === 'NOVO') { ids.add(c.cliente_id); continue; }
      if (!dataDaLiquidacao || !c.data_vencimento) { ids.add(c.cliente_id); continue; }
      if (c.data_vencimento.split('T')[0] === dataDaLiquidacao) ids.add(c.cliente_id);
    }
    return ids;
  }, [clientesDia, dataDaLiquidacao]);

  const ehDoDia = useCallback(
    (c: ClienteDoDia) => idsDoDia.has(c.cliente_id) || c.status_dia === 'NOVO',
    [idsDoDia]
  );

  const clientesNoEscopo = useMemo(
    () => (escopoLista === 'DIA'
      ? clientesComEvento.filter(({ cliente }) => ehDoDia(cliente))
      : clientesComEvento),
    [clientesComEvento, escopoLista, ehDoDia]
  );

  const totaisEscopo = useMemo(() => ({
    doDia: clientesComEvento.filter(({ cliente }) => ehDoDia(cliente)).length,
    carregados: clientesComEvento.length,
  }), [clientesComEvento, ehDoDia]);

  // OS CLIENTES DO DIA SÃO DOIS GRUPOS, e não um total — decisão do Mauricio
  // em 21/10/2026: *"na prática são 2 mesmo, os do dia e os que são
  // vencidos"*. É a mesma divisão do seletor DIA / CARREGADOS que está logo
  // abaixo na lista, por `ehDoDia`, de propósito: resumo e lista têm de dar o
  // mesmo número quando o usuário clica no filtro.
  //
  // "Vencidos" aqui é quem está na lista e NÃO é do dia — gente de outro dia
  // que o vendedor foi cobrar porque ficou devendo. A meta não os espera (ela
  // é só das parcelas que vencem no dia, regra pétrea), mas o dinheiro deles é
  // real e o trabalho de ir atrás foi feito.
  const gruposClientes = useMemo(() => {
    const g = {
      doDia: { total: 0, pagaram: 0 },
      vencidos: { total: 0, pagaram: 0 },
    };
    for (const { cliente } of clientesComEvento) {
      const alvo = ehDoDia(cliente) ? g.doDia : g.vencidos;
      alvo.total++;
      if (resumoDia.pagantes.has(cliente.cliente_id)) alvo.pagaram++;
    }
    return g;
  }, [clientesComEvento, ehDoDia, resumoDia.pagantes]);

  // Contagens seguem o escopo — senão os chips mostrariam números que não
  // batem com a lista exibida logo abaixo.
  const contagens = useMemo(() => {
    let pagos = 0, parciais = 0, naoPagos = 0, novos = 0, renovados = 0, renegociados = 0, quitados = 0, cancelados = 0;
    for (const { evento: ev } of clientesNoEscopo) {
      if (!ev) continue;
      if (ev.tipo === 'PAGOU') pagos++;
      else if (ev.tipo === 'PAGOU_PARCIAL') parciais++;
      else if (ev.tipo === 'NAO_PAGOU') naoPagos++;
      else if (ev.tipo === 'NOVO') novos++;
      else if (ev.tipo === 'RENOVACAO') renovados++;
      else if (ev.tipo === 'RENEGOCIACAO') renegociados++;
      else if (ev.tipo === 'QUITADO') quitados++;
      else if (ev.tipo === 'CANCELADO') cancelados++;
    }
    return { todos: clientesNoEscopo.length, pagos, parciais, naoPagos, novos, renovados, renegociados, quitados, cancelados };
  }, [clientesNoEscopo]);

  const clientesFiltrados = useMemo(() => {
    return clientesNoEscopo.filter(({ cliente, evento }) => {
      if (filtroLista !== 'TODOS') {
        if (!evento) return false;
        if (filtroLista === 'PAGOS' && evento.tipo !== 'PAGOU') return false;
        if (filtroLista === 'PARCIAIS' && evento.tipo !== 'PAGOU_PARCIAL') return false;
        if (filtroLista === 'NAO_PAGOS' && evento.tipo !== 'NAO_PAGOU') return false;
        if (filtroLista === 'NOVOS' && evento.tipo !== 'NOVO') return false;
        if (filtroLista === 'RENOVADOS' && evento.tipo !== 'RENOVACAO') return false;
        if (filtroLista === 'RENEGOCIADOS' && evento.tipo !== 'RENEGOCIACAO') return false;
        if (filtroLista === 'QUITADOS' && evento.tipo !== 'QUITADO') return false;
      }
      if (buscaCliente) {
        const busca = buscaCliente.toLowerCase();
        const bateNome = cliente.nome?.toLowerCase().includes(busca);
        const bateCod = cliente.consecutivo?.includes(buscaCliente);
        if (!bateNome && !bateCod) return false;
      }
      return true;
    });
  }, [clientesNoEscopo, filtroLista, buscaCliente]);

  // Aplicar ordenação (ordem da rota ou alfabética)
  const clientesOrdenados = useMemo(() => {
    const arr = [...clientesFiltrados];
    if (ordenacao === 'ALFABETICA') {
      arr.sort((a, b) => (a.cliente.nome || '').localeCompare(b.cliente.nome || '', 'pt-BR'));
    } else {
      // ROTA: usa ordem_rota_cliente; clientes sem ordem vão pro fim (ordenados por nome)
      arr.sort((a, b) => {
        const oa = ordemRotaMap.get(a.cliente.cliente_id);
        const ob = ordemRotaMap.get(b.cliente.cliente_id);
        if (oa != null && ob != null) return oa - ob;
        if (oa != null) return -1;
        if (ob != null) return 1;
        return (a.cliente.nome || '').localeCompare(b.cliente.nome || '', 'pt-BR');
      });
    }
    return arr;
  }, [clientesFiltrados, ordenacao, ordemRotaMap]);

  // A META É SÓ DAS PARCELAS QUE VENCEM NO DIA — decisão do Mauricio em
  // 20/10/2026. Antes o numerador era `valor_recebido_dia`, que soma TODO
  // pagamento (inclusive de parcela atrasada e de quitação, que paga parcelas
  // futuras), contra um denominador que conta só as parcelas do dia. Medido
  // em 20/10/2026: **391 de 749 liquidações (52,2%) passavam de 100%**, com
  // máximo de 9010%. A Barcelona 10/10 mostrava 89% quando o dia fez 49%.
  const percentualMeta = liquidacao ? calcularPercentual(resumoDia.recebidoDoDia, liquidacao.valor_esperado_dia || metaDia) : 0;

  if (loading) return <TelaSkeleton />;

  if (semRotaSelecionada || !rota) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8">
        <div className="bg-white rounded-xl border border-amber-200 p-8 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-amber-500" />
          </div>
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Selecione uma Rota Específica</h2>
          <p className="text-gray-500 text-sm mb-4">O módulo de Liquidação Diária requer uma rota específica selecionada.</p>
          <p className="text-gray-400 text-xs">Use o seletor no topo da página para escolher uma rota.<br />A opção "Todas as rotas" não é permitida neste módulo.</p>
        </div>
      </div>
    );
  }

  if (!liquidacao && !visualizandoOutroDia) {
    return (
      <>
        <TelaIniciarDia
          vendedor={vendedor}
          rota={rota}
          saldoConta={saldoConta}
          onAbrir={() => { setDataAlvoAbertura(null); setModalAbrir(true); }}
          loading={loadingAcao}
          onAbrirCalendario={() => setMostrarCalendario(true)}
          dataProxima={proximaInfo.dataProxima}
        />
        <ModalAbrirLiquidacao isOpen={modalAbrir} onClose={() => setModalAbrir(false)} onConfirmar={handleAbrirLiquidacao} loading={loadingAcao} saldoSugerido={saldoConta} />
        <ModalDiasPulados
          isOpen={modalDiasPulados}
          onClose={() => { setModalDiasPulados(false); setCaixaInicialPendente(null); }}
          onConfirmar={() => { if (caixaInicialPendente !== null) abrirLiquidacaoEfetivamente(caixaInicialPendente); }}
          diasPulados={proximaInfo.diasPulados}
          dataProxima={proximaInfo.dataProxima}
        />
        <ModalCalendarioLiquidacao isOpen={mostrarCalendario} onClose={() => setMostrarCalendario(false)} rotaId={rota.id} rotaNome={rota.nome} liquidacoesMes={liquidacoesMes} dataSelecionada={dataSelecionada} onSelecionarData={(d) => setDataSelecionada(d)} onMesChange={handleMesChange} onConfirmar={handleConfirmarDataCalendario} loading={loadingCalendario} />
      </>
    );
  }

  // =====================================================
  // RENDER PRINCIPAL — Layout 2 colunas
  // =====================================================
  // Container principal: ocupa toda a viewport menos espaço do shell/header global (estimado ~7rem)
  // page-content já tem padding do layout pai. Aqui criamos altura calculada e overflow-hidden.

  return (
    // `h-full` e `overflow-clip` (22/11/2026). A altura era uma conta fixa
    // (100vh − 7rem) que só acerta com o padding de tela grande; agora é a da
    // área, como em Clientes. E `overflow-x-auto overflow-y-hidden` deixava o
    // navegador ROLAR esta caixa ao focar um botão de baixo (Microseguro): a
    // página saía para o lado e para baixo, os botões do topo sumiam e não
    // havia barra para voltar — relato do Julio de 12/10. "clip" não rola.
    // Cada coluna continua com a sua rolagem própria.
    <div className="h-full min-w-0 flex flex-col gap-3 overflow-clip">

      {/* Faixa de reabertura */}
      {isLiquidacaoReaberta && liquidacao && (
        <FaixaLiquidacaoReaberta
          // data_liquidacao é DATE puro; data_abertura é timestamp UTC e
          // fatiar o 'T' pode cair no dia seguinte perto da meia-noite.
          dataLiquidacao={(liquidacao as any).data_liquidacao || liquidacao.data_abertura.split('T')[0]}
          dataReabertura={liquidacao.data_reabertura}
          reabertoPor={liquidacao.reaberto_por_nome}
          rotaNome={rota?.nome}
        />
      )}

      {/* Banner visualizando outro dia — só quando dia já foi fechado ou não tem liquidação */}
      {visualizandoOutroDia && (!liquidacao || liquidacao.status === 'FECHADO' || liquidacao.status === 'APROVADO') && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-amber-600" />
            <div className="text-xs">
              <span className="font-medium text-amber-800">
                Visualizando {dataSelecionada.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
              </span>
              <span className="text-amber-600 ml-2">· {liquidacao ? `Liquidação ${liquidacao.status}` : 'Sem liquidação'}</span>
            </div>
          </div>
          {liquidacaoAtiva && (
            <button onClick={voltarParaLiquidacaoAtiva} className="flex items-center gap-1 px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-700 rounded text-xs font-medium">
              <ChevronLeft className="w-3 h-3" />Voltar
            </button>
          )}
        </div>
      )}

      {/* HEADER COMPACTO */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 flex-shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold text-gray-900">Liquidação Diária</h1>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500 mt-0.5">
            <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{rota.nome}</span>
            {vendedor && <span className="flex items-center gap-1"><Users className="w-3 h-3" />{vendedor.nome}{vendedor.codigo_vendedor && ` (${vendedor.codigo_vendedor})`}</span>}
            {liquidacao && (
              <>
                <span className="flex items-center gap-1"><Calendar className="w-3 h-3 text-green-600" />Abertura: {formatarDataHora(liquidacao.data_abertura)}</span>
                {liquidacao.data_fechamento && <span className="flex items-center gap-1"><Clock className="w-3 h-3 text-blue-600" />Fechamento: {formatarDataHora(liquidacao.data_fechamento)}</span>}
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {/* Os dados ficam em cache entre visitas à tela; aqui o usuário força
              a releitura quando quiser garantir que está vendo o mais recente. */}
          <button
            onClick={handleAtualizar}
            disabled={atualizando}
            title="Recarregar os dados desta liquidação"
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${atualizando ? 'animate-spin' : ''}`} />
            {atualizando ? 'Atualizando...' : 'Atualizar'}
          </button>
          {liquidacao && (
            <button onClick={() => setModalExtrato(true)} className="flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-100 text-amber-700 rounded-lg text-xs font-medium hover:bg-amber-200 transition-colors">
              <FileText className="w-3.5 h-3.5" />Extrato
            </button>
          )}
          {/* Consolidado do dia (23/12/2026): abre o relatório já nesta rota e
              neste dia; lá dá para marcar outras rotas e somar. */}
          <Link
            href={{
              pathname: '/relatorios/consolidado',
              query: {
                rota: rota.id,
                ...(((liquidacao as any)?.data_liquidacao || liquidacao?.data_abertura?.split('T')[0])
                  ? { dia: (liquidacao as any)?.data_liquidacao || liquidacao?.data_abertura?.split('T')[0] }
                  : {}),
              },
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-100 text-indigo-700 rounded-lg text-xs font-medium hover:bg-indigo-200 transition-colors"
          >
            <Table2 className="w-3.5 h-3.5" />Consolidado
          </Link>
          {(() => {
            // Botão calendário com data da liquidação + cor por status
            const status = liquidacao?.status;
            const isAberto = status === 'ABERTO' || status === 'REABERTO';
            const isFechado = status === 'FECHADO' || status === 'APROVADO';
            const dataLiq = (liquidacao as any)?.data_liquidacao || liquidacao?.data_abertura?.split('T')[0];
            const dataFormatada = dataLiq
              ? new Date(dataLiq + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
              : 'Calendário';

            let classes = 'bg-gray-100 text-gray-700 hover:bg-gray-200';
            if (isAberto) classes = 'bg-green-100 text-green-700 hover:bg-green-200';
            else if (isFechado) classes = 'bg-blue-100 text-blue-700 hover:bg-blue-200';

            return (
              <button
                onClick={() => setMostrarCalendario(true)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${classes}`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                {dataFormatada}
              </button>
            );
          })()}
          <button onClick={handleAbrirNotas} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-yellow-100 text-yellow-700 hover:bg-yellow-200 transition-colors">
            <MessageSquare className="w-3.5 h-3.5" />Notas
            {qtdNotasLiquidacao > 0 && (
              <span className="bg-yellow-600 text-white text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
                {qtdNotasLiquidacao > 99 ? '99+' : qtdNotasLiquidacao}
              </span>
            )}
          </button>
          {liquidacao?.status === 'FECHADO' && podeReabrir && (() => {
            // Só reabre o ÚLTIMO dia FECHADO da rota (decisão de 16/11/2026,
            // ver o efeito que calcula `ultimaDataFechada`). Um dia aberto
            // depois dele não bloqueia. ⚠ Isto é regra de INTERFACE:
            // fn_reabrir_liquidacao_diaria não a tem — ela só recusa outro dia
            // REABERTO na rota, mais de 30 dias, e status/permissão/motivo.
            const dataLiqAtual = (liquidacao as any)?.data_liquidacao
              || liquidacao?.data_abertura?.split('T')[0];
            const ehUltimoDia = !!ultimaDataFechada && dataLiqAtual === ultimaDataFechada;
            const posteriorFmt = ultimaDataFechada
              ? new Date(ultimaDataFechada + 'T12:00:00').toLocaleDateString('pt-BR')
              : '';
            return (
              <button
                onClick={() => ehUltimoDia && setModalReabrir(true)}
                disabled={!ehUltimoDia}
                title={ehUltimoDia
                  ? 'Reabrir esta liquidação'
                  : `Não é possível reabrir: o dia ${posteriorFmt} já foi fechado depois deste. Só o último dia fechado da rota pode ser reaberto.`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-100 text-amber-700 rounded-lg text-xs font-medium hover:bg-amber-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-amber-100"
              >
                <RotateCcw className="w-3.5 h-3.5" />Reabrir
              </button>
            );
          })()}
          {/* Dia REABERTO fecha de onde for visto: desde 16/11/2026 pode haver
              um dia ABERTO depois dele, e aí o reaberto é "outro dia" para a
              tela — sem esta exceção o botão sumia e o dia não tinha como fechar. */}
          {(liquidacao?.status === 'REABERTO' || (liquidacao?.status === 'ABERTO' && !visualizandoOutroDia)) && (
            <button onClick={() => setModalFechar(true)} className={`flex items-center gap-1.5 px-3 py-1.5 ${liquidacao?.status === 'REABERTO' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'} text-white rounded-lg text-xs font-medium transition-colors`}>
              <Square className="w-3.5 h-3.5" />Fechar Dia
            </button>
          )}
        </div>
      </div>

      {/* Quando visualizando um dia sem liquidação: card central */}
      {visualizandoOutroDia && !liquidacao && (
        <>
          {diaTrabalhavel === true && (
            <CardAbrirRetroativo
              data={dataSelecionada}
              saldoConta={saldoConta}
              onAbrir={handleAbrirRetroativo}
              loading={loadingAcao}
            />
          )}
          {diaTrabalhavel === false && motivoBloqueio && (
            <CardDiaNaoTrabalhavel data={dataSelecionada} motivo={motivoBloqueio} />
          )}
        </>
      )}

      {/* LAYOUT 2 COLUNAS: Clientes à esquerda (65%) / Cards à direita (35%) */}
      {liquidacao && (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,35%)] gap-3 min-h-0">

          {/* COLUNA ESQUERDA (visualmente) — 4 cards, mas movida pra direita via 'order' */}
          {/* `overflow-y-auto` é o que torna o card de Movimentos ALCANÇÁVEL em
              tela baixa. Os quatro cards somam mais altura do que sobra num
              MacBook Air 13", e a coluna não tinha rolagem própria: a lista de
              clientes ao lado sempre teve (`flex-1 overflow-y-auto`), esta
              nunca teve. O excedente ia parar no `overflow-y-hidden` da raiz e
              simplesmente desaparecia — Cobranças, Empréstimos, Despesas,
              Receitas e Microseguro ficavam inacessíveis, sem nenhum sinal na
              tela de que existiam. Reclamação do Mauricio em 28/10/2026.

              Os cards não precisam de `flex-shrink-0`: em coluna flex o mínimo
              automático de cada item já é a altura do conteúdo, então eles
              preservam o tamanho e o que sobra vira rolagem, não esmagamento. */}
          <div className="flex flex-col gap-3 min-h-0 min-w-0 overflow-y-auto lg:order-2">

            {/* Caixa */}
            <CardSaldo titulo="Caixa" inicial={liquidacao.caixa_inicial} final={liquidacao.caixa_final} icone={Wallet} corBase="blue"
              rodape={ajustesDia.qtd > 0 ? (
                <button
                  onClick={() => setModalAjustes(true)}
                  className="w-full flex items-center gap-2 px-3 py-2 border-t border-amber-100 bg-amber-50/60 hover:bg-amber-50 transition-colors text-left rounded-b-lg"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                  <span className="text-[11px] font-semibold text-amber-700 uppercase tracking-wide">Caixa ajustado</span>
                  <span className="text-[10px] text-amber-600">· {ajustesDia.qtd} ajuste(s)</span>
                  <span className="ml-auto text-xs font-bold text-amber-700 tabular-nums">{formatarMoeda(ajustesDia.total)}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </button>
              ) : undefined}
            />

            {/* Carteira */}
            {/* `carteira_atual` e nao `carteira_final`: o campo gravado e acumulador
                e nao desce com pagamento enquanto o dia esta aberto.
                Ver sql/2026-09-16_carteira_derivada.sql. */}
            <CardSaldo titulo="Carteira (A Receber)" inicial={liquidacao.carteira_inicial} final={liquidacao.carteira_atual ?? liquidacao.carteira_final} icone={TrendingUp} corBase="purple"
              rodape={<RodapeCarteiraSuspensos rotaId={(liquidacao as any).rota_id || rota?.id} />} />

            {/* Meta do dia */}
            <div className="bg-white rounded-lg border border-gray-200 p-3">
              <div className="flex items-center gap-2 mb-2">
                {/* `flex-shrink-0` como no cartao de Caixa e nos de Movimentos:
                    sem ele o icone ESMAGA em cartao estreito (vira um oval) em
                    vez de deixar o titulo quebrar. Era o unico dos tres cartoes
                    da coluna sem a trava. */}
                <div className="w-7 h-7 bg-blue-50 rounded-md flex items-center justify-center flex-shrink-0">
                  <Target className="w-3.5 h-3.5 text-blue-600" />
                </div>
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wide">Meta do Dia</h3>
                <span className="ml-auto text-lg font-bold text-gray-900 tabular-nums">{percentualMeta}%</span>
              </div>
              <ProgressBar percentual={percentualMeta} />

              {/* A conta da meta, escrita por extenso. Os dois lados são do
                  MESMO universo — parcelas que vencem no dia —, e é isso que
                  faz o percentual acima poder ser lido como percentual. */}
              <p className="mt-1.5 text-[11px] text-gray-500 leading-tight">
                <span className="font-semibold text-green-600 tabular-nums">{formatarMoeda(resumoDia.recebidoDoDia)}</span>
                {' de '}
                <span className="font-semibold text-gray-700 tabular-nums">{formatarMoeda(liquidacao.valor_esperado_dia || metaDia)}</span>
                {' que vencem hoje'}
              </p>

              {/* A rosca é a META — cliente, que é o que o vendedor persegue —
                  e a cadeia ao lado desce do ato para a consequência: um
                  RECEBIMENTO contém PARCELAS.

                  Antes eram duas contagens soltas no mesmo cartão, "Parcelas
                  pagas 34" ao lado de "20 cobrança(s)", e o leitor procurava a
                  conta que ligasse uma à outra. Não existe conta: uma quitação
                  é um recebimento e baixa dez parcelas. Rotular melhor não
                  resolveu (reclamação do Julio em 12/10 e do Mauricio em
                  20/10); o que resolve é mostrar que um contém o outro.

                  Arranjo escolhido pelo Mauricio em 20/10/2026 entre três
                  desenhos — claude.ai/artifact/6hdxTKgVsP2JVVEKn3SNNC. */}
              <div className="flex items-center gap-3 mt-2.5 pt-2.5 border-t border-gray-100">
                <div className="flex flex-col items-center gap-1 flex-shrink-0">
                  <RoscaClientes
                    doDiaPagaram={gruposClientes.doDia.pagaram}
                    vencidosPagaram={gruposClientes.vencidos.pagaram}
                    naoPagaram={Math.max(0,
                      (gruposClientes.doDia.total + gruposClientes.vencidos.total)
                      - (gruposClientes.doDia.pagaram + gruposClientes.vencidos.pagaram))}
                  />
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">clientes</span>
                </div>

                {/* Os DOIS grupos, cada um com o seu próprio total — e não um
                    total só com nota de rodapé. São duas populações
                    diferentes: a do dia é a meta, a vencida é recuperação. */}
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-sm bg-emerald-600 flex-shrink-0" />
                    <span className="text-[11px] leading-tight min-w-0">
                      <span className="font-bold text-gray-900 tabular-nums">{gruposClientes.doDia.pagaram}</span>
                      <span className="text-gray-400 tabular-nums">/{gruposClientes.doDia.total}</span>
                      <span className="text-gray-600"> do dia</span>
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-sm bg-sky-600 flex-shrink-0" />
                    <span className="text-[11px] leading-tight min-w-0">
                      <span className="font-bold text-gray-900 tabular-nums">{gruposClientes.vencidos.pagaram}</span>
                      <span className="text-gray-400 tabular-nums">/{gruposClientes.vencidos.total}</span>
                      <span className="text-gray-600"> vencidos</span>
                    </span>
                  </div>

                  <div className="flex items-baseline gap-2 pt-1 mt-0.5 border-t border-dashed border-gray-100">
                    <span className="text-sm font-bold text-gray-900 tabular-nums flex-shrink-0">{resumoDia.recebimentos}</span>
                    <span className="text-[10px] leading-tight min-w-0 text-gray-500">
                      recebimento{resumoDia.recebimentos === 1 ? '' : 's'}
                      {resumoDia.recebQuitacao > 0 && `, ${resumoDia.recebQuitacao} quitação${resumoDia.recebQuitacao > 1 ? 'ões' : ''}`}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-bold text-gray-900 tabular-nums flex-shrink-0">{resumoDia.parcelasTocadas}</span>
                    <span className="text-[10px] leading-tight min-w-0 text-gray-500">
                      parcela{resumoDia.parcelasTocadas === 1 ? '' : 's'}, {resumoDia.parcelasQuitadas} quitada{resumoDia.parcelasQuitadas === 1 ? '' : 's'}
                      {resumoDia.parcelasParciais > 0 && (
                        <span className="text-amber-600">, {resumoDia.parcelasParciais} em parte</span>
                      )}
                    </span>
                  </div>

                  {/* Crédito usado não é dinheiro novo — é crédito que o
                      cliente já tinha sendo consumido, e é a razão de
                      `valor_recebido_dia` ser `valor_pago_atual − credito_usado`.
                      Só aparece quando houve, para não virar linha morta. */}
                  {resumoDia.creditoUsado > 0 && mostrarCredito && (
                    <p className="text-[10px] text-violet-600 leading-tight">
                      {formatarMoeda(resumoDia.creditoUsado)} pagos com crédito
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-2 pt-2 border-t border-gray-100 text-xs">
                {/* Esperado saiu daqui: ele é só das parcelas do dia e já está
                    na linha da meta, acima. Ficar ao lado de um "Recebido" que
                    é TOTAL era a mistura que inflava a leitura — o par parecia
                    comparável e não era. */}
                <div className="flex justify-between col-span-2">
                  <span className="text-gray-500">Recebido no dia (total)</span>
                  <span className="font-semibold text-green-600 tabular-nums">{formatarMoeda(liquidacao.valor_recebido_dia)}</span>
                </div>
                {(resumoDia.recebidoVencidas > 0 || resumoDia.recebidoFuturas > 0) && (
                  <p className="col-span-2 -mt-0.5 text-[10px] text-gray-400 leading-tight">
                    {resumoDia.recebidoVencidas > 0 && <>{formatarMoeda(resumoDia.recebidoVencidas)} de parcelas vencidas</>}
                    {resumoDia.recebidoVencidas > 0 && resumoDia.recebidoFuturas > 0 && ' · '}
                    {/* Futuras vêm de quitação: o cliente pagou parcelas que
                        ainda não venceram, então o dinheiro é real e a meta do
                        dia não o espera. */}
                    {resumoDia.recebidoFuturas > 0 && <>{formatarMoeda(resumoDia.recebidoFuturas)} de futuras (quitação)</>}
                  </p>
                )}
                {/* Cliente e parcela saíram daqui: estão na rosca e na cadeia
                    acima. Este bloco é só DINHEIRO, e é por isso que ele e a
                    cadeia não competem mais pela mesma leitura.

                    Os acumuladores `clientes_pagos`, `pagamentos_pagos` e
                    `pagamentos_nao_pagos` deixaram de ser lidos: o primeiro
                    fica em 0 nos dias de importação e o último é cópia de
                    `clientes_iniciais` em 626 das 721 liquidações fechadas.
                    A rosca conta os pagamentos vivos. Ver `ResumoDia`. */}
                <div className="flex justify-between">
                  <span className="text-gray-500 flex items-center gap-1"><Banknote className="w-3 h-3" />Dinheiro</span>
                  <span className="font-semibold text-emerald-600 tabular-nums">{formatarMoeda(liquidacao.valor_dinheiro)}</span>
                </div>
                <div className="flex justify-between col-span-2">
                  <span className="text-gray-500 flex items-center gap-1"><CreditCard className="w-3 h-3" />Transferência</span>
                  <span className="font-semibold text-sky-600 tabular-nums">{formatarMoeda(liquidacao.valor_transferencia)}</span>
                </div>
              </div>
            </div>

            {/* Card Movimentos (Empréstimos + Despesas + Microseguro) */}
            <div className="bg-white rounded-lg border border-gray-200">
              <div className="px-3 py-2 border-b border-gray-100 flex items-center gap-2">
                <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wide">Movimentos do Dia</h3>
              </div>
              <div className="divide-y divide-gray-100">
                <button onClick={() => { setBuscaCobrancas(''); setModalCobrancas(true); }} className="w-full px-3 py-2.5 hover:bg-emerald-50/50 transition-colors flex items-center gap-2 text-left">
                  <div className="w-7 h-7 bg-emerald-50 rounded-md flex items-center justify-center flex-shrink-0">
                    <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-500 uppercase font-semibold">Cobranças</p>
                    {/* SEM contagem aqui, de propósito. Este card é sobre DINHEIRO;
                        a contagem vive na Meta do Dia, em "Parcelas pagas".
                        Ter duas contagens na mesma tela — 20 cobranças e 34
                        parcelas — fazia o leitor procurar a conta que ligasse
                        uma à outra, e não existe conta: uma cobrança pode
                        quitar várias parcelas. O número de operações continua
                        no detalhe, que é onde ele quer dizer alguma coisa. */}
                    <p className="text-[10px] text-gray-400">ver detalhe</p>
                  </div>
                  <span className="text-sm font-bold text-emerald-700 tabular-nums">{formatarMoeda(cobrancasDia.total)}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" />
                </button>
                <button onClick={() => setModalEmprestimos(true)} className="w-full px-3 py-2.5 hover:bg-green-50/50 transition-colors flex items-center gap-2 text-left">
                  <div className="w-7 h-7 bg-green-50 rounded-md flex items-center justify-center flex-shrink-0">
                    <DollarSign className="w-3.5 h-3.5 text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-500 uppercase font-semibold">Empréstimos</p>
                    <p className="text-[10px] text-gray-400">{liquidacao.qtd_emprestimos_dia} emp.{(liquidacao.total_juros_dia ?? 0) > 0 && ` · juros ${formatarMoeda(liquidacao.total_juros_dia)}`}</p>
                  </div>
                  <span className="text-sm font-bold text-green-700 tabular-nums">{formatarMoeda(liquidacao.total_emprestado_dia)}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" />
                </button>
                <button onClick={() => setModalDespesas(true)} className="w-full px-3 py-2.5 hover:bg-red-50/50 transition-colors flex items-center gap-2 text-left">
                  <div className="w-7 h-7 bg-red-50 rounded-md flex items-center justify-center flex-shrink-0">
                    <Receipt className="w-3.5 h-3.5 text-red-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-500 uppercase font-semibold">Despesas</p>
                    <p className="text-[10px] text-gray-400">{liquidacao.qtd_despesas_dia} lanç.</p>
                  </div>
                  <span className="text-sm font-bold text-red-700 tabular-nums">{formatarMoeda(liquidacao.total_despesas_dia)}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" />
                </button>
                <button onClick={() => setModalReceitas(true)} className="w-full px-3 py-2.5 hover:bg-green-50/50 transition-colors flex items-center gap-2 text-left">
                  <div className="w-7 h-7 bg-green-50 rounded-md flex items-center justify-center flex-shrink-0">
                    <TrendingUp className="w-3.5 h-3.5 text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-500 uppercase font-semibold">Receitas</p>
                    <p className="text-[10px] text-gray-400">{receitasDia.qtd} lanç.</p>
                  </div>
                  <span className="text-sm font-bold text-green-700 tabular-nums">{formatarMoeda(receitasDia.total)}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" />
                </button>
                <button onClick={() => setModalMicroseguros(true)} className="w-full px-3 py-2.5 hover:bg-teal-50/50 transition-colors flex items-center gap-2 text-left">
                  <div className="w-7 h-7 bg-teal-50 rounded-md flex items-center justify-center flex-shrink-0">
                    <Shield className="w-3.5 h-3.5 text-teal-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-gray-500 uppercase font-semibold">Microseguro</p>
                    <p className="text-[10px] text-gray-400">{liquidacao.qtd_microseguros_dia} cont.</p>
                  </div>
                  <span className="text-sm font-bold text-teal-700 tabular-nums">{formatarMoeda(liquidacao.total_microseguro_dia)}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" />
                </button>
              </div>
            </div>
          </div>

          {/* COLUNA DIREITA (visualmente esquerda agora) — CLIENTES */}
          <div className="bg-white rounded-lg border border-gray-200 flex flex-col min-h-0 min-w-0 overflow-hidden lg:order-1">
            {/* Cabeçalho com filtros + busca */}
            <div className="px-3 py-2.5 border-b border-gray-200 flex-shrink-0">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-gray-900">Clientes do Dia</h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setOrdenacao(o => o === 'ROTA' ? 'ALFABETICA' : 'ROTA')}
                    title={ordenacao === 'ROTA' ? 'Ordenado pela rota — clique para alfabética' : 'Ordenado por nome — clique para ordem da rota'}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                  >
                    {ordenacao === 'ROTA'
                      ? <><ListOrdered className="w-3.5 h-3.5" />Rota</>
                      : <><ArrowDownAZ className="w-3.5 h-3.5" />A-Z</>}
                  </button>
                  <span className="text-xs text-gray-500">{clientesOrdenados.length} de {contagens.todos}</span>
                </div>
              </div>
              {/* Escopo da lista. Deixa explícito que "carregados" inclui os
                  atrasados de outros dias, que não entram em clientes_iniciais. */}
              <div className="flex items-center gap-1 mb-2 p-0.5 bg-gray-100 rounded-lg w-fit">
                <button
                  onClick={() => setEscopoLista('DIA')}
                  title="Somente clientes com parcela vencendo na data desta liquidação"
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    escopoLista === 'DIA' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
                  }`}
                >
                  Do dia <span className="text-gray-400">({totaisEscopo.doDia})</span>
                </button>
                <button
                  onClick={() => setEscopoLista('CARREGADOS')}
                  title="Inclui os atrasados de dias anteriores que também vão para a rota"
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    escopoLista === 'CARREGADOS' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-800'
                  }`}
                >
                  Carregados <span className="text-gray-400">({totaisEscopo.carregados})</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                <ChipFiltro label="Todos" qtd={contagens.todos} ativo={filtroLista === 'TODOS'} onClick={() => setFiltroLista('TODOS')} cor="blue" />
                <ChipFiltro label="Pagos" qtd={contagens.pagos} ativo={filtroLista === 'PAGOS'} onClick={() => setFiltroLista('PAGOS')} cor="green" />
                {/* Parcial entre Pagos e Não Pagos, em âmbar, porque é onde ele
                    está: recebeu dinheiro e segue devendo. Pedido do Julio em
                    12/10/2026 — antes esses clientes contavam como Não Pagos. */}
                <ChipFiltro label="Parciais" qtd={contagens.parciais} ativo={filtroLista === 'PARCIAIS'} onClick={() => setFiltroLista('PARCIAIS')} cor="amber" />
                <ChipFiltro label="Não Pagos" qtd={contagens.naoPagos} ativo={filtroLista === 'NAO_PAGOS'} onClick={() => setFiltroLista('NAO_PAGOS')} cor="red" />
                <ChipFiltro label="Novos" qtd={contagens.novos} ativo={filtroLista === 'NOVOS'} onClick={() => setFiltroLista('NOVOS')} cor="emerald" />
                <ChipFiltro label="Renov." qtd={contagens.renovados} ativo={filtroLista === 'RENOVADOS'} onClick={() => setFiltroLista('RENOVADOS')} cor="blue2" />
                <ChipFiltro label="Reneg." qtd={contagens.renegociados} ativo={filtroLista === 'RENEGOCIADOS'} onClick={() => setFiltroLista('RENEGOCIADOS')} cor="purple" />
                <ChipFiltro label="Quitados" qtd={contagens.quitados} ativo={filtroLista === 'QUITADOS'} onClick={() => setFiltroLista('QUITADOS')} cor="teal" />
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Buscar cliente..."
                  value={buscaCliente}
                  onChange={(e) => setBuscaCliente(e.target.value)}
                  className="w-full pl-8 pr-8 py-1.5 text-xs border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                {buscaCliente && (
                  <button onClick={() => setBuscaCliente('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Lista scrollável */}
            <div className="flex-1 overflow-y-auto">
              {clientesOrdenados.length > 0 ? (
                <div className="divide-y divide-gray-100">
                  {clientesOrdenados.map(({ cliente, evento }) => {
                    const notasInfo = notasClientes.get(cliente.cliente_id);
                    const temNotasLiquidacao = (notasInfo?.liquidacao || 0) > 0;
                    const isCancelado = evento?.tipo === 'CANCELADO';
                    return (
                      <div
                        key={cliente.cliente_id}
                        className={`px-3 py-2 hover:bg-blue-50/50 transition-colors cursor-pointer ${isCancelado ? 'bg-gray-50' : ''}`}
                        onClick={() => handleAbrirModalCliente(cliente)}
                      >
                        <div className="flex items-center gap-2.5">
                          <div className={`relative w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium flex-shrink-0 overflow-hidden ${getCorAvatar(evento)}`}>
                            <span>{cliente.nome?.charAt(0) || '?'}</span>
                            {fotosClientes.get(cliente.cliente_id) && (
                              <img
                                src={fotosClientes.get(cliente.cliente_id)!}
                                alt={cliente.nome}
                                className="absolute inset-0 w-full h-full object-cover"
                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className={`text-sm font-medium truncate ${isCancelado ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{cliente.nome}</span>
                              {isLiquidacaoReaberta && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleResetarCliente(cliente); }}
                                  disabled={resetandoId === cliente.cliente_id}
                                  title="Desfaz TUDO o que este cliente fez neste dia (pagamentos, quitações, empréstimos, microseguros)"
                                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 flex-shrink-0"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  {resetandoId === cliente.cliente_id ? 'Resetando…' : 'Resetar'}
                                </button>
                              )}
                              {temNotasLiquidacao && (
                                <button onClick={(e) => { e.stopPropagation(); setModalNotasCliente({ aberto: true, clienteId: cliente.cliente_id, clienteNome: cliente.nome }); }} className="text-[10px] flex items-center gap-0.5 text-amber-600 hover:text-amber-700 flex-shrink-0">
                                  <MessageSquare className="w-3 h-3" />
                                  {notasInfo?.liquidacao}
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] mt-0.5">
                              <MascaraEvento evento={evento} cliente={cliente} />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 text-center text-gray-500 text-sm">
                  {buscaCliente ? `Nenhum cliente encontrado para "${buscaCliente}"` : 'Nenhum cliente nesta categoria'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAIS */}
      <ModalAbrirLiquidacao isOpen={modalAbrir} onClose={() => setModalAbrir(false)} onConfirmar={handleAbrirLiquidacao} loading={loadingAcao} saldoSugerido={saldoConta} />
      <ModalDiasPulados
        isOpen={modalDiasPulados}
        onClose={() => { setModalDiasPulados(false); setCaixaInicialPendente(null); }}
        onConfirmar={() => { if (caixaInicialPendente !== null) abrirLiquidacaoEfetivamente(caixaInicialPendente); }}
        diasPulados={proximaInfo.diasPulados}
        dataProxima={proximaInfo.dataProxima}
      />

      {/* Pedido de abertura pendente para outro dia.
          Aparece só quando o admin vai abrir um dia DIFERENTE do que o
          vendedor pediu — é ali que o pedido vira contradição e precisa de
          decisão, em vez de ficar pendente para sempre. */}
      {modalSolicConflito && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => !loadingAcao && setModalSolicConflito(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
            <div className="flex items-center gap-3 px-6 py-4 border-b">
              <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900">Solicitação de abertura pendente</h3>
                <p className="text-xs text-gray-500">Decida antes de abrir: cancelar não abre o dia</p>
              </div>
            </div>

            <div className="px-6 py-4 overflow-y-auto space-y-2">
              {solicConflito.map((sol: any) => (
                <div key={sol.id} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-900">
                      {sol.data_solicitada ? String(sol.data_solicitada).substring(0, 10).split('-').reverse().join('/') : '—'}
                    </span>
                    {sol.vencida && (
                      <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                        vencida
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    {sol.vendedor_nome || 'Vendedor'}
                    {sol.motivo_solicitacao ? ` · ${sol.motivo_solicitacao}` : ''}
                  </p>
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t flex gap-3">
              <button
                onClick={() => setModalSolicConflito(false)}
                disabled={loadingAcao}
                className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={rejeitarSolicitacoesEAbrir}
                disabled={loadingAcao}
                className="flex-1 px-4 py-2.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {loadingAcao ? 'Abrindo…' : 'Rejeitar e abrir'}
              </button>
            </div>
          </div>
        </div>
      )}
      <ModalFecharLiquidacao isOpen={modalFechar} onClose={() => setModalFechar(false)} onConfirmar={handleFecharLiquidacao} loading={loadingAcao} liquidacao={liquidacao} />

      {modalPendencias && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => !loadingAcao && setModalPendencias(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
            <div className="flex items-center gap-3 px-6 py-4 border-b">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-gray-900">Solicitações abertas</h2>
                <p className="text-sm text-gray-500">Há solicitações desta rota ainda em aberto</p>
              </div>
            </div>

            <div className="px-6 py-4 overflow-y-auto">
              <p className="text-sm text-gray-600 mb-3">
                {pendenciasEncerramento.some((p: any) => p.bloqueia)
                  ? <>Há solicitações <strong>pendentes</strong> nesta rota. O dia só fecha depois que elas forem aprovadas ou rejeitadas em Liberações, ou cancelando todas.</>
                  : <>Há autorizações <strong>aprovadas e ainda não usadas</strong>. Você pode encerrar o dia e elas continuam valendo, ou cancelar todas.</>}
              </p>
              <div className="space-y-2">
                {pendenciasEncerramento.map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800">
                        {TIPO_SOLICITACAO_LABELS?.[p.tipo_solicitacao] || p.tipo_solicitacao}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {p.cliente_nome || ''}{p.data_solicitada ? ` · ${new Date(p.data_solicitada + 'T12:00:00').toLocaleDateString('pt-BR')}` : ''}{p.valor != null ? ` · ${formatarMoeda(Number(p.valor))}` : ''}
                      </p>
                    </div>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded flex-shrink-0 ${p.bloqueia ? 'text-amber-700 bg-amber-50' : 'text-emerald-700 bg-emerald-50'}`}>
                      {p.bloqueia ? 'Pendente' : 'Aprovada'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2 px-6 py-4 border-t">
              <button
                onClick={() => setModalPendencias(false)}
                disabled={loadingAcao}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Voltar
              </button>
              {!pendenciasEncerramento.some((p: any) => p.bloqueia) && (
                <button
                  onClick={() => executarFechamento(observacoesFechamento)}
                  disabled={loadingAcao}
                  className="flex-1 px-4 py-2.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {loadingAcao ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Encerrar e manter
                </button>
              )}
              <button
                onClick={handleCancelarPendenciasEEncerrar}
                disabled={loadingAcao}
                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loadingAcao ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Cancelar todas
              </button>
            </div>
          </div>
        </div>
      )}
      <ModalReabrirLiquidacao isOpen={modalReabrir} onClose={() => setModalReabrir(false)} onConfirmar={handleReabrirLiquidacao} loading={loadingAcao} dataLiquidacao={diaOperacional(liquidacao)} diaPosteriorAberto={diaPosteriorAberto} />
      <ModalExtratoLiquidacao
        isOpen={modalExtrato}
        onClose={() => setModalExtrato(false)}
        liquidacao={liquidacao}
        rotaNome={rota?.nome || ''}
        vendedorNome={vendedor?.nome}
        empresaNome={empresaNome}
        // estorno de quitação pelo extrato (27/11/2026): o dia mudou, a tela recarrega
        onDiaAlterado={() => { if (liquidacao && rota) carregarDadosLiquidacao(liquidacao, rota.id, { forcar: true }); }}
      />
      <ModalDetalhesCliente isOpen={modalClienteAberto} onClose={() => { setModalClienteAberto(false); setClienteSelecionado(null); }} cliente={clienteSelecionado} />

      {liquidacao && rota && vendedor && (
        <ModalNotasCliente
          isOpen={modalNotasCliente.aberto}
          onClose={() => setModalNotasCliente({ aberto: false, clienteId: '', clienteNome: '' })}
          clienteId={modalNotasCliente.clienteId}
          clienteNome={modalNotasCliente.clienteNome}
          rotaId={rota.id}
          empresaId={rota.empresa_id}
          vendedorId={vendedor.id}
          liquidacaoId={liquidacao.id}
          autorId={userId || ''}
          autorNome={profile?.nome || 'Administrador'}
          dataReferencia={diaOperacional(liquidacao)}
        />
      )}

      {liquidacao && rota && vendedor && (
        <ModalNotasLiquidacao
          isOpen={modalNotasLiquidacao}
          onClose={() => setModalNotasLiquidacao(false)}
          liquidacaoId={liquidacao.id}
          rotaId={rota.id}
          empresaId={rota.empresa_id}
          vendedorId={vendedor.id}
          autorId={userId || ''}
          autorNome={profile?.nome || 'Administrador'}
          autorTipo={profile?.tipo_usuario || 'ADMIN'}
          dataReferencia={diaOperacional(liquidacao)}
          clientes={clientesDia}
          onChanged={recarregarContagemNotas}
        />
      )}

      {liquidacao && (
        <>
          <ModalEmprestimos isOpen={modalEmprestimos} onClose={() => setModalEmprestimos(false)} liquidacaoId={liquidacao.id} totalFallback={liquidacao.total_emprestado_dia} qtdFallback={liquidacao.qtd_emprestimos_dia} />
          <ModalDespesas isOpen={modalDespesas} onClose={() => setModalDespesas(false)} liquidacaoId={liquidacao.id} totalFallback={liquidacao.total_despesas_dia} qtdFallback={liquidacao.qtd_despesas_dia} />
          <ModalMicroseguros isOpen={modalMicroseguros} onClose={() => setModalMicroseguros(false)} liquidacaoId={liquidacao.id} totalFallback={liquidacao.total_microseguro_dia} qtdFallback={liquidacao.qtd_microseguros_dia} />

          {/* Modal Receitas (autocontido) */}
          {modalReceitas && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50" onClick={() => setModalReceitas(false)} />
              <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
                <div className="flex items-center justify-between p-4 border-b border-gray-200">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <TrendingUp className="w-5 h-5 text-green-600" />
                      Receitas do Dia
                    </h2>
                    <p className="text-sm text-gray-500">{receitasDia.qtd} lançamento(s) · {formatarMoeda(receitasDia.total)}</p>
                  </div>
                  <button onClick={() => setModalReceitas(false)} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4">
                  {receitasDia.itens.length > 0 ? (
                    <div className="space-y-2">
                      {receitasDia.itens.map((r: any) => (
                        <div key={r.id} className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-gray-100 hover:bg-gray-50">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 truncate">{r.descricao || r.categoria}</p>
                            <p className="text-[11px] text-gray-400">
                              {r.categoria}{r.forma_pagamento ? ` · ${r.forma_pagamento}` : ''}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-green-700 tabular-nums whitespace-nowrap">{formatarMoeda(Number(r.valor || 0))}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500 text-sm">
                      <TrendingUp className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                      Nenhuma receita lançada nesta liquidação
                    </div>
                  )}
                </div>
                {receitasDia.itens.length > 0 && (
                  <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between">
                    <span className="text-sm text-gray-500">Total</span>
                    <span className="text-base font-bold text-green-700 tabular-nums">{formatarMoeda(receitasDia.total)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Modal Ajustes de Saldo (autocontido) */}
          {modalAjustes && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50" onClick={() => setModalAjustes(false)} />
              <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
                <div className="flex items-center justify-between p-4 border-b border-gray-200">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5 text-amber-600" />
                      Ajustes de Saldo
                    </h2>
                    <p className="text-sm text-gray-500">{ajustesDia.qtd} ajuste(s) · líquido {formatarMoeda(ajustesDia.total)}</p>
                  </div>
                  <button onClick={() => setModalAjustes(false)} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4">
                  {ajustesDia.itens.length > 0 ? (
                    <div className="space-y-2">
                      {ajustesDia.itens.map((a: any) => {
                        const v = Number(a.valor || 0);
                        const negativo = v < 0;
                        return (
                          <div key={a.id} className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-gray-100 hover:bg-gray-50">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-900 truncate">{a.descricao || a.categoria}</p>
                              {a.observacoes && <p className="text-[11px] text-gray-400 truncate">{a.observacoes}</p>}
                            </div>
                            <span className={`text-sm font-bold tabular-nums whitespace-nowrap ${negativo ? 'text-red-700' : 'text-green-700'}`}>
                              {!negativo && '+'}{formatarMoeda(v)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500 text-sm">
                      <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                      Nenhum ajuste nesta liquidação
                    </div>
                  )}
                </div>
                {ajustesDia.itens.length > 0 && (
                  <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between">
                    <span className="text-sm text-gray-500">Impacto líquido no caixa</span>
                    <span className={`text-base font-bold tabular-nums ${ajustesDia.total < 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {ajustesDia.total > 0 && '+'}{formatarMoeda(ajustesDia.total)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Modal Cobranças (autocontido) */}
          {modalCobrancas && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/50" onClick={() => setModalCobrancas(false)} />
              <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
                <div className="flex items-center justify-between p-4 border-b border-gray-200">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <Banknote className="w-5 h-5 text-emerald-600" />
                      Cobranças do Dia
                    </h2>
                    <p className="text-sm text-gray-500">{cobrancasDia.qtd} cobrança(s) · {formatarMoeda(cobrancasDia.total)}</p>
                  </div>
                  <button onClick={() => setModalCobrancas(false)} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {/* Busca pelo nome do cliente: sem acento nem maiúscula ("joao"
                    acha "João"), filtra enquanto digita. */}
                {cobrancasDia.itens.length > 0 && (
                  <div className="px-4 pt-3">
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="busca-cobrancas-dia"
                        type="text"
                        autoFocus
                        value={buscaCobrancas}
                        onChange={(e) => setBuscaCobrancas(e.target.value)}
                        placeholder="Buscar cliente..."
                        className="w-full pl-9 pr-9 py-2 rounded-lg border border-gray-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                      />
                      {buscaCobrancas && (
                        <button
                          onClick={() => setBuscaCobrancas('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                          aria-label="Limpar busca"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div className="flex-1 overflow-y-auto p-4">
                  {cobrancasDia.itens.length > 0 ? (
                    <div className="space-y-3">
                      {(() => {
                        const semAcento = (s: string) =>
                          s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
                        const termo = semAcento(buscaCobrancas);
                        // Agrupar por cliente (chave: emprestimo_id, senão cliente_nome)
                        const grupos: { chave: string; nome: string; itens: any[] }[] = [];
                        const idx: Record<string, number> = {};
                        cobrancasDia.itens
                          .filter((c: any) => !termo || semAcento(String(c.cliente_nome || c.descricao || '')).includes(termo))
                          .forEach((c: any) => {
                          const chave = c.ref_emprestimo_id || c.cliente_nome || c.id;
                          if (idx[chave] === undefined) {
                            idx[chave] = grupos.length;
                            grupos.push({ chave, nome: c.cliente_nome || c.descricao || 'Cobrança', itens: [] });
                          }
                          grupos[idx[chave]].itens.push(c);
                        });
                        // Ordena parcelas dentro do grupo por número
                        grupos.forEach(g => g.itens.sort((a, b) => (a.numero_parcela || 0) - (b.numero_parcela || 0)));

                        if (grupos.length === 0) {
                          return (
                            <p className="text-center py-6 text-sm text-gray-500">
                              Nenhuma cobrança de cliente com &quot;{buscaCobrancas.trim()}&quot;.
                            </p>
                          );
                        }

                        return grupos.map((g) => {
                          const totalGrupo = g.itens.reduce((s, c) => s + Number(c.valor || 0), 0);
                          const varias = g.itens.length > 1;
                          return (
                            <div key={g.chave} className="rounded-lg border border-gray-200 overflow-hidden">
                              {/* Cabeçalho do cliente */}
                              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-gray-50">
                                <p className="text-sm font-semibold text-gray-900 truncate">{g.nome}</p>
                                {varias && (
                                  <span className="text-xs text-gray-500 flex-shrink-0">
                                    {g.itens.length} parcelas · {formatarMoeda(totalGrupo)}
                                  </span>
                                )}
                              </div>
                              {/* Parcelas do cliente */}
                              <div className="divide-y divide-gray-100">
                                {g.itens.map((c: any) => (
                                  <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-gray-50">
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm text-gray-800">
                                        {c.numero_parcela
                                          ? <>Parcela {c.numero_parcela}{c.total_parcelas ? `/${c.total_parcelas}` : ''}</>
                                          : (c.descricao || 'Cobrança')}
                                      </p>
                                      {/* + hora do registro, no fuso da rota (Julio, 14/12/2026) */}
                                      <p className="text-[11px] text-gray-400">
                                        {c.forma_pagamento || 'Dinheiro'}{c.created_at ? ` · ${formatarHora(c.created_at)}` : ''}
                                      </p>
                                      {/* Quitação de várias parcelas = UM lançamento sem ref_parcela_id. O estorno
                                          por parcela recusa; desde 27/11/2026 o caminho é "Estornar quitação"
                                          (fn_estornar_quitacao), com o dia aberto ou reaberto. Sem dia aberto, ou sem
                                          ser admin, fica o aviso (16/11/2026). */}
                                      {!c.ref_parcela_id && !(diaAbertoOuReaberto && podeEstornarQuitacao) && (
                                        <p className="mt-1 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                          Recebimento de várias parcelas: não se estorna por parcela.{' '}
                                          {diaAbertoOuReaberto
                                            ? 'Um administrador pode estornar a quitação inteira aqui.'
                                            : 'Para desfazê-lo, reabra o dia e use "Estornar quitação" aqui.'}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0">
                                      <span className="text-sm font-bold text-emerald-700 tabular-nums whitespace-nowrap">{formatarMoeda(Number(c.valor || 0))}</span>
                                      {!c.ref_parcela_id && diaAbertoOuReaberto && podeEstornarQuitacao && (
                                        <button
                                          onClick={() => handleEstornarQuitacao(c)}
                                          disabled={estornandoId === c.id}
                                          className="px-2 py-1 rounded-lg text-xs font-medium text-violet-800 bg-violet-50 hover:bg-violet-100 border border-violet-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                                          title="Estornar a quitação inteira"
                                        >
                                          {estornandoId === c.id
                                            ? <Loader2 className="w-4 h-4 animate-spin" />
                                            : 'Estornar quitação'}
                                        </button>
                                      )}
                                      {c.ref_parcela_id && (
                                        <button
                                          onClick={() => handleEstornarCobranca(c)}
                                          disabled={estornandoId === c.id}
                                          className="p-1.5 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                          title="Estornar pagamento"
                                        >
                                          {estornandoId === c.id
                                            ? <Loader2 className="w-4 h-4 animate-spin" />
                                            : <RotateCcw className="w-4 h-4" />}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500 text-sm">
                      <Banknote className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                      Nenhuma cobrança registrada nesta liquidação
                    </div>
                  )}
                </div>
                {cobrancasDia.itens.length > 0 && (
                  <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between">
                    <span className="text-sm text-gray-500">Total recebido</span>
                    <span className="text-base font-bold text-emerald-700 tabular-nums">{formatarMoeda(cobrancasDia.total)}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {rota && (
        <ModalCalendarioLiquidacao
          isOpen={mostrarCalendario}
          onClose={() => setMostrarCalendario(false)}
          rotaId={rota.id}
          rotaNome={rota.nome}
          liquidacoesMes={liquidacoesMes}
          dataSelecionada={dataSelecionada}
          onSelecionarData={(data) => setDataSelecionada(data)}
          onMesChange={handleMesChange}
          onConfirmar={handleConfirmarDataCalendario}
          loading={loadingCalendario}
        />
      )}
    </div>
  );
}

// =====================================================
// COMPONENTES AUXILIARES DE RENDER
// =====================================================

function ChipFiltro({
  label, qtd, ativo, onClick, cor,
}: {
  label: string;
  qtd: number;
  ativo: boolean;
  onClick: () => void;
  cor: 'blue' | 'green' | 'amber' | 'red' | 'emerald' | 'blue2' | 'purple' | 'teal';
}) {
  const desabilitado = qtd === 0;
  const coresAtivas: Record<string, string> = {
    blue: 'bg-blue-600 text-white border-blue-600',
    green: 'bg-green-600 text-white border-green-600',
    amber: 'bg-amber-500 text-white border-amber-500',
    red: 'bg-red-600 text-white border-red-600',
    emerald: 'bg-emerald-600 text-white border-emerald-600',
    blue2: 'bg-blue-500 text-white border-blue-500',
    purple: 'bg-purple-600 text-white border-purple-600',
    teal: 'bg-teal-600 text-white border-teal-600',
  };
  const coresInativas: Record<string, string> = {
    blue: 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50',
    green: 'bg-white text-green-700 border-green-200 hover:bg-green-50',
    amber: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50',
    red: 'bg-white text-red-700 border-red-200 hover:bg-red-50',
    emerald: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50',
    blue2: 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50',
    purple: 'bg-white text-purple-700 border-purple-200 hover:bg-purple-50',
    teal: 'bg-white text-teal-700 border-teal-200 hover:bg-teal-50',
  };
  return (
    <button
      onClick={onClick}
      disabled={desabilitado}
      className={`px-2 py-0.5 rounded-md border text-[10px] font-medium transition-colors flex items-center gap-1 ${
        desabilitado
          ? 'bg-gray-50 text-gray-300 border-gray-200 cursor-not-allowed'
          : ativo
            ? coresAtivas[cor]
            : coresInativas[cor]
      }`}
    >
      <span>{label}</span>
      <span className={`px-1 rounded-full text-[9px] font-bold ${
        desabilitado ? 'bg-gray-100' : ativo ? 'bg-white/20' : 'bg-gray-100'
      }`}>
        {qtd}
      </span>
    </button>
  );
}

function MascaraEvento({ evento, cliente }: { evento?: EventoCliente; cliente: ClienteDoDia }) {
  if (!evento) {
    return (
      <span className="text-gray-400">
        Parcela {cliente.numero_parcela}/{cliente.numero_parcelas} · {formatarMoeda(cliente.valor_parcela)}
      </span>
    );
  }
  if (evento.tipo === 'QUITADO') {
    const n = evento.parcelasQuitadasDia || 0;
    return <span className="text-emerald-700 font-medium inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />
      {n > 0 ? `Quitou ${n} parcela${n === 1 ? '' : 's'}` : 'Quitou empréstimo'} · {formatarMoeda(evento.valorPago || 0)}
    </span>;
  }
  if (evento.tipo === 'CANCELADO') return <span className="text-gray-500 font-medium inline-flex items-center gap-1"><Ban className="w-3.5 h-3.5" />Empréstimo cancelado · {formatarMoeda(evento.valorEmprestimo || 0)}</span>;
  if (evento.tipo === 'NOVO') return <span className="text-emerald-700 font-medium inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Novo empréstimo · {formatarMoeda(evento.valorEmprestimo || 0)} em {evento.numeroParcelasEmprestimo}x</span>;
  if (evento.tipo === 'RENOVACAO') return <span className="text-blue-700 font-medium inline-flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" />Renovação · {formatarMoeda(evento.valorEmprestimo || 0)} em {evento.numeroParcelasEmprestimo}x</span>;
  if (evento.tipo === 'RENEGOCIACAO') return <span className="text-purple-700 font-medium inline-flex items-center gap-1"><Undo2 className="w-3.5 h-3.5" />Renegociação · {formatarMoeda(evento.valorEmprestimo || 0)} em {evento.numeroParcelasEmprestimo}x</span>;
  // Parcial tem COR PRÓPRIA — âmbar, nem o verde de pago nem o vermelho de não
  // pago, porque não é nenhum dos dois. E mostra o valor DO DIA mais o que
  // ficou faltando: formato escolhido pelo Mauricio em 01/11/2026.
  //
  // O "de $ X" do total da parcela ficou de fora de propósito. O Julio o
  // sugeriu, mas ele engana quando o cliente já pagou em dias anteriores: o
  // lucas bezerra pagou 110,00 numa parcela de 540,00 da qual já havia pago
  // 220,00 — "110,00 de 540,00" faria parecer que faltam 430,00 quando
  // faltam 210,00.
  if (evento.tipo === 'PAGOU_PARCIAL') {
    const comParcela = evento.numeroParcelaPaga != null && evento.totalParcelas != null;
    return <span className="text-amber-600 font-medium inline-flex items-center gap-1"><CircleDashed className="w-3.5 h-3.5" />
      Pagou parcialmente{comParcela ? ` ${evento.numeroParcelaPaga}/${evento.totalParcelas}` : ''} · {formatarMoeda(evento.valorPago || 0)}
      <span className="text-amber-700/70 font-normal">· falta {formatarMoeda(evento.valorFalta || 0)}</span>
    </span>;
  }
  if (evento.tipo === 'PAGOU') {
    const qtdParc = evento.parcelasPagas || 1;
    const txt = qtdParc > 1
      ? `${qtdParc} parcelas pagas · ${formatarMoeda(evento.valorPago || 0)}`
      : `Pagou parcela ${evento.numeroParcelaPaga}/${evento.totalParcelas} · ${formatarMoeda(evento.valorPago || 0)}`;
    return <span className="text-green-700 font-medium inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" />{txt}</span>;
  }
  if (evento.tipo === 'NAO_PAGOU') return <span className="text-red-600 font-medium inline-flex items-center gap-1"><X className="w-3.5 h-3.5" />Não pagou parcela {evento.numeroParcelaPaga}/{evento.totalParcelas}</span>;
  return null;
}

function getCorAvatar(evento?: EventoCliente): string {
  if (!evento) return 'bg-gray-100 text-gray-600';
  switch (evento.tipo) {
    case 'PAGOU': return 'bg-green-100 text-green-700';
    case 'PAGOU_PARCIAL': return 'bg-amber-100 text-amber-700';
    case 'NAO_PAGOU': return 'bg-red-100 text-red-700';
    case 'NOVO': return 'bg-emerald-100 text-emerald-700';
    case 'RENOVACAO': return 'bg-blue-100 text-blue-700';
    case 'RENEGOCIACAO': return 'bg-purple-100 text-purple-700';
    case 'QUITADO': return 'bg-teal-100 text-teal-700';
    case 'CANCELADO': return 'bg-gray-200 text-gray-500';
    default: return 'bg-gray-100 text-gray-600';
  }
}
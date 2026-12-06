'use client';

import { formatarDataHora as formatarDataHoraRegua, formatarDataHoraAno2, chaveDiaNoFuso, paraInstante } from '@/utils/dateFormat';
import { moeda } from '@/utils/moeda';
import { useState, useEffect, useCallback } from 'react';
import {
  X,
  User,
  Phone,
  Mail,
  MapPin,
  Building2,
  Calendar,
  FileText,
  CreditCard,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Clock,
  AlertCircle,
  CheckCircle,
  Loader2,
  Hash,
  Percent,
  TrendingUp,
  History,
  Edit3,
  UserPlus,
  Save,
  XCircle,
  MapPinned,
  Tag,
  Shield,
  Route,
  Camera,
  Upload,
  ShieldCheck,
  Banknote,
  Wallet,
  Ban,
  RotateCcw,
  Paperclip,
  Receipt,
} from 'lucide-react';
import { clientesService } from '@/services/clientes';
import { FotoClienteUpload, AvatarCliente } from '@/components/clientes/FotoClienteUpload';
import { AnexosCliente } from '@/components/clientes/AnexosCliente';
import { LightboxImagem } from '@/components/liquidacao/CardsFinanceiros';
import { CardEdicaoEmprestimo } from '@/components/emprestimos/CardEdicaoEmprestimo';
import { ModalQuitarEmprestimo } from '@/components/liquidacao/ModalQuitarEmprestimo';
import { ModalFichaEmprestimo } from '@/components/emprestimos/ModalFichaEmprestimo';
import { ModalSuspenderCliente } from '@/components/clientes/ModalSuspenderCliente';
import { usePermissaoModulo } from '@/hooks/usePermissaoModulo';
import { useUser } from '@/contexts/UserContext';
import type {
  Cliente,
  EmprestimoHistorico,
  ParcelaView,
  ClienteComTotais,
  Segmento,
  HistoricoCliente,
} from '@/types/clientes';
import { useTrabalhaCredito, useParcelasPorVisita } from '@/hooks/useTrabalhaCredito';
import { ListaVisitas } from '@/components/emprestimos/ListaVisitas';
import { parcelaDeValorUnico } from '@/utils/creditoEmTela';
import { erroDocumentoBr, fusoNoBrasil } from '@/utils/documento';

// =====================================================
// HELPERS
// =====================================================

/**
 * E-mail é opcional, mas quando preenchido tem de ter a forma nome@dominio.tld
 * (relato do Julio, 12/10/2026: aceitava "abc"). A mesma regra vive em
 * ModalNovaVenda e ModalDetalhesCliente — mudou num, muda no outro.
 */
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const emailInvalido = (v: string) => v.trim() !== '' && !EMAIL_OK.test(v.trim());

function formatarMoeda(valor: number): string {
  return moeda(valor || 0);
}

function formatarData(data: string): string {
  if (!data) return '-';
  return new Date(data + 'T00:00:00').toLocaleDateString('pt-BR');
}

// Timestamp do banco (UTC, às vezes sem fuso) -> fuso da rota.
function formatarDataHora(data: string): string {
  return formatarDataHoraRegua(data) || '-';
}

/**
 * A data de uma suspensão/reativação, como o usuário deve vê-la.
 *
 * `data_operacional` é 'YYYY-MM-DD' no fuso da EMPRESA e é a preferida —
 * parseada ao meio-dia local, porque à meia-noite o fuso do navegador
 * puxaria para o dia anterior. Sem ela (cliente sem rota de onde tirar o
 * fuso), cai no instante do registro, que é a verdade de auditoria.
 */
function dataDoMovimentoStatus(h: HistoricoCliente): string {
  if (h.data_operacional) {
    return new Date(h.data_operacional + 'T12:00:00').toLocaleDateString('pt-BR');
  }
  return formatarDataHora(h.registrado_em);
}

/** Nome de campo como o usuário o conhece, não como a coluna se chama. */
const ROTULO_CAMPO: Record<string, string> = {
  nome: 'Nome',
  documento: 'Documento',
  telefone_celular: 'Celular',
  telefone_fixo: 'Telefone fixo',
  email: 'E-mail',
  endereco: 'Endereço',
  endereco_comercial: 'Endereço comercial',
  segmento_id: 'Segmento',
  observacoes: 'Observações',
  foto_url: 'Foto',
  permite_emprestimo_adicional: 'Permite empréstimo adicional',
  permite_renegociacao: 'Permite renegociação',
  rotas_ids: 'Rotas',
};

/**
 * O valor como se lê. Id e URL viram "definido"/"removido": mostrar uuid
 * de segmento ou link de foto não informa nada a quem está conferindo o
 * cadastro, e ocupa a linha inteira.
 */
function valorLegivel(campo: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '(vazio)';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (Array.isArray(v)) return `${v.length} rota(s)`;
  if (campo === 'segmento_id' || campo === 'foto_url') return 'definido';
  const texto = String(v);
  return texto.length > 60 ? `${texto.slice(0, 60)}…` : texto;
}

/** Uma linha da vida do cadastro: criação, alteração de campo ou status. */
function LinhaHistoricoStatus({ h }: { h: HistoricoCliente }) {
  const suspensao = h.tipo === 'STATUS' && h.status_novo === 'SUSPENSO';
  const criacao = h.tipo === 'CRIACAO';

  const cor = suspensao
    ? 'bg-red-50 border-red-200'
    : h.tipo === 'STATUS'
      ? 'bg-green-50 border-green-200'
      : 'bg-gray-50 border-gray-200';

  const titulo = criacao
    ? 'Cadastro criado'
    : h.tipo === 'STATUS'
      ? (suspensao ? 'Suspenso' : `Reativado (${h.status_novo})`)
      : 'Cadastro alterado';

  const campos = h.tipo === 'CADASTRO' ? Object.entries(h.alteracoes || {}) : [];

  return (
    <div className={`flex gap-3 p-3 rounded-lg border ${cor}`}>
      <div className="flex-shrink-0 mt-0.5">
        {criacao ? <UserPlus className="w-4 h-4 text-gray-500" />
          : suspensao ? <Ban className="w-4 h-4 text-red-600" />
          : h.tipo === 'STATUS' ? <RotateCcw className="w-4 h-4 text-green-600" />
          : <Edit3 className="w-4 h-4 text-gray-500" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`text-sm font-semibold ${
            suspensao ? 'text-red-800' : h.tipo === 'STATUS' ? 'text-green-800' : 'text-gray-800'
          }`}>
            {titulo}
          </span>
          <span className="text-xs text-gray-500">{dataDoMovimentoStatus(h)}</span>
          {h.usuario_nome
            ? <span className="text-xs text-gray-500">por {h.usuario_nome}</span>
            : <span className="text-xs text-gray-400">sem usuário (importação)</span>}
        </div>

        {h.tipo === 'STATUS' && (
          h.motivo
            ? <p className="mt-1 text-sm text-gray-700 whitespace-pre-wrap break-words">{h.motivo}</p>
            : <p className="mt-1 text-xs text-gray-400 italic">Sem motivo informado.</p>
        )}

        {campos.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {campos.map(([campo, v]) => (
              <li key={campo} className="text-xs text-gray-700 break-words">
                <span className="font-medium">{ROTULO_CAMPO[campo] || campo}:</span>{' '}
                <span className="text-gray-500 line-through">{valorLegivel(campo, v?.de)}</span>
                {' → '}
                <span>{valorLegivel(campo, v?.para)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// =====================================================
// SUB-COMPONENTES
// =====================================================

function BadgeStatus({ status, tipo = 'emprestimo' }: { status: string; tipo?: 'emprestimo' | 'parcela' | 'cliente' }) {
  const configs: Record<string, Record<string, { bg: string; text: string; label: string }>> = {
    emprestimo: {
      ATIVO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Ativo' },
      QUITADO: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Quitado' },
      CANCELADO: { bg: 'bg-gray-100', text: 'text-gray-700', label: 'Cancelado' },
      VENCIDO: { bg: 'bg-red-100', text: 'text-red-700', label: 'Vencido' },
      RENEGOCIADO: { bg: 'bg-amber-100', text: 'text-amber-700', label: 'Renegociado' },
    },
    parcela: {
      PENDENTE: { bg: 'bg-yellow-100', text: 'text-yellow-700', label: 'Pendente' },
      PAGO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Pago' },
      PARCIAL: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Parcial' },
      VENCIDO: { bg: 'bg-red-100', text: 'text-red-700', label: 'Vencido' },
      CANCELADO: { bg: 'bg-gray-100', text: 'text-gray-700', label: 'Cancelado' },
    },
    cliente: {
      ATIVO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Ativo' },
      INATIVO: { bg: 'bg-gray-100', text: 'text-gray-700', label: 'Inativo' },
      SUSPENSO: { bg: 'bg-red-100', text: 'text-red-700', label: 'Suspenso' },
    },
  };

  const config = configs[tipo]?.[status] || { bg: 'bg-gray-100', text: 'text-gray-700', label: status };

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
      {config.label}
    </span>
  );
}

function ProgressBar({ percentual, cor = 'blue' }: { percentual: number; cor?: string }) {
  const cores: Record<string, string> = {
    blue: 'bg-blue-500',
    green: 'bg-green-500',
    red: 'bg-red-500',
    amber: 'bg-amber-500',
  };

  return (
    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
      <div
        className={`h-full ${cores[cor] || cores.blue} transition-all duration-500`}
        style={{ width: `${Math.min(percentual, 100)}%` }}
      />
    </div>
  );
}

function ItemInfo({ 
  icone: Icone, 
  label, 
  valor, 
  className = '' 
}: { 
  icone: React.ElementType; 
  label: string; 
  valor: string | number | undefined | null;
  className?: string;
}) {
  if (!valor && valor !== 0) return null;
  
  return (
    <div className={`flex items-start gap-3 p-4 bg-gray-50 rounded-xl ${className}`}>
      <Icone className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-500">{label}</p>
        <p className="font-medium text-gray-900 break-words">{valor}</p>
      </div>
    </div>
  );
}

// Toggle Switch Component
function Toggle({ 
  checked, 
  onChange, 
  disabled = false 
}: { 
  checked: boolean; 
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
        checked ? 'bg-blue-600' : 'bg-gray-300'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

// ── Padrão de exibição de pagamentos (ver PADRAO_exibicao_pagamentos.md) ──
// Mapeamento explícito de forma (corrige CREDITO virando "Transferência")
function rotuloFormaPagamento(forma?: string | null): string | null {
  switch (forma) {
    case 'DINHEIRO': return 'Dinheiro';
    case 'CREDITO': return 'Pago com crédito';
    case 'TRANSFERENCIA':
    case 'PIX': return 'Transferência';
    case 'IMPORTACAO': return 'Importado';
    default: return null;
  }
}

// Data 'YYYY-MM-DD' -> 'DD/MM/YY' sem new Date (evita shift de fuso)
function fmtDataCurta(s?: string | null): string {
  if (!s) return '';
  const p = s.slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0].slice(2)}` : '';
}

// Data/hora de um created_at (timestamp) -> 'DD/MM/YY, HH:MM'
function fmtDataHora(iso?: string | null): string {
  return formatarDataHoraAno2(iso);
}

// Pontualidade: compara data de pagamento x vencimento por COMPONENTES YYYY-MM-DD
// (nunca new Date(string) — shift de fuso). Retorna {texto, cor}.
function pontualidade(dataPagamento?: string | null, dataVencimento?: string | null):
  { texto: string; classe: string } | null {
  if (!dataPagamento || !dataVencimento) return null;
  const toNum = (s: string) => {
    const p = s.slice(0, 10).split('-');
    if (p.length !== 3) return null;
    return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  };
  const a = toNum(dataPagamento), b = toNum(dataVencimento);
  if (a == null || b == null) return null;
  const dias = Math.round((a - b) / 86400000);
  if (dias === 0) return { texto: 'No dia', classe: 'text-green-600' };
  if (dias > 0) return { texto: `${dias} ${dias === 1 ? 'dia' : 'dias'} de atraso`, classe: 'text-red-600' };
  const n = Math.abs(dias);
  return { texto: `${n} ${n === 1 ? 'dia' : 'dias'} antes`, classe: 'text-green-600' };
}

// Dia em que a parcela FICOU PAGA (Julio, 12/10/2026): o dia da liquidação
// do pagamento que completou o valor, somando os pagamentos vivos na ordem dos
// dias. Antes a pontualidade lia `emprestimo_parcelas.data_pagamento`, que é o
// ÚLTIMO toque na parcela — um crédito aplicado depois, ou o dinheiro a mais
// de outro dia, empurrava o atraso para frente (parcela 7 do Cristiano Pereira
// marcava 7 dias). E é o dia da LIQUIDAÇÃO, não o instante do registro: numa
// liquidação retroativa o dinheiro entra no dia operado (CLAUDE.md, "A
// liquidação é a régua do tempo"). Sem registro individual (importação), cai
// em `data_pagamento` da parcela. Não paga → null (sem pontualidade).
function diaQuitacao(parcela: any, ativos: any[]): string | null {
  if (parcela?.status !== 'PAGO') return null;
  const valorParcela = Number(parcela?.valor_parcela) || 0;
  const dia = (p: any) => (p.liq_data || p.data_pagamento || '').slice(0, 10);
  const ordenados = [...ativos]
    .filter((p) => dia(p))
    .sort((a, b) => dia(a).localeCompare(dia(b)) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  let soma = 0;
  for (const p of ordenados) {
    soma += Number(p.valor) || 0;
    if (soma >= valorParcela - 0.005) return dia(p);
  }
  return ordenados.length ? dia(ordenados[ordenados.length - 1]) : (parcela?.data_pagamento || null);
}

// Resumo da parcela a partir dos REGISTROS INDIVIDUAIS (não do agregado).
// totalPago = soma de valor_pago_total (inclui o que foi pago via crédito).
// dinheiro  = dinheiro real = valor_pago_total - crédito usado (não conta crédito).
function resumoPagamentosParcela(pags: any[] | undefined) {
  const ativos = (pags || []).filter((p) => !p.estornado);
  const totalPago = ativos.reduce((s, p) => s + (Number(p.valor) || 0), 0);
  const creditoUsado = ativos.reduce((s, p) => s + (Number(p.credito_usado) || 0), 0);
  const creditoGerado = ativos.reduce((s, p) => s + (Number(p.credito_gerado) || 0), 0);
  const dinheiro = totalPago - creditoUsado;
  return { ativos, temAtivos: ativos.length > 0, totalPago, dinheiro, creditoUsado, creditoGerado };
}

// Card de Empréstimo com parcelas já expandidas e botão quitar
function CardEmprestimo({
  emprestimo,
  expandido,
  onToggle,
  parcelas,
  carregandoParcelas,
  onRecarregar,
  onRenegociar,
  onQuitar,
  onFicha,
  podeQuitar = false,
  liquidacaoId,
  clienteNome,
  datasLiquidacao = {},
  totalPagoRealValor,
  pagamentosPorParcela = {},
  clienteIdAnexos = null,
  anexoAutorId = null,
  anexoAutorNome = null,
  atrasoParcelas = null,
  emAtraso,
}: {
  emprestimo: EmprestimoHistorico;
  expandido: boolean;
  onToggle: () => void;
  parcelas: ParcelaView[];
  carregandoParcelas: boolean;
  onRecarregar?: () => void;
  onRenegociar?: (emprestimoId: string) => void;
  onQuitar?: (emprestimoId: string, clienteNome: string) => void;
  /** Abre a ficha completa — mesma RPC e mesmos numeros da tela do app. */
  onFicha?: (emprestimoId: string) => void;
  podeQuitar?: boolean;
  liquidacaoId?: string;
  clienteNome?: string;
  datasLiquidacao?: Record<string, string>;
  totalPagoRealValor?: number;
  pagamentosPorParcela?: Record<string, any[]>;
  clienteIdAnexos?: string | null;
  anexoAutorId?: string | null;
  anexoAutorNome?: string | null;
  /** parcela_id -> atrasada, com o crédito parado abatido (fn_atraso_cliente). */
  atrasoParcelas?: Record<string, boolean> | null;
  /** O empréstimo tem parcela atrasada pela mesma régua. undefined = sem a leitura. */
  emAtraso?: boolean;
}) {
  // Um comprovante aberto por vez dentro do card.
  const [comprovanteAberto, setComprovanteAberto] = useState<string | null>(null);
  // Rota sem crédito à vista: o pagamento por crédito vira "adiantamento".
  const mostrarCredito = useTrabalhaCredito({ emprestimoId: emprestimo.emprestimo_id });
  // Rota com "Parcelas por visita" (04/12/2026): a lista abre em Visitas, e
  // Parcelas segue a um toque — é lá que estão comprovante e estornados.
  const porVisita = useParcelasPorVisita({ emprestimoId: emprestimo.emprestimo_id });
  const [vistaLista, setVistaLista] = useState<'visitas' | 'parcelas'>('visitas');
  const verVisitas = porVisita && vistaLista === 'visitas';
  const percentualPago = emprestimo.percentual_valor_pago || 0;
  const temParcelasPendentes = parcelas.length === 0 || parcelas.some(p => ['PENDENTE', 'PARCIAL', 'VENCIDO'].includes(p.status));
  const emprestimoAtivo = ['ATIVO', 'VENCIDO'].includes(emprestimo.emprestimo_status);
  const podeQuitarEmprestimo = podeQuitar && liquidacaoId && emprestimoAtivo;
  // O status gravado mente: o gatilho compara com CURRENT_DATE (UTC) e ignora
  // o crédito parado. Com a leitura de fn_atraso_cliente (30/11/2026), o selo
  // de VENCIDO sai dela — pagou a mais em outra parcela, não está atrasado.
  const statusEmprestimoExibido = emprestimoAtivo && emAtraso !== undefined
    ? (emAtraso ? 'VENCIDO' : 'ATIVO')
    : emprestimo.emprestimo_status;
  const statusParcelaExibido = (parcela: any): string => {
    const pid = parcela.id ?? parcela.parcela_id;
    if (!atrasoParcelas || ['PAGO', 'CANCELADO'].includes(parcela.status)) return parcela.status;
    if (!(pid in atrasoParcelas)) return parcela.status;
    if (atrasoParcelas[pid]) return 'VENCIDO';
    return (Number(parcela.valor_pago) || 0) > 0 ? 'PARCIAL' : 'PENDENTE';
  };
  
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden">
      {/* Header do Card */}
      <button
        onClick={onToggle}
        className="w-full p-4 bg-white hover:bg-gray-50 transition-colors flex items-center justify-between"
      >
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
            <CreditCard className="w-5 h-5 text-blue-600" />
          </div>
          <div className="text-left">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-900">
                {formatarMoeda(emprestimo.valor_principal)}
              </span>
              <BadgeStatus status={statusEmprestimoExibido} tipo="emprestimo" />
            </div>
            <p className="text-sm text-gray-500">
              {/* Depois de uma alteração com parcela paga, as parcelas têm dois
                  valores (06/12/2026): "14x de 70" não fecha nos 520. */}
              {formatarData(emprestimo.data_emprestimo)} • {parcelaDeValorUnico(emprestimo.numero_parcelas, Number(emprestimo.valor_parcela), Number(emprestimo.valor_total))
                ? `${emprestimo.numero_parcelas}x de ${formatarMoeda(emprestimo.valor_parcela)}`
                : `${emprestimo.numero_parcelas} parcelas · pendentes de ${formatarMoeda(emprestimo.valor_parcela)}`}
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-sm font-medium text-gray-900">{percentualPago.toFixed(0)}% pago</p>
            <p className="text-xs text-gray-500">
              {emprestimo.parcelas_pagas}/{emprestimo.numero_parcelas} parcelas
            </p>
          </div>
          {expandido ? (
            <ChevronUp className="w-5 h-5 text-gray-400" />
          ) : (
            <ChevronDown className="w-5 h-5 text-gray-400" />
          )}
        </div>
      </button>

      {/* Conteúdo Expandido */}
      {expandido && (
        <div className="border-t border-gray-200 bg-gray-50 p-4">
          {/* A ficha vale para QUALQUER empréstimo, inclusive quitado: é onde
              estão a linha do tempo, os estornos e a conferência das contas.
              Por isso o botão não depende de `podeQuitar` nem de dia aberto. */}
          {onFicha && (
            <div className="flex justify-end mb-3">
              <button
                type="button"
                onClick={() => onFicha(emprestimo.emprestimo_id)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
              >
                <FileText className="w-4 h-4" />
                Ver ficha completa
              </button>
            </div>
          )}

          {/* Resumo Financeiro */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="bg-white p-3 rounded-lg">
              <p className="text-xs text-gray-500">Valor Total</p>
              <p className="font-semibold text-gray-900">{formatarMoeda(emprestimo.valor_total)}</p>
            </div>
            <div className="bg-white p-3 rounded-lg">
              <p className="text-xs text-gray-500">Total Pago</p>
              <p className="font-semibold text-green-600">{formatarMoeda(totalPagoRealValor ?? emprestimo.total_pago_parcelas)}</p>
            </div>
            <div className="bg-white p-3 rounded-lg">
              <p className="text-xs text-gray-500">Saldo Restante</p>
              {/* `emprestimos.valor_saldo`, LÍQUIDO do crédito parado — o que o
                  cliente deve de fato. `total_saldo_parcelas` é a soma BRUTA
                  das parcelas: o Fabio de Jesus (2.2 Pegassus) pagava 54 em
                  parcela de 36 e aparecia devendo 216 quando devia 32 (Julio,
                  04/12/2026; 184 clientes da PrimeCred). */}
              <p className="font-semibold text-amber-600">{formatarMoeda(emprestimo.valor_saldo ?? emprestimo.total_saldo_parcelas)}</p>
            </div>
            <div className="bg-white p-3 rounded-lg">
              <p className="text-xs text-gray-500">Taxa de Juros</p>
              <p className="font-semibold text-gray-900">{emprestimo.taxa_juros}%</p>
            </div>
          </div>

          {/* Barra de Progresso */}
          <div className="mb-4">
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>Progresso do Pagamento</span>
              <span>{percentualPago.toFixed(1)}%</span>
            </div>
            <ProgressBar percentual={percentualPago} cor="green" />
          </div>

          {/* Tabela de Parcelas - já aberta com scroll */}
          <div className="mb-4">
            {porVisita ? (
              <div className="flex items-center gap-1 mb-2" role="tablist" aria-label="Lista do empréstimo">
                {([['visitas', 'Visitas'], ['parcelas', 'Parcelas']] as const).map(([k, rot]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={vistaLista === k}
                    onClick={() => setVistaLista(k)}
                    className={`px-3 py-1 text-sm rounded-full border ${
                      vistaLista === k ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {rot}
                  </button>
                ))}
              </div>
            ) : (
              <h4 className="text-sm font-medium text-gray-700 mb-2">Parcelas</h4>
            )}
            {verVisitas ? (
              <ListaVisitas
                emprestimoId={emprestimo.emprestimo_id}
                valorParcela={Number(emprestimo.valor_parcela) || 0}
                mostrarCredito={mostrarCredito}
              />
            ) : carregandoParcelas ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              </div>
            ) : parcelas.length > 0 ? (
              <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
                {parcelas.map((parcela) => {
                  const pid = (parcela as any).id ?? (parcela as any).parcela_id;
                  const pags = pagamentosPorParcela[pid];
                  const resumo = resumoPagamentosParcela(pags);
                  const obs = (parcela as any).observacoes;
                  const autoQuitacao = typeof obs === 'string' && obs.includes('[AUTO-QUITAÇÃO]');
                  const pont = pontualidade(diaQuitacao(parcela, resumo.ativos), parcela.data_vencimento);
                  const saldo = Number(parcela.valor_saldo) || 0;
                  const estornados = (pags || []).filter((p: any) => p.estornado);

                  return (
                    <div key={pid} className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                      {/* Cabeçalho */}
                      <div className="flex items-start justify-between gap-2 px-3 py-2 bg-gray-50/60">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-gray-900">#{parcela.numero_parcela}</span>
                            <span className="text-[11px] text-gray-400">{formatarData(parcela.data_vencimento)}</span>
                          </div>
                          {pont && (
                            <div className={`flex items-center gap-1 mt-0.5 text-[11px] font-medium ${pont.classe}`}>
                              <span className={`inline-block w-1.5 h-1.5 rounded-full ${pont.classe.includes('red') ? 'bg-red-500' : 'bg-green-500'}`} />
                              {pont.texto}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <div className="text-right">
                            <div className="text-[11px] text-gray-500">
                              Parcela {formatarMoeda(parcela.valor_parcela)}
                            </div>
                            <div className="text-sm font-bold text-green-600">
                              Pago {formatarMoeda(resumo.temAtivos ? resumo.totalPago : parcela.valor_pago)}
                            </div>
                          </div>
                          <BadgeStatus status={statusParcelaExibido(parcela)} tipo="parcela" />
                        </div>
                      </div>

                      {/* Corpo */}
                      <div className="px-3 py-2 space-y-1">
                        {/* Saldo importado: paga mas sem registro ativo */}
                        {resumo.temAtivos === false && (parcela.status === 'PAGO' || (parcela.valor_pago || 0) > 0) ? (
                          <div className="flex items-center gap-2 text-[12px] text-gray-500">
                            <FileText className="w-3.5 h-3.5 flex-shrink-0" />
                            Saldo importado (sem registro individual)
                          </div>
                        ) : resumo.temAtivos ? (
                          <>
                            {/* Se a parcela gerou crédito, mostra o desmembramento */}
                            {resumo.creditoGerado > 0 && !autoQuitacao && (
                              <p className="text-[12px] text-gray-600">
                                Parcela: {formatarMoeda(parcela.valor_parcela)}
                              </p>
                            )}
                            {/* Cada pagamento ativo */}
                            {resumo.ativos.map((pg: any, i: number) => {
                              const forma = !mostrarCredito && pg.forma === 'CREDITO'
                                ? 'Adiantamento'
                                : rotuloFormaPagamento(pg.forma);
                              return (
                                <div key={i} className="text-[12px] text-gray-600">
                                  {/* "Pago em" é o dia da LIQUIDAÇÃO em que o dinheiro entrou;
                                      o instante do registro só aparece quando é outro dia
                                      (liquidação retroativa) — Julio, 12/10/2026. */}
                                  {(() => {
                                    const diaPg = (pg.liq_data || pg.data_pagamento || '').slice(0, 10);
                                    const diaReg = pg.created_at ? chaveDiaNoFuso(paraInstante(pg.created_at)) : '';
                                    return (
                                      <>
                                        <span>Pago em: {diaPg ? fmtDataCurta(diaPg) : fmtDataHora(pg.created_at)}</span>
                                        {forma && <span> · {forma}</span>}
                                        {diaPg && diaReg && diaReg !== diaPg && (
                                          <span className="text-gray-400"> · registrado {fmtDataHora(pg.created_at)}</span>
                                        )}
                                      </>
                                    );
                                  })()}
                                  {pg.credito_usado > 0 && mostrarCredito && (
                                    <span className="block text-blue-600">crédito usado {formatarMoeda(pg.credito_usado)}</span>
                                  )}
                                  {pg.credito_gerado > 0 && !autoQuitacao && mostrarCredito && (
                                    <span className="block text-purple-600">+{formatarMoeda(pg.credito_gerado)} crédito</span>
                                  )}
                                  {/* Comprovante DESTE pagamento. Abre sob demanda:
                                      a lista consulta o banco ao montar, e uma
                                      parcela pode ter vários pagamentos. */}
                                  {clienteIdAnexos && pg.id && (
                                    <div className="mt-1">
                                      <button
                                        type="button"
                                        onClick={() => setComprovanteAberto(comprovanteAberto === pg.id ? null : pg.id)}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                                      >
                                        <Receipt className="w-3 h-3" />
                                        {comprovanteAberto === pg.id ? 'Ocultar comprovante' : 'Comprovante'}
                                      </button>
                                      {comprovanteAberto === pg.id && (
                                        <div className="mt-2 p-3 rounded-lg border border-gray-200 bg-gray-50/60">
                                          <AnexosCliente
                                            clienteId={clienteIdAnexos}
                                            pagamentoId={pg.id}
                                            enviadoPor={anexoAutorId}
                                            enviadoPorNome={anexoAutorNome}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {autoQuitacao && (
                              <p className="text-[12px] text-purple-600 font-medium">{mostrarCredito ? 'Quitado por crédito' : 'Quitado'}</p>
                            )}
                            {saldo > 0 && (
                              <p className="text-[12px] text-amber-600">Saldo restante: {formatarMoeda(saldo)}</p>
                            )}
                          </>
                        ) : (
                          <p className="text-[12px] text-gray-400">Sem pagamento registrado</p>
                        )}

                        {/* Estornados — sempre visíveis */}
                        {estornados.length > 0 && (
                          <div className="pt-1.5 mt-1.5 border-t border-gray-100 space-y-1">
                            <p className="text-[11px] font-medium text-gray-500">Estornados ({estornados.length})</p>
                            {estornados.map((pg: any, i: number) => (
                              <div key={i} className="text-[11px] text-gray-400">
                                <div className="flex items-center gap-1">
                                  <RotateCcw className="w-3 h-3 text-red-400 flex-shrink-0" />
                                  <span className="line-through">{formatarMoeda(pg.valor)}</span>
                                  {rotuloFormaPagamento(pg.forma) && <span> · {rotuloFormaPagamento(pg.forma)}</span>}
                                  {pg.data_estorno && <span> · {fmtDataHora(pg.data_estorno)}</span>}
                                </div>
                                {pg.motivo_estorno && (
                                  <p className="pl-4 text-red-400">Motivo: {pg.motivo_estorno}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-center text-gray-500 py-4">Nenhuma parcela encontrada</p>
            )}
          </div>

          {/* Botão Quitar Empréstimo */}
          {podeQuitarEmprestimo && onQuitar && clienteNome && (
            <div className="mb-4">
              <button
                onClick={() => onQuitar(emprestimo.emprestimo_id, clienteNome)}
                className="w-full py-3 px-4 bg-green-600 hover:bg-green-700 text-white rounded-xl font-medium transition-colors flex items-center justify-center gap-2"
              >
                <Wallet className="w-5 h-5" />
                Quitar Empréstimo
              </button>
            </div>
          )}

          {/* Seção de Alteração - empréstimos ATIVOS e VENCIDOS (atrasados) */}
          {['ATIVO', 'VENCIDO'].includes(emprestimo.emprestimo_status) && (
            <CardEdicaoEmprestimo
              emprestimo={{
                id: emprestimo.emprestimo_id,
                valor_principal: emprestimo.valor_principal,
                valor_total: emprestimo.valor_total,
                valor_saldo: emprestimo.total_saldo_parcelas || emprestimo.valor_total - (emprestimo.total_pago_parcelas || 0),
                numero_parcelas: emprestimo.numero_parcelas,
                parcelas_pagas: emprestimo.parcelas_pagas,
                taxa_juros: emprestimo.taxa_juros,
                frequencia_pagamento: (emprestimo as any).frequencia_pagamento || 'DIARIO',
                dia_semana_cobranca: (emprestimo as any).dia_semana_cobranca,
                dias_semana_cobranca: (emprestimo as any).dias_semana_cobranca,
                dia_mes_cobranca: (emprestimo as any).dia_mes_cobranca,
                dias_mes_cobranca: (emprestimo as any).dias_mes_cobranca,
                status: emprestimo.emprestimo_status,
              }}
              onSucesso={onRecarregar}
              onRenegociar={onRenegociar}
            />
          )}
        </div>
      )}
    </div>
  );
}

// =====================================================
// COMPONENTE DE EDIÇÃO
// =====================================================

interface FormEdicaoCliente {
  nome: string;
  documento: string;
  telefone_celular: string;
  telefone_fixo: string;
  email: string;
  endereco: string;
  endereco_comercial: string;
  observacoes: string;
  status: string;
  segmento_id: string;
  permite_emprestimo_adicional: boolean;
  permite_renegociacao: boolean;
  foto_url: string;
}

interface MicroseguroInfo {
  id: string;
  valor: number;
  data_venda: string;
  emprestimo_id?: string;
}

function FormularioEdicao({
  cliente,
  segmentos,
  microseguros,
  onSalvar,
  onCancelar,
  salvando,
  temEmprestimoAtivo,
  temParcelaEmAtraso,
  temEmprestimoEmDia,
  onStatusAlterado,
  historicoStatus,
}: {
  cliente: Cliente;
  segmentos: Segmento[];
  microseguros: MicroseguroInfo[];
  onSalvar: (dados: FormEdicaoCliente) => void;
  onCancelar: () => void;
  salvando: boolean;
  temEmprestimoAtivo: boolean;
  temParcelaEmAtraso: boolean;
  temEmprestimoEmDia: boolean;
  onStatusAlterado?: () => void;
  /** A vida do cadastro, mais recente primeiro. */
  historicoStatus: HistoricoCliente[];
}) {
  const [form, setForm] = useState<FormEdicaoCliente>({
    nome: cliente.nome || '',
    documento: cliente.documento || '',
    telefone_celular: cliente.telefone_celular || '',
    telefone_fixo: cliente.telefone_fixo || '',
    email: cliente.email || '',
    endereco: cliente.endereco || '',
    endereco_comercial: cliente.endereco_comercial || '',
    observacoes: cliente.observacoes || '',
    status: cliente.status || 'ATIVO',
    segmento_id: cliente.segmento_id || '',
    permite_emprestimo_adicional: cliente.permite_emprestimo_adicional || false,
    permite_renegociacao: (cliente as any).permite_renegociacao || false,
    foto_url: cliente.foto_url || '',
  });

  // CPF/CNPJ no Brasil (06/12/2026): só quando o documento MUDA -- documento
  // antigo inválido não trava a edição de outro campo. Fuso da empresa
  // selecionada; o banco confere de novo (fn_atualizar_cliente).
  const { localizacao: localizacaoDoc } = useUser();
  const erroDocumento = erroDocumentoBr(
    form.documento, fusoNoBrasil((localizacaoDoc?.empresa as any)?.timezone), cliente.documento || '');

  // Permissão para alterar status do cliente (módulo GESTAO_CLIENTES, ação 'eliminar')
  const { podeAcessar: podeAlterarStatus } = usePermissaoModulo('GESTAO_CLIENTES', 'eliminar');

  // Status atual (Ativo/Inativo são automáticos; Suspenso é a ação manual)
  const [statusCliente, setStatusCliente] = useState<string>(cliente.status || 'ATIVO');
  const [modalStatusAberto, setModalStatusAberto] = useState(false);

  // O último movimento de status, quando houver. Cliente suspenso ANTES de
  // 16/10/2026 não tem nenhum — a data real não existe em lugar nenhum
  // (`updated_at` é o da última edição qualquer) e inventá-la seria pior
  // que admitir a falta.
  // O ultimo movimento DE STATUS — nao `historicoStatus[0]`, que agora
  // pode ser uma alteracao de telefone feita depois da suspensao.
  const ultimoMovimento = historicoStatus.find(h => h.tipo === 'STATUS');
  const suspensaoAtual = statusCliente === 'SUSPENSO' && ultimoMovimento?.status_novo === 'SUSPENSO'
    ? ultimoMovimento
    : null;

  // O motivo não é validado aqui: quem exige é
  // `fn_definir_status_cliente`, que é também quem grava o histórico.
  // Validar nos dois lugares cria duas regras para divergir.
  const handleConfirmarStatus = async (motivo: string) => {
    const suspender = statusCliente !== 'SUSPENSO';
    const novo = await clientesService.definirStatusCliente(
      cliente.id,
      suspender ? 'SUSPENDER' : 'REATIVAR',
      motivo
    );
    setStatusCliente(novo);
    setModalStatusAberto(false);
    onStatusAlterado?.();
  };

  const handleChange = (campo: keyof FormEdicaoCliente, valor: string | boolean) => {
    setForm(prev => ({ ...prev, [campo]: valor }));
  };

  return (
    <div className="space-y-5">
      {/* Foto do Cliente com Upload */}
      <div className="flex flex-col items-center">
        <FotoClienteUpload
          clienteId={cliente.id}
          fotoUrl={form.foto_url || null}
          onFotoChange={(url) => handleChange('foto_url', url || '')}
          tamanho="lg"
        />
      </div>

      {/* Nome e Status */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">Nome Completo *</label>
          <input
            type="text"
            value={form.nome}
            onChange={(e) => handleChange('nome', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="Nome completo do cliente"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Status
            {!podeAlterarStatus && (
              <span className="ml-2 text-xs text-gray-400 font-normal">(sem permissão)</span>
            )}
          </label>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${
              statusCliente === 'ATIVO' ? 'bg-green-100 text-green-700'
              : statusCliente === 'SUSPENSO' ? 'bg-red-100 text-red-700'
              : 'bg-gray-100 text-gray-700'
            }`}>
              {statusCliente === 'ATIVO' ? 'Ativo' : statusCliente === 'SUSPENSO' ? 'Suspenso' : 'Inativo'}
            </span>
            {podeAlterarStatus && (
              <button
                type="button"
                onClick={() => setModalStatusAberto(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  statusCliente === 'SUSPENSO'
                    ? 'text-green-700 bg-green-50 hover:bg-green-100'
                    : 'text-red-700 bg-red-50 hover:bg-red-100'
                }`}
                title={statusCliente === 'SUSPENSO' ? 'Reativar cliente' : 'Suspender cliente'}
              >
                {statusCliente === 'SUSPENSO' ? <RotateCcw className="w-3.5 h-3.5" />
                  : <Ban className="w-3.5 h-3.5" />}
                {statusCliente === 'SUSPENSO' ? 'Reativar' : 'Suspender'}
              </button>
            )}
          </div>

          {/* Por que este cliente está suspenso, logo onde o selo aparece.
              A linha do tempo inteira fica na aba Histórico. */}
          {statusCliente === 'SUSPENSO' && (
            suspensaoAtual ? (
              <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-md">
                <p className="text-[11px] text-red-700">
                  Suspenso em {dataDoMovimentoStatus(suspensaoAtual)}
                  {suspensaoAtual.usuario_nome ? ` por ${suspensaoAtual.usuario_nome}` : ''}
                </p>
                {suspensaoAtual.motivo && (
                  <p className="mt-0.5 text-xs text-red-800 whitespace-pre-wrap break-words">
                    {suspensaoAtual.motivo}
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-gray-400">
                Suspensão anterior a 16/10/2026 — sem data e motivo registrados.
              </p>
            )
          )}

          <p className="mt-1 text-[11px] text-gray-400">
            Ativo/Inativo são definidos automaticamente pelos empréstimos.
          </p>

          <ModalSuspenderCliente
            isOpen={modalStatusAberto}
            acao={statusCliente === 'SUSPENSO' ? 'REATIVAR' : 'SUSPENDER'}
            clienteNome={cliente.nome}
            onClose={() => setModalStatusAberto(false)}
            onConfirmar={handleConfirmarStatus}
          />
        </div>
      </div>

      {/* Documento e Segmento */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Documento (CPF/CNPJ)</label>
          <input
            type="text"
            value={form.documento}
            onChange={(e) => handleChange('documento', e.target.value)}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
              erroDocumento ? 'border-red-400 bg-red-50' : 'border-gray-300'}`}
            placeholder="000.000.000-00"
          />
          {erroDocumento && <p className="mt-1 text-xs text-red-600">{erroDocumento}</p>}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Segmento</label>
          <select
            value={form.segmento_id}
            onChange={(e) => handleChange('segmento_id', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          >
            <option value="">Selecione um segmento</option>
            {segmentos.map(seg => (
              <option key={seg.id} value={seg.id}>{seg.nome_pt}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Telefones */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            <Phone className="w-4 h-4 inline mr-1" />
            Celular
          </label>
          <input
            type="tel"
            value={form.telefone_celular}
            onChange={(e) => handleChange('telefone_celular', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="+5511999999999 ou 11999999999"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            <Phone className="w-4 h-4 inline mr-1" />
            Telefone Fixo
          </label>
          <input
            type="tel"
            value={form.telefone_fixo}
            onChange={(e) => handleChange('telefone_fixo', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="+551133334444 ou 1133334444"
          />
        </div>
      </div>

      {/* Email */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          <Mail className="w-4 h-4 inline mr-1" />
          E-mail
        </label>
        <input
          type="email"
          value={form.email}
          onChange={(e) => handleChange('email', e.target.value)}
          className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${emailInvalido(form.email) ? 'border-red-400' : 'border-gray-300'}`}
          placeholder="email@exemplo.com"
        />
        {emailInvalido(form.email) && (
          <p className="text-xs text-red-600 mt-1">E-mail inválido. Use o formato nome@dominio.com, ou deixe em branco.</p>
        )}
      </div>

      {/* Endereço Residencial */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          <MapPin className="w-4 h-4 inline mr-1" />
          Endereço Residencial
        </label>
        <textarea
          value={form.endereco}
          onChange={(e) => handleChange('endereco', e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Rua, número, bairro, cidade, estado, CEP"
        />
      </div>

      {/* Endereço Comercial */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          <Building2 className="w-4 h-4 inline mr-1" />
          Endereço Comercial
        </label>
        <textarea
          value={form.endereco_comercial}
          onChange={(e) => handleChange('endereco_comercial', e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Endereço do trabalho ou comércio"
        />
      </div>

      {/* Toggle Permite Renegociação
          ⚠ O ATRASO VOLTOU A SER EXIGIDO em 12/11/2026, no mesmo dia em que
          tinha saído. Ele caiu para a renegociação servir de conserto de
          empréstimo lançado errado; o Mauricio desfez quando viu que o
          conserto NÃO CABE NO APP — se o empréstimo é de dias atrás, o
          vendedor não o alcança, porque só opera as liquidações que pode
          abrir. Conserto é operação de admin, e vai virar um processo próprio
          aqui no web, de recriação do empréstimo.

          O guarda gêmeo vive no passo 5 de `fn_renegociar_emprestimo`, e os
          dois têm de andar juntos: liberar só a tela deixaria o admin
          autorizando e o vendedor recebendo "Nenhuma parcela estava vencida
          em ...", que é duas réguas no mesmo fluxo. */}
      <div className={`flex items-center justify-between p-4 rounded-xl border ${
        temEmprestimoAtivo && temParcelaEmAtraso
          ? 'bg-amber-50 border-amber-200'
          : 'bg-gray-50 border-gray-200'
      }`}>
        <div className="flex items-center gap-3">
          <TrendingUp className={`w-5 h-5 ${
            temEmprestimoAtivo && temParcelaEmAtraso ? 'text-amber-600' : 'text-gray-400'
          }`} />
          <div>
            <p className="font-medium text-gray-900">Permite Renegociação</p>
            <p className="text-sm text-gray-500">
              {!temEmprestimoAtivo
                ? 'Cliente não possui empréstimo ativo'
                : !temParcelaEmAtraso
                  ? 'Cliente em dia — a renegociação exige parcela em atraso'
                  : 'Autoriza renegociação do empréstimo em atraso'}
            </p>
          </div>
        </div>
        <Toggle
          checked={form.permite_renegociacao}
          onChange={(value) => handleChange('permite_renegociacao', value)}
          disabled={!temEmprestimoAtivo || !temParcelaEmAtraso}
        />
      </div>

      {/* Toggle Empréstimo Adicional. Até 27/11/2026 ficava travado com atraso
          ("Cliente possui parcelas em atraso"). Pedido do Julio de 27/10: o admin
          autoriza ciente da situação, e o atraso vira AVISO, não trava. Só no web
          (decisão do Mauricio, 27/11): o popup do app segue oferecendo adicional
          apenas em dia; cliente em atraso autorizado aqui é vendido pelo web.
          `fn_nova_venda_adicional` nunca olhou atraso, só a marca. */}
      <div className={`flex items-center justify-between p-4 rounded-xl border ${
        !temEmprestimoAtivo
          ? 'bg-gray-50 border-gray-200'
          : temParcelaEmAtraso
            ? 'bg-amber-50 border-amber-200'
            : 'bg-blue-50 border-blue-100'
      }`}>
        <div className="flex items-center gap-3">
          <ShieldCheck className={`w-5 h-5 ${
            !temEmprestimoAtivo ? 'text-gray-400' : temParcelaEmAtraso ? 'text-amber-600' : 'text-blue-600'
          }`} />
          <div>
            <p className="font-medium text-gray-900">Permite Empréstimo Adicional</p>
            <p className={`text-sm ${temEmprestimoAtivo && temParcelaEmAtraso ? 'text-amber-700' : 'text-gray-500'}`}>
              {!temEmprestimoAtivo
                ? 'Cliente não possui empréstimo ativo'
                : temParcelaEmAtraso
                  ? 'Atenção: cliente com parcelas em atraso. Autorize ciente disso.'
                  : 'Autoriza novo empréstimo mesmo com outro ativo'}
            </p>
          </div>
        </div>
        <Toggle
          checked={form.permite_emprestimo_adicional}
          onChange={(value) => handleChange('permite_emprestimo_adicional', value)}
          disabled={!temEmprestimoAtivo}
        />
      </div>

      {/* Microseguros (somente leitura) */}
      {microseguros.length > 0 && (
        <div className="p-4 bg-purple-50 rounded-xl border border-purple-100">
          <div className="flex items-center gap-2 mb-3">
            <Banknote className="w-5 h-5 text-purple-600" />
            <h4 className="font-medium text-gray-900">Microseguros Contratados</h4>
          </div>
          <div className="space-y-2">
            {microseguros.map((ms, idx) => (
              <div key={ms.id || idx} className="flex justify-between items-center text-sm bg-white p-2 rounded-lg">
                <span className="text-gray-600">{formatarData(ms.data_venda)}</span>
                <span className="font-medium text-purple-700">{formatarMoeda(ms.valor)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Observações */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          <FileText className="w-4 h-4 inline mr-1" />
          Observações
        </label>
        <textarea
          value={form.observacoes}
          onChange={(e) => handleChange('observacoes', e.target.value)}
          rows={3}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Informações adicionais sobre o cliente..."
        />
      </div>

      {/* Botões */}
      <div className="flex justify-end gap-3 pt-4 border-t">
        <button
          onClick={onCancelar}
          disabled={salvando}
          className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors flex items-center gap-2"
        >
          <XCircle className="w-4 h-4" />
          Cancelar
        </button>
        <button
          onClick={() => onSalvar({ ...form, status: statusCliente })}
          disabled={salvando || !form.nome.trim() || emailInvalido(form.email) || !!erroDocumento}
          className="px-4 py-2 text-white bg-blue-600 hover:bg-blue-700 rounded-lg font-medium transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {salvando ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          Salvar Alterações
        </button>
      </div>
    </div>
  );
}

// =====================================================
// COMPONENTE PRINCIPAL
// =====================================================

interface Props {
  isOpen: boolean;
  onClose: () => void;
  cliente: ClienteComTotais | null;
  onClienteAtualizado?: () => void;
  // Novos props para quitação
  liquidacaoId?: string;
  rotaId?: string;
  tipoUsuario?: string;
}

export function ModalDetalhesCliente({ 
  isOpen, 
  onClose, 
  cliente, 
  onClienteAtualizado,
  liquidacaoId,
  rotaId,
  tipoUsuario,
}: Props) {
  const { profile } = useUser();
  const [abaAtiva, setAbaAtiva] = useState<'dados' | 'ativos' | 'historico' | 'documentos'>('dados');
  const [clienteCompleto, setClienteCompleto] = useState<Cliente | null>(null);
  const [emprestimosAtivos, setEmprestimosAtivos] = useState<EmprestimoHistorico[]>([]);
  const [emprestimosFinalizados, setEmprestimosFinalizados] = useState<EmprestimoHistorico[]>([]);
  // Total pago real por empréstimo (corrige inflação do crédito) — emprestimo_id -> valor
  const [totalPagoReal, setTotalPagoReal] = useState<Record<string, number>>({});
  // Atraso com o crédito parado abatido (fn_atraso_cliente). null = sem leitura.
  const [atraso, setAtraso] = useState<{ parcelas: Record<string, boolean>; emprestimos: Record<string, boolean> } | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [emprestimoExpandido, setEmprestimoExpandido] = useState<string | null>(null);
  const [parcelas, setParcelas] = useState<Record<string, ParcelaView[]>>({});
  const [carregandoParcelas, setCarregandoParcelas] = useState<string | null>(null);
  // Datas das liquidações referenciadas (liquidacao_id -> 'YYYY-MM-DD')
  const [datasLiquidacao, setDatasLiquidacao] = useState<Record<string, string>>({});
  // Pagamentos individuais por parcela: emprestimoId -> (parcelaId -> pagamentos[])
  const [pagamentosPorParcela, setPagamentosPorParcela] = useState<Record<string, Record<string, any[]>>>({});
  
  // Dados auxiliares
  const [segmentos, setSegmentos] = useState<Segmento[]>([]);
  const [microseguros, setMicroseguros] = useState<MicroseguroInfo[]>([]);
  // Suspensões e reativações, mais recente primeiro. Alimenta tanto o
  // aviso ao lado do selo de status quanto a linha do tempo da aba
  // Histórico — uma consulta só, lida nos dois lugares.
  const [historicoStatus, setHistoricoStatus] = useState<HistoricoCliente[]>([]);
  
  // Estados de edição
  const [modoEdicao, setModoEdicao] = useState(false);
  const [fotoAmpliada, setFotoAmpliada] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  // Estado para modal de quitação
  const [modalQuitarAberto, setModalQuitarAberto] = useState(false);
  const [emprestimoParaQuitar, setEmprestimoParaQuitar] = useState<string | null>(null);

  // Verificar permissão para quitar
  const podeQuitar = ['SUPER_ADMIN', 'ADMIN', 'MONITOR'].includes(tipoUsuario || '');

  // Ficha do empréstimo. Guarda o id, não um booleano: o modal busca pela RPC
  // e a cadeia é navegável dentro dele.
  const [fichaAberta, setFichaAberta] = useState<string | null>(null);

  // Calcular se tem parcela em atraso baseado nos empréstimos ativos
  // Se algum empréstimo está VENCIDO, significa que tem parcelas em atraso
  //
  // Desde 30/11/2026 sai de fn_atraso_cliente: dia operacional da rota e o
  // crédito parado abatido. O `emprestimo_status === 'VENCIDO'` é gravado pelo
  // relógio e não sabe do crédito. Sem a leitura, a régua antiga.
  const temParcelaEmAtraso = atraso
    ? Object.values(atraso.emprestimos).some(Boolean)
    : (emprestimosAtivos.some(emp => emp.emprestimo_status === 'VENCIDO') ||
       (cliente?.parcelas_atrasadas || 0) > 0);
  
  // Tem empréstimo em dia = tem empréstimo ativo E não tem parcela em atraso
  const temEmprestimoEmDia = emprestimosAtivos.length > 0 && !temParcelaEmAtraso;

  // O Resumo Financeiro da aba Dados é DERIVADO dos empréstimos que o próprio
  // modal carrega, não dos campos do objeto `cliente` que veio de fora.
  //
  // Relatado pelo Julio em 12/10/2026: a mesma ficha mostrava números
  // diferentes conforme a porta de entrada. Pela tela Clientes estava certo;
  // pela Liquidação Diária o "Total Pago" era SEMPRE 0,00 e o "Total
  // Emprestado" vinha sem os juros. Medido no Andres Felipe Morales da rota
  // Prueba Julio 1: pela Liquidação 500/0, pelo Clientes 600/330.
  //
  // A causa não estava aqui: `handleAbrirModalCliente` da Liquidação monta um
  // `ClienteComTotais` SINTÉTICO, com `valor_total_pago: 0` chumbado e
  // `valor_total_emprestimos` recebendo `valor_principal` (o principal de UMA
  // parcela do dia, sem juros e sem somar os outros empréstimos do cliente).
  // A tela de Liberações é a terceira porta e passa a linha crua de
  // `clientes`, sem agregado nenhum — ali os quatro campos davam zero.
  //
  // Consertar cada chamador deixaria três cópias do mesmo cálculo para manter
  // iguais à mão, que é o formato de erro que este projeto já pagou várias
  // vezes. Derivando aqui, as três portas passam a mostrar o mesmo número e
  // a próxima porta nasce certa.
  //
  // As fórmulas são as de `fn_buscar_clientes`, que é o que a tela Clientes
  // mostra — é dela que o Julio pediu paridade:
  //   valor_total_emprestimos = SUM(valor_total)  de ATIVO + VENCIDO
  //   valor_total_pago        = SUM(total_pago)   de ATIVO + VENCIDO
  //   valor_saldo_devedor     = SUM(valor_saldo)  de ATIVO + VENCIDO
  // E `emprestimosAtivos` é exatamente `status IN ('ATIVO','VENCIDO')`, o
  // mesmo filtro, então a soma bate por construção.
  //
  // ⚠ `valor_pago` aqui é `emprestimos.total_pago`, o acumulador — o MESMO que
  // a tela Clientes soma. Ele infla com crédito excedente e pode passar do
  // `valor_total` (ver CLAUDE.md). O `totalPagoReal` deste modal corrige isso
  // POR EMPRÉSTIMO, na aba Empréstimos. Aqui não se usa de propósito: o
  // pedido era mostrar o mesmo número da tela Clientes, e trocar a fórmula
  // faria o resumo divergir dela outra vez — só pelo outro lado.
  const totaisEmCobranca = {
    // Mesmo número do contador da aba "Empréstimos Ativos", logo acima na
    // tela. Na Liquidação isto vinha chumbado em 1, mesmo com o cliente
    // tendo vários.
    quantidade: emprestimosAtivos.length,
    emprestado: emprestimosAtivos.reduce((s, e) => s + (Number(e.valor_total) || 0), 0),
    pago: emprestimosAtivos.reduce((s, e) => s + (Number(e.valor_pago) || 0), 0),
    saldo: emprestimosAtivos.reduce((s, e) => s + (Number(e.valor_saldo) || 0), 0),
  };

  // Carregar dados completos do cliente
  useEffect(() => {
    if (isOpen && cliente?.id) {
      carregarDadosCompletos();
      carregarSegmentos();
      carregarMicroseguros();
      carregarHistoricoStatus();
      setModoEdicao(false);
      setErro(null);
      setSucesso(null);
    }
  }, [isOpen, cliente?.id]);

  // Carregar parcelas ao expandir empréstimo
  useEffect(() => {
    if (emprestimoExpandido && !parcelas[emprestimoExpandido]) {
      carregarParcelas(emprestimoExpandido);
    }
  }, [emprestimoExpandido]);

  // Definir aba inicial baseado nos empréstimos e expandir primeiro
  useEffect(() => {
    if (emprestimosAtivos.length > 0) {
      setAbaAtiva('ativos');
      // Expandir o primeiro empréstimo automaticamente
      if (!emprestimoExpandido) {
        setEmprestimoExpandido(emprestimosAtivos[0].emprestimo_id);
      }
    } else {
      setAbaAtiva('dados');
    }
  }, [emprestimosAtivos]);

  const carregarDadosCompletos = async () => {
    if (!cliente?.id) return;
    
    setCarregando(true);
    try {
      const resultado = await clientesService.buscarClienteCompleto(cliente.id);
      setClienteCompleto(resultado.cliente);
      setEmprestimosAtivos(resultado.emprestimos.ativos);
      setEmprestimosFinalizados(resultado.emprestimos.finalizados);
      setAtraso(await clientesService.buscarAtrasoCliente(cliente.id));

      // Total pago REAL em lote (corrige inflação do crédito) — uma query só
      const todosIds = [
        ...resultado.emprestimos.ativos,
        ...resultado.emprestimos.finalizados,
      ].map((e: any) => e.emprestimo_id).filter(Boolean);
      if (todosIds.length > 0) {
        const mapa = await clientesService.buscarTotalPagoRealLote(todosIds);
        setTotalPagoReal(mapa);
      }
    } catch (error) {
      console.error('Erro ao carregar dados do cliente:', error);
    } finally {
      setCarregando(false);
    }
  };

  const carregarHistoricoStatus = async () => {
    if (!cliente?.id) return;
    const linhas = await clientesService.buscarHistoricoCliente(cliente.id);
    setHistoricoStatus(linhas);
  };

  // Suspender ou reativar muda o selo do cliente na lista de fora E a
  // linha do tempo daqui de dentro — os dois têm de recarregar.
  const handleStatusAlterado = () => {
    carregarHistoricoStatus();
    onClienteAtualizado?.();
  };

  const carregarSegmentos = async () => {
    try {
      const data = await clientesService.buscarSegmentos();
      setSegmentos(data);
    } catch (error) {
      console.error('Erro ao carregar segmentos:', error);
    }
  };

  const carregarMicroseguros = async () => {
    if (!cliente?.id) return;
    try {
      // Buscar microseguros do cliente
      const data = await clientesService.buscarMicrosegurosCliente(cliente.id);
      setMicroseguros(data || []);
    } catch (error) {
      console.error('Erro ao carregar microseguros:', error);
      setMicroseguros([]);
    }
  };

  const carregarParcelas = async (emprestimoId: string) => {
    setCarregandoParcelas(emprestimoId);
    try {
      const data = await clientesService.buscarParcelasViaView(emprestimoId);
      setParcelas(prev => ({ ...prev, [emprestimoId]: data }));

      // Pagamentos individuais (TODOS, inclui estornados) — base do padrão
      const idDaParcela = (p: any) => p.id ?? p.parcela_id;
      const parcelaIds = (data || []).map(idDaParcela).filter(Boolean);
      const pagamentos = await clientesService.buscarPagamentosParcelas(parcelaIds);

      // Datas de liquidação (das parcelas ∪ dos pagamentos)
      const liqIds = Array.from(new Set([
        ...(data || []).map((p: any) => p.liquidacao_id).filter(Boolean),
        ...(pagamentos || []).map((p: any) => p.liquidacao_id).filter(Boolean),
      ]));
      let mapaDatas: Record<string, string> = {};
      if (liqIds.length > 0) {
        mapaDatas = await clientesService.buscarDatasLiquidacoes(liqIds);
        setDatasLiquidacao(prev => ({ ...prev, ...mapaDatas }));
      }

      // Agrupar pagamentos por parcela
      const porParcela: Record<string, any[]> = {};
      (pagamentos || []).forEach((p: any) => {
        (porParcela[p.parcela_id] ||= []).push({
          id: p.id,   // âncora do comprovante — anexo prende no PAGAMENTO
          valor: Number(p.valor_pago_atual) || 0,
          credito_usado: Number(p.valor_credito_usado) || 0,
          credito_gerado: Number(p.valor_credito_gerado) || 0,
          forma: p.forma_pagamento || null,
          created_at: p.created_at,
          data_pagamento: p.data_pagamento || null,
          estornado: !!p.estornado,
          liq_data: p.liquidacao_id ? (mapaDatas[p.liquidacao_id] || null) : null,
          motivo_estorno: p.motivo_estorno || null,
          estornado_por: p.estornado_por || null,
          data_estorno: p.data_estorno || null,
        });
      });
      setPagamentosPorParcela(prev => ({ ...prev, [emprestimoId]: porParcela }));
    } catch (error) {
      console.error('Erro ao carregar parcelas:', error);
    } finally {
      setCarregandoParcelas(null);
    }
  };

  // ⭐ Função para recarregar tudo após alteração de empréstimo
  const recarregarTudo = async (emprestimoId?: string) => {
    await carregarDadosCompletos();
    // Recarregar parcelas do empréstimo específico ou do expandido
    const idParaRecarregar = emprestimoId || emprestimoExpandido;
    if (idParaRecarregar) {
      // Limpar cache das parcelas para forçar recarga
      setParcelas(prev => {
        const novo = { ...prev };
        delete novo[idParaRecarregar];
        return novo;
      });
      await carregarParcelas(idParaRecarregar);
    }
  };

  // Função para abrir modal de quitação
  const handleAbrirModalQuitar = (emprestimoId: string, clienteNome: string) => {
    setEmprestimoParaQuitar(emprestimoId);
    setModalQuitarAberto(true);
  };

  // Função para fechar modal de quitação
  const handleFecharModalQuitar = () => {
    setModalQuitarAberto(false);
    setEmprestimoParaQuitar(null);
  };

  // Callback após quitação bem-sucedida
  const handleQuitacaoSucesso = () => {
    recarregarTudo();
    onClienteAtualizado?.();
  };

  const handleSalvar = async (dados: FormEdicaoCliente) => {
    if (!cliente?.id) return;
    
    setSalvando(true);
    setErro(null);
    setSucesso(null);
    
    try {
      const resultado = await clientesService.atualizarCliente({
        cliente_id: cliente.id,
        nome: dados.nome,
        documento: dados.documento || undefined,
        telefone_celular: dados.telefone_celular || undefined,
        telefone_fixo: dados.telefone_fixo || undefined,
        email: dados.email || undefined,
        endereco: dados.endereco || undefined,
        endereco_comercial: dados.endereco_comercial || undefined,
        observacoes: dados.observacoes || undefined,
        // `status` NÃO vai mais no Salvar. Ele vinha de `form.status`, que
        // nasce de `cliente.status` e nenhum controle da tela altera — o
        // botão Suspender usa a RPC própria. Mandá-lo de volta
        // DESSUSPENDIA o cliente em silêncio quando alguém suspendia e
        // apertava Salvar sem fechar o modal. Status tem dono:
        // `fn_definir_status_cliente`, que exige motivo e grava histórico.
        segmento_id: dados.segmento_id || undefined,
        foto_url: dados.foto_url || undefined,
      });
      
      // Atualizar permite_emprestimo_adicional separadamente via service
      if (dados.permite_emprestimo_adicional !== undefined) {
        await clientesService.atualizarPermiteEmprestimoAdicional(
          cliente.id, 
          dados.permite_emprestimo_adicional
        );
      }

      // Atualizar permite_renegociacao separadamente via service
      if (dados.permite_renegociacao !== undefined) {
        await clientesService.atualizarPermiteRenegociacao(
          cliente.id, 
          dados.permite_renegociacao
        );
      }
      
      if (resultado.success) {
        setSucesso('Cliente atualizado com sucesso!');
        setModoEdicao(false);
        // O histórico também: quem acabou de salvar é exatamente quem quer
        // ver a linha nova. Sem isto era preciso fechar o modal e abrir de
        // novo — a alteração estava gravada, mas a tela segurava a lista
        // carregada na abertura.
        await Promise.all([carregarDadosCompletos(), carregarHistoricoStatus()]);
        onClienteAtualizado?.();
      } else {
        setErro(resultado.error || 'Erro ao atualizar cliente');
      }
    } catch (error) {
      console.error('Erro ao salvar:', error);
      setErro('Erro ao salvar alterações');
    } finally {
      setSalvando(false);
    }
  };

  if (!isOpen || !cliente) return null;

  // Usar dados completos se disponíveis, senão usar dados básicos
  const dadosExibicao = clienteCompleto || cliente;

  // O último movimento, quando ele é a suspensão que está valendo. Serve ao
  // cabeçalho, que é onde o selo "Suspenso" aparece em modo leitura — sem
  // isto, "por que este cliente está suspenso" só se descobre entrando em
  // edição ou abrindo a aba Histórico.
  const ultimoStatus = historicoStatus.find(h => h.tipo === 'STATUS');
  const suspensaoVigente =
    dadosExibicao?.status === 'SUSPENSO' && ultimoStatus?.status_novo === 'SUSPENSO'
      ? ultimoStatus
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b bg-gradient-to-r from-blue-600 to-blue-700">
          <div className="flex items-center gap-4">
            <AvatarCliente
              fotoUrl={dadosExibicao.foto_url}
              nome={dadosExibicao.nome}
              tamanho="lg"
              className="border-2 border-white/30"
              onImageClick={(url) => setFotoAmpliada(url)}
            />
            <div>
              <h2 className="text-xl font-bold text-white">{dadosExibicao.nome}</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="bg-white/20 px-2 py-0.5 rounded font-mono text-white/90 text-sm">
                  #{dadosExibicao.codigo_cliente || cliente.codigo_cliente || '...'}
                </span>
                <BadgeStatus status={dadosExibicao.status} tipo="cliente" />
              </div>

              {/* Em modo leitura o cabeçalho mostrava só o selo, e o motivo
                  ficava a dois cliques — dentro da edição ou na aba
                  Histórico. Selo que não diz por quê obriga a perguntar. */}
              {dadosExibicao.status === 'SUSPENSO' && (
                suspensaoVigente ? (
                  <p className="mt-1 text-xs text-white/85 max-w-xl truncate"
                     title={suspensaoVigente.motivo || undefined}>
                    Suspenso em {dataDoMovimentoStatus(suspensaoVigente)}
                    {suspensaoVigente.usuario_nome ? ` por ${suspensaoVigente.usuario_nome}` : ''}
                    {suspensaoVigente.motivo ? ` — ${suspensaoVigente.motivo}` : ''}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-white/60">
                    Suspensão anterior a 16/10/2026 — sem data e motivo registrados.
                  </p>
                )
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!modoEdicao && abaAtiva === 'dados' && (
              <button
                onClick={() => setModoEdicao(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-blue-700 hover:bg-blue-50 font-medium text-sm shadow-sm transition-colors"
                title="Editar cliente"
              >
                <Edit3 className="w-4 h-4" />
                Editar
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 transition-colors"
            >
              <X className="w-6 h-6 text-white" />
            </button>
          </div>
        </div>

        {/* Mensagens de Feedback */}
        {erro && (
          <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <p className="text-sm">{erro}</p>
          </div>
        )}
        {sucesso && (
          <div className="mx-6 mt-4 p-3 bg-green-50 border border-green-200 rounded-lg flex items-center gap-2 text-green-700">
            <CheckCircle className="w-5 h-5 flex-shrink-0" />
            <p className="text-sm">{sucesso}</p>
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b bg-gray-50">
          <button
            onClick={() => { setAbaAtiva('dados'); setModoEdicao(false); }}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              abaAtiva === 'dados'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <User className="w-4 h-4" />
              Dados
            </div>
          </button>
          <button
            onClick={() => { setAbaAtiva('ativos'); setModoEdicao(false); }}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              abaAtiva === 'ativos'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <TrendingUp className="w-4 h-4" />
              Empréstimos Ativos
              {emprestimosAtivos.length > 0 && (
                <span className="bg-blue-100 text-blue-700 text-xs px-1.5 py-0.5 rounded-full">
                  {emprestimosAtivos.length}
                </span>
              )}
            </div>
          </button>
          <button
            onClick={() => { setAbaAtiva('historico'); setModoEdicao(false); }}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              abaAtiva === 'historico'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <History className="w-4 h-4" />
              Histórico
              {emprestimosFinalizados.length > 0 && (
                <span className="bg-gray-100 text-gray-700 text-xs px-1.5 py-0.5 rounded-full">
                  {emprestimosFinalizados.length}
                </span>
              )}
            </div>
          </button>
          <button
            onClick={() => { setAbaAtiva('documentos'); setModoEdicao(false); }}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              abaAtiva === 'documentos'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              <Paperclip className="w-4 h-4" />
              Documentos
            </div>
          </button>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-6">
          {carregando ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
            </div>
          ) : (
            <>
              {/* ABA: DADOS DO CLIENTE */}
              {abaAtiva === 'dados' && (
                modoEdicao && clienteCompleto ? (
                  <FormularioEdicao
                    cliente={clienteCompleto}
                    segmentos={segmentos}
                    microseguros={microseguros}
                    onSalvar={handleSalvar}
                    onCancelar={() => setModoEdicao(false)}
                    salvando={salvando}
                    temEmprestimoAtivo={emprestimosAtivos.length > 0}
                    temParcelaEmAtraso={temParcelaEmAtraso}
                    temEmprestimoEmDia={temEmprestimoEmDia}
                    onStatusAlterado={handleStatusAlterado}
                    historicoStatus={historicoStatus}
                  />
                ) : (
                  <div className="space-y-6">
                    {/* Foto centralizada */}
                    {dadosExibicao.foto_url && (
                      <div className="flex justify-center">
                        <AvatarCliente
                          fotoUrl={dadosExibicao.foto_url}
                          nome={dadosExibicao.nome}
                          tamanho="xl"
                          className="border-4 border-gray-100 shadow-lg"
                          onImageClick={(url) => setFotoAmpliada(url)}
                        />
                      </div>
                    )}

                    {/* Informações de contato */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <ItemInfo icone={FileText} label="Documento" valor={dadosExibicao.documento} />
                      <ItemInfo icone={Phone} label="Celular" valor={dadosExibicao.telefone_celular} />
                      <ItemInfo icone={Phone} label="Telefone Fixo" valor={dadosExibicao.telefone_fixo} />
                      <ItemInfo icone={Mail} label="E-mail" valor={dadosExibicao.email} />
                    </div>

                    {/* Endereços */}
                    <div className="grid grid-cols-1 gap-4">
                      <ItemInfo icone={MapPin} label="Endereço Residencial" valor={dadosExibicao.endereco} />
                      <ItemInfo icone={Building2} label="Endereço Comercial" valor={dadosExibicao.endereco_comercial} />
                    </div>

                    {/* Informações adicionais */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <ItemInfo 
                        icone={Calendar} 
                        label="Data de Cadastro" 
                        valor={dadosExibicao.data_cadastro ? formatarData(dadosExibicao.data_cadastro) : null} 
                      />
                      <ItemInfo 
                        icone={Route} 
                        label="Rotas" 
                        valor={dadosExibicao.rotas_nomes || (dadosExibicao.rotas_ids?.length ? `${dadosExibicao.rotas_ids.length} rota(s)` : null)} 
                      />
                      <ItemInfo 
                        icone={Tag} 
                        label="Segmento" 
                        valor={dadosExibicao.segmento_nome} 
                      />
                    </div>

                    {/* Permissões do Cliente */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className={`flex items-center gap-3 p-4 rounded-xl border ${
                        (dadosExibicao as any).permite_renegociacao 
                          ? 'bg-amber-50 border-amber-200' 
                          : 'bg-gray-50 border-gray-200'
                      }`}>
                        <TrendingUp className={`w-5 h-5 ${(dadosExibicao as any).permite_renegociacao ? 'text-amber-500' : 'text-gray-400'}`} />
                        <div>
                          <p className="text-xs text-gray-500">Renegociação</p>
                          <p className={`font-medium ${(dadosExibicao as any).permite_renegociacao ? 'text-amber-600' : 'text-gray-600'}`}>
                            {(dadosExibicao as any).permite_renegociacao ? 'Permitida' : 'Não permitida'}
                          </p>
                        </div>
                      </div>
                      <div className={`flex items-center gap-3 p-4 rounded-xl border ${
                        dadosExibicao.permite_emprestimo_adicional 
                          ? 'bg-green-50 border-green-200' 
                          : 'bg-gray-50 border-gray-200'
                      }`}>
                        <ShieldCheck className={`w-5 h-5 ${dadosExibicao.permite_emprestimo_adicional ? 'text-green-500' : 'text-gray-400'}`} />
                        <div>
                          <p className="text-xs text-gray-500">Empréstimo Adicional</p>
                          <p className={`font-medium ${dadosExibicao.permite_emprestimo_adicional ? 'text-green-600' : 'text-gray-600'}`}>
                            {dadosExibicao.permite_emprestimo_adicional ? 'Permitido' : 'Não permitido'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* GPS */}
                    {dadosExibicao.latitude && dadosExibicao.longitude && (
                      <ItemInfo 
                        icone={MapPinned} 
                        label="Localização GPS" 
                        valor={`${dadosExibicao.latitude}, ${dadosExibicao.longitude}`} 
                      />
                    )}

                    {/* Microseguros */}
                    {microseguros.length > 0 && (
                      <div className="bg-purple-50 rounded-xl p-5 border border-purple-100">
                        <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                          <Banknote className="w-5 h-5 text-purple-600" />
                          Microseguros Contratados ({microseguros.length})
                        </h3>
                        <div className="space-y-2">
                          {microseguros.map((ms, idx) => (
                            <div key={ms.id || idx} className="flex justify-between items-center bg-white p-3 rounded-lg">
                              <span className="text-gray-600">{formatarData(ms.data_venda)}</span>
                              <span className="font-semibold text-purple-700">{formatarMoeda(ms.valor)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Resumo financeiro */}
                    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-5 border border-blue-100">
                      <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                        <DollarSign className="w-5 h-5 text-blue-600" />
                        Resumo Financeiro
                      </h3>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div>
                          <p className="text-xs text-gray-500">Empréstimos Ativos</p>
                          <p className="text-xl font-bold text-blue-600">{totaisEmCobranca.quantidade}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Total Emprestado</p>
                          <p className="text-xl font-bold text-gray-900">{formatarMoeda(totaisEmCobranca.emprestado)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Total Pago</p>
                          <p className="text-xl font-bold text-green-600">{formatarMoeda(totaisEmCobranca.pago)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Saldo Devedor</p>
                          <p className="text-xl font-bold text-amber-600">{formatarMoeda(totaisEmCobranca.saldo)}</p>
                        </div>
                      </div>
                      {(cliente.parcelas_atrasadas || 0) > 0 && (
                        <div className="mt-4 flex items-center gap-2 text-red-600 bg-red-50 px-3 py-2 rounded-lg">
                          <AlertCircle className="w-4 h-4" />
                          <span className="text-sm font-medium">{cliente.parcelas_atrasadas} parcela(s) em atraso</span>
                        </div>
                      )}
                    </div>

                    {/* Observações */}
                    {dadosExibicao.observacoes && (
                      <div className="bg-gray-50 rounded-xl p-4">
                        <h3 className="font-semibold text-gray-900 mb-2 flex items-center gap-2">
                          <FileText className="w-4 h-4 text-gray-500" />
                          Observações
                        </h3>
                        <p className="text-gray-600 whitespace-pre-wrap">{dadosExibicao.observacoes}</p>
                      </div>
                    )}
                  </div>
                )
              )}

              {/* ABA: EMPRÉSTIMOS ATIVOS */}
              {abaAtiva === 'ativos' && (
                <div className="space-y-4">
                  {emprestimosAtivos.length > 0 ? (
                    emprestimosAtivos.map((emp) => (
                      <CardEmprestimo
                        key={emp.emprestimo_id}
                        emprestimo={emp}
                        expandido={emprestimoExpandido === emp.emprestimo_id}
                        onToggle={() => setEmprestimoExpandido(
                          emprestimoExpandido === emp.emprestimo_id ? null : emp.emprestimo_id
                        )}
                        parcelas={parcelas[emp.emprestimo_id] || []}
                        carregandoParcelas={carregandoParcelas === emp.emprestimo_id}
                        datasLiquidacao={datasLiquidacao}
                        totalPagoRealValor={totalPagoReal[emp.emprestimo_id]}
                        pagamentosPorParcela={pagamentosPorParcela[emp.emprestimo_id] || {}}
                        clienteIdAnexos={cliente?.id || null}
                        atrasoParcelas={atraso?.parcelas ?? null}
                        emAtraso={atraso ? !!atraso.emprestimos[emp.emprestimo_id] : undefined}
                        anexoAutorId={profile?.user_id || null}
                        anexoAutorNome={profile?.nome || null}
                        onRecarregar={() => recarregarTudo(emp.emprestimo_id)}
                        onRenegociar={(emprestimoId) => {
                          console.log('Renegociar empréstimo:', emprestimoId);
                          // TODO: Implementar modal de renegociação
                        }}
                        onQuitar={handleAbrirModalQuitar}
                        onFicha={setFichaAberta}
                        podeQuitar={podeQuitar}
                        liquidacaoId={liquidacaoId}
                        clienteNome={cliente?.nome || dadosExibicao?.nome}
                      />
                    ))
                  ) : (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                        <CheckCircle className="w-8 h-8 text-gray-400" />
                      </div>
                      <h3 className="text-lg font-semibold text-gray-900 mb-1">Nenhum empréstimo ativo</h3>
                      <p className="text-gray-500">Este cliente não possui empréstimos em andamento.</p>
                    </div>
                  )}
                </div>
              )}

              {/* ABA: HISTÓRICO */}
              {abaAtiva === 'historico' && (
                <div className="space-y-4">
                  {/* A vida do cadastro — criação, alterações de campo e
                      suspensões —, antes dos empréstimos encerrados. Só
                      aparece quando há registro: cadastro antigo que nunca
                      foi tocado desde 18/10/2026 não ganha seção vazia. */}
                  {historicoStatus.length > 0 && (
                    <div>
                      <h4 className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                        <Shield className="w-4 h-4 text-gray-400" />
                        Histórico do cadastro
                      </h4>
                      <div className="space-y-2">
                        {historicoStatus.map((h) => (
                          <LinhaHistoricoStatus key={h.id} h={h} />
                        ))}
                      </div>
                    </div>
                  )}

                  {emprestimosFinalizados.length > 0 && historicoStatus.length > 0 && (
                    <h4 className="flex items-center gap-2 text-sm font-semibold text-gray-700 pt-2">
                      <History className="w-4 h-4 text-gray-400" />
                      Empréstimos finalizados
                    </h4>
                  )}

                  {emprestimosFinalizados.length > 0 ? (
                    emprestimosFinalizados.map((emp) => (
                      <CardEmprestimo
                        key={emp.emprestimo_id}
                        emprestimo={emp}
                        expandido={emprestimoExpandido === emp.emprestimo_id}
                        onToggle={() => setEmprestimoExpandido(
                          emprestimoExpandido === emp.emprestimo_id ? null : emp.emprestimo_id
                        )}
                        parcelas={parcelas[emp.emprestimo_id] || []}
                        carregandoParcelas={carregandoParcelas === emp.emprestimo_id}
                        datasLiquidacao={datasLiquidacao}
                        totalPagoRealValor={totalPagoReal[emp.emprestimo_id]}
                        pagamentosPorParcela={pagamentosPorParcela[emp.emprestimo_id] || {}}
                        clienteIdAnexos={cliente?.id || null}
                        atrasoParcelas={atraso?.parcelas ?? null}
                        emAtraso={atraso ? !!atraso.emprestimos[emp.emprestimo_id] : undefined}
                        anexoAutorId={profile?.user_id || null}
                        anexoAutorNome={profile?.nome || null}
                        onFicha={setFichaAberta}
                      />
                    ))
                  ) : historicoStatus.length > 0 ? (
                    /* Com suspensão registrada, a aba não está vazia — o
                       bloco grande de "Nenhum histórico" contradiria o que
                       está logo acima. */
                    <p className="text-sm text-gray-400 pt-2">
                      Nenhum empréstimo finalizado.
                    </p>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                        <History className="w-8 h-8 text-gray-400" />
                      </div>
                      <h3 className="text-lg font-semibold text-gray-900 mb-1">Nenhum histórico</h3>
                      <p className="text-gray-500">Este cliente ainda não possui empréstimos finalizados.</p>
                    </div>
                  )}
                </div>
              )}

              {/* ABA: DOCUMENTOS E EVIDÊNCIAS */}
              {abaAtiva === 'documentos' && cliente?.id && (
                <AnexosCliente
                  clienteId={cliente.id}
                  enviadoPor={profile?.user_id || null}
                  enviadoPorNome={profile?.nome || null}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Modal de Quitação */}
      {modalQuitarAberto && emprestimoParaQuitar && liquidacaoId && rotaId && (
        <ModalQuitarEmprestimo
          isOpen={modalQuitarAberto}
          onClose={handleFecharModalQuitar}
          emprestimoId={emprestimoParaQuitar}
          clienteNome={cliente?.nome || dadosExibicao?.nome || ''}
          rotaId={rotaId}
          liquidacaoId={liquidacaoId}
          onQuitacaoSucesso={handleQuitacaoSucesso}
        />
      )}

      {/* Ficha do empréstimo */}
      {fichaAberta && (
        <ModalFichaEmprestimo
          emprestimoId={fichaAberta}
          clienteNome={cliente?.nome || dadosExibicao?.nome || ''}
          onClose={() => setFichaAberta(null)}
        />
      )}

      {fotoAmpliada && (
        <LightboxImagem url={fotoAmpliada} onClose={() => setFotoAmpliada(null)} />
      )}
    </div>
  );
}
'use client';

// ============================================================
// ListaVisitas — a lista "Parcelas por visita" (web), 04/12/2026
//
// Placar (Completas / Parciais / Não pagas) e uma linha por visita, ou por
// dia em que entrou dinheiro. Usada pelo Detalhe do cliente e pela Ficha.
// Espelho do componente do app (apprutea_android/src/components/
// ListaVisitas.tsx); a régua dos dois é utils/visitas.ts.
//
// No modo visita nenhum texto diz QUAL parcela: o pagamento cai na mais
// antiga em aberto, não na "da visita". Ver CLAUDE.md, "Parcelas por visita".
// ============================================================

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { buscarVisitas } from '@/services/visitas';
import { moeda } from '@/utils/moeda';
import { formatarDataPura } from '@/utils/dateFormat';
import { fracaoBr } from '@/utils/creditoEmTela';
import {
  abreVisita, legendaLinha, resumoVisitas,
  type LinhaVisita, type TipoVisita,
} from '@/utils/visitas';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (iso: string) => DIAS[new Date(iso + 'T12:00:00').getDay()] ?? '';
const diaMes = (iso: string) => formatarDataPura(iso).slice(0, 5);

const PILULA: Record<TipoVisita, { rotulo: string; cls: string }> = {
  COMPLETA: { rotulo: 'Completa', cls: 'bg-green-100 text-green-700' },
  PARCIAL: { rotulo: 'Parcial', cls: 'bg-amber-100 text-amber-700' },
  NAO_PAGO: { rotulo: 'Não pago', cls: 'bg-red-100 text-red-700' },
  HOJE: { rotulo: 'Hoje', cls: 'bg-gray-200 text-gray-600' },
  IMPORTADO: { rotulo: 'Importado', cls: 'bg-gray-200 text-gray-600' },
};

const FUNDO: Record<TipoVisita, string> = {
  COMPLETA: 'bg-green-50',
  PARCIAL: 'bg-amber-50',
  NAO_PAGO: 'bg-red-50',
  HOJE: 'bg-white',
  IMPORTADO: 'bg-gray-50',
};

const CIRCULO: Record<TipoVisita, string> = {
  COMPLETA: 'bg-green-100 text-green-700',
  PARCIAL: 'bg-amber-100 text-amber-700',
  NAO_PAGO: 'bg-red-100 text-red-700',
  HOJE: 'bg-gray-200 text-gray-600',
  IMPORTADO: 'bg-gray-200 text-gray-600',
};

export function ListaVisitas({
  emprestimoId, valorParcela, mostrarCredito, alturaMax = 'max-h-[28rem]',
}: {
  emprestimoId: string;
  valorParcela: number;
  /** Rota com "Trabalha com crédito": crédito usado aparece com o nome. Sem ele, "adiantamento". */
  mostrarCredito: boolean;
  alturaMax?: string;
}) {
  const [linhas, setLinhas] = useState<LinhaVisita[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalhou(false);
    const r = await buscarVisitas(emprestimoId);
    if (r) setLinhas(r);
    else setFalhou(true);
    setCarregando(false);
  }, [emprestimoId]);

  useEffect(() => { void carregar(); }, [carregar]);

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }
  if (falhou || !linhas) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-sm text-gray-600">
        <p>Não foi possível carregar as visitas.</p>
        <button
          type="button"
          onClick={() => void carregar()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50"
        >
          <RefreshCw className="w-4 h-4" /> Tentar de novo
        </button>
      </div>
    );
  }

  const r = resumoVisitas(linhas);

  return (
    <div className="space-y-3">
      {/* Placar (variante A, 04/12/2026): uma caixa só. Em cima, os dois
          totais do sistema anterior ("13 visitas · 10 pagamentos"; pagamento
          = visita com dinheiro); embaixo, como as visitas se dividem. */}
      <div>
        <div className="border border-gray-200 rounded-lg overflow-hidden bg-white">
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-1 px-3 py-2 bg-gray-100 border-b border-gray-200">
            <span className="flex items-baseline gap-1.5">
              <b className="text-xl font-extrabold text-gray-900 tabular-nums">{r.visitas}</b>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">visita{r.visitas === 1 ? '' : 's'}</span>
            </span>
            <span className="flex items-baseline gap-1.5">
              <b className="text-xl font-extrabold text-gray-900 tabular-nums">{r.completas + r.parciais}</b>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">pagamento{r.completas + r.parciais === 1 ? '' : 's'}</span>
            </span>
          </div>
          <div className="grid grid-cols-3">
            <div className="py-2 text-center">
              <p className="text-xl font-semibold text-green-600 tabular-nums">{r.completas}</p>
              <p className="text-[11px] uppercase tracking-wide text-gray-500">Completas</p>
            </div>
            <div className="py-2 text-center border-l border-gray-200">
              <p className="text-xl font-semibold text-amber-600 tabular-nums">{r.parciais}</p>
              <p className="text-[11px] uppercase tracking-wide text-gray-500">Parciais</p>
            </div>
            <div className="py-2 text-center border-l border-gray-200">
              <p className="text-xl font-semibold text-red-600 tabular-nums">{r.naoPagas}</p>
              <p className="text-[11px] uppercase tracking-wide text-gray-500">Não pagas</p>
            </div>
          </div>
        </div>
        {r.hojeAberto && <p className="text-xs text-gray-500 mt-1">a de hoje ainda em aberto</p>}
      </div>

      {linhas.length === 0 ? (
        <p className="text-center text-gray-500 py-4">Nenhuma visita ainda.</p>
      ) : (
        <div className={`border border-gray-200 rounded-lg overflow-hidden overflow-y-auto ${alturaMax}`}>
          {linhas.map((l, i) => {
            const leg = legendaLinha(l, linhas, valorParcela);
            const partes: ReactNode[] = [];
            if (l.tipo === 'IMPORTADO') {
              partes.push(`${l.recebimentos} pagamento${l.recebimentos === 1 ? '' : 's'} do sistema anterior, sem registro de visita`);
            }
            if (leg.adiantado && leg.visitaDe) partes.push(`adiantado · visita de ${diaMes(leg.visitaDe)}`);
            else if (leg.visitaDe) partes.push(`visita de ${diaMes(leg.visitaDe)}`);
            if (leg.parcelasEquiv != null) partes.push(`${fracaoBr(leg.parcelasEquiv)} parcelas`);
            if (leg.falta != null) partes.push(`faltou ${moeda(leg.falta)}`);
            if (leg.credito != null) {
              partes.push(mostrarCredito ? `usou crédito ${moeda(leg.credito)}` : `adiantamento ${moeda(leg.credito)}`);
            }
            if (leg.recebimentos != null) partes.push(`${leg.recebimentos} recebimentos`);
            if (leg.estornado != null) {
              partes.push(<span key="est"><s>{moeda(leg.estornado)}</s> estornado</span>);
            }
            const abre = abreVisita(linhas, i);
            const p = PILULA[l.tipo];
            return (
              <div
                key={`${l.visita ?? 'imp'}-${l.data}-${i}`}
                className={`flex items-center gap-3 px-3 py-2 ${FUNDO[l.tipo]} ${i > 0 ? 'border-t border-gray-200' : ''}`}
              >
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${abre ? CIRCULO[l.tipo] : ''}`}>
                  {abre ? (l.visita ?? '—') : ''}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-900">
                    {l.tipo === 'IMPORTADO' ? `até ${formatarDataPura(l.data)}` : diaMes(l.data)}
                    {l.tipo !== 'IMPORTADO' && <span className="text-xs text-gray-500"> {diaSemana(l.data)}</span>}
                  </p>
                  {partes.length > 0 && (
                    <p className="text-xs text-gray-500">
                      {partes.map((x, k) => <span key={k}>{k > 0 ? ' · ' : ''}{x}</span>)}
                    </p>
                  )}
                </div>
                <span className={`text-sm tabular-nums whitespace-nowrap ${l.tipo === 'NAO_PAGO' ? 'text-red-600 font-semibold' : 'text-gray-900'}`}>
                  {moeda(l.dinheiro)}
                </span>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${p.cls}`}>
                  {p.rotulo}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

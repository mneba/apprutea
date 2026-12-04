'use client';

// =====================================================================
// O "?" do parâmetro "Parcelas por visita" (Configurações da Rota)
// =====================================================================
//
// Pedido do Mauricio em 04/12/2026: explicar a mudança e MOSTRAR como a tela
// do vendedor fica. As duas telas abaixo usam o MESMO exemplo (diário, 20 ×
// 36,00, o cliente pagou 186,00 em 6 visitas) para a comparação ser direta.
//
// Os números são de exemplo, escritos à mão — não é cliente real. Se a tela
// do app mudar (components/ListaVisitas.tsx, ParcelasModal.tsx), mude aqui.
// Regra da visão: CLAUDE.md, "Parcelas por visita".

import { useEffect, useState, type ReactNode } from 'react';
import { HelpCircle, X } from 'lucide-react';

type Tipo = 'COMPLETA' | 'PARCIAL' | 'NAO_PAGO' | 'HOJE';

const VISITAS: { n: number; dia: string; valor: string; tipo: Tipo; leg?: string }[] = [
  { n: 1, dia: '01/12 seg', valor: '36,00', tipo: 'COMPLETA' },
  { n: 2, dia: '02/12 ter', valor: '30,00', tipo: 'PARCIAL', leg: 'faltou 6,00' },
  { n: 3, dia: '03/12 qua', valor: '0,00', tipo: 'NAO_PAGO' },
  { n: 4, dia: '04/12 qui', valor: '72,00', tipo: 'COMPLETA', leg: '2 parcelas · 2 recebimentos' },
  { n: 5, dia: '05/12 sex', valor: '30,00', tipo: 'PARCIAL', leg: 'faltou 6,00' },
  { n: 6, dia: '06/12 sáb', valor: '18,00', tipo: 'PARCIAL', leg: 'faltou 18,00' },
  { n: 7, dia: '08/12 seg', valor: '0,00', tipo: 'HOJE' },
];

const PARCELAS: { n: number; venc: string; leg?: string; estado: 'PAGO' | 'PARCIAL' | 'PAGAR' | 'ABERTO' }[] = [
  { n: 1, venc: '01/12', leg: 'Pago em 01/12', estado: 'PAGO' },
  { n: 2, venc: '02/12', leg: 'Pago em 04/12', estado: 'PAGO' },
  { n: 3, venc: '03/12', leg: 'Pago em 04/12', estado: 'PAGO' },
  { n: 4, venc: '04/12', leg: 'Pago em 05/12', estado: 'PAGO' },
  { n: 5, venc: '05/12', leg: 'Pago em 06/12', estado: 'PAGO' },
  { n: 6, venc: '06/12', leg: 'Parcial · 6,00 · falta 30,00', estado: 'PAGAR' },
  { n: 7, venc: '08/12', estado: 'ABERTO' },
];

const PILULA: Record<Tipo, [string, string]> = {
  COMPLETA: ['bg-green-100 text-green-700', 'Completa'],
  PARCIAL: ['bg-amber-100 text-amber-700', 'Parcial'],
  NAO_PAGO: ['bg-red-100 text-red-700', 'Não pago'],
  HOJE: ['bg-gray-200 text-gray-600', 'Hoje'],
};
const FUNDO: Record<Tipo, string> = {
  COMPLETA: 'bg-green-50', PARCIAL: 'bg-amber-50', NAO_PAGO: 'bg-red-50', HOJE: 'bg-white',
};

function Celular({ titulo, rodape, children }: { titulo: string; rodape: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{titulo}</p>
      <div className="rounded-[22px] bg-gray-900 p-1.5 w-full max-w-[300px]">
        <div className="rounded-[17px] bg-white overflow-hidden text-[12px] leading-snug">
          <div className="bg-gray-800 text-white px-3 py-2">
            <p className="font-semibold text-[13px]">Cliente exemplo</p>
            <p className="text-[10px] text-white/70">Diário · 20 × 36,00</p>
          </div>
          <div className="p-2 flex flex-col gap-2">
            <div className="rounded-lg bg-blue-800 text-white px-2.5 py-2 flex flex-col gap-1.5">
              <div className="flex justify-between gap-2">
                <div>
                  <p className="text-[10px] text-white/70">Empréstimo</p>
                  <p className="font-bold text-[15px] tabular-nums">720,00</p>
                </div>
                <div className="text-[10px] text-white/80 flex flex-col justify-center gap-0.5">
                  <span className="flex justify-between gap-3">Recebido <b className="text-white tabular-nums">186,00</b></span>
                  <span className="flex justify-between gap-3">Restante <b className="text-white tabular-nums">534,00</b></span>
                </div>
              </div>
              <div className="h-1.5 rounded-full bg-white/25 overflow-hidden"><div className="h-full bg-emerald-400" style={{ width: '26%' }} /></div>
              <p className="text-[10px] text-white/85">{rodape}</p>
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AjudaParcelasPorVisita() {
  const [aberta, setAberta] = useState(false);

  useEffect(() => {
    if (!aberta) return;
    const fechar = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberta(false); };
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [aberta]);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="p-0.5 rounded-full text-gray-400 hover:text-blue-600 hover:bg-blue-50"
        aria-label="O que é Parcelas por visita"
        title="O que é Parcelas por visita"
      >
        <HelpCircle className="w-4 h-4" />
      </button>

      {aberta && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60" onClick={() => setAberta(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ajuda-ppv-titulo"
            className="relative bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <h3 id="ajuda-ppv-titulo" className="text-lg font-semibold text-gray-900">Parcelas por visita</h3>
              <button
                type="button"
                onClick={() => setAberta(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 flex flex-col gap-5 text-sm text-gray-700">
              <p>
                Com o parâmetro ligado, a lista do empréstimo mostra <b className="text-gray-900">uma linha por visita</b>, o
                dia em que a rota passou pelo cliente, com o que ele entregou ou &quot;Não pago&quot;. Em cima, um placar conta
                as visitas <b className="text-gray-900">completas</b> (entregou a parcela inteira), <b className="text-gray-900">parciais</b> (entregou
                menos) e <b className="text-gray-900">não pagas</b>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 justify-items-center">
                <Celular titulo="Desligado · por parcela" rodape="5 de 20 pagas · 1 parcial">
                  <div className="border border-gray-200 rounded-md overflow-hidden">
                    {PARCELAS.map((p, i) => (
                      <div key={p.n} className={`flex items-center gap-2 px-2 py-1.5 ${i ? 'border-t border-gray-200' : ''} ${p.estado === 'PAGO' ? 'bg-green-50' : ''}`}>
                        <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold flex-shrink-0 ${p.estado === 'PAGO' ? 'bg-green-100 text-green-700' : p.estado === 'PAGAR' ? 'bg-amber-100 text-amber-700' : 'bg-gray-200 text-gray-600'}`}>{p.n}</span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-gray-900">{p.venc}</span>
                          {p.leg && <span className="block text-[10px] text-gray-500">{p.leg}</span>}
                        </span>
                        <span className="tabular-nums">36,00</span>
                        {p.estado === 'PAGAR'
                          ? <span className="bg-emerald-600 text-white font-bold text-[10px] rounded px-1.5 py-0.5">$ Pagar</span>
                          : <span className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 ${p.estado === 'PAGO' ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'}`}>{p.estado === 'PAGO' ? 'Pago' : 'Não pago'}</span>}
                      </div>
                    ))}
                  </div>
                </Celular>

                <Celular titulo="Ligado · por visita" rodape="5,1 de 20 parcelas">
                  <div className="grid grid-cols-3 border border-gray-200 rounded-md overflow-hidden text-center">
                    <div className="py-1"><p className="text-base font-bold text-green-600">2</p><p className="text-[8px] uppercase tracking-wide text-gray-500">Completas</p></div>
                    <div className="py-1 border-l border-gray-200"><p className="text-base font-bold text-amber-600">3</p><p className="text-[8px] uppercase tracking-wide text-gray-500">Parciais</p></div>
                    <div className="py-1 border-l border-gray-200"><p className="text-base font-bold text-red-600">1</p><p className="text-[8px] uppercase tracking-wide text-gray-500">Não pagas</p></div>
                  </div>
                  <p className="text-[10px] text-gray-500 -mt-1">6 visitas · a de hoje ainda em aberto</p>
                  <div className="border border-gray-200 rounded-md overflow-hidden">
                    {VISITAS.map((v, i) => {
                      const [cls, rot] = PILULA[v.tipo];
                      return (
                        <div key={v.n} className={`flex items-center gap-2 px-2 py-1.5 ${i ? 'border-t border-gray-200' : ''} ${FUNDO[v.tipo]}`}>
                          <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold flex-shrink-0 ${cls}`}>{v.n}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-gray-900">{v.dia}</span>
                            {v.leg && <span className="block text-[10px] text-gray-500">{v.leg}</span>}
                          </span>
                          <span className={`tabular-nums ${v.tipo === 'NAO_PAGO' ? 'text-red-600 font-bold' : ''}`}>{v.valor}</span>
                          {v.tipo === 'HOJE'
                            ? <span className="bg-emerald-600 text-white font-bold text-[10px] rounded px-1.5 py-0.5">$ Pagar</span>
                            : <span className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 ${cls}`}>{rot}</span>}
                        </div>
                      );
                    })}
                  </div>
                </Celular>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <h4 className="font-semibold text-gray-900 mb-1.5">O que muda</h4>
                  <ul className="list-disc pl-5 space-y-1">
                    <li><b className="text-gray-900">Diário:</b> cada dia em que a rota abriu é uma visita. Dia sem liquidação não conta contra o cliente.</li>
                    <li><b className="text-gray-900">Semanal, quinzenal e mensal:</b> uma visita por vencimento. Pagamento feito em outro dia entra na visita mais próxima.</li>
                    <li>A visita de hoje sem pagamento <b className="text-gray-900">não é falta</b> até o dia fechar.</li>
                    <li>Os textos de pagamento, estorno, recibo e extrato <b className="text-gray-900">deixam de dizer o número da parcela</b>. O recibo mostra a data e quantas parcelas já foram pagas.</li>
                    <li>Rota migrada: os pagamentos do sistema anterior aparecem numa linha só, no topo.</li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-semibold text-gray-900 mb-1.5">O que não muda</h4>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>O pagamento continua indo para a <b className="text-gray-900">parcela mais antiga em aberto</b>. Na visita 4 do exemplo, os 72,00 completaram a parcela 2, pagaram a 3 e adiantaram 30,00 da 4.</li>
                    <li>Estorno, caixa, extrato e relatórios continuam iguais.</li>
                    <li>A lista por parcela segue a um toque (seletor <b className="text-gray-900">Visitas | Parcelas</b>), com o detalhe e o comprovante de cada uma.</li>
                  </ul>
                </div>
              </div>

              <p className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2">
                O vendedor só vê a nova lista a partir do <b>app 1.4.77</b>. Versão anterior continua mostrando por parcela,
                com o parâmetro ligado ou não. Rotas novas já nascem com ele ligado.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

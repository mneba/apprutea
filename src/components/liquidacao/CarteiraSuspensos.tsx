'use client';

// Carteira dos clientes SUSPENSOS da rota (30/11/2026).
//
// Desde sql/2026-11-30_suspenso_fora_da_cobranca.sql o suspenso sai da lista
// do dia, da meta e da carteira. O saldo dele continua existindo, e e aqui
// que o admin o ve: um rodape no cartao da Carteira, com o total, que abre a
// lista. Decisao do Mauricio: so tela, sem campo gravado.
//
// O numero e de HOJE (saldo atual dos suspensos), mesmo olhando dia fechado:
// a carteira gravada de um dia e um numero so e nao se decompoe depois.
// Sem suspenso, ou se a leitura falhar, o rodape nao aparece: e informacao a
// mais, nao parte da conta do dia.

import { useEffect, useState } from 'react';
import { ChevronRight, UserX, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { moeda } from '@/utils/moeda';
import { formatarDataPura } from '@/utils/dateFormat';

interface Suspenso {
  cliente_id: string;
  nome: string;
  consecutivo: string | null;
  saldo: number;
  emprestimos: number;
  suspenso_em: string | null;
  motivo: string | null;
}

export function RodapeCarteiraSuspensos({ rotaId }: { rotaId: string | null | undefined }) {
  const [lista, setLista] = useState<Suspenso[]>([]);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let vivo = true;
    setLista([]);
    if (!rotaId) return;
    createClient()
      .rpc('fn_carteira_suspensa_rota', { p_rota_id: rotaId })
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) { console.error('❌ carteira de suspensos:', error.message); return; }
        setLista(((data || []) as any[]).map(r => ({ ...r, saldo: Number(r.saldo || 0) })));
      }, () => { /* rede: o rodape so nao aparece */ });
    return () => { vivo = false; };
  }, [rotaId]);

  if (lista.length === 0) return null;
  const total = lista.reduce((s, r) => s + r.saldo, 0);

  return (
    <>
      <button
        onClick={() => setAberto(true)}
        className="w-full flex items-center gap-2 px-3 py-2 border-t border-gray-100 bg-gray-50/70 hover:bg-gray-100 transition-colors text-left rounded-b-lg"
      >
        <UserX className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />
        <span className="text-[11px] font-semibold text-gray-600 uppercase tracking-wide">Ver carteira de suspensos</span>
        <span className="text-[10px] text-gray-500">· {lista.length}</span>
        <span className="ml-auto text-xs font-bold text-gray-700 tabular-nums">{moeda(total)}</span>
        <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
      </button>

      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setAberto(false)} />
          <div className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <UserX className="w-5 h-5 text-gray-500" />
                  Carteira de suspensos
                </h2>
                <p className="text-sm text-gray-500">
                  {lista.length} cliente(s) · saldo de hoje, fora da carteira da rota
                </p>
              </div>
              <button onClick={() => setAberto(false)} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="space-y-2">
                {lista.map(s => (
                  <div key={s.cliente_id} className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-gray-100">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 break-words">
                        {s.nome}
                        {s.consecutivo && <span className="text-gray-400 font-normal"> · {s.consecutivo}</span>}
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {s.suspenso_em
                          ? `Suspenso em ${formatarDataPura(s.suspenso_em)}`
                          : 'Suspensão anterior a 16/10/2026'}
                        {s.emprestimos > 1 && ` · ${s.emprestimos} empréstimos`}
                      </p>
                      {s.motivo && <p className="text-[11px] text-gray-400 break-words">{s.motivo}</p>}
                    </div>
                    <span className="text-sm font-bold text-gray-800 tabular-nums whitespace-nowrap">{moeda(s.saldo)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between">
              <span className="text-sm text-gray-500">Total suspenso</span>
              <span className="text-base font-bold text-gray-900 tabular-nums">{moeda(total)}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

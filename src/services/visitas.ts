// ============================================================
// visitas — leitura da lista "Parcelas por visita" (web)
//
// `fn_visitas_emprestimo` (sql/2026-12-04_parcelas_por_visita.sql). Só
// leitura. Falha devolve null: a tela diz que não carregou e oferece tentar
// de novo — lista vazia faria parecer que o cliente nunca foi visitado.
// ============================================================

import { createClient } from '@/lib/supabase/client';
import { linhaDeRpc, type LinhaVisita } from '@/utils/visitas';

export async function buscarVisitas(emprestimoId: string): Promise<LinhaVisita[] | null> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('fn_visitas_emprestimo', { p_emprestimo_id: emprestimoId });
  if (error) {
    console.error('❌ visitas do empréstimo:', error.message);
    return null;
  }
  return ((data || []) as Record<string, unknown>[]).map(linhaDeRpc);
}

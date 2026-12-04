'use client';

// ============================================================
// useTrabalhaCredito — o parâmetro de TELA da rota (web)
//
// Espelho de apprutea_android/src/hooks/useTrabalhaCredito.ts. Mudou lá,
// muda aqui.
//
// `rotas.trabalha_credito` NÃO muda regra nenhuma: o crédito existe e funciona
// igual em toda rota. O parâmetro só decide se a tela mostra a palavra
// crédito, ou se o pago a mais aparece como fração de parcela. Ver
// sql/2026-11-18_rota_trabalha_credito.sql.
//
// Aceita a rota direto ou o empréstimo (a ficha só conhece o empréstimo).
//
// ⚠ Sem rota, ou com falha de leitura, devolve `true` — mostrar o crédito
// como hoje. Esconder por engano tiraria da tela um dinheiro que existe.
// ============================================================

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const supabase = createClient();
const TTL_MS = 60_000;

/** Os dois parâmetros de TELA da rota, lidos juntos e com o mesmo cache. */
interface ParametrosTela { credito: boolean; visita: boolean }
const PADRAO: ParametrosTela = { credito: true, visita: false };
const porRota = new Map<string, { valor: ParametrosTela; em: number }>();
const rotaDoEmprestimo = new Map<string, string>();

// Falha de leitura cai no padrão: crédito à mostra (esconder tira dinheiro da
// tela) e lista por PARCELA (a tela de antes de 04/12/2026). Se a coluna
// parcelas_por_visita ainda não existir no banco, lê só o crédito.
async function lerParametros(rotaId: string): Promise<ParametrosTela> {
  const c = porRota.get(rotaId);
  if (c && Date.now() - c.em < TTL_MS) return c.valor;
  let v: ParametrosTela = PADRAO;
  const { data, error } = await supabase
    .from('rotas')
    .select('trabalha_credito, parcelas_por_visita')
    .eq('id', rotaId)
    .single();
  if (!error && data) {
    const d = data as { trabalha_credito?: boolean; parcelas_por_visita?: boolean };
    v = { credito: d.trabalha_credito !== false, visita: d.parcelas_por_visita === true };
  } else {
    const r = await supabase.from('rotas').select('trabalha_credito').eq('id', rotaId).single();
    if (!r.error && r.data) v = { credito: (r.data as { trabalha_credito?: boolean }).trabalha_credito !== false, visita: false };
  }
  porRota.set(rotaId, { valor: v, em: Date.now() });
  return v;
}

async function lerPorEmprestimo(emprestimoId: string): Promise<ParametrosTela> {
  let rotaId = rotaDoEmprestimo.get(emprestimoId);
  if (!rotaId) {
    const { data, error } = await supabase
      .from('emprestimos')
      .select('rota_id')
      .eq('id', emprestimoId)
      .single();
    if (error || !data?.rota_id) return PADRAO;
    rotaId = data.rota_id as string;
    rotaDoEmprestimo.set(emprestimoId, rotaId);
  }
  return lerParametros(rotaId);
}

type Alvo = { rotaId?: string | null; emprestimoId?: string | null };

function useParametrosTela(alvo: Alvo): ParametrosTela {
  const { rotaId, emprestimoId } = alvo;
  const [valor, setValor] = useState<ParametrosTela>(() => {
    const c = rotaId ? porRota.get(rotaId) : undefined;
    return c?.valor ?? PADRAO;
  });

  useEffect(() => {
    if (!rotaId && !emprestimoId) { setValor(PADRAO); return; }
    let vivo = true;
    const p = rotaId ? lerParametros(rotaId) : lerPorEmprestimo(emprestimoId as string);
    p.then(
      v => { if (vivo) setValor(v); },
      () => { if (vivo) setValor(PADRAO); },
    );
    return () => { vivo = false; };
  }, [rotaId, emprestimoId]);

  return valor;
}

export function useTrabalhaCredito(alvo: Alvo): boolean {
  return useParametrosTela(alvo).credito;
}

/**
 * `rotas.parcelas_por_visita` (04/12/2026): a lista do empréstimo mostra uma
 * linha por VISITA em vez de uma por parcela. Só tela; o pagamento continua
 * linear. Falha de leitura devolve `false` — a lista por parcela de sempre.
 */
export function useParcelasPorVisita(alvo: Alvo): boolean {
  return useParametrosTela(alvo).visita;
}

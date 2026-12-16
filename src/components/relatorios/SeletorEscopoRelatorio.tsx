'use client';

// =====================================================================
// O seletor de escopo dos Relatórios, no TOPO da tela (06/12/2026)
// =====================================================================
//
// Pedido do Julio (23/11 e 03/12): o escopo ficava num "Exibindo: ▾" pequeno
// embaixo do título, enquanto o canto do topo — onde a Liquidação Diária tem o
// seletor grande — só mostrava um aviso apagado. Agora o relatório põe o seu
// seletor naquele canto, com a cara do SeletorLocalizacao, e a árvore de
// sempre (ArvoreEscopo, com busca) abre num painel grande.
//
// O estado continua sendo da PÁGINA (selecionadas): aqui só se desenha. O
// layout reserva o lugar (`#slot-escopo-relatorio`) e este componente entra
// nele por portal; sem o lugar, desenha onde foi chamado.
//
// A regra de contexto não muda: quem vem da Liquidação Diária numa rota abre
// o relatório nela (useEscopoInicial, na página).

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Loader2, MapPin, X } from 'lucide-react';
import ArvoreEscopo from './ArvoreEscopo';
import type { EstruturaVisivel } from '@/types/relatorios';

export const SLOT_ESCOPO_RELATORIO = 'slot-escopo-relatorio';

interface Props {
  estrutura: EstruturaVisivel | null;
  selecionadas: Set<string>;
  onChange: (rotas: Set<string>) => void;
  /** Idioma dos textos; padrão português. */
  idioma?: 'pt-BR' | 'es';
}

/** O rótulo em partes, como o caminho do seletor da Liquidação Diária. */
function rotuloEmPartes(estrutura: EstruturaVisivel | null, sel: Set<string>, es: boolean): string[] {
  const nRotas = (n: number) => es ? `${n} ruta${n > 1 ? 's' : ''}` : `${n} rota${n > 1 ? 's' : ''}`;
  if (sel.size === 0) return [];
  if (!estrutura) return [nRotas(sel.size)];

  const empresas: { nome: string; rotas: { id: string; nome: string }[] }[] = [];
  const paises: { nome: string; ids: string[] }[] = [];
  for (const p of estrutura.paises) {
    const ids: string[] = [];
    for (const e of p.estados) for (const c of e.cidades) for (const em of c.empresas) {
      const rotas = em.rotas.map((r) => ({ id: r.rota_id, nome: r.nome }));
      empresas.push({ nome: em.nome, rotas });
      ids.push(...rotas.map((r) => r.id));
    }
    paises.push({ nome: p.pais, ids });
  }
  const total = paises.reduce((s, p) => s + p.ids.length, 0);
  if (sel.size === total) return [es ? 'Todo' : 'Tudo'];

  // Todas as marcadas numa empresa só: nomeia a empresa.
  const daEmpresa = empresas.find((em) => em.rotas.some((r) => sel.has(r.id)));
  if (daEmpresa && Array.from(sel).every((id) => daEmpresa.rotas.some((r) => r.id === id))) {
    if (sel.size === daEmpresa.rotas.length) return [daEmpresa.nome];
    if (sel.size === 1) return [daEmpresa.nome, daEmpresa.rotas.find((r) => sel.has(r.id))!.nome];
    return [daEmpresa.nome, nRotas(sel.size)];
  }

  const pais = paises.find((p) => p.ids.length === sel.size && p.ids.every((i) => sel.has(i)));
  return [pais ? pais.nome : nRotas(sel.size)];
}

export default function SeletorEscopoRelatorio({ estrutura, selecionadas, onChange, idioma = 'pt-BR' }: Props) {
  const es = idioma === 'es';
  const [aberto, setAberto] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => { setSlot(document.getElementById(SLOT_ESCOPO_RELATORIO)); }, []);

  // Fecha ao clicar fora ou com Esc: a árvore é alta e não pode ficar presa
  // aberta sobre o relatório.
  useEffect(() => {
    if (!aberto) return;
    const fora = (ev: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(ev.target as Node)) setAberto(false);
    };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  const partes = useMemo(() => rotuloEmPartes(estrutura, selecionadas, es), [estrutura, selecionadas, es]);

  const conteudo = (
    <div className="relative min-w-0" ref={caixa}>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        title={es ? 'Elegir la empresa o ruta del informe' : 'Escolher a empresa ou rota do relatório'}
        className="flex items-center gap-2 px-3 py-2 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 transition-colors max-w-2xl min-w-0 overflow-hidden"
      >
        <MapPin className="w-4 h-4 text-blue-600 flex-shrink-0" />
        {partes.length === 0 ? (
          <span className="text-sm text-gray-500">{es ? 'Seleccione la empresa o ruta' : 'Selecione a empresa ou rota'}</span>
        ) : (
          <span className="flex items-center gap-1 text-sm min-w-0 overflow-hidden">
            {partes.map((p, i) => (
              <span key={i} className="flex items-center gap-1 min-w-0">
                {i > 0 && <ChevronRight className="w-3 h-3 text-gray-400 flex-shrink-0" />}
                <span className={`truncate ${i === partes.length - 1 ? 'text-gray-900 font-medium' : 'text-gray-500'}`}>
                  {p}
                </span>
              </span>
            ))}
          </span>
        )}
        <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>

      {aberto && (
        <div className="absolute left-0 top-full mt-2 w-96 max-w-[90vw] bg-white rounded-xl shadow-xl border border-gray-200 z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <span className="font-semibold text-gray-800">{es ? 'Alcance del informe' : 'Escopo do relatório'}</span>
            <button
              type="button"
              onClick={() => setAberto(false)}
              className="p-1 hover:bg-gray-100 rounded"
              aria-label={es ? 'Cerrar' : 'Fechar'}
            >
              <X className="w-4 h-4 text-gray-500" />
            </button>
          </div>
          <div className="p-3 max-h-[70vh] overflow-y-auto">
            {!estrutura ? (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" /> {es ? 'Cargando estructura…' : 'Carregando estrutura…'}
              </div>
            ) : (
              <ArvoreEscopo estrutura={estrutura} selecionadas={selecionadas} onChange={onChange} idioma={idioma} />
            )}
          </div>
        </div>
      )}
    </div>
  );

  return slot ? createPortal(conteudo, slot) : conteudo;
}

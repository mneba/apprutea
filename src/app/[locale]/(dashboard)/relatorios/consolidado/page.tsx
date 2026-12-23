'use client';

// =====================================================================
// CONSOLIDADO DO DIA (23/12/2026)
// =====================================================================
//
// A tela "Consolidados" do sistema anterior, pedida pelo cliente: o resumo
// da liquidação, um dia por vez, uma linha por rota e o total quando houver
// mais de uma rota marcada com liquidação no dia.
//
// No topo, as rotas que o usuário enxerga, cada uma com o status do dia
// (aberto, reaberto, fechado, sem liquidação); um clique marca ou desmarca.
// A tela abre com UMA rota: a que veio na URL (botão da Liquidação), senão a
// escolhida no menu superior. As setas pulam para o dia anterior/seguinte em
// que alguma rota marcada trabalhou; a data abre o seletor de dia.
//
// A conta é TODA do banco (fn_consolidado_dia): aqui só se soma entre rotas
// para a linha Total. Caixa e carteira somam entre rotas (retrato do mesmo
// dia). Regras de cada coluna em sql/2026-12-23_consolidado_do_dia.sql.
//
// ⚠ PORTUGUÊS E ESPANHOL, SEM MISTURAR (regra de 16/12/2026): todo texto sai
// de TEXTOS[idioma]. Mensagem do banco vem em português: em espanhol a tela
// mostra a sua.

import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import AjudaRelatorio, { type SecaoAjuda } from '@/components/relatorios/AjudaRelatorio';
import { Link } from '@/i18n/routing';
import { useUser } from '@/contexts/UserContext';
import { relatoriosService } from '@/services/relatorios';
import { useEstadoTela, chaveTela } from '@/lib/estadoTela';
import type { ConsolidadoDia, EstruturaVisivel, LinhaConsolidado } from '@/types/relatorios';
import { moeda } from '@/utils/moeda';
import { formatarDataPura, hojeNoFuso } from '@/utils/dateFormat';
import { baixarXlsx, type ColunaPlanilha } from '@/utils/xlsx';

type Idioma = 'pt-BR' | 'es';

/** Número sem o símbolo: a tabela inteira é dinheiro. */
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : moeda(v).replace(/^\$\s?/, '');

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Dia da semana de um `YYYY-MM-DD`, em UTC (o parse local recua um dia a oeste). */
const diaSemana = (d: string) => {
  const [a, m, dd] = d.substring(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, dd)).getUTCDay();
};

/** "2.2 Pegassus - Juan y Julio (50%)" → "2.2 Pegassus". O nome inteiro vai no title. */
const nomeCurto = (n: string) => n.split(' - ')[0].trim() || n;

const TEXTOS = {
  'pt-BR': {
    titulo: 'Consolidado',
    voltar: 'Voltar',
    erro: 'Não foi possível carregar o consolidado.',
    semRotas: 'Nenhuma rota no seu acesso.',
    nenhumaMarcada: 'Marque ao menos uma rota no topo.',
    filtrar: 'Filtrar rotas',
    todas: 'Marcar todas',
    limpar: 'Limpar',
    anterior: 'Dia anterior com movimento',
    seguinte: 'Próximo dia com movimento',
    escolherDia: 'Escolher o dia',
    semana: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'],
    status: { ABERTO: 'Aberto', REABERTO: 'Reaberto', FECHADO: 'Fechado', NENHUM: 'Sem liquidação' } as Record<string, string>,
    baixar: 'Baixar Excel',
    arquivo: 'consolidado',
    aba: 'Consolidado',
    total: 'Total',
    naoFecha: (v: string) => `A conta do dia não fecha por ${v}. Confira o Extrato da liquidação.`,
    rodape: 'Clientes é a contagem de hoje (com conta aberta, sem suspensos). Microsseguro é o saldo da conta no fim do dia.',
    c: {
      pais: 'País', cidade: 'Cidade', dia: 'Dia', rota: 'Rota / vendedor', clientes: 'Clientes',
      caixaIni: 'Caixa inicial', cobrado: 'Cobrado', vendas: 'Vendas', saidas: 'Saídas',
      entradas: 'Entradas', outros: 'Outros', caixaFim: 'Caixa final', carteira: 'Carteira',
      micro: 'Microsseguro',
    },
    ajuda: [
      {
        itens: [
          'O resumo da liquidação de um dia, uma linha por rota. Marque no topo as rotas que quer ver; com duas ou mais, aparece a linha Total.',
          'A bolinha de cada rota diz como está o dia escolhido: verde aberto, âmbar reaberto, azul fechado, vazia sem liquidação.',
          'As setas pulam para o dia anterior ou seguinte em que alguma rota marcada trabalhou. Clique na data para escolher outro dia.',
        ],
      },
      {
        titulo: 'Como cada coluna é calculada',
        itens: [
          '**Cobrado** pagamentos recebidos no dia, sem estornos e sem crédito usado.',
          '**Vendas** valor entregue nos empréstimos do dia; renegociação e venda importada não entram.',
          '**Saídas** despesas e retiradas da conta da rota. **Entradas** outras receitas da conta da rota.',
          '**Outros** ajustes, transferências e aportes do dia, com o sinal. Só aparece quando houver.',
          '**Caixa final** = caixa inicial + cobrado − vendas − saídas + entradas + outros.',
          '**Carteira** o que os clientes devem; no dia aberto, ao vivo.',
        ],
      },
      {
        titulo: 'Onde engana',
        itens: [
          '**Clientes** é a contagem de hoje: o sistema não guarda quantos clientes a rota tinha num dia passado.',
          '**Um alerta no caixa final** quer dizer que a conta do dia não fecha. É diferença real de caixa: confira o Extrato.',
        ],
      },
    ] as SecaoAjuda[],
  },
  es: {
    titulo: 'Consolidado',
    voltar: 'Volver',
    erro: 'No fue posible cargar el consolidado.',
    semRotas: 'Ninguna ruta en su acceso.',
    nenhumaMarcada: 'Marque al menos una ruta arriba.',
    filtrar: 'Filtrar rutas',
    todas: 'Marcar todas',
    limpar: 'Limpiar',
    anterior: 'Día anterior con movimiento',
    seguinte: 'Siguiente día con movimiento',
    escolherDia: 'Elegir el día',
    semana: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
    status: { ABERTO: 'Abierto', REABERTO: 'Reabierto', FECHADO: 'Cerrado', NENHUM: 'Sin liquidación' } as Record<string, string>,
    baixar: 'Descargar Excel',
    arquivo: 'consolidado',
    aba: 'Consolidado',
    total: 'Total',
    naoFecha: (v: string) => `La cuenta del día no cierra por ${v}. Revise el Extracto de la liquidación.`,
    rodape: 'Clientes es el conteo de hoy (con cuenta abierta, sin suspendidos). Microseguro es el saldo de la cuenta al final del día.',
    c: {
      pais: 'País', cidade: 'Ciudad', dia: 'Día', rota: 'Ruta / vendedor', clientes: 'Clientes',
      caixaIni: 'Caja inicial', cobrado: 'Recaudo', vendas: 'Ventas', saidas: 'Egresos',
      entradas: 'Ingresos', outros: 'Otros', caixaFim: 'Caja final', carteira: 'Cartera',
      micro: 'Microseguro',
    },
    ajuda: [
      {
        itens: [
          'El resumen de la liquidación de un día, una línea por ruta. Marque arriba las rutas que quiere ver; con dos o más, aparece la línea Total.',
          'El punto de cada ruta indica cómo está el día elegido: verde abierto, ámbar reabierto, azul cerrado, vacío sin liquidación.',
          'Las flechas saltan al día anterior o siguiente en que alguna ruta marcada trabajó. Haga clic en la fecha para elegir otro día.',
        ],
      },
      {
        titulo: 'Cómo se calcula cada columna',
        itens: [
          '**Recaudo** pagos recibidos en el día, sin reversiones y sin crédito usado.',
          '**Ventas** valor entregado en los préstamos del día; la renegociación y la venta importada no entran.',
          '**Egresos** gastos y retiros de la cuenta de la ruta. **Ingresos** otros ingresos de la cuenta de la ruta.',
          '**Otros** ajustes, transferencias y aportes del día, con su signo. Solo aparece cuando hay.',
          '**Caja final** = caja inicial + recaudo − ventas − egresos + ingresos + otros.',
          '**Cartera** lo que deben los clientes; en el día abierto, en vivo.',
        ],
      },
      {
        titulo: 'Dónde engaña',
        itens: [
          '**Clientes** es el conteo de hoy: el sistema no guarda cuántos clientes tenía la ruta en un día pasado.',
          '**Una alerta en la caja final** significa que la cuenta del día no cierra. Es diferencia real de caja: revise el Extracto.',
        ],
      },
    ] as SecaoAjuda[],
  },
};

const COR_STATUS: Record<string, string> = {
  ABERTO: 'bg-green-500 border-green-500',
  REABERTO: 'bg-amber-500 border-amber-500',
  FECHADO: 'bg-blue-500 border-blue-500',
};
const corStatus = (s: string | null | undefined) => (s && COR_STATUS[s]) || 'bg-white border-gray-300';

const PILULA_STATUS: Record<string, string> = {
  ABERTO: 'bg-green-100 text-green-700',
  REABERTO: 'bg-amber-100 text-amber-700',
  FECHADO: 'bg-blue-100 text-blue-700',
};

interface RotaVisivel { rota_id: string; nome: string; empresa: string }

export default function ConsolidadoPage() {
  const idioma: Idioma = useLocale().toLowerCase().startsWith('es') ? 'es' : 'pt-BR';
  const t = TEXTOS[idioma];
  const { localizacao } = useUser();
  const chaveEstado = chaveTela('rel-consolidado');

  const [estrutura, setEstrutura] = useState<EstruturaVisivel | null>(null);
  const [selecionadas, setSelecionadas] = useEstadoTela<Set<string>>(`${chaveEstado}|selecionadas`, () => new Set());
  const [dia, setDia] = useEstadoTela<string>(`${chaveEstado}|dia`, '');
  const [dados, setDados] = useState<ConsolidadoDia | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState('');
  const [ajudaAberta, setAjudaAberta] = useState(false);

  const iniciou = useRef(false);
  /** Dia veio do padrão (hoje): na 1ª carga, vai para o dia aberto da rota. */
  const ajustarAoAberto = useRef(false);
  const reqRef = useRef(0);
  const inputDiaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => setEstrutura(await relatoriosService.buscarEstrutura()))();
  }, []);

  const rotasVisiveis = useMemo<RotaVisivel[]>(() => {
    if (!estrutura) return [];
    const out: RotaVisivel[] = [];
    for (const p of estrutura.paises ?? [])
      for (const es of p.estados)
        for (const c of es.cidades)
          for (const em of c.empresas)
            for (const r of em.rotas) out.push({ rota_id: r.rota_id, nome: r.nome, empresa: em.nome });
    return out.sort((a, b) => a.nome.localeCompare(b.nome, undefined, { numeric: true }));
  }, [estrutura]);

  // ── Ponto de partida: a rota e o dia da URL, senão os guardados, senão a
  //    rota do menu superior e hoje. Uma vez só.
  useEffect(() => {
    if (iniciou.current || !estrutura) return;
    iniciou.current = true;
    const visiveis = new Set(rotasVisiveis.map((r) => r.rota_id));
    const q = new URLSearchParams(window.location.search);
    const rotaUrl = q.get('rota');
    const diaUrl = q.get('dia');
    const diaValido = diaUrl && /^\d{4}-\d{2}-\d{2}$/.test(diaUrl) ? diaUrl : null;

    if (rotaUrl && visiveis.has(rotaUrl)) {
      setSelecionadas(new Set([rotaUrl]));
    } else if (![...selecionadas].some((id) => visiveis.has(id))) {
      const inicial = localizacao.rota_id && visiveis.has(localizacao.rota_id)
        ? localizacao.rota_id
        : rotasVisiveis[0]?.rota_id;
      setSelecionadas(inicial ? new Set([inicial]) : new Set());
    }

    if (diaValido) setDia(diaValido);
    else if (!dia) {
      ajustarAoAberto.current = true;
      setDia(hojeNoFuso());
    }
  }, [estrutura, rotasVisiveis, selecionadas, setSelecionadas, dia, setDia, localizacao.rota_id]);

  // ── Carga: todas as rotas visíveis (o topo pinta o status de cada uma).
  const idsVisiveis = useMemo(() => rotasVisiveis.map((r) => r.rota_id), [rotasVisiveis]);
  useEffect(() => {
    if (!dia || idsVisiveis.length === 0) return;
    const req = ++reqRef.current;
    setCarregando(true);
    setErro(null);
    (async () => {
      const r = await relatoriosService.buscarConsolidadoDia(idsVisiveis, dia);
      if (req !== reqRef.current) return;
      setCarregando(false);
      if (!r.sucesso) {
        setErro(idioma === 'es' ? t.erro : r.mensagem || t.erro);
        setDados(null);
        return;
      }
      setDados(r);
      // Abriu em "hoje" sem liquidação: vai para o dia aberto da rota marcada.
      if (ajustarAoAberto.current) {
        ajustarAoAberto.current = false;
        const marcadas = r.linhas.filter((l) => selecionadas.has(l.rota_id));
        if (marcadas.length > 0 && marcadas.every((l) => !l.liquidacao_id)) {
          const aberto = marcadas.map((l) => l.dia_aberto).filter((d): d is string => !!d).sort().pop();
          if (aberto && aberto !== dia) setDia(aberto);
        }
      }
    })();
    // `selecionadas` fica fora de propósito: marcar rota não recarrega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dia, idsVisiveis, idioma]);

  const porRota = useMemo(() => {
    const m = new Map<string, LinhaConsolidado>();
    for (const l of dados?.linhas ?? []) m.set(l.rota_id, l);
    return m;
  }, [dados]);

  const linhas = useMemo(
    () => rotasVisiveis.filter((r) => selecionadas.has(r.rota_id)).map((r) => porRota.get(r.rota_id)).filter((l): l is LinhaConsolidado => !!l),
    [rotasVisiveis, selecionadas, porRota],
  );
  const comLiq = linhas.filter((l) => l.liquidacao_id);
  const mostraOutros = comLiq.some((l) => Math.abs(l.outros) > 0.004);

  const total = useMemo(() => {
    if (comLiq.length < 2) return null;
    const s = (f: (l: LinhaConsolidado) => number | null) => r2(comLiq.reduce((a, l) => a + Number(f(l) ?? 0), 0));
    return {
      clientes: comLiq.reduce((a, l) => a + l.clientes, 0),
      caixa_inicial: s((l) => l.caixa_inicial), cobrado: s((l) => l.cobrado), vendas: s((l) => l.vendas),
      saidas: s((l) => l.saidas), entradas: s((l) => l.entradas), outros: s((l) => l.outros),
      caixa_final: s((l) => l.caixa_final), carteira: s((l) => l.carteira), microseguro: s((l) => l.microseguro),
    };
  }, [comLiq]);

  // Setas: o dia vizinho mais próximo entre as rotas marcadas.
  const anterior = linhas.map((l) => l.dia_anterior).filter((d): d is string => !!d).sort().pop() ?? null;
  const seguinte = linhas.map((l) => l.dia_seguinte).filter((d): d is string => !!d).sort()[0] ?? null;

  const alternar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const filtradas = filtro.trim()
    ? rotasVisiveis.filter((r) => `${r.nome} ${r.empresa}`.toLowerCase().includes(filtro.trim().toLowerCase()))
    : rotasVisiveis;

  const rotuloStatus = (s: string | null) => t.status[s ?? 'NENHUM'] ?? s ?? t.status.NENHUM;

  const baixar = () => {
    if (!dia) return;
    type L = LinhaConsolidado & { _total?: boolean };
    const col: ColunaPlanilha<L>[] = [
      { titulo: t.c.pais, largura: 12, valor: (l) => (l._total ? t.total : l.pais) },
      { titulo: t.c.cidade, largura: 16, valor: (l) => (l._total ? '' : l.cidade) },
      { titulo: t.c.dia, largura: 14, valor: (l) => (l._total ? '' : rotuloStatus(l.status)) },
      { titulo: t.c.rota, largura: 44, valor: (l) => (l._total ? '' : `${l.rota_nome}${l.vendedor_nome ? ` (${l.vendedor_nome.trim()})` : ''}`) },
      { titulo: t.c.clientes, largura: 10, numero: true, valor: (l) => l.clientes },
      { titulo: t.c.caixaIni, largura: 14, numero: true, valor: (l) => l.caixa_inicial },
      { titulo: t.c.cobrado, largura: 14, numero: true, valor: (l) => (l.liquidacao_id || l._total ? l.cobrado : null) },
      { titulo: t.c.vendas, largura: 14, numero: true, valor: (l) => (l.liquidacao_id || l._total ? l.vendas : null) },
      { titulo: t.c.saidas, largura: 14, numero: true, valor: (l) => (l.liquidacao_id || l._total ? l.saidas : null) },
      { titulo: t.c.entradas, largura: 14, numero: true, valor: (l) => (l.liquidacao_id || l._total ? l.entradas : null) },
      ...(mostraOutros ? [{ titulo: t.c.outros, largura: 14, numero: true, valor: (l: L) => (l.liquidacao_id || l._total ? l.outros : null) }] : []),
      { titulo: t.c.caixaFim, largura: 14, numero: true, valor: (l) => l.caixa_final },
      { titulo: t.c.carteira, largura: 14, numero: true, valor: (l) => l.carteira },
      { titulo: t.c.micro, largura: 14, numero: true, valor: (l) => l.microseguro },
    ];
    const out: L[] = [...linhas];
    if (total) out.push({ ...(linhas[0] as LinhaConsolidado), ...total, liquidacao_id: null, _total: true });
    baixarXlsx(`${t.arquivo}_${dia}`, t.aba, col, out);
  };

  const td = 'px-2.5 py-2 whitespace-nowrap text-right';
  const neg = (v: number | null | undefined) => (v !== null && v !== undefined && v < 0 ? 'text-red-600' : '');

  return (
    <div className="flex flex-col h-full min-h-0 gap-2.5">
      {/* ── CABEÇALHO ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <Link href="/relatorios" className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500" aria-label={t.voltar}>
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h1 className="text-[22px] font-bold text-gray-900 leading-tight">{t.titulo}</h1>
          <AjudaRelatorio
            titulo={t.titulo}
            secoes={t.ajuda}
            idioma={idioma}
            aberta={ajudaAberta}
            onAbrir={() => setAjudaAberta(true)}
            onFechar={() => setAjudaAberta(false)}
          />
        </div>

        {/* ── NAVEGAÇÃO DE DIA ── */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => anterior && setDia(anterior)}
            disabled={!anterior || carregando}
            title={t.anterior}
            aria-label={t.anterior}
            className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => inputDiaRef.current?.showPicker?.()}
            title={t.escolherDia}
            className="relative flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-[13.5px] font-medium text-gray-800 hover:bg-gray-50 tabular-nums"
          >
            {carregando && <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" />}
            {dia ? `${t.semana[diaSemana(dia)]}, ${formatarDataPura(dia)}` : '—'}
            <input
              ref={inputDiaRef}
              id="consolidado-dia"
              type="date"
              value={dia}
              onChange={(e) => e.target.value && setDia(e.target.value)}
              className="absolute inset-0 opacity-0 pointer-events-none"
              tabIndex={-1}
              aria-label={t.escolherDia}
            />
          </button>
          <button
            onClick={() => seguinte && setDia(seguinte)}
            disabled={!seguinte || carregando}
            title={t.seguinte}
            aria-label={t.seguinte}
            className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={baixar}
            disabled={linhas.length === 0}
            className="ml-1.5 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-[12.5px] font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            {t.baixar}
          </button>
        </div>
      </div>

      {/* ── ROTAS (topo) ── */}
      {estrutura && rotasVisiveis.length > 0 && (
        <div className="flex-shrink-0 bg-white rounded-lg border border-gray-200 px-3 py-2 flex flex-col gap-2">
          <div className="flex items-center gap-3 flex-wrap text-[11.5px] text-gray-500">
            {rotasVisiveis.length > 12 && (
              <input
                id="consolidado-filtro"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder={t.filtrar}
                className="px-2 py-1 rounded-md border border-gray-200 text-[12.5px] text-gray-800 w-44"
              />
            )}
            {rotasVisiveis.length > 1 && (
              <>
                <button onClick={() => setSelecionadas(new Set(filtradas.map((r) => r.rota_id)))} className="text-blue-600 hover:underline">{t.todas}</button>
                <button onClick={() => setSelecionadas(new Set())} className="text-blue-600 hover:underline">{t.limpar}</button>
              </>
            )}
            <span className="flex items-center gap-3 ml-auto">
              {(['ABERTO', 'REABERTO', 'FECHADO', 'NENHUM'] as const).map((s) => (
                <span key={s} className="flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full border ${corStatus(s === 'NENHUM' ? null : s)}`} />
                  {t.status[s]}
                </span>
              ))}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {filtradas.map((r) => {
              const marcada = selecionadas.has(r.rota_id);
              const st = porRota.get(r.rota_id)?.status ?? null;
              return (
                <button
                  key={r.rota_id}
                  onClick={() => alternar(r.rota_id)}
                  aria-pressed={marcada}
                  title={`${r.nome} · ${r.empresa} · ${rotuloStatus(st)}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] border whitespace-nowrap ${
                    marcada
                      ? 'bg-blue-50 border-blue-500 text-blue-800 font-medium'
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full border flex-shrink-0 ${dados ? corStatus(st) : 'bg-gray-200 border-gray-200'}`} />
                  {nomeCurto(r.nome)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {erro && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 flex-shrink-0">{erro}</div>}

      {estrutura && rotasVisiveis.length === 0 && <p className="text-sm text-gray-500 p-4">{t.semRotas}</p>}

      {/* ── TABELA ── */}
      {rotasVisiveis.length > 0 && (
        <div className="flex-1 min-h-0 flex flex-col bg-white rounded-lg border border-gray-200 overflow-clip">
          {selecionadas.size === 0 ? (
            <p className="p-6 text-sm text-gray-500">{t.nenhumaMarcada}</p>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-[13px] tabular-nums">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gray-50 text-gray-500 font-semibold shadow-[inset_0_-1px_0_#e5e7eb]">
                    <th className="px-2.5 py-2 text-left whitespace-nowrap">{t.c.pais}</th>
                    <th className="px-2.5 py-2 text-left whitespace-nowrap">{t.c.cidade}</th>
                    <th className="px-2.5 py-2 text-left whitespace-nowrap">{t.c.dia}</th>
                    <th className="px-2.5 py-2 text-left whitespace-nowrap">{t.c.rota}</th>
                    <th className={td}>{t.c.clientes}</th>
                    <th className={td}>{t.c.caixaIni}</th>
                    <th className={td}>{t.c.cobrado}</th>
                    <th className={td}>{t.c.vendas}</th>
                    <th className={td}>{t.c.saidas}</th>
                    <th className={td}>{t.c.entradas}</th>
                    {mostraOutros && <th className={td}>{t.c.outros}</th>}
                    <th className={td}>{t.c.caixaFim}</th>
                    <th className={td}>{t.c.carteira}</th>
                    <th className={td}>{t.c.micro}</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    const tem = !!l.liquidacao_id;
                    const dif = Number(l.diferenca ?? 0);
                    const dinheiro = (v: number | null) => <td className={`${td} ${neg(v)}`}>{tem ? num(v) : '—'}</td>;
                    return (
                      <tr key={l.rota_id} className={`border-t border-gray-100 ${tem ? '' : 'text-gray-400'}`}>
                        <td className="px-2.5 py-2 whitespace-nowrap">{l.pais ?? '—'}</td>
                        <td className="px-2.5 py-2 whitespace-nowrap">{l.cidade ?? '—'}</td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[11.5px] font-medium ${tem ? PILULA_STATUS[l.status ?? ''] ?? 'bg-gray-100 text-gray-600' : 'bg-gray-100 text-gray-500'}`}>
                            {rotuloStatus(l.status)}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 min-w-[14rem]">
                          <div className={tem ? 'text-gray-900' : ''}>{l.rota_nome}</div>
                          {l.vendedor_nome && <div className="text-[11.5px] text-gray-500">{l.vendedor_nome.trim()}</div>}
                        </td>
                        <td className={td}>{l.clientes}</td>
                        {dinheiro(l.caixa_inicial)}
                        {dinheiro(l.cobrado)}
                        {dinheiro(l.vendas)}
                        {dinheiro(l.saidas)}
                        {dinheiro(l.entradas)}
                        {mostraOutros && dinheiro(l.outros)}
                        <td className={`${td} font-semibold ${neg(l.caixa_final)}`}>
                          {tem && Math.abs(dif) > 0.01 && (
                            <span title={t.naoFecha(num(dif))} className="inline-flex align-middle mr-1 text-amber-500">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {tem ? num(l.caixa_final) : '—'}
                        </td>
                        {dinheiro(l.carteira)}
                        {dinheiro(l.microseguro)}
                      </tr>
                    );
                  })}
                  {total && (
                    <tr className="border-t-2 border-gray-300 bg-gray-50 font-semibold text-gray-900">
                      <td className="px-2.5 py-2" colSpan={4}>{t.total}</td>
                      <td className={td}>{total.clientes}</td>
                      <td className={`${td} ${neg(total.caixa_inicial)}`}>{num(total.caixa_inicial)}</td>
                      <td className={td}>{num(total.cobrado)}</td>
                      <td className={td}>{num(total.vendas)}</td>
                      <td className={td}>{num(total.saidas)}</td>
                      <td className={td}>{num(total.entradas)}</td>
                      {mostraOutros && <td className={`${td} ${neg(total.outros)}`}>{num(total.outros)}</td>}
                      <td className={`${td} ${neg(total.caixa_final)}`}>{num(total.caixa_final)}</td>
                      <td className={td}>{num(total.carteira)}</td>
                      <td className={td}>{num(total.microseguro)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <p className="px-3 py-2 text-[11.5px] text-gray-400">{t.rodape}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

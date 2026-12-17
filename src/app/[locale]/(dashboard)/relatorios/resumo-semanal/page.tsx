'use client';

// =====================================================================
// RESUMO SEMANAL POR ROTA (16/12/2026)
// =====================================================================
//
// A planilha "Promedios" do Julio, que ele preenchia à mão semana a semana:
// uma rota por aba, uma coluna por semana, e uma aba Total. Cada aba baixa o
// seu Excel no formato da tela.
//
// A conta é TODA do banco (fn_resumo_semanal): aqui só se monta a grade e se
// soma entre rotas para a aba Total. Regras de cada linha no cabeçalho de
// sql/2026-12-16_resumo_semanal.sql.
//
// ⚠ Na aba Total, a média diária é a SOMA das médias das rotas (quanto o
// conjunto cobra por dia) e "dias" não existe: somar dias de rotas diferentes
// não diz nada. Caixa e carteira somam entre rotas, nunca entre semanas.
//
// ⚠ PORTUGUÊS E ESPANHOL, SEM MISTURAR (regra do Mauricio, 16/12/2026). Todo
// texto da tela, da ajuda e do Excel sai de TEXTOS[idioma]; os seletores e a
// ajuda recebem `idioma`. Mensagem do banco vem em português: em espanhol a
// tela mostra a sua própria, em vez de misturar.

import { ArrowLeft, Calendar, Download, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AjudaRelatorio, { type SecaoAjuda } from '@/components/relatorios/AjudaRelatorio';
import SeletorEscopoRelatorio from '@/components/relatorios/SeletorEscopoRelatorio';
import SeletorPeriodo from '@/components/relatorios/SeletorPeriodo';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/routing';
import { relatoriosService } from '@/services/relatorios';
import { useEstadoTela, chaveTela } from '@/lib/estadoTela';
import { useEscopoInicial } from '@/hooks/useEscopoInicial';
import type { EstruturaVisivel, LinhaResumoSemanal, ResumoSemanal } from '@/types/relatorios';
import { moeda } from '@/utils/moeda';
import { formatarDataPura, hojeNoFuso, somarDias } from '@/utils/dateFormat';
import { baixarXlsx, type ColunaPlanilha } from '@/utils/xlsx';

const TOTAL = '__total__';

/** Número sem o símbolo: a tabela inteira é dinheiro, o `$` em cada célula é ruído. */
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : moeda(v).replace(/^\$\s?/, '');

/** Segunda-feira de um `YYYY-MM-DD`, em UTC (o parse local recua um dia a oeste). */
const segunda = (d: string) => {
  const [a, m, dd] = d.substring(0, 10).split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, dd));
  return somarDias(d.substring(0, 10), -((t.getUTCDay() + 6) % 7));
};

const r2 = (n: number) => Math.round(n * 100) / 100;

interface Linha {
  rotulo: string;
  tipo: 'int' | 'din' | 'util';
  semanas: (number | null)[];
  periodo: number | null;
  destaque?: boolean;
  separa?: boolean;
}

type Idioma = 'pt-BR' | 'es';

const TEXTOS = {
  'pt-BR': {
    titulo: 'Resumo semanal',
    voltar: 'Voltar',
    gerar: 'Gerar',
    gerando: 'Gerando…',
    erro: 'Não foi possível gerar o relatório.',
    vazio1: 'Escolha as rotas e o período, e clique em',
    total: 'Total',
    rota: 'Rota',
    baixar: 'Baixar Excel',
    baixarAba: (n: string) => `Baixar a aba ${n} em Excel`,
    semRotas: 'Nenhuma rota do recorte está no seu acesso.',
    semanaAte: 'Semana até',
    periodo: 'Período',
    rodape: 'Semana de segunda a domingo, com a data do sábado. A primeira e a última podem estar cortadas pelo período.',
    rodapeTotal: ' No Total, a média diária é a soma das médias das rotas.',
    arquivo: 'resumo-semanal',
    abaPadrao: 'Resumo',
    l: {
      dias: 'Dias trabalhados',
      novos: 'Clientes novos',
      media: 'Média diária',
      mediaTotal: 'Média diária (soma das rotas)',
      cobrado: 'Cobrado',
      emprestado: 'Emprestado',
      gastos: 'Gastos',
      juros: 'Juros contratado',
      util: 'Lucro previsto',
      caixa: 'Caixa',
      carteira: 'Carteira',
      soma: 'Soma',
    },
    ajuda: [
      {
        itens: [
          'Uma coluna por semana, de segunda a domingo, com a data do sábado. A semana é a da liquidação: um dia operado com atraso conta na semana a que ele pertence.',
          'A aba Total soma as rotas do recorte. Cada aba baixa o seu Excel, no formato da tela.',
        ],
      },
      {
        titulo: 'Como cada linha é calculada',
        itens: [
          '**Clientes novos** primeiro empréstimo do cliente na rota; renovação não conta.',
          '**Média diária** cobrado dividido pelos dias em que a rota abriu na semana.',
          '**Cobrado** pagamentos recebidos, sem estornos e sem crédito usado.',
          '**Emprestado** valor entregue nos empréstimos da semana; venda importada de outro sistema não entra.',
          '**Gastos** saídas da rota que não são empréstimo, aporte nem transferência.',
          '**Juros contratado** juros dos empréstimos da semana, pela taxa de cada um.',
          '**Lucro previsto** juros contratado menos gastos.',
          '**Caixa e Carteira** posição no último dia aberto da semana. Soma é caixa mais carteira.',
        ],
      },
      {
        titulo: 'Onde engana',
        itens: [
          '**O Lucro previsto é projeção** o juros contratado entra nas semanas seguintes, se o cliente pagar.',
          '**Na aba Total** a média diária é a soma das médias das rotas, e os dias não aparecem.',
          '**Emprestado pode diferir do Liquidação por período** na semana em que uma rota foi importada: lá a carga entra, aqui não.',
        ],
      },
    ] as SecaoAjuda[],
  },
  es: {
    titulo: 'Resumen semanal',
    voltar: 'Volver',
    gerar: 'Generar',
    gerando: 'Generando…',
    erro: 'No fue posible generar el informe.',
    vazio1: 'Elija las rutas y el período, y haga clic en',
    total: 'Total',
    rota: 'Ruta',
    baixar: 'Descargar Excel',
    baixarAba: (n: string) => `Descargar la pestaña ${n} en Excel`,
    semRotas: 'Ninguna ruta del recorte está en su acceso.',
    semanaAte: 'Semana hasta',
    periodo: 'Período',
    rodape: 'Semana de lunes a domingo, con la fecha del sábado. La primera y la última pueden estar cortadas por el período.',
    rodapeTotal: ' En el Total, el promedio diario es la suma de los promedios de las rutas.',
    arquivo: 'resumen-semanal',
    abaPadrao: 'Resumen',
    l: {
      dias: 'Días trabajados',
      novos: 'Clientes nuevos',
      media: 'Promedio diario',
      mediaTotal: 'Promedio diario (suma de las rutas)',
      cobrado: 'Cobrado',
      emprestado: 'Prestado',
      gastos: 'Gastos',
      juros: 'Interés contratado',
      util: 'Utilidad prevista',
      caixa: 'Caja',
      carteira: 'Cartera',
      soma: 'Suma',
    },
    ajuda: [
      {
        itens: [
          'Una columna por semana, de lunes a domingo, con la fecha del sábado. La semana es la de la liquidación: un día operado con atraso cuenta en la semana a la que pertenece.',
          'La pestaña Total suma las rutas del recorte. Cada pestaña descarga su Excel, en el formato de la pantalla.',
        ],
      },
      {
        titulo: 'Cómo se calcula cada línea',
        itens: [
          '**Clientes nuevos** primer préstamo del cliente en la ruta; la renovación no cuenta.',
          '**Promedio diario** cobrado dividido por los días en que la ruta abrió en la semana.',
          '**Cobrado** pagos recibidos, sin reversiones y sin crédito usado.',
          '**Prestado** valor entregado en los préstamos de la semana; la venta importada de otro sistema no entra.',
          '**Gastos** salidas de la ruta que no son préstamo, aporte ni transferencia.',
          '**Interés contratado** interés de los préstamos de la semana, por la tasa de cada uno.',
          '**Utilidad prevista** interés contratado menos gastos.',
          '**Caja y Cartera** posición en el último día abierto de la semana. Suma es caja más cartera.',
        ],
      },
      {
        titulo: 'Dónde engaña',
        itens: [
          '**La Utilidad prevista es proyección** el interés contratado entra en las semanas siguientes, si el cliente paga.',
          '**En la pestaña Total** el promedio diario es la suma de los promedios de las rutas, y los días no aparecen.',
          '**Prestado puede diferir de Liquidación por período** en la semana en que una ruta fue importada: allá la carga entra, aquí no.',
        ],
      },
    ] as SecaoAjuda[],
  },
};

export default function ResumoSemanalPage() {
  const idioma: Idioma = useLocale().toLowerCase().startsWith('es') ? 'es' : 'pt-BR';
  const t = TEXTOS[idioma];
  const chaveEstado = chaveTela('rel-resumo-semanal');

  const [estrutura, setEstrutura] = useState<EstruturaVisivel | null>(null);
  const [selecionadas, setSelecionadas] = useEstadoTela<Set<string>>(`${chaveEstado}|selecionadas`, () => new Set());
  const [de, setDe] = useEstadoTela(`${chaveEstado}|de`, () => segunda(somarDias(hojeNoFuso(), -49)));
  const [ate, setAte] = useEstadoTela(`${chaveEstado}|ate`, () => hojeNoFuso());
  const [dados, setDados] = useEstadoTela<ResumoSemanal | null>(`${chaveEstado}|dados`, null);
  const [aba, setAba] = useEstadoTela<string>(`${chaveEstado}|aba`, TOTAL);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ajudaAberta, setAjudaAberta] = useState(false);

  useEffect(() => {
    (async () => setEstrutura(await relatoriosService.buscarEstrutura()))();
  }, []);

  useEscopoInicial(estrutura, selecionadas, setSelecionadas);

  const podeGerar = selecionadas.size > 0 && !!de && !!ate && ate >= de && !carregando;

  const gerar = useCallback(async () => {
    if (selecionadas.size === 0) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await relatoriosService.buscarResumoSemanal(Array.from(selecionadas), de, ate);
      if (!r.sucesso) {
        // A mensagem do banco é em português: em espanhol, a da tela.
        setErro(idioma === 'es' ? t.erro : r.mensagem || t.erro);
        setDados(null);
        return;
      }
      setDados(r);
      // Mantém a aba se a rota continua no recorte; senão volta ao Total.
      setAba((atual) => (atual === TOTAL || r.rotas.some((x) => x.rota_id === atual) ? atual : TOTAL));
    } finally {
      setCarregando(false);
    }
  }, [selecionadas, de, ate, idioma, t]);

  /** Todas as segundas do período, inclusive semana sem movimento. */
  const semanas = useMemo(() => {
    if (!dados?.de || !dados?.ate) return [];
    const out: string[] = [];
    const fim = segunda(dados.ate);
    for (let s = segunda(dados.de); s <= fim; s = somarDias(s, 7)) out.push(s);
    return out;
  }, [dados]);

  const rotas = dados?.rotas ?? [];

  /** As linhas da aba aberta. */
  const grade = useMemo<Linha[]>(() => {
    if (!dados) return [];
    const ehTotal = aba === TOTAL;
    const daRota = (rid: string) => {
      const m = new Map<string, LinhaResumoSemanal>();
      for (const l of dados.linhas) if (l.rota_id === rid) m.set(l.semana, l);
      return m;
    };
    const mapas = ehTotal ? rotas.map((r) => daRota(r.rota_id)) : [daRota(aba)];

    const soma = (s: string, f: (l: LinhaResumoSemanal) => number | null) => {
      let t = 0, tem = false;
      for (const m of mapas) {
        const l = m.get(s);
        const v = l ? f(l) : null;
        if (v !== null && v !== undefined) { t += Number(v); tem = true; }
      }
      return tem ? r2(t) : null;
    };
    const col = (f: (l: LinhaResumoSemanal) => number | null) => semanas.map((s) => soma(s, f));
    const total = (xs: (number | null)[]) => r2(xs.reduce<number>((a, b) => a + (b ?? 0), 0));
    /** Caixa e carteira do período: a última semana que tem posição. */
    const ultima = (xs: (number | null)[]) => {
      for (let i = xs.length - 1; i >= 0; i--) if (xs[i] !== null) return xs[i];
      return null;
    };

    const dias = col((l) => l.dias);
    const novos = col((l) => l.clientes_novos);
    const cobrado = col((l) => l.cobrado);
    const emprestado = col((l) => l.emprestado);
    const gastos = col((l) => l.gastos);
    const juros = col((l) => l.juros);
    const util = semanas.map((_, i) =>
      juros[i] === null && gastos[i] === null ? null : r2((juros[i] ?? 0) - (gastos[i] ?? 0)));
    // Média por rota (cobrado ÷ dias dela), somada entre rotas no Total.
    const media = col((l) => (l.dias > 0 ? l.cobrado / l.dias : null));
    const mediaPeriodo = (() => {
      let t = 0;
      for (const m of mapas) {
        let c = 0, d = 0;
        for (const l of m.values()) { c += Number(l.cobrado); d += l.dias; }
        if (d > 0) t += c / d;
      }
      return r2(t);
    })();
    // Caixa e carteira: a semana sem liquidação de uma rota não zera o Total.
    const caixa = col((l) => l.caixa);
    const carteira = col((l) => l.carteira);
    const somaCC = semanas.map((_, i) =>
      caixa[i] === null && carteira[i] === null ? null : r2((caixa[i] ?? 0) + (carteira[i] ?? 0)));

    const linhas: Linha[] = [];
    if (!ehTotal) linhas.push({ rotulo: t.l.dias, tipo: 'int', semanas: dias, periodo: total(dias) });
    linhas.push(
      { rotulo: t.l.novos, tipo: 'int', semanas: novos, periodo: total(novos) },
      { rotulo: ehTotal ? t.l.mediaTotal : t.l.media, tipo: 'din', semanas: media, periodo: mediaPeriodo },
      { rotulo: t.l.cobrado, tipo: 'din', semanas: cobrado, periodo: total(cobrado) },
      { rotulo: t.l.emprestado, tipo: 'din', semanas: emprestado, periodo: total(emprestado) },
      { rotulo: t.l.gastos, tipo: 'din', semanas: gastos, periodo: total(gastos) },
      { rotulo: t.l.juros, tipo: 'din', semanas: juros, periodo: total(juros) },
      { rotulo: t.l.util, tipo: 'util', semanas: util, periodo: total(util) },
      { rotulo: t.l.caixa, tipo: 'util', semanas: caixa, periodo: ultima(caixa), separa: true },
      { rotulo: t.l.carteira, tipo: 'din', semanas: carteira, periodo: ultima(carteira) },
      { rotulo: t.l.soma, tipo: 'util', semanas: somaCC, periodo: ultima(somaCC), destaque: true },
    );
    return linhas;
  }, [dados, aba, rotas, semanas, t]);

  const nomeAba = aba === TOTAL ? t.total : rotas.find((r) => r.rota_id === aba)?.rota_nome ?? t.rota;
  const rotuloSemana = (s: string) => formatarDataPura(somarDias(s, 5));

  const baixar = () => {
    if (!dados) return;
    const colunas: ColunaPlanilha<Linha>[] = [
      { titulo: t.semanaAte, largura: 30, valor: (l) => l.rotulo },
      ...semanas.map((s, i) => ({
        titulo: rotuloSemana(s),
        largura: 13,
        numero: true,
        valor: (l: Linha) => l.semanas[i],
      })),
      { titulo: t.periodo, largura: 14, numero: true, valor: (l) => l.periodo },
    ];
    const seguro = nomeAba.replace(/[\\/:*?"<>|[\]]/g, ' ').trim();
    baixarXlsx(`${t.arquivo}_${seguro}_${dados.de}_${dados.ate}`, seguro || t.abaPadrao, colunas, grade);
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-2.5">
      {/* ── CABEÇALHO ── */}
      <div className="flex items-start justify-between gap-3 flex-wrap flex-shrink-0">
        <div className="flex items-start gap-2.5">
          <Link href="/relatorios" className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 mt-1" aria-label={t.voltar}>
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-1.5">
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
            <SeletorEscopoRelatorio estrutura={estrutura} selecionadas={selecionadas} onChange={setSelecionadas} idioma={idioma} />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <SeletorPeriodo de={de} ate={ate} onChange={(d, a) => { setDe(d); setAte(a); }} compacto idioma={idioma} />
          <button
            onClick={gerar}
            disabled={!podeGerar}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-[13.5px] font-medium hover:bg-blue-700 disabled:bg-blue-200 disabled:cursor-not-allowed"
          >
            {carregando && <Loader2 className="w-4 h-4 animate-spin" />}
            {carregando ? t.gerando : t.gerar}
          </button>
        </div>
      </div>

      {erro && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 flex-shrink-0">{erro}</div>
      )}

      {!dados && !erro && (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-2">
          <Calendar className="w-10 h-10 text-gray-300" />
          <p className="text-sm text-gray-500">
            {t.vazio1} <b>{t.gerar}</b>.
          </p>
        </div>
      )}

      {dados && (
        <div className="flex-1 min-h-0 flex flex-col bg-white rounded-lg border border-gray-200 overflow-clip">
          {/* ── ABAS ── */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-100 flex-shrink-0">
            <div className="flex-1 min-w-0 overflow-x-auto">
              <div className="flex gap-1.5 w-max">
                {[{ rota_id: TOTAL, rota_nome: t.total }, ...rotas].map((r) => {
                  const ativa = aba === r.rota_id;
                  return (
                    <button
                      key={r.rota_id}
                      onClick={() => setAba(r.rota_id)}
                      aria-pressed={ativa}
                      className={`px-3 py-1.5 rounded-lg text-[12.5px] whitespace-nowrap border ${
                        ativa
                          ? 'bg-blue-600 border-blue-600 text-white font-medium'
                          : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'
                      } ${r.rota_id === TOTAL ? 'font-semibold' : ''}`}
                    >
                      {r.rota_nome}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              onClick={baixar}
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-medium hover:bg-emerald-700"
              title={t.baixarAba(nomeAba)}
            >
              <Download className="w-3.5 h-3.5" />
              {t.baixar}
            </button>
          </div>

          {rotas.length === 0 ? (
            <p className="p-6 text-sm text-gray-500">{t.semRotas}</p>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-[13px] tabular-nums">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="sticky left-0 z-20 bg-gray-50 text-left font-semibold text-gray-500 px-3 py-2 shadow-[inset_0_-1px_0_#e5e7eb] whitespace-nowrap">
                      {t.semanaAte}
                    </th>
                    {semanas.map((s) => (
                      <th key={s} className="bg-gray-50 text-right font-semibold text-gray-500 px-3 py-2 shadow-[inset_0_-1px_0_#e5e7eb] whitespace-nowrap">
                        {rotuloSemana(s).substring(0, 5)}
                      </th>
                    ))}
                    <th className="bg-gray-100 text-right font-semibold text-gray-700 px-3 py-2 shadow-[inset_0_-1px_0_#e5e7eb] whitespace-nowrap">
                      {t.periodo}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {grade.map((l) => {
                    const fmt = (v: number | null) => (l.tipo === 'int' ? (v === null ? '—' : String(v)) : num(v));
                    const cor = (v: number | null) => (l.tipo === 'util' && v !== null && v < 0 ? 'text-red-600' : '');
                    const fundo = l.destaque ? 'bg-gray-50 font-semibold' : '';
                    const borda = l.separa ? 'border-t-2 border-gray-200' : 'border-t border-gray-100';
                    return (
                      <tr key={l.rotulo} className={fundo}>
                        <td className={`sticky left-0 z-[1] ${l.destaque ? 'bg-gray-50' : 'bg-white'} px-3 py-1.5 text-gray-800 whitespace-nowrap ${borda}`}>
                          {l.rotulo}
                        </td>
                        {l.semanas.map((v, i) => (
                          <td key={semanas[i]} className={`text-right px-3 py-1.5 whitespace-nowrap ${borda} ${cor(v)}`}>
                            {fmt(v)}
                          </td>
                        ))}
                        <td className={`text-right px-3 py-1.5 whitespace-nowrap bg-gray-50 font-semibold ${borda} ${cor(l.periodo)}`}>
                          {fmt(l.periodo)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="px-3 py-2 text-[11.5px] text-gray-400">
                {t.rodape}
                {aba === TOTAL && t.rodapeTotal}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

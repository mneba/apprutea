'use client';

import { moeda } from '@/utils/moeda';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Search, 
  UserPlus,
  Users,
  UserCheck,
  UserX,
  AlertTriangle,
  ChevronDown,
  Loader2,
  AlertCircle,
  X,
  Download,
  FileSpreadsheet,
  RefreshCw
} from 'lucide-react';
import { useUser } from '@/contexts/UserContext';
import { comCache, chave, temCache, invalidarCache, TTL_LONGO } from '@/lib/cacheDados';
// `updated_at` é timestamptz do banco: formatar por aqui, que normaliza
// para UTC antes de converter para o fuso de quem olha.
import { formatarData, formatarDataHora } from '@/utils/dateFormat';
import { clientesService } from '@/services/clientes';
import { ModalNovaVenda } from '@/components/clientes';
import { ModalDetalhesCliente } from '@/components/clientes/ModalDetalhesCliente';
import type { ClienteComTotais, Segmento, RotaSimples } from '@/types/clientes';
import { useLocale } from 'next-intl';
import { baixarXlsx } from '@/utils/xlsx';
import {
  colunasEmprestimos, linhaTotal, montarCsv,
  nomeArquivoExportacao, nomeAbaExportacao,
} from '@/utils/exportacaoEmprestimos';

// =====================================================
// TIPOS
// =====================================================

type TipoOrdenacao = 'nome_asc' | 'nome_desc' | 'codigo_asc' | 'codigo_desc' | 'data_asc' | 'data_desc';

const FREQUENCIAS = ['DIARIO', 'SEMANAL', 'QUINZENAL', 'MENSAL', 'FLEXIVEL'] as const;
const LABEL_FREQUENCIA: Record<string, string> = {
  DIARIO: 'Diário',
  SEMANAL: 'Semanal',
  QUINZENAL: 'Quinzenal',
  MENSAL: 'Mensal',
  FLEXIVEL: 'Flexível',
};

// =====================================================
// COMPONENTES AUXILIARES
// =====================================================

function CardEstatistica({ 
  titulo, 
  valor, 
  icone: Icone, 
  corIcone, 
  corFundo,
  ativo = false,
  onClick
}: { 
  titulo: string; 
  valor: number; 
  icone: React.ElementType; 
  corIcone: string;
  corFundo: string;
  ativo?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left bg-white rounded-lg border px-2.5 py-1.5 hover:shadow-md transition-all ${
        ativo ? 'border-blue-500 ring-2 ring-blue-200' : 'border-gray-200'
      }`}
    >
      {/* Compacto desde 22/11/2026 (pedido do Julio): o topo da tela ocupava
          tanta altura que um notebook mostrava 1 a 3 clientes. Mesma
          informação — número e rótulo — numa linha só. */}
      <div className="flex items-center gap-2">
        <div className={`w-7 h-7 rounded-md ${corFundo} flex items-center justify-center flex-shrink-0`}>
          <Icone className={`w-4 h-4 ${corIcone}`} />
        </div>
        <div className="min-w-0 flex items-baseline gap-1.5">
          <p className="text-lg font-bold text-gray-900 tabular-nums">{valor}</p>
          <p className="text-xs text-gray-500 truncate">{titulo}</p>
        </div>
      </div>
    </button>
  );
}

function BadgeStatus({ status }: { status: string }) {
  const config = {
    ATIVO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Ativo' },
    INATIVO: { bg: 'bg-gray-100', text: 'text-gray-700', label: 'Inativo' },
    SUSPENSO: { bg: 'bg-red-100', text: 'text-red-700', label: 'Suspenso' },
  }[status] || { bg: 'bg-gray-100', text: 'text-gray-700', label: status };

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
      {config.label}
    </span>
  );
}

/**
 * Teto da consulta de clientes. Era o default implicito do servico (1000);
 * virou constante da tela porque o total do rodape precisa saber se a
 * lista foi cortada — total parcial exibido como se fosse completo e o
 * pior tipo de numero errado, o que parece certo.
 *
 * Folgado hoje: a maior empresa tem 509 clientes.
 */
const LIMITE_LISTA = 1000;

function TabelaClientes({
  clientes,
  onDetalhes,
  onNovaVenda,
  podeNovaVenda,
  truncada
}: {
  clientes: ClienteComTotais[];
  onDetalhes: (cliente: ClienteComTotais) => void;
  onNovaVenda: (cliente: ClienteComTotais) => void;
  podeNovaVenda?: boolean;
  /** A consulta bateu no limite: o total abaixo é parcial e precisa dizer isso. */
  truncada?: boolean;
}) {
  const formatarMoeda = (valor: number) => {
    return moeda(valor || 0);
  };

  // Pedido do Julio em 03/10/2026: o saldo total do filtro aplicado, no fim
  // da lista. Somado AQUI, da mesma lista que está sendo desenhada, e não
  // numa consulta própria — assim ele acompanha todo filtro (status, rota,
  // busca, periodicidade) sem que nenhum deles precise ser repetido, e
  // nunca mostra um total que não corresponde às linhas em tela.
  const totalSaldo = clientes.reduce((s, c) => s + Number(c.valor_saldo_devedor || 0), 0);

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden h-full flex flex-col">
      <div className="overflow-auto flex-1">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="px-3 py-2 text-left font-semibold text-gray-700 bg-gray-50 w-10"></th>
              {/* DOZE colunas viraram OITO, e `px-4` virou `px-3`. Pedido do
                  cliente de eliminar o scroll horizontal; aprovado pelo
                  Mauricio em 22/10/2026.

                  As que se juntaram identificam a MESMA pessoa ou a MESMA
                  forma de alcança-la, e separadas custavam quatro larguras:
                    Nome + Código + Documento  -> Cliente
                    Telefone + Endereço        -> Contato

                  `Última alteração` passou a aparecer só em tela larga. Ela
                  diz QUE mudou e não O QUE mudou, então ninguém decide nada
                  por ela na lista — o histórico do cliente é que responde
                  isso. */}
              <th className="px-3 py-2 text-left font-semibold text-gray-700 bg-gray-50">Cliente</th>
              <th className="px-3 py-2 text-left font-semibold text-gray-700 bg-gray-50">Contato</th>
              <th className="hidden lg:table-cell px-3 py-2 text-left font-semibold text-gray-700 bg-gray-50">Rota</th>
              <th className="px-3 py-2 text-right font-semibold text-gray-700 bg-gray-50">Saldo</th>
              <th className="px-3 py-2 text-center font-semibold text-gray-700 bg-gray-50">Empr.</th>
              <th className="px-3 py-2 text-center font-semibold text-gray-700 bg-gray-50">Status</th>
              <th className="hidden xl:table-cell px-3 py-2 text-left font-semibold text-gray-700 bg-gray-50">Alterado</th>
              <th className="px-4 py-2 text-center font-semibold text-gray-700 bg-gray-50">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {clientes.map((cliente) => (
              <tr 
                key={cliente.id} 
                className="hover:bg-gray-50 transition-colors cursor-pointer"
                onClick={() => onDetalhes(cliente)}
              >
                <td className="px-3 py-2">
                  <div className="relative w-8 h-8 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-xs font-semibold overflow-hidden">
                    <span>{cliente.nome?.charAt(0)?.toUpperCase() || '?'}</span>
                    {cliente.foto_url && (
                      <img
                        src={cliente.foto_url}
                        alt={cliente.nome}
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                      />
                    )}
                  </div>
                </td>
                {/* Cliente: nome em cima, codigo e documento embaixo. O
                    `min-w-0` com `truncate` e o que faz a coluna ENCOLHER em
                    vez de empurrar a tabela -- sem ele, `truncate` nao tem
                    efeito dentro de celula de tabela. */}
                <td className="px-3 py-2 min-w-0 max-w-[16rem]">
                  <p className="font-medium text-gray-900 truncate">{cliente.nome}</p>
                  <p className="text-xs text-gray-500 truncate">
                    <span className="font-mono">#{cliente.codigo_cliente}</span>
                    {cliente.documento && <> · {cliente.documento}</>}
                  </p>
                </td>
                {/* Contato: telefone em cima, endereco embaixo. O endereco e
                    a coluna que mais empurrava a largura -- texto livre, sem
                    limite. */}
                <td className="px-3 py-2 min-w-0 max-w-[14rem]">
                  <p className="text-gray-700 truncate">{cliente.telefone_celular || '-'}</p>
                  {cliente.endereco && (
                    <p className="text-xs text-gray-500 truncate" title={cliente.endereco}>
                      {cliente.endereco}
                    </p>
                  )}
                </td>
                <td className="hidden lg:table-cell px-3 py-2 text-gray-600 max-w-[10rem] truncate">
                  {cliente.rotas_nomes || '-'}
                </td>
                <td className="px-3 py-2 text-right font-medium text-gray-900 whitespace-nowrap">
                  {formatarMoeda(cliente.valor_saldo_devedor)}
                </td>
                <td className="px-3 py-2 text-center">
                  <div className="inline-flex items-center gap-1 text-sm">
                    {(cliente.qtd_emprestimos_ativos || 0) > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-green-600 font-medium">
                        {cliente.qtd_emprestimos_ativos}
                        <span className="text-green-500">✓</span>
                      </span>
                    )}
                    {(cliente.qtd_emprestimos_ativos || 0) > 0 && (cliente.qtd_emprestimos_vencidos || 0) > 0 && (
                      <span className="text-gray-400">/</span>
                    )}
                    {(cliente.qtd_emprestimos_vencidos || 0) > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-red-600 font-medium">
                        {cliente.qtd_emprestimos_vencidos}
                        <span className="text-red-500">⚠</span>
                      </span>
                    )}
                    {(cliente.qtd_emprestimos_ativos || 0) === 0 && (cliente.qtd_emprestimos_vencidos || 0) === 0 && (
                      <span className="text-gray-400">-</span>
                    )}
                  </div>
                  {Array.isArray((cliente as any).frequencias_vivas) && (cliente as any).frequencias_vivas.length > 0 && (
                    <div className="flex flex-wrap gap-1 justify-center mt-1">
                      {(cliente as any).frequencias_vivas.map((f: string) => (
                        <span key={f} className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-100">
                          {LABEL_FREQUENCIA[f] || f}
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-center">
                  <BadgeStatus status={cliente.status} />
                </td>
                {/* Diz QUE mudou, não o quê — o que mudou está na aba
                    Histórico do cliente. A hora vem no title porque na
                    coluna só a data cabe sem apertar a tabela. */}
                <td className="hidden xl:table-cell px-3 py-2 whitespace-nowrap text-gray-600"
                    title={cliente.updated_at ? formatarDataHora(cliente.updated_at) : undefined}>
                  {cliente.updated_at ? formatarData(cliente.updated_at) : '—'}
                </td>
                <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                  {/* Suspenso: o botão fica, apagado, e o clique abre o aviso
                      com o motivo em vez do formulário (ModalNovaVenda decide;
                      Julio, 14/10/2026). Escondê-lo deixava a pergunta "por
                      que não tem Nova Venda?" sem resposta. */}
                  {podeNovaVenda && (
                    <button
                      onClick={() => onNovaVenda(cliente)}
                      title={cliente.status === 'SUSPENSO' ? 'Cliente suspenso — clique para ver o motivo' : undefined}
                      className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                        cliente.status === 'SUSPENSO'
                          ? 'text-gray-500 bg-gray-200 hover:bg-gray-300'
                          : 'text-white bg-blue-600 hover:bg-blue-700'
                      }`}
                    >
                      Nova Venda
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>

          {/* Fica grudado no fim da área de rolagem, como o cabeçalho fica
              no começo: o total de uma lista de centenas de linhas não
              serve se for preciso rolar até o fim para vê-lo. */}
          <tfoot className="sticky bottom-0 z-10">
            <tr className="bg-gray-100 border-t-2 border-gray-300 font-semibold text-gray-800">
              {/* UMA CELULA POR COLUNA, cada uma com a MESMA classe
                  responsiva do seu cabecalho. `colSpan` atravessando
                  coluna escondida desalinha o rodape: o numero de colunas
                  muda com a largura, e o total de saldo sairia de baixo da
                  coluna Saldo. Antes eram colSpan 6 e 4 sobre doze colunas
                  fixas; com `hidden lg:` e `hidden xl:` isso deixou de
                  valer. */}
              <td className="px-3 py-2" />
              <td className="px-3 py-2 whitespace-nowrap" colSpan={2}>
                {clientes.length} cliente{clientes.length === 1 ? '' : 's'} no filtro
                {truncada && (
                  <span className="ml-2 font-normal text-xs text-amber-700">
                    — lista cortada no limite da consulta, total parcial
                  </span>
                )}
              </td>
              <td className="hidden lg:table-cell px-3 py-2" />
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                {formatarMoeda(totalSaldo)}
              </td>
              <td className="px-3 py-2" />
              <td className="px-3 py-2" />
              <td className="hidden xl:table-cell px-3 py-2" />
              <td className="px-3 py-2" />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function AvisoSelecioneEmpresa() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mb-4">
        <AlertCircle className="w-8 h-8 text-amber-600" />
      </div>
      <h3 className="text-lg font-semibold text-gray-900 mb-2">Selecione uma Empresa</h3>
      <p className="text-gray-500 text-center max-w-md">
        Para visualizar os clientes, selecione uma empresa no menu superior.
      </p>
    </div>
  );
}

function AvisoSemRotas() {
  return (
    <div className="flex items-center gap-3 p-4 bg-amber-50 rounded-xl border border-amber-200">
      <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />
      <div>
        <p className="text-sm font-medium text-amber-800">Nenhuma rota cadastrada</p>
        <p className="text-sm text-amber-700">
          Para cadastrar clientes, é necessário ter pelo menos uma rota. Acesse o módulo de Rotas para criar.
        </p>
      </div>
    </div>
  );
}

// =====================================================
// PÁGINA PRINCIPAL
// =====================================================

export default function ClientesPage() {
  const { localizacao, profile, isSuperAdmin, permissoes } = useUser();
  // Venda pelo web (Novo Cliente / Nova Venda) é permissão PRÓPRIA desde
  // 26/11/2026 (relato do Julio de 12/10): antes vinha com o Salvar de
  // Gestão de Clientes, e quem corrigia telefone também vendia. A régua do
  // banco é `fn_pode_venda_web` (as funções de venda a consultam); aqui a
  // leitura é a mesma — permissão VENDA_WEB (todos/guardar) — só para
  // decidir se o botão aparece. Editar cadastro continua com GESTAO_CLIENTES.
  // ADMIN vende sempre, sem os limites do vendedor (16/12/2026); quem tem só a
  // permissão vende dentro deles — o banco decide e pede autorização.
  const podeNovoCliente = isSuperAdmin
    || profile?.tipo_usuario === 'ADMIN'
    || permissoes?.['VENDA_WEB']?.pode_todos === true
    || permissoes?.['VENDA_WEB']?.pode_guardar === true;
  const empresaId = localizacao?.empresa_id;
  // Idioma da sessão — só a exportação usa: o arquivo vai para o cliente
  // final, que opera em espanhol. O resto desta tela tem português no código.
  const locale = useLocale();
  const rotaIdContexto = localizacao?.rota_id;
  const userId = profile?.user_id;

  const [clientes, setClientes] = useState<ClienteComTotais[]>([]);
  const [contagens, setContagens] = useState({ total: 0, ativos: 0, inativos: 0, suspensos: 0 });
  const [segmentos, setSegmentos] = useState<Segmento[]>([]);
  const [rotas, setRotas] = useState<RotaSimples[]>([]);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState('');
  const [frequenciasFiltro, setFrequenciasFiltro] = useState<string[]>([...FREQUENCIAS]);
  const [dropdownFreqAberto, setDropdownFreqAberto] = useState(false);
  const [statusFiltro, setStatusFiltro] = useState<string>('');
  // Abre na rota do cabeçalho (pedido do Julio, 12/10/2026). Até 22/11/2026
  // a rota do cabeçalho filtrava a lista CALADA enquanto a caixa mostrava
  // "Todas as Rotas" — e escolher outra rota na caixa não fazia nada, porque
  // `rotaIdContexto || rotaFiltro` dava sempre a do cabeçalho. Agora a caixa
  // é o filtro, nasce do cabeçalho e o acompanha quando ele muda.
  const [rotaFiltro, setRotaFiltro] = useState<string>(rotaIdContexto || '');
  useEffect(() => { setRotaFiltro(rotaIdContexto || ''); }, [rotaIdContexto]);

  // ─── Exportação ─────────────────────────────────────────────────────────
  //
  // Uma linha por EMPRÉSTIMO, como o relatório do sistema legado do cliente —
  // a exportação anterior era por cliente. Os dois formatos compartilham a
  // mesma definição de colunas (src/utils/exportacaoEmprestimos.ts), então não
  // podem divergir.
  //
  // Os dados NÃO vêm da lista em tela: aquela está paginada e filtrada por
  // busca. A exportação vai ao banco pela empresa (e pela rota, se houver
  // filtro de rota ativo) para trazer a carteira completa.
  const [exportando, setExportando] = useState(false);

  const exportar = async (formato: 'csv' | 'xlsx') => {
    if (!empresaId || exportando) return;
    setExportando(true);
    try {
      const linhas = await clientesService.exportarEmprestimos(empresaId, rotaFiltro || null);
      if (linhas.length === 0) {
        alert('Não há empréstimos para exportar com os filtros atuais.');
        return;
      }
      const colunas = colunasEmprestimos(locale);
      const dados = [...linhas, linhaTotal(linhas, locale)];
      const nome = nomeArquivoExportacao(locale);

      if (formato === 'xlsx') {
        baixarXlsx(`${nome}.xlsx`, nomeAbaExportacao(locale), colunas, dados);
      } else {
        const url = URL.createObjectURL(montarCsv(colunas, dados));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${nome}.csv`;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch (e: any) {
      console.error('Erro ao exportar:', e);
      alert('Não foi possível exportar: ' + (e?.message || 'erro desconhecido'));
    } finally {
      setExportando(false);
    }
  };
  
  // Novos estados para ordenação
  const [ordenacao, setOrdenacao] = useState<TipoOrdenacao>('nome_asc');
  const [menuExportarAberto, setMenuExportarAberto] = useState(false);
  
  const [modalNovaVenda, setModalNovaVenda] = useState(false);
  const [clienteSelecionado, setClienteSelecionado] = useState<ClienteComTotais | null>(null);
  
  // Modal de detalhes
  const [modalDetalhes, setModalDetalhes] = useState(false);
  const [clienteDetalhes, setClienteDetalhes] = useState<ClienteComTotais | null>(null);

  // Ordenar clientes
  const clientesOrdenados = useMemo(() => {
    const lista = [...clientes];
    
    switch (ordenacao) {
      case 'nome_asc':
        return lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      case 'nome_desc':
        return lista.sort((a, b) => b.nome.localeCompare(a.nome, 'pt-BR'));
      case 'codigo_asc':
        return lista.sort((a, b) => (a.codigo_cliente || 0) - (b.codigo_cliente || 0));
      case 'codigo_desc':
        return lista.sort((a, b) => (b.codigo_cliente || 0) - (a.codigo_cliente || 0));
      case 'data_asc':
        return lista.sort((a, b) => new Date(a.data_cadastro || 0).getTime() - new Date(b.data_cadastro || 0).getTime());
      case 'data_desc':
        return lista.sort((a, b) => new Date(b.data_cadastro || 0).getTime() - new Date(a.data_cadastro || 0).getTime());
      default:
        return lista;
    }
  }, [clientes, ordenacao]);

  const estatisticas = useMemo(() => contagens, [contagens]);

  const temRotas = rotas.length > 0;

  // Carregar dados
  const carregarDados = useCallback(async (opts?: { forcar?: boolean }) => {
    if (!empresaId) return;

    const forcar = opts?.forcar;
    const rotaParam = rotaFiltro || undefined;
    const freqParam = frequenciasFiltro;

    // Busca digitada não entra no cache: encheria o Map com uma chave por
    // tecla e o resultado é efêmero de qualquer forma.
    const cacheavel = !busca;
    const chaveLista = chave('clientes:lista', empresaId, rotaParam, statusFiltro, freqParam);
    const chaveBase = chave('clientes:base', empresaId, rotaParam, freqParam);

    // Só mostra o "carregando" de tela cheia quando não há nada para exibir.
    // Com cache quente a troca é instantânea e a revalidação é silenciosa.
    const temTudoEmCache = cacheavel && temCache(chaveLista) && temCache(chaveBase);
    if (!temTudoEmCache) setLoading(true);

    try {
      const [rotasData, segmentosData] = await Promise.all([
        comCache(chave('clientes:rotas', empresaId), () => clientesService.buscarRotasEmpresa(empresaId), { ttlMs: TTL_LONGO, forcar }),
        comCache(chave('clientes:segmentos'), () => clientesService.buscarSegmentos(), { ttlMs: TTL_LONGO, forcar }),
      ]);
      setRotas(rotasData);
      setSegmentos(segmentosData);

      // Carregar clientes: lista filtrada (tabela) + base sem filtro de status (contagens)
      const buscarLista = () => clientesService.buscarClientes({
        empresa_id: empresaId,
        rota_id: rotaParam,
        status: (statusFiltro as 'ATIVO' | 'INATIVO' | 'SUSPENSO') || undefined,
        busca: busca || undefined,
        frequencias: freqParam,
        limite: LIMITE_LISTA,
      } as any);
      const buscarBase = () => clientesService.buscarClientes({
        empresa_id: empresaId,
        rota_id: rotaParam,
        busca: busca || undefined,
        frequencias: freqParam,
        limite: LIMITE_LISTA,
      } as any);

      const [clientesData, baseParaContagem] = await Promise.all([
        cacheavel ? comCache(chaveLista, buscarLista, { forcar }) : buscarLista(),
        cacheavel ? comCache(chaveBase, buscarBase, { forcar }) : buscarBase(),
      ]);
      setClientes(clientesData);
      setContagens({
        total: baseParaContagem.length,
        ativos: baseParaContagem.filter(c => c.status === 'ATIVO').length,
        inativos: baseParaContagem.filter(c => c.status === 'INATIVO').length,
        suspensos: baseParaContagem.filter(c => c.status === 'SUSPENSO').length,
      });
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      setLoading(false);
    }
  }, [empresaId, rotaFiltro, statusFiltro, busca, frequenciasFiltro]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  const handleNovaVenda = (cliente?: ClienteComTotais) => {
    setClienteSelecionado(cliente || null);
    setModalNovaVenda(true);
  };

  const handleSucessoVenda = () => {
    setModalNovaVenda(false);
    setClienteSelecionado(null);
    // A venda muda saldos e status do cliente: derruba o cache do módulo
    // (e o do financeiro, que soma os mesmos lançamentos).
    invalidarCache('clientes:');
    invalidarCache('financeiro:');
    carregarDados({ forcar: true });
  };

  // Derruba o cache do módulo e busca de novo. `invalidarCache` antes do
  // `forcar` porque o forçar só ignora a leitura da chave corrente — as
  // outras combinações de filtro continuariam servindo o valor velho.
  const atualizar = () => {
    invalidarCache('clientes:');
    carregarDados({ forcar: true });
  };

  const handleFiltroStatus = (status: string) => {
    if (statusFiltro === status) {
      setStatusFiltro('');
    } else {
      setStatusFiltro(status);
    }
  };

  const limparFiltros = () => {
    setBusca('');
    setStatusFiltro('');
    setRotaFiltro('');
  };

  // Se não tem empresa selecionada
  if (!empresaId) {
    return (
      <div className="h-full flex items-center justify-center p-4">
        <AvisoSelecioneEmpresa />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* ===== HEADER FIXO ===== */}
      {/* Topo compacto (22/11/2026, pedido do Julio de 12/10): título,
          indicadores e "Novo Cliente" numa linha; filtros na seguinte. Antes
          eram quatro blocos empilhados (~270px) e a lista ficava com 1 a 3
          clientes num notebook. Mesmas informações e filtros. */}
      <div className="flex-shrink-0 space-y-2 pb-2 border-b border-gray-200">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-xl font-bold text-gray-900">Clientes</h1>

        {/* Cards de Estatísticas */}
        <div className="order-3 w-full lg:order-none lg:w-auto lg:flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <CardEstatistica
            titulo="Total"
            valor={estatisticas.total}
            icone={Users}
            corIcone="text-blue-600"
            corFundo="bg-blue-100"
            ativo={!statusFiltro}
            onClick={() => setStatusFiltro('')}
          />
          <CardEstatistica
            titulo="Ativos"
            valor={estatisticas.ativos}
            icone={UserCheck}
            corIcone="text-green-600"
            corFundo="bg-green-100"
            ativo={statusFiltro === 'ATIVO'}
            onClick={() => handleFiltroStatus('ATIVO')}
          />
          <CardEstatistica
            titulo="Inativos"
            valor={estatisticas.inativos}
            icone={UserX}
            corIcone="text-gray-600"
            corFundo="bg-gray-100"
            ativo={statusFiltro === 'INATIVO'}
            onClick={() => handleFiltroStatus('INATIVO')}
          />
          <CardEstatistica
            titulo="Suspensos"
            valor={estatisticas.suspensos}
            icone={AlertTriangle}
            corIcone="text-red-600"
            corFundo="bg-red-100"
            ativo={statusFiltro === 'SUSPENSO'}
            onClick={() => handleFiltroStatus('SUSPENSO')}
          />
        </div>

          {podeNovoCliente && (
            <button
              onClick={() => handleNovaVenda()}
              disabled={!temRotas}
              title={!temRotas ? 'Cadastre pelo menos uma rota primeiro' : undefined}
              className={`ml-auto lg:ml-0 flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                temRotas 
                  ? 'bg-blue-600 text-white hover:bg-blue-700' 
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              Novo Cliente
            </button>
          )}
        </div>

        {/* Aviso sem rotas */}
        {!temRotas && <AvisoSemRotas />}

        {/* Filtros e Controles
            `flex-wrap`: a linha tem seis controles de largura própria, e sem
            poder quebrar ela espremia o único que encolhe — a busca. */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
          {/* Busca
              `min-w-[18rem]` é o conserto da reclamação do Julio em
              09/10/2026: *"ao digitar um nome, como Julio, aparece
              praticamente só uma letra"*. `flex-1` sozinho tem
              `flex-basis: 0`, então o campo recebia apenas a sobra dos
              outros controles — e não sobrava nada. Com piso, ele deixa de
              encolher e a linha quebra no lugar de esmagá-lo. */}
          <div className="relative flex-1 min-w-[18rem]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, documento, telefone..."
              className="w-full pl-10 pr-4 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          {/* Filtro de Periodicidade (multi-seleção) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setDropdownFreqAberto(v => !v)}
              className="flex items-center gap-2 pl-4 pr-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 cursor-pointer whitespace-nowrap"
            >
              <span className="text-sm text-gray-700">
                {frequenciasFiltro.length === FREQUENCIAS.length
                  ? 'Todas as periodicidades'
                  : frequenciasFiltro.length === 0
                  ? 'Nenhuma periodicidade'
                  : `${frequenciasFiltro.length} periodicidade(s)`}
              </span>
              <ChevronDown className="w-4 h-4 text-gray-400" />
            </button>
            {dropdownFreqAberto && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setDropdownFreqAberto(false)} />
                <div className="absolute right-0 mt-1 z-20 w-52 bg-white border border-gray-200 rounded-xl shadow-lg p-2">
                  <div className="flex items-center justify-between px-2 py-1 mb-1 border-b border-gray-100">
                    <button
                      type="button"
                      onClick={() => setFrequenciasFiltro([...FREQUENCIAS])}
                      className="text-[11px] text-blue-600 hover:underline"
                    >Todas</button>
                    <button
                      type="button"
                      onClick={() => setFrequenciasFiltro([])}
                      className="text-[11px] text-gray-500 hover:underline"
                    >Limpar</button>
                  </div>
                  {FREQUENCIAS.map(f => {
                    const marcada = frequenciasFiltro.includes(f);
                    return (
                      <label key={f} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={marcada}
                          onChange={() => setFrequenciasFiltro(prev =>
                            marcada ? prev.filter(x => x !== f) : [...prev, f]
                          )}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-sm text-gray-700">{LABEL_FREQUENCIA[f]}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          {rotas.length > 1 && (
            <div className="relative">
              <select
                value={rotaFiltro}
                onChange={(e) => setRotaFiltro(e.target.value)}
                className="appearance-none pl-4 pr-10 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="">Todas as Rotas</option>
                {rotas.map(r => (
                  <option key={r.id} value={r.id}>{r.nome}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
            </div>
          )}

          {/* Atualizar
              A lista tem cache de 5 minutos em memória, e mudança vinda de
              FORA desta tela — importação, o app do vendedor, outro admin —
              não tem como avisá-la. Sem este botão, a única saída era F5:
              em 16/10/2026 uma importação de 38 clientes não apareceu e
              pareceu importação falha. */}
          <button
            onClick={atualizar}
            disabled={loading}
            title="Recarregar do banco, ignorando o cache de 5 minutos"
            className="flex items-center gap-2 px-4 py-1.5 text-sm bg-white border border-gray-300 rounded-lg
                       hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>

          {/* Ordenação */}
          <div className="relative">
            <select
              value={ordenacao}
              onChange={(e) => setOrdenacao(e.target.value as TipoOrdenacao)}
              className="appearance-none pl-4 pr-10 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="nome_asc">Nome A-Z</option>
              <option value="nome_desc">Nome Z-A</option>
              <option value="codigo_asc">Código ↑</option>
              <option value="codigo_desc">Código ↓</option>
              <option value="data_desc">Mais recentes</option>
              <option value="data_asc">Mais antigos</option>
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
          </div>

          {/* Exportar */}
          <div className="relative">
            <button
              onClick={() => setMenuExportarAberto(!menuExportarAberto)}
              className="flex items-center gap-2 px-4 py-1.5 text-sm bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            >
              <Download className="w-4 h-4" />
              Exportar
              <ChevronDown className="w-4 h-4" />
            </button>
            
            {menuExportarAberto && (
              <>
                <div 
                  className="fixed inset-0 z-10" 
                  onClick={() => setMenuExportarAberto(false)} 
                />
                <div className="absolute right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg z-20 py-1 min-w-[160px]">
                  <button
                    onClick={() => {
                      exportar('csv');
                      setMenuExportarAberto(false);
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Exportar CSV
                  </button>
                  <button
                    onClick={() => {
                      exportar('xlsx');
                      setMenuExportarAberto(false);
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Exportar Excel
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Limpar Filtros */}
          {(busca || statusFiltro || rotaFiltro) && (
            <button
              onClick={limparFiltros}
              className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
            >
              <X className="w-4 h-4" />
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* ===== ÁREA DE CONTEÚDO COM SCROLL ===== */}
      <div className="flex-1 overflow-auto pt-2">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          </div>
        ) : clientesOrdenados.length > 0 ? (
          <TabelaClientes
            clientes={clientesOrdenados}
            truncada={clientesOrdenados.length >= LIMITE_LISTA}
            onDetalhes={(cliente) => {
              setClienteDetalhes(cliente);
              setModalDetalhes(true);
            }}
            onNovaVenda={(cliente) => handleNovaVenda(cliente)}
            podeNovaVenda={podeNovoCliente}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <Users className="w-8 h-8 text-gray-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Nenhum cliente encontrado</h3>
            <p className="text-gray-500 text-center max-w-md mb-4">
              {busca || statusFiltro || rotaFiltro 
                ? 'Tente ajustar os filtros de busca.'
                : 'Comece cadastrando seu primeiro cliente.'}
            </p>
            {!busca && !statusFiltro && !rotaFiltro && temRotas && podeNovoCliente && (
              <button
                onClick={() => handleNovaVenda()}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700"
              >
                <UserPlus className="w-5 h-5" />
                Cadastrar Cliente
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modal de Nova Venda */}
      {empresaId && userId && (
        <ModalNovaVenda
          isOpen={modalNovaVenda}
          onClose={() => setModalNovaVenda(false)}
          cliente={clienteSelecionado}
          segmentos={segmentos}
          rotas={rotas}
          empresaId={empresaId}
          userId={userId}
          rotaIdContexto={rotaIdContexto}
          onSucesso={handleSucessoVenda}
        />
      )}

      {/* Modal de Detalhes do Cliente */}
      <ModalDetalhesCliente
        isOpen={modalDetalhes}
        onClose={() => {
          setModalDetalhes(false);
          setClienteDetalhes(null);
        }}
        cliente={clienteDetalhes}
        /* `atualizar` e nao `carregarDados`: este era chamado SEM argumento,
           entao caia no cache de 5 minutos e devolvia a lista velha. O
           sintoma era suspender um cliente e o contador de suspensos nao
           mexer — e a linha dele na tabela continuar como estava. */
        onClienteAtualizado={atualizar}
      />
    </div>
  );
}
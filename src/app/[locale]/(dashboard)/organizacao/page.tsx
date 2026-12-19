'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Building2,
  MapPin,
  Users,
  CreditCard,
  Plus,
  Loader2,
  ChevronLeft,
  AlertTriangle,
  X,
  UserCheck,
  Percent,
  Trash2,
  Edit,
  Calendar,
  Settings,
  CalendarOff,
  CalendarCheck,
  CalendarX,
  GripVertical,
  Search,
  Save,
  Shield,
  RotateCcw,
} from 'lucide-react';
import { useUser } from '@/contexts/UserContext';
import { comCache, chave, temCache, invalidarCache } from '@/lib/cacheDados';
import { organizacaoService } from '@/services/organizacao';
import type { PreviaResetRota } from '@/services/organizacao';
import { usuariosService } from '@/services/usuarios';
import type { EmpresaResumo, RotaResumo, ResumoGeral, VendedorDisponivel, Socio, Cidade } from '@/types/organizacao';
import ModalGerenciarCidades from '@/components/organizacao/ModalGerenciarCidades';
import AjudaParcelasPorVisita from '@/components/organizacao/AjudaParcelasPorVisita';
import { ExcluirCadastro } from '@/components/ui/ExcluirCadastro';
import { erroDocumento, paisDoFuso } from '@/utils/documento';

type ViewMode = 'empresas' | 'rotas';

// O que o reset apaga, na ordem em que o operador precisa ler. Fora do
// componente de proposito: lista estavel nao tem por que renascer a cada
// render, e aqui ela nao se mistura com a contagem de hooks.
const ITENS_RESET: { chave: string; rotulo: string }[] = [
  { chave: 'clientes_apagados', rotulo: 'Clientes apagados' },
  { chave: 'clientes_desvinculados', rotulo: 'Clientes desvinculados' },
  { chave: 'emprestimos', rotulo: 'Empréstimos' },
  { chave: 'parcelas', rotulo: 'Parcelas' },
  { chave: 'pagamentos', rotulo: 'Pagamentos' },
  { chave: 'liquidacoes', rotulo: 'Liquidações' },
  { chave: 'lancamentos', rotulo: 'Lançamentos' },
  { chave: 'notas', rotulo: 'Notas' },
  { chave: 'solicitacoes', rotulo: 'Solicitações' },
  { chave: 'ordem_visita', rotulo: 'Ordem de visita' },
  { chave: 'historico_cliente', rotulo: 'Histórico de cliente' },
  { chave: 'anexos', rotulo: 'Anexos' },
  { chave: 'microseguro_vendas', rotulo: 'Vendas de microsseguro' },
  { chave: 'nao_pagos', rotulo: 'Não pagos' },
  { chave: 'renovacoes_pendentes', rotulo: 'Renovações pendentes' },
  { chave: 'vendas_pendentes', rotulo: 'Vendas pendentes' },
  { chave: 'movimentacoes_pendentes', rotulo: 'Movimentações pendentes' },
  { chave: 'importacoes', rotulo: 'Importações SmartPay' },
];

// ⚠ `$` e DUAS casas decimais. Regra do Mauricio em 04/11/2026: o sistema
// opera na América Latina, não existe campo de moeda no schema, e já há duas
// moedas na base — então `currency: 'BRL'` aqui seria inventar o país, que é
// o erro que custou a limpeza de `R$` nos dois apps. Não copie o
// `formatarMoeda` de outras telas desta pasta: 41 deles ainda usam BRL.
const moedaReset = (v: number) =>
  '$ ' +
  new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v || 0);

// =====================================================
// COMPONENTES AUXILIARES
// =====================================================

function CardEstatistica({
  titulo,
  valor,
  icone: Icone,
  corIcone,
  corFundo,
}: {
  titulo: string;
  valor: number;
  icone: React.ElementType;
  corIcone: string;
  corFundo: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3">
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-lg ${corFundo} flex items-center justify-center flex-shrink-0`}>
          <Icone className={`w-5 h-5 ${corIcone}`} />
        </div>
        <div className="min-w-0">
          <p className="text-xl font-bold text-gray-900">{valor}</p>
          <p className="text-xs text-gray-500 truncate">{titulo}</p>
        </div>
      </div>
    </div>
  );
}

export default function OrganizacaoPage() {
  const { profile, localizacao, setLocalizacao, loading: loadingUser } = useUser();
  
  // Estados
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('empresas');
  const [resumoGeral, setResumoGeral] = useState<ResumoGeral>({
    total_empresas: 0,
    total_rotas_ativas: 0,
    total_clientes: 0,
    total_emprestimos_ativos: 0,
  });
  const [empresas, setEmpresas] = useState<EmpresaResumo[]>([]);
  const [rotas, setRotas] = useState<RotaResumo[]>([]);
  const [empresaSelecionada, setEmpresaSelecionada] = useState<EmpresaResumo | null>(null);
  
  // Modal de nova/editar rota
  const [modalRota, setModalRota] = useState(false);
  const [rotaEditando, setRotaEditando] = useState<RotaResumo | null>(null);
  const [nomeRota, setNomeRota] = useState('');
  const [descricaoRota, setDescricaoRota] = useState('');
  const [vendedorRotaId, setVendedorRotaId] = useState('');
  const [trabalhaDomingo, setTrabalhaDomingo] = useState(false);
  const [trabalhaCredito, setTrabalhaCredito] = useState(false);
  const [parcelasPorVisita, setParcelasPorVisita] = useState(false);
  const [veiculoTipo, setVeiculoTipo] = useState<'' | 'CARRO' | 'MOTO'>('');
  const [veiculoCor, setVeiculoCor] = useState('');
  const [veiculoPlaca, setVeiculoPlaca] = useState('');
  const [veiculoModelo, setVeiculoModelo] = useState('');
  const [vendedoresDisponiveis, setVendedoresDisponiveis] = useState<VendedorDisponivel[]>([]);
  const [empresaParaRota, setEmpresaParaRota] = useState<EmpresaResumo | null>(null);
  const [salvandoRota, setSalvandoRota] = useState(false);

  // Reset da rota
  const [modalReset, setModalReset] = useState(false);
  const [podeReset, setPodeReset] = useState(false);
  const [previaReset, setPreviaReset] = useState<PreviaResetRota | null>(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [confirmacaoReset, setConfirmacaoReset] = useState('');
  const [resetando, setResetando] = useState(false);

  // Modal de nova/editar empresa
  const [modalEmpresa, setModalEmpresa] = useState(false);
  const [empresaEditando, setEmpresaEditando] = useState<EmpresaResumo | null>(null);
  const [nomeEmpresa, setNomeEmpresa] = useState('');
  const [cnpjEmpresa, setCnpjEmpresa] = useState('');
  const [telefoneEmpresa, setTelefoneEmpresa] = useState('');
  const [emailEmpresa, setEmailEmpresa] = useState('');
  const [enderecoEmpresa, setEnderecoEmpresa] = useState('');
  const [sociosEmpresa, setSociosEmpresa] = useState<Socio[]>([]);
  const [salvandoEmpresa, setSalvandoEmpresa] = useState(false);
  const [adminEmpresaId, setAdminEmpresaId] = useState('');
  const [usuariosEmpresa, setUsuariosEmpresa] = useState<{ user_id: string; nome: string }[]>([]);

  // Novo sócio inline
  const [novoSocioNome, setNovoSocioNome] = useState('');
  const [novoSocioDocumento, setNovoSocioDocumento] = useState('');
  const [novoSocioPercentual, setNovoSocioPercentual] = useState('');

  // Hierarquias e cidades (para seletores em cascata)
  const [hierarquias, setHierarquias] = useState<{ id: string; pais: string; estado: string; timezone?: string }[]>([]);
  const [hierarquiaIdEmpresa, setHierarquiaIdEmpresa] = useState('');
  const [cidadesEmpresa, setCidadesEmpresa] = useState<Cidade[]>([]);
  const [cidadeIdEmpresa, setCidadeIdEmpresa] = useState('');
  const [carregandoCidades, setCarregandoCidades] = useState(false);

  // Modal de gerenciar cidades (somente SUPER_ADMIN)
  const [modalCidades, setModalCidades] = useState(false);

  // Modal de clientes da rota (ordenação)
  const [modalClientes, setModalClientes] = useState(false);
  const [rotaParaClientes, setRotaParaClientes] = useState<RotaResumo | null>(null);
  const [clientesRota, setClientesRota] = useState<{
    id: string;
    cliente_id: string;
    nome: string;
    endereco: string;
    ordem: number;
  }[]>([]);
  const [clientesRotaOriginal, setClientesRotaOriginal] = useState<typeof clientesRota>([]);
  const [carregandoClientes, setCarregandoClientes] = useState(false);
  const [salvandoOrdem, setSalvandoOrdem] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [filtroCliente, setFiltroCliente] = useState('');

  // Modal de feriados da rota
  const [modalFeriados, setModalFeriados] = useState(false);
  const [rotaParaFeriados, setRotaParaFeriados] = useState<RotaResumo | null>(null);
  const [feriadosRota, setFeriadosRota] = useState<{
    id: string;
    data: string;
    descricao: string;
    dia_semana: string;
  }[]>([]);
  const [carregandoFeriados, setCarregandoFeriados] = useState(false);
  const [novoFeriadoData, setNovoFeriadoData] = useState('');
  const [novoFeriadoDescricao, setNovoFeriadoDescricao] = useState('');
  const [salvandoFeriado, setSalvandoFeriado] = useState(false);
  const [excluindoFeriado, setExcluindoFeriado] = useState<string | null>(null);
  // O que `fn_feriado_previsao` respondeu. A tela NÃO decide mais se a
  // data é aceitável: ela pergunta ao banco, que é onde a regra mora.
  const [previewFeriado, setPreviewFeriado] = useState<{
    emprestimos: number;
    parcelas: number;
    mensagem: string;
    permitido: boolean;
    vaiDeslocar: boolean;
    hojeDaRota: string | null;
  } | null>(null);
  const [trabalhaDomingoFeriados, setTrabalhaDomingoFeriados] = useState(false);
  const [salvandoDomingo, setSalvandoDomingo] = useState(false);
  
  // Modal de confirmação de ação
  const [modalConfirmacao, setModalConfirmacao] = useState(false);
  const [confirmacaoTipo, setConfirmacaoTipo] = useState<'domingo' | 'feriado' | null>(null);
  const [confirmacaoPreview, setConfirmacaoPreview] = useState<{
    titulo: string;
    mensagem: string;
    impacto: string;
    parcelas: number;
    emprestimos: number;
  } | null>(null);
  const [executandoConfirmacao, setExecutandoConfirmacao] = useState(false);

  // Verificações
  const isSuperAdmin = profile?.tipo_usuario === 'SUPER_ADMIN';
  const isAdmin = profile?.tipo_usuario === 'ADMIN';
  const isUsuarioPadrao = !isSuperAdmin && !isAdmin;
  const podeGerenciarEmpresa = isSuperAdmin || isAdmin;
  const hierarquiaId = localizacao?.hierarquia_id;
  const empresaIdSelecionada = localizacao?.empresa_id;
  const rotaIdSelecionada = localizacao?.rota_id;
  
  // Empresa do usuário (para ADMIN/usuário comum)
  const empresaIdDoUsuario = profile?.empresas_ids?.[0];
  
  // Cards:
  // - Usuário padrão: nunca vê cards
  // - ADMIN com 1 empresa e 1 rota: esconde apenas cards de Empresas e Rotas
  // - SUPER_ADMIN / ADMIN com múltiplas: vê todos os cards
  const mostrarCardsEmpresaRota = isSuperAdmin || (isAdmin && (resumoGeral.total_empresas > 1 || resumoGeral.total_rotas_ativas > 1));
  const mostrarCardsClientesEmprestimos = isSuperAdmin || isAdmin;

  // Carregar dados iniciais
  useEffect(() => {
    if (!loadingUser && profile) {
      carregarDados();
    }
  }, [loadingUser, profile, localizacao]);

  // Carregar cidades quando muda o estado/hierarquia selecionada no modal de empresa
  useEffect(() => {
    const carregarCidadesDaHierarquia = async () => {
      if (!hierarquiaIdEmpresa) {
        setCidadesEmpresa([]);
        return;
      }
      setCarregandoCidades(true);
      try {
        const lista = await organizacaoService.listarCidadesPorHierarquia(hierarquiaIdEmpresa);
        setCidadesEmpresa(lista);
      } catch (err) {
        console.error('Erro ao carregar cidades:', err);
      } finally {
        setCarregandoCidades(false);
      }
    };
    carregarCidadesDaHierarquia();
  }, [hierarquiaIdEmpresa]);

  // O MESMO recorte que o seletor mestre aplica. Sem ele a Organização
  // contava e listava rotas que o usuário não consegue selecionar: o dono da
  // PrimeCred via 11 aqui e 2 no seletor (07/11/2026).
  //
  // SUPER_ADMIN passa `[]` — vazio significa "sem restrição" em todo o
  // sistema, e é por isso que o curto-circuito dele não precisa de um
  // caminho próprio.
  //
  // Ele entra na CHAVE DO CACHE também: a permissão pode mudar na mesma aba
  // (ModalGerenciarUsuario), e um resumo guardado sob a permissão antiga
  // sobreviveria à troca sem erro nenhum.
  const rotasPermitidas: string[] = useMemo(
    () => (isSuperAdmin ? [] : ((profile as any)?.rotas_ids || [])),
    [isSuperAdmin, profile]
  );

  // E as EMPRESAS (24/11/2026). `null` = SUPER_ADMIN, sem recorte; para os
  // outros a lista vale como está — vazia quer dizer nenhuma, não todas.
  const empresasPermitidas: string[] | null = useMemo(
    () => (isSuperAdmin ? null : (profile?.empresas_ids || [])),
    [isSuperAdmin, profile]
  );

  const carregarDados = async (opts?: { forcar?: boolean }) => {
    const forcar = opts?.forcar;
    // SUPER_ADMIN: resumo geral | Outros: resumo da própria empresa
    const empresaIdParaResumo = isSuperAdmin ? undefined : (empresaIdSelecionada || empresaIdDoUsuario);
    const kResumo = chave('organizacao:resumo', hierarquiaId, empresaIdParaResumo, rotasPermitidas);

    if (!temCache(kResumo)) setLoading(true);
    try {
      // Resumo, empresa e rotas vão JUNTOS (22/11/2026): nenhum depende do
      // outro, e em fila eram uma das razões dos ~9 s para abrir (Julio,
      // 12/10). A empresa nula continua decidindo se a tela vai para rotas.
      // Sem empresa, quem não é SUPER_ADMIN cairia no resumo do SISTEMA
      // inteiro (o ramo sem `empresaId` do serviço). Zero, não o total alheio.
      const pResumo = !isSuperAdmin && !empresaIdParaResumo
        ? Promise.resolve({ total_empresas: 0, total_rotas_ativas: 0, total_clientes: 0, total_emprestimos_ativos: 0 })
        : comCache(
            kResumo,
            () => organizacaoService.buscarResumoGeral(hierarquiaId || undefined, empresaIdParaResumo || undefined, rotasPermitidas),
            { forcar }
          );

      // Se tem empresa selecionada no seletor master → ir para rotas
      if (empresaIdSelecionada) {
        const [resumo, empresa, rotasData] = await Promise.all([
          pResumo,
          comCache(
            chave('organizacao:empresa', empresaIdSelecionada),
            () => organizacaoService.buscarEmpresa(empresaIdSelecionada),
            { forcar }
          ),
          comCache(
            chave('organizacao:rotas', empresaIdSelecionada, rotasPermitidas),
            () => organizacaoService.listarRotasPorEmpresa(empresaIdSelecionada, rotasPermitidas),
            { forcar }
          ),
        ]);
        setResumoGeral(resumo);
        if (empresa) {
          setEmpresaSelecionada(empresa);
          setRotas(rotasData);
          setViewMode('rotas');
        }
      } else if (hierarquiaId) {
        // Sem empresa selecionada → mostrar lista de empresas
        const [resumo, empresasData] = await Promise.all([
          pResumo,
          comCache(
            chave('organizacao:empresas', hierarquiaId, rotasPermitidas, empresasPermitidas),
            () => organizacaoService.listarEmpresasPorHierarquia(hierarquiaId, rotasPermitidas, empresasPermitidas),
            { forcar }
          ),
        ]);
        setResumoGeral(resumo);
        setEmpresas(empresasData);
        setViewMode('empresas');
      } else {
        setResumoGeral(await pResumo);
      }
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
    } finally {
      setLoading(false);
    }
  };

  // Selecionar empresa e ver rotas (clicando no card)
  const handleSelecionarEmpresa = async (empresa: EmpresaResumo) => {
    setLoading(true);
    try {
      const rotasData = await organizacaoService.listarRotasPorEmpresa(empresa.id, rotasPermitidas);
      setRotas(rotasData);
      setEmpresaSelecionada(empresa);
      setViewMode('rotas');
    } catch (err) {
      console.error('Erro ao carregar rotas:', err);
    } finally {
      setLoading(false);
    }
  };

  // Voltar para empresas
  const handleVoltar = () => {
    setViewMode('empresas');
    setEmpresaSelecionada(null);
    setRotas([]);
  };

  // ============================================
  // MODAL DE ROTA
  // ============================================

  const handleAbrirModalNovaRota = async (empresa: EmpresaResumo) => {
    setEmpresaParaRota(empresa);
    setRotaEditando(null);
    setNomeRota('');
    setDescricaoRota('');
    setVendedorRotaId('');
    setTrabalhaDomingo(false);
    setTrabalhaCredito(false);
    // Rota nova nasce com a visão por visita (Mauricio, 04/12/2026).
    setParcelasPorVisita(true);
    setVeiculoTipo('');
    setVeiculoCor('');
    setVeiculoPlaca('');
    setVeiculoModelo('');
    
    // Carregar vendedores disponíveis
    const vendedores = await organizacaoService.buscarVendedoresDisponiveis(empresa.id);
    setVendedoresDisponiveis(vendedores);
    
    setModalRota(true);
  };

  const handleAbrirModalEditarRota = async (rota: RotaResumo) => {
    if (!empresaSelecionada) return;
    
    setEmpresaParaRota(empresaSelecionada);
    setRotaEditando(rota);
    setNomeRota(rota.nome);
    setDescricaoRota(rota.descricao || '');
    setVendedorRotaId(rota.vendedor_id || '');
    setTrabalhaDomingo(rota.trabalha_domingo ?? false);
    setTrabalhaCredito(rota.trabalha_credito ?? false);
    setParcelasPorVisita(rota.parcelas_por_visita ?? false);
    setVeiculoTipo((rota.veiculo_tipo as 'CARRO' | 'MOTO' | null) || '');
    setVeiculoCor(rota.veiculo_cor || '');
    setVeiculoPlaca(rota.veiculo_placa || '');
    setVeiculoModelo(rota.veiculo_modelo || '');
    
    // Carregar vendedores disponíveis + o vendedor atual da rota
    const vendedores = await organizacaoService.buscarVendedoresDisponiveis(empresaSelecionada.id);
    
    // Se a rota já tem um vendedor, adicionar ele à lista
    if (rota.vendedor_id && rota.vendedor_nome) {
      const vendedorAtual = vendedores.find(v => v.id === rota.vendedor_id);
      if (!vendedorAtual) {
        vendedores.unshift({
          id: rota.vendedor_id,
          nome: rota.vendedor_nome,
          codigo_vendedor: '',
        });
      }
    }
    
    setVendedoresDisponiveis(vendedores);
    setModalRota(true);
  };

  // ============================================
  // RESET DA ROTA
  // ============================================

  // Quem pode resetar vem do BANCO, por rota, e não de `tipo_usuario` lido
  // aqui. Hoje `fn_pode_resetar_rota` só responde `true` para SUPER_ADMIN;
  // quando os donos de empresa forem liberados, a mudança é uma linha DENTRO
  // dela e esta tela não é tocada. Perguntar por `isSuperAdmin` aqui faria o
  // oposto — seria o item de menu travado num `user_id` da importação.
  useEffect(() => {
    if (!modalRota || !rotaEditando) {
      setPodeReset(false);
      return;
    }
    // Guarda de corrida: só a última pergunta pode escrever no estado.
    let vivo = true;
    organizacaoService.podeResetarRota(rotaEditando.id).then((ok) => {
      if (vivo) setPodeReset(ok);
    });
    return () => {
      vivo = false;
    };
  }, [modalRota, rotaEditando]);

  const handleAbrirModalReset = async () => {
    if (!rotaEditando) return;
    setConfirmacaoReset('');
    setPreviaReset(null);
    setModalReset(true);
    setCarregandoPrevia(true);
    try {
      const previa = await organizacaoService.previaResetRota(rotaEditando.id);
      setPreviaReset(previa);
    } catch (err: any) {
      console.error('Erro ao carregar prévia do reset:', err);
      alert(`Erro ao carregar a prévia do reset: ${err.message}`);
      setModalReset(false);
    } finally {
      setCarregandoPrevia(false);
    }
  };

  const handleConfirmarReset = async () => {
    if (!rotaEditando) return;
    setResetando(true);
    try {
      const r = await organizacaoService.resetarRota(rotaEditando.id, confirmacaoReset);
      setModalReset(false);
      setModalRota(false);

      // ⚠ Sem invalidar, o cache de 5 min devolve a rota com os números
      // antigos e o reset "não aparece". É a mesma causa que escondeu os 38
      // clientes importados em 16/10/2026 — e aqui seria pior, porque o
      // operador concluiria que o reset falhou e apertaria de novo.
      invalidarCache('organizacao:');
      if (viewMode === 'rotas' && empresaSelecionada) {
        const rotasData = await organizacaoService.listarRotasPorEmpresa(
          empresaSelecionada.id,
          rotasPermitidas
        );
        setRotas(rotasData);
      } else {
        carregarDados({ forcar: true });
      }

      const c = r.contagens || {};
      alert(
        `Rota "${r.rota_nome}" resetada.\n\n` +
          `${c.clientes_apagados ?? 0} cliente(s) apagado(s)\n` +
          `${c.clientes_desvinculados ?? 0} cliente(s) desvinculado(s), cadastro preservado\n` +
          `${c.emprestimos ?? 0} empréstimo(s), ${c.parcelas ?? 0} parcela(s), ${c.pagamentos ?? 0} pagamento(s)\n` +
          `${c.liquidacoes ?? 0} liquidação(ões), ${c.lancamentos ?? 0} lançamento(s)\n` +
          `${r.contas_zeradas} conta(s) zerada(s)\n\n` +
          `Execução ${r.execucao_id}.`
      );
    } catch (err: any) {
      console.error('Erro ao resetar rota:', err);
      alert(`Erro ao resetar: ${err.message}`);
    } finally {
      setResetando(false);
    }
  };

  const handleSalvarRota = async () => {
    if (!nomeRota.trim() || !empresaParaRota) {
      alert('Digite o nome da rota');
      return;
    }

    setSalvandoRota(true);
    try {
      if (rotaEditando) {
        // Verificar se trabalha_domingo está sendo DESATIVADO (de true para false)
        const trabalhaAntes = rotaEditando.trabalha_domingo ?? false;
        const trabalhaDepois = trabalhaDomingo;
        const desativouTrabalhaDomingo = trabalhaAntes && !trabalhaDepois;

        // Atualizar rota existente
        await organizacaoService.atualizarRota(rotaEditando.id, {
          nome: nomeRota.trim(),
          descricao: descricaoRota.trim() || undefined,
          vendedor_id: vendedorRotaId || null,
          trabalha_domingo: trabalhaDomingo,
          trabalha_credito: trabalhaCredito,
          parcelas_por_visita: parcelasPorVisita,
          veiculo_tipo: veiculoTipo || null,
          veiculo_cor: veiculoCor.trim() || null,
          veiculo_placa: veiculoPlaca.trim() || null,
          veiculo_modelo: veiculoModelo.trim() || null,
        } as any);

        // Se DESATIVOU trabalha_domingo, mover parcelas de domingo para segunda
        if (desativouTrabalhaDomingo) {
          const resultado = await organizacaoService.deslocarParcelasDomingoPorRota(rotaEditando.id);
          if (resultado.sucesso) {
            console.log('Parcelas deslocadas:', resultado.mensagem);
          } else {
            console.error('Erro ao deslocar parcelas:', resultado.mensagem);
          }
        }
      } else {
        // Criar nova rota
        await organizacaoService.criarRota(empresaParaRota.id, {
          nome: nomeRota.trim(),
          descricao: descricaoRota.trim() || undefined,
          vendedor_id: vendedorRotaId || undefined,
          trabalha_domingo: trabalhaDomingo,
          trabalha_credito: trabalhaCredito,
          parcelas_por_visita: parcelasPorVisita,
          veiculo_tipo: veiculoTipo || null,
          veiculo_cor: veiculoCor.trim() || null,
          veiculo_placa: veiculoPlaca.trim() || null,
          veiculo_modelo: veiculoModelo.trim() || null,
        } as any);
      }
      
      setModalRota(false);

      // Recarregar dados — a rota mudou, então o cache do módulo não vale
      invalidarCache('organizacao:');
      if (viewMode === 'rotas' && empresaSelecionada) {
        const rotasData = await organizacaoService.listarRotasPorEmpresa(empresaSelecionada.id, rotasPermitidas);
        setRotas(rotasData);
      } else {
        carregarDados({ forcar: true });
      }
    } catch (err: any) {
      console.error('Erro ao salvar rota:', err);
      alert(`Erro ao salvar rota: ${err.message}`);
    } finally {
      setSalvandoRota(false);
    }
  };

  // ============================================
  // MODAL DE CLIENTES DA ROTA
  // ============================================

  const handleAbrirModalClientes = async (rota: RotaResumo) => {
    setRotaParaClientes(rota);
    setCarregandoClientes(true);
    setFiltroCliente('');
    setModalClientes(true);

    try {
      const clientes = await organizacaoService.listarClientesRota(rota.id);
      setClientesRota(clientes);
      setClientesRotaOriginal(JSON.parse(JSON.stringify(clientes)));
    } catch (err) {
      console.error('Erro ao carregar clientes da rota:', err);
      alert('Erro ao carregar clientes');
    } finally {
      setCarregandoClientes(false);
    }
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newClientes = [...clientesRota];
    const draggedItem = newClientes[draggedIndex];
    
    newClientes.splice(draggedIndex, 1);
    newClientes.splice(index, 0, draggedItem);
    
    newClientes.forEach((cliente, idx) => {
      cliente.ordem = idx + 1;
    });

    setClientesRota(newClientes);
    setDraggedIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  // Modal para alterar ordem
  const [modalOrdem, setModalOrdem] = useState<{
    aberto: boolean;
    clienteId: string;
    clienteNome: string;
    clienteEndereco: string;
    ordemAtual: number;
    novaOrdem: string;
  }>({
    aberto: false,
    clienteId: '',
    clienteNome: '',
    clienteEndereco: '',
    ordemAtual: 0,
    novaOrdem: '',
  });

  const handleAbrirModalOrdem = (cliente: { cliente_id: string; nome: string; endereco: string; ordem: number }) => {
    setModalOrdem({
      aberto: true,
      clienteId: cliente.cliente_id,
      clienteNome: cliente.nome,
      clienteEndereco: cliente.endereco || 'Endereço não informado',
      ordemAtual: cliente.ordem,
      novaOrdem: String(cliente.ordem),
    });
  };

  const handleConfirmarOrdem = () => {
    const novaOrdem = parseInt(modalOrdem.novaOrdem, 10);
    
    // Validar entrada
    if (isNaN(novaOrdem) || novaOrdem < 1 || novaOrdem > clientesRota.length) {
      alert(`Digite um número entre 1 e ${clientesRota.length}`);
      return;
    }

    // Encontrar o cliente e sua posição atual
    const indexAtual = clientesRota.findIndex(c => c.cliente_id === modalOrdem.clienteId);
    if (indexAtual === -1) return;

    const ordemAtual = clientesRota[indexAtual].ordem;
    
    // Se a ordem não mudou, só fechar
    if (ordemAtual === novaOrdem) {
      setModalOrdem({ aberto: false, clienteId: '', clienteNome: '', clienteEndereco: '', ordemAtual: 0, novaOrdem: '' });
      return;
    }

    // Criar cópia da lista
    const newClientes = [...clientesRota];
    
    // Remover cliente da posição atual
    const [clienteMovido] = newClientes.splice(indexAtual, 1);
    
    // Inserir na nova posição (novaOrdem - 1 porque array é 0-indexed)
    newClientes.splice(novaOrdem - 1, 0, clienteMovido);
    
    // Reatribuir ordens sequenciais
    newClientes.forEach((cliente, idx) => {
      cliente.ordem = idx + 1;
    });

    setClientesRota(newClientes);
    setModalOrdem({ aberto: false, clienteId: '', clienteNome: '', clienteEndereco: '', ordemAtual: 0, novaOrdem: '' });
  };

  const handleSalvarOrdemClientes = async () => {
    if (!rotaParaClientes) return;

    setSalvandoOrdem(true);
    try {
      await organizacaoService.salvarOrdemClientesRota(
        rotaParaClientes.id,
        clientesRota.map(c => ({ cliente_id: c.cliente_id, ordem: c.ordem }))
      );
      setClientesRotaOriginal(JSON.parse(JSON.stringify(clientesRota)));
      alert('Ordem salva com sucesso!');
    } catch (err: any) {
      console.error('Erro ao salvar ordem:', err);
      alert(`Erro ao salvar ordem: ${err.message}`);
    } finally {
      setSalvandoOrdem(false);
    }
  };

  const temAlteracoesOrdem = () => {
    if (clientesRota.length !== clientesRotaOriginal.length) return true;
    return clientesRota.some((cliente, index) => 
      cliente.cliente_id !== clientesRotaOriginal[index]?.cliente_id
    );
  };

  const clientesFiltrados = clientesRota.filter(cliente =>
    cliente.nome.toLowerCase().includes(filtroCliente.toLowerCase()) ||
    cliente.endereco.toLowerCase().includes(filtroCliente.toLowerCase())
  );

  // ============================================
  // MODAL DE FERIADOS DA ROTA
  // ============================================

  const handleAbrirModalFeriados = async (rota: RotaResumo) => {
    setRotaParaFeriados(rota);
    setCarregandoFeriados(true);
    setNovoFeriadoData('');
    setNovoFeriadoDescricao('');
    setPreviewFeriado(null);
    setTrabalhaDomingoFeriados(rota.trabalha_domingo || false);
    setModalFeriados(true);

    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      
      // Tentar buscar feriados da tabela diretamente (mais simples)
      const { data, error } = await supabase
        .from('feriados_rota')
        .select('id, data, descricao, created_at')
        .eq('rota_id', rota.id)
        .order('data', { ascending: true });

      if (error) {
        // Se a tabela não existe, apenas mostrar lista vazia
        if (error.code === '42P01') {
          console.log('Tabela feriados_rota ainda não existe');
          setFeriadosRota([]);
        } else {
          throw error;
        }
      } else {
        // Adicionar dia da semana manualmente
        const feriadosComDiaSemana = (data || []).map(f => {
          const dataObj = new Date(f.data + 'T00:00:00');
          const dias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
          return {
            ...f,
            dia_semana: dias[dataObj.getDay()]
          };
        });
        setFeriadosRota(feriadosComDiaSemana);
      }
    } catch (err) {
      console.error('Erro ao carregar feriados:', err);
      setFeriadosRota([]);
    } finally {
      setCarregandoFeriados(false);
    }
  };

  // A PREVIA SAI DE UM EFEITO SOBRE A DATA, nao de um `setTimeout` no
  // `onChange`.
  //
  // O BUG, relatado pelo Mauricio em 22/10/2026: ele escolhia 23/09 (dia
  // aberto), a tela recusava com razao; trocava para 24/09 (sem liquidacao)
  // e A MENSAGEM NAO MUDAVA. Fechar e reabrir o modal "consertava".
  //
  // A causa: o `onChange` fazia `setNovoFeriadoData(...)` e logo
  // `setTimeout(() => handlePreviewFeriado(), 100)`. `setState` e
  // assincrono, e aquela funcao era a do render CORRENTE -- a closure dela
  // tinha o valor ANTIGO. Cem milissegundos depois ela consultava a data
  // anterior e repintava a mesma resposta. O `onBlur` as vezes corrigia,
  // porque ali o render novo ja tinha acontecido: daí o comportamento
  // parecer erratico em vez de sempre errado.
  //
  // Efeito resolve pela raiz: ele roda DEPOIS do commit, entao le sempre o
  // valor vigente. Nao ha closure velha possivel.
  const previaFeriado = useCallback(async (rotaId: string, data: string) => {
    // `fn_feriado_previsao` e nao `fn_verificar_feriado_preview`: a nova
    // responde se a data e PERMITIDA e se vai deslocar parcela, com a
    // mesma condicao do gatilho. A antiga só contava impacto, e a tela
    // tinha de adivinhar o resto.
    const { data: linhas, error } = await (await import('@/lib/supabase/client')).createClient()
      .rpc('fn_feriado_previsao', { p_rota_id: rotaId, p_data: data });
    if (error) throw error;
    return linhas && linhas.length > 0 ? linhas[0] : null;
  }, []);

  useEffect(() => {
    const rotaId = rotaParaFeriados?.id;
    if (!rotaId || !novoFeriadoData) { setPreviewFeriado(null); return; }

    // `vivo` descarta resposta de uma data que o usuario ja abandonou:
    // trocar o dia tres vezes rapido dispara tres consultas, e sem isto a
    // ultima a CHEGAR vence, nao a ultima PEDIDA.
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const r = await previaFeriado(rotaId, novoFeriadoData);
        if (!vivo) return;
        setPreviewFeriado(r ? {
          emprestimos: r.emprestimos_afetados,
          parcelas: r.parcelas_afetadas,
          mensagem: r.motivo,
          permitido: r.permitido,
          vaiDeslocar: r.vai_deslocar,
          hojeDaRota: r.hoje_da_rota,
        } : null);
      } catch (err) {
        if (!vivo) return;
        console.error('Erro no preview:', err);
        // Limpa em vez de deixar a resposta da data ANTERIOR na tela --
        // mensagem velha ao lado de data nova foi exatamente o defeito.
        setPreviewFeriado(null);
      }
    }, 250); // o input de data dispara `onChange` por segmento digitado

    return () => { vivo = false; clearTimeout(t); };
  }, [rotaParaFeriados?.id, novoFeriadoData, previaFeriado]);

  const handleAdicionarFeriado = async () => {
    if (!rotaParaFeriados || !novoFeriadoData || !novoFeriadoDescricao.trim()) {
      alert('Preencha a data e descrição do feriado');
      return;
    }

    // DATA RETROATIVA É PERMITIDA desde 16/10/2026, a pedido do cliente:
    // na prática o feriado só é registrado no dia seguinte.
    //
    // A trava que estava aqui — `new Date()` do APARELHO comparado com a
    // data escolhida — saiu por dois motivos. Ela proibia o passado, que
    // agora é o caso de uso; e usava o relógio do dispositivo, proibido
    // neste domínio para qualquer coisa que o usuário veja (CLAUDE.md, "A
    // liquidação é a régua do tempo"). Quem decide é
    // `fn_feriado_previsao`, com a MESMA condição do gatilho — regra em
    // dois lugares diverge no primeiro caso de borda.
    const dataFeriado = new Date(novoFeriadoData + 'T00:00:00');

    if (previewFeriado && !previewFeriado.permitido) {
      alert(previewFeriado.mensagem);
      return;
    }

    const parcelas = previewFeriado?.parcelas || 0;
    const emprestimos = previewFeriado?.emprestimos || 0;
    const vaiDeslocar = previewFeriado?.vaiDeslocar ?? false;

    const dataFormatada = dataFeriado.toLocaleDateString('pt-BR', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });

    setConfirmacaoTipo('feriado');
    setConfirmacaoPreview({
      titulo: `Adicionar Feriado: ${novoFeriadoDescricao.trim()}`,
      // A mensagem diz o que VAI acontecer, não o que costumava acontecer.
      // A versão antiga prometia sempre "as parcelas serão movidas" — com
      // feriado retroativo isso é falso, e tela que promete o que não vai
      // acontecer é pior que tela que não explica nada.
      mensagem: vaiDeslocar
        ? `Data: ${dataFormatada}\n\nO dia deixa de contar como atraso, e as parcelas a partir dele serão remarcadas para o próximo dia útil.`
        : `Data: ${dataFormatada}\n\nO dia deixa de contar como atraso de imediato, para todos os clientes da rota.\n\nNENHUM vencimento será alterado: a rota já operou nesta data ou depois dela, e remarcar reescreveria dia fechado.`,
      impacto: vaiDeslocar
        ? (parcelas > 0
            ? `${parcelas} parcela(s) de ${emprestimos} empréstimo(s) serão remarcadas.`
            : 'Nenhuma parcela pendente será afetada.')
        : 'Nenhuma parcela será remarcada.',
      parcelas,
      emprestimos
    });
    setModalConfirmacao(true);
  };

  const executarAdicionarFeriado = async () => {
    if (!rotaParaFeriados || !novoFeriadoData || !novoFeriadoDescricao.trim()) return;

    setSalvandoFeriado(true);
    setExecutandoConfirmacao(true);
    
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      
      const { error } = await supabase
        .from('feriados_rota')
        .insert({
          rota_id: rotaParaFeriados.id,
          data: novoFeriadoData,
          descricao: novoFeriadoDescricao.trim(),
        });

      if (error) throw error;

      // Recarregar lista (query direta, igual ao abrir modal)
      const { data: feriados } = await supabase
        .from('feriados_rota')
        .select('id, data, descricao, created_at')
        .eq('rota_id', rotaParaFeriados.id)
        .order('data', { ascending: true });

      // Adicionar dia da semana
      const feriadosComDiaSemana = (feriados || []).map(f => {
        const dataObj = new Date(f.data + 'T00:00:00');
        const dias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
        return {
          ...f,
          dia_semana: dias[dataObj.getDay()]
        };
      });
      setFeriadosRota(feriadosComDiaSemana);
      setNovoFeriadoData('');
      setNovoFeriadoDescricao('');
      setPreviewFeriado(null);
      setModalConfirmacao(false);
      setConfirmacaoPreview(null);
      setConfirmacaoTipo(null);
      
    } catch (err: any) {
      console.error('Erro ao adicionar feriado:', err);
      alert(`Erro ao adicionar feriado: ${err.message}`);
    } finally {
      setSalvandoFeriado(false);
      setExecutandoConfirmacao(false);
    }
  };

  const handleExcluirFeriado = async (feriadoId: string) => {
    if (!confirm('Deseja excluir este feriado? As parcelas NÃO serão revertidas automaticamente.')) {
      return;
    }

    setExcluindoFeriado(feriadoId);
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      
      const { error } = await supabase
        .from('feriados_rota')
        .delete()
        .eq('id', feriadoId);

      if (error) throw error;

      setFeriadosRota(feriadosRota.filter(f => f.id !== feriadoId));
    } catch (err: any) {
      console.error('Erro ao excluir feriado:', err);
      alert(`Erro ao excluir feriado: ${err.message}`);
    } finally {
      setExcluindoFeriado(null);
    }
  };

  const formatarDataFeriado = (dataStr: string) => {
    const data = new Date(dataStr + 'T00:00:00');
    return data.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const handleAlternarTrabalhaDomingo = async () => {
    if (!rotaParaFeriados) return;
    
    const novoValor = !trabalhaDomingoFeriados;
    
    // Se está DESATIVANDO (vai parar de trabalhar aos domingos), mostrar confirmação
    if (!novoValor) {
      setSalvandoDomingo(true);
      try {
        const supabase = (await import('@/lib/supabase/client')).createClient();
        
        // Buscar preview de parcelas que serão afetadas
        const { data, error } = await supabase.rpc('fn_preview_deslocar_domingos', {
          p_rota_id: rotaParaFeriados.id
        });
        
        let parcelas = 0;
        let emprestimos = 0;
        
        if (!error && data && data.length > 0) {
          parcelas = data[0].parcelas_afetadas || 0;
          emprestimos = data[0].emprestimos_afetados || 0;
        }
        
        setConfirmacaoTipo('domingo');
        setConfirmacaoPreview({
          titulo: 'Desativar trabalho aos Domingos',
          mensagem: 'Ao desativar, todas as parcelas que vencem em domingos serão automaticamente movidas para a próxima segunda-feira.',
          impacto: parcelas > 0 
            ? `${parcelas} parcela(s) de ${emprestimos} empréstimo(s) serão reagendadas.`
            : 'Nenhuma parcela pendente será afetada.',
          parcelas,
          emprestimos
        });
        setModalConfirmacao(true);
      } catch (err) {
        console.error('Erro ao buscar preview:', err);
        // Se não conseguiu buscar preview, perguntar mesmo assim
        setConfirmacaoTipo('domingo');
        setConfirmacaoPreview({
          titulo: 'Desativar trabalho aos Domingos',
          mensagem: 'Ao desativar, todas as parcelas que vencem em domingos serão automaticamente movidas para a próxima segunda-feira.',
          impacto: 'Parcelas pendentes em domingos serão reagendadas.',
          parcelas: 0,
          emprestimos: 0
        });
        setModalConfirmacao(true);
      } finally {
        setSalvandoDomingo(false);
      }
    } else {
      // Se está ATIVANDO, apenas executa (não move parcelas)
      await executarAlteracaoDomingo(novoValor);
    }
  };

  const executarAlteracaoDomingo = async (novoValor: boolean) => {
    if (!rotaParaFeriados) return;
    
    setSalvandoDomingo(true);
    setExecutandoConfirmacao(true);
    
    try {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      
      const { error } = await supabase
        .from('rotas')
        .update({ trabalha_domingo: novoValor })
        .eq('id', rotaParaFeriados.id);

      if (error) throw error;

      setTrabalhaDomingoFeriados(novoValor);
      
      // Atualizar a lista de rotas
      setRotas(rotas.map(r => 
        r.id === rotaParaFeriados.id 
          ? { ...r, trabalha_domingo: novoValor } 
          : r
      ));
      
      setModalConfirmacao(false);
      setConfirmacaoPreview(null);
      setConfirmacaoTipo(null);
    } catch (err: any) {
      console.error('Erro ao atualizar domingo:', err);
      alert(`Erro ao atualizar: ${err.message}`);
    } finally {
      setSalvandoDomingo(false);
      setExecutandoConfirmacao(false);
    }
  };

  // ============================================
  // MODAL DE EMPRESA
  // ============================================

  const handleAbrirModalNovaEmpresa = async () => {
    setEmpresaEditando(null);
    setNomeEmpresa('');
    setCnpjEmpresa('');
    setTelefoneEmpresa('');
    setEmailEmpresa('');
    setEnderecoEmpresa('');
    setSociosEmpresa([]);
    setAdminEmpresaId('');
    setUsuariosEmpresa([]);
    setHierarquiaIdEmpresa(hierarquiaId || '');
    setCidadeIdEmpresa('');
    
    // Carregar hierarquias disponíveis
    const listaHierarquias = await organizacaoService.listarHierarquias();
    setHierarquias(listaHierarquias);
    
    setModalEmpresa(true);
  };

  const handleAbrirModalEditarEmpresa = async (empresa: EmpresaResumo) => {
    setEmpresaEditando(empresa);
    setNomeEmpresa(empresa.nome);
    setCnpjEmpresa(empresa.cnpj || '');
    setTelefoneEmpresa(empresa.telefone || '');
    setEmailEmpresa(empresa.email || '');
    setEnderecoEmpresa(empresa.endereco || '');
    
    // Carregar hierarquias disponíveis
    const listaHierarquias = await organizacaoService.listarHierarquias();
    setHierarquias(listaHierarquias);
    
    // Buscar hierarquia_id da empresa
    const hierarquiaAtual = await organizacaoService.buscarHierarquiaEmpresa(empresa.id);
    setHierarquiaIdEmpresa(hierarquiaAtual || '');

    // Carregar cidade atual da empresa
    setCidadeIdEmpresa(empresa.cidade_id || '');
    
    // Carregar sócios
    const socios = await organizacaoService.listarSocios(empresa.id);
    setSociosEmpresa(socios);

    // Carregar admin atual e usuários aprovados da empresa
    try {
      const adminAtual = await usuariosService.buscarAdminEmpresa(empresa.id);
      setAdminEmpresaId(adminAtual?.user_id || '');

      const usuarios = await usuariosService.listarUsuarios({
        empresaId: empresa.id,
        isSuperAdmin: false,
      });
      // Filtrar: apenas aprovados E excluir SUPER_ADMIN
      setUsuariosEmpresa(
        usuarios
          .filter((u) => u.status === 'APROVADO' && u.tipo_usuario !== 'SUPER_ADMIN')
          .map((u) => ({ user_id: u.user_id, nome: u.nome }))
      );
    } catch (err) {
      console.warn('Erro ao carregar admin/usuários da empresa:', err);
      setAdminEmpresaId('');
      setUsuariosEmpresa([]);
    }
    
    setModalEmpresa(true);
  };

  // CPF/CNPJ no Brasil (06/12/2026): empresa e sócio, pelo fuso do estado
  // escolhido no formulário. Só o que muda. O gatilho tr_zz_documento_br
  // confere de novo. Ver utils/documento.ts.
  // Colômbia por formato desde 19/12/2026 (NIT na empresa, cédula no sócio).
  const paisEmpresaForm = paisDoFuso(hierarquias.find((h) => h.id === hierarquiaIdEmpresa)?.timezone);
  const erroCnpjEmpresa = erroDocumento(cnpjEmpresa, paisEmpresaForm, empresaEditando?.cnpj || '', 'EMPRESA');
  const erroDocSocio = erroDocumento(novoSocioDocumento, paisEmpresaForm);

  const handleAdicionarSocio = () => {
    if (!novoSocioNome.trim() || !novoSocioDocumento.trim() || !novoSocioPercentual) {
      alert('Preencha nome, documento e percentual do sócio');
      return;
    }
    if (erroDocSocio) {
      alert(erroDocSocio);
      return;
    }

    const percentual = parseFloat(novoSocioPercentual);
    if (isNaN(percentual) || percentual <= 0 || percentual > 100) {
      alert('Percentual deve ser entre 0 e 100');
      return;
    }

    // Verificar se soma não passa de 100%
    const somaAtual = sociosEmpresa.reduce((acc, s) => acc + s.percentual_participacao, 0);
    if (somaAtual + percentual > 100) {
      alert(`A soma dos percentuais não pode ultrapassar 100%. Disponível: ${(100 - somaAtual).toFixed(2)}%`);
      return;
    }

    const novoSocio: Socio = {
      empresa_id: empresaEditando?.id || '',
      nome: novoSocioNome.trim(),
      documento: novoSocioDocumento.trim(),
      percentual_participacao: percentual,
      status: 'ATIVO',
    };

    setSociosEmpresa([...sociosEmpresa, novoSocio]);
    setNovoSocioNome('');
    setNovoSocioDocumento('');
    setNovoSocioPercentual('');
  };

  const handleRemoverSocio = (index: number) => {
    const novosSocios = [...sociosEmpresa];
    novosSocios.splice(index, 1);
    setSociosEmpresa(novosSocios);
  };

  const handleSalvarEmpresa = async () => {
    if (!nomeEmpresa.trim()) {
      alert('Nome da empresa é obrigatório');
      return;
    }

    if (!hierarquiaIdEmpresa) {
      alert('Selecione um estado');
      return;
    }

    if (!cidadeIdEmpresa) {
      alert('Selecione uma cidade');
      return;
    }

    if (erroCnpjEmpresa) {
      alert(erroCnpjEmpresa);
      return;
    }

    setSalvandoEmpresa(true);
    try {
      if (empresaEditando) {
        // Atualizar empresa (incluindo hierarquia_id e cidade_id)
        await organizacaoService.atualizarEmpresa(empresaEditando.id, {
          nome: nomeEmpresa.trim(),
          cnpj: cnpjEmpresa.trim() || undefined,
          telefone: telefoneEmpresa.trim() || undefined,
          email: emailEmpresa.trim() || undefined,
          endereco: enderecoEmpresa.trim() || undefined,
          hierarquia_id: hierarquiaIdEmpresa,
          cidade_id: cidadeIdEmpresa,
        });

        // Salvar sócios
        for (const socio of sociosEmpresa) {
          if (!socio.id) {
            await organizacaoService.salvarSocio({
              ...socio,
              empresa_id: empresaEditando.id,
            });
          }
        }

        // Definir admin da empresa se foi selecionado
        if (adminEmpresaId) {
          await usuariosService.definirAdminEmpresa(adminEmpresaId, empresaEditando.id);
        }
      } else {
        // Criar empresa
        const novaEmpresa = await organizacaoService.criarEmpresa({
          nome: nomeEmpresa.trim(),
          hierarquia_id: hierarquiaIdEmpresa,
          cidade_id: cidadeIdEmpresa,
          cnpj: cnpjEmpresa.trim() || undefined,
          telefone: telefoneEmpresa.trim() || undefined,
          email: emailEmpresa.trim() || undefined,
          endereco: enderecoEmpresa.trim() || undefined,
        });

        // Salvar sócios
        for (const socio of sociosEmpresa) {
          await organizacaoService.salvarSocio({
            ...socio,
            empresa_id: novaEmpresa.id,
          });
        }

        // Atualizar seletor para a nova empresa
        if (setLocalizacao) {
          setLocalizacao({
            empresa_id: novaEmpresa.id,
            empresa: { id: novaEmpresa.id, nome: novaEmpresa.nome } as any,
            rota_id: null,
            rota: null,
          });
        }
      }

      setModalEmpresa(false);
      invalidarCache('organizacao:');
      carregarDados({ forcar: true });
    } catch (err: any) {
      console.error('Erro ao salvar empresa:', err);
      alert(`Erro ao salvar empresa: ${err.message}`);
    } finally {
      setSalvandoEmpresa(false);
    }
  };

  // Loading
  if (loadingUser || loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto mb-4" />
          <p className="text-gray-500">Carregando...</p>
        </div>
      </div>
    );
  }

  // Sem hierarquia selecionada
  if (!hierarquiaId && !empresaIdSelecionada) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
        <div className="w-20 h-20 rounded-full bg-yellow-100 flex items-center justify-center mb-6">
          <AlertTriangle className="w-10 h-10 text-yellow-600" />
        </div>
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          Selecione uma Localização
        </h2>
        <p className="text-gray-500 max-w-md">
          Use o seletor de localização no topo da página para visualizar as empresas e rotas.
        </p>
      </div>
    );
  }

  // Calcular soma de percentuais dos sócios
  const somaPercentuais = sociosEmpresa.reduce((acc, s) => acc + s.percentual_participacao, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Organização</h1>
          {(localizacao?.empresa || empresaSelecionada) && (
            <p className="text-gray-500 mt-1 flex items-center gap-2">
              <MapPin className="w-4 h-4" />
              {localizacao?.empresa?.nome || empresaSelecionada?.nome || 'Empresa'}
            </p>
          )}
        </div>
        
        {/* Botões de ação */}
        <div className="flex items-center gap-2">
          {/* Gerenciar Empresa - SUPER_ADMIN e ADMIN */}
          {podeGerenciarEmpresa && viewMode === 'rotas' && empresaSelecionada && (
            <button
              onClick={() => handleAbrirModalEditarEmpresa(empresaSelecionada)}
              className="flex items-center gap-2 px-4 py-2.5 text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors font-medium"
            >
              <Edit className="w-5 h-5" />
              Gerenciar Empresa
            </button>
          )}

          {/* Botões exclusivos SUPER_ADMIN */}
          {isSuperAdmin && (
            <>
              {/* Botão Cidades */}
              <button
                onClick={() => setModalCidades(true)}
                className="flex items-center gap-2 px-4 py-2.5 text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors font-medium"
                title="Gerenciar cidades disponíveis"
              >
                <MapPin className="w-5 h-5" />
                Cidades
              </button>

              {/* Nova Rota */}
              {viewMode === 'rotas' && empresaSelecionada && (
                <button
                  onClick={() => handleAbrirModalNovaRota(empresaSelecionada)}
                  className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-xl hover:bg-green-700 transition-colors font-medium"
                >
                  <Plus className="w-5 h-5" />
                  Nova Rota
                </button>
              )}

              {/* Nova Empresa */}
              <button
                onClick={handleAbrirModalNovaEmpresa}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium"
              >
                <Building2 className="w-5 h-5" />
                Nova Empresa
              </button>
            </>
          )}
        </div>
      </div>

      {/* Cards de Resumo */}
      {mostrarCardsClientesEmprestimos && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${mostrarCardsEmpresaRota ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
          {/* Cards de Empresas e Rotas - apenas se múltiplas */}
          {mostrarCardsEmpresaRota && (
            <>
              <CardEstatistica
                titulo="Total de Empresas"
                valor={resumoGeral.total_empresas}
                icone={Building2}
                corIcone="text-blue-600"
                corFundo="bg-blue-100"
              />
              <CardEstatistica
                titulo="Rotas Ativas"
                valor={resumoGeral.total_rotas_ativas}
                icone={MapPin}
                corIcone="text-green-600"
                corFundo="bg-green-100"
              />
            </>
          )}
          {/* Cards de Clientes e Empréstimos - sempre para ADMIN+ */}
          <CardEstatistica
            titulo="Total de Clientes"
            valor={resumoGeral.total_clientes}
            icone={Users}
            corIcone="text-purple-600"
            corFundo="bg-purple-100"
          />
          <CardEstatistica
            titulo="Empréstimos Ativos"
            valor={resumoGeral.total_emprestimos_ativos}
            icone={CreditCard}
            corIcone="text-amber-600"
            corFundo="bg-amber-100"
          />
        </div>
      )}

      {/* Conteúdo Principal */}
      {viewMode === 'empresas' ? (
        <>
          {/* Título Empresas */}
          <h2 className="text-lg font-semibold text-gray-900">Empresas</h2>

          {/* Grid de Empresas */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {empresas.length === 0 ? (
              <div className="col-span-full text-center py-12 text-gray-500">
                <Building2 className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                <p>Nenhuma empresa encontrada</p>
                {isSuperAdmin && (
                  <button
                    onClick={handleAbrirModalNovaEmpresa}
                    className="mt-4 text-blue-600 hover:text-blue-700 font-medium"
                  >
                    Criar primeira empresa
                  </button>
                )}
              </div>
            ) : (
              empresas.map((empresa) => (
                <div
                  key={empresa.id}
                  onClick={() => handleSelecionarEmpresa(empresa)}
                  className="bg-white rounded-xl border border-gray-200 p-5 hover:shadow-md hover:border-blue-300 transition-all cursor-pointer"
                >
                  {/* Header com nome e botão editar */}
                  <div className="flex items-start justify-between mb-4">
                    <h3 className="text-lg font-semibold text-gray-900">
                      {empresa.nome}
                    </h3>
                    {podeGerenciarEmpresa && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAbrirModalEditarEmpresa(empresa);
                        }}
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Estatísticas */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Rotas</span>
                      <span className="font-medium text-blue-600">{empresa.total_rotas}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Clientes</span>
                      <span className="font-medium text-gray-900">{empresa.total_clientes}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Empréstimos</span>
                      <span className="font-medium text-gray-900">{empresa.total_emprestimos}</span>
                    </div>
                  </div>

                  {/* Botão Adicionar Rota - apenas SUPER_ADMIN */}
                  {isSuperAdmin && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAbrirModalNovaRota(empresa);
                      }}
                      className="mt-4 flex items-center gap-2 px-3 py-2 text-sm text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors w-full justify-center"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar nova Rota
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <>
          {/* Botão Voltar + Título */}
          <div>
            {isSuperAdmin && !empresaIdSelecionada && (
              <button
                onClick={handleVoltar}
                className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-2"
              >
                <ChevronLeft className="w-4 h-4" />
                Voltar
              </button>
            )}
            <h2 className="text-lg font-semibold text-gray-900">
              {empresaSelecionada?.nome}, Rotas
            </h2>
          </div>

          {/* Grid de Rotas */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {rotas.length === 0 ? (
              <div className="col-span-full text-center py-12 text-gray-500">
                <MapPin className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                <p>Nenhuma rota cadastrada</p>
                {empresaSelecionada && (
                  <button
                    onClick={() => handleAbrirModalNovaRota(empresaSelecionada)}
                    className="mt-4 text-blue-600 hover:text-blue-700 font-medium"
                  >
                    Criar primeira rota
                  </button>
                )}
              </div>
            ) : (
              rotas.map((rota) => (
                <div
                  key={rota.id}
                  className="bg-white rounded-xl border border-gray-200 p-5 hover:shadow-md transition-shadow"
                >
                  {/* Header da Rota */}
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center">
                      <MapPin className="w-5 h-5 text-gray-500" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold text-gray-900">{rota.nome}</h3>
                      <p className="text-sm text-gray-500">
                        Vendedor: {rota.vendedor_nome || <span className="italic">Não atribuído</span>}
                      </p>
                    </div>
                  </div>

                  {/* Estatísticas */}
                  <div className="mt-4 flex items-center gap-6">
                    <div className="flex flex-col items-center">
                      <Users className="w-5 h-5 text-gray-400 mb-1" />
                      <span className="text-lg font-semibold text-gray-900">{rota.total_clientes}</span>
                      <span className="text-xs text-gray-500">Clientes</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <CreditCard className="w-5 h-5 text-gray-400 mb-1" />
                      <span className="text-lg font-semibold text-gray-900">{rota.total_emprestimos}</span>
                      <span className="text-xs text-gray-500">Empréstimos</span>
                    </div>
                  </div>

                  {/* Botões de Ação */}
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      onClick={() => handleAbrirModalClientes(rota)}
                      className="flex-1 flex items-center gap-2 px-3 py-2 text-sm text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors justify-center"
                    >
                      <Users className="w-4 h-4" />
                      Clientes
                    </button>
                    <button
                      onClick={() => handleAbrirModalFeriados(rota)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-orange-600 border border-orange-200 rounded-lg hover:bg-orange-50 transition-colors"
                      title="Gerenciar Feriados"
                    >
                      <CalendarX className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleAbrirModalEditarRota(rota)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* ============================================ */}
      {/* MODAL DE ROTA */}
      {/* ============================================ */}
      {modalRota && empresaParaRota && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalRota(false)} />
          
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[calc(100dvh-2rem)] flex flex-col min-h-0">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 flex-shrink-0">
              <h3 className="text-lg font-semibold text-gray-900">
                {rotaEditando ? 'Configurações da Rota' : 'Nova Rota'}
              </h3>
              <button
                onClick={() => setModalRota(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            {/* Duas colunas a partir de md: à esquerda os dados da rota, à
                direita o veículo e a zona de risco. Antes era uma coluna só
                de max-w-md e o modal passava da altura da tela.
                `flex-1 min-h-0` e o teto em `dvh` (22/11/2026, consolidação
                do Julio de 12/10): o corpo é quem encolhe e rola, e o rodapé
                com Salvar/Cancelar fica sempre visível, em qualquer altura de
                notebook e sem mexer no zoom. */}
            <div className="flex-1 min-h-0 px-6 py-4 overflow-y-auto overscroll-contain">
              {/* Badge indicando contexto */}
              <div className={`px-4 py-2.5 rounded-xl font-medium ${
                rotaEditando 
                  ? 'bg-blue-100 border border-blue-300 text-blue-800' 
                  : 'bg-green-100 border border-green-300 text-green-800'
              }`}>
                {rotaEditando 
                  ? `Editando: ${rotaEditando.nome}` 
                  : `Nova Rota para: ${empresaParaRota.nome}`
                }
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 mt-4">
              <div className="space-y-4">
              {/* Nome */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Nome da Rota
                </label>
                <input
                  type="text"
                  value={nomeRota}
                  onChange={(e) => setNomeRota(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Ex: Rota Centro Norte"
                />
              </div>

              {/* Descrição */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Descrição da Rota
                </label>
                <input
                  type="text"
                  value={descricaoRota}
                  onChange={(e) => setDescricaoRota(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Ex: Região central e zona norte"
                />
              </div>

              {/* Vendedor */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Vendedor Responsável
                </label>
                <select
                  value={vendedorRotaId}
                  onChange={(e) => setVendedorRotaId(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                >
                  <option value="">Selecione Um Vendedor</option>
                  {vendedoresDisponiveis.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nome} {v.codigo_vendedor ? `(${v.codigo_vendedor})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Crédito — parâmetro de TELA. O crédito existe e funciona igual
                  com ou sem ele; aqui só se decide se o vendedor o VÊ. */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-700">Trabalha com crédito</p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      {trabalhaCredito
                        ? 'O valor pago a mais aparece como crédito disponível.'
                        : 'O valor pago a mais aparece como parte da próxima parcela (ex.: 1,5 parcela paga).'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={trabalhaCredito}
                    aria-label="Trabalha com crédito"
                    onClick={() => setTrabalhaCredito(v => !v)}
                    className={`relative flex-shrink-0 w-12 h-6 rounded-full transition-colors ${
                      trabalhaCredito ? 'bg-green-500' : 'bg-gray-300'
                    }`}
                  >
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      trabalhaCredito ? 'translate-x-6' : 'translate-x-0.5'
                    }`} />
                  </button>
                </div>
              </div>

              {/* Parcelas por visita — parâmetro de TELA (04/12/2026). A lista do
                  empréstimo, no app e no web, passa a ter uma linha por visita.
                  O pagamento continua indo para a parcela mais antiga em aberto. */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <p className="text-sm font-semibold text-gray-700">Parcelas por visita</p>
                      <AjudaParcelasPorVisita />
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      {parcelasPorVisita
                        ? 'O vendedor vê uma linha por dia de cobrança (pagou ou não pagou), em vez de uma por parcela. O pagamento continua indo para a parcela mais antiga em aberto.'
                        : 'O vendedor vê uma linha por parcela.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={parcelasPorVisita}
                    aria-label="Parcelas por visita"
                    onClick={() => setParcelasPorVisita(v => !v)}
                    className={`relative flex-shrink-0 w-12 h-6 rounded-full transition-colors ${
                      parcelasPorVisita ? 'bg-green-500' : 'bg-gray-300'
                    }`}
                  >
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      parcelasPorVisita ? 'translate-x-6' : 'translate-x-0.5'
                    }`} />
                  </button>
                </div>
              </div>

              </div>

              <div className="space-y-4">
              {/* Veículo */}
              <div className="pt-4 border-t border-gray-100 md:pt-0 md:border-t-0">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Veículo da Rota</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">
                      Tipo
                    </label>
                    <select
                      value={veiculoTipo}
                      onChange={(e) => setVeiculoTipo(e.target.value as '' | 'CARRO' | 'MOTO')}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                    >
                      <option value="">Selecione</option>
                      <option value="CARRO">Carro</option>
                      <option value="MOTO">Moto</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">
                      Modelo
                    </label>
                    <input
                      type="text"
                      value={veiculoModelo}
                      onChange={(e) => setVeiculoModelo(e.target.value.slice(0, 30))}
                      maxLength={30}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Ex: Honda Biz"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">
                      Cor
                    </label>
                    <input
                      type="text"
                      value={veiculoCor}
                      onChange={(e) => setVeiculoCor(e.target.value.slice(0, 30))}
                      maxLength={30}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Ex: Vermelho"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">
                      Placa
                    </label>
                    <input
                      type="text"
                      value={veiculoPlaca}
                      onChange={(e) => setVeiculoPlaca(e.target.value.slice(0, 30))}
                      maxLength={30}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Ex: ABC-1234"
                    />
                  </div>
                </div>
              </div>

              {/* Zona de risco — só para quem `fn_pode_resetar_rota` autoriza */}
              {rotaEditando && podeReset && (
                <div className="pt-4 border-t border-red-100">
                  <h3 className="text-sm font-semibold text-red-700 mb-1.5 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    Zona de risco
                  </h3>
                  <p className="text-xs text-gray-600 mb-3 leading-relaxed">
                    O reset apaga os clientes, empréstimos, pagamentos,
                    liquidações e lançamentos desta rota, e zera as contas.
                    A rota, o vendedor, as contas e o microsseguro continuam —
                    a reimportação precisa deles para abrir o dia.
                  </p>
                  <button
                    onClick={handleAbrirModalReset}
                    className="flex items-center gap-2 px-4 py-2.5 border border-red-300 text-red-700 rounded-xl hover:bg-red-50 transition-colors text-sm font-medium"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Resetar rota
                  </button>
                </div>
              )}

              {/* Excluir rota sem movimentação (22/11/2026) — o bloco se
                  esconde sozinho para quem não é SUPER_ADMIN */}
              {rotaEditando && (
                <ExcluirCadastro
                  tipo="ROTA"
                  id={rotaEditando.id}
                  onExcluido={() => {
                    setModalRota(false);
                    invalidarCache('organizacao:');
                    carregarDados({ forcar: true });
                  }}
                />
              )}
              </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200 flex-shrink-0">
              <button
                onClick={() => setModalRota(false)}
                className="px-4 py-2.5 text-gray-700 hover:bg-gray-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSalvarRota}
                disabled={salvandoRota || !nomeRota.trim()}
                className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {salvandoRota && <Loader2 className="w-4 h-4 animate-spin" />}
                {rotaEditando ? 'Salvar Alterações' : 'Criar Rota'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* MODAL DE RESET DA ROTA                        */}
      {/* ============================================ */}
      {modalReset && rotaEditando && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => !resetando && setModalReset(false)}
          />

          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                Resetar rota
              </h3>
              <button
                onClick={() => !resetando && setModalReset(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 overflow-y-auto">
              {carregandoPrevia && (
                <div className="flex items-center gap-2 text-gray-500 py-6">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Contando o que vai ser apagado...
                </div>
              )}

              {!carregandoPrevia && previaReset && !previaReset.pode && (
                <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
                  {previaReset.motivo || 'Não é possível resetar esta rota.'}
                </div>
              )}

              {!carregandoPrevia && previaReset?.pode && (
                <>
                  <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200">
                    <p className="font-semibold text-red-900">{previaReset.rota_nome}</p>
                    {previaReset.empresa_nome && (
                      <p className="text-xs text-red-700 mt-0.5">{previaReset.empresa_nome}</p>
                    )}
                  </div>

                  {previaReset.liquidacao_aberta && (
                    <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
                      Esta rota tem uma liquidação <strong>ABERTA</strong> em{' '}
                      {/* Data PURA: meio-dia LOCAL, nunca `new Date(iso)` só —
                          data-só é meia-noite UTC e aparece um dia antes. */}
                      <strong>
                        {new Date(previaReset.liquidacao_aberta + 'T12:00:00').toLocaleDateString('pt-BR')}
                      </strong>
                      . O vendedor pode estar cobrando agora.
                    </div>
                  )}

                  <div>
                    <h4 className="text-sm font-semibold text-gray-900 mb-2">
                      O que vai ser apagado
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5">
                      {ITENS_RESET.filter(
                        (i) => (previaReset.contagens?.[i.chave] ?? 0) > 0
                      ).map((i) => (
                        <div key={i.chave} className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-gray-600 shrink">{i.rotulo}</span>
                          <span className="font-semibold text-gray-900 tabular-nums">
                            {previaReset.contagens?.[i.chave]}
                          </span>
                        </div>
                      ))}
                    </div>
                    {ITENS_RESET.every((i) => (previaReset.contagens?.[i.chave] ?? 0) === 0) && (
                      <p className="text-sm text-gray-500">
                        Nada a apagar — esta rota já está vazia.
                      </p>
                    )}
                  </div>

                  {(previaReset.contas?.length ?? 0) > 0 && (
                    <div>
                      <h4 className="text-sm font-semibold text-gray-900 mb-2">
                        Contas, que vão a zero
                      </h4>
                      <div className="space-y-1.5">
                        {previaReset.contas?.map((c) => (
                          <div key={c.nome + c.tipo_conta} className="text-sm">
                            <div className="flex items-baseline justify-between gap-3">
                              <span className="text-gray-600 shrink">
                                {c.nome}{' '}
                                <span className="text-xs text-gray-400">({c.tipo_conta})</span>
                              </span>
                              <span className="font-semibold text-gray-900 tabular-nums">
                                {moedaReset(c.saldo)}
                              </span>
                            </div>
                            {Math.abs(c.diferenca) > 0.005 && (
                              <p className="text-xs text-amber-700 mt-0.5">
                                Os lançamentos explicam {moedaReset(c.reconstruido)} — sobram{' '}
                                {moedaReset(c.diferenca)} sem documento.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(previaReset.clientes_compartilhados?.length ?? 0) > 0 && (
                    <div className="px-4 py-3 rounded-xl bg-blue-50 border border-blue-200">
                      <p className="text-sm font-semibold text-blue-900 mb-1">
                        {previaReset.clientes_compartilhados?.length} cliente(s) também estão em
                        outra rota
                      </p>
                      <p className="text-xs text-blue-800 mb-2">
                        O cadastro deles é <strong>preservado</strong> — só o vínculo com esta rota
                        e os empréstimos dela são removidos. A história na outra rota fica intacta.
                      </p>
                      <ul className="text-xs text-blue-800 space-y-0.5">
                        {previaReset.clientes_compartilhados?.map((c, i) => (
                          <li key={i}>
                            {c.nome}
                            {c.documento ? ` (${c.documento})` : ''} — também em {c.outras_rotas}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-600 leading-relaxed">
                    <strong className="text-gray-800">O que fica:</strong> a rota, o vendedor, as
                    duas contas (zeradas, não excluídas), o microsseguro, as liberações de usuário
                    e os feriados. A execução fica registrada com seu usuário.
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      Para confirmar, digite o nome da rota
                    </label>
                    <p className="text-xs text-gray-500 mb-2 font-mono bg-gray-50 px-3 py-2 rounded-lg border border-gray-200 select-all">
                      {previaReset.rota_nome}
                    </p>
                    <input
                      type="text"
                      value={confirmacaoReset}
                      onChange={(e) => setConfirmacaoReset(e.target.value)}
                      disabled={resetando}
                      autoComplete="off"
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-red-500 focus:border-transparent disabled:bg-gray-100"
                      placeholder="Nome exato da rota"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200">
              <button
                onClick={() => setModalReset(false)}
                disabled={resetando}
                className="px-4 py-2.5 text-gray-700 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmarReset}
                disabled={
                  resetando ||
                  !previaReset?.pode ||
                  confirmacaoReset.trim() !== (previaReset?.rota_nome || '').trim()
                }
                className="flex items-center gap-2 px-5 py-2.5 bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {resetando && <Loader2 className="w-4 h-4 animate-spin" />}
                {resetando ? 'Resetando...' : 'Resetar rota'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* MODAL CLIENTES DA ROTA */}
      {/* ============================================ */}
      {modalClientes && rotaParaClientes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalClientes(false)} />
          
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  Clientes da Rota
                </h3>
                <p className="text-sm text-gray-500 mt-0.5">
                  {rotaParaClientes.nome} • {clientesRota.length} clientes
                </p>
              </div>
              <button
                onClick={() => setModalClientes(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Barra de busca */}
            <div className="px-6 py-3 border-b border-gray-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={filtroCliente}
                  onChange={(e) => setFiltroCliente(e.target.value)}
                  placeholder="Buscar cliente por nome ou endereço..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                />
              </div>
            </div>

            {/* Instrução */}
            {!carregandoClientes && clientesRota.length > 0 && (
              <div className="px-6 py-2 bg-blue-50 border-b border-blue-100">
                <p className="text-xs text-blue-600 flex items-center gap-2">
                  <GripVertical className="w-3.5 h-3.5" />
                  Arraste para reordenar ou clique no número para definir a posição
                </p>
              </div>
            )}

            {/* Lista de clientes */}
            <div className="flex-1 overflow-y-auto p-4">
              {carregandoClientes ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                </div>
              ) : clientesRota.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <Users className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                  <p>Nenhum cliente cadastrado nesta rota</p>
                </div>
              ) : clientesFiltrados.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <Search className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                  <p>Nenhum cliente encontrado com "{filtroCliente}"</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {clientesFiltrados.map((cliente) => (
                    <div
                      key={cliente.cliente_id}
                      draggable={!filtroCliente}
                      onDragStart={() => handleDragStart(clientesRota.findIndex(c => c.cliente_id === cliente.cliente_id))}
                      onDragOver={(e) => handleDragOver(e, clientesRota.findIndex(c => c.cliente_id === cliente.cliente_id))}
                      onDragEnd={handleDragEnd}
                      className={`flex items-center gap-3 p-3 bg-white border rounded-xl transition-all ${
                        draggedIndex === clientesRota.findIndex(c => c.cliente_id === cliente.cliente_id)
                          ? 'border-blue-400 shadow-lg scale-[1.02] bg-blue-50' 
                          : 'border-gray-200 hover:border-gray-300 hover:shadow-sm'
                      } ${!filtroCliente ? 'cursor-grab active:cursor-grabbing' : ''}`}
                    >
                      {/* Ordem - Botão clicável */}
                      <div className="flex items-center gap-2">
                        {!filtroCliente && (
                          <GripVertical className="w-4 h-4 text-gray-400" />
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAbrirModalOrdem(cliente);
                          }}
                          className="w-10 h-10 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center text-sm font-semibold hover:bg-blue-200 hover:scale-105 transition-all"
                          title="Clique para alterar posição"
                        >
                          {cliente.ordem}
                        </button>
                      </div>

                      {/* Dados do cliente */}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-900 truncate">
                          {cliente.nome}
                        </p>
                        <p className="text-sm text-gray-500 truncate">
                          {cliente.endereco || 'Endereço não informado'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between p-6 border-t border-gray-200 bg-gray-50 rounded-b-2xl">
              <div className="text-sm text-gray-500">
                {temAlteracoesOrdem() && (
                  <span className="text-orange-600 font-medium">
                    • Alterações não salvas
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setModalClientes(false)}
                  className="px-4 py-2.5 text-gray-700 hover:bg-gray-200 rounded-xl transition-colors"
                >
                  Fechar
                </button>
                <button
                  onClick={handleSalvarOrdemClientes}
                  disabled={salvandoOrdem || !temAlteracoesOrdem()}
                  className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {salvandoOrdem ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Salvar Ordem
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* MODAL DE EMPRESA */}
      {/* ============================================ */}
      {modalEmpresa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalEmpresa(false)} />
          
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg my-8">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">
                {empresaEditando ? 'Editar Empresa' : 'Nova Empresa'}
              </h3>
              <button
                onClick={() => setModalEmpresa(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* Estado / País (Hierarquia) */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Estado / País
                </label>
                <select
                  value={hierarquiaIdEmpresa}
                  onChange={(e) => {
                    setHierarquiaIdEmpresa(e.target.value);
                    setCidadeIdEmpresa(''); // limpa cidade ao trocar estado
                  }}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                >
                  <option value="">Selecione um estado</option>
                  {hierarquias.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.estado} - {h.pais}
                    </option>
                  ))}
                </select>
              </div>

              {/* Cidade */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Cidade
                </label>
                <select
                  value={cidadeIdEmpresa}
                  onChange={(e) => setCidadeIdEmpresa(e.target.value)}
                  disabled={!hierarquiaIdEmpresa || carregandoCidades}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="">
                    {!hierarquiaIdEmpresa
                      ? 'Selecione um estado primeiro'
                      : carregandoCidades
                      ? 'Carregando cidades...'
                      : cidadesEmpresa.length === 0
                      ? 'Nenhuma cidade cadastrada'
                      : 'Selecione uma cidade'}
                  </option>
                  {cidadesEmpresa.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
                {hierarquiaIdEmpresa &&
                  !carregandoCidades &&
                  cidadesEmpresa.length === 0 && (
                    <p className="text-xs text-amber-600 mt-1">
                      Nenhuma cidade cadastrada para este estado. Use o botão "Cidades" no topo para adicionar.
                    </p>
                  )}
              </div>

              {/* Nome */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Nome da Empresa
                </label>
                <input
                  type="text"
                  value={nomeEmpresa}
                  onChange={(e) => setNomeEmpresa(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder=""
                />
              </div>

              {/* CNPJ e Telefone */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    CNPJ / RUC
                  </label>
                  <input
                    type="text"
                    value={cnpjEmpresa}
                    onChange={(e) => setCnpjEmpresa(e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border focus:ring-2 focus:ring-blue-500 focus:border-transparent ${
                      erroCnpjEmpresa ? 'border-red-400 bg-red-50' : 'border-gray-200'}`}
                    placeholder=""
                  />
                  {erroCnpjEmpresa && <p className="mt-1 text-xs text-red-600">{erroCnpjEmpresa}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Telefone
                  </label>
                  <input
                    type="text"
                    value={telefoneEmpresa}
                    onChange={(e) => setTelefoneEmpresa(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder=""
                  />
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={emailEmpresa}
                  onChange={(e) => setEmailEmpresa(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder=""
                />
              </div>

              {/* Endereço */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Endereço
                </label>
                <textarea
                  value={enderecoEmpresa}
                  onChange={(e) => setEnderecoEmpresa(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                  rows={2}
                  placeholder=""
                />
              </div>

              {/* Seção de Sócios */}
              <div className="pt-4 border-t border-gray-200">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-gray-900 flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-gray-500" />
                    Sócios
                  </h4>
                  <span className="text-sm text-gray-500">
                    Total: {somaPercentuais.toFixed(2)}%
                  </span>
                </div>

                {/* Lista de sócios */}
                {sociosEmpresa.length > 0 && (
                  <div className="space-y-2 mb-4">
                    {sociosEmpresa.map((socio, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-lg"
                      >
                        <div>
                          <p className="font-medium text-gray-900">{socio.nome}</p>
                          <p className="text-sm text-gray-500">{socio.documento}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-lg text-sm font-medium">
                            {socio.percentual_participacao}%
                          </span>
                          <button
                            onClick={() => handleRemoverSocio(index)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Adicionar novo sócio */}
                <div className="space-y-2 p-3 bg-gray-50 rounded-xl">
                  <p className="text-sm font-medium text-gray-700">Adicionar Sócio</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={novoSocioNome}
                      onChange={(e) => setNovoSocioNome(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-gray-200 text-sm"
                      placeholder="Nome"
                    />
                    <input
                      type="text"
                      value={novoSocioDocumento}
                      onChange={(e) => setNovoSocioDocumento(e.target.value)}
                      className={`px-3 py-2 rounded-lg border text-sm ${erroDocSocio ? 'border-red-400 bg-red-50' : 'border-gray-200'}`}
                      placeholder="Documento"
                      title={erroDocSocio || undefined}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 relative">
                      <input
                        type="number"
                        value={novoSocioPercentual}
                        onChange={(e) => setNovoSocioPercentual(e.target.value)}
                        className="w-full px-3 py-2 pr-8 rounded-lg border border-gray-200 text-sm"
                        placeholder="Percentual"
                        min="0"
                        max="100"
                        step="0.01"
                      />
                      <Percent className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    </div>
                    <button
                      onClick={handleAdicionarSocio}
                      className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm"
                    >
                      Adicionar
                    </button>
                  </div>
                </div>
              </div>

              {/* Admin da Empresa — só ao editar */}
              {empresaEditando && (
                <div className="pt-4 border-t border-gray-200">
                  <h4 className="font-medium text-gray-900 flex items-center gap-2 mb-3">
                    <Shield className="w-5 h-5 text-gray-500" />
                    Admin da Empresa
                  </h4>
                  {usuariosEmpresa.length === 0 ? (
                    <p className="text-sm text-gray-400 bg-gray-50 rounded-xl p-3">
                      Nenhum usuário aprovado vinculado a esta empresa ainda.
                    </p>
                  ) : (
                    <select
                      value={adminEmpresaId}
                      onChange={(e) => setAdminEmpresaId(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 bg-white"
                    >
                      <option value="">Selecione o admin...</option>
                      {usuariosEmpresa.map((u) => (
                        <option key={u.user_id} value={u.user_id}>
                          {u.nome}
                        </option>
                      ))}
                    </select>
                  )}
                  <p className="text-xs text-gray-400 mt-1.5">
                    O admin pode gerenciar usuários e definir permissões dentro desta empresa.
                  </p>
                </div>
              )}

              {/* Excluir empresa sem movimentação (22/11/2026). Leva junto as
                  rotas e os vendedores dela, pela mesma regra. */}
              {empresaEditando && (
                <ExcluirCadastro
                  tipo="EMPRESA"
                  id={empresaEditando.id}
                  onExcluido={() => {
                    setModalEmpresa(false);
                    invalidarCache('organizacao:');
                    carregarDados({ forcar: true });
                  }}
                />
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200">
              <button
                onClick={() => setModalEmpresa(false)}
                className="px-4 py-2.5 text-gray-700 hover:bg-gray-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSalvarEmpresa}
                disabled={salvandoEmpresa || !nomeEmpresa.trim()}
                className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {salvandoEmpresa && <Loader2 className="w-4 h-4 animate-spin" />}
                {empresaEditando ? 'Salvar Alterações' : 'Criar Empresa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* MODAL ALTERAR ORDEM DO CLIENTE */}
      {/* ============================================ */}
      {modalOrdem.aberto && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div 
            className="absolute inset-0 bg-black/50" 
            onClick={() => setModalOrdem({ aberto: false, clienteId: '', clienteNome: '', clienteEndereco: '', ordemAtual: 0, novaOrdem: '' })} 
          />
          
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-lg font-semibold text-gray-900 mb-3">
              Alterar Posição
            </h3>
            
            {/* Info do cliente */}
            <div className="bg-gray-50 rounded-xl p-3 mb-4">
              <p className="font-medium text-gray-900">
                {modalOrdem.clienteNome}
              </p>
              <p className="text-sm text-gray-500 mt-0.5">
                {modalOrdem.clienteEndereco}
              </p>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Nova posição (1 a {clientesRota.length})
              </label>
              <input
                type="number"
                min={1}
                max={clientesRota.length}
                value={modalOrdem.novaOrdem}
                onChange={(e) => setModalOrdem({ ...modalOrdem, novaOrdem: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleConfirmarOrdem();
                  }
                }}
                autoFocus
                className="w-full px-4 py-3 text-center text-2xl font-bold rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              {modalOrdem.ordemAtual !== parseInt(modalOrdem.novaOrdem) && modalOrdem.novaOrdem && (
                <p className="text-xs text-blue-600 mt-2 text-center">
                  Mover da posição {modalOrdem.ordemAtual} para {modalOrdem.novaOrdem}
                </p>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setModalOrdem({ aberto: false, clienteId: '', clienteNome: '', clienteEndereco: '', ordemAtual: 0, novaOrdem: '' })}
                className="flex-1 px-4 py-2.5 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmarOrdem}
                className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* MODAL FERIADOS DA ROTA */}
      {/* ============================================ */}
      {modalFeriados && rotaParaFeriados && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalFeriados(false)} />
          
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  Calendário da Rota
                </h3>
                <p className="text-sm text-gray-500 mt-0.5">
                  {rotaParaFeriados.nome}
                </p>
              </div>
              <button
                onClick={() => setModalFeriados(false)}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Configuração de Domingo */}
            <div className="p-4 border-b border-gray-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    trabalhaDomingoFeriados ? 'bg-green-100' : 'bg-gray-100'
                  }`}>
                    {trabalhaDomingoFeriados ? (
                      <CalendarCheck className="w-5 h-5 text-green-600" />
                    ) : (
                      <CalendarOff className="w-5 h-5 text-gray-400" />
                    )}
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">Trabalha aos Domingos</p>
                    <p className="text-sm text-gray-500">
                      {trabalhaDomingoFeriados 
                        ? 'Parcelas podem vencer aos domingos' 
                        : 'Domingos são pulados automaticamente'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleAlternarTrabalhaDomingo}
                  disabled={salvandoDomingo}
                  className={`relative w-12 h-6 rounded-full transition-colors ${
                    trabalhaDomingoFeriados ? 'bg-green-500' : 'bg-gray-300'
                  } ${salvandoDomingo ? 'opacity-50' : ''}`}
                >
                  <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                    trabalhaDomingoFeriados ? 'translate-x-6' : 'translate-x-0.5'
                  }`}>
                    {salvandoDomingo && (
                      <Loader2 className="w-4 h-4 text-gray-400 animate-spin m-0.5" />
                    )}
                  </div>
                </button>
              </div>
            </div>

            {/* Adicionar novo feriado */}
            <div className="p-4 border-b border-gray-100 bg-gray-50">
              <h4 className="text-sm font-medium text-gray-700 mb-3">Adicionar Feriado</h4>
              
              <div className="flex gap-2">
                <div className="flex-1">
                  <input
                    type="date"
                    value={novoFeriadoData}
                    /* Só muda o estado. A prévia é um efeito sobre
                       `novoFeriadoData` — ver o comentário dele. O
                       `setTimeout` que havia aqui lia o valor antigo, e o
                       `onBlur` que o remendava é o que fazia o
                       comportamento parecer errático. */
                    onChange={(e) => setNovoFeriadoData(e.target.value)}
                    /* SEM `min`. Havia aqui
                       `min={new Date().toISOString().split('T')[0]}`, e era ele
                       que impedia o caso de uso: o seletor nao deixava nem
                       CLICAR em data passada, antes de qualquer regra rodar.

                       O relato do Julio em 21/10/2026: a liquidacao da Paola 2
                       esta atrasada desde 08/10 e ha um feriado dentro do
                       periodo; sem poder marca-lo, a liquidacao abre naquele
                       dia. O banco ja aceitava desde 16/10 — a trava era so
                       visual, e por isso o pedido parecia nao ter sido feito.

                       Dois defeitos numa linha: ela proibia o passado, que e o
                       caso de uso, E usava `new Date()` do APARELHO em UTC —
                       proibido neste dominio (CLAUDE.md, a liquidacao e a
                       regua do tempo). Perto da meia-noite ela errava ate o
                       proprio 'hoje'.

                       Quem recusa data e `fn_feriado_previsao`, com a MESMA
                       condicao do gatilho, e a resposta dela aparece logo
                       abaixo em vermelho com o motivo. */
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-orange-500 focus:border-transparent text-sm"
                  />
                </div>
                <div className="flex-[2]">
                  <input
                    type="text"
                    value={novoFeriadoDescricao}
                    onChange={(e) => setNovoFeriadoDescricao(e.target.value)}
                    placeholder="Descrição (ex: Natal)"
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-orange-500 focus:border-transparent text-sm"
                  />
                </div>
                <button
                  onClick={handleAdicionarFeriado}
                  /* `previewFeriado && !permitido`, e nao
                     `!previewFeriado?.permitido`: a previa e assincrona, e
                     enquanto ela nao volta o estado e nulo. Travar no
                     desconhecido bloquearia o salvamento legitimo nos
                     primeiros 100ms. Trava-se no NAO conhecido. */
                  disabled={salvandoFeriado || !novoFeriadoData || !novoFeriadoDescricao.trim()
                    || (!!previewFeriado && !previewFeriado.permitido)}
                  className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {salvandoFeriado ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* O que vai acontecer, respondido pelo banco. Três casos:
                  recusa, registra sem mover, registra e ajusta. */}
              {previewFeriado && (
                <div className={`mt-3 p-3 rounded-lg text-sm ${
                  !previewFeriado.permitido
                    ? 'bg-red-50 border border-red-200 text-red-800'
                    : previewFeriado.vaiDeslocar && previewFeriado.parcelas > 0
                      ? 'bg-amber-50 border border-amber-200 text-amber-800'
                      : 'bg-green-50 border border-green-200 text-green-800'
                }`}>
                  <p>{previewFeriado.mensagem}</p>
                  {previewFeriado.permitido && previewFeriado.vaiDeslocar && previewFeriado.parcelas > 0 && (
                    <p className="mt-1 text-xs">
                      {previewFeriado.parcelas} parcela(s) de {previewFeriado.emprestimos} empréstimo(s)
                      serão remarcadas.
                    </p>
                  )}
                  {previewFeriado.hojeDaRota && (
                    /* O dia operacional DA ROTA, que não é o relógio de
                       quem está olhando a tela — a rota pode estar num
                       fuso diferente, e o dia dela é o que vale. */
                    <p className="mt-1 text-xs opacity-75">
                      Dia operacional da rota: {new Date(previewFeriado.hojeDaRota + 'T12:00:00').toLocaleDateString('pt-BR')}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Lista de feriados */}
            <div className="flex-1 overflow-y-auto p-4">
              {carregandoFeriados ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 text-orange-600 animate-spin" />
                </div>
              ) : feriadosRota.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <CalendarX className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                  <p>Nenhum feriado cadastrado</p>
                  <p className="text-sm mt-1">Adicione feriados para que as parcelas sejam ajustadas automaticamente</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {feriadosRota.map((feriado) => {
                    const dataFeriado = new Date(feriado.data + 'T00:00:00');
                    const hoje = new Date();
                    hoje.setHours(0, 0, 0, 0);
                    const isPast = dataFeriado < hoje;

                    return (
                      <div
                        key={feriado.id}
                        className={`flex items-center justify-between p-3 rounded-xl border ${
                          isPast 
                            ? 'bg-gray-50 border-gray-200 opacity-60' 
                            : 'bg-white border-gray-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                            isPast ? 'bg-gray-100' : 'bg-orange-100'
                          }`}>
                            <CalendarX className={`w-5 h-5 ${isPast ? 'text-gray-400' : 'text-orange-600'}`} />
                          </div>
                          <div>
                            <p className="font-medium text-gray-900">{feriado.descricao}</p>
                            <p className="text-sm text-gray-500">
                              {formatarDataFeriado(feriado.data)} • {feriado.dia_semana}
                            </p>
                          </div>
                        </div>

                        {!isPast && (
                          <button
                            onClick={() => handleExcluirFeriado(feriado.id)}
                            disabled={excluindoFeriado === feriado.id}
                            className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Excluir feriado"
                          >
                            {excluindoFeriado === feriado.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-gray-200 bg-gray-50 rounded-b-2xl">
              <p className="text-xs text-gray-500 text-center">
                Ao adicionar um feriado, as parcelas pendentes são automaticamente reagendadas
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação */}
      {modalConfirmacao && confirmacaoPreview && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
            {/* Header */}
            <div className="p-4 border-b border-gray-200 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-100 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-gray-900">Confirmar Ação</h3>
                <p className="text-sm text-gray-500">{confirmacaoPreview.titulo}</p>
              </div>
            </div>
            
            {/* Conteúdo */}
            <div className="p-4 space-y-4">
              <p className="text-gray-700 whitespace-pre-line">
                {confirmacaoPreview.mensagem}
              </p>
              
              <div className={`p-3 rounded-lg ${
                confirmacaoPreview.parcelas > 0 
                  ? 'bg-amber-50 border border-amber-200' 
                  : 'bg-green-50 border border-green-200'
              }`}>
                <div className="flex items-center gap-2">
                  {confirmacaoPreview.parcelas > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                  ) : (
                    <CalendarCheck className="w-4 h-4 text-green-600 flex-shrink-0" />
                  )}
                  <p className={`text-sm font-medium ${
                    confirmacaoPreview.parcelas > 0 ? 'text-amber-800' : 'text-green-800'
                  }`}>
                    {confirmacaoPreview.impacto}
                  </p>
                </div>
              </div>
            </div>
            
            {/* Botões */}
            <div className="p-4 border-t border-gray-200 flex gap-3">
              <button
                onClick={() => {
                  setModalConfirmacao(false);
                  setConfirmacaoPreview(null);
                  setConfirmacaoTipo(null);
                }}
                disabled={executandoConfirmacao}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-xl hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  if (confirmacaoTipo === 'domingo') {
                    executarAlteracaoDomingo(false);
                  } else if (confirmacaoTipo === 'feriado') {
                    executarAdicionarFeriado();
                  }
                }}
                disabled={executandoConfirmacao}
                className="flex-1 px-4 py-2.5 bg-orange-600 text-white rounded-xl hover:bg-orange-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {executandoConfirmacao ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Processando...
                  </>
                ) : (
                  'Confirmar'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Gerenciamento de Cidades (apenas SUPER_ADMIN) */}
      {isSuperAdmin && (
        <ModalGerenciarCidades
          aberto={modalCidades}
          onFechar={() => setModalCidades(false)}
          onCidadesAlteradas={() => {
            // Recarrega cidades do select de empresa se estiver aberto
            if (hierarquiaIdEmpresa) {
              organizacaoService
                .listarCidadesPorHierarquia(hierarquiaIdEmpresa)
                .then(setCidadesEmpresa)
                .catch(() => {});
            }
          }}
        />
      )}
    </div>
  );
}
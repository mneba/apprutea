'use client';

import { formatarData } from '@/utils/dateFormat';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Settings,
  CheckCircle,
  XCircle,
  Clock,
  User,
  UserPlus,
  Users,
  Building2,
  Loader2,
  Smartphone,
  Copy,
  Check,
  Link,
  ChevronDown,
  AlertCircle,
} from 'lucide-react';
import { comCache, chave, temCache, invalidarCache, TTL_LONGO } from '@/lib/cacheDados';
import { usuariosService } from '@/services/usuarios';
import { useUser } from '@/contexts/UserContext';
import { ModalGerenciarUsuario } from '@/components/usuarios';
import type { UserProfile, Empresa } from '@/types/database';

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
  onClick,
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
      className={`w-full text-left bg-white rounded-xl border p-3 hover:shadow-md transition-all ${
        ativo ? 'border-blue-500 ring-2 ring-blue-200' : 'border-gray-200'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-lg ${corFundo} flex items-center justify-center flex-shrink-0`}>
          <Icone className={`w-5 h-5 ${corIcone}`} />
        </div>
        <div className="min-w-0">
          <p className="text-xl font-bold text-gray-900">{valor}</p>
          <p className="text-xs text-gray-500 truncate">{titulo}</p>
        </div>
      </div>
    </button>
  );
}

function BadgeStatus({ status }: { status: string }) {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    APROVADO: { bg: 'bg-green-100', text: 'text-green-700', label: 'Aprovado' },
    PENDENTE: { bg: 'bg-yellow-100', text: 'text-yellow-700', label: 'Pendente' },
    REJEITADO: { bg: 'bg-red-100', text: 'text-red-700', label: 'Rejeitado' },
  };
  const c = config[status] || { bg: 'bg-gray-100', text: 'text-gray-700', label: status };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${c.bg} ${c.text}`}>
      {c.label}
    </span>
  );
}

// =====================================================
// PÁGINA
// =====================================================

export default function UsuariosPage() {
  const { profile, localizacao, loading: loadingUser } = useUser();
  const [usuarios, setUsuarios] = useState<UserProfile[]>([]);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [statusFiltro, setStatusFiltro] = useState('');
  const [empresaFiltro, setEmpresaFiltro] = useState('');
  const [usuarioSelecionado, setUsuarioSelecionado] = useState<UserProfile | null>(null);
  const [modalAberto, setModalAberto] = useState(false);

  // Modal convite
  const [modalConviteAberto, setModalConviteAberto] = useState(false);
  const [conviteEmail, setConviteEmail] = useState('');
  const [conviteEmpresaId, setConviteEmpresaId] = useState('');
  const [enviandoConvite, setEnviandoConvite] = useState(false);
  const [conviteEnviado, setConviteEnviado] = useState(false);
  const [conviteStatus, setConviteStatus] = useState<string | null>(null);
  const [confirmarRenovacao, setConfirmarRenovacao] = useState(false);

  const ehSuperAdmin = profile?.tipo_usuario === 'SUPER_ADMIN';



  // Filtro de empresa com digitação. `empresaBusca` é o que foi digitado
  // e `empresaFiltro` é a escolha efetiva — separados de propósito: digitar
  // não filtra a lista de usuários, só a de empresas, e desistir no meio
  // tem de deixar o filtro como estava.
  const [empresaAberta, setEmpresaAberta] = useState(false);
  const [empresaBusca, setEmpresaBusca] = useState('');
  const caixaEmpresa = useRef<HTMLDivElement>(null);

  const nomeEmpresaFiltro =
    empresaFiltro === '' ? '' :
    empresaFiltro === 'sem_empresa' ? 'Sem Empresa' :
    (empresas.find((e) => e.id === empresaFiltro)?.nome || '');

  const empresasFiltradas = useMemo(() => {
    const q = empresaBusca.trim().toLowerCase();
    if (!q) return empresas;
    return empresas.filter((e) => e.nome.toLowerCase().includes(q));
  }, [empresas, empresaBusca]);

  // Clicar fora fecha sem escolher — e o campo volta a mostrar o filtro
  // vigente, não o texto meio digitado.
  useEffect(() => {
    if (!empresaAberta) return;
    const fora = (ev: MouseEvent) => {
      if (caixaEmpresa.current && !caixaEmpresa.current.contains(ev.target as Node)) {
        setEmpresaAberta(false);
        setEmpresaBusca('');
      }
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [empresaAberta]);

  useEffect(() => {
    if (!loadingUser && profile) carregarDados();
  }, [loadingUser, profile]);

  const carregarDados = async (opts?: { forcar?: boolean }) => {
    const empresaAlvo = ehSuperAdmin
      ? undefined
      : (localizacao.empresa_id || profile?.empresas_ids?.[0] || undefined);

    const kUsuarios = chave('usuarios:lista', empresaAlvo, ehSuperAdmin);
    if (!temCache(kUsuarios)) setLoading(true);
    try {
      const [usuariosData, empresasData] = await Promise.all([
        comCache(kUsuarios, () => usuariosService.listarUsuarios({
          isSuperAdmin: ehSuperAdmin,
          empresaId: empresaAlvo,
        }), { forcar: opts?.forcar }),
        comCache(chave('usuarios:empresas'), () => usuariosService.listarEmpresas(), { ttlMs: TTL_LONGO, forcar: opts?.forcar }),
      ]);
      setUsuarios(usuariosData);
      setEmpresas(empresasData);
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
    } finally {
      setLoading(false);
    }
  };

  const getEmpresaNome = (usuario: UserProfile) => {
    if (!usuario.empresas_ids?.length) return usuario.empresa_pretendida || '-';
    return empresas.find((e) => e.id === usuario.empresas_ids![0])?.nome || usuario.empresa_pretendida || '-';
  };

  const getFotoUrl = (usuario: UserProfile): string =>
    (usuario as any).url_foto_usuario || (usuario as any).Url_foto_usuario || '';

  const estatisticas = {
    total: usuarios.length,
    aprovados: usuarios.filter((u) => u.status === 'APROVADO').length,
    pendentes: usuarios.filter((u) => u.status === 'PENDENTE').length,
    monitores: usuarios.filter((u) => u.tipo_usuario === 'MONITOR').length,
  };

  const handleFiltroStatus = (status: string) => {
    setStatusFiltro((prev) => (prev === status ? '' : status));
  };

  const usuariosFiltrados = usuarios.filter((u) => {
    const matchBusca =
      !busca ||
      u.nome?.toLowerCase().includes(busca.toLowerCase()) ||
      u.telefone?.toLowerCase().includes(busca.toLowerCase()) ||
      u.empresa_pretendida?.toLowerCase().includes(busca.toLowerCase());
    const matchStatus =
      !statusFiltro ||
      (statusFiltro === 'MONITOR' ? u.tipo_usuario === 'MONITOR' : u.status === statusFiltro);
    const matchEmpresa =
      !empresaFiltro ||
      u.empresas_ids?.includes(empresaFiltro) ||
      (!u.empresas_ids?.length && empresaFiltro === 'sem_empresa');
    return matchBusca && matchStatus && matchEmpresa;
  });

  const handleAbrirConvite = () => {
    setConviteEmail('');
    setConviteEmpresaId(ehSuperAdmin ? (localizacao.empresa_id || '') : (localizacao.empresa_id || ''));
    setConviteEnviado(false);
    setConviteStatus(null);
    setConfirmarRenovacao(false);
    setModalConviteAberto(true);
  };

  const handleEnviarConvite = async (forcarRenovacao = false) => {
    if (!conviteEmpresaId) { alert('Selecione uma empresa.'); return; }
    if (!conviteEmail) { alert('Informe o e-mail do convidado.'); return; }

    setEnviandoConvite(true);
    setConviteStatus(null);
    try {
      const resp = await fetch('/api/convites/enviar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: conviteEmail,
          empresaId: conviteEmpresaId,
          forcarRenovacao,
        }),
      });
      const data = await resp.json();

      if (!resp.ok) throw new Error(data.erro || 'Erro ao enviar convite');

      if (!data.sucesso && data.status === 'PENDENTE_ATIVO') {
        setConviteStatus('PENDENTE_ATIVO');
        return;
      }

      if (!data.sucesso && data.status === 'EXPIRADO') {
        setConfirmarRenovacao(true);
        return;
      }

      setConviteEnviado(true);
      setConviteStatus(data.status);
    } catch (err: any) {
      alert(err.message || 'Erro ao enviar convite.');
    } finally {
      setEnviandoConvite(false);
    }
  };

  if (loadingUser) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">

      {/* ===== HEADER FIXO ===== */}
      <div className="flex-shrink-0 space-y-4 pb-4 border-b border-gray-200">

        {/* Título + Botão */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Usuários</h1>
            <p className="text-gray-500 text-sm">Gerencie os usuários e suas permissões</p>
          </div>
          <button
            onClick={handleAbrirConvite}
            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition-colors"
          >
            <UserPlus className="w-5 h-5" />
            Novo Usuário
          </button>
        </div>

        {/* Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <CardEstatistica titulo="Total" valor={estatisticas.total} icone={Users} corIcone="text-blue-600" corFundo="bg-blue-100" ativo={!statusFiltro} onClick={() => handleFiltroStatus('')} />
          <CardEstatistica titulo="Aprovados" valor={estatisticas.aprovados} icone={CheckCircle} corIcone="text-green-600" corFundo="bg-green-100" ativo={statusFiltro === 'APROVADO'} onClick={() => handleFiltroStatus('APROVADO')} />
          <CardEstatistica titulo="Pendentes" valor={estatisticas.pendentes} icone={Clock} corIcone="text-yellow-600" corFundo="bg-yellow-100" ativo={statusFiltro === 'PENDENTE'} onClick={() => handleFiltroStatus('PENDENTE')} />
          <CardEstatistica titulo="Apenas Móvel" valor={estatisticas.monitores} icone={Smartphone} corIcone="text-orange-600" corFundo="bg-orange-100" ativo={statusFiltro === 'MONITOR'} onClick={() => handleFiltroStatus('MONITOR')} />
        </div>

        {/* Filtros */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, telefone ou empresa..."
              className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          {/* Empresa: campo que FILTRA ENQUANTO SE DIGITA, não um
              `<select>`. São 39 empresas, e achar uma na lista rolando é
              trabalho — o nome na cabeça do usuário é o atalho mais curto.
              Pedido do Mauricio em 19/10/2026. */}
          {ehSuperAdmin && (
            <div className="relative" ref={caixaEmpresa}>
              <input
                type="text"
                value={empresaAberta ? empresaBusca : nomeEmpresaFiltro}
                onChange={(e) => { setEmpresaBusca(e.target.value); setEmpresaAberta(true); }}
                onFocus={() => { setEmpresaAberta(true); setEmpresaBusca(''); }}
                placeholder="Todas as Empresas"
                className="w-56 pl-4 pr-10 py-2.5 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500"
              />
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />

              {empresaAberta && (
                <div className="absolute z-20 mt-1 w-72 max-h-72 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg py-1">
                  {[{ id: '', nome: 'Todas as Empresas' },
                    { id: 'sem_empresa', nome: 'Sem Empresa' },
                    ...empresasFiltradas].map((e) => (
                    <button
                      key={e.id || 'todas'}
                      onClick={() => { setEmpresaFiltro(e.id); setEmpresaAberta(false); setEmpresaBusca(''); }}
                      className={`w-full px-3 py-2 text-left text-sm hover:bg-gray-50 ${
                        empresaFiltro === e.id ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700'
                      }`}
                    >
                      {e.nome}
                    </button>
                  ))}
                  {empresasFiltradas.length === 0 && empresaBusca.trim() && (
                    <p className="px-3 py-2 text-sm text-gray-400">Nenhuma empresa com esse nome.</p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="relative">
            <select
              value={statusFiltro}
              onChange={(e) => setStatusFiltro(e.target.value)}
              className="appearance-none pl-4 pr-10 py-2.5 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="">Todos os Status</option>
              <option value="APROVADO">Aprovados</option>
              <option value="PENDENTE">Pendentes</option>
              <option value="REJEITADO">Rejeitados</option>
              <option value="MONITOR">Apenas Móvel</option>
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* ===== TABELA COM SCROLL ===== */}
      <div className="flex-1 overflow-hidden mt-4">
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden h-full flex flex-col">
          <div className="overflow-auto flex-1">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Usuário</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Tipo</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Empresa</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Status</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Código</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-700 bg-gray-50">Cadastro</th>
                  <th className="px-4 py-3 text-center font-semibold text-gray-700 bg-gray-50 w-28">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-16 text-center">
                      <Loader2 className="w-6 h-6 text-blue-600 animate-spin mx-auto mb-2" />
                      <p className="text-sm text-gray-500">Carregando usuários...</p>
                    </td>
                  </tr>
                ) : usuariosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-16 text-center">
                      <User className="w-12 h-12 mx-auto mb-3 text-gray-200" />
                      <p className="text-gray-500 text-sm">Nenhum usuário encontrado</p>
                    </td>
                  </tr>
                ) : (
                  usuariosFiltrados.map((usuario) => {
                    const fotoUrl = getFotoUrl(usuario);
                    return (
                      <tr key={usuario.id} className="hover:bg-gray-50 transition-colors">

                        {/* Usuário */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="relative flex-shrink-0">
                              <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
                                {fotoUrl ? (
                                  <img src={fotoUrl} alt={usuario.nome} className="w-9 h-9 object-cover" />
                                ) : (
                                  <User className="w-4 h-4 text-gray-400" />
                                )}
                              </div>
                              {usuario.tipo_usuario === 'MONITOR' && (
                                <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-orange-500 rounded-full flex items-center justify-center border-2 border-white">
                                  <Smartphone className="w-2.5 h-2.5 text-white" />
                                </div>
                              )}
                            </div>
                            <div>
                              <p className="font-medium text-gray-900">{usuario.nome}</p>
                              <p className="text-xs text-gray-500">
                                {(usuario as any).email || usuario.telefone}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Tipo (16/12/2026): quem está acima precisa ver o tipo de quem está abaixo */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          {(() => {
                            const t = usuario.tipo_usuario;
                            const [rotulo, cor] =
                              t === 'SUPER_ADMIN' ? ['Super admin', 'bg-purple-50 text-purple-700 border-purple-200']
                              : t === 'ADMIN' ? ['Administrador', 'bg-blue-50 text-blue-700 border-blue-200']
                              : t === 'MONITOR' ? ['Monitor', 'bg-orange-50 text-orange-700 border-orange-200']
                              : ['Padrão', 'bg-gray-50 text-gray-600 border-gray-200'];
                            return (
                              <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full border ${cor}`}>
                                {rotulo}
                              </span>
                            );
                          })()}
                        </td>

                        {/* Empresa */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 text-gray-600">
                            <Building2 className="w-4 h-4 text-gray-300 flex-shrink-0" />
                            {getEmpresaNome(usuario)}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3">
                          <BadgeStatus status={usuario.status} />
                        </td>

                        {/* Código */}
                        <td className="px-4 py-3">
                          {usuario.token_acesso ? (
                            <div className="flex items-center gap-2">
                              <code className="px-2 py-0.5 bg-gray-100 rounded text-xs font-mono text-gray-700">
                                {usuario.token_acesso}
                              </code>
                              {usuario.token_validado && (
                                <CheckCircle className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400">-</span>
                          )}
                        </td>

                        {/* Cadastro */}
                        <td className="px-4 py-3 text-gray-600">
                          {usuario.created_at
                            ? formatarData(usuario.created_at)
                            : '-'}
                        </td>

                        {/* Ações */}
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={() => { setUsuarioSelecionado(usuario); setModalAberto(true); }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                          >
                            <Settings className="w-3.5 h-3.5" />
                            Gerenciar
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ===== MODAL GERENCIAR ===== */}
      {modalAberto && usuarioSelecionado && (
        <ModalGerenciarUsuario
          usuario={usuarioSelecionado}
          onClose={() => { setModalAberto(false); setUsuarioSelecionado(null); }}
          onStatusChange={() => { invalidarCache('usuarios:'); carregarDados({ forcar: true }); }}
          onSave={() => { invalidarCache('usuarios:'); carregarDados({ forcar: true }); setModalAberto(false); setUsuarioSelecionado(null); }}
        />
      )}

      {/* ===== MODAL CONVITE ===== */}
      {modalConviteAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalConviteAberto(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">

            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
                  <UserPlus className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Convidar Usuário</h2>
                  <p className="text-xs text-gray-500">Envie um convite por e-mail</p>
                </div>
              </div>
              <button onClick={() => setModalConviteAberto(false)} className="p-2 hover:bg-gray-100 rounded-lg">
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <div className="p-6 space-y-4">

              {/* Sucesso */}
              {conviteEnviado ? (
                <div className="text-center py-4">
                  <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-3">
                    <Check className="w-7 h-7 text-green-600" />
                  </div>
                  <p className="font-medium text-gray-900">
                    {conviteStatus === 'RENOVADO' ? 'Convite renovado e reenviado!' : 'Convite enviado com sucesso!'}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">
                    Um e-mail foi enviado para <strong>{conviteEmail}</strong>
                  </p>
                  <button
                    onClick={() => setModalConviteAberto(false)}
                    className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
                  >
                    Fechar
                  </button>
                </div>
              ) : confirmarRenovacao ? (
                /* Confirmar renovação de convite expirado */
                <div className="space-y-4">
                  <div className="flex items-start gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-amber-800">
                      O convite anterior para <strong>{conviteEmail}</strong> expirou. Deseja renovar e reenviar o e-mail?
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setConfirmarRenovacao(false)}
                      className="flex-1 px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => { setConfirmarRenovacao(false); handleEnviarConvite(true); }}
                      disabled={enviandoConvite}
                      className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      {enviandoConvite ? 'Enviando...' : 'Renovar e Reenviar'}
                    </button>
                  </div>
                </div>
              ) : conviteStatus === 'PENDENTE_ATIVO' ? (
                /* Convite já existe e está ativo */
                <div className="space-y-4">
                  <div className="flex items-start gap-3 p-3 bg-blue-50 border border-blue-200 rounded-xl">
                    <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-blue-800">
                      Já existe um convite pendente para <strong>{conviteEmail}</strong>. O link anterior ainda é válido.
                    </p>
                  </div>
                  <button
                    onClick={() => setConviteStatus(null)}
                    className="w-full px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
                  >
                    Voltar
                  </button>
                </div>
              ) : (
                /* Formulário normal */
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      E-mail do convidado <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      value={conviteEmail}
                      onChange={(e) => setConviteEmail(e.target.value)}
                      placeholder="usuario@exemplo.com"
                      className="w-full pl-4 pr-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>

                  {ehSuperAdmin ? (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1.5">
                        Empresa <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <select
                          value={conviteEmpresaId}
                          onChange={(e) => setConviteEmpresaId(e.target.value)}
                          className="appearance-none w-full pl-4 pr-10 py-2.5 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        >
                          <option value="">Selecione uma empresa...</option>
                          {empresas.map((e) => (
                            <option key={e.id} value={e.id}>{e.nome}</option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1.5">Empresa</label>
                      <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-700">
                        <Building2 className="w-4 h-4 text-gray-400" />
                        {empresas.find((e) => e.id === conviteEmpresaId)?.nome || '-'}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {!conviteEnviado && !confirmarRenovacao && conviteStatus !== 'PENDENTE_ATIVO' && (
              <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200 bg-gray-50">
                <button onClick={() => setModalConviteAberto(false)} className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm">
                  Cancelar
                </button>
                <button
                  onClick={() => handleEnviarConvite(false)}
                  disabled={enviandoConvite || !conviteEmail || !conviteEmpresaId}
                  className="flex items-center gap-2 px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors text-sm font-medium"
                >
                  {enviandoConvite
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Enviando...</>
                    : <><Link className="w-4 h-4" /> Enviar Convite</>
                  }
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
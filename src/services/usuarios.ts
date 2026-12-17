import { createClient } from '@/lib/supabase/client';
import type { UserProfile, ModuloSistema, UserPermissao, Hierarquia, Empresa, Rota } from '@/types/database';

const supabase = createClient();

export const usuariosService = {
  // ============================================
  // USUÁRIOS
  // ============================================

  // Listar usuários (SUPER_ADMIN vê todos, outros veem apenas da sua empresa)
  async listarUsuarios(filtros?: {
    empresaId?: string;
    isSuperAdmin?: boolean;
  }): Promise<UserProfile[]> {
    console.log('🔍 Service listarUsuarios:', filtros);

    const { data: { user: currentUser } } = await supabase.auth.getUser();

    const { data, error } = await supabase.rpc('fn_listar_usuarios_com_email', {
      p_empresa_id: filtros?.isSuperAdmin ? null : (filtros?.empresaId || null),
      p_is_super_admin: filtros?.isSuperAdmin || false,
      p_current_user_id: currentUser?.id || null,
    });

    if (error) {
      console.error('❌ Erro ao listar usuários:', error);
      throw error;
    }

    console.log('✅ Usuários retornados:', data?.length);
    return data || [];
  },

  // Buscar usuário por ID com dados completos
  async buscarUsuarioCompleto(userId: string): Promise<any> {
    const { data, error } = await supabase
      .from('user_profiles')
      .select(`
        *,
        auth_user:user_id (
          email
        )
      `)
      .eq('user_id', userId)
      .single();

    if (error) throw error;
    return data;
  },

  // Atualizar dados do usuário
  async atualizarUsuario(userId: string, dados: Partial<UserProfile>): Promise<void> {
    const user = await supabase.auth.getUser();
    const adminId = user.data.user?.id;

    // Clonar dados para não modificar original
    const dadosParaSalvar: any = { ...dados };

    // Whitelist de colunas reais de user_profiles — evita que campos
    // inexistentes (ex.: hierarquias_ids) derrubem o UPDATE inteiro.
    const COLUNAS_VALIDAS = new Set([
      'nome', 'telefone', 'documento', 'endereco', 'justificativa',
      'empresa_pretendida', 'status', 'aprovado_por', 'data_aprovacao',
      'observacoes_aprovacao', 'tipo_usuario', 'empresas_ids', 'cidades_ids',
      'rotas_ids', 'token_acesso', 'token_gerado_por', 'token_gerado_em',
      'token_validado', 'Url_foto_usuario', 'admin_empresa_ids',
    ]);
    for (const chave of Object.keys(dadosParaSalvar)) {
      if (!COLUNAS_VALIDAS.has(chave)) {
        console.warn(`⚠️ atualizarUsuario: ignorando campo inválido "${chave}"`);
        delete dadosParaSalvar[chave];
      }
    }
    
    // Sempre enviar quem alterou e quando
    if (adminId) {
      // Para APROVADO - campos obrigatórios do trigger
      if (dadosParaSalvar.status === 'APROVADO') {
        dadosParaSalvar.aprovado_por = adminId;
        dadosParaSalvar.data_aprovacao = new Date().toISOString();
      }
      
      // Para REJEITADO - alguns triggers também exigem aprovado_por
      if (dadosParaSalvar.status === 'REJEITADO') {
        dadosParaSalvar.aprovado_por = adminId;
        dadosParaSalvar.data_aprovacao = new Date().toISOString();
        dadosParaSalvar.observacoes_aprovacao = dadosParaSalvar.observacoes_aprovacao || 'Rejeitado pelo administrador';
      }
      
      // Para PENDENTE - limpar campos de aprovação
      if (dadosParaSalvar.status === 'PENDENTE') {
        dadosParaSalvar.aprovado_por = null;
        dadosParaSalvar.data_aprovacao = null;
        dadosParaSalvar.observacoes_aprovacao = null;
      }
    }

    console.log('📤 Atualizando usuário:', userId, dadosParaSalvar);

    const { error } = await supabase
      .from('user_profiles')
      .update(dadosParaSalvar)
      .eq('user_id', userId);

    if (error) {
      console.error('❌ Erro ao atualizar usuário:', error);
      throw error;
    }
    
    console.log('✅ Usuário atualizado com sucesso');
  },

  // Atualizar tipo de usuário
  async atualizarTipoUsuario(userId: string, tipoUsuario: string): Promise<void> {
    const { error } = await supabase
      .from('user_profiles')
      .update({ tipo_usuario: tipoUsuario })
      .eq('user_id', userId);

    if (error) throw error;
  },

  // ============================================
  // TOKEN DE ACESSO - Usando RPC do Supabase
  // ============================================

  // Gerar código de acesso usando function existente do Supabase
  // Function: gerar_token_acesso(p_user_id uuid, p_admin_que_gera uuid)
  // Retorna: TABLE(sucesso boolean, token_gerado varchar, mensagem text)
  async gerarCodigoAcesso(userId: string): Promise<string> {
    const user = await supabase.auth.getUser();
    const adminQueGera = user.data.user?.id;

    if (!adminQueGera) {
      throw new Error('Usuário não autenticado');
    }

    console.log('🔑 Gerando código para:', userId, 'por:', adminQueGera);

    // Chamar RPC com os parâmetros corretos
    const { data, error } = await supabase.rpc('gerar_token_acesso', {
      p_user_id: userId,
      p_admin_que_gera: adminQueGera,
    });

    console.log('📤 Resposta RPC:', { data, error });

    if (error) {
      console.error('❌ Erro RPC:', error);
      throw new Error(error.message || 'Erro ao gerar token');
    }

    // A function retorna TABLE, pode vir como array ou objeto único
    if (data) {
      // Se for array, pegar primeiro elemento
      const resultado = Array.isArray(data) ? data[0] : data;
      
      console.log('📋 Resultado:', resultado);
      
      if (resultado?.sucesso) {
        return resultado.token_gerado;
      } else if (resultado?.token_gerado) {
        // Às vezes retorna direto o token sem campo sucesso
        return resultado.token_gerado;
      } else {
        throw new Error(resultado?.mensagem || 'Erro ao gerar token');
      }
    }

    throw new Error('Resposta vazia da function');
  },

  // validarTokenAcesso (fn_validar_token_acesso) SAIU em 24/11/2026: ninguém o
  // chamava, e a função perdeu o EXECUTE de anon e authenticated — era um
  // oráculo de código. Quem confirma o código é authService.validarCodigo,
  // via fn_confirmar_codigo_acesso (auth.uid()).

  // ============================================
  // HIERARQUIA E EMPRESAS
  // ============================================

  // Listar hierarquias (países e estados)
  async listarHierarquias(): Promise<Hierarquia[]> {
    const { data, error } = await supabase
      .from('hierarquias')
      .select('*')
      .order('pais')
      .order('estado');

    if (error) throw error;
    return data || [];
  },

  // Listar empresas por hierarquia
  async listarEmpresasPorHierarquia(hierarquiaId: string): Promise<Empresa[]> {
    const { data, error } = await supabase
      .from('empresas')
      .select('*')
      .eq('hierarquia_id', hierarquiaId)
      .eq('status', 'ATIVA')
      .order('nome');

    if (error) throw error;
    return data || [];
  },

  // Listar todas as empresas ativas
  async listarEmpresas(): Promise<Empresa[]> {
    const { data, error } = await supabase
      .from('empresas')
      .select(`
        *,
        hierarquia:hierarquia_id (
          id,
          pais,
          estado
        )
      `)
      .eq('status', 'ATIVA')
      .order('nome');

    if (error) throw error;
    return data || [];
  },

  // Listar rotas de uma empresa
  async listarRotasPorEmpresa(empresaId: string): Promise<Rota[]> {
    // Buscar empresa para pegar rotas_ids
    const { data: empresa } = await supabase
      .from('empresas')
      .select('rotas_ids')
      .eq('id', empresaId)
      .single();

    if (!empresa?.rotas_ids || empresa.rotas_ids.length === 0) {
      return [];
    }

    const { data, error } = await supabase
      .from('rotas')
      .select('*')
      .in('id', empresa.rotas_ids)
      .eq('status', 'ATIVA')
      .order('nome');

    if (error) throw error;
    return data || [];
  },

  // Listar todas as rotas
  async listarRotas(): Promise<Rota[]> {
    const { data, error } = await supabase
      .from('rotas')
      .select('*')
      .eq('status', 'ATIVA')
      .order('nome');

    if (error) throw error;
    return data || [];
  },

  // ============================================
  // CÓPIA DE PERMISSÕES PARA ADMIN
  // Copia permissões + liberações do admin logado para o target.
  // Se o admin logado for SUPER_ADMIN (sem registros em user_permissoes),
  // gera todas as permissões como true.
  // ============================================

  async copiarPermissoesParaAdmin(targetUserId: string): Promise<{
    permissoes: UserPermissao[];
    liberacoes: { tipo_solicitacao: string; empresa_id: string; rota_id: string | null; pode_liberar: boolean }[];
  }> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Não autenticado');

    // Buscar perfil do admin logado para saber o tipo
    const { data: adminProfile } = await supabase
      .from('user_profiles')
      .select('tipo_usuario, empresas_ids')
      .eq('user_id', user.id)
      .single();

    const isSuperAdmin = adminProfile?.tipo_usuario === 'SUPER_ADMIN';

    let permissoesFonte: UserPermissao[] = [];

    if (isSuperAdmin) {
      // SUPER_ADMIN: gerar todas as permissões como true
      const modulos = await this.listarModulos();
      permissoesFonte = modulos.map((m) => ({
        modulo_id: m.id,
        user_id: targetUserId,
        pode_todos: true,
        pode_guardar: true,
        pode_buscar: true,
        pode_eliminar: true,
      } as UserPermissao));
    } else {
      // Admin normal: copiar suas próprias permissões
      const permissoesAdmin = await this.listarPermissoesUsuario(user.id);
      permissoesFonte = permissoesAdmin.map((p) => ({
        ...p,
        user_id: targetUserId,
      }));
    }

    // Copiar liberações
    let liberacoesFonte: { tipo_solicitacao: string; empresa_id: string; rota_id: string | null; pode_liberar: boolean }[] = [];

    if (isSuperAdmin) {
      // SUPER_ADMIN: não tem liberações cadastradas, retorna vazio
      // (as liberações do novo ADMIN serão definidas manualmente)
      liberacoesFonte = [];
    } else {
      const libAdmin = await this.listarLiberacoesUsuario(user.id);
      liberacoesFonte = libAdmin.map((l) => ({
        tipo_solicitacao: l.tipo_solicitacao,
        empresa_id: l.empresa_id,
        rota_id: l.rota_id,
        pode_liberar: l.pode_liberar,
      }));
    }

    return {
      permissoes: permissoesFonte,
      liberacoes: liberacoesFonte,
    };
  },

  // Listar módulos do sistema
  async listarModulos(): Promise<ModuloSistema[]> {
    const { data, error } = await supabase
      .from('modulos_sistema')
      .select('*')
      .eq('ativo', true)
      .order('categoria')
      .order('ordem_exibicao');

    if (error) throw error;
    return data || [];
  },

  // Listar permissões de um usuário
  async listarPermissoesUsuario(userId: string): Promise<UserPermissao[]> {
    const { data, error } = await supabase
      .from('user_permissoes')
      .select('*')
      .eq('user_id', userId);

    if (error) throw error;
    return data || [];
  },

  // Salvar permissões do usuário
  async salvarPermissoes(userId: string, permissoes: Partial<UserPermissao>[]): Promise<void> {
    const user = await supabase.auth.getUser();
    const concedidoPor = user.data.user?.id;

    for (const permissao of permissoes) {
      if (!permissao.modulo_id) continue;

      const temPermissao = permissao.pode_todos || permissao.pode_guardar ||
                          permissao.pode_buscar || permissao.pode_eliminar;

      if (temPermissao) {
        const { error } = await supabase
          .from('user_permissoes')
          .upsert({
            user_id: userId,
            modulo_id: permissao.modulo_id,
            pode_todos: permissao.pode_todos || false,
            pode_guardar: permissao.pode_guardar || false,
            pode_buscar: permissao.pode_buscar || false,
            pode_eliminar: permissao.pode_eliminar || false,
            concedido_por: concedidoPor,
            data_concessao: new Date().toISOString(),
          }, {
            onConflict: 'user_id,modulo_id',
          });

        if (error) throw error;
      } else {
        await supabase
          .from('user_permissoes')
          .delete()
          .eq('user_id', userId)
          .eq('modulo_id', permissao.modulo_id);
      }
    }
  },

  // ============================================
  // MENSAGENS DO SISTEMA
  // ============================================

  // Listar mensagens não lidas
  async listarMensagensNaoLidas(userId: string): Promise<any[]> {
    try {
      // Query simplificada sem join (o join estava causando erro PGRST200)
      const { data, error } = await supabase
        .from('mensagens_sistema')
        .select('*')
        .eq('usuario_destino_id', userId)
        .eq('lido', false)
        .order('created_at', { ascending: false })
        .limit(10);

      if (error) {
        console.error('Erro ao carregar mensagens:', error);
        return [];
      }
      
      return data || [];
    } catch (err) {
      console.error('Erro ao carregar mensagens:', err);
      return [];
    }
  },

  // Marcar mensagem como lida
  async marcarMensagemLida(mensagemId: string): Promise<void> {
    const { error } = await supabase
      .from('mensagens_sistema')
      .update({ lido: true })
      .eq('id', mensagemId);

    if (error) throw error;
  },

  // Marcar todas como lidas
  async marcarTodasLidas(userId: string): Promise<void> {
    const { error } = await supabase
      .from('mensagens_sistema')
      .update({ lido: true })
      .eq('usuario_destino_id', userId)
      .eq('lido', false);

    if (error) throw error;
  },

  // ============================================
  // ADMIN TITULAR DE EMPRESA
  // ============================================

  async buscarAdminEmpresa(empresaId: string): Promise<{
    user_id: string;
    nome: string;
    url_foto_usuario: string | null;
  } | null> {
    const { data, error } = await supabase.rpc('fn_get_admin_empresa', {
      p_empresa_id: empresaId,
    });
    if (error) throw error;
    return data?.[0] || null;
  },

  /**
   * Julga as permissões da TELA (16/12/2026), não as gravadas: antes,
   * desmarcar o excesso não destravava o Salvar. VENDA_WEB fica fora do teto.
   */
  async validarTetoPermissoes(userId: string, empresaId: string, permissoes?: Partial<UserPermissao>[]): Promise<{
    valido: boolean;
    modulos_excedidos: string[];
  }> {
    const { data, error } = await supabase.rpc('fn_validar_teto_permissoes', {
      p_user_id: userId,
      p_empresa_id: empresaId,
      p_permissoes: permissoes
        ? permissoes.filter((p) => p.modulo_id).map((p) => ({
            modulo_id: p.modulo_id,
            pode_todos: !!p.pode_todos,
            pode_guardar: !!p.pode_guardar,
            pode_buscar: !!p.pode_buscar,
            pode_eliminar: !!p.pode_eliminar,
          }))
        : null,
    });
    if (error) throw error;
    return data || { valido: true, modulos_excedidos: [] };
  },

  async definirAdminEmpresa(userId: string, empresaId: string): Promise<void> {
    // Remove empresa do admin atual (se houver) — usando filter manual pois .contains() tem limitações
    const { data: adminAtual } = await supabase
      .from('user_profiles')
      .select('user_id, admin_empresa_ids, tipo_usuario')
      .filter('admin_empresa_ids', 'cs', JSON.stringify([empresaId]))
      .neq('user_id', userId)
      .maybeSingle();

    if (adminAtual) {
      const novasEmpresas = (adminAtual.admin_empresa_ids as string[])
        .filter((id: string) => id !== empresaId);
      /**
       * Se não sobrou nenhuma empresa como admin, rebaixa para USUARIO_PADRAO
       * — mas SÓ quem era ADMIN.
       *
       * ⚠ Esta linha rebaixava QUALQUER tipo, e em 12/11/2026 tirou o
       * SUPER_ADMIN da Paola: ela era a titular da empresa "Juan Jose &
       * Julio Cesar", a titularidade passou para o Juan Jose, o
       * `admin_empresa_ids` dela ficou vazio e o tipo virou USUARIO_PADRAO.
       * No dia seguinte ela não tinha mais Central de Liberações,
       * Categorias Financeiras nem todas as rotas — e as permissões de
       * módulo estavam intactas, o que mandava procurar no lugar errado.
       *
       * Rebaixar faz sentido para ADMIN, que é um tipo DERIVADO da
       * titularidade: sem empresa titulada, não há do que ser admin.
       * SUPER_ADMIN e MONITOR não vêm daqui, então esta função não tem o
       * que dizer sobre eles.
       *
       * ⚠ E a mudança não deixa rastro: `log_user_changes` vigia `status` e
       * os quatro arrays de escopo, mas NÃO `tipo_usuario` nem
       * `admin_empresa_ids`.
       */
      const novoTipo =
        novasEmpresas.length === 0 && adminAtual.tipo_usuario === 'ADMIN'
          ? 'USUARIO_PADRAO'
          : adminAtual.tipo_usuario;
      // Erro OLHADO (24/11/2026): o gatilho tr_00_perfil_guarda_escopo pode
      // recusar, e sem isto a titularidade nao mudava e a tela dizia que sim.
      const { error: erroAnterior } = await supabase
        .from('user_profiles')
        .update({ admin_empresa_ids: novasEmpresas, tipo_usuario: novoTipo })
        .eq('user_id', adminAtual.user_id);
      if (erroAnterior) throw erroAnterior;
    }

    // Adiciona empresa ao novo admin e promove para ADMIN
    const { data: perfil } = await supabase
      .from('user_profiles')
      .select('admin_empresa_ids, tipo_usuario')
      .eq('user_id', userId)
      .single();

    const adminEmpresas = (perfil?.admin_empresa_ids as string[]) || [];
    const novasEmpresas = adminEmpresas.includes(empresaId)
      ? adminEmpresas
      : [...adminEmpresas, empresaId];

    // ⚠ SUPER_ADMIN continua SUPER_ADMIN ao virar titular. Esta linha gravava
    // 'ADMIN' fixo, e em 01/12/2026 tirou o SUPER_ADMIN do Julio quando ele se
    // marcou titular de uma empresa -- o outro lado do caso da Paola (12/11).
    const { error: erroNovo } = await supabase
      .from('user_profiles')
      .update({
        admin_empresa_ids: novasEmpresas,
        tipo_usuario: perfil?.tipo_usuario === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
      })
      .eq('user_id', userId);
    if (erroNovo) throw erroNovo;
  },

  // ============================================
  // LIBERAÇÕES
  // ============================================

  // Listar liberações do usuário — retorna todos os registros com escopo empresa/rota
  async listarLiberacoesUsuario(userId: string): Promise<{
    id: string;
    tipo_solicitacao: string;
    empresa_id: string;
    rota_id: string | null;
    pode_liberar: boolean;
  }[]> {
    const { data, error } = await supabase.rpc('fn_listar_liberacoes_usuario', {
      p_user_id: userId,
    });

    if (error) throw error;
    return data || [];
  },

  // Salvar liberações do usuário — payload inclui escopo empresa/rota
  async salvarLiberacoesUsuario(
    userId: string,
    liberacoes: {
      tipo_solicitacao: string;
      empresa_id: string;
      rota_id: string | null;
      pode_liberar: boolean;
    }[]
  ): Promise<void> {
    const { error } = await supabase.rpc('fn_salvar_liberacoes_usuario', {
      p_user_id: userId,
      p_liberacoes: liberacoes,
    });

    if (error) throw error;
  },

  // Verificar se usuário pode liberar um tipo em um escopo específico
  async verificarPodeLiberarTipo(
    userId: string,
    tipoSolicitacao: string,
    empresaId: string,
    rotaId?: string | null
  ): Promise<boolean> {
    const { data, error } = await supabase.rpc('fn_usuario_pode_liberar', {
      p_user_id: userId,
      p_tipo_solicitacao: tipoSolicitacao,
      p_empresa_id: empresaId,
      p_rota_id: rotaId ?? null,
    });

    if (error) {
      console.error('Erro ao verificar permissão de liberação:', error);
      return false;
    }

    return data || false;
  },

};
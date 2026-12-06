import { createClient } from '@/lib/supabase/client';
import type {
  EmpresaResumo,
  RotaResumo,
  ResumoGeral,
  VendedorDisponivel,
  Socio,
  Cidade,
  CidadeComResumo,
} from '@/types/organizacao';

const supabase = createClient();

/** O que `fn_resetar_rota_previa` devolve. Espelha o jsonb da funcao. */
export interface PreviaResetRota {
  pode: boolean;
  motivo?: string;
  rota_id?: string;
  rota_nome?: string;
  empresa_id?: string | null;
  empresa_nome?: string | null;
  contagens?: Record<string, number>;
  contas?: {
    nome: string;
    tipo_conta: string;
    saldo: number;
    reconstruido: number;
    diferenca: number;
  }[];
  clientes_compartilhados?: {
    nome: string;
    documento: string | null;
    outras_rotas: string | null;
  }[];
  /**
   * Guarda NOMEADA: cliente exclusivo desta rota que tem emprestimo em OUTRA.
   * Vem com `pode: false`, porque apaga-lo falharia na FK RESTRICT e o
   * operador leria um erro cru de chave estrangeira.
   */
  emprestimos_fora?: {
    cliente: string;
    rota_do_emprestimo: string;
    status: string;
  }[];
  /** `YYYY-MM-DD` ou nulo. Data PURA — nao passar por `new Date(x)` sozinho. */
  liquidacao_aberta?: string | null;
}

export interface ResultadoResetRota {
  sucesso: boolean;
  execucao_id: string;
  rota_nome: string;
  contagens: Record<string, number>;
  saldo_antes: PreviaResetRota['contas'];
  /** Se vier 1 onde havia 2, um microsseguro caiu por cascade. Ver o SQL. */
  contas_zeradas: number;
}

export const organizacaoService = {
  // ============================================
  // RESUMO GERAL
  // ============================================

  // `rotasPermitidas` é o MESMO recorte que o seletor mestre aplica
  // (`profile.rotas_ids`), e existe porque sem ele a Organização mostrava um
  // número que o usuário não alcança em nenhuma outra tela — o Juan Salvador,
  // dono da PrimeCred, via 11 aqui e 2 no seletor, em 07/11/2026. Eram sete
  // pares usuário × empresa nessa situação.
  //
  // Vazio ou ausente = SEM restrição, que é a semântica que o sistema inteiro
  // já usa para `rotas_ids` ("vazio = todas as rotas da empresa"). Quem chama
  // passa `[]` para SUPER_ADMIN.
  // Todas as contagens vão JUNTAS (22/11/2026). Eram até sete consultas em
  // fila — três delas a MESMA lista de empresas da hierarquia — e somavam boa
  // parte dos ~9 s que a Organização levava para abrir (Julio, 12/10).
  async buscarResumoGeral(hierarquiaId?: string, empresaId?: string, rotasPermitidas?: string[]): Promise<ResumoGeral> {
    const recortar = (rotasPermitidas?.length ?? 0) > 0;

    // ========================================
    // Se tem empresaId específico (ADMIN/usuário comum), filtrar apenas por essa empresa
    // ========================================
    if (empresaId) {
      let qRotasEmpresa = supabase
        .from('rotas')
        .select('id', { count: 'exact', head: true })
        .eq('empresa_id', empresaId)
        .eq('status', 'ATIVA');
      if (recortar) qRotasEmpresa = qRotasEmpresa.in('id', rotasPermitidas!);

      const [{ count: countRotas }, { count: countClientes }, { count: countEmprestimos }] = await Promise.all([
        qRotasEmpresa,
        supabase
          .from('clientes')
          .select('id', { count: 'exact', head: true })
          .eq('empresa_id', empresaId)
          .eq('status', 'ATIVO'),
        supabase
          .from('emprestimos')
          .select('id', { count: 'exact', head: true })
          .eq('empresa_id', empresaId)
          .eq('status', 'ATIVO'),
      ]);

      return {
        total_empresas: 1,
        total_rotas_ativas: countRotas || 0,
        total_clientes: countClientes || 0,
        total_emprestimos_ativos: countEmprestimos || 0,
      };
    }

    // ========================================
    // Comportamento original (SUPER_ADMIN sem empresaId)
    // ========================================

    // A lista de empresas da hierarquia, UMA vez (antes, três).
    let idsEmpresasHierarquia: string[] | null = null;
    if (hierarquiaId) {
      const { data: empresasIds } = await supabase
        .from('empresas')
        .select('id')
        .eq('hierarquia_id', hierarquiaId);
      if (empresasIds && empresasIds.length > 0) idsEmpresasHierarquia = empresasIds.map((e: any) => e.id);
    }

    let queryEmpresas = supabase
      .from('empresas')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ATIVA');
    if (hierarquiaId) queryEmpresas = queryEmpresas.eq('hierarquia_id', hierarquiaId);

    let queryRotas = supabase
      .from('rotas')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ATIVA');
    if (recortar) queryRotas = queryRotas.in('id', rotasPermitidas!);
    if (idsEmpresasHierarquia) queryRotas = queryRotas.in('empresa_id', idsEmpresasHierarquia);

    let queryClientes = supabase
      .from('clientes')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ATIVO');
    if (idsEmpresasHierarquia) queryClientes = queryClientes.in('empresa_id', idsEmpresasHierarquia);

    let queryEmprestimos = supabase
      .from('emprestimos')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ATIVO');
    if (idsEmpresasHierarquia) queryEmprestimos = queryEmprestimos.in('empresa_id', idsEmpresasHierarquia);

    const [
      { count: countEmpresas },
      { count: countRotas },
      { count: countClientes },
      { count: countEmprestimos },
    ] = await Promise.all([queryEmpresas, queryRotas, queryClientes, queryEmprestimos]);

    return {
      total_empresas: countEmpresas || 0,
      total_rotas_ativas: countRotas || 0,
      total_clientes: countClientes || 0,
      total_emprestimos_ativos: countEmprestimos || 0,
    };
  },

  // ============================================
  // EMPRESAS
  // ============================================

  // `rotasPermitidas`: mesmo recorte de `buscarResumoGeral`. Vazio = todas.
  // `total_clientes` sai da soma de `quantidade_clientes` das rotas, então ele
  // acompanha o recorte sozinho — sem isso, a empresa mostraria os clientes
  // de rotas que o usuário não vê.
  //
  // `empresasPermitidas`: `null` = sem restrição (SUPER_ADMIN); lista = só
  // essas, e lista VAZIA = nenhuma. Antes não havia esse recorte, e quem não é
  // SUPER_ADMIN via todas as empresas do estado (as 24 de São Paulo), só com
  // as rotas zeradas (Julio, 24/11/2026). Aqui o vazio NÃO quer dizer "todas"
  // — esse atalho é de `rotasPermitidas`, e numa lista de empresas ele
  // abriria o sistema inteiro para um perfil sem empresa.
  async listarEmpresasPorHierarquia(
    hierarquiaId: string,
    rotasPermitidas?: string[],
    empresasPermitidas: string[] | null = null,
  ): Promise<EmpresaResumo[]> {
    const recortar = (rotasPermitidas?.length ?? 0) > 0;
    if (empresasPermitidas && empresasPermitidas.length === 0) return [];
    // Buscar empresas com cidade
    let qEmpresas = supabase
      .from('empresas')
      .select(`
        id, nome, cnpj, telefone, email, endereco, cidade_id,
        cidades ( nome )
      `)
      .eq('hierarquia_id', hierarquiaId)
      .eq('status', 'ATIVA');
    if (empresasPermitidas) qEmpresas = qEmpresas.in('id', empresasPermitidas);
    const { data: empresas, error } = await qEmpresas.order('nome');

    if (error) {
      console.error('Erro ao listar empresas:', error);
      throw error;
    }

    if (!empresas || empresas.length === 0) {
      return [];
    }

    // Para cada empresa, buscar contagens
    const empresasComResumo: EmpresaResumo[] = await Promise.all(
      empresas.map(async (empresa: any) => {
        // Buscar rotas da empresa com quantidade_clientes
        let qRotas = supabase
          .from('rotas')
          .select('id, quantidade_clientes')
          .eq('empresa_id', empresa.id)
          .eq('status', 'ATIVA');
        if (recortar) qRotas = qRotas.in('id', rotasPermitidas!);
        const { data: rotasEmpresa } = await qRotas;

        const totalRotas = rotasEmpresa?.length || 0;
        
        // Somar quantidade_clientes de todas as rotas
        const totalClientes = rotasEmpresa?.reduce((acc, rota) => acc + (rota.quantidade_clientes || 0), 0) || 0;

        // Contar empréstimos da empresa
        const { count: totalEmprestimos } = await supabase
          .from('emprestimos')
          .select('id', { count: 'exact', head: true })
          .eq('empresa_id', empresa.id)
          .eq('status', 'ATIVO');

        return {
          id: empresa.id,
          nome: empresa.nome,
          cnpj: empresa.cnpj,
          telefone: empresa.telefone,
          email: empresa.email,
          endereco: empresa.endereco,
          cidade_id: empresa.cidade_id,
          cidade_nome: empresa.cidades?.nome,
          total_rotas: totalRotas,
          total_clientes: totalClientes,
          total_emprestimos: totalEmprestimos || 0,
        };
      })
    );

    return empresasComResumo;
  },

  async buscarEmpresa(empresaId: string): Promise<EmpresaResumo | null> {
    // As três leituras vão JUNTAS (22/11/2026); antes, em fila.
    const [{ data, error }, { data: rotasEmpresa }, { count: totalEmprestimos }] = await Promise.all([
      supabase
        .from('empresas')
        .select(`
          id, nome, cnpj, telefone, email, endereco, cidade_id,
          cidades ( nome )
        `)
        .eq('id', empresaId)
        .single(),
      // Rotas da empresa com quantidade_clientes
      supabase
        .from('rotas')
        .select('id, quantidade_clientes')
        .eq('empresa_id', empresaId)
        .eq('status', 'ATIVA'),
      supabase
        .from('emprestimos')
        .select('id', { count: 'exact', head: true })
        .eq('empresa_id', empresaId)
        .eq('status', 'ATIVO'),
    ]);

    if (error) {
      console.error('Erro ao buscar empresa:', error);
      return null;
    }

    const totalRotas = rotasEmpresa?.length || 0;
    
    // Somar quantidade_clientes de todas as rotas
    const totalClientes = rotasEmpresa?.reduce((acc: number, rota: any) => acc + (rota.quantidade_clientes || 0), 0) || 0;

    const empresaData: any = data;

    return {
      id: empresaData.id,
      nome: empresaData.nome,
      cnpj: empresaData.cnpj,
      telefone: empresaData.telefone,
      email: empresaData.email,
      endereco: empresaData.endereco,
      cidade_id: empresaData.cidade_id,
      cidade_nome: empresaData.cidades?.nome,
      total_rotas: totalRotas,
      total_clientes: totalClientes,
      total_emprestimos: totalEmprestimos || 0,
    };
  },

  async criarEmpresa(dados: {
    nome: string;
    hierarquia_id: string;
    cidade_id: string;
    cnpj?: string;
    telefone?: string;
    email?: string;
    endereco?: string;
  }): Promise<EmpresaResumo> {
    const { data, error } = await supabase
      .from('empresas')
      .insert({
        ...dados,
        status: 'ATIVA',
      })
      .select()
      .single();

    if (error) {
      console.error('Erro ao criar empresa:', error);
      if (error.code === '23505') {
        throw new Error('Já existe uma empresa com este nome nesta cidade');
      }
      throw error;
    }

    return {
      id: data.id,
      nome: data.nome,
      cnpj: data.cnpj,
      telefone: data.telefone,
      email: data.email,
      endereco: data.endereco,
      cidade_id: data.cidade_id,
      total_rotas: 0,
      total_clientes: 0,
      total_emprestimos: 0,
    };
  },

  async atualizarEmpresa(empresaId: string, dados: {
    nome?: string;
    cnpj?: string;
    telefone?: string;
    email?: string;
    endereco?: string;
    hierarquia_id?: string;
    cidade_id?: string;
  }): Promise<void> {
    const { error } = await supabase
      .from('empresas')
      .update(dados)
      .eq('id', empresaId);

    if (error) {
      console.error('Erro ao atualizar empresa:', error);
      throw error;
    }
  },

  // ============================================
  // HIERARQUIAS
  // ============================================

  async listarHierarquias(): Promise<{ id: string; pais: string; estado: string; timezone?: string }[]> {
    // timezone (06/12/2026): o CPF/CNPJ da empresa e do sócio só é conferido
    // no Brasil, e o Brasil sai do fuso (utils/documento.ts).
    const { data, error } = await supabase
      .from('hierarquias')
      .select('id, pais, estado, timezone')
      .order('pais')
      .order('estado');

    if (error) {
      console.error('Erro ao listar hierarquias:', error);
      return [];
    }

    return data || [];
  },

  async buscarHierarquiaEmpresa(empresaId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('empresas')
      .select('hierarquia_id')
      .eq('id', empresaId)
      .single();

    if (error) {
      console.error('Erro ao buscar hierarquia da empresa:', error);
      return null;
    }

    return data?.hierarquia_id || null;
  },

  // ============================================
  // CIDADES
  // ============================================

  /**
   * Lista cidades de uma hierarquia específica (sem contagens).
   * Uso típico: popular select em cascata na tela de empresa.
   */
  async listarCidadesPorHierarquia(hierarquiaId: string): Promise<Cidade[]> {
    const { data, error } = await supabase
      .from('cidades')
      .select('id, hierarquia_id, nome, created_at, updated_at')
      .eq('hierarquia_id', hierarquiaId)
      .order('nome');

    if (error) {
      console.error('Erro ao listar cidades por hierarquia:', error);
      return [];
    }

    return data || [];
  },

  /**
   * Lista todas as cidades com país/estado e contagem de empresas.
   * Uso típico: tela de gestão de cidades.
   */
  async listarTodasCidades(): Promise<CidadeComResumo[]> {
    // 1. Buscar cidades com hierarquia
    const { data: cidades, error } = await supabase
      .from('cidades')
      .select(`
        id,
        hierarquia_id,
        nome,
        created_at,
        updated_at,
        hierarquias!inner (
          pais,
          estado
        )
      `)
      .order('nome');

    if (error) {
      console.error('Erro ao listar cidades:', error);
      return [];
    }

    if (!cidades || cidades.length === 0) {
      return [];
    }

    // 2. Buscar contagens de empresas em uma única query
    const cidadeIds = cidades.map((c: any) => c.id);

    const { data: empresas, error: errEmpresas } = await supabase
      .from('empresas')
      .select('cidade_id')
      .in('cidade_id', cidadeIds);

    if (errEmpresas) {
      console.error('Erro ao contar empresas por cidade:', errEmpresas);
    }

    const contagemPorCidade = new Map<string, number>();
    (empresas || []).forEach((e: any) => {
      contagemPorCidade.set(e.cidade_id, (contagemPorCidade.get(e.cidade_id) || 0) + 1);
    });

    // 3. Montar resultado
    return cidades.map((c: any) => ({
      id: c.id,
      hierarquia_id: c.hierarquia_id,
      nome: c.nome,
      created_at: c.created_at,
      updated_at: c.updated_at,
      pais: c.hierarquias.pais,
      estado: c.hierarquias.estado,
      total_empresas: contagemPorCidade.get(c.id) || 0,
    }));
  },

  /**
   * Cria uma nova cidade.
   * UNIQUE(hierarquia_id, nome) é validado no banco.
   */
  async criarCidade(dados: {
    hierarquia_id: string;
    nome: string;
  }): Promise<Cidade> {
    const nome = dados.nome.trim();
    if (!nome) {
      throw new Error('Nome da cidade é obrigatório');
    }

    const { data, error } = await supabase
      .from('cidades')
      .insert({
        hierarquia_id: dados.hierarquia_id,
        nome,
      })
      .select('id, hierarquia_id, nome, created_at, updated_at')
      .single();

    if (error) {
      console.error('Erro ao criar cidade:', error);
      if (error.code === '23505') {
        throw new Error('Já existe uma cidade com este nome neste estado');
      }
      throw error;
    }

    return data;
  },

  /**
   * Atualiza o nome de uma cidade.
   * Hierarquia não é alterável.
   */
  async atualizarCidade(cidadeId: string, dados: { nome: string }): Promise<void> {
    const nome = dados.nome.trim();
    if (!nome) {
      throw new Error('Nome da cidade é obrigatório');
    }

    const { error } = await supabase
      .from('cidades')
      .update({
        nome,
        updated_at: new Date().toISOString(),
      })
      .eq('id', cidadeId);

    if (error) {
      console.error('Erro ao atualizar cidade:', error);
      if (error.code === '23505') {
        throw new Error('Já existe uma cidade com este nome neste estado');
      }
      throw error;
    }
  },

  /**
   * Deleta uma cidade. Só permite se não houver empresas vinculadas.
   */
  async deletarCidade(cidadeId: string): Promise<void> {
    // 1. Validar: cidade não pode ter empresas
    const { count, error: errCount } = await supabase
      .from('empresas')
      .select('id', { count: 'exact', head: true })
      .eq('cidade_id', cidadeId);

    if (errCount) {
      console.error('Erro ao validar empresas da cidade:', errCount);
      throw errCount;
    }

    if ((count || 0) > 0) {
      throw new Error(
        `Não é possível excluir esta cidade: existem ${count} empresa(s) vinculada(s)`
      );
    }

    // 2. Deletar
    const { error } = await supabase
      .from('cidades')
      .delete()
      .eq('id', cidadeId);

    if (error) {
      console.error('Erro ao deletar cidade:', error);
      throw error;
    }
  },

  // ============================================
  // ROTAS
  // ============================================

  // `rotasPermitidas`: mesmo recorte de `buscarResumoGeral`. Vazio = todas.
  // Ela LISTA os cartões, e sem o recorte a tela desenhava rotas que o
  // usuário não consegue selecionar no seletor mestre — pior que o número
  // errado, porque ele clica e não vai a lugar nenhum.
  async listarRotasPorEmpresa(empresaId: string, rotasPermitidas?: string[]): Promise<RotaResumo[]> {
    const recortar = (rotasPermitidas?.length ?? 0) > 0;

    // Buscar rotas com vendedor e quantidade_clientes
    let qRotas = supabase
      .from('rotas')
      .select(`
        id,
        nome,
        descricao,
        status,
        vendedor_id,
        quantidade_clientes,
        trabalha_domingo,
        trabalha_credito,
        parcelas_por_visita,
        veiculo_tipo,
        veiculo_cor,
        veiculo_placa,
        veiculo_modelo,
        vendedores (
          id,
          nome
        )
      `)
      .eq('empresa_id', empresaId)
      .order('nome');

    if (recortar) qRotas = qRotas.in('id', rotasPermitidas!);

    const { data: rotas, error } = await qRotas;

    if (error) {
      console.error('Erro ao listar rotas:', error);
      throw error;
    }

    if (!rotas || rotas.length === 0) {
      return [];
    }

    // Para cada rota, buscar contagem de empréstimos
    const rotasComResumo: RotaResumo[] = await Promise.all(
      rotas.map(async (rota: any) => {
        // Contar empréstimos na rota
        const { count: totalEmprestimos } = await supabase
          .from('emprestimos')
          .select('id', { count: 'exact', head: true })
          .eq('rota_id', rota.id)
          .eq('status', 'ATIVO');

        return {
          id: rota.id,
          nome: rota.nome,
          descricao: rota.descricao,
          status: rota.status,
          vendedor_id: rota.vendedor_id,
          vendedor_nome: rota.vendedores?.nome || undefined,
          total_clientes: rota.quantidade_clientes || 0,
          total_emprestimos: totalEmprestimos || 0,
          trabalha_domingo: rota.trabalha_domingo ?? false,
          trabalha_credito: rota.trabalha_credito ?? false,
          parcelas_por_visita: rota.parcelas_por_visita ?? false,
          veiculo_tipo: rota.veiculo_tipo ?? null,
          veiculo_cor: rota.veiculo_cor ?? null,
          veiculo_placa: rota.veiculo_placa ?? null,
          veiculo_modelo: rota.veiculo_modelo ?? null,
        };
      })
    );

    return rotasComResumo;
  },

  // Buscar vendedores disponíveis (mesma empresa, sem rota atribuída)
  async buscarVendedoresDisponiveis(empresaId: string): Promise<VendedorDisponivel[]> {
    // Buscar IDs de vendedores que já têm rotas
    const { data: rotasComVendedor } = await supabase
      .from('rotas')
      .select('vendedor_id')
      .eq('empresa_id', empresaId)
      .not('vendedor_id', 'is', null);

    const vendedoresComRota = rotasComVendedor?.map(r => r.vendedor_id).filter(Boolean) || [];

    // Buscar vendedores da empresa que não têm rota
    let query = supabase
      .from('vendedores')
      .select('id, nome, codigo_vendedor')
      .eq('empresa_id', empresaId)
      .eq('status', 'ATIVO')
      .order('nome');

    if (vendedoresComRota.length > 0) {
      query = query.not('id', 'in', `(${vendedoresComRota.join(',')})`);
    }

    const { data, error } = await query;

    if (error) {
      console.error('Erro ao buscar vendedores disponíveis:', error);
      return [];
    }

    return data || [];
  },

  async criarRota(empresaId: string, dados: {
    nome: string;
    descricao?: string;
    vendedor_id?: string;
    trabalha_domingo?: boolean;
    trabalha_credito?: boolean;
    parcelas_por_visita?: boolean;
    veiculo_tipo?: 'CARRO' | 'MOTO' | null;
    veiculo_cor?: string | null;
    veiculo_placa?: string | null;
    veiculo_modelo?: string | null;
  }): Promise<RotaResumo> {
    const { data, error } = await supabase
      .from('rotas')
      .insert({
        nome: dados.nome,
        descricao: dados.descricao,
        vendedor_id: dados.vendedor_id,
        trabalha_domingo: dados.trabalha_domingo ?? false,
        trabalha_credito: dados.trabalha_credito ?? false,
        // Rota nova nasce com a visão por visita (Mauricio, 04/12/2026).
        parcelas_por_visita: dados.parcelas_por_visita ?? true,
        veiculo_tipo: dados.veiculo_tipo ?? null,
        veiculo_cor: dados.veiculo_cor ?? null,
        veiculo_placa: dados.veiculo_placa ?? null,
        veiculo_modelo: dados.veiculo_modelo ?? null,
        empresa_id: empresaId,
        status: 'ATIVA',
      })
      .select()
      .single();

    if (error) {
      console.error('Erro ao criar rota:', error);
      throw error;
    }

    return {
      id: data.id,
      nome: data.nome,
      descricao: data.descricao,
      status: data.status,
      vendedor_id: data.vendedor_id,
      vendedor_nome: undefined,
      total_clientes: 0,
      total_emprestimos: 0,
      trabalha_domingo: data.trabalha_domingo ?? false,
      trabalha_credito: data.trabalha_credito ?? false,
      parcelas_por_visita: data.parcelas_por_visita ?? false,
      veiculo_tipo: data.veiculo_tipo ?? null,
      veiculo_cor: data.veiculo_cor ?? null,
      veiculo_placa: data.veiculo_placa ?? null,
      veiculo_modelo: data.veiculo_modelo ?? null,
    };
  },

  async atualizarRota(rotaId: string, dados: {
    nome?: string;
    descricao?: string;
    vendedor_id?: string | null;
    status?: string;
    trabalha_domingo?: boolean;
    trabalha_credito?: boolean;
    parcelas_por_visita?: boolean;
    veiculo_tipo?: 'CARRO' | 'MOTO' | null;
    veiculo_cor?: string | null;
    veiculo_placa?: string | null;
    veiculo_modelo?: string | null;
  }): Promise<void> {
    const { error } = await supabase
      .from('rotas')
      .update(dados)
      .eq('id', rotaId);

    if (error) {
      console.error('Erro ao atualizar rota:', error);
      throw error;
    }
  },

  // ============================================
  // SÓCIOS
  // ============================================

  async listarSocios(empresaId: string): Promise<Socio[]> {
    const { data, error } = await supabase
      .from('socios')
      .select('*')
      .eq('empresa_id', empresaId)
      .eq('status', 'ATIVO')
      .order('nome');

    if (error) {
      console.error('Erro ao listar sócios:', error);
      return [];
    }

    return data || [];
  },

  async salvarSocio(socio: Socio): Promise<Socio> {
    if (socio.id) {
      // Atualizar
      const { data, error } = await supabase
        .from('socios')
        .update({
          nome: socio.nome,
          documento: socio.documento,
          telefone: socio.telefone,
          email: socio.email,
          endereco: socio.endereco,
          percentual_participacao: socio.percentual_participacao,
          user_id: socio.user_id,
        })
        .eq('id', socio.id)
        .select()
        .single();

      if (error) throw error;
      return data;
    } else {
      // Criar
      const { data, error } = await supabase
        .from('socios')
        .insert({
          empresa_id: socio.empresa_id,
          nome: socio.nome,
          documento: socio.documento,
          telefone: socio.telefone,
          email: socio.email,
          endereco: socio.endereco,
          percentual_participacao: socio.percentual_participacao,
          user_id: socio.user_id,
          status: 'ATIVO',
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    }
  },

  async removerSocio(socioId: string): Promise<void> {
    const { error } = await supabase
      .from('socios')
      .update({ status: 'INATIVO' })
      .eq('id', socioId);

    if (error) throw error;
  },

  // Buscar usuários da empresa para selecionar como sócio
  async buscarUsuariosEmpresa(empresaId: string): Promise<{ id: string; nome: string; email: string }[]> {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('user_id, nome')
      .contains('empresas_ids', [empresaId])
      .eq('status', 'APROVADO')
      .order('nome');

    if (error) {
      console.error('Erro ao buscar usuários da empresa:', error);
      return [];
    }

    return (data || []).map(u => ({
      id: u.user_id,
      nome: u.nome,
      email: '',
    }));
  },

  // ============================================
  // DESLOCAMENTO DE PARCELAS
  // ============================================

  /**
   * Move parcelas de uma rota específica com vencimento no domingo para segunda-feira (+1 dia).
   * Afeta apenas parcelas com status PENDENTE, VENCIDO ou PARCIAL com vencimento >= hoje.
   */
  async deslocarParcelasDomingoPorRota(rotaId: string): Promise<{ sucesso: boolean; mensagem: string }> {
    const { data, error } = await supabase
      .rpc('fn_deslocar_parcelas_domingo_por_rota', {
        p_rota_id: rotaId,
      });

    if (error) {
      console.error('Erro ao deslocar parcelas de domingo:', error);
      return {
        sucesso: false,
        mensagem: error.message,
      };
    }

    return {
      sucesso: true,
      mensagem: data || 'Parcelas deslocadas com sucesso',
    };
  },

  /**
   * Busca o valor atual de trabalha_domingo de uma rota
   */
  async buscarTrabalhaDomingoRota(rotaId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('rotas')
      .select('trabalha_domingo')
      .eq('id', rotaId)
      .single();

    if (error) {
      console.error('Erro ao buscar trabalha_domingo:', error);
      return false;
    }

    return data?.trabalha_domingo ?? false;
  },

  // ============================================
  // CLIENTES DA ROTA (ORDENAÇÃO)
  // ============================================

  /**
   * Lista clientes de uma rota com ordem de visita
   * Se não houver ordens salvas na tabela ordem_rota_cliente, cria automaticamente
   */
  async listarClientesRota(rotaId: string): Promise<{
    id: string;
    cliente_id: string;
    nome: string;
    endereco: string;
    ordem: number;
  }[]> {
    // 1. Buscar clientes que têm empréstimos ativos na rota
    const { data: emprestimos, error: errEmprestimos } = await supabase
      .from('emprestimos')
      .select(`
        cliente_id,
        clientes (
          id,
          nome,
          endereco
        )
      `)
      .eq('rota_id', rotaId)
      .eq('status', 'ATIVO');

    if (errEmprestimos) {
      console.error('Erro ao buscar empréstimos da rota:', errEmprestimos);
      throw errEmprestimos;
    }

    // 2. Extrair clientes únicos
    const clientesUnicos = new Map<string, { id: string; nome: string; endereco: string }>();
    emprestimos?.forEach((emp: any) => {
      if (emp.clientes && !clientesUnicos.has(emp.cliente_id)) {
        clientesUnicos.set(emp.cliente_id, {
          id: emp.cliente_id,
          nome: emp.clientes.nome || '',
          endereco: emp.clientes.endereco || '',
        });
      }
    });

    // 3. Buscar ordens existentes na tabela ordem_rota_cliente
    const { data: ordens, error: errOrdens } = await supabase
      .from('ordem_rota_cliente')
      .select('id, cliente_id, ordem')
      .eq('rota_id', rotaId);

    if (errOrdens) {
      console.error('Erro ao buscar ordens:', errOrdens);
    }

    const ordensMap = new Map<string, { id: string; ordem: number }>();
    ordens?.forEach((o) => {
      ordensMap.set(o.cliente_id, { id: o.id, ordem: o.ordem });
    });

    // 4. Identificar clientes sem ordem salva
    const clientesSemOrdem: string[] = [];
    clientesUnicos.forEach((_, clienteId) => {
      if (!ordensMap.has(clienteId)) {
        clientesSemOrdem.push(clienteId);
      }
    });

    // 5. Se há clientes sem ordem, criar registros AUTOMATICAMENTE
    if (clientesSemOrdem.length > 0) {
      // Descobrir a maior ordem existente
      let maiorOrdem = 0;
      ordensMap.forEach((o) => {
        if (o.ordem > maiorOrdem) maiorOrdem = o.ordem;
      });

      // Criar registros para os novos clientes (no final da lista)
      const novosRegistros = clientesSemOrdem.map((clienteId, index) => ({
        rota_id: rotaId,
        cliente_id: clienteId,
        ordem: maiorOrdem + index + 1,
      }));

      const { data: novosInseridos, error: errInsert } = await supabase
        .from('ordem_rota_cliente')
        .insert(novosRegistros)
        .select('id, cliente_id, ordem');

      if (errInsert) {
        console.error('Erro ao criar ordens iniciais:', errInsert);
        // Não falha, continua com ordens visuais
      } else {
        // Atualizar o mapa com os novos registros criados
        novosInseridos?.forEach((o) => {
          ordensMap.set(o.cliente_id, { id: o.id, ordem: o.ordem });
        });
        console.log(`Criados ${novosInseridos?.length || 0} registros de ordem para novos clientes`);
      }
    }

    // 6. Montar lista final
    const resultado: {
      id: string;
      cliente_id: string;
      nome: string;
      endereco: string;
      ordem: number;
    }[] = [];

    clientesUnicos.forEach((cliente, clienteId) => {
      const ordemInfo = ordensMap.get(clienteId);
      resultado.push({
        id: ordemInfo?.id || '',
        cliente_id: clienteId,
        nome: cliente.nome,
        endereco: cliente.endereco,
        ordem: ordemInfo?.ordem || 999,
      });
    });

    // 7. Ordenar por ordem
    resultado.sort((a, b) => a.ordem - b.ordem);

    // 8. Reatribuir ordens sequenciais (para garantir 1, 2, 3... sem gaps)
    resultado.forEach((cliente, index) => {
      cliente.ordem = index + 1;
    });

    return resultado;
  },

  /**
   * Salva a ordem dos clientes de uma rota
   * Usa UPSERT para inserir ou atualizar TODOS os clientes
   */
  async salvarOrdemClientesRota(
    rotaId: string,
    clientes: { cliente_id: string; ordem: number }[]
  ): Promise<void> {
    const registros = clientes.map((c) => ({
      rota_id: rotaId,
      cliente_id: c.cliente_id,
      ordem: c.ordem,
    }));

    const { error } = await supabase
      .from('ordem_rota_cliente')
      .upsert(registros, {
        onConflict: 'rota_id,cliente_id',
      });

    if (error) {
      console.error('Erro ao salvar ordem:', error);
      throw error;
    }
  },

  // ============================================
  // FERIADOS DA ROTA
  // ============================================

  /**
   * Lista feriados de uma rota
   */
  async listarFeriadosRota(rotaId: string, ano?: number): Promise<{
    id: string;
    data: string;
    descricao: string;
    dia_semana: string;
    created_at: string;
  }[]> {
    const { data, error } = await supabase
      .rpc('fn_listar_feriados_rota', {
        p_rota_id: rotaId,
        p_ano: ano || null,
      });

    if (error) {
      console.error('Erro ao listar feriados:', error);
      throw error;
    }

    return data || [];
  },

  /**
   * Preview antes de criar feriado
   */
  async verificarFeriadoPreview(rotaId: string, data: string): Promise<{
    emprestimos_afetados: number;
    parcelas_afetadas: number;
    mensagem: string;
  }> {
    const { data: result, error } = await supabase
      .rpc('fn_verificar_feriado_preview', {
        p_rota_id: rotaId,
        p_data: data,
      });

    if (error) {
      console.error('Erro no preview:', error);
      throw error;
    }

    return result?.[0] || {
      emprestimos_afetados: 0,
      parcelas_afetadas: 0,
      mensagem: 'Erro ao verificar',
    };
  },

  /**
   * Adiciona um feriado à rota
   * O trigger no banco desloca as parcelas automaticamente
   */
  async adicionarFeriado(rotaId: string, data: string, descricao: string): Promise<void> {
    const { error } = await supabase
      .from('feriados_rota')
      .insert({
        rota_id: rotaId,
        data: data,
        descricao: descricao,
      });

    if (error) {
      console.error('Erro ao adicionar feriado:', error);
      throw error;
    }
  },

  // ============================================
  // RESET DA ROTA
  // ============================================

  /**
   * Quem pode resetar. A resposta vem do BANCO, nao de `tipo_usuario` lido na
   * tela — e e isso que faz a liberacao futura para donos de empresa ser UMA
   * linha dentro de `fn_pode_resetar_rota`, sem tocar neste arquivo nem na
   * pagina. Mauricio em 09/11/2026: *"hoje somente deve estar visivel o botao
   * de reset para super admins, porem no futuro sera liberado para os donos
   * das empresas"*.
   *
   * O erro a nao repetir e o da importacao SmartPay, onde o item de menu ficou
   * travado num `user_id` e o proprio CLAUDE.md o chama de cosmetico.
   */
  async podeResetarRota(rotaId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('fn_pode_resetar_rota', {
      p_rota_id: rotaId,
    });

    if (error) {
      // Nao poder nao e erro de tela: o botao simplesmente nao aparece.
      console.error('Erro ao verificar permissao de reset:', error);
      return false;
    }

    return data === true;
  },

  /**
   * A previa. SO LE, e e a MESMA funcao que o reset chama para contar — o que
   * a tela mostra e o que vai rodar nao podem ser duas contas mantidas iguais
   * a mao.
   */
  async previaResetRota(rotaId: string): Promise<PreviaResetRota> {
    const { data, error } = await supabase.rpc('fn_resetar_rota_previa', {
      p_rota_id: rotaId,
    });

    if (error) {
      console.error('Erro ao carregar previa do reset:', error);
      throw error;
    }

    return data as PreviaResetRota;
  },

  /**
   * ⚠ DESTRUTIVO. Apaga clientes, emprestimos, parcelas, pagamentos,
   * liquidacoes, lancamentos e as pendencias da rota, e zera as duas contas
   * (ROTA e MICROSEGURO). A rota, o vendedor, as contas e o microsseguro
   * CONTINUAM — a reimportacao precisa deles para abrir o dia.
   *
   * Tudo que sai vai para `backup.reset_rota_linha` em jsonb, na MESMA
   * transacao, e a execucao fica registrada em `reset_rota_execucao`.
   *
   * `confirmacao` tem de ser o nome exato da rota, e quem confere isso e a
   * FUNCAO, nao este arquivo: chamada direta pela RPC nao escapa.
   */
  async resetarRota(rotaId: string, confirmacao: string): Promise<ResultadoResetRota> {
    const { data, error } = await supabase.rpc('fn_resetar_rota', {
      p_rota_id: rotaId,
      p_confirmacao: confirmacao,
    });

    if (error) {
      console.error('Erro ao resetar rota:', error);
      // A mensagem da funcao e a que o operador precisa ler (nome errado,
      // sem permissao, rota inexistente). Repassada, nao trocada por texto
      // generico.
      throw new Error(error.message || 'Falha ao resetar a rota');
    }

    return data as ResultadoResetRota;
  },

  /**
   * Remove um feriado da rota
   * NOTA: As parcelas NÃO são revertidas automaticamente
   */
  async removerFeriado(feriadoId: string): Promise<void> {
    const { error } = await supabase
      .from('feriados_rota')
      .delete()
      .eq('id', feriadoId);

    if (error) {
      console.error('Erro ao remover feriado:', error);
      throw error;
    }
  },
};
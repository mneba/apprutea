'use client';

import { limitarCasas } from '@/utils/moeda';
import { AvisoDiaOperacional } from '@/components/layout/AvisoDiaOperacional';
import { hojeNoFuso, somarDias, formatarDataPura, formatarDataHora } from '@/utils/dateFormat';
import { moeda } from '@/utils/moeda';
import { useState, useEffect, useRef } from 'react';
import { 
  X, 
  User, 
  Loader2, 
  CreditCard,
  MapPin,
  DollarSign,
  Calendar,
  Camera,
  Trash2,
  Building2,
  Phone,
  Mail,
  FileText,
  Hash,
  Percent,
  Check,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { clientesService } from '@/services/clientes';
import { useUser } from '@/contexts/UserContext';
import { erroDocumento as erroDocumentoPais, paisDoFuso } from '@/utils/documento';
import { createClient } from '@/lib/supabase/client';
import type { 
  Cliente,
  ClienteComTotais, 
  Segmento, 
  RotaSimples, 
  FrequenciaPagamento,
} from '@/types/clientes';

// =====================================================
// CONSTANTES
// =====================================================

/**
 * E-mail é opcional, mas quando preenchido tem de ter a forma nome@dominio.tld
 * (relato do Julio, 12/10/2026: aceitava "abc"). A mesma regra vive em
 * ModalNovaVenda e ModalDetalhesCliente — mudou num, muda no outro.
 */
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const emailInvalido = (v: string) => v.trim() !== '' && !EMAIL_OK.test(v.trim());

const DDIS = [
  { codigo: '+55', pais: 'Brasil', bandeira: '🇧🇷' },
  { codigo: '+54', pais: 'Argentina', bandeira: '🇦🇷' },
  { codigo: '+56', pais: 'Chile', bandeira: '🇨🇱' },
  { codigo: '+57', pais: 'Colômbia', bandeira: '🇨🇴' },
  { codigo: '+51', pais: 'Peru', bandeira: '🇵🇪' },
  { codigo: '+598', pais: 'Uruguai', bandeira: '🇺🇾' },
  { codigo: '+595', pais: 'Paraguai', bandeira: '🇵🇾' },
  { codigo: '+591', pais: 'Bolívia', bandeira: '🇧🇴' },
  { codigo: '+593', pais: 'Equador', bandeira: '🇪🇨' },
  { codigo: '+58', pais: 'Venezuela', bandeira: '🇻🇪' },
  { codigo: '+52', pais: 'México', bandeira: '🇲🇽' },
  { codigo: '+507', pais: 'Panamá', bandeira: '🇵🇦' },
  { codigo: '+506', pais: 'Costa Rica', bandeira: '🇨🇷' },
];

const FREQUENCIAS: { value: FrequenciaPagamento; label: string; descricao: string }[] = [
  { value: 'DIARIO', label: 'Diário', descricao: 'Parcelas todos os dias úteis' },
  { value: 'SEMANAL', label: 'Semanal', descricao: 'Uma parcela por semana' },
  { value: 'QUINZENAL', label: 'Quinzenal', descricao: 'Parcelas a cada 15 dias' },
  { value: 'MENSAL', label: 'Mensal', descricao: 'Uma parcela por mês' },
  { value: 'FLEXIVEL', label: 'Flexível', descricao: 'Datas personalizadas' },
];

const DIAS_SEMANA = [
  { value: 0, label: 'Domingo', abrev: 'Dom' },
  { value: 1, label: 'Segunda', abrev: 'Seg' },
  { value: 2, label: 'Terça', abrev: 'Ter' },
  { value: 3, label: 'Quarta', abrev: 'Qua' },
  { value: 4, label: 'Quinta', abrev: 'Qui' },
  { value: 5, label: 'Sexta', abrev: 'Sex' },
  { value: 6, label: 'Sábado', abrev: 'Sáb' },
];

// =====================================================
// TIPOS
// =====================================================

type TabType = 'cliente' | 'emprestimo' | 'resumo';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  cliente?: Cliente | ClienteComTotais | null;
  segmentos: Segmento[];
  rotas: RotaSimples[];
  empresaId: string;
  userId: string;
  rotaIdContexto?: string | null;
  onSucesso: () => void;
}

// =====================================================
// COMPONENTE PRINCIPAL
// =====================================================

export function ModalNovaVenda({ 
  isOpen, 
  onClose, 
  cliente, 
  segmentos, 
  rotas, 
  empresaId, 
  userId,
  rotaIdContexto,
  onSucesso 
}: Props) {
  // O DDI sugerido vem do PAÍS da localização escolhida no menu — a
    // mesma hierarquia que já define empresa e rota. Antes era `+55` fixo,
    // e foi assim que as rotas colombianas ficaram com 100% dos telefones
    // com DDI brasileiro.
    //
    // Sugestão, não trava: o seletor continua inteiro, e "— sem país"
    // continua lá. Sem localização ou país desconhecido, abre vazio.
    const { localizacao } = useUser();
    const ddiSugerido = DDIS.find(d => d.pais === localizacao?.hierarquia?.pais)?.codigo || '';
  
    const isNovoCliente = !cliente;
    // CPF/CNPJ no Brasil (06/12/2026), pelo fuso da empresa selecionada. O
    // banco confere de novo (fn_nova_venda_completa). Ver utils/documento.ts.
    const paisEmpresa = paisDoFuso((localizacao?.empresa as any)?.timezone);  // + Colômbia (19/12/2026)
    const [documentoTocado, setDocumentoTocado] = useState(false);

  // CLIENTE SUSPENSO não abre o formulário (Julio, 14/10/2026): antes a tela
  // deixava preencher tudo e só o Confirmar devolvia "Cliente suspenso
  // (status: SUSPENSO)", a mensagem crua do banco. Aqui, e não na página,
  // porque é a única porta da venda a cliente conhecido — quem mais abrir
  // este modal cai na mesma régua. O motivo sai da última suspensão em
  // `cliente_historico`; sem registro (suspenso antes de 16/10/2026), diz isso.
  const clienteSuspenso = !!cliente && cliente.status === 'SUSPENSO';
  const [suspensaoTexto, setSuspensaoTexto] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen || !clienteSuspenso || !cliente) { setSuspensaoTexto(null); return; }
    let cancelado = false;
    (async () => {
      try {
        const hist = await clientesService.buscarHistoricoCliente(cliente.id);
        if (cancelado) return;
        const h = hist.find(x => x.tipo === 'STATUS' && x.status_novo === 'SUSPENSO');
        if (!h) { setSuspensaoTexto('Suspensão anterior a 16/10/2026 — sem data e motivo registrados.'); return; }
        const quando = h.data_operacional ? formatarDataPura(h.data_operacional) : formatarDataHora(h.registrado_em);
        setSuspensaoTexto(
          `Suspenso em ${quando}${h.usuario_nome ? ` por ${h.usuario_nome}` : ''}.`
          + (h.motivo ? `
Motivo: ${h.motivo}` : '')
        );
      } catch {
        if (!cancelado) setSuspensaoTexto('Não foi possível ler o motivo da suspensão.');
      }
    })();
    return () => { cancelado = true; };
  }, [isOpen, clienteSuspenso, cliente]);

  // O TIPO da venda sai dos empréstimos do cliente NAQUELA ROTA, lidos ao
  // escolher a rota (efeito abaixo) — ADICIONAL se há conta aberta (ATIVO ou
  // VENCIDO), RENOVAÇÃO se não há, NOVO sem cliente. É a mesma pergunta que
  // `fn_nova_venda_adicional` e `fn_renovar_emprestimo` fazem.
  //
  // ⚠ Até 26/11/2026 decidia por `cliente.qtd_emprestimos_ativos > 0`, que
  // conta só `status = 'ATIVO'` e em TODAS as rotas: 395 clientes com conta
  // aberta só em VENCIDO caíam em "Renovação" e a função recusava ("Cliente
  // possui empréstimo em aberto. Quite primeiro."). Status mente; a data e a
  // rota não. Sem leitura (falhou) o tipo fica null e o Confirmar não abre.
  type TipoVenda = 'NOVO' | 'ADICIONAL' | 'RENOVACAO';
  const [tipoVenda, setTipoVenda] = useState<TipoVenda | null>(null);
  const [checandoTipo, setChecandoTipo] = useState(false);
  // Renovação que o VENDEDOR pediu acima do último e o admin aprovou
  // (renovacoes_pendentes APROVADO). O formulário abre com os termos dela, não
  // com os do último empréstimo (28/11/2026). Só para mostrar e preencher: a
  // venda pelo web segue livre, e fn_renovar_emprestimo consome a aprovação.
  const [renovacaoAprovada, setRenovacaoAprovada] = useState<{ pedido: number; aprovado: number; data: string | null } | null>(null);
  const [erroTipo, setErroTipo] = useState(false);

  const [activeTab, setActiveTab] = useState<TabType>('cliente');
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState('');
  // Venda que passou do limite do vendedor e virou pedido de autorização
  // (16/12/2026): quem vende pelo web sem ser admin segue os limites da rota.
  // Não é erro — a mensagem sai em azul e o Confirmar trava até fechar.
  const [pedidoEnviado, setPedidoEnviado] = useState('');
  const [uploadingFoto, setUploadingFoto] = useState(false);
  // Verificação de liquidação aberta na rota (apenas aviso no modal)
  const [liquidacaoAberta, setLiquidacaoAberta] = useState<boolean | null>(null);
  const [checandoLiquidacao, setChecandoLiquidacao] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const valorPrincipalRef = useRef<HTMLInputElement>(null);

  // === Dados do Cliente ===
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const erroDocumento = isNovoCliente ? erroDocumentoPais(documento, paisEmpresa) : null;
  // Documento que já é de um cliente DA EMPRESA (Julio, 14/10 e 03/12/2026):
  // o web avisa ao sair do campo, como o app, em vez de só o Confirmar
  // recusar. fn_cliente_por_documento usa a normalização do índice único.
  // Falha na leitura não avisa nada: o banco recusa no Confirmar.
  const [docExistente, setDocExistente] = useState<{
    nome: string; status: string; rotas: string | null; saldo: number;
  } | null>(null);
  const reqDocRef = useRef(0);
  const conferirDocumentoExistente = async (valor: string) => {
    const req = ++reqDocRef.current;
    if (!isNovoCliente || !valor.trim() || !empresaId) { setDocExistente(null); return; }
    const { data, error } = await createClient().rpc('fn_cliente_por_documento', {
      p_empresa_id: empresaId, p_documento: valor,
    });
    if (req !== reqDocRef.current) return;
    const r = !error ? (data as any[])?.[0] : null;
    setDocExistente(r ? {
      nome: r.out_nome, status: r.out_status, rotas: r.out_rotas, saldo: Number(r.out_saldo) || 0,
    } : null);
  };
  // Abre VAZIO: sem país se não tiver país. Com o seletor fixo em +55,
  // toda a base nasceu brasileira — inclusive as rotas colombianas, que
  // ficaram com 100% dos telefones com DDI errado.
  const [ddiCelular, setDdiCelular] = useState('');
  const [telefoneCelular, setTelefoneCelular] = useState('');
  const [ddiFixo, setDdiFixo] = useState('');
  const [telefoneFixo, setTelefoneFixo] = useState('');
  const [email, setEmail] = useState('');
  const [endereco, setEndereco] = useState('');
  const [enderecoComercial, setEnderecoComercial] = useState('');
  const [segmentoId, setSegmentoId] = useState('');
  const [observacoesCliente, setObservacoesCliente] = useState('');
  const [fotoUrl, setFotoUrl] = useState('');

  // === Dados do Empréstimo ===
  const [rotaId, setRotaId] = useState('');
  const [valorPrincipal, setValorPrincipal] = useState('');
  const [numeroParcelas, setNumeroParcelas] = useState('30');
  const [taxaJuros, setTaxaJuros] = useState('20');
  // Taxas da lista do vendedor da rota (restricoes_vendedor.taxas_juros_permitidas),
  // mostradas como ATALHOS acima do campo. Não travam: quem vende pelo web
  // (VENDA_WEB) não fica sujeito à faixa do vendedor (decisão de 25/11/2026), e o
  // banco já pula fn_validar_taxa_juros nesse caso. Pedido do Julio de 14/10.
  const [taxasDoVendedor, setTaxasDoVendedor] = useState<number[]>([]);
  const [frequencia, setFrequencia] = useState<FrequenciaPagamento>('DIARIO');
  const [dataPrimeiroVencimento, setDataPrimeiroVencimento] = useState('');
  const [observacoesEmprestimo, setObservacoesEmprestimo] = useState('');
  
  // === Campos específicos por frequência ===
  // Conjunto de dias da semana (desde 11/10/2026 o semanal cobra em mais de
  // um). O escalar enviado às RPCs é o primeiro dele — derivado, nunca um
  // segundo estado.
  const [diasSemanaCobranca, setDiasSemanaCobranca] = useState<number[]>([1]); // Segunda
  const diaSemanaCobranca = diasSemanaCobranca.length > 0 ? diasSemanaCobranca[0] : 1;

  const alternarDiaSemanaCobranca = (dia: number) => {
    setDiasSemanaCobranca(prev => {
      if (prev.includes(dia)) return prev.length === 1 ? prev : prev.filter(d => d !== dia);
      return [...prev, dia].sort((a, b) => a - b);
    });
  };

  // DOMINGO SÓ APARECE SE A ROTA RODA DOMINGO.
  //
  // Esta tela nunca teve a checagem — as outras três que escolhem dia da
  // semana têm. Dava para vender um semanal no domingo numa rota que não
  // trabalha domingo, e as parcelas caíam num dia sem cobrança.
  //
  // Com o conjunto de dias (11/10/2026) ficou pior: `fn_datas_parcelas`
  // descarta o dia 0 nessas rotas, então {Domingo, Quarta} virava só quarta
  // no banco — calado, com a tela afirmando que domingo estava incluído.
  // Antes, com um dia só, pelo menos o empurrão para segunda era visível.
  //
  // `RotaSimples`, que chega por prop, não traz `trabalha_domingo`. Uma coluna
  // por id é o mesmo caminho que a tela de liberações já usa.
  const [trabalhaDomingo, setTrabalhaDomingo] = useState(true);

  useEffect(() => {
    if (!isOpen || !rotaId) return;
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('rotas')
        .select('trabalha_domingo')
        .eq('id', rotaId)
        .maybeSingle();
      if (cancelado || error) return;
      // NULL em `trabalha_domingo` é FALSO no web e no Postgres (ver CLAUDE.md).
      setTrabalhaDomingo(!!(data as any)?.trabalha_domingo);
    })();
    return () => { cancelado = true; };
  }, [isOpen, rotaId]);

  const diasSemanaDisponiveis = trabalhaDomingo
    ? DIAS_SEMANA
    : DIAS_SEMANA.filter(d => d.value !== 0);

  // A rota pode mudar de configuração — ou o modal abrir já com domingo do
  // default antigo. Sobrando nada, cai na segunda, como no app do vendedor.
  useEffect(() => {
    if (trabalhaDomingo) return;
    if (!diasSemanaCobranca.includes(0)) return;
    const resto = diasSemanaCobranca.filter(d => d !== 0);
    setDiasSemanaCobranca(resto.length > 0 ? resto : [1]);
  }, [trabalhaDomingo, diasSemanaCobranca]);
  const [diaMesCobranca, setDiaMesCobranca] = useState<number>(10);
  const [diasMesCobranca, setDiasMesCobranca] = useState<number[]>([]);
  const [iniciarProximoMes, setIniciarProximoMes] = useState(false);
  
  // === Microseguro ===
  const [temMicroseguro, setTemMicroseguro] = useState(false);
  const [valorMicroseguro, setValorMicroseguro] = useState('');

  // === Cálculos ===
  const valorPrincipalNum = parseFloat(valorPrincipal) || 0;
  const taxaJurosNum = parseFloat(taxaJuros) || 0;
  const numParcelasNum = parseInt(numeroParcelas) || 0;
  const valorJuros = valorPrincipalNum * (taxaJurosNum / 100);
  const valorTotal = valorPrincipalNum + valorJuros;
  const valorParcela = numParcelasNum > 0 ? valorTotal / numParcelasNum : 0;
  const valorMicroseguroNum = temMicroseguro ? (parseFloat(valorMicroseguro) || 0) : 0;

  // Reset ao abrir/fechar
  useEffect(() => {
    if (isOpen) {
      setActiveTab(isNovoCliente ? 'cliente' : 'emprestimo');
      setErro('');
      setPedidoEnviado('');
      
      // Valor PROVISÓRIO, só para o campo não abrir vazio. A sugestão de
      // verdade é a liquidação + 1 e chega no efeito que busca a liquidação
      // aberta da rota, logo abaixo. O relógio fica como último recurso para
      // rota sem dia aberto -- e aí a venda está bloqueada de qualquer forma.
      // Amanhã no fuso da ROTA (toISOString era o dia UTC: depois das 21h
      // em São Paulo já sugeria depois de amanhã).
      setDataPrimeiroVencimento(somarDias(hojeNoFuso(), 1));
      
      if (cliente) {
        setNome(cliente.nome);
        setDocumento(cliente.documento || '');
        if (cliente.telefone_celular) {
          const ddiEncontrado = DDIS.find(d => cliente.telefone_celular?.startsWith(d.codigo));
          if (ddiEncontrado) {
            setDdiCelular(ddiEncontrado.codigo);
            setTelefoneCelular(cliente.telefone_celular.substring(ddiEncontrado.codigo.length));
          } else {
            // Telefone gravado SEM país fica sem país: pôr o DDI sugerido
            // aqui acrescentaria um prefixo que o número nunca teve, e o
            // seletor ainda carregaria o valor do cliente anterior.
            setDdiCelular('');
            setTelefoneCelular(cliente.telefone_celular);
          }
        }
        setEmail(cliente.email || '');
        setFotoUrl(cliente.foto_url || '');
      } else {
        setNome('');
        setDocumento('');
        setDdiCelular(ddiSugerido);
        setTelefoneCelular('');
        setDdiFixo(ddiSugerido);
        setTelefoneFixo('');
        setEmail('');
        setEndereco('');
        setEnderecoComercial('');
        setSegmentoId('');
        setObservacoesCliente('');
        setFotoUrl('');
      }
      
      // Rota
      if (rotaIdContexto) {
        setRotaId(rotaIdContexto);
      } else if (rotas.length === 1) {
        setRotaId(rotas[0].id);
      } else {
        setRotaId('');
      }
      
      // Empréstimo
      setValorPrincipal('');
      setNumeroParcelas('30');
      setTaxaJuros('20');
      setFrequencia('DIARIO');
      setObservacoesEmprestimo('');
      setDiasSemanaCobranca([1]);
      setDiaMesCobranca(10);
      setDiasMesCobranca([]);
      setIniciarProximoMes(false);
      setTemMicroseguro(false);
      setValorMicroseguro('');
    }
  }, [isOpen, cliente, isNovoCliente, rotas, rotaIdContexto]);

  // Handler para upload de foto
  const handleFotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setUploadingFoto(true);
    try {
      // TODO: Implementar upload real
      const url = URL.createObjectURL(file);
      setFotoUrl(url);
    } catch (error) {
      console.error('Erro ao fazer upload:', error);
    } finally {
      setUploadingFoto(false);
    }
  };

  // Validações
  const validarCliente = () => {
    if (!nome.trim()) return 'Nome é obrigatório';
    if (erroDocumento) { setDocumentoTocado(true); return erroDocumento; }
    if (docExistente) return `Este documento já é de ${docExistente.nome}, cliente da empresa.`;
    if (!telefoneCelular.trim()) return 'Celular é obrigatório';
    if (emailInvalido(email)) return 'E-mail inválido. Use o formato nome@dominio.com, ou deixe em branco.';
    return null;
  };

  // Rota selecionada e vendedor
  const rotaSelecionada = rotas.find(r => r.id === rotaId);
  const vendedorId = rotaSelecionada?.vendedor_id;

  // Cliente de outra rota da empresa: a venda pelo web INCLUI a rota no
  // cadastro (`fn_venda_web_incluir_rota`, dentro da função de venda). No app
  // o vendedor pede e o admin aprova (20/11/2026); aqui quem vende é quem
  // aprovaria, então não há a quem pedir — a tela só avisa.
  const clienteForaDaRota = !!cliente && !!rotaId
    && Array.isArray(cliente.rotas_ids) && !cliente.rotas_ids.includes(rotaId);

  // Tipo da venda + condições do último empréstimo da rota.
  useEffect(() => {
    if (!isOpen) return;
    setRenovacaoAprovada(null);
    if (!cliente) { setTipoVenda('NOVO'); setErroTipo(false); return; }
    if (!rotaId) { setTipoVenda(null); setErroTipo(false); return; }
    let cancelado = false;
    (async () => {
      setChecandoTipo(true);
      setErroTipo(false);
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('emprestimos')
          .select('status, numero_parcelas, taxa_juros, frequencia_pagamento, dia_semana_cobranca, dias_semana_cobranca, dia_mes_cobranca, dias_mes_cobranca, iniciar_proximo_mes, created_at')
          .eq('cliente_id', cliente.id)
          .eq('rota_id', rotaId)
          .order('created_at', { ascending: false });
        if (cancelado) return;
        if (error) { setTipoVenda(null); setErroTipo(true); return; }
        const lista = (data || []) as any[];
        const temAberto = lista.some(e => e.status === 'ATIVO' || e.status === 'VENCIDO');
        setTipoVenda(temAberto ? 'ADICIONAL' : 'RENOVACAO');

        // Como no app: renovação e adicional abrem com as condições do
        // último empréstimo da rota, em vez de 30 / 20% / diário fixos.
        const ult = lista[0];
        if (ult) {
          if (ult.numero_parcelas) setNumeroParcelas(String(ult.numero_parcelas));
          if (ult.taxa_juros != null) setTaxaJuros(String(ult.taxa_juros));
          if (ult.frequencia_pagamento) setFrequencia(ult.frequencia_pagamento);
          if (Array.isArray(ult.dias_semana_cobranca) && ult.dias_semana_cobranca.length) setDiasSemanaCobranca(ult.dias_semana_cobranca);
          else if (ult.dia_semana_cobranca != null) setDiasSemanaCobranca([ult.dia_semana_cobranca]);
          if (ult.dia_mes_cobranca) setDiaMesCobranca(ult.dia_mes_cobranca);
          if (Array.isArray(ult.dias_mes_cobranca)) setDiasMesCobranca(ult.dias_mes_cobranca);
          setIniciarProximoMes(!!ult.iniciar_proximo_mes);
        }

        // Renovação aprovada esperando: os termos dela passam na frente dos do
        // último empréstimo. Falha na leitura não bloqueia: fica o de cima.
        if (!temAberto) {
          try {
            const { data: rp } = await supabase
              .from('renovacoes_pendentes')
              .select('solicitacao_id, valor_principal, valor_aprovado, numero_parcelas, taxa_juros, frequencia, dia_semana_cobranca, dias_semana_cobranca, dia_mes_cobranca, dias_mes_cobranca, iniciar_proximo_mes, observacoes_emprestimo, microseguro_valor')
              .eq('cliente_id', cliente.id)
              .eq('rota_id', rotaId)
              .eq('status', 'APROVADO')
              .not('emprestimo_anterior_id', 'is', null)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (cancelado || !rp) return;
            let dataAprov: string | null = null;
            if (rp.solicitacao_id) {
              const { data: sa } = await supabase
                .from('solicitacoes_autorizacao')
                .select('data_resolucao')
                .eq('id', rp.solicitacao_id)
                .maybeSingle();
              dataAprov = sa?.data_resolucao ?? null;
            }
            if (cancelado) return;
            const pedido = Number(rp.valor_principal) || 0;
            const aprovado = rp.valor_aprovado != null ? Number(rp.valor_aprovado) : pedido;
            setValorPrincipal(aprovado > 0 ? String(aprovado) : '');
            if (rp.numero_parcelas) setNumeroParcelas(String(rp.numero_parcelas));
            if (rp.taxa_juros != null) setTaxaJuros(String(rp.taxa_juros));
            if (rp.frequencia) setFrequencia(rp.frequencia);
            if (Array.isArray(rp.dias_semana_cobranca) && rp.dias_semana_cobranca.length) setDiasSemanaCobranca(rp.dias_semana_cobranca);
            else if (rp.dia_semana_cobranca != null) setDiasSemanaCobranca([rp.dia_semana_cobranca]);
            if (rp.dia_mes_cobranca) setDiaMesCobranca(rp.dia_mes_cobranca);
            if (Array.isArray(rp.dias_mes_cobranca)) setDiasMesCobranca(rp.dias_mes_cobranca);
            setIniciarProximoMes(!!rp.iniciar_proximo_mes);
            if (rp.observacoes_emprestimo) setObservacoesEmprestimo(rp.observacoes_emprestimo);
            if (Number(rp.microseguro_valor) > 0) { setTemMicroseguro(true); setValorMicroseguro(String(rp.microseguro_valor)); }
            setRenovacaoAprovada({ pedido, aprovado, data: dataAprov });
          } catch { /* sem a aprovação, valem as condições do último empréstimo */ }
        }
      } catch {
        if (!cancelado) { setTipoVenda(null); setErroTipo(true); }
      } finally {
        if (!cancelado) setChecandoTipo(false);
      }
    })();
    return () => { cancelado = true; };
  }, [isOpen, cliente, rotaId]);

  // Verifica se a rota tem liquidação aberta (aviso no modal; a FN também valida no backend)
  useEffect(() => {
    if (!isOpen || !rotaId) {
      setLiquidacaoAberta(null);
      return;
    }
    let cancelado = false;
    (async () => {
      setChecandoLiquidacao(true);
      try {
        const supabase = createClient();
        // `data_liquidacao` entra na MESMA consulta que já existia: é o DIA
        // OPERACIONAL da rota, e é dele que sai a sugestão de vencimento.
        const { data, error } = await supabase
          .from('liquidacoes_diarias')
          .select('id, data_liquidacao')
          .eq('rota_id', rotaId)
          .in('status', ['ABERTO', 'REABERTO'])
          .limit(1);
        if (!cancelado) {
          const aberta = !error && Array.isArray(data) && data.length > 0;
          setLiquidacaoAberta(aberta);

          // A SUGESTÃO É SEMPRE A LIQUIDAÇÃO + 1 (Mauricio, 03/11/2026), e o
          // dia do mês acompanha — se os dois discordarem, quem decide no
          // banco é o dia (`fn_datas_parcelas`) e a data ficaria por nada.
          //
          // ⚠ Até 03/11/2026 esta tela usava `new Date()`: o RELÓGIO DO
          // NAVEGADOR de quem estivesse olhando, no lugar da liquidação, no
          // exato ponto em que a data do empréstimo nasce. Com o admin no
          // Brasil e a rota na Colômbia (UTC−5) eram dias diferentes depois
          // das 19h. Ver CLAUDE.md, "A liquidação é a régua do tempo".
          const dataOperacional = aberta ? data![0].data_liquidacao : null;
          if (dataOperacional) {
            const d = new Date(String(dataOperacional).substring(0, 10) + 'T12:00:00');
            d.setDate(d.getDate() + 1);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dia = String(d.getDate()).padStart(2, '0');
            setDataPrimeiroVencimento(`${y}-${m}-${dia}`);
            setDiaMesCobranca(d.getDate());
          }
        }
      } catch {
        if (!cancelado) setLiquidacaoAberta(null);
      } finally {
        if (!cancelado) setChecandoLiquidacao(false);
      }
    })();
    return () => { cancelado = true; };
  }, [isOpen, rotaId]);

  useEffect(() => {
    if (!isOpen || !vendedorId) { setTaxasDoVendedor([]); return; }
    let cancelado = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('restricoes_vendedor')
          .select('taxas_juros_permitidas')
          .eq('vendedor_id', vendedorId)
          .maybeSingle();
        if (cancelado || error) return;
        const lista = Array.isArray(data?.taxas_juros_permitidas) ? data!.taxas_juros_permitidas : [];
        setTaxasDoVendedor(
          lista.map((t: unknown) => Number(t)).filter((t: number) => Number.isFinite(t) && t >= 0).sort((a: number, b: number) => a - b)
        );
      } catch {
        if (!cancelado) setTaxasDoVendedor([]);   // só atalho: falha não bloqueia nada
      }
    })();
    return () => { cancelado = true; };
  }, [isOpen, vendedorId]);

  const validarEmprestimo = () => {
    if (!rotaId) return 'Selecione uma rota';
    if (!vendedorId) return 'A rota selecionada não possui vendedor vinculado. Vincule um vendedor à rota antes de criar empréstimos.';
    if (!valorPrincipal || valorPrincipalNum <= 0) return 'Valor principal é obrigatório';
    if (!numeroParcelas || numParcelasNum <= 0) return 'Número de parcelas é obrigatório';
    if (taxaJuros.trim() === '' || !Number.isFinite(parseFloat(taxaJuros))) return 'Taxa de juros é obrigatória';
    // 0% é válido (empréstimo interno, Julio 23/09/2026); negativo e acima de 100 não.
    if (taxaJurosNum < 0) return 'Taxa de juros não pode ser negativa';
    if (taxaJurosNum > 100) return 'Taxa de juros não pode passar de 100%';
    if (!dataPrimeiroVencimento) return 'Data do primeiro vencimento é obrigatória';
    if (frequencia === 'FLEXIVEL' && diasMesCobranca.length === 0) {
      return 'Selecione pelo menos um dia do mês para cobrança';
    }
    return null;
  };

  // Navegação entre abas
  const irParaEmprestimo = () => {
    if (isNovoCliente) {
      const erro = validarCliente();
      if (erro) {
        setErro(erro);
        return;
      }
    }
    setErro('');
    setActiveTab('emprestimo');
    // Focar no campo de valor principal após renderizar
    setTimeout(() => {
      valorPrincipalRef.current?.focus();
    }, 100);
  };

  const irParaResumo = () => {
    const erro = validarEmprestimo();
    if (erro) {
      setErro(erro);
      return;
    }
    setErro('');
    setActiveTab('resumo');
  };

  // Salvar
  const handleSalvar = async () => {
    setSaving(true);
    setErro('');
    
    try {
      const telefoneCompleto = telefoneCelular ? `${ddiCelular}${telefoneCelular}` : undefined;
      const telefoneFixoCompleto = telefoneFixo ? `${ddiFixo}${telefoneFixo}` : undefined;

      // Determinar qual função usar
      if (isNovoCliente) {
        // Nova venda completa (novo cliente + empréstimo)
        const result = await clientesService.novaVendaCompleta({
          cliente_id: undefined,
          cliente_nome: nome,
          cliente_documento: documento || undefined,
          cliente_telefone: telefoneCompleto,
          cliente_telefone_fixo: telefoneFixoCompleto,
          cliente_email: email.trim() || undefined,
          cliente_endereco: endereco || undefined,
          cliente_endereco_comercial: enderecoComercial || undefined,
          cliente_segmento_id: segmentoId || undefined,
          cliente_foto_url: fotoUrl || undefined,
          cliente_observacoes: observacoesCliente || undefined,
          valor_principal: valorPrincipalNum,
          numero_parcelas: numParcelasNum,
          taxa_juros: taxaJurosNum,
          frequencia,
          data_primeiro_vencimento: dataPrimeiroVencimento,
          dia_semana_cobranca: frequencia === 'SEMANAL' ? diaSemanaCobranca : undefined,
          dias_semana_cobranca: frequencia === 'SEMANAL' ? diasSemanaCobranca : undefined,
          dia_mes_cobranca: frequencia === 'MENSAL' ? diaMesCobranca : undefined,
          dias_mes_cobranca: frequencia === 'FLEXIVEL' ? diasMesCobranca : undefined,
          iniciar_proximo_mes: frequencia === 'FLEXIVEL' ? iniciarProximoMes : false,
          observacoes: observacoesEmprestimo || undefined,
          empresa_id: empresaId,
          rota_id: rotaId,
          vendedor_id: vendedorId,
          user_id: userId,
          latitude: undefined,
          longitude: undefined,
          microseguro_valor: valorMicroseguroNum > 0 ? valorMicroseguroNum : undefined,
        });
        
        if (!result.success) {
          throw new Error(result.error || 'Erro ao criar venda');
        }
      } else if (tipoVenda === null) {
        throw new Error('Não foi possível ler os empréstimos do cliente nesta rota. Tente de novo.');
      } else if (tipoVenda === 'ADICIONAL') {
        // Empréstimo adicional
        const result = await clientesService.vendaAdicional({
          cliente_id: cliente!.id,
          valor_principal: valorPrincipalNum,
          numero_parcelas: numParcelasNum,
          taxa_juros: taxaJurosNum,
          frequencia,
          data_primeiro_vencimento: dataPrimeiroVencimento,
          dia_semana_cobranca: frequencia === 'SEMANAL' ? diaSemanaCobranca : undefined,
          dias_semana_cobranca: frequencia === 'SEMANAL' ? diasSemanaCobranca : undefined,
          dia_mes_cobranca: frequencia === 'MENSAL' ? diaMesCobranca : undefined,
          dias_mes_cobranca: frequencia === 'FLEXIVEL' ? diasMesCobranca : undefined,
          iniciar_proximo_mes: frequencia === 'FLEXIVEL' ? iniciarProximoMes : false,
          observacoes: observacoesEmprestimo || undefined,
          empresa_id: empresaId,
          rota_id: rotaId,
          vendedor_id: vendedorId,
          user_id: userId,
          latitude: undefined,
          longitude: undefined,
          microseguro_valor: valorMicroseguroNum > 0 ? valorMicroseguroNum : undefined,
        });
        
        if (!result.success) {
          throw new Error(result.error || 'Erro ao criar venda adicional');
        }
      } else {
        // Renovação
        const result = await clientesService.renovarEmprestimo({
          cliente_id: cliente!.id,
          valor_principal: valorPrincipalNum,
          numero_parcelas: numParcelasNum,
          taxa_juros: taxaJurosNum,
          frequencia,
          data_primeiro_vencimento: dataPrimeiroVencimento,
          dia_semana_cobranca: frequencia === 'SEMANAL' ? diaSemanaCobranca : undefined,
          dias_semana_cobranca: frequencia === 'SEMANAL' ? diasSemanaCobranca : undefined,
          dia_mes_cobranca: frequencia === 'MENSAL' ? diaMesCobranca : undefined,
          dias_mes_cobranca: frequencia === 'FLEXIVEL' ? diasMesCobranca : undefined,
          iniciar_proximo_mes: frequencia === 'FLEXIVEL' ? iniciarProximoMes : false,
          observacoes: observacoesEmprestimo || undefined,
          empresa_id: empresaId,
          rota_id: rotaId,
          vendedor_id: vendedorId,
          user_id: userId,
          latitude: undefined,
          longitude: undefined,
          microseguro_valor: valorMicroseguroNum > 0 ? valorMicroseguroNum : undefined,
        });
        
        if (!result.success) {
          throw new Error(result.error || 'Erro ao renovar empréstimo');
        }
      }
      
      onSucesso();
    } catch (error: any) {
      const msg: string = error?.message || 'Erro ao salvar';
      if (msg.startsWith('[AUTORIZAÇÃO]')) {
        setPedidoEnviado(msg.replace('[AUTORIZAÇÃO]', '').trim());
      } else {
        console.error('Erro ao salvar:', error);
        setErro(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  // Toggle dia flexível
  const toggleDiaFlexivel = (dia: number) => {
    setDiasMesCobranca(prev => 
      prev.includes(dia) 
        ? prev.filter(d => d !== dia)
        : [...prev, dia].sort((a, b) => a - b)
    );
  };

  if (!isOpen) return null;

  if (clienteSuspenso && cliente) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/50" onClick={onClose} />
        <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
              <AlertCircle className="w-5 h-5 text-red-600" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-gray-900">Cliente suspenso</h2>
              <p className="text-sm text-gray-700 mt-0.5">
                <span className="font-mono text-gray-500">#{cliente.codigo_cliente}</span> {cliente.nome}
              </p>
            </div>
          </div>
          <p className="text-sm text-gray-800 whitespace-pre-line bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {suspensaoTexto ?? 'Lendo o motivo da suspensão…'}
          </p>
          <p className="text-xs text-gray-600">
            Cliente suspenso não recebe venda. Para vender, reative-o nos detalhes do cliente (botão Reativar).
          </p>
          <div className="flex justify-end">
            <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-800">
              Fechar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b bg-gradient-to-r from-blue-600 to-blue-700">
          <div className="flex items-center gap-3">
            {fotoUrl ? (
              <img src={fotoUrl} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-white/30" />
            ) : (
              <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
                <User className="w-6 h-6 text-white" />
              </div>
            )}
            <div>
              <h2 className="text-xl font-semibold text-white">
                {isNovoCliente ? 'Novo Cliente'
                  : tipoVenda === 'ADICIONAL' ? 'Venda Adicional'
                  : tipoVenda === 'RENOVACAO' ? 'Renovação'
                  : 'Nova Venda'}
              </h2>
              {cliente && (
                <div className="flex items-center gap-2 text-blue-100 text-sm">
                  <span className="bg-white/20 px-2 py-0.5 rounded font-mono">#{cliente.codigo_cliente}</span>
                  <span>{cliente.nome}</span>
                </div>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-lg transition-colors">
            <X className="w-5 h-5 text-white" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b bg-gray-50">
          <button
            onClick={() => isNovoCliente && setActiveTab('cliente')}
            disabled={!isNovoCliente}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === 'cliente'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : isNovoCliente 
                  ? 'text-gray-500 hover:text-gray-700' 
                  : 'text-gray-400 cursor-not-allowed'
            }`}
          >
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
              activeTab === 'cliente' ? 'bg-blue-600 text-white' : 'bg-gray-300 text-white'
            }`}>1</span>
            Cliente
          </button>
          <button
            onClick={() => setActiveTab('emprestimo')}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === 'emprestimo'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
              activeTab === 'emprestimo' ? 'bg-blue-600 text-white' : 'bg-gray-300 text-white'
            }`}>2</span>
            Empréstimo
          </button>
          <button
            onClick={() => (activeTab === 'emprestimo' ? irParaResumo() : setActiveTab('resumo'))}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
              activeTab === 'resumo'
                ? 'text-blue-600 border-b-2 border-blue-600 bg-white'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
              activeTab === 'resumo' ? 'bg-blue-600 text-white' : 'bg-gray-300 text-white'
            }`}>3</span>
            Resumo
          </button>
        </div>

        {/* Erro */}
        {rotaId && liquidacaoAberta === false && !checandoLiquidacao && (
          <div className="mx-6 mt-4 flex items-center gap-3 p-4 bg-amber-50 rounded-xl border border-amber-200">
            <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0" />
            <p className="text-sm text-amber-800">
              Esta rota não tem uma liquidação aberta. É necessário abrir o dia (liquidação) antes de registrar a venda.
            </p>
          </div>
        )}

        {clienteForaDaRota && (
          <div className="mx-6 mt-4 flex items-center gap-3 p-4 bg-blue-50 rounded-xl border border-blue-200">
            <AlertCircle className="w-5 h-5 text-blue-500 flex-shrink-0" />
            <p className="text-sm text-blue-800">
              Este cliente não é desta rota. Ao confirmar, a rota passa a fazer parte do cadastro dele.
            </p>
          </div>
        )}

        {renovacaoAprovada && tipoVenda === 'RENOVACAO' && (
          <div className="mx-6 mt-4 flex items-center gap-3 p-4 bg-emerald-50 rounded-xl border border-emerald-200">
            <Check className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <p className="text-sm text-emerald-800">
              Renovação aprovada: o vendedor pediu {moeda(renovacaoAprovada.pedido)}
              {renovacaoAprovada.aprovado !== renovacaoAprovada.pedido && <>, aprovado {moeda(renovacaoAprovada.aprovado)}</>}
              {renovacaoAprovada.data && <>, em {formatarDataHora(renovacaoAprovada.data)}</>}.
              {' '}O formulário já está com as condições aprovadas.
            </p>
          </div>
        )}

        {erroTipo && !checandoTipo && (
          <div className="mx-6 mt-4 flex items-center gap-3 p-4 bg-red-50 rounded-xl border border-red-200">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <p className="text-sm text-red-700">
              Não foi possível ler os empréstimos do cliente nesta rota. Sem isso a tela não sabe se é renovação ou adicional — troque a rota ou tente de novo.
            </p>
          </div>
        )}

        {erro && (
          <div className="mx-6 mt-4 flex items-center gap-3 p-4 bg-red-50 rounded-xl border border-red-200">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <p className="text-sm text-red-700">{erro}</p>
          </div>
        )}

        {pedidoEnviado && (
          <div className="mx-6 mt-4 flex items-start gap-3 p-4 bg-blue-50 rounded-xl border border-blue-200">
            <AlertCircle className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-blue-800">
              <p className="font-medium">Enviado para autorização</p>
              <p className="mt-0.5">{pedidoEnviado}</p>
              <p className="mt-1 text-blue-700">Depois de aprovado, refaça a venda com o mesmo documento.</p>
            </div>
          </div>
        )}

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* === TAB CLIENTE === */}
          {activeTab === 'cliente' && (
            <div className="space-y-5">
              {/* Foto */}
              <div className="flex justify-center">
                <div className="relative">
                  <div className={`w-24 h-24 rounded-full border-4 border-dashed ${fotoUrl ? 'border-blue-300' : 'border-gray-300'} flex items-center justify-center overflow-hidden bg-gray-50`}>
                    {fotoUrl ? (
                      <img src={fotoUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-8 h-8 text-gray-400" />
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFotoUpload}
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingFoto}
                    className="absolute bottom-0 right-0 w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center hover:bg-blue-700 transition-colors"
                  >
                    {uploadingFoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  </button>
                  {fotoUrl && (
                    <button
                      onClick={() => setFotoUrl('')}
                      className="absolute top-0 right-0 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Nome */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <User className="w-4 h-4 text-gray-500" />
                  Nome Completo <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Nome do cliente"
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>

              {/* Documento */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <FileText className="w-4 h-4 text-gray-500" />
                  Documento (CPF/RG)
                </label>
                <input
                  type="text"
                  value={documento}
                  onChange={(e) => { setDocumento(e.target.value); setDocExistente(null); }}
                  onBlur={() => { setDocumentoTocado(true); conferirDocumentoExistente(documento); }}
                  placeholder="000.000.000-00"
                  className={`w-full px-4 py-2.5 rounded-lg border focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                    documentoTocado && erroDocumento ? 'border-red-400 bg-red-50' : 'border-gray-200'}`}
                />
                {documentoTocado && erroDocumento && (
                  <p className="mt-1 text-xs text-red-600">{erroDocumento}</p>
                )}
                {docExistente && (
                  <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <p className="font-semibold">Documento já cadastrado nesta empresa</p>
                    <p className="mt-0.5">
                      {docExistente.nome}
                      {docExistente.rotas ? ` · ${docExistente.rotas}` : ''}
                      {' · '}
                      <span className={docExistente.status === 'SUSPENSO' ? 'font-bold' : ''}>
                        {docExistente.status === 'SUSPENSO' ? 'SUSPENSO' : docExistente.status === 'ATIVO' ? 'Ativo' : 'Inativo'}
                      </span>
                      {docExistente.saldo > 0 ? ` · deve ${moeda(docExistente.saldo)}` : ' · sem saldo devedor'}
                    </p>
                    <p className="mt-0.5 text-red-700">Para vender a ele, abra o cliente na lista e use Nova Venda.</p>
                  </div>
                )}
              </div>

              {/* Telefones */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white overflow-hidden">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Phone className="w-4 h-4 text-gray-500" />
                    Celular <span className="text-red-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={ddiCelular}
                      onChange={(e) => setDdiCelular(e.target.value)}
                      className="w-24 flex-shrink-0 px-2 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 text-sm"
                    >
                      {/* Sem pais e escolha legitima: o numero fica como foi
                          digitado, sem DDI inventado. */}
                      <option value="">— sem país</option>
                      {DDIS.map(d => (
                        <option key={d.codigo} value={d.codigo}>{d.bandeira} {d.codigo}</option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      value={telefoneCelular}
                      onChange={(e) => setTelefoneCelular(e.target.value)}
                      placeholder="99999-9999"
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white overflow-hidden">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Phone className="w-4 h-4 text-gray-500" />
                    Telefone Fixo
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={ddiFixo}
                      onChange={(e) => setDdiFixo(e.target.value)}
                      className="w-24 flex-shrink-0 px-2 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 text-sm"
                    >
                      {/* Sem pais e escolha legitima: o numero fica como foi
                          digitado, sem DDI inventado. */}
                      <option value="">— sem país</option>
                      {DDIS.map(d => (
                        <option key={d.codigo} value={d.codigo}>{d.bandeira} {d.codigo}</option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      value={telefoneFixo}
                      onChange={(e) => setTelefoneFixo(e.target.value)}
                      placeholder="3333-4444"
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Email */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Mail className="w-4 h-4 text-gray-500" />
                  E-mail
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="email@exemplo.com"
                  className={`w-full px-4 py-2.5 rounded-lg border focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${emailInvalido(email) ? 'border-red-400' : 'border-gray-200'}`}
                />
                {emailInvalido(email) && (
                  <p className="text-xs text-red-600 mt-1">E-mail inválido. Use o formato nome@dominio.com, ou deixe em branco.</p>
                )}
              </div>

              {/* Endereços */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Building2 className="w-4 h-4 text-gray-500" />
                    Endereço Residencial
                  </label>
                  <input
                    type="text"
                    value={endereco}
                    onChange={(e) => setEndereco(e.target.value)}
                    placeholder="Rua, número, bairro..."
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>

                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Building2 className="w-4 h-4 text-gray-500" />
                    Endereço Comercial
                  </label>
                  <input
                    type="text"
                    value={enderecoComercial}
                    onChange={(e) => setEnderecoComercial(e.target.value)}
                    placeholder="Rua, número, bairro..."
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Segmento */}
              {segmentos.length > 0 && (
                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="block text-sm font-medium text-gray-700 mb-2">Segmento</label>
                  <select
                    value={segmentoId}
                    onChange={(e) => setSegmentoId(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 bg-white focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Selecione um segmento</option>
                    {segmentos.map(s => (
                      <option key={s.id} value={s.id}>{s.nome_pt}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Observações */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="block text-sm font-medium text-gray-700 mb-2">Observações</label>
                <textarea
                  value={observacoesCliente}
                  onChange={(e) => setObservacoesCliente(e.target.value)}
                  rows={2}
                  placeholder="Anotações sobre o cliente..."
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </div>
          )}

          {/* === TAB EMPRÉSTIMO === */}
          {activeTab === 'emprestimo' && (
            <div className="space-y-5">
              {/* Rota */}
              {rotas.length > 1 && (
                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <MapPin className="w-4 h-4 text-gray-500" />
                    Rota *
                  </label>
                  <select
                    value={rotaId}
                    onChange={(e) => setRotaId(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 bg-white focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Selecione uma rota</option>
                    {rotas.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.nome} {r.vendedor_nome ? `(${r.vendedor_nome})` : '⚠️ Sem vendedor'}
                      </option>
                    ))}
                  </select>
                  {/* Feedback sobre vendedor */}
                  {rotaId && rotaSelecionada && (
                    <div className={`mt-2 text-sm flex items-center gap-2 ${vendedorId ? 'text-green-600' : 'text-red-600'}`}>
                      {vendedorId ? (
                        <>
                          <Check className="w-4 h-4" />
                          Vendedor: {rotaSelecionada.vendedor_nome}
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-4 h-4" />
                          Esta rota não possui vendedor vinculado
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
              {rotas.length === 1 && (
                <div className={`p-4 rounded-xl border-2 ${rotas[0].vendedor_id ? 'border-blue-100 bg-blue-50' : 'border-red-100 bg-red-50'}`}>
                  <div className={`flex items-center gap-2 ${rotas[0].vendedor_id ? 'text-blue-700' : 'text-red-700'}`}>
                    <MapPin className="w-4 h-4" />
                    <span className="font-medium">Rota: {rotas[0].nome}</span>
                    {rotas[0].vendedor_nome && (
                      <span className="text-sm">• Vendedor: {rotas[0].vendedor_nome}</span>
                    )}
                  </div>
                  {!rotas[0].vendedor_id && (
                    <p className="text-sm text-red-600 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      Esta rota não possui vendedor vinculado. Vincule um vendedor antes de continuar.
                    </p>
                  )}
                </div>
              )}

              {/* Valor e Parcelas */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <DollarSign className="w-4 h-4 text-green-500" />
                    Valor Principal *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">$</span>
                    <input
                      ref={valorPrincipalRef}
                      type="number"
                      step="0.01"
                      min="0"
                      value={valorPrincipal}
                      onChange={(e) => setValorPrincipal(limitarCasas(e.target.value))}
                      placeholder="0,00"
                      className="w-full pl-12 pr-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Hash className="w-4 h-4 text-gray-500" />
                    Nº Parcelas *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={numeroParcelas}
                    onChange={(e) => setNumeroParcelas(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                    <Percent className="w-4 h-4 text-gray-500" />
                    Taxa Juros (%) *
                  </label>
                  {taxasDoVendedor.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {taxasDoVendedor.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTaxaJuros(String(t))}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                            taxaJurosNum === t && taxaJuros.trim() !== ''
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-blue-50 hover:border-blue-300'
                          }`}
                        >
                          {t}%
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={taxaJuros}
                    onChange={(e) => setTaxaJuros(e.target.value)}
                    className={`w-full px-4 py-2.5 rounded-lg border focus:ring-2 focus:ring-blue-500 ${
                      taxaJuros.trim() !== '' && (taxaJurosNum < 0 || taxaJurosNum > 100)
                        ? 'border-red-400 bg-red-50'
                        : 'border-gray-200'
                    }`}
                  />
                  {taxaJuros.trim() !== '' && taxaJurosNum < 0 && (
                    <p className="mt-1 text-xs text-red-600">A taxa não pode ser negativa.</p>
                  )}
                  {taxaJurosNum > 100 && (
                    <p className="mt-1 text-xs text-red-600">A taxa não pode passar de 100%.</p>
                  )}
                  {taxaJuros.trim() !== '' && taxaJurosNum === 0 && (
                    <p className="mt-1 text-xs text-amber-700">Sem juros: o total a pagar é igual ao valor emprestado.</p>
                  )}
                  {taxasDoVendedor.length > 0 && taxaJuros.trim() !== '' && taxaJurosNum >= 0 && !taxasDoVendedor.includes(taxaJurosNum) && (
                    <p className="mt-1 text-xs text-gray-500">Taxa fora da lista do vendedor desta rota. Pelo web ela é aceita.</p>
                  )}
                </div>
              </div>

              {/* Frequência */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-3">
                  <Calendar className="w-4 h-4 text-gray-500" />
                  Frequência de Pagamento *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {FREQUENCIAS.map(f => (
                    <button
                      key={f.value}
                      onClick={() => setFrequencia(f.value)}
                      className={`p-3 rounded-xl border-2 text-center transition-all ${
                        frequencia === f.value
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <p className="font-medium text-sm">{f.label}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Data Primeiro Vencimento */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Calendar className="w-4 h-4 text-gray-500" />
                  Data do 1º Vencimento *
                </label>
                <input
                  type="date"
                  value={dataPrimeiroVencimento}
                  onChange={(e) => setDataPrimeiroVencimento(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Opções específicas por frequência */}
              {frequencia === 'SEMANAL' && (
                <div className="p-4 rounded-xl border-2 border-blue-100 bg-blue-50">
                  <label className="block text-sm font-medium text-blue-700 mb-3">
                    Dia da Semana para Cobrança
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {diasSemanaDisponiveis.map(dia => (
                      <button
                        key={dia.value}
                        onClick={() => alternarDiaSemanaCobranca(dia.value)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                          diasSemanaCobranca.includes(dia.value)
                            ? 'bg-blue-600 text-white'
                            : 'bg-white border border-blue-200 text-blue-700 hover:bg-blue-100'
                        }`}
                      >
                        {dia.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {frequencia === 'MENSAL' && (
                <div className="p-4 rounded-xl border-2 border-blue-100 bg-blue-50">
                  <label className="block text-sm font-medium text-blue-700 mb-3">
                    Dia do Mês para Vencimento
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(dia => (
                      <button
                        key={dia}
                        onClick={() => setDiaMesCobranca(dia)}
                        className={`w-10 h-10 rounded-lg text-sm font-medium transition-all ${
                          diaMesCobranca === dia
                            ? 'bg-blue-600 text-white'
                            : 'bg-white border border-blue-200 text-blue-700 hover:bg-blue-100'
                        }`}
                      >
                        {dia}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {frequencia === 'FLEXIVEL' && (
                <div className="p-4 rounded-xl border-2 border-purple-100 bg-purple-50">
                  <label className="block text-sm font-medium text-purple-700 mb-3">
                    Selecione os Dias do Mês para Cobrança
                  </label>
                  <div className="flex flex-wrap gap-2 mb-4">
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(dia => (
                      <button
                        key={dia}
                        onClick={() => toggleDiaFlexivel(dia)}
                        className={`w-10 h-10 rounded-lg text-sm font-medium transition-all ${
                          diasMesCobranca.includes(dia)
                            ? 'bg-purple-600 text-white'
                            : 'bg-white border border-purple-200 text-purple-700 hover:bg-purple-100'
                        }`}
                      >
                        {dia}
                      </button>
                    ))}
                  </div>
                  {diasMesCobranca.length > 0 && (
                    <p className="text-sm text-purple-600 mb-3">
                      Dias selecionados: <strong>{diasMesCobranca.join(', ')}</strong>
                    </p>
                  )}
                  <label className="flex items-center gap-3 p-3 bg-white rounded-lg border border-purple-200">
                    <input
                      type="checkbox"
                      checked={iniciarProximoMes}
                      onChange={(e) => setIniciarProximoMes(e.target.checked)}
                      className="w-5 h-5 text-purple-600 rounded focus:ring-purple-500"
                    />
                    <span className="text-sm text-purple-700">
                      Iniciar cobrança somente a partir do próximo mês
                    </span>
                  </label>
                </div>
              )}

              {/* Microseguro */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="flex items-center gap-3 mb-3">
                  <input
                    type="checkbox"
                    checked={temMicroseguro}
                    onChange={(e) => setTemMicroseguro(e.target.checked)}
                    className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500"
                  />
                  <span className="text-sm font-medium text-gray-700">Incluir Microseguro</span>
                </label>
                {temMicroseguro && (
                  <div className="relative mt-2">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={valorMicroseguro}
                      onChange={(e) => setValorMicroseguro(limitarCasas(e.target.value))}
                      placeholder="Valor do microseguro"
                      className="w-full pl-12 pr-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}
              </div>

              {/* Observações */}
              <div className="p-4 rounded-xl border-2 border-gray-200 bg-white">
                <label className="block text-sm font-medium text-gray-700 mb-2">Observações do Empréstimo</label>
                <textarea
                  value={observacoesEmprestimo}
                  onChange={(e) => setObservacoesEmprestimo(e.target.value)}
                  rows={2}
                  placeholder="Anotações sobre o empréstimo..."
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </div>
          )}

          {/* === TAB RESUMO === */}
          {activeTab === 'resumo' && (
            <div className="space-y-5">
              {/* Info Cliente */}
              <div className="p-5 rounded-xl bg-gray-50 border border-gray-200">
                <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  <User className="w-5 h-5 text-blue-600" />
                  {isNovoCliente ? 'Novo Cliente' : 'Cliente'}
                </h3>
                <div className="space-y-1 text-sm">
                  {cliente && (
                    <p className="text-gray-600">Código: <span className="font-mono font-medium">#{cliente.codigo_cliente}</span></p>
                  )}
                  <p className="text-gray-600">Nome: <span className="font-medium text-gray-900">{nome}</span></p>
                  {documento && <p className="text-gray-600">Documento: <span className="font-medium text-gray-900">{documento}</span></p>}
                  {telefoneCelular && <p className="text-gray-600">Celular: <span className="font-medium text-gray-900">{ddiCelular} {telefoneCelular}</span></p>}
                </div>
              </div>

              {/* Info Empréstimo */}
              <div className="p-5 rounded-xl bg-blue-50 border border-blue-200">
                <h3 className="font-semibold text-blue-900 mb-3 flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-blue-600" />
                  Empréstimo
                </h3>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-blue-600">Valor Principal</p>
                    <p className="font-bold text-blue-900 text-lg">
                      {moeda(valorPrincipalNum)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-600">Juros ({taxaJuros}%)</p>
                    <p className="font-bold text-blue-900 text-lg">
                      {moeda(valorJuros)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-600">Total a Pagar</p>
                    <p className="font-bold text-blue-900 text-lg">
                      {moeda(valorTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-600">Valor da Parcela</p>
                    <p className="font-bold text-blue-900 text-lg">
                      {moeda(valorParcela)}
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t border-blue-200 text-sm">
                  <p className="text-blue-700">
                    <strong>{numeroParcelas}x</strong> de <strong>{moeda(valorParcela)}</strong> • 
                    Frequência: <strong>{FREQUENCIAS.find(f => f.value === frequencia)?.label}</strong>
                  </p>
                  <p className="text-blue-600 mt-1">
                    1º Vencimento: <strong>{new Date(dataPrimeiroVencimento + 'T12:00:00').toLocaleDateString('pt-BR')}</strong>
                  </p>
                  {frequencia === 'SEMANAL' && (
                    <p className="text-blue-600">
                      {diasSemanaCobranca.length === 1 ? 'Dia' : 'Dias'}:{' '}
                      <strong>{diasSemanaCobranca.map(d => DIAS_SEMANA.find(x => x.value === d)?.label).join(', ')}</strong>
                    </p>
                  )}
                  {frequencia === 'MENSAL' && (
                    <p className="text-blue-600">Dia do mês: <strong>{diaMesCobranca}</strong></p>
                  )}
                  {frequencia === 'FLEXIVEL' && (
                    <p className="text-blue-600">Dias: <strong>{diasMesCobranca.join(', ')}</strong></p>
                  )}
                  {rotaSelecionada && (
                    <p className="text-blue-600">Rota: <strong>{rotaSelecionada.nome}</strong></p>
                  )}
                </div>
              </div>

              {/* Microseguro */}
              {temMicroseguro && valorMicroseguroNum > 0 && (
                <div className="p-5 rounded-xl bg-purple-50 border border-purple-200">
                  <h3 className="font-semibold text-purple-900 mb-2">Microseguro</h3>
                  <p className="text-2xl font-bold text-purple-700">
                    {moeda(valorMicroseguroNum)}
                  </p>
                </div>
              )}

              {/* Total Geral */}
              <div className="p-5 rounded-xl bg-green-50 border border-green-200">
                <h3 className="font-semibold text-green-900 mb-2">Total Geral</h3>
                <p className="text-3xl font-bold text-green-700">
                  {moeda((valorTotal + valorMicroseguroNum))}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-gray-200 bg-gray-50">
          <button
            onClick={() => {
              if (activeTab === 'emprestimo' && isNovoCliente) setActiveTab('cliente');
              else if (activeTab === 'resumo') setActiveTab('emprestimo');
              else onClose();
            }}
            className="flex items-center gap-2 px-4 py-2.5 text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            {activeTab === 'cliente' ? 'Cancelar' : 'Voltar'}
          </button>

          {activeTab === 'cliente' && (
            <button
              onClick={irParaEmprestimo}
              className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 font-medium"
            >
              Próximo
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {activeTab === 'emprestimo' && (
            <button
              onClick={irParaResumo}
              className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 font-medium"
            >
              Próximo
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {/* Dia aberto anterior ao hoje da rota: a venda fica com a data dele (12/10/2026) */}
          {activeTab === 'resumo' && (
            <AvisoDiaOperacional rotaId={rotaId} variante="linha" className="mx-3 flex-1 min-w-0" />
          )}
          {activeTab === 'resumo' && (
            <button
              onClick={handleSalvar}
              disabled={saving || !!pedidoEnviado || liquidacaoAberta === false || (!!cliente && (checandoTipo || tipoVenda === null))}
              title={liquidacaoAberta === false ? 'É necessário ter uma liquidação aberta nesta rota para registrar a venda'
                : (!!cliente && tipoVenda === null) ? 'Aguardando a leitura dos empréstimos do cliente nesta rota' : undefined}
              className="flex items-center gap-2 px-6 py-2.5 bg-green-600 text-white rounded-xl hover:bg-green-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  Confirmar Venda
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
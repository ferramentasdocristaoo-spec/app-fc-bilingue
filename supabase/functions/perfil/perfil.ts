// "Meu perfil" (01/01/2027, Jafé). Sem Deno: tudo chega por parâmetro (vitest).
// Quem é a pessoa: a CHAVE do aparelho (código confirmado no e-mail, função minha-assinatura). O e-mail digitado nunca vale.
// A foto fica em bucket privado, em <id da conta>/<sorteado>.jpg; o app recebe um link que vence em 1 hora.
import { limparJpeg, nomeValido, sugestaoDeNome, FOTO_MAX } from "../_shared/perfil.ts";

export const BUCKET = "perfil-fotos";
const LINK_S = 3600;

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any;
/** sb: serviço. chamador: cliente com a sessão de quem chamou (só as ações do Admin usam; o SQL confere a permissão). */
export interface Deps { sb: Supa; chamador: Supa }
export interface Resposta { status: number; corpo: Record<string, unknown> }
const falha = (status: number, erro: string): Resposta => ({ status, corpo: { ok: false, erro } });
const ok = (d: Record<string, unknown> = {}): Resposta => ({ status: 200, corpo: { ok: true, ...d } });

function bytesDe(b64: unknown): Uint8Array | null {
  if (typeof b64 !== "string" || b64.length > Math.ceil(FOTO_MAX / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  try { return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return null; }
}

async function linkDaFoto(sb: Supa, caminho: unknown): Promise<string | null> {
  if (typeof caminho !== "string" || !caminho) return null;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(caminho, LINK_S);
  return error ? null : data?.signedUrl ?? null;
}

/** Apaga do bucket as fotos trocadas, removidas ou de conta excluída. Se falhar, a fila continua lá para a próxima vez. */
export async function limparFotos(sb: Supa): Promise<number> {
  const { data, error } = await sb.rpc("fc_perfil_fila", {});
  const lista: string[] = Array.isArray(data) ? data : [];
  if (error || !lista.length) return 0;
  const r = await sb.storage.from(BUCKET).remove(lista);
  if (r.error) { console.error("[perfil] apagar fotos: erro do Storage"); return 0; }
  await sb.rpc("fc_perfil_fila_feita", { _caminhos: lista });
  return lista.length;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function atender(body: any, { sb, chamador }: Deps): Promise<Resposta> {
  const acao = body?.acao;
  // Sem chave de propósito: só apaga o que já está na fila para apagar (chamada pelo agendador do banco).
  if (acao === "limpar") return ok({ apagadas: await limparFotos(sb) });

  if (acao === "admin_ler" || acao === "admin_tirar_foto") {
    const { data, error } = await chamador.rpc(acao === "admin_ler" ? "admin_perfil" : "admin_perfil_tirar_foto", {
      _admin_email: String(body.admin_email ?? ""), _admin_password: String(body.admin_chave ?? ""), _email: String(body.email ?? ""),
    });
    if (error) return /unauthorized/i.test(error.message ?? "") ? falha(401, "acesso") : falha(503, "banco");
    if (acao === "admin_tirar_foto") { await limparFotos(sb); return ok(); }
    return ok({ nome: data?.nome ?? null, foto: await linkDaFoto(sb, data?.foto) });
  }

  const chave = body?.chave;
  if (typeof chave !== "string" || !/^[0-9a-f]{64}$/.test(chave)) return falha(401, "sessao");

  if (acao === "ler") {
    const { data, error } = await sb.rpc("fc_perfil_ler", { _chave: chave });
    if (error) return falha(503, "banco");
    if (!data) return falha(401, "sessao");
    return ok({ email: data.email, nome: data.nome ?? null, sugestao: data.nome ? "" : sugestaoDeNome(data.nome_compra), foto: await linkDaFoto(sb, data.foto) });
  }
  if (acao === "nome") {
    const nome = nomeValido(body.nome);
    if (!nome) return falha(400, "nome");
    const { data, error } = await sb.rpc("fc_perfil_nome", { _chave: chave, _nome: nome });
    if (error) return falha(503, "banco");
    return data === true ? ok({ nome }) : falha(401, "sessao");
  }
  if (acao === "foto") {
    const bytes = bytesDe(body.foto), limpa = bytes && limparJpeg(bytes);
    if (!limpa) return falha(400, "foto");
    // O caminho nasce na fila de apagar (1 h): se algo falhar no meio, nenhum arquivo fica esquecido.
    const aberta = await sb.rpc("fc_perfil_foto_abrir", { _chave: chave });
    if (aberta.error) return falha(503, "banco");
    if (!aberta.data?.caminho) return aberta.data?.motivo === "limite" ? falha(429, "limite") : falha(401, "sessao");
    const caminho: string = aberta.data.caminho;
    const up = await sb.storage.from(BUCKET).upload(caminho, limpa, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
    if (up.error) { console.error("[perfil] guardar foto: erro do Storage"); return falha(503, "banco"); }
    const g = await sb.rpc("fc_perfil_foto_gravar", { _chave: chave, _caminho: caminho });
    if (g.error || g.data !== true) return falha(503, "banco");
    await limparFotos(sb);
    return ok({ foto: await linkDaFoto(sb, caminho) });
  }
  if (acao === "tirar_foto") {
    const { data, error } = await sb.rpc("fc_perfil_foto_gravar", { _chave: chave, _caminho: null });
    if (error) return falha(503, "banco");
    if (data !== true) return falha(401, "sessao");
    await limparFotos(sb);
    return ok();
  }
  return falha(400, "acao");
}

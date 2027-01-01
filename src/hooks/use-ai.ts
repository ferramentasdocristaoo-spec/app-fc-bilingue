import { useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { chaveDoDispositivo } from "@/lib/aparelho";
import { CONFERIR } from "@/lib/minha-assinatura";
import { iniciarTrabalho } from "@/lib/atualizacao";
import { ACAO_DA_IA, registrarUso } from "@/lib/uso";

type AiAction = "gerar-esboco" | "raio-x" | "devocional" | "garimpo" | "nomes";

export function useAi() {
  const { i18n } = useTranslation();
  const [loading, setLoading] = useState(false);
  // Falha fica no estado: a própria tela mostra o aviso com "tentar de novo", junto do pedido.
  const [failed, setFailed] = useState(false);

  const callAi = async (action: AiAction, payload: Record<string, string>) => {
    setLoading(true);
    setFailed(false);
    const terminar = iniciarTrabalho();
    try {
      const aparelho = chaveDoDispositivo();
      const { data, error } = await supabase.functions.invoke("ai-assistant", {
        body: { action, payload: { ...payload, lang: i18n.language }, ...(aparelho ? { aparelho } : {}) },
      });
      // Este dispositivo foi desconectado: o login confere de novo e explica na tela de entrada.
      if (data?.error === "aparelho" || data?.error === "acesso") window.dispatchEvent(new Event(CONFERIR));

      // Resposta sem conteúdo também é falha: sem isto a tela ficava em branco, sem aviso.
      if (error || data?.error || !data?.result) {
        setFailed(true);
        return null;
      }

      // Só QUE foi gerado (e se a IA gerou na hora ou veio do cache), nunca o pedido nem a resposta.
      const acaoUso = ACAO_DA_IA[action];
      if (acaoUso) registrarUso(acaoUso, { iaGerada: data.cacheHit !== true });
      return data.result;
    } catch {
      setFailed(true);
      return null;
    } finally {
      terminar();
      setLoading(false);
    }
  };

  return { callAi, loading, failed };
}

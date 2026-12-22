// Proxy transparente: app.ferramentadocristao.com -> app-fc-bilingue.pages.dev
// Mantém caminho, query, método, corpo e headers; redirects voltam ao navegador como vieram
// (redirect: "manual"); nada de cache extra aqui (o cache é o do próprio Pages).
export default {
  async fetch(request, env) {
    const origem = new URL(env.ORIGEM);
    const url = new URL(request.url);
    const publico = url.origin;
    url.protocol = origem.protocol;
    url.host = origem.host;

    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set("x-forwarded-host", new URL(request.url).host);

    const resposta = await fetch(url.toString(), {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    });

    // Redirect absoluto para o pages.dev volta para o domínio público.
    const local = resposta.headers.get("location");
    if (local && local.startsWith(origem.origin)) {
      const h = new Headers(resposta.headers);
      h.set("location", publico + local.slice(origem.origin.length));
      return new Response(resposta.body, { status: resposta.status, statusText: resposta.statusText, headers: h });
    }
    return resposta;
  },
};

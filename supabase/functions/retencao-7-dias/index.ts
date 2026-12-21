// Endpoint legado mantido apenas por compatibilidade.
// V3.1.1: nenhuma consulta, exclusão de registros ou remoção de fotos.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
Deno.serve((req: Request): Response => {
  if (req.method !== "POST") return new Response("Method not allowed", {status: 405});
  const expected = Deno.env.get("CRON_SECRET");
  if (!expected || req.headers.get("x-cron-secret") !== expected)
    return new Response("Unauthorized", {status: 401});
  return Response.json({ok:true, enabled:false, removed:0, photos:0, batches:0,
    message:"Retenção operacional desativada. Histórico preservado."});
});

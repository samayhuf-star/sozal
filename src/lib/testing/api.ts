/** Test-only: the stand-in for API authentication. Every request is a signed-in caller who may use every brand. */
export const openApiAuth = {
  corsPreflight: () => new Response(),
  jsonOk: (data: Record<string, unknown>, status = 200) => Response.json({ ok: true, ...data }, { status }),
  jsonError: (error: string, status: number) => Response.json({ ok: false, error }, { status }),
  requireApiAuth: async () => ({ principal: { source: "env" } }),
  workspaceScope: (_principal: unknown, id: string) => id,
  workspaceFilter: () => ({ ids: null }),
  workspaceWhere: () => ({}),
};

export const postJson = (body: unknown) => new Request("http://test.local/api", { method: "POST", body: JSON.stringify(body) });

import type { NextRequest } from "next/server";
import { destinationRepository } from "@/features/destinations/repository";
import { ApiError, handler, json } from "@/lib/api/http";

export const GET = handler(async (_request: NextRequest, ctx: RouteContext<"/api/destinations/[slug]">) => {
  const { slug } = await ctx.params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) throw new ApiError(400, "Invalid slug");
  const detail = await destinationRepository.detail(slug);
  if (!detail) throw new ApiError(404, `No destination called "${slug}"`);
  return json(detail, { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=86400" } });
});

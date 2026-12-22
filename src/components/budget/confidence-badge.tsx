import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import type { PriceConfidence } from "@/types/domain";

const COPY: Record<PriceConfidence, { label: string; tone: "live" | "estimate" | "user"; help: string }> = {
  verified: { label: "Verified", tone: "live", help: "Price returned by a provider for this specific booking or connection." },
  estimate: { label: "Estimate", tone: "estimate", help: "Approximate guidance for planning. Check the operator for current prices." },
  user: { label: "Your entry", tone: "user", help: "An amount you entered." },
};

export function ConfidenceBadge({ confidence }: { confidence: PriceConfidence }) {
  const c = COPY[confidence];
  return (
    <Tooltip content={c.help}>
      <span tabIndex={0} className="inline-flex">
        <Badge tone={c.tone}>{c.label}</Badge>
      </span>
    </Tooltip>
  );
}

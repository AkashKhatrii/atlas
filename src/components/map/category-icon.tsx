import {
  Building,
  Building2,
  Castle,
  House,
  Landmark,
  Mountain,
  Telescope,
  TreePalm,
  TreePine,
  WavesHorizontal,
  type LucideProps,
} from "lucide-react";
import type { Category, SettlementType } from "@/types/domain";

const ICONS = {
  city: Building,
  beach: TreePalm,
  nature: TreePine,
  mountain: Mountain,
  lake: WavesHorizontal,
  museum: Landmark,
  landmark: Castle,
  viewpoint: Telescope,
} satisfies Record<Category, unknown>;

const SETTLEMENT_ICONS = { city: Building2, town: Building, village: House } satisfies Record<SettlementType, unknown>;

export function CategoryIcon({
  category,
  settlementType,
  ...props
}: { category: Category; settlementType?: SettlementType } & LucideProps) {
  const Icon = category === "city" && settlementType ? SETTLEMENT_ICONS[settlementType] : ICONS[category];
  return <Icon aria-hidden {...props} />;
}

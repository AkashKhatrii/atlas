import type { Metadata } from "next";
import { Suspense } from "react";
import { GuidedStart } from "@/components/start/guided-start";

export const metadata: Metadata = { title: "Plan a trip" };

export default function StartPage() {
  return (
    <Suspense>
      <GuidedStart />
    </Suspense>
  );
}

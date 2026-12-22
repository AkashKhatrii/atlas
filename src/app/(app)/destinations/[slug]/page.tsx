import { ArrowLeft, Map as MapIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DestinationDetail } from "@/components/destinations/destination-detail";
import { Button } from "@/components/ui/button";
import { listPlaces } from "@/features/destinations/catalog";
import { destinationRepository } from "@/features/destinations/repository";

export function generateStaticParams() {
  return listPlaces().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/destinations/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const detail = await destinationRepository.detail(slug);
  if (!detail) return { title: "Not found" };
  return {
    title: detail.place.name,
    description: detail.place.summary,
    openGraph: detail.place.media[0] ? { images: [{ url: detail.place.media[0].url }] } : undefined,
  };
}

async function Detail({ params }: { params: PageProps<"/destinations/[slug]">["params"] }) {
  const { slug } = await params;
  const detail = await destinationRepository.detail(slug);
  if (!detail) notFound();
  return (
    <DestinationDetail
      detail={detail}
      variant="page"
      headerActions={
        <Button asChild variant="ghost">
          <Link href={`/explore?place=${detail.place.slug}`}>
            <MapIcon /> Show on map
          </Link>
        </Button>
      }
    />
  );
}

export default function DestinationPage({ params }: PageProps<"/destinations/[slug]">) {
  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-5xl px-4 pb-28 pt-5 md:px-8 md:pt-8">
        <Link href="/destinations" className="mb-4 inline-flex items-center gap-1 text-[12.5px] font-semibold text-muted hover:text-pine">
          <ArrowLeft className="size-3.5" /> All destinations
        </Link>
        <Suspense fallback={<div className="h-[52vh] animate-pulse rounded-2xl bg-sage-50" />}>
          <Detail params={params} />
        </Suspense>
      </div>
    </div>
  );
}

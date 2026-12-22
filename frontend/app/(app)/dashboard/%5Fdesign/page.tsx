import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { DesignGallery } from "@/components/design-gallery/DesignGallery";

// The folder is "%5Fdesign" so the URL is /dashboard/_design (a plain
// "_design" folder would be a private, non-routable folder in the App Router).

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

/** Dev-only gallery of every primitive in every state, in both themes. */
export default function DesignGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignGallery />;
}

import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { MascotGallery } from "@/components/mascot/MascotGallery";

// "%5Fmascot" so the URL is /dashboard/_mascot (a plain "_mascot" folder is private in the App Router).

export const metadata: Metadata = {
  title: "Mascot",
  robots: { index: false, follow: false },
};

/** Dev-only gallery of the mascot's states and montages. */
export default function MascotGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MascotGallery />;
}

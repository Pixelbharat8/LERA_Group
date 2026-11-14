"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// This used to be a separate editor that saved hero_title / hero_subtitle / hero_cta_text /
// hero_cta_link / hero_background_image under CMS category "hero". No public page reads that
// category, so nothing saved here ever appeared on the site. The homepage hero is edited in the
// Home Page editor (Hero tab), which writes the keys the homepage reads.
const HOME_EDITOR = "/dashboard/superadmin/public-website/home";

export default function HeroEditorPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(HOME_EDITOR);
  }, [router]);
  return (
    <div className="min-h-[400px] flex flex-col items-center justify-center gap-3 text-gray-500">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      <p>
        The hero section is edited in the{" "}
        <Link href={HOME_EDITOR} className="text-blue-600 hover:underline">Home Page editor</Link>.
      </p>
    </div>
  );
}

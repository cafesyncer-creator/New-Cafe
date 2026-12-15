'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, ArrowLeft } from 'lucide-react';

/**
 * Fallback handler for static export (Cloudflare Pages).
 * When a user directly opens or refreshes a dynamic route created after build time
 * (e.g. /master/brands/<new-id>/theme/ or /master/brands/<new-id>/),
 * transparently forward them to the query-based static route.
 */
export default function MasterNotFoundPage() {
  const router = useRouter();
  const [isRedirecting, setIsRedirecting] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pathname = window.location.pathname;

    // Match /master/brands/<id>/theme or /master/brands/<id>/theme/
    const themeMatch = pathname.match(/^\/master\/brands\/([^/]+)\/theme\/?$/);
    if (themeMatch && !['_placeholder', 'theme', 'detail'].includes(themeMatch[1])) {
      router.replace(`/master/brands/theme/?id=${encodeURIComponent(themeMatch[1])}`);
      return;
    }

    // Match /master/brands/<id> or /master/brands/<id>/
    const detailMatch = pathname.match(/^\/master\/brands\/([^/]+)\/?$/);
    if (detailMatch && !['_placeholder', 'theme', 'detail'].includes(detailMatch[1])) {
      router.replace(`/master/brands/detail/?id=${encodeURIComponent(detailMatch[1])}`);
      return;
    }

    // Match /login/<slug> or /login/<slug>/
    const loginMatch = pathname.match(/^\/login\/([^/]+)\/?$/);
    if (loginMatch && loginMatch[1] !== '_placeholder') {
      router.replace('/login/');
      return;
    }

    setIsRedirecting(false);
  }, [router]);

  if (isRedirecting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#EFE8E1] text-[#3E2723]">
        <Loader2 className="h-8 w-8 animate-spin text-[#8D5B4C]" />
        <p className="text-xs font-medium text-[#6D4C41]">Loading workspace...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#EFE8E1] text-[#3E2723] p-6 text-center">
      <div className="flex items-center gap-4">
        <span className="text-2xl font-semibold pr-4 border-r border-[#C8B29B]">404</span>
        <span className="text-sm text-[#6D4C41]">This page could not be found.</span>
      </div>
      <Link
        href="/master/"
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#5D4037] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4E342E] transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Master Dashboard</span>
      </Link>
    </div>
  );
}

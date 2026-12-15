'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, ArrowLeft } from 'lucide-react';

/**
 * Fallback handler for static export (Cloudflare Pages).
 * Forwards dynamic routes created after build time (e.g. /admin/shops/<id>/)
 * to their canonical query-based static route.
 */
export default function AdminNotFoundPage() {
  const router = useRouter();
  const [isRedirecting, setIsRedirecting] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pathname = window.location.pathname;

    const shopMatch = pathname.match(/^\/admin\/shops\/([^/]+)\/?$/);
    if (shopMatch && !['_placeholder', 'detail'].includes(shopMatch[1])) {
      router.replace(`/admin/shops/detail/?id=${encodeURIComponent(shopMatch[1])}`);
      return;
    }

    const loginMatch = pathname.match(/^\/login\/([^/]+)\/?$/);
    if (loginMatch && loginMatch[1] !== '_placeholder') {
      router.replace('/login/');
      return;
    }

    setIsRedirecting(false);
  }, [router]);

  if (isRedirecting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 text-slate-800">
        <Loader2 className="h-8 w-8 animate-spin text-orange-600" />
        <p className="text-xs font-medium text-slate-500">Loading workspace...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 text-slate-800 p-6 text-center">
      <div className="flex items-center gap-4">
        <span className="text-2xl font-semibold pr-4 border-r border-slate-300">404</span>
        <span className="text-sm text-slate-500">This page could not be found.</span>
      </div>
      <Link
        href="/admin/"
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Admin Dashboard</span>
      </Link>
    </div>
  );
}

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      router.replace(data.session ? '/master/' : '/login/');
    }).catch(() => {
      if (active) router.replace('/login/');
    });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-[#EFE8E1] text-[#3E2723] flex items-center justify-center p-4">
      <span className="text-xs text-[#6D4C41]">Loading CafeSync Master...</span>
    </div>
  );
}

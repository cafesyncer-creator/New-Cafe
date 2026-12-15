import React, { Suspense } from 'react';
import { ShopDetailClient } from '../[id]/shop-detail-client';

export default function AdminShopDetailQueryPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 flex items-center justify-center text-slate-500 text-sm">
          Loading outlet data...
        </div>
      }
    >
      <ShopDetailClient />
    </Suspense>
  );
}

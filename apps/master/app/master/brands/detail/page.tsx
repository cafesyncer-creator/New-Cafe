import React, { Suspense } from 'react';
import { BrandDetailClient } from '../[id]/brand-detail-client';

export default function BrandDetailQueryPage() {
  return (
    <Suspense fallback={null}>
      <BrandDetailClient />
    </Suspense>
  );
}

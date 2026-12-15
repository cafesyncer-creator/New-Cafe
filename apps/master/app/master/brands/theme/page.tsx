import React, { Suspense } from 'react';
import { ThemeStudioPageClient } from '../[id]/theme/theme-studio-client-page';

export default function BrandThemeQueryPage() {
  return (
    <Suspense fallback={null}>
      <ThemeStudioPageClient />
    </Suspense>
  );
}

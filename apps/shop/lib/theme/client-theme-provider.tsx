'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { buildBrandCssVariables } from '@/lib/theme/css-vars';
import { buildDefaultBrandSettings } from '@/lib/theme/presets';
import { DEMO_BRAND, DEMO_BRANDS } from '@/lib/demo-data';
import type { BrandSettings, ThemeMode } from '@/lib/theme/types';
import { useAuth } from '@/lib/auth-context';
import { subscribeRealtimeTables } from '@/lib/supabase/realtime';

interface ClientThemeContextType {
  settings: BrandSettings;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  brandName: string;
}

const defaultSettings = buildDefaultBrandSettings({
  id: 'neutral',
  name: 'CafeSync',
  primary_color: '#ea580c',
  secondary_color: '#9a3412',
});

const ClientThemeContext = createContext<ClientThemeContextType>({
  settings: defaultSettings,
  mode: 'light',
  setMode: () => {},
  brandName: 'CafeSync',
});

export function ClientThemeProvider({
  children,
  initialSlug,
}: {
  children: React.ReactNode;
  initialSlug?: string;
}) {
  const { brand } = useAuth();
  const activeSlug = brand?.slug || initialSlug || '';

  const [settings, setSettings] = useState<BrandSettings>(() => {
    if (typeof window !== 'undefined' && activeSlug) {
      try {
        const cached = localStorage.getItem(`cafesync_theme_${activeSlug}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.settings) return parsed.settings;
        }
      } catch {}
    }
    return defaultSettings;
  });

  const [mode, setModeState] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined' && activeSlug) {
      try {
        const cached = localStorage.getItem(`cafesync_theme_${activeSlug}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.mode) return parsed.mode;
        }
      } catch {}
    }
    return settings.default_mode || 'light';
  });

  const applyThemeToDOM = useCallback((brandSettings: BrandSettings, currentMode: ThemeMode, brandDisplayName: string) => {
    if (typeof window === 'undefined') return;

    try {
      const root = document.documentElement;
      const cssVars = buildBrandCssVariables(brandSettings, currentMode);

      for (const [key, val] of Object.entries(cssVars)) {
        root.style.setProperty(key, val);
      }

      if (currentMode === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }

      // Title & favicon
      if (brandDisplayName) {
        document.title = `${brandDisplayName} | CafeSync Shop`;
      }

      if (brandSettings.icon_url || brandSettings.logo_url) {
        const iconHref = brandSettings.icon_url || brandSettings.logo_url;
        let favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (!favicon) {
          favicon = document.createElement('link');
          favicon.rel = 'icon';
          document.head.appendChild(favicon);
        }
        favicon.href = iconHref || '/favicon.ico';
      }

      // Theme-color meta tag
      let metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!metaTheme) {
        metaTheme = document.createElement('meta');
        metaTheme.name = 'theme-color';
        document.head.appendChild(metaTheme);
      }
      metaTheme.content = brandSettings.primary_color;

      // PWA Manifest Blob URL
      const manifestData = {
        name: `${brandDisplayName} - CafeSync`,
        short_name: brandDisplayName,
        start_url: '/',
        display: 'standalone',
        background_color: currentMode === 'dark' ? '#0b1120' : '#ffffff',
        theme_color: brandSettings.primary_color,
        icons: [
          {
            src: brandSettings.icon_url || brandSettings.logo_url || '/favicon.ico',
            sizes: '192x192 512x512',
            type: 'image/png',
          },
        ],
      };

      const manifestBlob = new Blob([JSON.stringify(manifestData)], {
        type: 'application/manifest+json',
      });
      const manifestUrl = URL.createObjectURL(manifestBlob);

      let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      if (!manifestLink) {
        manifestLink = document.createElement('link');
        manifestLink.rel = 'manifest';
        document.head.appendChild(manifestLink);
      }
      manifestLink.href = manifestUrl;

      // Cache in localStorage
      if (activeSlug) {
        localStorage.setItem(
          `cafesync_theme_${activeSlug}`,
          JSON.stringify({
            settings: brandSettings,
            mode: currentMode,
            cssVars,
            brandName: brandDisplayName,
          })
        );
        localStorage.setItem('cafesync_current_brand_slug', activeSlug);
      }
    } catch (e) {
      console.warn('Error applying theme to DOM:', e);
    }
  }, [activeSlug]);

  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    return subscribeRealtimeTables(['brands', 'brand_settings'], () => {
      setThemeRevision((r) => r + 1);
    });
  }, []);

  // Load and refresh brand theme
  useEffect(() => {
    let isMounted = true;

    async function fetchBrandTheme() {
      if (!brand?.id && !initialSlug) {
        return;
      }

      if (brand?.id && isMounted) {
        const immediateSettings = buildDefaultBrandSettings({
          id: brand.id,
          name: brand.name,
          logo_url: brand.logo_url || null,
          primary_color: brand.primary_color || '#ea580c',
          secondary_color: brand.secondary_color || '#9a3412',
        });
        setSettings((prev) => (prev.brand_id === brand.id ? prev : immediateSettings));
      }

      try {
        if (brand?.id) {
          const { data: bs, error: bsErr } = await (supabase as any)
            .from('brand_settings')
            .select('*')
            .eq('brand_id', brand.id)
            .maybeSingle();

          if (!bsErr && isMounted) {
            const base = buildDefaultBrandSettings({
              id: brand.id,
              name: brand.name,
              logo_url: brand.logo_url || null,
              primary_color: brand.primary_color || '#ea580c',
              secondary_color: brand.secondary_color || '#9a3412',
            });
            const loadedSettings: BrandSettings = bs
              ? {
                  ...base,
                  ...bs,
                  brand_id: brand.id,
                  display_name: bs.display_name || brand.name,
                  primary_color: bs.primary_color || brand.primary_color || base.primary_color,
                  secondary_color: bs.secondary_color || brand.secondary_color || base.secondary_color,
                  logo_url: bs.logo_url ?? brand.logo_url ?? null,
                }
              : base;

            setSettings(loadedSettings);
            const effective = mode || loadedSettings.default_mode || 'light';
            applyThemeToDOM(loadedSettings, effective, loadedSettings.display_name || brand.name);
          }
          return;
        }

        if (initialSlug) {
          const { data, error } = await supabase.rpc('get_public_brand_theme', {
            p_slug: initialSlug,
          });

          if (!error && data && isMounted) {
            const row = (Array.isArray(data) ? data[0] : data) as any;
            if (row && (!row.slug || row.slug.toLowerCase() === initialSlug.toLowerCase())) {
              const loadedSettings: BrandSettings = {
                ...defaultSettings,
                brand_id: row.brand_id || defaultSettings.brand_id,
                display_name: row.display_name || row.brand_name || defaultSettings.display_name,
                tagline: row.tagline || defaultSettings.tagline,
                welcome_message: row.welcome_message || defaultSettings.welcome_message,
                primary_color: row.primary_color || defaultSettings.primary_color,
                secondary_color: row.secondary_color || defaultSettings.secondary_color,
                accent_color: row.accent_color || defaultSettings.accent_color,
                radius: (row.radius as any) || defaultSettings.radius,
                sidebar_style: (row.sidebar_style as any) || defaultSettings.sidebar_style,
                density: (row.density as any) || defaultSettings.density,
                default_mode: (row.default_mode as any) || defaultSettings.default_mode,
                allow_user_mode_switch: true,
                font_family: (row.font_family as any) || defaultSettings.font_family,
                logo_url: row.logo_url || defaultSettings.logo_url,
                logo_dark_url: row.logo_dark_url || defaultSettings.logo_dark_url,
                icon_url: row.icon_url || defaultSettings.icon_url,
                login_bg_url: row.login_bg_url || defaultSettings.login_bg_url,
                login_bg_color: row.login_bg_color || defaultSettings.login_bg_color,
                login_layout: (row.login_layout as any) || defaultSettings.login_layout,
                login_logo_size: (row.login_logo_size as any) || defaultSettings.login_logo_size,
                updated_at: new Date().toISOString(),
              };

              setSettings(loadedSettings);
              const effective = mode || loadedSettings.default_mode || 'light';
              applyThemeToDOM(loadedSettings, effective, row.display_name || row.brand_name || 'CafeSync');
            }
          }
        }
      } catch (err) {
        console.warn('Background theme refresh warning:', err);
      }
    }

    fetchBrandTheme();

    return () => {
      isMounted = false;
    };
  }, [activeSlug, initialSlug, brand, mode, applyThemeToDOM, themeRevision]);

  const setMode = (newMode: ThemeMode) => {
    setModeState(newMode);
    applyThemeToDOM(settings, newMode, settings.display_name || 'CafeSync');
  };

  return (
    <ClientThemeContext.Provider
      value={{
        settings,
        mode,
        setMode,
        brandName: settings.display_name || 'CafeSync',
      }}
    >
      {children}
    </ClientThemeContext.Provider>
  );
}

export function useClientTheme() {
  return useContext(ClientThemeContext);
}


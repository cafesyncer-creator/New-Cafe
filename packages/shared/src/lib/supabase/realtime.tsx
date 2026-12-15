'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from './config';
import { UserRole } from './types';

export const REALTIME_EVENT_NAME = 'cafesync:realtime';

const WATCHED_TABLES = [
  'brands',
  'brand_settings',
  'shops',
  'profiles',
  'items',
  'payment_modes',
  'employees',
  'transactions',
  'month_openings',
  'daily_summary',
  'salary_records',
  'assets',
  'asset_service_logs',
  'item_requests',
  'audit_log',
  'backup_log',
  'removal_log',
  'import_batches',
] as const;

export type WatchedTable = (typeof WATCHED_TABLES)[number];

const TABLE_QUERY_KEYS: Record<string, string[][]> = {
  brands: [
    ['master-dashboard'],
    ['master-brands'],
    ['master-brand-detail'],
    ['master-theme-studio'],
    ['master-backup-data'],
    ['admin-dashboard'],
  ],
  brand_settings: [
    ['master-theme-studio'],
    ['master-brand-detail'],
    ['master-dashboard'],
  ],
  shops: [
    ['master-dashboard'],
    ['master-brands'],
    ['master-brand-detail'],
    ['master-backup-data'],
    ['admin-dashboard'],
    ['admin-shops'],
    ['admin-shop-detail'],
    ['admin-users'],
    ['admin-items-modes'],
    ['admin-employees'],
    ['admin-assets'],
    ['admin-import-shops'],
    ['admin-reports-shops'],
    ['admin-settings-shops'],
  ],
  profiles: [
    ['master-dashboard'],
    ['master-brands'],
    ['master-brand-detail'],
    ['admin-dashboard'],
    ['admin-shops'],
    ['admin-users'],
  ],
  items: [
    ['admin-items-modes'],
    ['shop-items'],
    ['shop-daily-register'],
  ],
  payment_modes: [
    ['admin-items-modes'],
    ['shop-daily-register'],
  ],
  item_requests: [
    ['admin-items-modes'],
    ['shop-items'],
  ],
  employees: [
    ['admin-employees'],
    ['admin-shop-detail'],
    ['staff-salary'],
    ['shop-daily-register'],
  ],
  salary_records: [
    ['admin-employees'],
    ['admin-shop-detail'],
    ['staff-salary'],
  ],
  assets: [
    ['admin-assets'],
    ['admin-shop-detail'],
    ['shop-assets'],
  ],
  asset_service_logs: [
    ['admin-assets'],
    ['admin-shop-detail'],
    ['shop-assets'],
  ],
  transactions: [
    ['master-dashboard'],
    ['master-brand-detail'],
    ['admin-dashboard'],
    ['admin-shops'],
    ['admin-shop-detail'],
    ['shop-daily-register'],
    ['shop-summary'],
    ['staff-salary'],
  ],
  daily_summary: [
    ['master-dashboard'],
    ['master-brand-detail'],
    ['admin-dashboard'],
    ['admin-shops'],
    ['admin-shop-detail'],
    ['shop-daily-register'],
    ['shop-summary'],
  ],
  month_openings: [
    ['admin-dashboard'],
    ['admin-shop-detail'],
    ['admin-settings-shops'],
    ['shop-daily-register'],
    ['shop-summary'],
  ],
  audit_log: [
    ['master-audit-logs'],
  ],
  backup_log: [
    ['master-backup-data'],
    ['master-dashboard'],
  ],
  removal_log: [
    ['master-backup-data'],
  ],
  import_batches: [
    ['master-backup-data'],
  ],
};

export function subscribeRealtimeTables(
  tables: string[],
  callback: (changedTables: string[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const targetSet = new Set(tables);
  const handler = (e: Event) => {
    const custom = e as CustomEvent<{ tables?: string[] }>;
    const changed = custom.detail?.tables || [];
    if (changed.some((t) => targetSet.has(t))) {
      callback(changed);
    }
  };
  window.addEventListener(REALTIME_EVENT_NAME, handler);
  return () => {
    window.removeEventListener(REALTIME_EVENT_NAME, handler);
  };
}

interface RealtimeSyncBridgeProps {
  supabaseClient: any;
  role?: UserRole | null;
  userId?: string | null;
  brandId?: string | null;
  shopId?: string | null;
  onAuthContextChanged?: () => void;
}

export function RealtimeSyncBridge({
  supabaseClient,
  role,
  userId,
  brandId,
  shopId,
  onAuthContextChanged,
}: RealtimeSyncBridgeProps) {
  const queryClient = useQueryClient();
  const authCallbackRef = useRef(onAuthContextChanged);
  authCallbackRef.current = onAuthContextChanged;

  useEffect(() => {
    if (!isSupabaseConfigured() || !userId || !supabaseClient?.channel) {
      return;
    }

    const pendingTables = new Set<string>();
    let pendingAuthRefresh = false;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      flushTimer = null;
      if (pendingTables.size === 0) return;

      const tables = Array.from(pendingTables);
      pendingTables.clear();

      const seenKeys = new Set<string>();
      tables.forEach((tbl) => {
        const keys = TABLE_QUERY_KEYS[tbl] || [];
        keys.forEach((qk) => {
          const serialized = qk.join(':');
          if (!seenKeys.has(serialized)) {
            seenKeys.add(serialized);
            queryClient.invalidateQueries({ queryKey: qk });
          }
        });
      });

      if (pendingAuthRefresh) {
        pendingAuthRefresh = false;
        authCallbackRef.current?.();
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(REALTIME_EVENT_NAME, { detail: { tables } })
        );
      }
    };

    const scheduleFlush = (table: string, payload: any) => {
      pendingTables.add(table);

      const rec = (payload?.new || payload?.old || {}) as Record<string, any>;
      if (
        (table === 'profiles' && rec.id === userId) ||
        (table === 'brands' && (!brandId || rec.id === brandId)) ||
        (table === 'shops' && (!shopId || rec.id === shopId))
      ) {
        pendingAuthRefresh = true;
      }

      if (!flushTimer) {
        flushTimer = setTimeout(flush, 80);
      }
    };

    const channelName = `cafesync-rt-${role || 'user'}-${brandId || 'all'}-${shopId || 'all'}`;
    let channel = supabaseClient.channel(channelName);

    const tablesForRole: readonly WatchedTable[] =
      role === 'manager'
        ? [
            'brands',
            'brand_settings',
            'shops',
            'profiles',
            'items',
            'payment_modes',
            'employees',
            'transactions',
            'month_openings',
            'daily_summary',
            'salary_records',
            'assets',
            'asset_service_logs',
            'item_requests',
          ]
        : role === 'admin'
        ? [
            'brands',
            'brand_settings',
            'shops',
            'profiles',
            'items',
            'payment_modes',
            'employees',
            'transactions',
            'month_openings',
            'daily_summary',
            'salary_records',
            'assets',
            'asset_service_logs',
            'item_requests',
            'audit_log',
            'import_batches',
          ]
        : WATCHED_TABLES;

    tablesForRole.forEach((table) => {
      let filter: string | undefined;
      if (role === 'admin' && brandId) {
        if (
          table === 'brand_settings' ||
          table === 'shops' ||
          table === 'profiles' ||
          table === 'items' ||
          table === 'payment_modes' ||
          table === 'employees' ||
          table === 'transactions' ||
          table === 'assets'
        ) {
          filter = `brand_id=eq.${brandId}`;
        } else if (table === 'brands') {
          filter = `id=eq.${brandId}`;
        }
      } else if (role === 'manager' && shopId) {
        if (
          table === 'transactions' ||
          table === 'month_openings' ||
          table === 'daily_summary' ||
          table === 'salary_records' ||
          table === 'employees' ||
          table === 'assets' ||
          table === 'item_requests'
        ) {
          filter = `shop_id=eq.${shopId}`;
        } else if (table === 'shops') {
          filter = `id=eq.${shopId}`;
        } else if (table === 'brands' && brandId) {
          filter = `id=eq.${brandId}`;
        } else if (table === 'brand_settings' && brandId) {
          filter = `brand_id=eq.${brandId}`;
        } else if ((table === 'items' || table === 'payment_modes') && brandId) {
          filter = `brand_id=eq.${brandId}`;
        }
      }

      channel = channel.on(
        'postgres_changes',
        filter
          ? { event: '*', schema: 'public', table, filter }
          : { event: '*', schema: 'public', table },
        (payload: any) => scheduleFlush(table, payload)
      );
    });

    channel.subscribe();

    return () => {
      if (flushTimer) clearTimeout(flushTimer);
      supabaseClient.removeChannel(channel);
    };
  }, [supabaseClient, role, userId, brandId, shopId, queryClient]);

  return null;
}

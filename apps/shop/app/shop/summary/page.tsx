'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { SharedAppLayout } from '@/components/shared/layout-wrapper';
import { MonthSummaryView, DaySummaryRow, PaymentModeShare, ExpenseCategoryShare } from '@/components/shop/month-summary-view';
import { supabase } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { getCurrentMonthKolkata, getPreviousMonth, getNextMonth, formatDisplayMonth, getMonthBounds } from '@/lib/calculations/dates';
import { calculatePeriodSummary } from '@/lib/calculations/financials';
import { CalendarCheck, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

function ShopMonthSummaryContent() {
  const { profile, shop, brand } = useAuth();
  const searchParams = useSearchParams();

  const currentMonth = getCurrentMonthKolkata();
  const selectedMonth = searchParams.get('month') || currentMonth;
  const prevMonth = getPreviousMonth(selectedMonth);
  const nextMonth = getNextMonth(selectedMonth);
  const bounds = getMonthBounds(selectedMonth);

  const isLive = isSupabaseConfigured();
  const shopId = profile?.shop_id || shop?.id;

  const { data, isLoading } = useQuery({
    queryKey: ['shop-summary', shopId, selectedMonth],
    queryFn: async () => {
      const [monthOpeningRes, dailyRes, monthTxnsRes] = await Promise.all([
        shopId
          ? supabase
              .from('month_openings')
              .select('opening_balance')
              .eq('shop_id', shopId)
              .eq('month', selectedMonth)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        shopId
          ? supabase
              .from('daily_summary')
              .select('summary_date, opening, income, expense, closing')
              .eq('shop_id', shopId)
              .gte('summary_date', bounds.start)
              .lte('summary_date', bounds.end)
              .order('summary_date', { ascending: true })
          : Promise.resolve({ data: null }),
        shopId
          ? supabase
              .from('transactions')
              .select('kind, amount, item_name_snapshot, mode_name_snapshot')
              .eq('shop_id', shopId)
              .gte('txn_date', bounds.start)
              .lte('txn_date', bounds.end)
              .eq('is_deleted', false)
          : Promise.resolve({ data: null }),
      ]);

      let openingBalance = 0;
      let hasExplicitOpening = false;
      const monthOpening = monthOpeningRes?.data as any;
      if (monthOpening) {
        openingBalance = Number(monthOpening.opening_balance);
        hasExplicitOpening = true;
      }

      let dailyRows: DaySummaryRow[] = [];
      const dbDaily = dailyRes?.data as any[] | null;
      if (dbDaily && dbDaily.length > 0) {
        dailyRows = dbDaily.map((r) => ({
          date: r.summary_date,
          opening: Number(r.opening),
          income: Number(r.income),
          expense: Number(r.expense),
          net: Number(r.income) - Number(r.expense),
          closing: Number(r.closing),
        }));
        if (!hasExplicitOpening) {
          openingBalance = dailyRows[0].opening;
        }
      }

      const totalIncome = dailyRows.reduce((sum, r) => sum + r.income, 0);
      const totalExpense = dailyRows.reduce((sum, r) => sum + r.expense, 0);
      const closingBalance = dailyRows.length > 0 ? dailyRows[dailyRows.length - 1].closing : openingBalance;
      const summary = calculatePeriodSummary({ openingBalance, totalIncome, totalExpense });

      let paymentModeShares: PaymentModeShare[] = [];
      let topExpenseCategories: ExpenseCategoryShare[] = [];

      const monthTxns = (monthTxnsRes?.data || []) as any[];
      const modeMap: Record<string, number> = {};
      const expCatMap: Record<string, number> = {};
      let totalModeIncome = 0;
      let totalExpBreakdown = 0;

      (monthTxns || []).forEach((tx) => {
        const amt = Number(tx.amount) || 0;
        if (tx.kind === 'income') {
          const mode = tx.mode_name_snapshot || 'CASH';
          modeMap[mode] = (modeMap[mode] || 0) + amt;
          totalModeIncome += amt;
        } else if (tx.kind === 'expense') {
          const cat = tx.item_name_snapshot || 'General';
          expCatMap[cat] = (expCatMap[cat] || 0) + amt;
          totalExpBreakdown += amt;
        }
      });

      paymentModeShares = Object.entries(modeMap)
        .map(([name, amount]) => ({
          name,
          amount,
          percentage: totalModeIncome > 0 ? (amount / totalModeIncome) * 100 : 0,
        }))
        .sort((a, b) => b.amount - a.amount);

      topExpenseCategories = Object.entries(expCatMap)
        .map(([category, amount]) => ({
          category,
          amount,
          percentage: totalExpBreakdown > 0 ? (amount / totalExpBreakdown) * 100 : 0,
        }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 6);

      return {
        openingBalance,
        totalIncome,
        totalExpense,
        profitLoss: summary.profitLoss,
        closingBalance,
        dailyRows,
        paymentModeShares,
        topExpenseCategories,
      };
    },
    enabled: Boolean(shopId),
  });

  const managerUser = {
    fullName: profile?.full_name || 'Shop Manager',
    email: profile?.email || '',
    phone: '',
    role: 'manager' as const,
    shopName: shop?.name || 'Shop Counter',
    shopCode: shop?.code || 'SHOP-01',
  };

  return (
    <SharedAppLayout user={managerUser} brand={brand as any}>
      <div className="space-y-6">
        {/* Header & Month Navigator */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <CalendarCheck className="h-6 w-6 text-[var(--brand-primary,#ea580c)]" />
              <span>Month Financial Summary</span>
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Opening balance, mode breakdown, category distributions and daily carry-forwards.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/shop/summary?month=${prevMonth}`}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
              title="Previous Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>

            <span className="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-900 text-white min-w-[100px] text-center">
              {formatDisplayMonth(selectedMonth)}
            </span>

            <Link
              href={`/shop/summary?month=${nextMonth}`}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs"
              title="Next Month"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* Month Summary View */}
        {isLoading || !data ? (
          <div className="py-12 flex items-center justify-center text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin mr-2" />
            <span className="text-xs">Loading monthly statement...</span>
          </div>
        ) : (
          <MonthSummaryView
            selectedMonth={selectedMonth}
            openingBalance={data.openingBalance}
            totalIncome={data.totalIncome}
            totalExpense={data.totalExpense}
            profitLoss={data.profitLoss}
            closingBalance={data.closingBalance}
            dailyRows={data.dailyRows}
            paymentModeShares={data.paymentModeShares}
            topExpenseCategories={data.topExpenseCategories}
          />
        )}
      </div>
    </SharedAppLayout>
  );
}

export default function ShopMonthSummaryPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading month summary...</div>}>
      <ShopMonthSummaryContent />
    </Suspense>
  );
}

-- 외화 관리 기능 마이그레이션 (여러 번 실행해도 안전합니다)
-- Supabase → SQL Editor 에서 이 파일 전체를 실행하세요.

-- 1) 외화 구매/판매 거래에 외화 통화·금액 추가
alter table public.transactions
  add column if not exists fx_currency text,
  add column if not exists fx_amount numeric(18,4) check (fx_amount is null or fx_amount >= 0);

-- 2) 현재 환율 저장 (통화코드 → { rate, updatedAt })
alter table public.settings
  add column if not exists fx_rates jsonb not null default '{}'::jsonb;

-- 3) 외화 결제 내역 (외화 잔액에서만 차감, 원화 지출에는 반영하지 않음)
create table if not exists public.fx_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  date timestamptz not null,
  currency text not null,
  fx_amount numeric(18,4) not null check (fx_amount > 0),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists fx_payments_user_date_idx on public.fx_payments(user_id, date desc);

alter table public.fx_payments enable row level security;

drop policy if exists "own fx payments" on public.fx_payments;
create policy "own fx payments" on public.fx_payments for all to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.fx_payments to authenticated;

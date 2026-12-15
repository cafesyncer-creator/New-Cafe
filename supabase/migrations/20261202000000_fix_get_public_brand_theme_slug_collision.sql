-- ==============================================================================
-- CafeSync - Migration 20261202000000
-- Fix PL/SQL / SQL parameter-vs-column shadowing in get_public_brand_theme()
--
-- Previously:
--   where b.slug = lower(trim(coalesce(slug, p_slug, '')))
-- Unqualified `slug` resolved to table column `b.slug`, making the predicate
-- `b.slug = lower(trim(b.slug))` always true and returning the first brand row
-- ("Snaxia- Shawaya & Shwarma") regardless of which slug was requested.
-- ==============================================================================

create or replace function public.get_public_brand_theme(slug text default null, p_slug text default null)
returns table (
  brand_id uuid,
  brand_name text,
  slug text,
  status text,
  display_name text,
  tagline text,
  welcome_message text,
  logo_url text,
  logo_dark_url text,
  icon_url text,
  login_bg_url text,
  login_bg_color text,
  primary_color text,
  secondary_color text,
  accent_color text,
  font_family text,
  radius text,
  default_mode text,
  login_layout text,
  login_logo_size text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.id as brand_id,
    b.name as brand_name,
    b.slug,
    b.status,
    coalesce(bs.display_name, b.name) as display_name,
    bs.tagline,
    bs.welcome_message,
    coalesce(bs.logo_url, b.logo_url) as logo_url,
    bs.logo_dark_url,
    bs.icon_url,
    bs.login_bg_url,
    bs.login_bg_color,
    coalesce(bs.primary_color, b.primary_color, '#ea580c') as primary_color,
    coalesce(bs.secondary_color, b.secondary_color, '#9a3412') as secondary_color,
    coalesce(bs.accent_color, '#f59e0b') as accent_color,
    coalesce(bs.font_family, 'Inter') as font_family,
    coalesce(bs.radius, 'rounded') as radius,
    coalesce(bs.default_mode, 'light') as default_mode,
    coalesce(bs.login_layout, 'split') as login_layout,
    coalesce(bs.login_logo_size, 'md') as login_logo_size
  from public.brands b
  left join public.brand_settings bs on bs.brand_id = b.id
  where b.slug = lower(trim(coalesce(get_public_brand_theme.slug, get_public_brand_theme.p_slug, '')))
  limit 1;
$$;

revoke all on function public.get_public_brand_theme(text, text) from public;
grant execute on function public.get_public_brand_theme(text, text) to anon, authenticated, service_role;

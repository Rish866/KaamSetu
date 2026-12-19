-- 202612220001 Feed registry expansion (Phase 1A).
-- Boards verified on 19 Dec 2026 through the public Greenhouse Job Board API / Lever Postings API
-- (the same endpoints the sourcing worker already uses): each listed openings located in Mumbai
-- or Pune at check time. Counts of MMR/Pune-located openings observed: Capco 30, ConnectWise 20,
-- TraceLink 12, Modulr 9, Zeeco 8, Dun & Bradstreet 6, Cordance 5, ION Group 3, Pattern 3,
-- Perforce 3, Adyen 2. Mixed industries: consulting/finance, IT/BPO, healthcare supply chain,
-- fintech, manufacturing/engineering, sales and retail operations.
-- Vacancy metadata only: no contact or email is configured for any feed, and discovery still
-- requires a published contact with evidence before any introduction draft (Phase 1B).
insert into private.ops_sourcing_feeds (provider, slug, company, careers_url) values
  ('greenhouse', 'capco', 'Capco', 'https://job-boards.greenhouse.io/capco'),
  ('greenhouse', 'connectwise', 'ConnectWise', 'https://job-boards.greenhouse.io/connectwise'),
  ('greenhouse', 'adyen', 'Adyen', 'https://job-boards.greenhouse.io/adyen'),
  ('greenhouse', 'modulrfinance', 'Modulr', 'https://job-boards.greenhouse.io/modulrfinance'),
  ('greenhouse', 'tracelinkinc', 'TraceLink', 'https://job-boards.greenhouse.io/tracelinkinc'),
  ('greenhouse', 'cordance', 'Cordance', 'https://job-boards.greenhouse.io/cordance'),
  ('lever', 'ion', 'ION Group', 'https://jobs.lever.co/ion'),
  ('lever', 'pattern', 'Pattern', 'https://jobs.lever.co/pattern'),
  ('lever', 'dnb', 'Dun & Bradstreet', 'https://jobs.lever.co/dnb'),
  ('lever', 'perforce', 'Perforce', 'https://jobs.lever.co/perforce'),
  ('lever', 'zeeco', 'Zeeco', 'https://jobs.lever.co/zeeco')
on conflict (provider, slug) do nothing;

create or replace function public.schema_version()
returns text language sql stable security definer set search_path = '' as $$ select '202612220001'::text $$;
revoke all on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated, service_role;

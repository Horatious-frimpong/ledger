// The database tables. The server applies this the first time it connects (see ensureSchema in
// db.ts), and it is safe to run any number of times. `npm run db:migrate` runs it on demand.
import { SPACE_NAME } from "../shared/constants.js";

export const SCHEMA_SQL = `
create table if not exists organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  created_at  timestamptz not null default now()
);
create unique index if not exists organizations_name_key on organizations (lower(name));

-- Every entry belongs to exactly one organization and is removed with it.
create table if not exists entries (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  kind             text not null check (kind in ('revenue', 'expense')),
  amount_pesewas   bigint not null check (amount_pesewas > 0 and amount_pesewas <= 99999999999),
  category         text not null,
  note             text not null default '' check (char_length(note) <= 200),
  happened_on      date not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists entries_org_date_idx on entries (organization_id, happened_on desc, created_at desc);
create index if not exists entries_org_kind_idx on entries (organization_id, kind, category);

-- A longer free-text description (added after the first version, so it is added to existing tables too).
alter table entries add column if not exists description text not null default '' check (char_length(description) <= 1000);

-- The built-in General space: records that belong to no organization. There is exactly one.
-- Organization names stay unique among organizations only.
alter table organizations add column if not exists is_personal boolean not null default false;
drop index if exists organizations_name_key;
create unique index if not exists organizations_name_user_key on organizations (lower(name)) where not is_personal;
create unique index if not exists organizations_personal_key on organizations (is_personal) where is_personal;
insert into organizations (name, is_personal) values ('${SPACE_NAME}', true) on conflict do nothing;
-- Databases made by the first version called it Personal.
update organizations set name = '${SPACE_NAME}' where is_personal and name <> '${SPACE_NAME}';

-- Fixed-window rate limiting shared by every server instance.
create table if not exists rate_limits (
  key       text primary key,
  hits      integer not null,
  reset_at  timestamptz not null
);
`;

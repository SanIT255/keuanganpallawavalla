-- =====================================================================
--  SKEMA DATABASE: Catatan Keuangan + Login + Hak Akses + Log Aktivitas
--  Jalankan SELURUH isi file ini di Supabase > SQL Editor > New query > Run
--  Aman dijalankan sekali pada project baru.
-- =====================================================================

-- ---------- 1. TABEL ----------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  role        text not null default 'user' check (role in ('admin','user')),
  active      boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.transactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  type        text not null check (type in ('pemasukan','pengeluaran')),
  category    text not null,
  date        date not null,
  amount      bigint not null check (amount > 0),
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index transactions_user_date_idx on public.transactions (user_id, date);

create table public.activity_log (
  id          bigint generated always as identity primary key,
  user_id     uuid,
  email       text,
  action      text not null,
  detail      text,
  created_at  timestamptz not null default now()
);
create index activity_log_time_idx on public.activity_log (created_at desc);

-- ---------- 2. FUNGSI BANTU ----------
create or replace function public.is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.is_active() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active);
$$;

-- ---------- 3. PENDAFTARAN: profil otomatis ----------
-- Akun PERTAMA yang mendaftar otomatis jadi admin aktif.
-- Akun berikutnya jadi user dan menunggu disetujui admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from public.profiles) into first_user;
  insert into public.profiles (id, email, full_name, role, active)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          case when first_user then 'admin' else 'user' end,
          first_user);
  insert into public.activity_log (user_id, email, action, detail)
  values (new.id, new.email, 'daftar',
          case when first_user then 'akun pertama (admin)' else 'menunggu persetujuan admin' end);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 4. LOG LOGIN (dicatat OLEH SERVER, tidak bisa dipalsukan) ----------
create or replace function public.handle_user_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.last_sign_in_at is distinct from old.last_sign_in_at then
    insert into public.activity_log (user_id, email, action, detail)
    values (new.id, new.email, 'login', 'berhasil masuk');
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_login on auth.users;
create trigger on_auth_user_login
  after update of last_sign_in_at on auth.users
  for each row execute function public.handle_user_login();

-- ---------- 5. LOG TRANSAKSI (tambah / ubah / hapus) ----------
create or replace function public.log_tx() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.transactions; em text; act text;
begin
  if tg_op = 'DELETE' then r := old; act := 'hapus transaksi';
  elsif tg_op = 'UPDATE' then r := new; act := 'ubah transaksi';
  else r := new; act := 'tambah transaksi'; end if;
  select email into em from public.profiles where id = auth.uid();
  insert into public.activity_log (user_id, email, action, detail)
  values (auth.uid(), em, act,
          r.type || ' ' || r.category || ' Rp' || r.amount || ' (' || r.date || ')');
  return null;
end $$;

drop trigger if exists tx_log on public.transactions;
create trigger tx_log
  after insert or update or delete on public.transactions
  for each row execute function public.log_tx();

-- ---------- 6. LOG PERUBAHAN HAK AKSES + ANTI TERKUNCI ----------
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- admin tidak boleh menurunkan / menonaktifkan dirinya sendiri
  if new.id = auth.uid() and (new.role <> 'admin' or not new.active) then
    raise exception 'Admin tidak boleh menurunkan atau menonaktifkan akunnya sendiri.';
  end if;
  -- email dan id tidak boleh diubah lewat tabel ini
  new.id := old.id;
  new.email := old.email;
  return new;
end $$;

drop trigger if exists profile_guard on public.profiles;
create trigger profile_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

create or replace function public.log_profile_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare em text;
begin
  if new.role is distinct from old.role or new.active is distinct from old.active then
    select email into em from public.profiles where id = auth.uid();
    insert into public.activity_log (user_id, email, action, detail)
    values (auth.uid(), em, 'ubah hak akses',
            new.email || ': peran ' || old.role || '->' || new.role ||
            ', aktif ' || old.active || '->' || new.active);
  end if;
  return null;
end $$;

drop trigger if exists profile_log on public.profiles;
create trigger profile_log
  after update on public.profiles
  for each row execute function public.log_profile_change();

-- ---------- 7. LOG LOGOUT (dipanggil dari aplikasi) ----------
create or replace function public.log_event(p_action text, p_detail text default null)
returns void language plpgsql security definer set search_path = public as $$
declare em text;
begin
  if auth.uid() is null then return; end if;
  if p_action not in ('logout') then raise exception 'aksi tidak diizinkan'; end if;
  select email into em from public.profiles where id = auth.uid();
  insert into public.activity_log (user_id, email, action, detail)
  values (auth.uid(), em, p_action, p_detail);
end $$;

-- ---------- 8. HAK AKSES BARIS (Row Level Security) ----------
alter table public.profiles     enable row level security;
alter table public.transactions enable row level security;
alter table public.activity_log enable row level security;

-- profiles: lihat milik sendiri, admin lihat semua; hanya admin boleh ubah
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- transactions: user kelola datanya sendiri; admin boleh MELIHAT semua
create policy tx_select on public.transactions
  for select to authenticated
  using ((user_id = auth.uid() and public.is_active()) or public.is_admin());
create policy tx_insert on public.transactions
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_active());
create policy tx_update on public.transactions
  for update to authenticated
  using (user_id = auth.uid() and public.is_active())
  with check (user_id = auth.uid() and public.is_active());
create policy tx_delete on public.transactions
  for delete to authenticated
  using (user_id = auth.uid() and public.is_active());

-- activity_log: hanya admin yang boleh membaca. Tidak ada policy insert/update/delete
-- sehingga pengguna TIDAK bisa menulis atau menghapus log (hanya trigger server).
create policy log_select on public.activity_log
  for select to authenticated
  using (public.is_admin());

-- Tutup akses untuk pengunjung tanpa login
revoke all on public.profiles, public.transactions, public.activity_log from anon;
revoke execute on function public.log_event(text, text) from anon, public;
grant execute on function public.log_event(text, text) to authenticated;

# Panduan Pasang: Catatan Keuangan + Login + Hak Akses

Website tetap di **GitHub Pages**. Akun, data, dan log disimpan di **Supabase** (gratis).
Kamu hanya perlu melakukan ini **sekali**.

## Tahap 1 - Buat project Supabase (gratis)

1. Buka **supabase.com**, klik **Start your project**, lalu masuk dengan akun GitHub.
2. Klik **New project**. Isi:
   - **Name**: `keuangan`
   - **Database Password**: buat password kuat dan simpan.
   - **Region**: pilih yang dekat, misalnya *Southeast Asia (Singapore)*.
3. Klik **Create new project**, lalu tunggu 1-2 menit sampai siap.

## Tahap 2 - Buat tabel dan aturan akses

1. Di menu kiri klik **SQL Editor**, lalu **New query**.
2. Buka file **schema.sql** di folder ini, **salin SELURUH isinya**, tempel ke editor.
3. Klik **Run**. Jika muncul "Success. No rows returned", berarti berhasil.

## Tahap 3 - Atur login email

1. Menu kiri: **Authentication**, lalu **Sign In / Providers** (atau **Providers**), pastikan **Email** aktif.
2. Pilih salah satu:
   - **Lebih mudah (disarankan untuk awal):** matikan **Confirm email**. Pendaftar bisa langsung masuk setelah daftar.
   - **Lebih ketat:** biarkan Confirm email menyala. Pendaftar harus klik link di emailnya dulu. (Batas email gratis Supabase kecil, jadi bisa lambat jika banyak pendaftar.)

## Tahap 4 - Ambil kunci

1. Menu kiri: **Project Settings** (ikon roda gigi), lalu **API** (atau **API Keys**).
2. Salin dua hal:
   - **Project URL** (bentuknya `https://xxxx.supabase.co`)
   - **anon public** key (teks panjang). Jika tampilannya baru, gunakan **Publishable key**.
3. **JANGAN** pakai `service_role` / secret key. Itu rahasia.

## Tahap 5 - Isi config.js

Buka **config.js** dengan Notepad, lalu ganti dua tulisan `ISI_...` dengan nilai tadi:

    window.APP_CONFIG = {
      SUPABASE_URL: 'https://xxxx.supabase.co',
      SUPABASE_ANON_KEY: 'eyJ...teks-panjang...'
    };

Simpan.

## Tahap 6 - Upload ke GitHub

Di repo yang sudah ada: **Add file, lalu Upload files**. Seret **index.html, style.css, app.js, config.js** (file lama dengan nama sama akan tergantikan), lalu **Commit changes**.
Tidak perlu mengupload schema.sql dan PANDUAN.md.
Tunggu 1-2 menit, lalu buka alamat websitemu (Ctrl+Shift+R agar memuat versi baru).

## Tahap 7 - Pakai pertama kali

1. Buka website, klik **Daftar**, isi nama, email, dan password.
   **Akun pertama otomatis menjadi Admin.** Daftarkan akunmu sendiri lebih dulu.
2. Pendaftar berikutnya berstatus **Menunggu**. Admin masuk ke tab **Pengguna**, lalu klik **Aktifkan**.
3. Di tab **Pengguna** admin juga bisa mengubah peran (User/Admin) dan menonaktifkan akun.
4. Tab **Log Aktivitas** menampilkan siapa login/logout, kapan (WIB), dan transaksi yang ditambah, diubah, atau dihapus. Log dicatat oleh server dan tidak bisa diubah pengguna.

## Hak akses

| | User | Admin |
|---|---|---|
| Tambah/ubah/hapus transaksi sendiri | Ya | Ya |
| Melihat transaksi milik orang lain | Tidak | Ya (hanya lihat) |
| Mengaktifkan, menonaktifkan, mengubah peran | Tidak | Ya |
| Melihat log aktivitas | Tidak | Ya |

## Data lama (versi tanpa login)

Jika sebelumnya kamu mencatat di versi lama pada browser yang sama, tombol **Impor data lama** muncul di tab Transaksi. Klik untuk memindahkannya ke akunmu.

## Batasan yang perlu diketahui

- Login yang **gagal** (salah password) tidak masuk log, hanya login yang berhasil.
- Waktu **logout** dicatat dari aplikasi; jika pengguna menutup tab tanpa menekan Keluar, logout tidak tercatat.
- Plan gratis Supabase menjeda project yang tidak dipakai sekitar 1 minggu. Buka dashboard Supabase lalu klik **Restore** bila itu terjadi. Data tidak hilang.
- Jangan membagikan `service_role` key kepada siapa pun.

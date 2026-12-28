(function () {
  'use strict';

  var LEGACY_KEY = 'keuangan_sederhana_v1';
  var CATS = {
    pemasukan: ['Gaji', 'Bonus', 'Usaha', 'Investasi', 'Hadiah', 'Lainnya'],
    pengeluaran: ['Makanan', 'Transportasi', 'Tagihan', 'Belanja', 'Kesehatan', 'Pendidikan', 'Hiburan', 'Cicilan', 'Lainnya']
  };
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function rp(n) { var neg = n < 0; return (neg ? '-' : '') + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sum(list, type) { return list.reduce(function (a, t) { return a + (t.type === type ? t.amount : 0); }, 0); }
  function wib(iso) {
    try { return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'medium' }); }
    catch (e) { return iso; }
  }
  function errText(e) {
    var m = (e && e.message) ? e.message : String(e);
    if (/invalid login credentials/i.test(m)) return 'Email atau password salah.';
    if (/email not confirmed/i.test(m)) return 'Email belum dikonfirmasi. Cek kotak masuk emailmu.';
    if (/already registered|already been registered/i.test(m)) return 'Email ini sudah terdaftar. Silakan masuk.';
    if (/password should be at least/i.test(m)) return 'Password minimal 6 karakter.';
    if (/rate limit/i.test(m)) return 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.';
    if (/row-level security/i.test(m)) return 'Kamu tidak punya hak akses untuk tindakan ini.';
    return m;
  }

  /* ---------- Konfigurasi ---------- */
  var cfg = window.APP_CONFIG || {};
  var views = ['viewConfig', 'viewLogin', 'viewPending', 'viewApp'];
  function show(id) { views.forEach(function (v) { $(v).hidden = v !== id; }); }

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /ISI_/.test(cfg.SUPABASE_URL) || /ISI_/.test(cfg.SUPABASE_ANON_KEY) || !window.supabase) {
    show('viewConfig');
    return;
  }
  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  var me = null, profile = null;
  var data = [], users = [], userMap = {}, logs = [];
  var scope = 'all', editingId = null, routeSeq = 0;

  function isAdmin() { return profile && profile.role === 'admin' && profile.active; }
  function canWrite() { return isAdmin(); }            // hanya Admin yang boleh input/ubah/hapus
  function canEditRow() { return isAdmin(); }
  function roleLabel(r) { return r === 'admin' ? 'Admin' : 'User'; }
  // data yang sedang ditampilkan (semua catatan, atau hanya milik sendiri)
  function cur() { return scope === 'mine' ? data.filter(function (t) { return t.user_id === me.id; }) : data; }

  /* ---------- Login / daftar ---------- */
  var mode = 'masuk';
  function setMode(m) {
    mode = m;
    document.querySelectorAll('.seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === m); });
    $('lblName').hidden = m !== 'daftar';
    $('lSubmit').textContent = m === 'masuk' ? 'Masuk' : 'Daftar';
    $('lPass').autocomplete = m === 'masuk' ? 'current-password' : 'new-password';
    $('lHint').hidden = m !== 'daftar';
    msg('');
  }
  function msg(t, ok) { $('lMsg').textContent = t || ''; $('lMsg').classList.toggle('ok', !!ok); }
  document.querySelectorAll('.seg-btn').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.dataset.mode); });
  });

  $('loginForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    msg('');
    var email = $('lEmail').value.trim(), pw = $('lPass').value;
    $('lSubmit').disabled = true;
    try {
      if (mode === 'masuk') {
        var r = await sb.auth.signInWithPassword({ email: email, password: pw });
        if (r.error) msg(errText(r.error));
      } else {
        var s = await sb.auth.signUp({ email: email, password: pw, options: { data: { full_name: $('lName').value.trim() } } });
        if (s.error) msg(errText(s.error));
        else if (!s.data.session) msg('Pendaftaran berhasil. Cek email untuk konfirmasi, lalu masuk.', true);
      }
    } catch (err) { msg(errText(err)); }
    $('lSubmit').disabled = false;
  });

  async function logout() {
    try { await sb.rpc('log_event', { p_action: 'logout' }); } catch (e) { /* abaikan */ }
    await sb.auth.signOut();
  }
  $('btnLogout').addEventListener('click', logout);
  $('btnPendingOut').addEventListener('click', logout);

  /* ---------- Routing berdasarkan sesi ---------- */
  async function route() {
    var seq = ++routeSeq;
    var r = await sb.auth.getSession();
    if (seq !== routeSeq) return;
    var s = r.data && r.data.session;
    if (!s) {
      me = null; profile = null; data = []; users = []; logs = [];
      show('viewLogin');
      return;
    }
    me = s.user;
    var p = await sb.from('profiles').select('*').eq('id', me.id).maybeSingle();
    if (seq !== routeSeq) return;
    if (p.error || !p.data) {
      await sb.auth.signOut();
      show('viewLogin');
      msg('Profil akun tidak ditemukan. Hubungi admin.');
      return;
    }
    profile = p.data;
    if (!profile.active) {
      $('pendingEmail').textContent = profile.email;
      show('viewPending');
      return;
    }
    $('whoEmail').textContent = profile.email;
    $('whoRole').textContent = roleLabel(profile.role);
    $('whoRole').className = 'badge ' + profile.role;
    document.querySelectorAll('.admin-only').forEach(function (el) { el.hidden = !isAdmin(); });
    scope = 'all';
    $('scopeSel').value = 'all';
    $('formPanel').hidden = !canWrite();
    $('viewerNote').hidden = canWrite();
    show('viewApp');
    activateTab('tabTx');
    resetForm();
    try { await loadTx(); } catch (e) { alert('Gagal memuat data: ' + errText(e)); }
    if (seq !== routeSeq) return;
    render();
    refreshImportBtn();
  }

  sb.auth.onAuthStateChange(function (event, session) {
    // jangan memanggil API Supabase langsung di dalam callback ini
    if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
    if (event === 'SIGNED_IN' && session && me && session.user.id === me.id) return;
    setTimeout(route, 0);
  });

  /* ---------- Tab ---------- */
  function activateTab(id) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === id); });
    document.querySelectorAll('.tabpane').forEach(function (p) { p.hidden = p.id !== id; });
    var isDataTab = id === 'tabTx' || id === 'tabRekap';
    document.querySelector('.cards').hidden = !isDataTab;
    $('scopeBar').hidden = !isDataTab;
    if (id === 'tabUsers') loadUsers();
    if (id === 'tabLog') loadLogs();
  }
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('.tab');
    if (b && !b.hidden) activateTab(b.dataset.tab);
  });

  /* ---------- Data transaksi ---------- */
  async function loadTx() {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var q = sb.from('transactions').select('*')
        .order('date', { ascending: false }).order('created_at', { ascending: false })
        .range(from, from + size - 1);
      var r = await q;
      if (r.error) throw r.error;
      all = all.concat(r.data || []);
      if (!r.data || r.data.length < size) break;
      from += size;
    }
    data = all.map(function (t) { t.amount = Number(t.amount); return t; });
  }
  $('scopeSel').addEventListener('change', function () {
    scope = $('scopeSel').value;
    render();
  });

  /* ---------- Form ---------- */
  function fillCats(selected) {
    var type = $('fType').value;
    $('fCat').innerHTML = CATS[type].map(function (c) {
      return '<option' + (c === selected ? ' selected' : '') + '>' + c + '</option>';
    }).join('');
  }
  function resetForm() {
    $('form').reset();
    editingId = null;
    $('fDate').value = todayStr();
    fillCats();
    $('formTitle').textContent = 'Tambah Transaksi';
    $('btnSave').textContent = 'Simpan';
    $('btnCancel').hidden = true;
  }
  $('fType').addEventListener('change', function () { fillCats(); });
  $('btnCancel').addEventListener('click', resetForm);

  $('form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var amount = Math.round(Number($('fAmount').value));
    if (!(amount > 0)) { alert('Jumlah harus lebih dari 0.'); return; }
    var item = {
      type: $('fType').value, category: $('fCat').value, date: $('fDate').value,
      amount: amount, note: $('fNote').value.trim()
    };
    $('btnSave').disabled = true;
    try {
      var r = editingId
        ? await sb.from('transactions').update(item).eq('id', editingId).select()
        : await sb.from('transactions').insert(item).select();
      if (r.error) throw r.error;
      if (editingId && (!r.data || !r.data.length)) throw new Error('Kamu tidak punya hak mengubah transaksi ini.');
      resetForm();
      await loadTx();
      render();
    } catch (err) { alert('Gagal menyimpan: ' + errText(err)); }
    $('btnSave').disabled = false;
  });

  function edit(id) {
    var t = data.find(function (x) { return x.id === id; });
    if (!t || !canEditRow(t)) return;
    editingId = t.id;
    $('fType').value = t.type;
    fillCats(t.category);
    $('fDate').value = t.date;
    $('fAmount').value = t.amount;
    $('fNote').value = t.note;
    $('formTitle').textContent = 'Edit Transaksi';
    $('btnSave').textContent = 'Perbarui';
    $('btnCancel').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function remove(id) {
    if (!confirm('Hapus transaksi ini?')) return;
    try {
      var r = await sb.from('transactions').delete().eq('id', id).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error('Kamu tidak punya hak menghapus transaksi ini.');
      if (editingId === id) resetForm();
      await loadTx();
      render();
    } catch (err) { alert('Gagal menghapus: ' + errText(err)); }
  }

  /* ---------- Daftar ---------- */
  ['filMonth', 'filType', 'filSearch'].forEach(function (id) { $(id).addEventListener('input', renderList); });
  $('btnResetFilter').addEventListener('click', function () {
    $('filMonth').value = ''; $('filType').value = ''; $('filSearch').value = '';
    renderList();
  });

  function ownerName(t) {
    if (t.owner_label) return t.owner_label;
    var u = userMap[t.user_id];
    return u ? (u.full_name || u.email) : (t.user_id === me.id ? (profile.full_name || profile.email) : '-');
  }

  function filtered() {
    var m = $('filMonth').value, ty = $('filType').value, q = $('filSearch').value.trim().toLowerCase();
    return cur().filter(function (t) {
      if (m && t.date.slice(0, 7) !== m) return false;
      if (ty && t.type !== ty) return false;
      if (q && (t.note + ' ' + t.category).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderList() {
    $('txTable').classList.add('show-owner');
    $('thAct').hidden = !canWrite();
    var list = filtered();
    $('tbody').innerHTML = list.map(function (t) {
      var editable = canEditRow(t);
      return '<tr>' +
        '<td>' + esc(t.date.split('-').reverse().join('/')) + '</td>' +
        '<td class="ownercol">' + esc(ownerName(t)) + '</td>' +
        '<td><span class="badge ' + t.type + '">' + (t.type === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran') + '</span></td>' +
        '<td>' + esc(t.category) + '</td>' +
        '<td class="notecol">' + esc(t.note) + '</td>' +
        '<td class="num ' + (t.type === 'pemasukan' ? 'in' : 'out') + '">' + (t.type === 'pemasukan' ? '+' : '-') + rp(t.amount) + '</td>' +
        (editable
          ? '<td><button class="btn sm" data-edit="' + esc(t.id) + '">Edit</button> <button class="btn sm danger" data-del="' + esc(t.id) + '">Hapus</button></td>'
          : '') + '</tr>';
    }).join('');
    $('emptyMsg').hidden = list.length > 0;
    $('emptyMsg').textContent = cur().length ? 'Tidak ada transaksi yang cocok dengan filter.' : 'Belum ada transaksi.';
    var fi = sum(list, 'pemasukan'), fo = sum(list, 'pengeluaran');
    $('filterSum').textContent = list.length
      ? 'Menampilkan ' + list.length + ' transaksi · Pemasukan ' + rp(fi) + ' · Pengeluaran ' + rp(fo) + ' · Selisih ' + rp(fi - fo) : '';
  }
  $('tbody').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) edit(b.dataset.edit);
    if (b.dataset.del) remove(b.dataset.del);
  });

  /* ---------- Ringkasan & rekap ---------- */
  function renderTotals() {
    var i = sum(cur(), 'pemasukan'), o = sum(cur(), 'pengeluaran');
    $('totIn').textContent = rp(i);
    $('totOut').textContent = rp(o);
    $('totBal').textContent = rp(i - o);
    $('totBal').classList.toggle('neg', i - o < 0);
  }
  function years() {
    var set = {}; set[new Date().getFullYear()] = 1;
    cur().forEach(function (t) { set[t.date.slice(0, 4)] = 1; });
    return Object.keys(set).sort().reverse();
  }
  function renderSelects() {
    var cur = $('yearSel').value, ys = years(), nowY = String(new Date().getFullYear());
    $('yearSel').innerHTML = ys.map(function (y) { return '<option>' + y + '</option>'; }).join('');
    $('yearSel').value = ys.indexOf(cur) >= 0 ? cur : (ys.indexOf(nowY) >= 0 ? nowY : ys[0]);
    var mc = $('monthSel').value;
    $('monthSel').innerHTML = BULAN.map(function (b, i) { return '<option value="' + i + '">' + b + '</option>'; }).join('');
    $('monthSel').value = mc !== '' ? mc : String(new Date().getMonth());
  }
  $('yearSel').addEventListener('change', renderRekap);
  $('monthSel').addEventListener('change', renderRekap);

  function catBars(list) {
    var map = {}, total = 0;
    list.forEach(function (t) {
      if (t.type !== 'pengeluaran') return;
      map[t.category] = (map[t.category] || 0) + t.amount; total += t.amount;
    });
    var keys = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; });
    if (!keys.length) return '<p class="muted">Belum ada pengeluaran.</p>';
    return keys.map(function (k) {
      var pct = total ? map[k] / total * 100 : 0;
      return '<div class="item"><div class="head"><span>' + esc(k) + '</span><span>' + rp(map[k]) + ' (' + pct.toFixed(1) + '%)</span></div>' +
        '<div class="track"><div class="fill" style="width:' + pct.toFixed(1) + '%"></div></div></div>';
    }).join('');
  }
  function renderRekap() {
    var y = $('yearSel').value;
    var yearData = cur().filter(function (t) { return t.date.slice(0, 4) === y; });
    var inM = [], outM = [], i;
    for (i = 0; i < 12; i++) { inM.push(0); outM.push(0); }
    yearData.forEach(function (t) {
      var m = parseInt(t.date.slice(5, 7), 10) - 1;
      if (t.type === 'pemasukan') inM[m] += t.amount; else outM[m] += t.amount;
    });
    var ti = inM.reduce(function (a, b) { return a + b; }, 0), to = outM.reduce(function (a, b) { return a + b; }, 0);
    $('yIn').textContent = rp(ti); $('yOut').textContent = rp(to); $('yBal').textContent = rp(ti - to);
    var max = Math.max.apply(null, inM.concat(outM).concat([1]));
    $('chart').innerHTML = BULAN.map(function (b, k) {
      return '<div class="col" title="' + b + ': +' + rp(inM[k]) + ' / -' + rp(outM[k]) + '">' +
        '<div class="bars"><div class="bar in" style="height:' + (inM[k] / max * 100) + '%"></div>' +
        '<div class="bar out" style="height:' + (outM[k] / max * 100) + '%"></div></div><div class="lbl">' + b.slice(0, 3) + '</div></div>';
    }).join('');
    $('monthBody').innerHTML = BULAN.map(function (b, k) {
      return '<tr><td>' + b + '</td><td class="num in">' + rp(inM[k]) + '</td><td class="num out">' + rp(outM[k]) +
        '</td><td class="num">' + rp(inM[k] - outM[k]) + '</td></tr>';
    }).join('');
    $('monthFoot').innerHTML = '<tr><td>Total ' + esc(y) + '</td><td class="num in">' + rp(ti) + '</td><td class="num out">' + rp(to) +
      '</td><td class="num">' + rp(ti - to) + '</td></tr>';
    $('catYear').innerHTML = catBars(yearData);
    var mi = parseInt($('monthSel').value, 10);
    $('catMonth').innerHTML = catBars(yearData.filter(function (t) { return parseInt(t.date.slice(5, 7), 10) - 1 === mi; }));
  }
  function render() { renderTotals(); renderList(); renderSelects(); renderRekap(); }

  /* ---------- Admin: pengguna ---------- */
  async function loadUsers(silent) {
    if (!isAdmin()) return;
    var r = await sb.from('profiles').select('*').order('created_at', { ascending: true });
    if (r.error) { if (!silent) alert('Gagal memuat pengguna: ' + errText(r.error)); return; }
    users = r.data || [];
    userMap = {};
    users.forEach(function (u) { userMap[u.id] = u; });
    renderUsers();
  }
  function renderUsers() {
    $('usersBody').innerHTML = users.map(function (u) {
      var self = u.id === me.id;
      return '<tr><td>' + esc(u.email) + (self ? ' <span class="muted">(kamu)</span>' : '') + '</td>' +
        '<td>' + esc(u.full_name || '-') + '</td>' +
        '<td><select data-role="' + esc(u.id) + '"' + (self ? ' disabled' : '') + '>' +
        '<option value="user"' + (u.role !== 'admin' ? ' selected' : '') + '>User (hanya lihat)</option>' +
        '<option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>Admin</option></select></td>' +
        '<td><span class="badge ' + (u.active ? 'aktif' : 'menunggu') + '">' + (u.active ? 'Aktif' : 'Menunggu/Nonaktif') + '</span></td>' +
        '<td>' + esc(wib(u.created_at)) + '</td>' +
        '<td>' + (self ? '' : '<button class="btn sm' + (u.active ? ' danger' : ' primary') + '" data-toggle="' + esc(u.id) + '">' +
          (u.active ? 'Nonaktifkan' : 'Aktifkan') + '</button>') + '</td></tr>';
    }).join('');
  }
  async function updateUser(id, patch) {
    var r = await sb.from('profiles').update(patch).eq('id', id).select();
    if (r.error) { alert('Gagal mengubah: ' + errText(r.error)); }
    else if (!r.data || !r.data.length) { alert('Perubahan ditolak oleh server.'); }
    await loadUsers();
  }
  $('usersBody').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-toggle]');
    if (!b) return;
    var u = userMap[b.dataset.toggle];
    if (!u) return;
    if (u.active && !confirm('Nonaktifkan ' + u.email + '? Dia tidak akan bisa memakai aplikasi.')) return;
    updateUser(u.id, { active: !u.active });
  });
  $('usersBody').addEventListener('change', function (e) {
    var s = e.target.closest('select[data-role]');
    if (!s) return;
    var u = userMap[s.dataset.role];
    if (!u) return;
    if (!confirm('Ubah peran ' + u.email + ' menjadi ' + roleLabel(s.value) + '?')) { s.value = u.role; return; }
    updateUser(u.id, { role: s.value });
  });
  $('btnReloadUsers').addEventListener('click', function () { loadUsers(); });

  /* ---------- Admin: log aktivitas ---------- */
  async function loadLogs() {
    if (!isAdmin()) return;
    var r = await sb.from('activity_log').select('*').order('created_at', { ascending: false }).limit(500);
    if (r.error) { alert('Gagal memuat log: ' + errText(r.error)); return; }
    logs = r.data || [];
    renderLogs();
  }
  function filteredLogs() {
    var a = $('logAction').value, q = $('logSearch').value.trim().toLowerCase();
    return logs.filter(function (l) {
      if (a && l.action !== a) return false;
      if (q && ((l.email || '') + ' ' + (l.detail || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderLogs() {
    var list = filteredLogs();
    $('logBody').innerHTML = list.map(function (l) {
      return '<tr><td>' + esc(wib(l.created_at)) + '</td><td>' + esc(l.email || '-') + '</td><td>' + esc(l.action) +
        '</td><td class="notecol">' + esc(l.detail || '') + '</td></tr>';
    }).join('');
    $('logEmpty').hidden = list.length > 0;
  }
  $('logAction').addEventListener('input', renderLogs);
  $('logSearch').addEventListener('input', renderLogs);
  $('btnReloadLog').addEventListener('click', loadLogs);

  /* ---------- Ekspor CSV ---------- */
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula injection di Excel
    return '"' + s.replace(/"/g, '""') + '"';
  }
  $('btnExportCsv').addEventListener('click', function () {
    var rows = ['Pencatat,Tanggal,Jenis,Kategori,Keterangan,Jumlah'];
    filtered().forEach(function (t) {
      var cols = [ownerName(t), t.date, t.type, t.category, t.note, t.amount];
      rows.push(cols.map(csvCell).join(','));
    });
    download('keuangan-' + todayStr() + '.csv', '\ufeff' + rows.join('\n'));
  });
  $('btnLogCsv').addEventListener('click', function () {
    var rows = ['Waktu (WIB),Pengguna,Aksi,Detail'];
    filteredLogs().forEach(function (l) {
      rows.push([wib(l.created_at), l.email || '', l.action, l.detail || ''].map(csvCell).join(','));
    });
    download('log-aktivitas-' + todayStr() + '.csv', '\ufeff' + rows.join('\n'));
  });

  /* ---------- Impor data lama dari localStorage ---------- */
  function legacyItems() {
    try {
      var d = JSON.parse(localStorage.getItem(LEGACY_KEY));
      if (!Array.isArray(d)) return [];
      return d.filter(function (t) {
        return t && (t.type === 'pemasukan' || t.type === 'pengeluaran') && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && Number(t.amount) > 0;
      }).map(function (t) {
        return { type: t.type, category: String(t.category || 'Lainnya'), date: t.date,
          amount: Math.round(Number(t.amount)), note: String(t.note || '') };
      });
    } catch (e) { return []; }
  }
  function refreshImportBtn() { $('btnImport').hidden = !canWrite() || legacyItems().length === 0; }
  $('btnImport').addEventListener('click', async function () {
    var items = legacyItems();
    if (!items.length) return;
    if (!confirm('Impor ' + items.length + ' transaksi lama dari browser ini ke akunmu?')) return;
    try {
      for (var i = 0; i < items.length; i += 200) {
        var r = await sb.from('transactions').insert(items.slice(i, i + 200));
        if (r.error) throw r.error;
      }
      localStorage.removeItem(LEGACY_KEY);
      await loadTx(); render(); refreshImportBtn();
      alert('Impor selesai.');
    } catch (err) { alert('Impor gagal: ' + errText(err)); }
  });

  /* ---------- Mulai ---------- */
  setMode('masuk');
  route();
})();

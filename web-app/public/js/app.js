/**
 * Main Web Application Logic
 * Sistem Inventaris PT Nusantara Pratama Baja
 */

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

let currentUser = null;

/** Tanggal hari ini (YYYY-MM-DD) menurut WIB. */
function todayWIB() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Isi input tanggal dengan hari ini (WIB) dan cegah memilih tanggal di masa depan. */
function setDateToday(inputId) {
    const input = document.getElementById(inputId);
    const today = todayWIB();
    input.max = today;
    input.value = today;
}

let currentView = 'dashboard';
let appBooted = false;

async function initApp() {
    initTheme();
    initLoginForm();
    checkDbStatus();

    // Sesi login disimpan server di cookie HttpOnly; tanya server siapa yang sedang login
    const [res] = await Promise.all([API.get('/auth/me'), refreshSettings()]);
    if (res.success && res.user) {
        startSession(res.user);
    } else {
        showLogin();
    }
}

/* ==========================================================================
   AUTHENTICATION & SESSION & PERMISSIONS
   ========================================================================== */

const ALL_PERMISSION_KEYS = [
    'menu_dashboard', 'menu_master', 'menu_transaksi', 'menu_laporan', 'menu_akses',
    'sub_asset', 'sub_category', 'sub_room', 'sub_location', 'sub_status', 'sub_supplier',
    'sub_loan', 'sub_inbound', 'sub_outbound', 'sub_booking', 'sub_stock_opname',
    'sub_report_history', 'sub_report_loan', 'sub_report_booking',
    'sub_user_list', 'sub_access_list'
];

function renderCurrentUser() {
    const userNameEl = document.getElementById('currentUserName');
    const userRoleEl = document.getElementById('currentUserRole');
    const userAvatarEl = document.getElementById('currentUserAvatar');

    if (userNameEl) userNameEl.textContent = currentUser.name || currentUser.username;
    if (userRoleEl) {
        userRoleEl.textContent = currentUser.divisi ? `${currentUser.divisi} (${currentUser.level || 'Staff'})` : 'Staff';
    }
    if (userAvatarEl) {
        userAvatarEl.textContent = (currentUser.name || currentUser.username).charAt(0).toUpperCase();
    }
}

function hasPermission(key) {
    return !!currentUser && Array.isArray(currentUser.permissions) && currentUser.permissions.includes(key);
}

/** Tampilkan aplikasi untuk user yang sudah login. Izin yang dipakai berasal dari server. */
function startSession(user) {
    currentUser = user;
    document.getElementById('loginScreen').hidden = true;
    document.getElementById('appContainer').hidden = false;

    renderCurrentUser();
    applyUserPermissions(currentUser.permissions);
    applyReportPermissions();
    if (hasPermission('admin_modules')) loadSyncReview(); // jumlah di menu

    if (!appBooted) {
        initNavigation();
        initModals();
        appBooted = true;
    }

    // Buka halaman pertama yang boleh diakses user
    const firstItem = Array.from(document.querySelectorAll('.nav-item[data-view]'))
        .find(el => el.style.display !== 'none');
    const view = firstItem ? firstItem.getAttribute('data-view') : 'dashboard';
    document.querySelectorAll('.nav-item[data-view]').forEach(n => n.classList.toggle('active', n === firstItem));
    loadView(view);
}

function showLogin() {
    currentUser = null;
    document.getElementById('appContainer').hidden = true;
    document.getElementById('loginScreen').hidden = false;
    const form = document.getElementById('loginForm');
    if (form) form.reset();
    const err = document.getElementById('loginError');
    if (err) err.textContent = '';
    const userInput = document.getElementById('loginUsername');
    if (userInput) userInput.focus();
}

/** Muat ulang izin dari server (mis. setelah hak akses diubah). */
async function refreshSession() {
    const res = await API.get('/auth/me');
    if (res.success && res.user) {
        currentUser = res.user;
        renderCurrentUser();
        applyUserPermissions(currentUser.permissions);
        applyReportPermissions();
    }
}

function applyUserPermissions(permissions) {
    if (!permissions || !Array.isArray(permissions)) {
        permissions = [];
    }

    // Filter all nav items with data-perm
    const navItems = document.querySelectorAll('.nav-item[data-perm]');
    navItems.forEach(item => {
        const permKey = item.getAttribute('data-perm');
        item.style.display = permissions.includes(permKey) ? 'flex' : 'none';
    });

    // Check parent nav-section headers with data-group
    const navSections = document.querySelectorAll('.nav-section[data-group]');
    navSections.forEach(section => {
        const visibleItems = Array.from(section.querySelectorAll('.nav-item[data-perm]')).filter(
            el => el.style.display !== 'none'
        );
        section.style.display = visibleItems.length > 0 ? 'block' : 'none';
    });
}

/** Kartu dan tabel di halaman Laporan mengikuti izin sub_report_*. */
function applyReportPermissions() {
    document.querySelectorAll('[data-report-perm]').forEach(el => {
        el.hidden = !hasPermission(el.getAttribute('data-report-perm'));
    });
    // Tombol pintasan ke modul lain
    document.querySelectorAll('[data-need]').forEach(el => {
        el.hidden = !hasPermission(el.getAttribute('data-need'));
    });
}

function initLoginForm() {
    const form = document.getElementById('loginForm');
    if (!form) return;

    const pwd = document.getElementById('loginPassword');
    const toggle = document.getElementById('togglePassword');
    toggle.addEventListener('click', () => {
        const show = pwd.type === 'password';
        pwd.type = show ? 'text' : 'password';
        toggle.textContent = show ? 'Sembunyikan' : 'Tampilkan';
        toggle.setAttribute('aria-pressed', String(show));
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = document.getElementById('loginError');
        const btn = document.getElementById('loginSubmit');
        err.textContent = '';
        btn.disabled = true;
        const res = await API.post('/auth/login', {
            username: document.getElementById('loginUsername').value.trim(),
            password: pwd.value
        });
        btn.disabled = false;

        if (res.success && res.user) {
            startSession(res.user);
        } else {
            err.textContent = res.message || 'Login gagal.';
            pwd.value = '';
            pwd.focus();
        }
    });
}

async function logout() {
    if (confirm('Apakah Anda yakin ingin keluar dari sistem?')) {
        await API.post('/auth/logout', {});
        window.location.reload();
    }
}

/* ==========================================================================
   THEME TOGGLING (DARK / LIGHT)
   ========================================================================== */

function initTheme() {
    const savedTheme = localStorage.getItem('inventory_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);

    const themeToggleBtn = document.getElementById('themeToggleBtn');
    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            const current = document.documentElement.getAttribute('data-theme');
            const next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem('inventory_theme', next);
        });
    }
}

/* ==========================================================================
   DATABASE STATUS CHECKER
   ========================================================================== */

async function checkDbStatus() {
    const pill = document.getElementById('dbStatusPill');
    const text = document.getElementById('dbStatusText');
    if (!pill || !text) return;

    try {
        const res = await API.get('/auth/profile');
        if (res.isDbConnected) {
            pill.className = 'db-status-pill online';
            text.textContent = 'MySQL Online';
        } else {
            pill.className = 'db-status-pill offline';
            text.textContent = 'Mode Offline (Demo)';
        }
    } catch (e) {
        pill.className = 'db-status-pill offline';
        text.textContent = 'Server Offline';
    }
}

/* ==========================================================================
   NAVIGATION & VIEW SWITCHER
   ========================================================================== */

function initNavigation() {
    const navItems = document.querySelectorAll('.nav-item[data-view]');
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const view = item.getAttribute('data-view');
            loadView(view);

            // Update active sidebar nav
            navItems.forEach(n => n.classList.remove('active'));
            item.classList.add('active');
        });
    });
    initMobileMenu();
}

/** Menu samping di layar kecil. Di layar lebar menu selalu tampil dan fungsi ini tidak berpengaruh. */
function initMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    const openBtn = document.getElementById('menuOpen');
    const main = document.getElementById('mainWrapper');

    const toggle = (open, refocus = false) => {
        if (open === sidebar.classList.contains('open')) return;
        sidebar.classList.toggle('open', open);
        main.inert = open; // isi halaman di belakang menu tidak bisa disentuh atau difokus
        openBtn.setAttribute('aria-expanded', open);
        if (open) document.getElementById('menuClose').focus();
        else if (refocus) openBtn.focus();
    };

    openBtn.addEventListener('click', () => toggle(true));
    document.getElementById('menuClose').addEventListener('click', () => toggle(false, true));
    document.getElementById('menuBackdrop').addEventListener('click', () => toggle(false, true));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false, true); });
    // Memilih menu, tanda tangan, atau keluar menutup panel
    sidebar.addEventListener('click', e => { if (e.target.closest('.nav-item, .btn-signature, .btn-logout')) toggle(false); });
    window.matchMedia('(max-width: 1024px)').addEventListener('change', () => toggle(false));
}

function loadView(viewName) {
    currentView = viewName;

    // Hide all view sections
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));

    // Show target section
    const target = document.getElementById(`view-${viewName}`);
    if (target) {
        target.classList.add('active');
    }

    // Update topbar title
    const titleEl = document.getElementById('pageTitle');
    const descEl = document.getElementById('pageDesc');

    const titles = {
        'dashboard': ['Dashboard Utama', 'Ringkasan operasional dan status inventaris terkini'],
        'assets': ['Data Barang', 'Kelola stok, spesifikasi, dan barcode barang'],
        'settings': ['Pengaturan Aplikasi', 'Identitas perusahaan, ikon, dan aturan yang berlaku untuk semua pengguna'],
        'sync-review': ['Perlu Diperiksa', 'Transaksi dari Desktop yang belum bisa dicatat dan menunggu keputusan admin'],
        'modules': ['Pengaturan Modul', 'Nyalakan atau matikan modul untuk semua pengguna'],
        'categories': ['Kategori Barang', 'Kelompokkan barang berdasarkan jenis dan tipe aset/habis pakai'],
        'rooms': ['Ruang Pertemuan / Rapat', 'Daftar ruangan rapat yang tersedia untuk reservasi kantor'],
        'locations': ['Lokasi Penyimpanan', 'Daftar gedung, lantai, dan ruang penyimpanan inventaris'],
        'statuses': ['Status Inventaris', 'Pengaturan label status ketersediaan barang'],
        'suppliers': ['Data Supplier / Vendor', 'Daftar penyedia barang dan kontak vendor resmi'],
        'loans': ['Peminjaman Barang', 'Pencatatan sirkulasi peminjaman dan pengembalian aset'],
        'inbounds': ['Barang Masuk', 'Pencatatan penerimaan barang dari supplier dan penambahan stok'],
        'outbounds': ['Barang Keluar', 'Pencatatan pengiriman ke pelanggan dan pemakaian internal'],
        'bookings': ['Booking Ruangan Rapat', 'Jadwal pemesanan ruangan dan pencegahan tabrakan jam'],
        'stock-opname': ['Stock Opname', 'Audit berkala komparasi stok fisik riil dengan sistem'],
        'reports': ['Laporan & Cetak Dokumen', 'Pusat ekspor Excel dan cetak fisik dokumen resmi'],
        'users': ['Manajemen Pengguna & Divisi', 'Kelola data pengguna dan penugasan divisi / grup hak akses'],
        'access': ['List Akses & Hak Akses Divisi', 'Atur hak akses menu & submenu berdasarkan divisi kerja']
    };

    if (titles[viewName]) {
        if (titleEl) titleEl.textContent = titles[viewName][0];
        if (descEl) descEl.textContent = titles[viewName][1];
    }

    // Load data for the active view
    switch (viewName) {
        case 'dashboard': loadDashboardData(); break;
        case 'assets': loadAssetLocations(); loadAssetsData(); break;
        case 'categories': loadCategoriesData(); break;
        case 'rooms': loadRoomsData(); break;
        case 'locations': loadLocationsData(); break;
        case 'statuses': loadStatusesData(); break;
        case 'suppliers': loadSuppliersData(); break;
        case 'loans': loadLoansData(); break;
        case 'inbounds': loadInboundsData(); break;
        case 'outbounds': loadOutboundsData(); break;
        case 'bookings': loadBookingsData(); break;
        case 'stock-opname': loadStockOpnameData(); break;
        case 'reports': loadReportsData(); break;
        case 'users': loadUsersData(); break;
        case 'access': loadAccessData(); break;
        case 'sync-review': loadSyncReview(); break;
        case 'modules': loadModulesData(); break;
        case 'settings': loadSettingsForm(); break;
    }
}

/* ==========================================================================
   1. DASHBOARD MODULE
   ========================================================================== */

async function loadDashboardData() {
    const res = await API.get('/stats/dashboard');
    if (!res.success) return;

    const { stats, recentLoans, upcomingBookings, categoryStats } = res;

    // Stat cards
    document.getElementById('statTotalAssets').textContent = stats.totalAssets || 0;
    document.getElementById('statTotalQty').textContent = (stats.totalQuantity || 0) + ' item';
    document.getElementById('statActiveLoans').textContent = stats.activeLoans || 0;
    document.getElementById('statTodayBookings').textContent = stats.todayBookings || 0;
    document.getElementById('statLowStock').textContent = stats.lowStock || 0;

    // Bagian peminjaman/booking hanya tampil bila modulnya aktif dan boleh dilihat user
    document.getElementById('cardActiveLoans').hidden = document.getElementById('cardRecentLoans').hidden = !recentLoans;
    document.getElementById('cardTodayBookings').hidden = document.getElementById('cardAgenda').hidden = !upcomingBookings;
    document.getElementById('dashGrid').style.gridTemplateColumns = recentLoans ? '2fr 1fr' : '1fr';

    // Category breakdown list
    const catContainer = document.getElementById('dashCategoryList');
    if (catContainer && categoryStats) {
        if (categoryStats.length === 0) {
            catContainer.innerHTML = '<p class="text-muted" style="font-size:13px;">Belum ada kategori terdaftar.</p>';
        } else {
            catContainer.innerHTML = categoryStats.map(c => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid var(--border);">
                    <div>
                        <div style="font-weight:600; font-size:13.5px;">${escapeHtml(c.name)}</div>
                        <div style="font-size:11.5px; color:var(--text-muted);">${c.asset_count} Jenis Barang</div>
                    </div>
                    <span class="badge badge-info" style="font-size:12px;">${c.total_stock} unit</span>
                </div>
            `).join('');
        }
    }

    // Recent loans table
    const loanTableBody = document.querySelector('#dashRecentLoansTable tbody');
    if (loanTableBody && recentLoans) {
        if (recentLoans.length === 0) {
            loanTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">Tidak ada transaksi peminjaman terbaru.</td></tr>';
        } else {
            loanTableBody.innerHTML = recentLoans.map(l => `
                <tr>
                    <td><strong>${escapeHtml(l.pic_name)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(l.division)}</small></td>
                    <td>${barcodeBadge(l.barcode_code)} ${escapeHtml(l.asset_name)}</td>
                    <td>${l.loan_date}</td>
                    <td>${getStatusBadge(l.status)}</td>
                </tr>
            `).join('');
        }
    }

    // Upcoming Bookings
    const bookingList = document.getElementById('dashUpcomingBookings');
    if (bookingList && upcomingBookings) {
        if (upcomingBookings.length === 0) {
            bookingList.innerHTML = '<p class="text-muted" style="font-size:13px;">Tidak ada agenda rapat terjadwal hari ini.</p>';
        } else {
            bookingList.innerHTML = upcomingBookings.map(b => `
                <div style="background-color:var(--bg-subtle); padding:14px; border-radius:var(--radius-md); margin-bottom:10px; border-left:3px solid var(--primary);">
                    <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                        <strong style="font-size:13.5px;">${escapeHtml(b.room_name)}</strong>
                        <span class="badge badge-success" style="font-size:11px;">${b.status}</span>
                    </div>
                    <div style="font-size:12px; color:var(--text-secondary); margin-bottom:4px;">
                        ${icon('clock')} ${b.start_time.substring(11, 16)} - ${b.end_time.substring(11, 16)} WIB
                    </div>
                    <div style="font-size:12px; color:var(--text-muted);">
                        ${icon('user')} ${escapeHtml(b.pic_name)} (${escapeHtml(b.division)})
                    </div>
                </div>
            `).join('');
        }
    }
}

/* ==========================================================================
   2. MASTER ASSET MODULE
   ========================================================================== */

let assetsList = [];

async function loadAssetsData() {
    const search = document.getElementById('searchAssetInput')?.value || '';
    const res = await API.get(`/assets?search=${encodeURIComponent(search)}`);
    if (!res.success) return;

    assetsList = res.data || [];
    showAssets();
}

/** Isi filter lokasi; pilihan yang sedang dipakai dipertahankan. */
async function loadAssetLocations() {
    const res = await API.get('/locations');
    if (!res.success) return;
    const select = document.getElementById('filterAssetLocation');
    const chosen = select.value;
    select.innerHTML = `<option value="">Semua Lokasi</option>${locationOptions(res.data)}`;
    select.value = res.data.some(l => String(l.location_id) === chosen) ? chosen : '';
    if (select.value !== chosen) showAssets();
}

/** Tampilkan barang sesuai filter lokasi. Barang yang stoknya habis ikut lokasi utamanya, sama dengan kolom Lokasi. */
function showAssets() {
    const id = document.getElementById('filterAssetLocation').value;
    renderAssetsTable(!id ? assetsList : assetsList.filter(a => (a.stocks?.length ? stockAt(a, id) > 0 : String(a.location_id) === id)));
}

function renderAssetsTable(items) {
    const tbody = document.querySelector('#assetsTable tbody');
    if (!tbody) return;

    if (items.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="empty-state">
                        <h4>Tidak ada data aset ditemukan</h4>
                        <p>${document.getElementById('searchAssetInput').value || document.getElementById('filterAssetLocation').value
                            ? 'Coba ubah kata pencarian atau filter lokasi.' : 'Klik tombol "Tambah Barang Baru" untuk mendaftarkan barang baru.'}</p>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = items.map((a, idx) => `
        <tr>
            <td>${idx + 1}</td>
            <td>${barcodeBadge(a.barcode_code)}</td>
            <td>
                <strong>${escapeHtml(a.name)}</strong>
                ${a.specification ? `<br><small style="color:var(--text-muted); font-size:11.5px;">${escapeHtml(a.specification)}</small>` : ''}
            </td>
            <td>${escapeHtml(a.category_name || '-')}</td>
            <td><strong>${a.quantity}</strong> ${escapeHtml(a.unit || 'pcs')}</td>
            <td>${getStatusBadge(a.status)}</td>
            <td>${stockPlacesHtml(a)}</td>
            <td style="white-space:nowrap;">
                <button class="btn btn-secondary btn-sm" onclick="openEditAssetModal(${a.asset_id})">${icon('pencil')} Edit</button>
                <button class="btn btn-danger btn-sm" onclick="confirmDeleteAsset(${a.asset_id}, '${escapeHtml(a.name)}')" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>
            </td>
        </tr>
    `).join('');
}

/* ---------- Stok per lokasi ---------- */

/** Jumlah satu barang di satu lokasi. */
const stockAt = (item, locationId) => item.stocks?.find(s => String(s.location_id) === String(locationId))?.quantity || 0;

/** "50 di Gudang Material dan 3 di Kantor (HO)" */
const stockPlaces = stocks => stocks.map(s => `${s.quantity} di ${s.name}`).join(' dan ');

/** Satu lokasi cukup namanya; lebih dari satu disertai jumlahnya. */
function stockPlacesHtml(item) {
    const stocks = item.stocks || [];
    if (stocks.length === 0) return `<span style="color:var(--text-secondary);">${escapeHtml(item.location_name || '-')}</span>`;
    if (stocks.length === 1) return escapeHtml(stocks[0].name);
    return `<div class="stock-places">${stocks.map(s => `<div>${escapeHtml(s.name)}: <strong>${s.quantity}</strong></div>`).join('')}</div>`;
}

const locationOptions = locations => locations.map(l => `<option value="${l.location_id}">${escapeHtml(l.name)}</option>`).join('');

/** Lokasi yang menyimpan jenis barang terbanyak, dipakai sebagai pilihan awal. */
function busiestLocation(assets, locations) {
    const count = l => assets.filter(a => stockAt(a, l.location_id) > 0).length;
    return locations.reduce((best, l) => (!best || count(l) > count(best) ? l : best), null)?.location_id ?? '';
}

/** Formulir barang: stok hanya diisi saat barang baru. Setelah itu tampil rinciannya per lokasi. */
function showAssetStock(asset) {
    document.getElementById('assetQtyGroup').hidden = !!asset;
    document.getElementById('assetQty').disabled = !!asset;
    document.getElementById('assetStockGroup').hidden = !asset;
    document.getElementById('assetLocationHint').textContent = asset
        ? 'Mengganti ini tidak memindahkan stok. Untuk memindahkan, catat Barang Keluar ke gudang sendiri.' : 'Stok awal disimpan di sini. Kosong berarti di kantor.';
    if (asset) {
        document.getElementById('assetStocks').innerHTML = asset.stocks?.length
            ? asset.stocks.map(s => `<div>${escapeHtml(s.name)}: <strong>${s.quantity}</strong> ${escapeHtml(asset.unit || 'pcs')}</div>`).join('') : '<div>Stok kosong</div>';
    }
}

async function openAddAssetModal() {
    document.getElementById('assetForm').reset();
    document.getElementById('assetId').value = '';
    document.getElementById('assetModalTitle').textContent = 'Tambah Barang Baru';
    document.getElementById('assetBarcode').readOnly = false;
    showAssetStock(null);

    // Populate Category, Supplier, Location options
    await populateAssetDropdowns();

    // Auto-generate next barcode code
    const codeRes = await API.get('/assets/next-code');
    if (codeRes.success) {
        document.getElementById('assetBarcode').value = codeRes.code;
    }

    openModal('assetModal');
}

async function openEditAssetModal(id) {
    const asset = assetsList.find(a => a.asset_id == id);
    if (!asset) return;

    await populateAssetDropdowns();

    document.getElementById('assetModalTitle').textContent = 'Ubah Data Barang';
    document.getElementById('assetId').value = asset.asset_id;
    document.getElementById('assetBarcode').value = asset.barcode_code || '';
    document.getElementById('assetBarcode').readOnly = true; // barcode tetap, sudah tercetak di label barang
    document.getElementById('assetName').value = asset.name || '';
    document.getElementById('assetCategory').value = asset.category_id || '';
    document.getElementById('assetSupplier').value = asset.supplier_id || '';
    document.getElementById('assetLocation').value = asset.location_id || '';
    showAssetStock(asset);
    document.getElementById('assetUnit').value = asset.unit || 'pcs';
    document.getElementById('assetStatus').value = asset.status || 'Tersedia';
    document.getElementById('assetSpec').value = asset.specification || '';

    openModal('assetModal');
}

async function populateAssetDropdowns() {
    const [cats, sups, locs, stats] = await Promise.all([
        API.get('/categories'),
        API.get('/suppliers'),
        API.get('/locations'),
        API.get('/statuses')
    ]);

    const catSelect = document.getElementById('assetCategory');
    if (catSelect && cats.data) {
        catSelect.innerHTML = '<option value="">-- Pilih Kategori --</option>' +
            cats.data.map(c => `<option value="${c.category_id}">${escapeHtml(c.name)} (${escapeHtml(CATEGORY_TYPES[c.type]?.label || c.type)})</option>`).join('');
    }

    const supSelect = document.getElementById('assetSupplier');
    if (supSelect && sups.data) {
        supSelect.innerHTML = '<option value="">-- Tidak Ada / Opsional --</option>' +
            sups.data.map(s => `<option value="${s.supplier_id}">${escapeHtml(s.name)}</option>`).join('');
    }

    const locSelect = document.getElementById('assetLocation');
    if (locSelect && locs.data) {
        locSelect.innerHTML = '<option value="">-- Pilih Lokasi --</option>' + locationOptions(locs.data);
    }

    const statSelect = document.getElementById('assetStatus');
    if (statSelect && stats.data) {
        statSelect.innerHTML = stats.data.map(st => `<option value="${st.name}">${escapeHtml(st.name)}</option>`).join('');
    }
}

async function handleAssetSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('assetId').value;
    const payload = {
        barcode_code: document.getElementById('assetBarcode').value,
        name: document.getElementById('assetName').value,
        category_id: document.getElementById('assetCategory').value,
        supplier_id: document.getElementById('assetSupplier').value,
        location_id: document.getElementById('assetLocation').value,
        ...(id ? {} : { quantity: document.getElementById('assetQty').value }),
        unit: document.getElementById('assetUnit').value,
        status: document.getElementById('assetStatus').value,
        specification: document.getElementById('assetSpec').value
    };

    let res;
    if (id) {
        res = await API.put(`/assets/${id}`, payload);
    } else {
        res = await API.post('/assets', payload);
    }

    if (res.success) {
        showToast(res.message, 'success');
        closeModal('assetModal');
        loadAssetsData();
    } else {
        showToast(res.message, 'error');
    }
}

async function confirmDeleteAsset(id, name) {
    if (confirm(`Yakin ingin menghapus aset "${name}"?`)) {
        const res = await API.delete(`/assets/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadAssetsData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

/* ==========================================================================
   3. MASTER CATEGORIES
   ========================================================================== */

// "ATK" adalah sebutan versi Desktop untuk barang habis pakai
const CATEGORY_TYPES = {
    DAGANGAN: { label: 'Barang Dagangan', badge: 'badge-success' },
    ASET: { label: 'Aset', badge: 'badge-info' },
    CONSUMABLE: { label: 'Habis Pakai', badge: 'badge-warning' },
    ATK: { label: 'Habis Pakai', badge: 'badge-warning' }
};

let categoriesList = [];

async function loadCategoriesData() {
    const res = await API.get('/categories');
    if (!res.success) return;
    categoriesList = res.data || [];

    const tbody = document.querySelector('#categoriesTable tbody');
    if (!tbody) return;

    tbody.innerHTML = categoriesList.map((c, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(c.name)}</strong></td>
            <td><span class="badge ${CATEGORY_TYPES[c.type]?.badge || 'badge-warning'}">${escapeHtml(CATEGORY_TYPES[c.type]?.label || c.type)}</span></td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="openEditCategoryModal(${c.category_id})">${icon('pencil')} Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteCategory(${c.category_id})" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>
            </td>
        </tr>
    `).join('');
}

function openAddCategoryModal() {
    document.getElementById('categoryForm').reset();
    document.getElementById('categoryId').value = '';
    document.getElementById('categoryModalTitle').textContent = 'Tambah Kategori';
    openModal('categoryModal');
}

function openEditCategoryModal(id) {
    const cat = categoriesList.find(c => c.category_id == id);
    if (!cat) return;
    document.getElementById('categoryModalTitle').textContent = 'Edit Kategori';
    document.getElementById('categoryId').value = cat.category_id;
    document.getElementById('categoryName').value = cat.name;
    document.getElementById('categoryType').value = cat.type === 'ATK' ? 'CONSUMABLE' : cat.type;
    openModal('categoryModal');
}

async function handleCategorySubmit(e) {
    e.preventDefault();
    const id = document.getElementById('categoryId').value;
    const payload = {
        name: document.getElementById('categoryName').value,
        type: document.getElementById('categoryType').value
    };
    const res = id ? await API.put(`/categories/${id}`, payload) : await API.post('/categories', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('categoryModal');
        loadCategoriesData();
    } else {
        showToast(res.message, 'error');
    }
}

async function deleteCategory(id) {
    if (confirm('Hapus kategori ini?')) {
        const res = await API.delete(`/categories/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadCategoriesData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

/* ==========================================================================
   4. MASTER ROOMS
   ========================================================================== */

let roomsList = [];

async function loadRoomsData() {
    const res = await API.get('/rooms');
    if (!res.success) return;
    roomsList = res.data || [];

    const tbody = document.querySelector('#roomsTable tbody');
    if (!tbody) return;

    tbody.innerHTML = roomsList.map((r, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td>${escapeHtml(r.description || '-')}</td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="openEditRoomModal(${r.room_id})">${icon('pencil')} Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteRoom(${r.room_id})" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>
            </td>
        </tr>
    `).join('');
}

function openAddRoomModal() {
    document.getElementById('roomForm').reset();
    document.getElementById('roomId').value = '';
    document.getElementById('roomModalTitle').textContent = 'Tambah Ruangan';
    openModal('roomModal');
}

function openEditRoomModal(id) {
    const r = roomsList.find(x => x.room_id == id);
    if (!r) return;
    document.getElementById('roomModalTitle').textContent = 'Edit Ruangan';
    document.getElementById('roomId').value = r.room_id;
    document.getElementById('roomName').value = r.name;
    document.getElementById('roomDesc').value = r.description || '';
    openModal('roomModal');
}

async function handleRoomSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('roomId').value;
    const payload = {
        name: document.getElementById('roomName').value,
        description: document.getElementById('roomDesc').value
    };
    const res = id ? await API.put(`/rooms/${id}`, payload) : await API.post('/rooms', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('roomModal');
        loadRoomsData();
    } else {
        showToast(res.message, 'error');
    }
}

async function deleteRoom(id) {
    if (confirm('Hapus data ruangan ini?')) {
        const res = await API.delete(`/rooms/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadRoomsData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

/* ==========================================================================
   5. MASTER LOCATIONS, STATUSES, & SUPPLIERS
   ========================================================================== */

let locationsList = [];
async function loadLocationsData() {
    const res = await API.get('/locations');
    if (!res.success) return;
    locationsList = res.data || [];
    const tbody = document.querySelector('#locationsTable tbody');
    if (!tbody) return;
    tbody.innerHTML = locationsList.map((l, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(l.name)}</strong></td>
            <td style="white-space:nowrap;">${l.item_count ? `${l.item_count} jenis barang` : 'Kosong'}</td>
            <td>${l.address ? escapeHtml(l.address) : '<span style="color:var(--text-secondary);">Belum diisi</span>'}</td>
            <td>${escapeHtml(l.description || '-')}</td>
            <td style="white-space:nowrap;">
                <button class="btn btn-secondary btn-sm" onclick="openEditLocationModal(${l.location_id})">${icon('pencil')} Edit</button>
                ${l.is_office ? '' : `<button class="btn btn-danger btn-sm" onclick="deleteLocation(${l.location_id})" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>`}
            </td>
        </tr>
    `).join('');
}

/** Alamat kantor diatur di Pengaturan Aplikasi, jadi di sini hanya ditampilkan. */
function lockLocationAddress(locked) {
    document.getElementById('locationAddress').readOnly = locked;
    document.getElementById('locationAddressHint').textContent = locked
        ? 'Alamat kantor mengikuti menu Pengaturan Aplikasi.' : 'Dipakai sebagai alamat asal atau tujuan di Surat Jalan.';
}

function openAddLocationModal() {
    document.getElementById('locationForm').reset();
    lockLocationAddress(false);
    document.getElementById('locationId').value = '';
    document.getElementById('locationModalTitle').textContent = 'Tambah Lokasi';
    openModal('locationModal');
}

function openEditLocationModal(id) {
    const l = locationsList.find(x => x.location_id == id);
    if (!l) return;
    document.getElementById('locationModalTitle').textContent = 'Edit Lokasi';
    document.getElementById('locationId').value = l.location_id;
    document.getElementById('locationName').value = l.name;
    document.getElementById('locationDesc').value = l.description || '';
    document.getElementById('locationAddress').value = l.address || '';
    lockLocationAddress(!!l.is_office);
    openModal('locationModal');
}

async function handleLocationSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('locationId').value;
    const payload = {
        name: document.getElementById('locationName').value,
        description: document.getElementById('locationDesc').value,
        address: document.getElementById('locationAddress').value
    };
    const res = id ? await API.put(`/locations/${id}`, payload) : await API.post('/locations', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('locationModal');
        loadLocationsData();
    } else {
        showToast(res.message, 'error');
    }
}

async function deleteLocation(id) {
    if (confirm('Hapus lokasi ini?')) {
        const res = await API.delete(`/locations/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadLocationsData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

// Statuses
let statusesList = [];
async function loadStatusesData() {
    const res = await API.get('/statuses');
    if (!res.success) return;
    statusesList = res.data || [];
    const tbody = document.querySelector('#statusesTable tbody');
    if (!tbody) return;
    tbody.innerHTML = statusesList.map((s, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(s.name)}</strong></td>
            <td>${escapeHtml(s.description || '-')}</td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="openEditStatusModal(${s.status_id})">${icon('pencil')} Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteStatus(${s.status_id})" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>
            </td>
        </tr>
    `).join('');
}

function openAddStatusModal() {
    document.getElementById('statusForm').reset();
    document.getElementById('statusId').value = '';
    document.getElementById('statusModalTitle').textContent = 'Tambah Status';
    openModal('statusModal');
}

function openEditStatusModal(id) {
    const s = statusesList.find(x => x.status_id == id);
    if (!s) return;
    document.getElementById('statusModalTitle').textContent = 'Edit Status';
    document.getElementById('statusId').value = s.status_id;
    document.getElementById('statusName').value = s.name;
    document.getElementById('statusDesc').value = s.description || '';
    openModal('statusModal');
}

async function handleStatusSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('statusId').value;
    const payload = {
        name: document.getElementById('statusName').value,
        description: document.getElementById('statusDesc').value
    };
    const res = id ? await API.put(`/statuses/${id}`, payload) : await API.post('/statuses', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('statusModal');
        loadStatusesData();
    } else {
        showToast(res.message, 'error');
    }
}

async function deleteStatus(id) {
    if (confirm('Hapus status ini?')) {
        const res = await API.delete(`/statuses/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadStatusesData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

// Suppliers
let suppliersList = [];
async function loadSuppliersData() {
    const res = await API.get('/suppliers');
    if (!res.success) return;
    suppliersList = res.data || [];
    const tbody = document.querySelector('#suppliersTable tbody');
    if (!tbody) return;
    tbody.innerHTML = suppliersList.map((s, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(s.name)}</strong></td>
            <td>${icon('phone')} ${escapeHtml(s.phone || '-')}</td>
            <td>${icon('mail')} ${escapeHtml(s.email || '-')}</td>
            <td>${escapeHtml(s.address || '-')}</td>
            <td>
                <button class="btn btn-secondary btn-sm" onclick="openEditSupplierModal(${s.supplier_id})">${icon('pencil')} Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteSupplier(${s.supplier_id})" title="Hapus" aria-label="Hapus">${icon('trash-2')}</button>
            </td>
        </tr>
    `).join('');
}

function openAddSupplierModal() {
    document.getElementById('supplierForm').reset();
    document.getElementById('supplierId').value = '';
    document.getElementById('supplierModalTitle').textContent = 'Tambah Supplier';
    openModal('supplierModal');
}

function openEditSupplierModal(id) {
    const s = suppliersList.find(x => x.supplier_id == id);
    if (!s) return;
    document.getElementById('supplierModalTitle').textContent = 'Edit Supplier';
    document.getElementById('supplierId').value = s.supplier_id;
    document.getElementById('supplierName').value = s.name;
    document.getElementById('supplierPhone').value = s.phone || '';
    document.getElementById('supplierEmail').value = s.email || '';
    document.getElementById('supplierAddress').value = s.address || '';
    openModal('supplierModal');
}

async function handleSupplierSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('supplierId').value;
    const payload = {
        name: document.getElementById('supplierName').value,
        phone: document.getElementById('supplierPhone').value,
        email: document.getElementById('supplierEmail').value,
        address: document.getElementById('supplierAddress').value
    };
    const res = id ? await API.put(`/suppliers/${id}`, payload) : await API.post('/suppliers', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('supplierModal');
        loadSuppliersData();
    } else {
        showToast(res.message, 'error');
    }
}

async function deleteSupplier(id) {
    if (confirm('Hapus data supplier ini?')) {
        const res = await API.delete(`/suppliers/${id}`);
        if (res.success) {
            showToast(res.message, 'success');
            loadSuppliersData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

/* ==========================================================================
   6. TRANSAKSI: PEMINJAMAN BARANG (LOANS)
   ========================================================================== */

let loansList = [];

async function loadLoansData() {
    const filterStatus = document.getElementById('filterLoanStatus')?.value || '';
    const res = await API.get(`/loans?status=${encodeURIComponent(filterStatus)}`);
    if (!res.success) return;
    loansList = res.data || [];

    const tbody = document.querySelector('#loansTable tbody');
    if (!tbody) return;

    if (loansList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; color:var(--text-muted); padding:30px;">Tidak ada catatan peminjaman.</td></tr>';
        return;
    }

    tbody.innerHTML = loansList.map((l, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>
                <strong>${escapeHtml(l.pic_name)}</strong><br>
                <small style="color:var(--text-muted);">${escapeHtml(l.division)}</small>
            </td>
            <td>
                ${barcodeBadge(l.barcode_code)}<br>
                ${escapeHtml(l.asset_name)}
            </td>
            <td><strong>${l.quantity}</strong></td>
            <td>${escapeHtml(l.location_destination || '-')}</td>
            <td>${l.loan_date}</td>
            <td>${l.return_date_estimate || '-'}</td>
            <td>${getStatusBadge(l.status)}</td>
            <td>
                ${l.status === 'Dipinjam' ? `
                    <button class="btn btn-success btn-sm" onclick="returnLoanItem(${l.loan_id})">
                        ${icon('rotate-ccw')} Kembalikan
                    </button>
                ` : `
                    <span style="font-size:12px; color:var(--text-muted);">Selesai</span>
                `}
            </td>
        </tr>
    `).join('');
}

async function openAddLoanModal() {
    document.getElementById('loanForm').reset();
    setDateToday('loanDate');

    // Populate Available Assets dropdown
    const res = await API.get('/assets/available-for-loan');
    const select = document.getElementById('loanAsset');
    if (select && res.data) {
        select.innerHTML = '<option value="">-- Pilih Barang yang Tersedia --</option>' +
            res.data.map(a => `
                <option value="${a.asset_id}">
                    [${a.barcode_code}] ${escapeHtml(a.name)} (Stok: ${a.quantity} ${a.unit || 'pcs'})
                </option>
            `).join('');
    }

    openModal('loanModal');
}

async function handleLoanSubmit(e) {
    e.preventDefault();
    const payload = {
        pic_name: document.getElementById('loanPic').value,
        division: document.getElementById('loanDivision').value,
        asset_id: document.getElementById('loanAsset').value,
        quantity: document.getElementById('loanQty').value,
        location_destination: document.getElementById('loanLocation').value,
        loan_date: document.getElementById('loanDate').value,
        return_date_estimate: document.getElementById('loanReturnEstimate').value,
        purpose: document.getElementById('loanPurpose').value
    };

    const res = await API.post('/loans', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('loanModal');
        loadLoansData();
    } else {
        showToast(res.message, 'error');
    }
}

async function returnLoanItem(loanId) {
    if (confirm('Konfirmasi pengembalian barang ini? Stok barang akan otomatis dipulihkan ke sistem.')) {
        const res = await API.put(`/loans/${loanId}/return`);
        if (res.success) {
            showToast(res.message, 'success');
            loadLoansData();
        } else {
            showToast(res.message, 'error');
        }
    }
}

/* ==========================================================================
   DAFTAR BARANG DI FORM (dipakai Barang Masuk dan Barang Keluar)
   ========================================================================== */
const itemRowStock = {}; // pilihan barang per wadah
let itemRowSeq = 0;

function resetItemRows(listId, assets) {
    itemRowStock[listId] = [...assets].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    document.getElementById(listId).innerHTML = '';
    addItemRow(listId);
}

function addItemRow(listId, focus = false) {
    const n = ++itemRowSeq;
    const row = document.createElement('div');
    row.className = 'ship-item';
    row.innerHTML = `
        <div class="form-group"><label for="item-asset-${n}">Barang *</label>
            <select id="item-asset-${n}" class="form-control" data-field="asset" required>
                <option value="">-- Pilih Barang --</option>
                ${itemRowStock[listId].map(a => `<option value="${a.asset_id}"></option>`).join('')}
            </select><small class="item-stock" id="item-stock-${n}" aria-live="polite"></small></div>
        <div class="form-group"><label for="item-qty-${n}">Jumlah *</label>
            <input type="number" id="item-qty-${n}" class="form-control" data-field="qty" min="1" step="1" value="1" aria-describedby="item-stock-${n}" required></div>
        <div class="form-group"><label for="item-note-${n}">Keterangan</label>
            <input type="text" id="item-note-${n}" class="form-control" data-field="note" maxlength="255"></div>
        <button type="button" class="btn btn-danger btn-sm ship-remove" aria-label="Hapus barang ini" title="Hapus">${icon('trash-2')}</button>`;
    row.querySelector('.ship-remove').addEventListener('click', () => { row.remove(); syncItemRows(listId); });
    row.querySelector('[data-field="asset"]').addEventListener('change', () => syncItemRows(listId));
    // Kekurangan baru ditandai setelah selesai mengetik, tapi langsung hilang begitu jumlahnya cukup
    const qty = row.querySelector('[data-field="qty"]');
    qty.addEventListener('change', () => syncItemRows(listId));
    qty.addEventListener('input', () => { if (qty.validity.customError) syncItemRows(listId); });
    document.getElementById(listId).append(row);
    syncItemRows(listId);
    if (focus) row.querySelector('select').focus();
}

/** Ganti pilihan barang (stoknya bisa berbeda saat merevisi) lalu tulis ulang barisnya. */
function setItemRows(listId, assets, items) {
    resetItemRows(listId, assets);
    items.forEach((item, i) => {
        if (i > 0) addItemRow(listId);
        const row = document.getElementById(listId).lastElementChild;
        row.querySelector('[data-field="asset"]').value = item.asset_id;
        row.querySelector('[data-field="qty"]').value = item.quantity;
        row.querySelector('[data-field="note"]').value = item.note || '';
    });
    syncItemRows(listId);
}

/** Lokasi yang sedang dipilih di formulir pemilik daftar barang ini. */
const itemRowPlace = { inboundItems: 'inboundLocation', outboundItems: 'outboundOrigin' };

/** Tampilkan stok di lokasi terpilih, cegah barang yang sama dipilih dua kali, dan batasi barang keluar sesuai stok di lokasi asalnya. */
function syncItemRows(listId) {
    const rows = [...document.querySelectorAll(`#${listId} .ship-item`)];
    const chosen = rows.map(r => r.querySelector('[data-field="asset"]').value);
    const place = document.getElementById(itemRowPlace[listId]);
    const placeName = place.selectedOptions[0]?.textContent || '';
    const labels = new Map(itemRowStock[listId].map(a => [String(a.asset_id),
        `[${a.barcode_code || '-'}] ${a.name} (${stockAt(a, place.value)} ${a.unit || 'pcs'} di ${placeName})`]));
    rows.forEach((r, i) => {
        r.querySelectorAll('option').forEach(o => {
            if (o.value === '') return;
            o.disabled = o.value !== chosen[i] && chosen.includes(o.value);
            o.textContent = labels.get(o.value);
        });
        const item = itemRowStock[listId].find(a => String(a.asset_id) === chosen[i]);
        const qty = r.querySelector('[data-field="qty"]');
        const hint = r.querySelector('.item-stock');
        const here = item ? stockAt(item, place.value) : 0;
        const others = item ? item.stocks.filter(s => String(s.location_id) !== place.value) : [];
        const short = !!item && listId === 'outboundItems' && Number(qty.value) > here;
        const text = !item ? '' : short
            ? `Stok di ${placeName} hanya ${here}.${others.length ? ` Ada ${stockPlaces(others)}.` : ''}`
            : `${here} di ${placeName}${others.length ? `, ${stockPlaces(others)}` : ''}`;
        qty.setCustomValidity(short ? text : '');
        qty.setAttribute('aria-invalid', String(short));
        hint.classList.toggle('text-short', short);
        if (hint.textContent !== text) hint.textContent = text;
        r.querySelector('.ship-remove').disabled = rows.length === 1;
    });
}

function readItemRows(listId) {
    return [...document.querySelectorAll(`#${listId} .ship-item`)].map(r => ({
        asset_id: r.querySelector('[data-field="asset"]').value,
        quantity: r.querySelector('[data-field="qty"]').value,
        note: r.querySelector('[data-field="note"]').value
    }));
}

/** Tombol hapus riwayat, khusus admin (server juga memeriksanya). */
function deleteTransactionButton(type, id) {
    if (!hasPermission('admin_modules')) return '';
    return `<button class="btn btn-danger btn-sm" onclick="deleteTransaction('${type}', ${id})">${icon('trash-2')} Hapus</button>`;
}

async function deleteTransaction(type, id) {
    const inbound = type === 'inbounds';
    const rows = inbound ? inboundsList : outboundsList;
    const idKey = inbound ? 'inbound_id' : 'outbound_id';
    const items = inbound
        ? rows.filter(o => o[idKey] === id || (o.batch_id && o.batch_id === rows.find(x => x[idKey] === id)?.batch_id))
        : groupOutbounds(rows).find(g => g.outbound_id === id)?.items || [];
    const list = items.map(o => {
        const amount = `${o.quantity} ${o.unit || ''}`.trim();
        if (inbound) return `- ${o.asset_name}: -${amount}${o.location_name ? ` di ${o.location_name}` : ''}`;
        if (o.origin_location_id && o.location_id) return `- ${o.asset_name}: ${amount} kembali dari ${o.location_name} ke ${o.origin_location_name}`;
        return `- ${o.asset_name}: +${amount}${o.origin_location_name ? ` di ${o.origin_location_name}` : ''}`;
    }).join('\n');
    if (!confirm(`Hapus catatan barang ${inbound ? 'masuk' : 'keluar'} ini? Stoknya akan dikembalikan:\n\n${list}\n\nCatatan yang dihapus tidak bisa dipulihkan.`)) return;

    const res = await API.delete(`/${type}/${id}`);
    showToast(res.message, res.success ? 'success' : 'error');
    if (inbound) loadInboundsData();
    else loadOutboundsData();
}

/** Daftar barang di tabel riwayat. */
function itemListHtml(items, sign) {
    return `<ul class="ship-list">${items.map(o => `<li>${barcodeBadge(o.barcode_code)} ${escapeHtml(o.asset_name)} <strong>${sign}${o.quantity} ${escapeHtml(o.unit || '')}</strong>${o.note ? `<br><small style="color:var(--text-secondary);">${escapeHtml(o.note)}</small>` : ''}</li>`).join('')}</ul>`;
}

/* ==========================================================================
   6b. TRANSAKSI: BARANG MASUK (INBOUND)
   ========================================================================== */

let inboundsList = [];

async function loadInboundsData() {
    const res = await API.get('/inbounds');
    if (!res.success) return;
    inboundsList = res.data || [];

    const tbody = document.querySelector('#inboundsTable tbody');
    if (!tbody) return;

    if (inboundsList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:30px;">Belum ada riwayat penerimaan barang.</td></tr>';
        return;
    }

    // Catatan lama tanpa batch tampil satu baris per barang
    const groups = new Map();
    inboundsList.forEach(o => {
        const key = o.batch_id ? `b${o.batch_id}` : `i${o.inbound_id}`;
        if (!groups.has(key)) groups.set(key, { ...o, items: [] });
        groups.get(key).items.push(o);
    });

    tbody.innerHTML = [...groups.values()].map((g, i) => `
        <tr>
            <td>${i + 1}</td>
            <td style="white-space:nowrap;">${g.inbound_date}</td>
            <td>${escapeHtml(g.receipt_number || '-')}${g.doc_number ? `<br><small style="color:var(--text-secondary);">Dok: ${escapeHtml(g.doc_number)}</small>` : ''}</td>
            <td>${escapeHtml(g.supplier_name || '-')}${g.location_name ? `<br><small style="color:var(--text-secondary);">Disimpan di ${escapeHtml(g.location_name)}</small>` : ''}</td>
            <td>${itemListHtml(g.items.map(o => ({ ...o, note: o.notes })), '+')}</td>
            <td>${escapeHtml(g.received_by || '-')}</td>
            <td>${deleteTransactionButton('inbounds', g.inbound_id)}</td>
        </tr>
    `).join('');
}

async function openAddInboundModal() {
    const [assetsRes, suppRes, locsRes] = await Promise.all([
        API.get('/assets'),
        API.get('/suppliers'),
        API.get('/locations')
    ]);
    if (!assetsRes.success || !suppRes.success || !locsRes.success) return;

    document.getElementById('inboundForm').reset();
    setDateToday('inboundDate');
    document.getElementById('inboundSupplier').innerHTML = '<option value="">-- Tanpa Supplier --</option>' +
        suppRes.data.map(s => `<option value="${s.supplier_id}">${escapeHtml(s.name)}</option>`).join('');
    const place = document.getElementById('inboundLocation');
    place.innerHTML = locationOptions(locsRes.data);
    place.value = busiestLocation(assetsRes.data, locsRes.data);
    resetItemRows('inboundItems', assetsRes.data);
    openModal('inboundModal');
}

async function handleInboundSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveInbound');
    if (btn.disabled) return; // masih menyimpan
    const payload = {
        inbound_date: document.getElementById('inboundDate').value,
        doc_number: document.getElementById('inboundDoc').value,
        supplier_id: document.getElementById('inboundSupplier').value,
        location_id: document.getElementById('inboundLocation').value,
        items: readItemRows('inboundItems')
    };

    btn.disabled = true;
    const res = await API.post('/inbounds', payload);
    btn.disabled = false;
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('inboundModal');
        loadInboundsData();
    } else {
        showToast(res.message, 'error');
    }
}

/* ==========================================================================
   7. TRANSAKSI: BARANG KELUAR (OUTBOUND)
   ========================================================================== */

let outboundsList = [];

/** Gabungkan baris menjadi pengiriman. Catatan lama tanpa batch digabung lewat nomor surat jalan + pelanggan. */
function groupOutbounds(rows) {
    const groups = new Map();
    rows.forEach(o => {
        const key = o.batch_id ? `b${o.batch_id}`
            : o.delivery_number && o.customer_name ? `n${o.delivery_number}|${o.customer_name}`.toLowerCase() : `o${o.outbound_id}`;
        if (!groups.has(key)) groups.set(key, { ...o, items: [] });
        groups.get(key).items.push(o);
    });
    return [...groups.values()];
}

const outboundTarget = o => o.customer_name || o.location_name || o.destination || '-';

async function loadOutboundsData() {
    const res = await API.get('/outbounds');
    if (!res.success) return;
    outboundsList = res.data || [];

    const tbody = document.querySelector('#outboundsTable tbody');
    if (!tbody) return;

    if (outboundsList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:30px;">Belum ada riwayat pengeluaran barang.</td></tr>';
        return;
    }

    const small = text => (text ? `<br><small style="color:var(--text-secondary);">${escapeHtml(text)}</small>` : '');
    tbody.innerHTML = groupOutbounds(outboundsList).map((g, i) => `
        <tr>
            <td>${i + 1}</td>
            <td style="white-space:nowrap;">${g.outbound_date}</td>
            <td>${escapeHtml(g.delivery_number || '-')}${small(g.revision ? `Revisi ${g.revision} oleh ${g.revised_by || '-'}` : '')}</td>
            <td>${escapeHtml(g.origin_location_name || g.origin_name || COMPANY.name)}${small(g.origin_name ? g.origin_address : '')}</td>
            <td><strong>${escapeHtml(outboundTarget(g))}</strong>${small(g.destination !== outboundTarget(g) ? g.destination : '')}</td>
            <td>
                ${itemListHtml(g.items.map(o => ({ ...o, note: o.purpose })), 'x ')}
            </td>
            <td><button class="btn btn-secondary btn-sm" onclick="openPrintPreviewModal('delivery', { outbound_id: ${g.outbound_id} })">${icon('printer')} Surat Jalan</button> ${deleteTransactionButton('outbounds', g.outbound_id)}</td>
        </tr>
    `).join('');
}

let savedDestinations = []; // [{ customer_name, destination }], terbaru dulu

/** Saran pelanggan dan alamat dari pengiriman sebelumnya. */
function initOutboundCombos() {
    const customer = document.getElementById('outboundCustomer');
    const destination = document.getElementById('outboundDestination');
    const same = name => (name || '').toLowerCase() === customer.value.trim().toLowerCase();
    const unique = list => [...new Map(list.map(o => [o.value.toLowerCase(), o])).values()];

    attachCombobox(customer, {
        noun: 'pelanggan',
        newLabel: text => `Pelanggan baru: "${text}"`,
        options: () => unique(savedDestinations.filter(d => d.customer_name).map(d => ({ value: d.customer_name }))),
        onChoose: () => {
            const last = savedDestinations.find(d => d.destination && same(d.customer_name));
            if (last && !destination.value.trim()) destination.value = last.destination;
        }
    });
    attachCombobox(destination, {
        noun: 'alamat',
        newLabel: text => `Alamat baru: "${text}"`,
        // Alamat milik pelanggan yang sedang diisi tampil paling atas
        options: () => {
            if (sendToLocation()) return [];
            const list = savedDestinations.filter(d => d.destination).map(d => ({ value: d.destination, hint: d.customer_name, mine: same(d.customer_name) }));
            return unique([...list.filter(d => !d.mine), ...list.filter(d => d.mine)]).sort((x, y) => y.mine - x.mine);
        }
    });
}

let outboundLocations = [];

const sendToLocation = () => document.querySelector('[name="sendTo"]:checked').value === 'location';

async function openAddOutboundModal() {
    const [assetsRes, destRes, locsRes] = await Promise.all([
        API.get('/assets'),
        API.get('/outbounds/destinations'),
        API.get('/locations')
    ]);
    if (!assetsRes.success || !locsRes.success) return;
    savedDestinations = destRes.data || [];
    outboundLocations = locsRes.data;
    outboundAssets = assetsRes.data;
    outboundRevised = null;
    outboundChecked = '';

    document.getElementById('outboundForm').reset();
    // Barang keluar boleh dijadwalkan, tapi tidak boleh mundur
    const outboundDate = document.getElementById('outboundDate');
    outboundDate.min = outboundDate.value = todayWIB();
    const options = locationOptions(outboundLocations);
    const origin = document.getElementById('outboundOrigin');
    origin.innerHTML = options;
    origin.value = busiestLocation(assetsRes.data, outboundLocations);
    document.getElementById('outboundLocation').innerHTML = `<option value="">-- Pilih Gudang --</option>${options}`;
    resetItemRows('outboundItems', assetsRes.data.filter(a => a.quantity > 0));
    syncOutboundOrigin();
    syncOutboundTarget();
    showRevision();
    await suggestOutboundNumber();
    openModal('outboundModal');
}

/* ---------- Nomor surat jalan: terisi nomor berikutnya; nomor yang sudah ada berarti revisi ---------- */
let outboundAssets = [];
let outboundSuggested = ''; // nomor yang diisikan aplikasi; selama tidak diubah, nomor pastinya diberikan server saat disimpan
let outboundChecked = '';   // nomor terakhir yang sudah diperiksa
let outboundRevised = null; // surat yang sedang direvisi

const outboundNumber = () => document.getElementById('outboundDelivery').value.trim();

/** Isi nomor berikutnya menurut tanggal, kecuali pengguna sudah mengetik nomor sendiri. */
async function suggestOutboundNumber() {
    const input = document.getElementById('outboundDelivery');
    const untouched = () => !outboundNumber() || outboundNumber() === outboundSuggested;
    if (!untouched()) return;
    const date = document.getElementById('outboundDate').value;
    const res = await API.get(`/outbounds/next-number?date=${encodeURIComponent(date)}`);
    if (!untouched() || date !== document.getElementById('outboundDate').value) return;
    outboundSuggested = (res.success && res.data.number) || '';
    input.value = outboundSuggested;
}

/** Periksa nomor yang diketik. Hasilnya false bila pengguna perlu melihat dulu keadaan yang baru berubah. */
function checkOutboundNumber() {
    // Klik Simpan juga memicu change pada isian nomor; keduanya memakai satu pemeriksaan yang sama
    outboundChecking ??= runNumberCheck().finally(() => { outboundChecking = null; });
    return outboundChecking;
}
let outboundChecking = null;

async function runNumberCheck() {
    const number = outboundNumber();
    if (number.toLowerCase() === outboundChecked.toLowerCase()) return true;
    let found = null;
    if (number && number !== outboundSuggested) {
        const res = await API.get(`/outbounds/by-number?number=${encodeURIComponent(number)}`);
        if (number !== outboundNumber()) return false; // sudah diganti lagi
        if (!res.success) {
            showToast(res.message, 'error');
            return false;
        }
        found = res.data;
    }
    outboundChecked = number;
    const before = outboundRevised;
    if (found?.outbound_id === before?.outbound_id && found?.revision === before?.revision) return true;
    const empty = !document.getElementById('outboundCustomer').value.trim() && !document.getElementById('outboundLocation').value
        && readItemRows('outboundItems').every(i => !i.asset_id);
    outboundRevised = found;
    const today = todayWIB();
    const date = document.getElementById('outboundDate');
    date.min = found && found.outbound_date < today ? found.outbound_date : today;
    if (!found && date.value < today) date.value = today;
    if (found && empty) loadRevisedShipment();
    else setItemRows('outboundItems', revisableAssets(), readItemRows('outboundItems'));
    showRevision();
    return false;
}

/** Stok yang boleh dipakai: saat merevisi, barang di surat lama dianggap sudah kembali ke asalnya. */
function revisableAssets() {
    const assets = structuredClone(outboundAssets);
    const move = (asset, id, change) => {
        if (!id) return;
        const place = asset.stocks.find(s => s.location_id === id);
        if (place) place.quantity += change;
        else asset.stocks.push({ location_id: id, name: outboundLocations.find(l => l.location_id === id)?.name || '-', quantity: change });
        asset.quantity += change;
    };
    (outboundRevised?.items || []).forEach(i => {
        const asset = assets.find(a => a.asset_id === i.asset_id);
        if (!asset) return;
        const transfer = i.origin_location_id && i.location_id;
        move(asset, i.origin_location_id || asset.location_id, i.quantity);
        if (transfer) move(asset, i.location_id, -i.quantity);
    });
    return assets.filter(a => a.quantity > 0);
}

/** Isi formulir dengan surat yang direvisi. */
function loadRevisedShipment() {
    const s = outboundRevised;
    const set = (id, value) => { document.getElementById(id).value = value ?? ''; };
    set('outboundDate', s.outbound_date);
    if (outboundLocations.some(l => l.location_id === s.origin_location_id)) set('outboundOrigin', s.origin_location_id);
    document.querySelector(`[name="sendTo"][value="${s.location_id && !s.customer_name ? 'location' : 'customer'}"]`).checked = true;
    syncOutboundTarget();
    syncOutboundOrigin();
    set('outboundCustomer', s.customer_name);
    set('outboundLocation', s.location_id);
    set('outboundDestination', s.destination);
    setItemRows('outboundItems', revisableAssets(), s.items.map(i => ({ asset_id: i.asset_id, quantity: i.quantity, note: i.purpose })));
}

function showRevision() {
    const s = outboundRevised;
    document.getElementById('outboundTitle').textContent = s ? 'Revisi Surat Jalan' : 'Catat Pengeluaran Barang';
    document.getElementById('btnSaveOutbound').textContent = s ? 'Simpan Revisi' : 'Simpan Pengeluaran';
    document.getElementById('outboundReviseNote').hidden = !s;
    document.getElementById('outboundReviseText').textContent = s
        ? `Nomor ${s.delivery_number} sudah ada: ${outboundTarget(s)}, ${s.outbound_date}, ${s.items.length} barang. Menyimpan akan mengganti isi surat itu dan menyesuaikan stoknya.` : '';
}

/** Ganti asal pengiriman: alamat, pilihan tujuan, dan stok yang tampil ikut menyesuaikan. */
function syncOutboundOrigin() {
    const id = document.getElementById('outboundOrigin').value;
    const loc = outboundLocations.find(l => String(l.location_id) === id);
    document.getElementById('outboundOriginAddress').textContent = loc?.address || 'Alamat gudang ini belum diisi. Lengkapi di menu Lokasi Penyimpanan.';
    const target = document.getElementById('outboundLocation');
    [...target.options].forEach(o => { o.disabled = o.value !== '' && o.value === id; });
    if (target.value === id) {
        target.value = '';
        if (sendToLocation()) fillLocationAddress();
    }
    syncItemRows('outboundItems');
}

/** Tampilkan isian sesuai tujuan: pelanggan atau gudang sendiri. */
function syncOutboundTarget() {
    const toLocation = sendToLocation();
    document.getElementById('outboundCustomerGroup').hidden = toLocation;
    document.getElementById('outboundLocationGroup').hidden = !toLocation;
    document.getElementById('outboundCustomer').required = !toLocation;
    document.getElementById('outboundLocation').required = toLocation;
}

function fillLocationAddress() {
    const loc = outboundLocations.find(l => String(l.location_id) === document.getElementById('outboundLocation').value);
    document.getElementById('outboundDestination').value = loc?.address || '';
}

async function handleOutboundSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveOutbound');
    if (btn.disabled) return; // masih menyimpan
    btn.disabled = true;
    const ready = await checkOutboundNumber();
    btn.disabled = false;
    if (!ready) return; // baru menjadi revisi (atau batal), biar terlihat dulu
    // Nomor bisa selesai diperiksa tepat sebelum klik ini, jadi penggantian selalu ditanyakan
    const old = outboundRevised;
    if (old && !confirm(`Ganti isi surat jalan ${old.delivery_number}?\n\nIsi sekarang: ${outboundTarget(old)}, ${old.outbound_date}\n${old.items.map(i => `- ${i.asset_name}: ${i.quantity} ${i.unit || ''}`.trim()).join('\n')}\n\nIsi itu diganti dengan isi formulir ini, dan stoknya disesuaikan.`)) return;
    const payload = {
        outbound_date: document.getElementById('outboundDate').value,
        delivery_number: outboundNumber() === outboundSuggested ? '' : outboundNumber(),
        revise: outboundRevised ? { outbound_id: outboundRevised.outbound_id, revision: outboundRevised.revision } : undefined,
        origin_location_id: document.getElementById('outboundOrigin').value,
        send_to: sendToLocation() ? 'location' : 'customer',
        customer_name: document.getElementById('outboundCustomer').value,
        location_id: document.getElementById('outboundLocation').value,
        destination: document.getElementById('outboundDestination').value,
        items: readItemRows('outboundItems')
    };

    btn.disabled = true;
    const res = await API.post('/outbounds', payload);
    btn.disabled = false;
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('outboundModal');
        loadOutboundsData();
    } else {
        outboundChecked = ''; // nomornya bisa baru saja dipakai atau diubah orang lain
        showToast(res.message, 'error');
    }
}

/* ==========================================================================
   8. TRANSAKSI: BOOKING RUANGAN (MEETING ROOMS)
   ========================================================================== */

let bookingsList = [];

async function loadBookingsData() {
    const statusFilter = document.getElementById('filterBookingStatus')?.value || '';
    const res = await API.get(`/bookings?status=${encodeURIComponent(statusFilter)}`);
    if (!res.success) return;
    bookingsList = res.data || [];

    const tbody = document.querySelector('#bookingsTable tbody');
    if (!tbody) return;

    if (bookingsList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--text-muted); padding:30px;">Tidak ada jadwal booking ruangan.</td></tr>';
        return;
    }

    tbody.innerHTML = bookingsList.map((b, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(b.room_name)}</strong></td>
            <td>
                <div>${icon('calendar')} ${b.start_time.substring(0, 10)}</div>
                <small style="color:var(--text-muted);">${icon('clock')} ${b.start_time.substring(11, 16)} s/d ${b.end_time.substring(11, 16)} WIB</small>
            </td>
            <td>
                <strong>${escapeHtml(b.pic_name)}</strong><br>
                <small style="color:var(--text-muted);">${escapeHtml(b.division)} - ${escapeHtml(b.position || '')}</small>
            </td>
            <td>${b.participants} orang</td>
            <td>${escapeHtml(b.purpose || '-')}</td>
            <td>${getStatusBadge(b.status)}</td>
            <td style="white-space:nowrap;">
                ${b.status === 'Pending' ? `
                    <button class="btn btn-success btn-sm" onclick="setBookingStatus(${b.booking_id}, 'Approved')">Setujui</button>
                    <button class="btn btn-danger btn-sm" onclick="setBookingStatus(${b.booking_id}, 'Rejected')">Tolak</button>
                ` : `
                    <span style="font-size:12px; color:var(--text-muted);">-</span>
                `}
            </td>
        </tr>
    `).join('');
}

async function openAddBookingModal() {
    document.getElementById('bookingForm').reset();
    document.getElementById('bookingAvailabilityBanner').style.display = 'none';

    // Populate rooms
    const res = await API.get('/rooms');
    const select = document.getElementById('bookingRoom');
    if (select && res.data) {
        select.innerHTML = '<option value="">-- Pilih Ruangan Rapat --</option>' +
            res.data.map(r => `<option value="${r.room_id}">${escapeHtml(r.name)} (${escapeHtml(r.description || '')})</option>`).join('');
    }

    openModal('bookingModal');
}

async function checkBookingAvailability() {
    const roomId = document.getElementById('bookingRoom').value;
    const start = document.getElementById('bookingStartTime').value;
    const end = document.getElementById('bookingEndTime').value;
    const banner = document.getElementById('bookingAvailabilityBanner');

    if (!roomId || !start || !end) return;

    const res = await API.get(`/bookings/check?room_id=${roomId}&start_time=${encodeURIComponent(start)}&end_time=${encodeURIComponent(end)}`);
    banner.style.display = 'block';

    if (res.available) {
        banner.className = 'db-status-pill online';
        banner.style.width = '100%';
        banner.style.padding = '8px 12px';
        banner.innerHTML = icon('circle-check') + ' Ruangan TERSEDIA pada waktu yang dipilih!';
    } else {
        banner.className = 'db-status-pill offline';
        banner.style.width = '100%';
        banner.style.padding = '8px 12px';
        banner.innerHTML = icon('triangle-alert') + ' PERINGATAN: Jadwal BENTROK dengan pemesanan lain!';
    }
}

async function handleBookingSubmit(e) {
    e.preventDefault();
    const payload = {
        room_id: document.getElementById('bookingRoom').value,
        start_time: document.getElementById('bookingStartTime').value,
        end_time: document.getElementById('bookingEndTime').value,
        pic_name: document.getElementById('bookingPic').value,
        division: document.getElementById('bookingDivision').value,
        position: document.getElementById('bookingPosition').value,
        participants: document.getElementById('bookingParticipants').value,
        purpose: document.getElementById('bookingPurpose').value,
        status: 'Approved'
    };

    const res = await API.post('/bookings', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('bookingModal');
        loadBookingsData();
    } else {
        showToast(res.message, 'error');
    }
}

async function setBookingStatus(id, newStatus) {
    const res = await API.put(`/bookings/${id}/status`, { status: newStatus });
    if (res.success) {
        showToast(res.message, 'success');
        loadBookingsData();
    } else {
        showToast(res.message, 'error');
    }
}

/* ==========================================================================
   9. STOCK OPNAME MODULE
   ========================================================================== */

let stockOpnameList = [];
let opnameLocations = [];

async function loadStockOpnameData() {
    const search = document.getElementById('searchStockOpname')?.value || '';
    const [res, locs] = await Promise.all([API.get(`/stock-opname?search=${encodeURIComponent(search)}`), API.get('/locations')]);
    if (!res.success || !locs.success) return;
    stockOpnameList = res.data || [];
    opnameLocations = locs.data;
    const filter = document.getElementById('opnameFilter');
    const chosen = filter.value;
    filter.innerHTML = `<option value="">Semua lokasi</option>${locationOptions(opnameLocations)}`;
    filter.value = opnameLocations.some(l => String(l.location_id) === chosen) ? chosen : '';
    renderStockOpname();
}

/** Bila satu lokasi dipilih, angka stoknya hanya untuk lokasi itu. */
function renderStockOpname() {
    const place = document.getElementById('opnameFilter').value;

    const tbody = document.querySelector('#stockOpnameTable tbody');
    if (!tbody) return;

    tbody.innerHTML = stockOpnameList.map((s, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${barcodeBadge(s.barcode_code)}</td>
            <td><strong>${escapeHtml(s.name)}</strong></td>
            <td><span class="badge ${s.category_type === 'ASET' ? 'badge-info' : 'badge-warning'}">${escapeHtml(s.category_name)}</span></td>
            <td><strong>${place ? stockAt(s, place) : s.quantity}</strong> ${escapeHtml(s.unit || 'pcs')}</td>
            <td>${place ? escapeHtml(opnameLocations.find(l => String(l.location_id) === place).name) : stockPlacesHtml(s)}</td>
            <td>${getStatusBadge(s.status)}</td>
            <td>
                <button class="btn btn-primary btn-sm" onclick="openAdjustStockModal(${s.asset_id})">
                    ${icon('scale')} Sesuaikan Stok
                </button>
            </td>
        </tr>
    `).join('');
}

function openAdjustStockModal(assetId) {
    const item = stockOpnameList.find(x => x.asset_id == assetId);
    if (!item) return;

    document.getElementById('opnameAssetId').value = item.asset_id;
    document.getElementById('opnameItemName').textContent = `[${item.barcode_code}] ${item.name}`;
    // Pilihan awal: lokasi di saringan, atau tempat stok terbanyak barang ini
    const place = document.getElementById('opnameLocation');
    place.innerHTML = locationOptions(opnameLocations);
    place.value = document.getElementById('opnameFilter').value || item.stocks[0]?.location_id || busiestLocation(stockOpnameList, opnameLocations);
    showOpnameStock();
    document.getElementById('opnameNotes').value = '';

    openModal('stockOpnameModal');
}

/** Angka sistem dan isian awal mengikuti lokasi yang dihitung. */
function showOpnameStock() {
    const item = stockOpnameList.find(x => x.asset_id == document.getElementById('opnameAssetId').value);
    const quantity = stockAt(item, document.getElementById('opnameLocation').value);
    document.getElementById('opnameSystemQty').textContent = `${quantity} ${item.unit || 'pcs'}`;
    document.getElementById('opnamePhysicalQty').value = quantity;
}

async function handleStockOpnameSubmit(e) {
    e.preventDefault();
    const payload = {
        asset_id: document.getElementById('opnameAssetId').value,
        location_id: document.getElementById('opnameLocation').value,
        physical_qty: document.getElementById('opnamePhysicalQty').value,
        notes: document.getElementById('opnameNotes').value
    };

    const res = await API.post('/stock-opname/adjust', payload);
    if (res.success) {
        showToast(res.message, 'success');
        closeModal('stockOpnameModal');
        loadStockOpnameData();
    } else {
        showToast(res.message, 'error');
    }
}

/* ==========================================================================
   10. LAPORAN & CETAK (REPORTING)
   ========================================================================== */

let reportHistoryList = [];

async function loadReportsData() {
    if (!hasPermission('sub_report_history')) return;
    const res = await API.get('/reports/history');
    if (!res.success) return;
    reportHistoryList = res.data || [];

    const tbody = document.querySelector('#reportHistoryTable tbody');
    if (!tbody) return;

    tbody.innerHTML = reportHistoryList.map((r, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${r.trans_date}</td>
            <td>${barcodeBadge(r.barcode_code)}</td>
            <td><strong>${escapeHtml(r.asset_name)}</strong></td>
            <td><span class="badge ${r.trans_type.includes('Masuk') ? 'badge-success' : (r.trans_type.includes('Keluar') ? 'badge-danger' : 'badge-warning')}">${escapeHtml(r.trans_type)}</span></td>
            <td><strong>${r.quantity}</strong></td>
            <td>${escapeHtml(r.location)}</td>
            <td><small>${escapeHtml(r.purpose)}</small></td>
        </tr>
    `).join('');
}

function triggerExcelExport(type) {
    window.open(`/api/reports/export?type=${type}`, '_blank');
}

let previewEndpoint = ''; // PDF yang diunduh dari jendela pratinjau

/** Pratinjau cetakan. Isinya dari server dan sama persis dengan PDF-nya. */
async function openPrintPreviewModal(type, params = {}) {
    const query = new URLSearchParams({ type, ...params });
    const res = await API.get(`/reports/preview?${query}`);
    if (!res.success) {
        if (res.code !== 'FORBIDDEN' && res.code !== 'UNAUTHENTICATED') showToast(res.message, 'error');
        return false;
    }
    const r = res.data;
    setPrintPreview('Pratinjau Cetak Dokumen', `/reports/pdf?${query}`);

    const total = r.columns.reduce((sum, c) => sum + c.width, 0);
    const metaLines = meta => meta.map(([left, right]) => `<div class="report-meta"><div>${escapeHtml(left)}</div><div>${escapeHtml(right)}</div></div>`).join('');
    const table = rows => `
        <div class="table-responsive">
            <table class="print-table">
                <colgroup>${r.columns.map(c => `<col style="width:${(c.width / total * 100).toFixed(2)}%">`).join('')}</colgroup>
                <thead><tr>${r.columns.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
                <tbody>
                    ${rows.length ? rows.map(row => `<tr>${row.map((cell, i) => `<td style="text-align:${r.columns[i].align || 'left'}">${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
                        : `<tr><td colspan="${r.columns.length}" style="text-align:center">${escapeHtml(r.empty)}</td></tr>`}
                </tbody>
            </table>
        </div>`;
    const paper = document.getElementById('printPaperContent');
    paper.classList.toggle('portrait', !r.landscape);
    paper.innerHTML = `
        <div class="report-header${COMPANY.letterheadLogo ? ' with-logo' : ''}">
            ${COMPANY.letterheadLogo ? `<img src="${logoUrl()}" alt="">` : ''}
            <h2>${escapeHtml(COMPANY.name)}</h2>
            ${[COMPANY.tagline, COMPANY.address, companyContact()].filter(Boolean).map(line => `<p>${escapeHtml(line)}</p>`).join('')}
        </div>
        <h3 class="report-title">${escapeHtml(r.title)}</h3>
        ${metaLines(r.meta)}
        ${r.parties.length ? `<div class="report-parties">${r.parties.map(p => `
            <div>
                <small>${escapeHtml(p.label)}</small>
                <strong>${escapeHtml(p.name)}</strong>
                <p>${escapeHtml(p.address || 'Alamat: ____________________________')}</p>
                ${p.phone ? `<p>Telp. ${escapeHtml(p.phone)}</p>` : ''}
            </div>`).join('')}</div>` : ''}
        ${r.sections.length ? r.sections.map(part => `
            <section class="report-section">
                ${metaLines(part.meta)}
                ${table(part.rows)}
                <p class="report-summary">${escapeHtml(part.summary)}</p>
            </section>`).join('') : table(r.rows)}
        ${r.summary.map(t => `<p class="report-summary">${escapeHtml(t)}</p>`).join('')}
        ${r.notes.map(t => `<p class="report-note">${escapeHtml(t)}</p>`).join('')}
        <div class="print-signatures">
            ${r.signs.map(s => `
                <div class="signature-block">
                    <p>${escapeHtml(s.lead)}</p>
                    <p><strong>${escapeHtml(s.role)}</strong></p>
                    <div class="signature-space">${s.signed ? `<img class="signature-img" src="/api/auth/signature?t=${Date.now()}" alt="" onerror="this.remove()">` : ''}</div>
                    <div class="signature-name">${escapeHtml(s.name)}</div>
                </div>`).join('')}
        </div>
    `;
    openModal('printModal');
    document.getElementById('printModalContainer').scrollTop = 0;
    return true;
}

/* ---------- Cetakan yang perlu pilihan dulu ---------- */

/** Tanggal yang sama beberapa bulan sebelumnya; akhir bulan disesuaikan (31 Maret menjadi 28 Februari). */
function monthsBefore(day, months) {
    const [y, m, d] = day.split('-').map(Number);
    const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10);
}

const DOC_FORMS = {
    stock: {
        title: 'Cetak Laporan Stok Barang',
        excel: { title: 'Excel Laporan Stok Barang', type: 'asset' },
        async fields() {
            const res = await API.get('/locations');
            if (!res.success) return null;
            const today = todayWIB();
            return `
                ${multiSelect({ name: 'place', label: 'Gudang', noun: 'gudang', options: res.data.map(l => [l.location_id, l.name]) })}
                <fieldset class="label-scope">
                    <legend>Periode</legend>
                    ${[[1, '1 bulan terakhir'], [2, '2 bulan terakhir'], [12, '1 tahun terakhir'], ['', 'Atur sendiri']].map(([months, text], i) =>
                        `<label><input type="radio" name="months" value="${months}"${i === 0 ? ' checked' : ''}> ${text}</label>`).join('')}
                </fieldset>
                <div class="form-pair">
                    <div class="form-group"><label for="doc-from">Dari tanggal *</label>
                        <input type="date" id="doc-from" name="from" class="form-control" value="${monthsBefore(today, 1)}" max="${today}" required></div>
                    <div class="form-group"><label for="doc-to">Sampai tanggal *</label>
                        <input type="date" id="doc-to" name="to" class="form-control" value="${today}" max="${today}" required></div>
                </div>`;
        },
        ready(form) {
            const { from, to, months } = form.elements;
            const checkDates = () => { from.max = to.value || todayWIB(); };
            months.forEach(el => el.addEventListener('change', () => {
                if (!months.value) return;
                to.value = todayWIB();
                from.value = monthsBefore(to.value, Number(months.value));
                checkDates();
            }));
            [from, to].forEach(el => el.addEventListener('change', () => { months.value = ''; checkDates(); }));
        },
        params(data) {
            return { from: data.get('from'), to: data.get('to'), location_id: data.getAll('place').join(',') };
        }
    },
    card: {
        title: 'Cetak Kartu Stok',
        async fields() {
            const res = await API.get('/assets');
            if (!res.success) return null;
            const items = [...res.data].sort((a, b) => a.name.localeCompare(b.name, 'id'));
            return `
                ${multiSelect({ name: 'asset_id', label: 'Barang', noun: 'barang', options: items.map(a => [a.asset_id, `[${a.barcode_code || '-'}] ${a.name} (stok ${a.quantity})`]) })}
                <div class="form-group"><label for="doc-move">Mutasi</label>
                    <select id="doc-move" name="move" class="form-control">
                        <option value="">Semua mutasi</option>
                        <option value="in">Barang masuk saja</option>
                        <option value="out">Barang keluar saja</option>
                    </select></div>
                <div class="form-pair">
                    <div class="form-group"><label for="doc-stock">Stok sekarang</label>
                        <select id="doc-stock" name="stock" class="form-control">
                            <option value="">Semua stok</option>
                            <option value="below">Di bawah</option>
                            <option value="above">Di atas</option>
                        </select></div>
                    <div class="form-group" id="docQty" hidden><label for="doc-qty">Batas stok *</label>
                        <input type="number" id="doc-qty" name="qty" class="form-control" min="0" step="1" inputmode="numeric" required disabled></div>
                </div>`;
        },
        ready(form) {
            const { stock, qty } = form.elements;
            stock.addEventListener('change', () => {
                qty.disabled = document.getElementById('docQty').hidden = !stock.value;
                if (stock.value) qty.focus();
            });
        },
        params(data) {
            return { ...Object.fromEntries(data), asset_id: data.getAll('asset_id').join(',') };
        }
    },
    opname: {
        title: 'Cetak Berita Acara Stock Opname',
        async fields() {
            const today = todayWIB();
            return `
                <div class="form-group"><label for="doc-from">Dari tanggal *</label>
                    <input type="date" id="doc-from" name="from" class="form-control" value="${today}" max="${today}" required></div>
                <div class="form-group"><label for="doc-to">Sampai tanggal *</label>
                    <input type="date" id="doc-to" name="to" class="form-control" value="${today}" max="${today}" required></div>`;
        }
    },
    delivery: {
        title: 'Cetak Surat Jalan',
        async fields() {
            const res = await API.get('/outbounds');
            if (!res.success) return null;
            const groups = groupOutbounds(res.data);
            if (groups.length === 0) return '<p>Belum ada barang keluar yang bisa dibuatkan surat jalan.</p>';
            return selectField('outbound_id', 'Pilih Pengiriman *', groups.map(g =>
                [g.outbound_id, `${g.delivery_number || 'Tanpa nomor'} | ${outboundTarget(g)} | ${g.outbound_date} | ${g.items.length} barang`]));
        }
    }
};

function selectField(name, label, options) {
    return `<div class="form-group"><label for="doc-${name}">${label}</label>
        <select id="doc-${name}" name="${name}" class="form-control" required>
            <option value="">-- Pilih --</option>
            ${options.map(([value, text]) => `<option value="${value}">${escapeHtml(text)}</option>`).join('')}
        </select></div>`;
}

let docType = null;
let docExcel = null; // terisi kalau hasilnya diunduh sebagai Excel, bukan pratinjau cetak

async function openDocModal(type, asExcel = false) {
    const html = await DOC_FORMS[type].fields();
    if (!html) return;
    docType = type;
    docExcel = asExcel ? DOC_FORMS[type].excel : null;
    document.getElementById('docModalTitle').textContent = (docExcel || DOC_FORMS[type]).title;
    document.getElementById('btnDocPreview').textContent = docExcel ? 'Unduh Excel' : 'Lihat Pratinjau';
    const body = document.getElementById('docFields');
    body.innerHTML = html;
    document.getElementById('btnDocPreview').hidden = !body.querySelector('[name]');
    setupMultiSelect(body);
    DOC_FORMS[type].ready?.(document.getElementById('docForm'));
    openModal('docModal');
}

async function handleDocSubmit(e) {
    e.preventDefault();
    const data = new FormData(e.target);
    const params = DOC_FORMS[docType].params?.(data) ?? Object.fromEntries(data);
    const done = docExcel
        ? await downloadFile(`/reports/export?${new URLSearchParams({ type: docExcel.type, ...params })}`, document.getElementById('btnDocPreview'), 'Excel')
        : await openPrintPreviewModal(docType, params);
    if (done) closeModal('docModal');
}

function setPrintPreview(title, endpoint, isLabel = false) {
    previewEndpoint = endpoint;
    document.getElementById('printModalTitle').textContent = title;
    document.getElementById('btnEditLabels').hidden = !isLabel;
    document.getElementById('labelSizeBar').hidden = !isLabel;
    document.getElementById('btnDownloadPdf').disabled = false;
    document.getElementById('printPaperContent').className = `print-report-paper${isLabel ? ' label-sheets' : ''}`;
}

/** Unduh berkas buatan server. Hasilnya true kalau berhasil. */
async function downloadFile(endpoint, btn, kind = 'PDF') {
    btn.disabled = true;
    try {
        const res = await fetch(`/api${endpoint}`);
        if (!res.ok) {
            const body = await parseResponse(res, endpoint); // menangani 401/403
            if (res.status !== 401 && res.status !== 403) showToast(body.message || `Gagal membuat ${kind}.`, 'error');
            return false;
        }
        const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = name ? name[1] : `laporan.${kind === 'PDF' ? 'pdf' : 'xlsx'}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        const skipped = Number(res.headers.get('X-Skipped-Items') || 0);
        showToast(skipped ? `PDF diunduh. ${skipped} barang dilewati karena kode barcodenya kosong atau tidak valid.` : `${kind} berhasil diunduh.`, 'success');
        return true;
    } catch (err) {
        showToast('Gagal menghubungi server: ' + err.message, 'error');
        return false;
    } finally {
        btn.disabled = false;
    }
}

function downloadReportPdf() {
    return downloadFile(previewEndpoint, document.getElementById('btnDownloadPdf'));
}

/* ==========================================================================
   MODAL DIALOG HELPERS
   ========================================================================== */

function initModals() {
    // Close modal on click outside or on close buttons
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                overlay.classList.remove('active');
            }
        });
    });

    document.querySelectorAll('.modal-close, [data-dismiss="modal"]').forEach(btn => {
        btn.addEventListener('click', () => {
            const modal = btn.closest('.modal-overlay');
            if (modal) modal.classList.remove('active');
        });
    });

    // Esc menutup popup paling atas
    document.addEventListener('keydown', (e) => {
        if (e.target.closest?.('option')) return; // daftar <select> sedang terbuka: Esc hanya menutup daftarnya
        if (e.key === 'Escape') [...document.querySelectorAll('.modal-overlay.active')].pop()?.classList.remove('active');
    });

    // Klik kode barcode di tabel mana pun membuka popup barang
    document.addEventListener('click', (e) => {
        const badge = e.target.closest('button.barcode-badge');
        if (badge) openItemPopup(badge.dataset.code);
    });
    document.getElementById('itemImageFile')?.addEventListener('change', uploadItemImage);
    document.getElementById('labelForm')?.addEventListener('submit', handleLabelSubmit);
    setupLabelSize();
    document.getElementById('docForm')?.addEventListener('submit', handleDocSubmit);
    initOutboundCombos();
    document.getElementById('outboundOrigin').addEventListener('change', syncOutboundOrigin);
    document.getElementById('outboundLocation').addEventListener('change', fillLocationAddress);
    document.getElementById('inboundLocation').addEventListener('change', () => syncItemRows('inboundItems'));
    document.getElementById('opnameLocation').addEventListener('change', showOpnameStock);
    document.querySelectorAll('[name="sendTo"]').forEach(r => r.addEventListener('change', () => {
        document.getElementById('outboundDestination').value = '';
        syncOutboundTarget();
        if (sendToLocation()) fillLocationAddress();
    }));
    document.querySelectorAll('[name="labelScope"]').forEach(r => r.addEventListener('change', syncLabelForm));

    // Form submit handlers
    document.getElementById('assetForm')?.addEventListener('submit', handleAssetSubmit);
    document.getElementById('categoryForm')?.addEventListener('submit', handleCategorySubmit);
    document.getElementById('roomForm')?.addEventListener('submit', handleRoomSubmit);
    document.getElementById('locationForm')?.addEventListener('submit', handleLocationSubmit);
    document.getElementById('statusForm')?.addEventListener('submit', handleStatusSubmit);
    document.getElementById('supplierForm')?.addEventListener('submit', handleSupplierSubmit);
    document.getElementById('loanForm')?.addEventListener('submit', handleLoanSubmit);
    document.getElementById('inboundForm')?.addEventListener('submit', handleInboundSubmit);
    document.getElementById('syncForm').addEventListener('submit', handleSyncSubmit);
    document.getElementById('outboundDelivery').addEventListener('change', checkOutboundNumber);
    document.getElementById('outboundDate').addEventListener('change', suggestOutboundNumber);
    document.getElementById('btnLoadShipment').addEventListener('click', loadRevisedShipment);
    document.getElementById('settingsForm').addEventListener('submit', handleSettingsSubmit);
    document.querySelectorAll('[data-number-template]').forEach(el => {
        el.addEventListener('input', () => syncNumberTemplate(el, false));
        el.addEventListener('change', () => syncNumberTemplate(el, true));
        el.addEventListener('invalid', () => syncNumberTemplate(el, true));
    });
    document.getElementById('settingsLogoFile').addEventListener('change', uploadAppLogo);
    document.getElementById('signatureForm')?.addEventListener('submit', handleSignatureSubmit);
    document.getElementById('signatureFile')?.addEventListener('change', previewSignatureFile);
    document.getElementById('outboundForm')?.addEventListener('submit', handleOutboundSubmit);
    document.getElementById('bookingForm')?.addEventListener('submit', handleBookingSubmit);
    document.getElementById('stockOpnameForm')?.addEventListener('submit', handleStockOpnameSubmit);
    document.getElementById('userForm')?.addEventListener('submit', handleUserSubmit);

    // Live collision check triggers for room booking
    document.getElementById('bookingRoom')?.addEventListener('change', checkBookingAvailability);
    document.getElementById('bookingStartTime')?.addEventListener('change', checkBookingAvailability);
    document.getElementById('bookingEndTime')?.addEventListener('change', checkBookingAvailability);
}

function openModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add('active');
}

function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.remove('active');
}

/* ==========================================================================
   13. USER MANAGEMENT MODULE
   ========================================================================== */

let usersDataList = [];
let availableAccessRoles = [];

async function loadUsersData() {
    const search = document.getElementById('searchUserInput')?.value || '';
    const res = await API.get(`/users?search=${encodeURIComponent(search)}`);
    const tbody = document.querySelector('#usersTable tbody');
    if (!tbody) return;

    if (!res.success || !res.data || res.data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted" style="padding:24px;">Tidak ada data pengguna ditemukan.</td></tr>';
        return;
    }

    usersDataList = res.data;
    tbody.innerHTML = res.data.map((u, i) => `
        <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(u.username)}</strong></td>
            <td>${escapeHtml(u.name || '-')}</td>
            <td><span class="badge badge-info">${escapeHtml(u.divisi || 'Belum diatur')}</span></td>
            <td><span class="badge ${u.level === 'Administrator' ? 'badge-primary' : 'badge-warning'}">${escapeHtml(u.level || 'Staff')}</span></td>
            <td>
                <span class="badge ${u.is_active ? 'badge-success' : 'badge-danger'}">
                    ${u.is_active ? 'Aktif' : 'Nonaktif'}
                </span>
            </td>
            <td>
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-secondary btn-sm" onclick="openEditUserModal(${u.user_id})" title="Edit User">
                        ${icon('pencil')} Edit
                    </button>
                    ${u.username === 'admin' ? '' : `
                        <button class="btn btn-danger btn-sm" onclick="deleteUser(${u.user_id}, '${escapeHtml(u.username)}')" title="Hapus User">
                            ${icon('trash-2')} Hapus
                        </button>
                    `}
                </div>
            </td>
        </tr>
    `).join('');
}

async function loadAccessRolesDropdown(selectedId = null) {
    const select = document.getElementById('formUserAccessId');
    if (!select) return;

    try {
        const res = await API.get('/access');
        if (res.success && res.data) {
            availableAccessRoles = res.data;
            select.innerHTML = '<option value="">-- Pilih Divisi & Level Hak Akses --</option>' +
                res.data.map(a => `
                    <option value="${a.access_id}" ${selectedId && selectedId == a.access_id ? 'selected' : ''}>
                        ${escapeHtml(a.divisi)} — (${escapeHtml(a.level)})
                    </option>
                `).join('');
        }
    } catch (e) {
        console.error('Failed to load access roles for dropdown', e);
    }
}

async function openAddUserModal() {
    document.getElementById('userModalTitle').textContent = 'Tambah Pengguna Baru';
    document.getElementById('formUserId').value = '';
    document.getElementById('formUserUsername').value = '';
    document.getElementById('formUserUsername').disabled = false;
    document.getElementById('formUserName').value = '';
    document.getElementById('formUserPassword').value = '';
    document.getElementById('formUserPassword').required = true;
    document.getElementById('pwdRequiredStar').style.display = 'inline';
    document.getElementById('pwdHelpText').style.display = 'none';
    document.getElementById('formUserIsActive').value = '1';

    await loadAccessRolesDropdown();
    openModal('userModal');
}

async function openEditUserModal(userId) {
    const user = usersDataList.find(u => u.user_id == userId);
    if (!user) return;

    document.getElementById('userModalTitle').textContent = `Edit Pengguna: ${user.username}`;
    document.getElementById('formUserId').value = user.user_id;
    document.getElementById('formUserUsername').value = user.username;
    document.getElementById('formUserUsername').disabled = true; // username tidak bisa diubah
    document.getElementById('formUserName').value = user.name || '';
    document.getElementById('formUserPassword').value = '';
    document.getElementById('formUserPassword').required = false;
    document.getElementById('pwdRequiredStar').style.display = 'none';
    document.getElementById('pwdHelpText').style.display = 'block';
    document.getElementById('formUserIsActive').value = user.is_active ? '1' : '0';

    await loadAccessRolesDropdown(user.access_id);
    openModal('userModal');
}

async function handleUserSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('formUserId').value;
    const username = document.getElementById('formUserUsername').value.trim();
    const name = document.getElementById('formUserName').value.trim();
    const password = document.getElementById('formUserPassword').value;
    const accessId = document.getElementById('formUserAccessId').value;
    const isActive = parseInt(document.getElementById('formUserIsActive').value);

    if (!username || !name || !accessId) {
        showToast('Mohon lengkapi username, nama, dan pilihan divisi!', 'warning');
        return;
    }

    if (!id && !password) {
        showToast('Password wajib diisi untuk pengguna baru!', 'warning');
        return;
    }

    const payload = {
        username,
        name,
        access_id: accessId,
        is_active: isActive
    };
    if (password) {
        payload.password = password;
    }

    try {
        let res;
        if (id) {
            res = await API.put(`/users/${id}`, payload);
        } else {
            res = await API.post('/users', payload);
        }

        if (res.success) {
            showToast(res.message || 'Data pengguna berhasil disimpan!', 'success');
            closeModal('userModal');
            loadUsersData();

            // If updating current user's profile, update session
            if (id && currentUser && currentUser.userId == id) {
                refreshSession();
            }
        } else {
            showToast(res.message || 'Gagal menyimpan data pengguna', 'danger');
        }
    } catch (e) {
        showToast('Terjadi kesalahan koneksi server', 'danger');
    }
}

async function deleteUser(userId, username) {
    if (!confirm(`Apakah Anda yakin ingin menghapus pengguna "${username}"?`)) return;

    const res = await API.delete(`/users/${userId}`);
    if (res.success) {
        showToast(`Pengguna ${username} berhasil dihapus`, 'success');
        loadUsersData();
    } else {
        showToast(res.message || 'Gagal menghapus pengguna', 'danger');
    }
}

/* ==========================================================================
   14. ACCESS ROLES & PERMISSIONS MODULE (MATCHING USER REFERENCE UI)
   ========================================================================== */

let accessRolesList = [];
let currentAccessPage = 1;
let accessEntriesPerPage = 10;

async function loadAccessData() {
    const searchInput = document.getElementById('searchAccessInput');
    const search = searchInput ? searchInput.value.toLowerCase().trim() : '';

    const entriesSelect = document.getElementById('accessEntriesSelect');
    if (entriesSelect) {
        accessEntriesPerPage = parseInt(entriesSelect.value) || 10;
        entriesSelect.onchange = () => {
            currentAccessPage = 1;
            renderAccessTable();
        };
    }

    const res = await API.get(`/access?search=${encodeURIComponent(search)}`);
    if (!res.success || !res.data) return;

    accessRolesList = res.data;
    renderAccessTable();
}

function renderAccessTable() {
    const searchInput = document.getElementById('searchAccessInput');
    const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const filtered = accessRolesList.filter(a => 
        (a.divisi && a.divisi.toLowerCase().includes(search)) ||
        (a.level && a.level.toLowerCase().includes(search))
    );

    const total = filtered.length;
    const totalPages = Math.ceil(total / accessEntriesPerPage) || 1;
    if (currentAccessPage > totalPages) currentAccessPage = totalPages;
    if (currentAccessPage < 1) currentAccessPage = 1;

    const startIdx = (currentAccessPage - 1) * accessEntriesPerPage;
    const endIdx = Math.min(startIdx + accessEntriesPerPage, total);
    const pageItems = filtered.slice(startIdx, endIdx);

    const tbody = document.querySelector('#accessTable tbody');
    if (tbody) {
        if (pageItems.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted" style="padding:28px;">Belum ada data akses ditemukan.</td></tr>';
        } else {
            tbody.innerHTML = pageItems.map((a, idx) => `
                <tr>
                    <td style="text-align: center;">${startIdx + idx + 1}</td>
                    <td style="font-weight: 500;">${escapeHtml(a.divisi)}</td>
                    <td>${escapeHtml(a.level)}</td>
                    <td style="text-align: center;">
                        <div style="display:flex; justify-content:center; gap:6px;">
                            <button class="btn-detail" onclick="openDetailAccess(${a.access_id})" title="Lihat & Atur Hak Akses">
                                Detail
                            </button>
                            <button class="btn-delete" onclick="deleteAccessRole(${a.access_id}, '${escapeHtml(a.divisi)}', '${escapeHtml(a.level)}')" title="Hapus Grup Akses">
                                Delete
                            </button>
                        </div>
                    </td>
                </tr>
            `).join('');
        }
    }

    // Pagination info (e.g., Showing 1 to 10 of 39 entries)
    const infoEl = document.getElementById('accessPaginationInfo');
    if (infoEl) {
        infoEl.textContent = total === 0 ? 'Showing 0 to 0 of 0 entries' : `Showing ${startIdx + 1} to ${endIdx} of ${total} entries`;
    }

    // Pagination links
    const linksEl = document.getElementById('accessPaginationLinks');
    if (linksEl) {
        let pagesHtml = '';
        for (let p = 1; p <= totalPages; p++) {
            pagesHtml += `<button class="page-num ${p === currentAccessPage ? 'active' : ''}" onclick="goToAccessPage(${p})">${p}</button>`;
        }
        linksEl.innerHTML = pagesHtml;
    }
}

function goToAccessPage(page) {
    currentAccessPage = page;
    renderAccessTable();
}

function openAddAccessForm() {
    document.getElementById('accessListScreen').style.display = 'none';
    document.getElementById('accessDetailScreen').style.display = 'block';

    document.getElementById('accessFormTitle').textContent = 'Tambah Akses Baru';
    document.getElementById('accessFormModeBadge').textContent = 'Mode Tambah';
    document.getElementById('formAccessId').value = '';
    document.getElementById('formAccessDivisi').value = '';
    document.getElementById('formAccessLevel').value = 'Staff';

    // Uncheck all checkboxes by default, check dashboard
    toggleAllPerms(false);
    const dashCheck = document.querySelector('.perm-check[value="menu_dashboard"]');
    if (dashCheck) dashCheck.checked = true;
}

async function openDetailAccess(accessId) {
    document.getElementById('accessListScreen').style.display = 'none';
    document.getElementById('accessDetailScreen').style.display = 'block';

    const res = await API.get(`/access/${accessId}`);
    if (!res.success || !res.data) {
        showToast('Gagal memuat detail akses', 'danger');
        return;
    }

    const a = res.data;
    document.getElementById('accessFormTitle').textContent = `Detail Hak Akses: ${a.divisi}`;
    document.getElementById('accessFormModeBadge').textContent = `Level: ${a.level}`;
    document.getElementById('formAccessId').value = a.access_id;
    document.getElementById('formAccessDivisi').value = a.divisi;
    document.getElementById('formAccessLevel').value = a.level;

    // Check permissions
    const perms = Array.isArray(a.permissions) ? a.permissions : [];
    document.querySelectorAll('.perm-check').forEach(cb => {
        cb.checked = perms.includes(cb.value);
        // Tandai modul yang sedang dimatikan; centangnya tetap tersimpan
        cb.closest('label')?.classList.toggle('module-off', (currentUser?.disabledModules || []).includes(cb.value));
    });
}

function closeAccessForm() {
    document.getElementById('accessDetailScreen').style.display = 'none';
    document.getElementById('accessListScreen').style.display = 'block';
    loadAccessData();
}

function toggleAllPerms(checked) {
    document.querySelectorAll('.perm-check').forEach(cb => {
        cb.checked = checked;
    });
}

async function saveAccessPermissions() {
    const id = document.getElementById('formAccessId').value;
    const divisi = document.getElementById('formAccessDivisi').value.trim();
    const level = document.getElementById('formAccessLevel').value.trim();

    if (!divisi || !level) {
        showToast('Divisi dan Level wajib diisi!', 'warning');
        return;
    }

    const checkedPerms = [];
    document.querySelectorAll('.perm-check:checked').forEach(cb => {
        checkedPerms.push(cb.value);
    });

    const payload = {
        divisi,
        level,
        permissions: checkedPerms
    };

    try {
        let res;
        if (id) {
            res = await API.put(`/access/${id}`, payload);
        } else {
            res = await API.post('/access', payload);
        }

        if (res.success) {
            showToast(res.message || 'Hak akses berhasil disimpan!', 'success');
            
            // If current user belongs to this access role, update live permissions!
            if (currentUser && currentUser.divisi === divisi && currentUser.level === level) {
                refreshSession();
            }

            closeAccessForm();
        } else {
            showToast(res.message || 'Gagal menyimpan akses', 'danger');
        }
    } catch (e) {
        showToast('Terjadi kesalahan koneksi server', 'danger');
    }
}

async function deleteAccessRole(id, divisi, level) {
    if (!confirm(`Hapus grup hak akses "${divisi} (${level})"? Pengguna pada divisi ini mungkin akan kehilangan hak akses.`)) {
        return;
    }

    try {
        const res = await API.delete(`/access/${id}`);
        if (res.success) {
            showToast(res.message || 'Grup akses berhasil dihapus', 'success');
            loadAccessData();
        } else {
            showToast(res.message || 'Gagal menghapus akses', 'danger');
        }
    } catch (e) {
        showToast('Terjadi kesalahan koneksi server', 'danger');
    }
}

/* ==========================================================================
   TANDA TANGAN (dipakai di laporan yang dicetak user ini)
   ========================================================================== */

function showSignaturePreview(src) {
    const img = document.getElementById('signaturePreview');
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    if (src) img.src = src;
    else img.removeAttribute('src');
    img.hidden = !src;
    document.getElementById('signatureEmpty').hidden = !!src;
}

async function loadSavedSignature() {
    const res = await fetch('/api/auth/signature', { cache: 'no-store' });
    showSignaturePreview(res.ok ? URL.createObjectURL(await res.blob()) : null);
    document.getElementById('btnDeleteSignature').hidden = !res.ok;
}

async function openSignatureModal() {
    document.getElementById('signatureForm').reset();
    openModal('signatureModal');
    await loadSavedSignature();
}

function previewSignatureFile(e) {
    const file = e.target.files[0];
    if (file) showSignaturePreview(URL.createObjectURL(file));
}

async function handleSignatureSubmit(e) {
    e.preventDefault();
    const file = document.getElementById('signatureFile').files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) return showToast('File harus berupa gambar PNG atau JPG.', 'error');
    if (file.size > 1024 * 1024) return showToast('Ukuran file maksimal 1 MB.', 'error');

    try {
        const res = await fetch('/api/auth/signature', { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        const body = await parseResponse(res, '/auth/signature');
        showToast(body.message, body.success ? 'success' : 'error');
        if (body.success) {
            document.getElementById('signatureForm').reset();
            await loadSavedSignature();
        }
    } catch (err) {
        showToast('Gagal mengunggah: ' + err.message, 'error');
    }
}

async function deleteSignature() {
    if (!confirm('Hapus tanda tangan Anda?')) return;
    const res = await API.delete('/auth/signature');
    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) await loadSavedSignature();
}

/* ==========================================================================
   PENGATURAN MODUL (HANYA ADMIN)
   ========================================================================== */

/* ==========================================================================
   PENGATURAN APLIKASI
   ========================================================================== */
const logoUrl = () => `/api/settings/logo?v=${COMPANY.logoVersion || 0}`;

/** Ambil pengaturan dari server lalu terapkan ke seluruh halaman. Kalau gagal, nilai bawaan tetap dipakai. */
async function refreshSettings() {
    try {
        const body = await (await fetch('/api/settings')).json();
        if (body.success) Object.assign(COMPANY, body.data);
    } catch { /* server belum siap */ }

    document.title = `${COMPANY.appName} | ${COMPANY.name}`;
    document.querySelectorAll('[data-company]').forEach(el => { el.textContent = COMPANY[el.dataset.company]; });
    document.querySelectorAll('[data-logo-tile]').forEach(el => el.classList.toggle('light', COMPANY.logoBackground === 'light'));
    document.querySelectorAll('[data-auto-number]').forEach(el => { el.placeholder = COMPANY.numberDelivery ? 'Kosongkan untuk nomor otomatis' : 'Opsional'; });
    document.querySelectorAll('[data-app-logo]').forEach(el => { el.src = logoUrl(); });
    updateFavicon();
}

/** Ikon tab memakai latar yang sama dengan di aplikasi, supaya terlihat di tab terang maupun gelap. */
async function updateFavicon() {
    const img = new Image();
    img.src = logoUrl();
    try {
        await img.decode();
    } catch {
        return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = COMPANY.logoBackground === 'light' ? '#ffffff' : '#0f172a';
    ctx.beginPath();
    ctx.roundRect(0, 0, 64, 64, 12);
    ctx.fill();
    drawContained(ctx, img, 64, 6);
    document.getElementById('favicon').href = canvas.toDataURL('image/png');
}

/** Gambar utuh di tengah kotak, tanpa mengubah perbandingan sisinya. */
function drawContained(ctx, img, size, pad = 0) {
    const scale = (size - pad * 2) / Math.max(img.width, img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
}

async function loadSettingsForm() {
    await refreshSettings();
    document.querySelectorAll('[data-setting]').forEach(el => {
        if (el.type === 'checkbox') el.checked = COMPANY[el.dataset.setting];
        else el.value = COMPANY[el.dataset.setting];
    });
    document.querySelectorAll('[data-number-template]').forEach(el => syncNumberTemplate(el, true));
    document.getElementById('btnResetLogo').hidden = !COMPANY.customLogo;
}

/** Contoh nomor di bawah isian template. Kesalahan baru ditulis setelah selesai mengetik (finished). */
function syncNumberTemplate(el, finished) {
    const template = el.value.replace(/\s+/g, ' ').trim();
    const problem = NUMBERING.check(template);
    el.setCustomValidity(problem ? `Template ${problem}.` : '');
    const showError = finished && Boolean(problem);
    el.setAttribute('aria-invalid', String(showError));
    const out = document.getElementById(`${el.id}-out`);
    out.classList.toggle('error', showError);
    out.textContent = showError ? `Belum bisa dipakai: ${problem}.`
        : problem ? 'Contoh muncul setelah templatenya lengkap.'
        : template ? `Contoh: ${NUMBERING.render(template, todayWIB(), 1)}` : 'Nomor otomatis mati.';
}

async function handleSettingsSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveSettings');
    if (btn.disabled) return;
    const payload = Object.fromEntries([...document.querySelectorAll('[data-setting]')].map(el =>
        [el.dataset.setting, el.type === 'checkbox' ? el.checked : el.value]));
    btn.disabled = true;
    const res = await API.put('/settings', payload);
    btn.disabled = false;
    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) loadSettingsForm();
}

/** Ikon diperkecil ke PNG persegi 512 px di browser; transparansinya tetap. */
async function uploadAppLogo(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let blob;
    try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 512;
        drawContained(canvas.getContext('2d'), bitmap, 512);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    } catch {
        return showToast('File ini tidak bisa dibaca sebagai gambar.', 'error');
    }
    try {
        const res = await fetch('/api/settings/logo', { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: blob });
        const body = await parseResponse(res, '/settings/logo');
        if (res.status !== 401 && res.status !== 403) showToast(body.message, body.success ? 'success' : 'error');
        if (body.success) await refreshLogoOnly();
    } catch (err) {
        showToast('Gagal mengunggah: ' + err.message, 'error');
    }
}

async function resetAppLogo() {
    if (!confirm('Kembalikan ke ikon bawaan Nusatama Baja?')) return;
    const res = await API.delete('/settings/logo');
    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) await refreshLogoOnly();
}

/** Setelah ikon berubah, isian form yang belum disimpan dibiarkan. */
async function refreshLogoOnly() {
    await refreshSettings();
    document.getElementById('btnResetLogo').hidden = !COMPANY.customLogo;
}

/* ==========================================================================
   PERLU DIPERIKSA (TRANSAKSI DARI DESKTOP)
   ========================================================================== */

let syncPending = [];
let syncDecision = null; // { id, action: 'process' | 'reject' }

async function loadSyncReview() {
    const res = await API.get('/sync/review');
    if (!res.success) {
        if (currentView === 'sync-review') showToast(res.message, 'error');
        return;
    }
    syncPending = res.pending;

    const count = document.getElementById('syncCount');
    count.hidden = syncPending.length === 0;
    count.textContent = syncPending.length;
    count.setAttribute('aria-label', `${syncPending.length} transaksi menunggu`);

    const muted = text => `<br><small style="color:var(--text-secondary);">${escapeHtml(text)}</small>`;
    const common = r => `
        <td style="white-space:nowrap;">${escapeHtml(r.recorded_at.slice(0, 16))}${muted(r.user_name)}</td>
        <td style="min-width:190px;">
            <span class="badge ${r.type === 'inbound' ? 'badge-success' : 'badge-info'}">${r.type === 'inbound' ? 'Barang masuk' : 'Barang keluar'}</span><br>
            <strong>${escapeHtml(r.party || '-')}</strong>${r.number ? muted(`No. ${r.number}`) : ''}${r.date ? muted(`Tanggal ${r.date}`) : ''}
        </td>`;
    const items = (r, withStock) => `<ul class="ship-list">${r.items.map(i => {
        const short = r.type === 'outbound' && (i.stock === null || i.stock < Number(i.quantity));
        const stock = i.stock === null ? 'tidak ada di data barang'
            : `stok sekarang ${i.stock}${r.origin ? ` di ${r.origin}` : ''}${i.elsewhere.length ? `, ${stockPlaces(i.elsewhere)}` : ''}`;
        return `<li>${escapeHtml(i.name)} <strong>${escapeHtml(`${r.type === 'inbound' ? '+' : 'x '}${i.quantity} ${i.unit}`)}</strong>${
            withStock ? `<br><small class="${short ? 'text-short' : 'text-ok'}">${escapeHtml(stock)}</small>` : ''}</li>`;
    }).join('')}</ul>`;

    document.querySelector('#syncPendingTable tbody').innerHTML = syncPending.map(r => `
        <tr>
            ${common(r)}
            <td>${items(r, true)}</td>
            <td style="min-width:200px;">${escapeHtml(r.reason || '-')}</td>
            <td style="white-space:nowrap;">
                <button class="btn btn-primary btn-sm" onclick="openSyncModal(${r.sync_id}, 'process')">Proses Lagi</button>
                <button class="btn btn-danger btn-sm" onclick="openSyncModal(${r.sync_id}, 'reject')">Tolak</button>
            </td>
        </tr>`).join('') || '<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:30px;">Tidak ada transaksi yang perlu diperiksa.</td></tr>';

    document.getElementById('syncHistoryCard').hidden = res.history.length === 0;
    document.querySelector('#syncHistoryTable tbody').innerHTML = res.history.map(r => `
        <tr>
            ${common(r)}
            <td>${items(r, false)}</td>
            <td style="min-width:200px;">
                <span class="badge ${r.status === 'applied' ? 'badge-success' : 'badge-danger'}">${r.status === 'applied' ? 'Dicatat' : 'Ditolak'}</span>
                ${muted(`${r.reviewed_by}, ${r.reviewed_at.slice(0, 16)}`)}${r.review_note ? muted(r.review_note) : ''}
            </td>
        </tr>`).join('');
}

function openSyncModal(id, action) {
    const r = syncPending.find(x => x.sync_id === id);
    if (!r) return;
    syncDecision = { id, action };
    const process = action === 'process';
    document.getElementById('syncModalTitle').textContent = process ? 'Proses Lagi Transaksi' : 'Tolak Transaksi';
    document.getElementById('syncModalInfo').textContent = process
        ? 'Transaksi dicatat atas nama pencatat aslinya dan stok langsung disesuaikan. Kalau stok kurang, catat dulu barang masuknya atau lakukan stock opname.'
        : 'Transaksi tidak dicatat dan stok tidak berubah. Kalau barangnya sudah telanjur keluar atau masuk, cocokkan stoknya lewat Stock Opname.';
    document.getElementById('syncProcessFields').hidden = !process;
    document.getElementById('syncNoteGroup').hidden = process;
    document.getElementById('syncNumberGroup').hidden = r.type !== 'outbound';
    document.getElementById('syncDate').value = r.date || '';
    document.getElementById('syncNumber').value = r.type === 'outbound' ? r.number || '' : '';
    const note = document.getElementById('syncNote');
    note.value = '';
    note.required = !process;
    const btn = document.getElementById('btnSyncSubmit');
    btn.className = `btn ${process ? 'btn-primary' : 'btn-danger'}`;
    btn.textContent = process ? 'Proses Lagi' : 'Tolak Transaksi';
    openModal('syncModal');
}

async function handleSyncSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSyncSubmit');
    if (btn.disabled || !syncDecision) return;
    const { id, action } = syncDecision;
    btn.disabled = true;
    const res = await API.post(`/sync/review/${id}/${action}`, action === 'process'
        ? { date: document.getElementById('syncDate').value, delivery_number: document.getElementById('syncNumber').value }
        : { note: document.getElementById('syncNote').value });
    btn.disabled = false;
    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) closeModal('syncModal');
    loadSyncReview(); // alasan dan stok bisa sudah berubah
}

let modulesList = [];
let pendingModuleKey = null;

async function loadModulesData() {
    const res = await API.get('/modules');
    const box = document.getElementById('moduleList');
    if (!res.success) {
        box.innerHTML = `<div class="card"><div class="card-body">${escapeHtml(res.message || 'Gagal memuat modul.')}</div></div>`;
        return;
    }
    modulesList = res.data;
    const groups = [...new Set(modulesList.map(m => m.group))];
    box.innerHTML = groups.map(g => `
        <div class="card">
            <div class="card-header"><h3>${escapeHtml(g)}</h3></div>
            ${modulesList.filter(m => m.group === g).map(moduleRow).join('')}
        </div>
    `).join('');
}

function moduleRow(m) {
    const note = m.core
        ? `Modul inti, selalu aktif. ${m.core}`
        : m.offBecauseOf ? `Ikut nonaktif karena ${m.offBecauseOf} dinonaktifkan.`
        : (m.links?.length ? `Terhubung ke: ${[...new Set(m.links.map(l => l.module))].join(', ')}` : '');
    return `
        <div class="module-row">
            <label class="module-text" for="mod-${m.key}">
                <strong>${escapeHtml(m.label)}</strong>
                <small id="note-${m.key}">${escapeHtml(note)}</small>
            </label>
            <span class="badge ${m.enabled ? 'badge-success' : 'badge-muted'}">${m.enabled ? 'Aktif' : 'Nonaktif'}</span>
            <input type="checkbox" role="switch" class="switch" id="mod-${m.key}" aria-describedby="note-${m.key}"
                   ${m.enabled ? 'checked' : ''} ${m.core || m.offBecauseOf ? 'disabled' : ''} onchange="toggleModule('${m.key}', this)">
        </div>`;
}

async function toggleModule(key, input) {
    if (input.checked) return saveModule(key, true);

    input.checked = true; // tetap menyala sampai admin mengonfirmasi
    await loadModulesData(); // peringatan memakai data terbaru
    const m = modulesList.find(x => x.key === key);
    if (!m || !m.enabled) return;

    pendingModuleKey = key;
    document.getElementById('moduleModalTitle').textContent = `Nonaktifkan ${m.label}?`;
    document.getElementById('moduleModalBody').innerHTML = `
        ${m.warnings.length ? `
            <div class="module-alert">
                ${icon('triangle-alert', 20)}
                <ul>${m.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
            </div>` : ''}
        ${m.links?.length ? `
            <h4>Pengaruh ke modul lain</h4>
            <dl class="module-links">
                ${m.links.map(l => `<dt>${escapeHtml(l.module)}</dt><dd>${escapeHtml(l.effect)}</dd>`).join('')}
            </dl>` : ''}
        <p class="module-foot">Menu disembunyikan dan aksesnya ditutup untuk semua user, termasuk admin. Data tidak dihapus dan kembali seperti semula saat modul diaktifkan lagi.</p>
    `;
    openModal('moduleModal');
}

async function confirmDisableModule() {
    const btn = document.getElementById('btnConfirmModule');
    btn.disabled = true;
    await saveModule(pendingModuleKey, false);
    btn.disabled = false;
    closeModal('moduleModal');
}

async function saveModule(key, enabled) {
    const res = await API.put(`/modules/${key}`, { enabled, acknowledged: !enabled });
    showToast(res.message, res.success ? 'success' : 'error');
    await refreshSession(); // menu langsung menyesuaikan
    await loadModulesData();
}

/* ==========================================================================
   POPUP BARANG, GAMBAR, DAN BARCODE
   ========================================================================== */

let popupItem = null;

/** Kode barcode yang bisa diklik. */
function barcodeBadge(code) {
    if (!code) return '<span class="barcode-badge">-</span>';
    return `<button type="button" class="barcode-badge" data-code="${escapeHtml(code)}" title="Lihat barang">${escapeHtml(code)}</button>`;
}

async function openItemPopup(code) {
    const res = await API.get(`/assets/by-code/${encodeURIComponent(code)}`);
    if (!res.success) {
        if (res.code !== 'FORBIDDEN') showToast(res.message, 'error');
        return;
    }
    popupItem = res.data;
    const p = popupItem;
    document.getElementById('itemTitle').textContent = p.name;
    document.getElementById('itemInfo').innerHTML = [
        ['Kode', escapeHtml(p.barcode_code)],
        ['Stok', `<strong>${p.quantity}</strong> ${escapeHtml(p.unit || 'pcs')}`],
        ['Status', p.is_deleted ? '<span class="badge badge-danger">Sudah dihapus</span>' : getStatusBadge(escapeHtml(p.status))],
        ['Kategori', escapeHtml(p.category_name || '-')],
        ['Lokasi', stockPlacesHtml(p)],
        ['Supplier', escapeHtml(p.supplier_name || '-')],
        ['Spesifikasi', escapeHtml(p.specification || '-')]
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

    renderItemImage();
    document.getElementById('itemBarcode').hidden = true;
    document.getElementById('btnMakeBarcode').hidden = false;
    document.getElementById('btnPrintItemLabel').hidden = true;
    openModal('itemModal');
}

function renderItemImage() {
    const canEdit = hasPermission('sub_asset') && !popupItem.is_deleted;
    const img = document.getElementById('itemImage');
    img.hidden = !popupItem.has_image;
    img.alt = `Gambar ${popupItem.name}`;
    if (popupItem.has_image) img.src = `/api/assets/${popupItem.asset_id}/image?t=${Date.now()}`;
    else img.removeAttribute('src');
    document.getElementById('itemNoImage').hidden = !!popupItem.has_image;
    document.getElementById('itemImageActions').hidden = !canEdit;
    document.getElementById('itemUploadText').textContent = popupItem.has_image ? 'Ganti Gambar' : 'Unggah Gambar';
    document.getElementById('btnDeleteItemImage').hidden = !popupItem.has_image;
}

/** Perkecil foto (mis. dari HP) jadi JPG maksimal 1200 px, latar transparan jadi putih. */
async function shrinkImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('kosong'))), 'image/jpeg', 0.85));
}

async function uploadItemImage(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const item = popupItem;

    let blob;
    try {
        blob = await shrinkImage(file);
    } catch {
        return showToast('File ini tidak bisa dibaca sebagai gambar.', 'error');
    }
    try {
        const res = await fetch(`/api/assets/${item.asset_id}/image`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
        const body = await parseResponse(res, '/assets/image');
        if (res.status !== 401 && res.status !== 403) showToast(body.message, body.success ? 'success' : 'error');
        if (body.success) {
            item.has_image = 1;
            if (popupItem === item) renderItemImage();
        }
    } catch (err) {
        showToast('Gagal mengunggah: ' + err.message, 'error');
    }
}

async function deleteItemImage() {
    if (!confirm(`Hapus gambar "${popupItem.name}"?`)) return;
    const res = await API.delete(`/assets/${popupItem.asset_id}/image`);
    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) {
        popupItem.has_image = 0;
        renderItemImage();
    }
}

/** Gambar garis barcode dengan kode di atasnya. */
function generateItemBarcode() {
    const data = encodeCode128(popupItem.barcode_code);
    if (!data) return showToast('Kode ini mengandung karakter yang tidak bisa dijadikan barcode.', 'error');
    const box = document.getElementById('itemBarcode');
    box.innerHTML = `
        <div class="barcode-code">${escapeHtml(popupItem.barcode_code)}</div>
        <svg viewBox="0 0 ${data.width} 50" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${escapeHtml(popupItem.barcode_code)}">
            <rect width="${data.width}" height="50" fill="#ffffff"/>
            ${data.bars.map(b => `<rect x="${b.x}" width="${b.w}" height="50" fill="#000000"/>`).join('')}
        </svg>
        <small>Kalau tidak terbaca scanner, ketik kode di atas secara manual.</small>
    `;
    box.hidden = false;
    document.getElementById('btnMakeBarcode').hidden = true;
    document.getElementById('btnPrintItemLabel').hidden = !!popupItem.is_deleted;
}

/* ---------- Cetak label barcode ---------- */

let labelItems = [];

async function openLabelModal(assetId = null) {
    const res = await API.get('/assets');
    if (!res.success) return;
    labelItems = [...res.data].sort((a, b) => a.name.localeCompare(b.name, 'id') || a.asset_id - b.asset_id);
    const select = document.getElementById('labelAsset');
    select.innerHTML = '<option value="">-- Pilih Barang --</option>' + labelItems.map(a => `<option value="${a.asset_id}">[${escapeHtml(a.barcode_code || '-')}] ${escapeHtml(a.name)}</option>`).join('');
    document.getElementById('labelForm').reset();
    document.getElementById('labelAll').dataset.count = res.data.filter(a => encodeCode128(a.barcode_code)).length;
    if (assetId) {
        document.getElementById('labelOne').checked = true;
        select.value = assetId;
    }
    syncLabelForm();
    openModal('labelModal');
}

function syncLabelForm() {
    const one = document.getElementById('labelOne').checked;
    const select = document.getElementById('labelAsset');
    document.getElementById('labelAssetGroup').hidden = !one;
    select.required = one;
    document.getElementById('labelAllText').textContent = `Semua barang (${document.getElementById('labelAll').dataset.count})`;
}

const PREVIEW_PAGES = 3; // halaman selebihnya hanya ada di PDF
const SAFE_BAR_MM = 0.25; // garis paling tipis yang umumnya terbaca scanner

let labelJob = null; // { items, copies, assetId, skipped } yang sedang dipratinjau
let labelSize = LABEL_SIZE.initial;
let labelFrame = 0;

function handleLabelSubmit(e) {
    e.preventDefault();
    const copies = Number(document.getElementById('labelCopies').value);
    const assetId = document.getElementById('labelOne').checked ? document.getElementById('labelAsset').value : '';
    const chosen = labelItems.filter(i => !assetId || String(i.asset_id) === assetId);
    const items = chosen.filter(i => encodeCode128(i.barcode_code));
    const total = items.length * copies;

    if (total === 0) return showToast('Tidak ada barang dengan kode barcode yang bisa dicetak!', 'error');
    if (total > LABEL_SHEET.maxLabels) return showToast(`Terlalu banyak label (${total}). Maksimal ${LABEL_SHEET.maxLabels} sekali cetak.`, 'error');

    labelJob = { items, copies, assetId, skipped: chosen.length - items.length };
    setPrintPreview('Pratinjau Label Barcode', '', true);
    setLabelSize(labelSize);
    closeModal('labelModal');
    openModal('printModal');
    document.getElementById('printModalContainer').scrollTop = 0;
}

/** Satu-satunya tempat ukuran berubah: penggeser, kotak angka, dan pratinjau selalu mengikuti. */
function setLabelSize(size) {
    labelSize = size;
    const range = document.getElementById('labelSizeRange');
    range.value = size;
    range.setAttribute('aria-valuetext', `${size} px`);
    const number = document.getElementById('labelSize');
    if (Number(number.value) !== size) number.value = size;
    cancelAnimationFrame(labelFrame); // geseran cepat cukup digambar sekali per bingkai
    labelFrame = requestAnimationFrame(renderLabelPreview);
}

function renderLabelPreview() {
    const { items, copies, assetId, skipped } = labelJob;
    const layout = labelLayout(labelSize);
    const total = items.length * copies;
    const pages = Math.ceil(total / layout.perPage);
    const shown = Math.min(pages, PREVIEW_PAGES);
    const mm = px => (px * 25.4 / 96).toFixed(0);

    previewEndpoint = `/barcodes/pdf?${new URLSearchParams({ copies, size: labelSize, ...(assetId && { asset_id: assetId }) })}`;
    document.getElementById('labelSizeInfo').textContent =
        `Lebar mengikuti: ${Math.round(layout.barcodeWidth)} px. Hasil cetak ${mm(layout.barcodeWidth)} x ${mm(labelSize)} mm, ${layout.perPage} label per halaman.`;

    // Kode terpanjang punya garis paling tipis
    const barMm = layout.barcodeWidth * 25.4 / 96 / Math.max(...items.map(i => encodeCode128(i.barcode_code).width));
    const safe = Math.ceil(labelSize * SAFE_BAR_MM / barMm);
    const tooMany = pages > LABEL_SHEET.maxPages;
    const warning = tooMany ? `Hasilnya ${pages} halaman, maksimal ${LABEL_SHEET.maxPages}. Kecilkan barcode atau kurangi jumlah label.`
        : barMm >= SAFE_BAR_MM ? ''
        : `Garisnya tipis, mungkin sulit dibaca scanner. ${safe <= LABEL_SIZE.max ? `Disarankan minimal ${safe} px.` : 'Kodenya terlalu panjang, coba scan satu lembar dulu.'}`;
    const note = document.getElementById('labelSizeWarning');
    if (note.textContent !== warning) note.textContent = warning; // jangan dibacakan ulang tiap geseran
    document.getElementById('btnDownloadPdf').disabled = tooMany;

    document.getElementById('printPaperContent').innerHTML = `
        <p class="label-summary">${total} label, ${pages} halaman A4.${pages > shown ? ` Pratinjau menampilkan ${shown} halaman pertama.` : ''}${skipped ? ` ${skipped} barang dilewati karena kodenya kosong atau tidak valid.` : ''}</p>
        ${Array.from({ length: shown }, (_, p) => labelSheetSvg(
            Array.from({ length: Math.min(layout.perPage, total - p * layout.perPage) }, (_, i) => items[Math.floor((p * layout.perPage + i) / copies)]), p + 1, layout)).join('')}`;
}

function setupLabelSize() {
    const range = document.getElementById('labelSizeRange');
    const number = document.getElementById('labelSize');
    [range, number].forEach(el => { el.min = LABEL_SIZE.min; el.max = LABEL_SIZE.max; });
    document.getElementById('labelSizeLimits').textContent = `(${LABEL_SIZE.min} sampai ${LABEL_SIZE.max})`;
    range.addEventListener('input', () => setLabelSize(range.valueAsNumber));
    // Selagi mengetik ("1" menuju "120") angka di luar batas dibiarkan; dirapikan setelah selesai
    number.addEventListener('input', () => { if (number.value && number.validity.valid) setLabelSize(number.valueAsNumber); });
    number.addEventListener('change', () => {
        const typed = number.valueAsNumber;
        number.value = Number.isNaN(typed) ? labelSize : Math.min(LABEL_SIZE.max, Math.max(LABEL_SIZE.min, Math.round(typed)));
        setLabelSize(number.valueAsNumber);
    });
    document.getElementById('btnResetLabelSize').addEventListener('click', () => setLabelSize(LABEL_SIZE.initial));
}

const labelContext = document.createElement('canvas').getContext('2d');

/** Satu halaman A4 berisi label, dengan ukuran yang sama seperti PDF-nya. */
function labelSheetSvg(items, pageNumber, layout) {
    const S = LABEL_SHEET;
    const { width: w, height: h, pad } = S.label, inner = w - pad * 2;
    const measure = (text, size, bold) => {
        labelContext.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`;
        return labelContext.measureText(text).width;
    };
    const line = (text, y, size, attrs) => // y PDF = tepi atas huruf, y SVG = garis dasar
        `<text x="${w / 2}" y="${y + size * 0.72}" font-size="${size}" text-anchor="middle" ${attrs}>${escapeHtml(text)}</text>`;

    const labels = items.map((item, i) => {
        const { x, y } = layout.position(i);
        const { width, bars } = encodeCode128(item.barcode_code);
        const unit = inner / width;
        const codeSize = Math.min(S.code.size, S.code.size * inner / measure(item.barcode_code, S.code.size, true));
        let name = item.name;
        while (name.length > 1 && measure(name === item.name ? name : `${name}…`, S.name.size) > inner) name = name.slice(0, -1);
        if (name !== item.name) name = `${name.trimEnd()}…`;
        return `
            <g transform="translate(${x} ${y}) scale(${layout.scale})">
            <rect width="${w}" height="${h}" fill="none" stroke="#94a3b8" stroke-width="0.4" stroke-dasharray="2 2"/>
            ${line(item.barcode_code, S.code.y, codeSize, 'font-weight="700"')}
            <path d="${bars.map(b => `M${(pad + b.x * unit).toFixed(3)} ${S.bars.y}h${(b.w * unit).toFixed(3)}v${S.bars.height}h-${(b.w * unit).toFixed(3)}z`).join('')}"/>
            ${line(name, S.name.y, S.name.size, '')}
            ${line(COMPANY.name, S.company.y, S.company.size, 'fill="#475569"')}
            </g>`;
    }).join('');
    return `<svg class="label-sheet" viewBox="0 0 ${S.width} ${S.height}" role="img" aria-label="Halaman ${pageNumber}, ${items.length} label" font-family="Helvetica, Arial, sans-serif">${labels}</svg>`;
}

/** Kembali ke pilihan cetak tanpa mengulang isian. */
function editLabelOptions() {
    closeModal('printModal');
    openModal('labelModal');
}

function printItemLabel() {
    closeModal('itemModal');
    openLabelModal(popupItem.asset_id);
}

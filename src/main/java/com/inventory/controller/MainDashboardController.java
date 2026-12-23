package com.inventory.controller;

import com.inventory.api.ApiClient;
import com.inventory.config.DBConnection;
import com.inventory.model.User;
import com.inventory.offline.Branding;
import com.inventory.offline.Sync;
import com.inventory.util.Navigator;
import com.inventory.util.Session;
import com.inventory.util.Ui;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;
import javafx.beans.value.ChangeListener;
import javafx.beans.value.WeakChangeListener;
import javafx.event.ActionEvent;
import javafx.fxml.FXML;
import javafx.fxml.FXMLLoader;
import javafx.scene.Node;
import javafx.scene.Parent;
import javafx.scene.Scene;
import javafx.scene.control.Alert;
import javafx.scene.control.Button;
import javafx.scene.control.ButtonType;
import javafx.scene.control.ContentDisplay;
import javafx.scene.control.Label;
import javafx.scene.control.Separator;
import javafx.scene.layout.StackPane;
import javafx.scene.layout.VBox;
import javafx.stage.Stage;

public class MainDashboardController {

    @FXML private StackPane contentArea;
    @FXML private VBox sidebar;
    @FXML private VBox userSubMenu;
    @FXML private VBox brandText;
    @FXML private Label lblAppName, lblBrand, lblWelcome, lblInventory, lblMaster, lblPageTitle, lblUser, lblServer;
    @FXML private Separator sep1, sep4;

    @FXML private Button btnCategory, btnSupplier, btnAsset, btnInbound, btnOutbound, btnReportAsset, btnStockOpname, btnQueue, btnPending;
    @FXML private Button btnLocation, btnStatus, btnPermission;
    @FXML private Button btnUserManage, btnListUser, btnRegisterUser, btnChangePassword, btnAppSettings, btnLogout;

    private boolean isExpanded = true;

    /** Teks asli tiap tombol (tanpa panah), dipakai untuk menampilkan ulang saat sidebar dibuka. */
    private final Map<Button, String> labels = new LinkedHashMap<>();
    /** Judul halaman di bilah atas, menurut file FXML yang dimuat. */
    private final Map<String, String> pageTitles = new HashMap<>();
    /** Halaman tiap tombol menu, untuk menandai menu yang sedang dibuka. */
    private final Map<Button, String> menuPages = new HashMap<>();

    @FXML
    public void initialize() {
        Navigator.setContentArea(contentArea);
        Navigator.setOnShow(this::pageShown);
        ApiClient.statusProperty().addListener(new WeakChangeListener<>(serverListener));
        showServerStatus(ApiClient.statusProperty().get());
        Sync.versionProperty().addListener(new WeakChangeListener<>(queueListener));
        showPending();

        for (Button b : new Button[]{btnCategory, btnSupplier, btnAsset, btnInbound, btnOutbound, btnReportAsset, btnStockOpname, btnQueue,
                btnLocation, btnStatus, btnPermission, btnUserManage, btnListUser, btnRegisterUser, btnChangePassword, btnAppSettings, btnLogout}) {
            labels.put(b, b.getText().replace(" ▼", "").replace(" ▲", ""));
        }

        pageTitles.put("/fxml/MasterCategory.fxml", "Data Kategori");
        pageTitles.put("/fxml/MasterSupplier.fxml", "Data Supplier");
        pageTitles.put("/fxml/MasterAsset.fxml", "Data Barang");
        pageTitles.put("/fxml/TransactionInbound.fxml", "Barang Masuk");
        pageTitles.put("/fxml/TransactionOutbound.fxml", "Barang Keluar");
        pageTitles.put("/fxml/ReportAsset.fxml", "Laporan Barang");
        pageTitles.put("/fxml/StockOpname.fxml", "Stock Opname");
        pageTitles.put("/fxml/OfflineQueue.fxml", "Belum Terkirim");
        pageTitles.put("/fxml/MasterLocation.fxml", "Data Lokasi");
        pageTitles.put("/fxml/MasterStatus.fxml", "Data Status");
        pageTitles.put("/fxml/Permission.fxml", "Permission (Hak Akses Divisi)");
        pageTitles.put("/fxml/ListUser.fxml", "List User");
        pageTitles.put("/fxml/RegisterUser.fxml", "Register User");
        pageTitles.put("/fxml/ChangePassword.fxml", "Ubah Password");
        pageTitles.put("/fxml/AppSettings.fxml", "Pengaturan Aplikasi");

        menuPages.putAll(Map.ofEntries(
                Map.entry(btnCategory, "/fxml/MasterCategory.fxml"), Map.entry(btnSupplier, "/fxml/MasterSupplier.fxml"),
                Map.entry(btnAsset, "/fxml/MasterAsset.fxml"), Map.entry(btnInbound, "/fxml/TransactionInbound.fxml"),
                Map.entry(btnOutbound, "/fxml/TransactionOutbound.fxml"), Map.entry(btnReportAsset, "/fxml/ReportAsset.fxml"),
                Map.entry(btnStockOpname, "/fxml/StockOpname.fxml"), Map.entry(btnQueue, "/fxml/OfflineQueue.fxml"), Map.entry(btnLocation, "/fxml/MasterLocation.fxml"),
                Map.entry(btnStatus, "/fxml/MasterStatus.fxml"), Map.entry(btnPermission, "/fxml/Permission.fxml"),
                Map.entry(btnListUser, "/fxml/ListUser.fxml"), Map.entry(btnRegisterUser, "/fxml/RegisterUser.fxml"),
                Map.entry(btnAppSettings, "/fxml/AppSettings.fxml"), Map.entry(btnChangePassword, "/fxml/ChangePassword.fxml")));

        if (Session.getUser() != null) {
            showUser();
        }
        applyPermissions();

        lblAppName.textProperty().bind(Branding.infoProperty().map(i -> i.appName().toUpperCase()));
        lblBrand.textProperty().bind(Branding.infoProperty().map(Branding.Info::brand));
        lblWelcome.textProperty().bind(Branding.infoProperty().map(i -> "Selamat Datang di " + i.appName()));
        Branding.infoProperty().addListener(new WeakChangeListener<>(brandListener));
        showBrand(Branding.get());
        Branding.refresh();
    }

    private final ChangeListener<Branding.Info> brandListener = (obs, old, info) -> showBrand(info);

    private void showBrand(Branding.Info info) {
        Ui.show(lblBrand, !info.brand().isBlank());
        if (sidebar.getScene() != null && sidebar.getScene().getWindow() instanceof Stage stage) stage.setTitle(info.appName());
    }

    private final ChangeListener<ApiClient.Status> serverListener = (obs, old, status) -> showServerStatus(status);

    private final ChangeListener<Object> queueListener = (obs, old, version) -> showPending();

    /** Jumlah yang menunggu dan yang perlu dilihat; klik untuk membuka daftarnya. */
    private void showPending() {
        Map<Boolean, Long> counts = Sync.counts();
        long waiting = counts.get(true), attention = counts.get(false);
        btnPending.setText(attention > 0 ? attention + " perlu dilihat" : waiting + " belum terkirim");
        Ui.show(btnPending, waiting + attention > 0);
    }

    /** Transaksi stok butuh server Web, jadi keadaannya selalu terlihat. */
    private void showServerStatus(ApiClient.Status status) {
        lblServer.getStyleClass().removeAll("server-online", "server-offline");
        Ui.show(lblServer, status != ApiClient.Status.CHECKING);
        if (status == ApiClient.Status.CHECKING) return;
        boolean online = status == ApiClient.Status.ONLINE;
        lblServer.setText(online ? "Server terhubung" : "Server terputus");
        lblServer.getStyleClass().add(online ? "server-online" : "server-offline");
        if (online) Branding.refresh();
        if (online && Session.isOffline()) verifySession(() -> { }, message -> { });
    }

    /** Tampilkan hanya menu yang izinnya dicentang untuk divisi user yang login. */
    private void applyPermissions() {
        Map<Button, String> required = new LinkedHashMap<>();
        required.put(btnCategory, "sub_category");
        required.put(btnSupplier, "sub_supplier");
        required.put(btnAsset, "sub_asset");
        required.put(btnInbound, "sub_inbound");
        required.put(btnOutbound, "sub_outbound");
        required.put(btnReportAsset, "sub_report_history");
        required.put(btnStockOpname, "sub_stock_opname");
        required.put(btnLocation, "sub_location");
        required.put(btnStatus, "sub_status");
        required.put(btnPermission, "sub_access_list");
        required.put(btnListUser, "sub_user_list");
        required.put(btnRegisterUser, "sub_user_list");
        required.forEach((button, key) -> show(button, Session.can(key)));
        show(btnQueue, Session.can("sub_inbound") || Session.can("sub_outbound"));

        boolean inventory = anyVisible(btnCategory, btnSupplier, btnAsset, btnInbound, btnOutbound, btnReportAsset, btnStockOpname);
        boolean master = anyVisible(btnLocation, btnStatus, btnPermission, btnListUser, btnRegisterUser);

        show(lblInventory, inventory);
        show(lblMaster, anyVisible(btnLocation, btnStatus, btnPermission));
        show(btnUserManage, anyVisible(btnListUser, btnRegisterUser));
        show(btnAppSettings, Session.isSuperAdmin(Session.getUser())); // sama dengan Web: khusus admin
        // "Ubah Password" selalu ada untuk semua user yang login

        // Garis pemisah hanya muncul di antara dua kelompok yang sama-sama tampil
        show(sep1, inventory && master);
        show(sep4, true);
    }

    private static boolean anyVisible(Node... nodes) {
        for (Node n : nodes) {
            if (n.isVisible()) return true;
        }
        return false;
    }

    private static void show(Node node, boolean visible) {
        node.setVisible(visible);
        node.setManaged(visible);
    }

    // ================= SIDEBAR =================

    private String arrow(VBox subMenu) {
        return subMenu != null && subMenu.isVisible() ? "▲" : "▼";
    }

    private void setLabel(Button button, String arrowText) {
        String base = labels.get(button);
        button.setText(arrowText == null ? base : base + " " + arrowText);
    }

    @FXML
    private void toggleSidebar() {
        if (isExpanded) {
            sidebar.setPrefWidth(64);
            show(brandText, false);
            show(lblInventory, false);
            show(lblMaster, false);
        } else {
            sidebar.setPrefWidth(250);
            show(brandText, true);
            show(lblInventory, anyVisible(btnCategory, btnSupplier, btnAsset, btnInbound, btnOutbound, btnReportAsset, btnStockOpname));
            show(lblMaster, anyVisible(btnLocation, btnStatus, btnPermission));
        }
        isExpanded = !isExpanded;

        // Sidebar ciut: hanya ikon. Sidebar lebar: ikon dan teks.
        ContentDisplay display = isExpanded ? ContentDisplay.LEFT : ContentDisplay.GRAPHIC_ONLY;
        for (Button b : labels.keySet()) {
            b.setContentDisplay(display);
        }
        setLabel(btnUserManage, arrow(userSubMenu));
    }

    @FXML
    private void toggleUserMenu() {
        toggleSubMenu(userSubMenu, btnUserManage);
    }

    private void toggleSubMenu(VBox subMenu, Button owner) {
        if (subMenu == null) return;
        boolean open = !subMenu.isVisible();
        subMenu.setVisible(open);
        subMenu.setManaged(open);
        setLabel(owner, open ? "▲" : "▼");
    }

    // ================= NAVIGASI =================

    @FXML private void showCategory() { loadPage("/fxml/MasterCategory.fxml"); }
    @FXML private void showSupplier() { loadPage("/fxml/MasterSupplier.fxml"); }
    @FXML private void showAsset() { loadPage("/fxml/MasterAsset.fxml"); }
    @FXML private void showInbound() { loadPage("/fxml/TransactionInbound.fxml"); }
    @FXML private void showOutbound() { loadPage("/fxml/TransactionOutbound.fxml"); }
    @FXML private void showQueue() { loadPage("/fxml/OfflineQueue.fxml"); }
    @FXML private void showLocation() { loadPage("/fxml/MasterLocation.fxml"); }
    @FXML private void showStatus() { loadPage("/fxml/MasterStatus.fxml"); }
    @FXML private void showReportAsset() { loadPage("/fxml/ReportAsset.fxml"); }
    @FXML private void showStockOpname() { loadPage("/fxml/StockOpname.fxml"); }
    @FXML private void showPermission() { loadPage("/fxml/Permission.fxml"); }
    @FXML private void showListUser() { loadPage("/fxml/ListUser.fxml"); }
    @FXML private void showRegisterUser() { loadPage("/fxml/RegisterUser.fxml"); }
    @FXML private void showAppSettings() { loadPage("/fxml/AppSettings.fxml"); }
    @FXML private void showChangePassword() { loadPage("/fxml/ChangePassword.fxml"); }

    private void pageShown(String fxmlPath) {
        lblPageTitle.setText(pageTitles.getOrDefault(fxmlPath, "Dashboard"));
        menuPages.forEach((button, page) -> {
            button.getStyleClass().remove("active");
            if (page.equals(fxmlPath)) button.getStyleClass().add("active");
        });
    }

    /** Halaman yang datanya lewat server Web atau komputer ini; sisanya langsung ke database. */
    private static final Set<String> WITHOUT_DATABASE = Set.of("/fxml/TransactionInbound.fxml", "/fxml/TransactionOutbound.fxml",
            "/fxml/StockOpname.fxml", "/fxml/OfflineQueue.fxml", "/fxml/AppSettings.fxml");
    private int pageRequest;

    private void loadPage(String fxmlPath) {
        int mine = ++pageRequest;
        if (WITHOUT_DATABASE.contains(fxmlPath)) {
            Navigator.show(fxmlPath, null);
            return;
        }
        // Dicek di latar belakang supaya jendela tidak macet saat databasenya tidak terjangkau
        ApiClient.run(DBConnection::reachable, ok -> {
            if (mine != pageRequest) return;
            if (!ok) Navigator.showNotice(fxmlPath, offlineNotice(fxmlPath));
            else if (!Session.isOffline()) Navigator.show(fxmlPath, null);
            else verifySession(() -> { if (mine == pageRequest) openVerified(fxmlPath); },
                    message -> { if (mine == pageRequest) Navigator.showNotice(fxmlPath, notice("Akun perlu diperiksa ulang", message, fxmlPath)); });
        }, e -> { });
    }

    /** Izin hasil pemeriksaan bisa berbeda dari yang tersimpan, jadi menunya dicek lagi. */
    private void openVerified(String fxmlPath) {
        boolean allowed = menuPages.entrySet().stream().filter(m -> m.getValue().equals(fxmlPath)).allMatch(m -> m.getKey().isVisible());
        if (allowed) Navigator.show(fxmlPath, null);
        else Navigator.showNotice(fxmlPath, notice("Tidak ada akses", "Izin akun ini sudah berubah dan tidak mencakup halaman ini.", null));
    }

    /** Sesi dari login offline memakai izin tersimpan; cocokkan dengan database sebelum dipakai di sana. */
    private void verifySession(Runnable onVerified, Consumer<String> onRefused) {
        User before = Session.getUser();
        ApiClient.run(Sync::reverify, result -> {
            User now = Session.getUser();
            if (result == null || now == null || now.getUserId() != before.getUserId()) return; // sudah logout atau berganti akun
            if (Session.isOffline()) { // pemeriksaan lain mungkin sudah selesai lebih dulu
                Session.start(result.user(), result.permissions(), false);
                applyPermissions();
                showUser();
            }
            onVerified.run();
        }, e -> onRefused.accept(e.getMessage()));
    }

    private void showUser() {
        lblUser.setText(Session.getUser().getName() + "  |  " + Session.getUser().getDivisiLevel() + (Session.isOffline() ? "  |  Login offline" : ""));
    }

    private Node offlineNotice(String fxmlPath) {
        return notice("Halaman ini butuh koneksi ke database", "Barang Masuk dan Barang Keluar tetap bisa dicatat saat terputus.", fxmlPath);
    }

    private Node notice(String heading, String detail, String fxmlPath) {
        Label title = new Label(heading);
        title.getStyleClass().add("form-title");
        Label text = new Label(detail);
        text.getStyleClass().add("field-label");
        Button retry = new Button("Coba Lagi");
        retry.getStyleClass().add("btn-secondary");
        retry.setOnAction(e -> loadPage(fxmlPath));
        VBox box = new VBox(10, title, text);
        if (fxmlPath != null) box.getChildren().add(retry);
        box.setAlignment(javafx.geometry.Pos.CENTER);
        return box;
    }

    // ================= LOGOUT =================
    @FXML
    private void handleLogout(ActionEvent event) {
        if (!Navigator.confirmLeave()) return;
        Alert alert = new Alert(Alert.AlertType.CONFIRMATION);
        alert.setTitle("Konfirmasi Logout");
        alert.setHeaderText(null);
        long waiting = Sync.counts().get(true);
        alert.setContentText("Apakah Anda yakin ingin keluar dari sistem?" + (waiting == 0 ? "" : "\n\nAda " + waiting
                + " transaksi yang belum terkirim. Transaksinya tetap aman di komputer ini dan dikirim setelah Anda login lagi di sini."));

        Optional<ButtonType> result = alert.showAndWait();

        if (result.isPresent() && result.get() == ButtonType.OK) {
            try {
                Session.clear();
                Sync.stop();
                Stage dashboardStage = (Stage) ((Node) event.getSource()).getScene().getWindow();
                dashboardStage.close();
                FXMLLoader loader = new FXMLLoader(getClass().getResource("/fxml/Login.fxml"));
                Parent root = loader.load();

                Stage loginStage = new Stage();
                loginStage.setTitle("Login - " + Branding.get().appName());
                loginStage.setScene(new Scene(root));
                loginStage.centerOnScreen();
                loginStage.setResizable(false);
                loginStage.show();

            } catch (Exception e) {
                e.printStackTrace();
                System.err.println("Gagal memuat halaman Login.");
            }
        }
    }
}

package com.inventory.controller;

import com.inventory.util.Navigator;
import com.inventory.util.Session;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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
    @FXML private VBox userSubMenu, peminjamanSubMenu, meetingSubMenu;
    @FXML private Label brandText, lblInventory, lblMaster, lblPageTitle, lblUser;
    @FXML private Separator sep1, sep2, sep3, sep4;

    @FXML private Button btnCategory, btnSupplier, btnAsset, btnInbound, btnLoan, btnReportAsset, btnStockOpname;
    @FXML private Button btnPeminjamanManage, btnReqBarang, btnListPeminjaman, btnReportLoan;
    @FXML private Button btnMeetingManage, btnMasterRoom, btnRequestRoom, btnListRoomBooking, btnReportRoomBooking;
    @FXML private Button btnLocation, btnStatus, btnPermission;
    @FXML private Button btnUserManage, btnListUser, btnRegisterUser, btnChangePassword, btnLogout;

    private boolean isExpanded = true;

    /** Teks asli tiap tombol (tanpa panah), dipakai untuk menampilkan ulang saat sidebar dibuka. */
    private final Map<Button, String> labels = new LinkedHashMap<>();
    /** Judul halaman di bilah atas, menurut file FXML yang dimuat. */
    private final Map<String, String> pageTitles = new HashMap<>();

    @FXML
    public void initialize() {
        Navigator.setContentArea(contentArea);

        for (Button b : new Button[]{btnCategory, btnSupplier, btnAsset, btnInbound, btnLoan, btnReportAsset, btnStockOpname,
                btnPeminjamanManage, btnReqBarang, btnListPeminjaman, btnReportLoan,
                btnMeetingManage, btnMasterRoom, btnRequestRoom, btnListRoomBooking, btnReportRoomBooking,
                btnLocation, btnStatus, btnPermission, btnUserManage, btnListUser, btnRegisterUser, btnChangePassword, btnLogout}) {
            labels.put(b, b.getText().replace(" ▼", "").replace(" ▲", ""));
        }

        pageTitles.put("/fxml/MasterCategory.fxml", "Data Kategori");
        pageTitles.put("/fxml/MasterSupplier.fxml", "Data Supplier");
        pageTitles.put("/fxml/MasterAsset.fxml", "Data Barang");
        pageTitles.put("/fxml/TransactionInbound.fxml", "Barang Masuk");
        pageTitles.put("/fxml/TransactionOutbound.fxml", "Barang Keluar");
        pageTitles.put("/fxml/ReportAsset.fxml", "Laporan Barang");
        pageTitles.put("/fxml/StockOpname.fxml", "Stock Opname");
        pageTitles.put("/fxml/RequestBarang.fxml", "Request Barang");
        pageTitles.put("/fxml/ListPeminjaman.fxml", "List Peminjaman");
        pageTitles.put("/fxml/ReportLoan.fxml", "Laporan Peminjaman");
        pageTitles.put("/fxml/MasterRoom.fxml", "Data Ruangan");
        pageTitles.put("/fxml/RequestRoom.fxml", "Request Ruangan");
        pageTitles.put("/fxml/ListRoomBooking.fxml", "List Peminjaman Ruangan");
        pageTitles.put("/fxml/ReportRoomBooking.fxml", "Laporan Peminjaman Ruangan");
        pageTitles.put("/fxml/MasterLocation.fxml", "Data Lokasi");
        pageTitles.put("/fxml/MasterStatus.fxml", "Data Status");
        pageTitles.put("/fxml/Permission.fxml", "Permission (Hak Akses Divisi)");
        pageTitles.put("/fxml/ListUser.fxml", "List User");
        pageTitles.put("/fxml/RegisterUser.fxml", "Register User");
        pageTitles.put("/fxml/ChangePassword.fxml", "Ubah Password");

        if (Session.getUser() != null) {
            lblUser.setText(Session.getUser().getName() + "  |  " + Session.getUser().getDivisiLevel());
        }
        applyPermissions();
    }

    /** Tampilkan hanya menu yang izinnya dicentang untuk divisi user yang login. */
    private void applyPermissions() {
        Map<Button, String> required = new LinkedHashMap<>();
        required.put(btnCategory, "sub_category");
        required.put(btnSupplier, "sub_supplier");
        required.put(btnAsset, "sub_asset");
        required.put(btnInbound, "sub_inbound");
        required.put(btnLoan, "sub_outbound");
        required.put(btnReportAsset, "sub_report_history");
        required.put(btnStockOpname, "sub_stock_opname");
        required.put(btnReqBarang, "sub_loan");
        required.put(btnListPeminjaman, "sub_loan");
        required.put(btnReportLoan, "sub_report_loan");
        required.put(btnMasterRoom, "sub_room");
        required.put(btnRequestRoom, "sub_booking");
        required.put(btnListRoomBooking, "sub_booking");
        required.put(btnReportRoomBooking, "sub_report_booking");
        required.put(btnLocation, "sub_location");
        required.put(btnStatus, "sub_status");
        required.put(btnPermission, "sub_access_list");
        required.put(btnListUser, "sub_user_list");
        required.put(btnRegisterUser, "sub_user_list");
        required.forEach((button, key) -> show(button, Session.can(key)));

        boolean inventory = anyVisible(btnCategory, btnSupplier, btnAsset, btnInbound, btnLoan, btnReportAsset, btnStockOpname);
        boolean loans = anyVisible(btnReqBarang, btnListPeminjaman, btnReportLoan);
        boolean rooms = anyVisible(btnMasterRoom, btnRequestRoom, btnListRoomBooking, btnReportRoomBooking);
        boolean master = anyVisible(btnLocation, btnStatus, btnPermission, btnListUser, btnRegisterUser);

        show(lblInventory, inventory);
        show(btnPeminjamanManage, loans);
        show(btnMeetingManage, rooms);
        show(lblMaster, anyVisible(btnLocation, btnStatus, btnPermission));
        show(btnUserManage, anyVisible(btnListUser, btnRegisterUser));
        // "Ubah Password" selalu ada untuk semua user yang login

        // Garis pemisah hanya muncul di antara dua kelompok yang sama-sama tampil
        boolean[] groups = {inventory, loans, rooms, master};
        Separator[] seps = {sep1, sep2, sep3};
        for (int i = 0; i < seps.length; i++) {
            boolean before = false, after = false;
            for (int j = 0; j <= i; j++) before |= groups[j];
            for (int j = i + 1; j < groups.length; j++) after |= groups[j];
            show(seps[i], before && after);
        }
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
            show(lblInventory, anyVisible(btnCategory, btnSupplier, btnAsset, btnInbound, btnLoan, btnReportAsset, btnStockOpname));
            show(lblMaster, anyVisible(btnLocation, btnStatus, btnPermission));
        }
        isExpanded = !isExpanded;

        // Sidebar ciut: hanya ikon. Sidebar lebar: ikon dan teks.
        ContentDisplay display = isExpanded ? ContentDisplay.LEFT : ContentDisplay.GRAPHIC_ONLY;
        for (Button b : labels.keySet()) {
            b.setContentDisplay(display);
        }
        setLabel(btnPeminjamanManage, arrow(peminjamanSubMenu));
        setLabel(btnMeetingManage, arrow(meetingSubMenu));
        setLabel(btnUserManage, arrow(userSubMenu));
    }

    @FXML
    private void toggleUserMenu() {
        toggleSubMenu(userSubMenu, btnUserManage);
    }

    @FXML
    private void togglePeminjamanMenu() {
        toggleSubMenu(peminjamanSubMenu, btnPeminjamanManage);
    }

    @FXML
    private void toggleMeetingMenu() {
        toggleSubMenu(meetingSubMenu, btnMeetingManage);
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
    @FXML private void showLoan() { loadPage("/fxml/TransactionOutbound.fxml"); }
    @FXML private void showLocation() { loadPage("/fxml/MasterLocation.fxml"); }
    @FXML private void showStatus() { loadPage("/fxml/MasterStatus.fxml"); }
    @FXML private void showReportLoan() { loadPage("/fxml/ReportLoan.fxml"); }
    @FXML private void showReportAsset() { loadPage("/fxml/ReportAsset.fxml"); }
    @FXML private void showStockOpname() { loadPage("/fxml/StockOpname.fxml"); }
    @FXML private void showReqBarang() { loadPage("/fxml/RequestBarang.fxml"); }
    @FXML private void showListPeminjaman() { loadPage("/fxml/ListPeminjaman.fxml"); }
    @FXML private void showMasterRoom() { loadPage("/fxml/MasterRoom.fxml"); }
    @FXML private void showRequestRoom() { loadPage("/fxml/RequestRoom.fxml"); }
    @FXML private void showListRoomBooking() { loadPage("/fxml/ListRoomBooking.fxml"); }
    @FXML private void showReportRoomBooking() { loadPage("/fxml/ReportRoomBooking.fxml"); }
    @FXML private void showPermission() { loadPage("/fxml/Permission.fxml"); }
    @FXML private void showListUser() { loadPage("/fxml/ListUser.fxml"); }
    @FXML private void showRegisterUser() { loadPage("/fxml/RegisterUser.fxml"); }
    @FXML private void showChangePassword() { loadPage("/fxml/ChangePassword.fxml"); }

    private void loadPage(String fxmlPath) {
        Navigator.show(fxmlPath, null);
        lblPageTitle.setText(pageTitles.getOrDefault(fxmlPath, "Dashboard"));
    }

    // ================= LOGOUT =================
    @FXML
    private void handleLogout(ActionEvent event) {
        Alert alert = new Alert(Alert.AlertType.CONFIRMATION);
        alert.setTitle("Konfirmasi Logout");
        alert.setHeaderText(null);
        alert.setContentText("Apakah Anda yakin ingin keluar dari sistem?");

        Optional<ButtonType> result = alert.showAndWait();

        if (result.isPresent() && result.get() == ButtonType.OK) {
            try {
                Session.clear();
                Stage dashboardStage = (Stage) ((Node) event.getSource()).getScene().getWindow();
                dashboardStage.close();
                FXMLLoader loader = new FXMLLoader(getClass().getResource("/fxml/Login.fxml"));
                Parent root = loader.load();

                Stage loginStage = new Stage();
                loginStage.setTitle("Login - StockKeeping");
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

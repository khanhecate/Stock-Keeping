package com.inventory.controller;

import com.inventory.dao.AccessRoleDAO;
import com.inventory.model.AccessRole;
import com.inventory.util.PermissionKeys;
import com.inventory.util.Session;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javafx.fxml.FXML;
import javafx.scene.control.*;
import javafx.scene.control.cell.PropertyValueFactory;
import javafx.scene.layout.VBox;

/** Mengatur hak akses menu per divisi dengan checklist modul (sama seperti halaman List Akses di Web). */
public class PermissionController {

    @FXML private TableView<AccessRole> tableRole;
    @FXML private TableColumn<AccessRole, String> colDivisi, colLevel;
    @FXML private TableColumn<AccessRole, Integer> colUsers;
    @FXML private Label lblFormTitle, lblInfo;
    @FXML private TextField txtDivisi, txtLevel;
    @FXML private VBox boxPermissions;
    @FXML private Button btnDelete;

    private final AccessRoleDAO dao = new AccessRoleDAO();
    private final Map<String, CheckBox> checks = new LinkedHashMap<>();
    private AccessRole editing = null;

    @FXML
    public void initialize() {
        tableRole.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY);
        colDivisi.setCellValueFactory(new PropertyValueFactory<>("divisi"));
        colLevel.setCellValueFactory(new PropertyValueFactory<>("level"));
        colUsers.setCellValueFactory(new PropertyValueFactory<>("userCount"));

        buildChecklist();
        loadRoles();
        startNew();

        tableRole.getSelectionModel().selectedItemProperty().addListener((obs, o, n) -> {
            if (n != null) edit(n);
        });
    }

    private void buildChecklist() {
        PermissionKeys.GROUPS.forEach((group, items) -> {
            Label title = new Label(group);
            title.setStyle("-fx-text-fill: #0f172a; -fx-font-weight: bold; -fx-font-size: 13px; -fx-padding: 8 0 2 0;");
            boxPermissions.getChildren().add(title);
            for (PermissionKeys.Item item : items) {
                CheckBox cb = new CheckBox(item.label);
                checks.put(item.key, cb);
                boxPermissions.getChildren().add(cb);
            }
        });
    }

    private void loadRoles() {
        tableRole.getItems().setAll(dao.getAll());
    }

    private void startNew() {
        editing = null;
        tableRole.getSelectionModel().clearSelection();
        lblFormTitle.setText("Tambah Divisi Baru");
        txtDivisi.clear();
        txtLevel.setText("Staff");
        checks.values().forEach(cb -> cb.setSelected(false));
        checks.get("menu_dashboard").setSelected(true);
        btnDelete.setDisable(true);
        hideInfo();
    }

    private void edit(AccessRole role) {
        editing = role;
        lblFormTitle.setText("Detail Hak Akses: " + role.getDivisi());
        txtDivisi.setText(role.getDivisi());
        txtLevel.setText(role.getLevel());
        checks.forEach((key, cb) -> cb.setSelected(role.getPermissions().contains(key)));
        btnDelete.setDisable(false);
        hideInfo();
    }

    @FXML private void handleNew() { startNew(); }
    @FXML private void handleCheckAll() { checks.values().forEach(cb -> cb.setSelected(true)); }
    @FXML private void handleUncheckAll() { checks.values().forEach(cb -> cb.setSelected(false)); }

    @FXML
    private void handleSave() {
        String divisi = txtDivisi.getText() == null ? "" : txtDivisi.getText().trim();
        String level = txtLevel.getText() == null ? "" : txtLevel.getText().trim();
        if (divisi.isEmpty() || level.isEmpty()) {
            info("Divisi dan Level wajib diisi!", false);
            return;
        }

        List<String> selected = new ArrayList<>();
        checks.forEach((key, cb) -> { if (cb.isSelected()) selected.add(key); });

        // Izin modul yang hanya ada di Web tidak tampil di sini, jadi pertahankan apa adanya
        if (editing != null) {
            editing.getPermissions().stream().filter(key -> !checks.containsKey(key)).forEach(selected::add);
        }

        AccessRole role = editing != null ? editing : new AccessRole();
        role.setDivisi(divisi);
        role.setLevel(level);
        role.setPermissions(selected);

        boolean ok = editing == null ? dao.insert(role) : dao.update(role);
        if (ok) {
            int keepId = role.getAccessId();
            loadRoles();
            tableRole.getItems().stream().filter(r -> r.getAccessId() == keepId).findFirst()
                    .ifPresent(r -> tableRole.getSelectionModel().select(r));
            info("Hak akses berhasil disimpan. Berlaku pada login berikutnya.", true);
        } else {
            info("Gagal menyimpan hak akses.", false);
        }
    }

    @FXML
    private void handleDelete() {
        if (editing == null) return;
        if (editing.getUserCount() > 0) {
            info("Divisi masih dipakai " + editing.getUserCount() + " user aktif. Pindahkan user terlebih dulu.", false);
            return;
        }
        if ("Administrator".equalsIgnoreCase(editing.getLevel())) {
            info("Divisi Administrator tidak boleh dihapus.", false);
            return;
        }
        Alert confirm = new Alert(Alert.AlertType.CONFIRMATION, "Hapus divisi '" + editing.getDivisi() + "'?");
        confirm.setHeaderText(null);
        if (confirm.showAndWait().filter(b -> b == ButtonType.OK).isPresent()) {
            if (dao.delete(editing.getAccessId())) {
                loadRoles();
                startNew();
                info("Divisi berhasil dihapus.", true);
            } else {
                info("Gagal menghapus divisi.", false);
            }
        }
    }

    private void info(String text, boolean success) {
        lblInfo.setText(text);
        lblInfo.setStyle("-fx-font-weight: bold; -fx-text-fill: " + (success ? "#047857" : "#b91c1c") + ";");
        lblInfo.setVisible(true);
        lblInfo.setManaged(true);
    }

    private void hideInfo() {
        lblInfo.setVisible(false);
        lblInfo.setManaged(false);
    }
}

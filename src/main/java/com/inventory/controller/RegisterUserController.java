package com.inventory.controller;

import com.inventory.dao.AccessRoleDAO;
import com.inventory.dao.UserDAO;
import com.inventory.model.AccessRole;
import com.inventory.model.User;
import com.inventory.util.Navigator;
import javafx.collections.FXCollections;
import javafx.fxml.FXML;
import javafx.scene.control.*;

/** Form tambah user baru, juga dipakai untuk mengubah user (lewat {@link #editUser(User)}). */
public class RegisterUserController {

    private static final int MIN_PASSWORD = 6;

    @FXML private Label lblTitle, lblPassword, lblError;
    @FXML private TextField txtUsername, txtName;
    @FXML private PasswordField txtPassword;
    @FXML private ComboBox<AccessRole> cbAccess;
    @FXML private CheckBox chkActive;

    private final UserDAO userDao = new UserDAO();
    private final AccessRoleDAO accessDao = new AccessRoleDAO();

    private User editing = null;

    @FXML
    public void initialize() {
        cbAccess.setItems(FXCollections.observableArrayList(accessDao.getAll()));
    }

    /** Ubah ke mode edit. Username tidak bisa diubah, password boleh dikosongkan. */
    public void editUser(User user) {
        this.editing = user;
        lblTitle.setText("Ubah Data User");
        lblPassword.setText("Password baru (kosongkan jika tidak diubah)");
        txtUsername.setText(user.getUsername());
        txtUsername.setDisable(true);
        txtName.setText(user.getName());
        chkActive.setSelected(user.isActive());
        for (AccessRole r : cbAccess.getItems()) {
            if (user.getAccessId() != null && r.getAccessId() == user.getAccessId()) {
                cbAccess.setValue(r);
                break;
            }
        }
    }

    @FXML
    private void handleSave() {
        String username = txtUsername.getText() == null ? "" : txtUsername.getText().trim();
        String name = txtName.getText() == null ? "" : txtName.getText().trim();
        String password = txtPassword.getText() == null ? "" : txtPassword.getText();
        AccessRole role = cbAccess.getValue();

        String error = null;
        if (username.isEmpty() || name.isEmpty()) {
            error = "Username dan nama lengkap wajib diisi!";
        } else if (role == null) {
            error = "Pilih divisi / grup hak akses!";
        } else if (editing == null && password.isEmpty()) {
            error = "Password wajib diisi untuk pengguna baru!";
        } else if (!password.isEmpty() && password.length() < MIN_PASSWORD) {
            error = "Password minimal " + MIN_PASSWORD + " karakter!";
        } else if (editing == null && userDao.usernameExists(username)) {
            error = "Username sudah digunakan, silakan pilih username lain!";
        } else if (editing != null && !chkActive.isSelected() && editing.getUserId() == 1) {
            error = "User Administrator utama tidak boleh dinonaktifkan!";
        }
        if (error != null) {
            lblError.setText(error);
            lblError.setVisible(true);
            lblError.setManaged(true);
            return;
        }

        User user = editing != null ? editing : new User();
        user.setUsername(username);
        user.setName(name);
        user.setAccessId(role.getAccessId());
        user.setActive(chkActive.isSelected());

        boolean ok = editing == null
                ? userDao.insert(user, password, role.getDivisi(), role.getLevel())
                : userDao.update(user, password, role.getDivisi(), role.getLevel());

        if (ok) {
            new Alert(Alert.AlertType.INFORMATION, editing == null ? "User berhasil didaftarkan!" : "Data user berhasil diperbarui!").showAndWait();
            Navigator.show("/fxml/ListUser.fxml");
        } else {
            lblError.setText("Gagal menyimpan data pengguna.");
            lblError.setVisible(true);
            lblError.setManaged(true);
        }
    }

    @FXML
    private void handleCancel() {
        Navigator.show("/fxml/ListUser.fxml");
    }
}

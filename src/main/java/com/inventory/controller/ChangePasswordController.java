package com.inventory.controller;

import com.inventory.dao.UserDAO;
import com.inventory.model.User;
import com.inventory.util.Session;
import javafx.fxml.FXML;
import javafx.scene.control.Label;
import javafx.scene.control.PasswordField;

/** Ubah password milik user yang sedang login. */
public class ChangePasswordController {

    private static final int MIN_PASSWORD = 6;

    @FXML private PasswordField txtCurrent, txtNew, txtConfirm;
    @FXML private Label lblMessage;

    private final UserDAO userDao = new UserDAO();

    @FXML
    private void handleSave() {
        User me = Session.getUser();
        String current = txtCurrent.getText();
        String next = txtNew.getText();
        String confirm = txtConfirm.getText();

        if (me == null) {
            show("Sesi login tidak ditemukan. Silakan login ulang.", false);
        } else if (current.isEmpty() || next.isEmpty() || confirm.isEmpty()) {
            show("Semua kolom wajib diisi!", false);
        } else if (!userDao.checkPassword(me.getUserId(), current)) {
            show("Password saat ini salah!", false);
        } else if (next.length() < MIN_PASSWORD) {
            show("Password baru minimal " + MIN_PASSWORD + " karakter!", false);
        } else if (!next.equals(confirm)) {
            show("Konfirmasi password baru tidak sama!", false);
        } else if (next.equals(current)) {
            show("Password baru harus berbeda dari password saat ini!", false);
        } else if (userDao.changePassword(me.getUserId(), next)) {
            com.inventory.api.ApiClient.passwordChanged(next);
            com.inventory.offline.Login.passwordChanged(next);
            txtCurrent.clear();
            txtNew.clear();
            txtConfirm.clear();
            show("Password berhasil diubah.", true);
        } else {
            show("Gagal mengubah password.", false);
        }
    }

    private void show(String text, boolean success) {
        lblMessage.setText(text);
        lblMessage.setStyle("-fx-font-weight: bold; -fx-text-fill: " + (success ? "#047857" : "#b91c1c") + ";");
        lblMessage.setVisible(true);
        lblMessage.setManaged(true);
    }
}

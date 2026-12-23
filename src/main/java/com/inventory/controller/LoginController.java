package com.inventory.controller;

import com.inventory.api.ApiClient;
import com.inventory.api.ApiException;
import com.inventory.config.DBConnection;
import com.inventory.config.ServerSettings;
import com.inventory.offline.Branding;
import com.inventory.offline.Login;
import com.inventory.offline.QueueItem;
import com.inventory.offline.Sync;
import com.inventory.util.Navigator;
import com.inventory.util.Ui;
import com.inventory.util.Session;
import java.io.IOException;
import javafx.application.Platform;
import javafx.event.ActionEvent;
import javafx.fxml.FXML;
import javafx.fxml.FXMLLoader;
import javafx.scene.Node;
import javafx.scene.Parent;
import javafx.scene.Scene;
import javafx.scene.control.Button;
import javafx.scene.control.Label;
import javafx.scene.control.PasswordField;
import javafx.scene.control.TextField;
import javafx.scene.paint.Color;
import javafx.stage.Stage;

public class LoginController {

    @FXML private TextField txtUsername;
    @FXML private PasswordField txtPassword;
    @FXML private Label lblError;
    @FXML private Button btnLogin, btnSettings;

    @FXML private Node paneLogin, paneSettings, boxStored, boxTyping;
    @FXML private Label lblAppName, lblInfo, lblSettingsTitle, lblSettingsIntro, lblPasswordHint, lblSettingsError;
    @FXML private TextField txtHost, txtPort, txtDatabase, txtDbUser, txtDbPasswordPlain, txtWebUrl;
    @FXML private PasswordField txtDbPassword;
    @FXML private Button btnCancelSettings, btnSaveSettings, btnPeek;

    @FXML
    public void initialize() {
        txtDbPasswordPlain.textProperty().bindBidirectional(txtDbPassword.textProperty());
        // Server Web biasanya di komputer yang sama dengan database; ikuti selama belum diubah sendiri
        txtHost.textProperty().addListener((o, before, now) -> {
            if (txtWebUrl.getText().equals(webUrlFor(before))) txtWebUrl.setText(webUrlFor(now));
            updatePasswordBox();
        });
        txtPort.textProperty().addListener((o, before, now) -> updatePasswordBox());
        txtDbUser.textProperty().addListener((o, before, now) -> updatePasswordBox());
        lblAppName.textProperty().bind(Branding.infoProperty().map(Branding.Info::appName));
        Branding.refresh();
        if (!ServerSettings.isReady()) openSettings();
    }

    // ================= PENGATURAN SERVER =================

    private boolean replacing;

    private static String webUrlFor(String host) { return "http://" + host.trim() + ":3000"; }

    @FXML
    private void openSettings() {
        ServerSettings s = ServerSettings.current();
        boolean first = !ServerSettings.isReady();
        replacing = false;
        clearPassword();
        txtHost.setText(s.host());
        txtPort.setText(String.valueOf(s.port()));
        txtDatabase.setText(s.database());
        txtDbUser.setText(s.user());
        txtWebUrl.setText(s.webUrl());
        lblSettingsTitle.setText(first ? "Hubungkan ke server" : "Pengaturan server");
        lblSettingsIntro.setText(!first ? "Perubahan dites dulu. Kalau gagal, pengaturan lama tetap dipakai."
                : ServerSettings.isSaved() ? "Password yang tersimpan tidak bisa dibaca lagi. Isi ulang untuk melanjutkan."
                : "Cukup diisi sekali di komputer ini. Tanyakan ke admin kalau belum tahu isinya.");
        Ui.show(btnCancelSettings, !first);
        Ui.show(lblSettingsError, false);
        Ui.show(lblInfo, false);
        updatePasswordBox();
        showSettings(true);
        Platform.runLater(() -> (first && !txtDbUser.getText().isEmpty() ? txtDbPassword : txtHost).requestFocus());
    }

    @FXML
    private void closeSettings() {
        clearPassword();
        showSettings(false);
        txtUsername.requestFocus();
    }

    private void showSettings(boolean on) {
        Ui.show(paneLogin, !on);
        Ui.show(paneSettings, on);
        // Hanya satu tombol yang boleh menanggapi Enter
        btnLogin.setDefaultButton(!on);
        btnSaveSettings.setDefaultButton(on);
        btnCancelSettings.setCancelButton(on);
    }

    @FXML
    private void replacePassword() {
        replacing = true;
        updatePasswordBox();
        txtDbPassword.requestFocus();
    }

    /** Hanya untuk password yang sedang diketik; yang tersimpan tidak pernah dimuat ke layar. */
    @FXML
    private void togglePeek() { peek(!txtDbPasswordPlain.isVisible()); }

    private void peek(boolean on) {
        txtDbPasswordPlain.setVisible(on);
        txtDbPassword.setVisible(!on);
        btnPeek.setText(on ? "Sembunyikan" : "Lihat");
    }

    private void clearPassword() {
        txtDbPassword.clear();
        peek(false);
    }

    /** Password lama tidak dikirim ke alamat atau user lain, jadi harus diketik lagi. */
    private boolean mustRetype() {
        ServerSettings s = ServerSettings.current();
        return s.password() == null || !s.host().equalsIgnoreCase(txtHost.getText().trim())
                || !String.valueOf(s.port()).equals(txtPort.getText().trim()) || !s.user().equals(txtDbUser.getText().trim());
    }

    private void updatePasswordBox() {
        boolean must = mustRetype(), typing = must || replacing;
        if (!typing) clearPassword();
        Ui.show(boxStored, !typing);
        Ui.show(boxTyping, typing);
        lblPasswordHint.setText(must && ServerSettings.isReady() ? "Alamat atau username berubah, jadi password perlu diisi lagi."
                : "Hanya bisa dilihat sekarang. Setelah disimpan, password cuma bisa diganti.");
        Ui.show(lblPasswordHint, typing);
    }

    @FXML
    private void saveSettings() {
        String host = txtHost.getText().trim(), port = txtPort.getText().trim(), database = txtDatabase.getText().trim(),
                user = txtDbUser.getText().trim(), webUrl = txtWebUrl.getText().trim().replaceAll("/+$", "");
        boolean typing = mustRetype() || replacing;
        String problem = ServerSettings.invalid(host, port, database, user, webUrl);
        if (problem == null && replacing && !mustRetype() && txtDbPassword.getText().isEmpty()) problem = "Isi password baru, atau pilih Batal untuk tetap memakai yang lama.";
        if (problem != null) {
            settingsError(problem);
            return;
        }
        ServerSettings old = ServerSettings.current();
        ServerSettings next = new ServerSettings(host, Integer.parseInt(port), database, user, typing ? txtDbPassword.getText() : old.password(), webUrl);
        boolean moved = !next.sameServer(old);
        long waiting = moved ? Sync.items().stream().filter(QueueItem::waiting).count() : 0;
        if (waiting > 0 && !Ui.confirmRisky("Ganti server?", waiting + " transaksi di komputer ini belum terkirim. Setelah diganti, transaksi itu dikirim ke server yang baru.\n\nLanjutkan hanya kalau servernya sama dan alamatnya saja yang berubah.", "Ganti server")) return;

        Ui.show(lblSettingsError, false);
        busySettings(true);
        ApiClient.run(() -> {
            String refused = DBConnection.check(next);
            if (refused != null) throw new ApiException(ApiException.Kind.REJECTED, 0, refused);
            try {
                ServerSettings.save(next);
            } catch (IOException e) {
                throw new ApiException(ApiException.Kind.REJECTED, 0, "Database terhubung, tapi pengaturan tidak bisa disimpan di komputer ini: " + e.getMessage());
            }
            if (moved) Login.serverChanged();
            return ApiClient.answers(webUrl);
        }, webReady -> {
            busySettings(false);
            Branding.refresh();
            closeSettings();
            lblInfo.setText(webReady ? "Pengaturan tersimpan. Database dan server Web terhubung."
                    : "Pengaturan tersimpan dan database terhubung. Server Web di " + webUrl + " belum menjawab, jadi transaksi akan menunggu di komputer ini.");
            lblInfo.setTextFill(Color.web(webReady ? "#047857" : "#92400e"));
            Ui.show(lblInfo, true);
            Ui.show(lblError, false);
        }, e -> {
            busySettings(false);
            settingsError(e.getMessage());
        });
    }

    private void settingsError(String message) {
        lblSettingsError.setText(message);
        Ui.show(lblSettingsError, true);
    }

    private void busySettings(boolean on) {
        paneSettings.setDisable(on);
        btnSaveSettings.setText(on ? "Mengetes..." : "Tes dan simpan");
    }

    // ================= LOGIN =================

    @FXML
    private void handleLogin(ActionEvent event) {
        String username = txtUsername.getText();
        String password = txtPassword.getText();
        if (username.isEmpty() || password.isEmpty()) {
            showError("Username dan Password harus diisi!");
            return;
        }

        Ui.show(lblError, false);
        Ui.show(lblInfo, false);
        busy(true);
        // Di latar belakang: database yang tidak terjangkau butuh beberapa detik untuk ketahuan
        ApiClient.run(() -> {
            try {
                return Login.login(username, password);
            } catch (Login.Refused e) {
                throw new ApiException(ApiException.Kind.REJECTED, 401, e.getMessage());
            }
        }, result -> {
            busy(false);
            open(result, password);
        }, e -> {
            busy(false);
            showError(e.getMessage());
            txtPassword.requestFocus();
        });
    }

    private void open(Login.Result result, String password) {
        Session.start(result.user(), result.permissions(), result.offline());
        Sync.start(result.user().getUserId(), result.user().getUsername(), password); // transaksi stok lewat server Web, bisa offline
        try {
            Parent root = FXMLLoader.load(getClass().getResource("/fxml/MainDashboard.fxml"));
            Stage stage = (Stage) btnLogin.getScene().getWindow();
            stage.setOnCloseRequest(e -> { if (!Navigator.confirmLeave()) e.consume(); });
            // Ukuran jendela dipertahankan; tanpa ini tersisa pita kosong di bawah
            stage.setScene(new Scene(root, btnLogin.getScene().getWidth(), btnLogin.getScene().getHeight()));
            stage.setResizable(true); // jendela login setelah logout tidak bisa diubah ukurannya
            stage.setTitle(Branding.get().appName());
        } catch (IOException e) {
            e.printStackTrace();
            Sync.stop();
            Session.clear();
            showError("Halaman utama gagal dimuat.");
        }
    }

    private void busy(boolean on) {
        txtUsername.setDisable(on);
        btnSettings.setDisable(on);
        txtPassword.setDisable(on);
        btnLogin.setDisable(on);
        btnLogin.setText(on ? "Memeriksa..." : "Masuk");
    }

    private void showError(String message) {
        lblError.setText(message);
        Ui.show(lblError, true);
    }
}

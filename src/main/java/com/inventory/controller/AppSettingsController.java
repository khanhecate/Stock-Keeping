package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.api.ApiException;
import com.inventory.offline.Branding;
import com.inventory.util.Navigator;
import com.inventory.util.Ui;
import com.inventory.view.Banner;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import javafx.fxml.FXML;
import javafx.scene.Node;
import javafx.scene.control.Button;
import javafx.scene.control.CheckBox;
import javafx.scene.control.RadioButton;
import javafx.scene.control.ScrollPane;
import javafx.scene.control.TextInputControl;
import javafx.stage.FileChooser;
import javax.imageio.ImageIO;

/** Identitas PT, logo, dan isi dokumen. Disimpan di server Web, jadi Web dan Surat Jalan ikut berubah. */
public class AppSettingsController {

    private static final int LOGO_SIDE = 512;

    @FXML private Banner banner;
    @FXML private ScrollPane scroll;
    @FXML private Node content;
    @FXML private TextInputControl txtName, txtBrand, txtTagline, txtAppName, txtPhone, txtWebsite, txtAddress,
            txtSignerRole, txtSignerName, txtDeliveryNote, txtLowStock,
            txtNumberDelivery, txtNumberInbound, txtNumberOpname;
    @FXML private CheckBox chkLetterheadLogo;
    @FXML private RadioButton radDark, radLight;
    @FXML private Button btnChooseLogo, btnResetLogo, btnSave;

    /** Isian menurut nama pengaturannya di server. */
    private final Map<String, TextInputControl> fields = new LinkedHashMap<>();
    /** Isi terakhir yang tersimpan; null = belum dimuat. */
    private Map<String, Object> saved;

    @FXML
    public void initialize() {
        fields.put("name", txtName);
        fields.put("brand", txtBrand);
        fields.put("tagline", txtTagline);
        fields.put("appName", txtAppName);
        fields.put("phone", txtPhone);
        fields.put("website", txtWebsite);
        fields.put("address", txtAddress);
        fields.put("signerRole", txtSignerRole);
        fields.put("signerName", txtSignerName);
        fields.put("deliveryNote", txtDeliveryNote);
        fields.put("lowStock", txtLowStock);
        fields.put("numberDelivery", txtNumberDelivery);
        fields.put("numberInbound", txtNumberInbound);
        fields.put("numberOpname", txtNumberOpname);
        Navigator.setLeaveGuard(() -> saved == null || saved.equals(values())
                || Ui.confirmRisky("Perubahan belum disimpan", "Kalau halaman ini ditinggalkan, perubahannya hilang.", "Tinggalkan"));
        load();
    }

    private void load() {
        content.setDisable(true);
        ApiClient.run(() -> {
            ApiClient.ping(); // server tanpa database hanya memberi nilai bawaan
            return ApiClient.get("/settings").path("data");
        }, data -> {
            fields.forEach((key, field) -> field.setText(data.path(key).asText()));
            chkLetterheadLogo.setSelected(data.path("letterheadLogo").asBoolean());
            showLogoState(data);
            saved = values();
            content.setDisable(false);
            banner.hide();
        }, e -> banner.error(e.getMessage() + " Pengaturan hanya bisa diubah saat terhubung.", "Coba Lagi", this::load));
    }

    private void showLogoState(JsonNode data) {
        boolean light = data.path("logoBackground").asText().equals("light");
        radLight.setSelected(light);
        radDark.setSelected(!light);
        btnResetLogo.setDisable(!data.path("customLogo").asBoolean());
    }

    private Map<String, Object> values() {
        Map<String, Object> v = new LinkedHashMap<>();
        fields.forEach((key, field) -> v.put(key, field.getText() == null ? "" : field.getText().trim()));
        v.put("letterheadLogo", chkLetterheadLogo.isSelected());
        return v;
    }

    @FXML
    private void handleSave() {
        Map<String, Object> next = values();
        send(() -> ApiClient.put("/settings", next), "Pengaturan tersimpan. Web dan dokumen baru ikut berubah.", () -> saved = next);
    }

    // ================= LOGO (langsung tersimpan) =================

    @FXML
    private void handleChooseLogo() {
        FileChooser chooser = new FileChooser();
        chooser.setTitle("Pilih logo");
        chooser.getExtensionFilters().add(new FileChooser.ExtensionFilter("Gambar PNG atau JPG", "*.png", "*.jpg", "*.jpeg", "*.PNG", "*.JPG", "*.JPEG"));
        File file = chooser.showOpenDialog(content.getScene().getWindow());
        if (file != null) uploadLogo(file);
    }

    void uploadLogo(File file) {
        send(() -> ApiClient.put("/settings/logo", square(file)), "Logo berhasil diganti.", null);
    }

    @FXML
    private void handleResetLogo() {
        if (!Ui.confirmRisky("Pakai logo bawaan?", "Logo yang diunggah akan dihapus dari server.", "Pakai logo bawaan")) return;
        send(() -> ApiClient.delete("/settings/logo"), "Logo kembali ke bawaan.", null);
    }

    @FXML
    private void handleBackground() {
        String value = radLight.isSelected() ? "light" : "dark";
        send(() -> ApiClient.put("/settings", Map.of("logoBackground", value)), "Latar logo berhasil diganti.", null);
    }

    /** Kecilkan ke kotak 512 px berlatar transparan, sama seperti di Web. */
    private static byte[] square(File file) throws ApiException {
        try {
            BufferedImage in = ImageIO.read(file);
            if (in == null) throw new ApiException(ApiException.Kind.REJECTED, 0, "File ini bukan gambar PNG atau JPG.");
            double scale = Math.min((double) LOGO_SIDE / in.getWidth(), (double) LOGO_SIDE / in.getHeight());
            // Diperkecil bertahap supaya tepinya tetap halus
            while (scale < 0.5) {
                in = draw(in, Math.max(1, in.getWidth() / 2), Math.max(1, in.getHeight() / 2), false);
                scale = Math.min((double) LOGO_SIDE / in.getWidth(), (double) LOGO_SIDE / in.getHeight());
            }
            BufferedImage out = draw(in, Math.max(1, (int) Math.round(in.getWidth() * scale)), Math.max(1, (int) Math.round(in.getHeight() * scale)), true);
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            ImageIO.write(out, "png", png);
            return png.toByteArray();
        } catch (IOException e) {
            throw new ApiException(ApiException.Kind.REJECTED, 0, "Gambar tidak bisa dibaca: " + e.getMessage());
        }
    }

    private static BufferedImage draw(BufferedImage in, int width, int height, boolean boxed) {
        int w = boxed ? LOGO_SIDE : width, h = boxed ? LOGO_SIDE : height;
        BufferedImage out = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.drawImage(in, (w - width) / 2, (h - height) / 2, width, height, null);
        g.dispose();
        return out;
    }

    // ================= KIRIM =================

    private interface Request { JsonNode call() throws ApiException; }

    private void send(Request request, String success, Runnable onSaved) {
        content.setDisable(true);
        ApiClient.run(() -> {
            ApiClient.ping(); // server tanpa database tidak benar-benar menyimpan
            request.call();
            return ApiClient.get("/settings").path("data");
        }, data -> {
            content.setDisable(false);
            showLogoState(data);
            if (onSaved != null) onSaved.run();
            Branding.refresh();
            finish(() -> banner.success(success));
        }, e -> {
            content.setDisable(false);
            // Pilihan latar kembali ke yang tersimpan
            radLight.setSelected(Branding.get().lightTile());
            radDark.setSelected(!Branding.get().lightTile());
            finish(() -> banner.error(e.getMessage()));
        });
    }

    private void finish(Runnable message) {
        message.run();
        scroll.setVvalue(0);
    }
}

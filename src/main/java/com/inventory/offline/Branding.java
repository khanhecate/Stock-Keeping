package com.inventory.offline;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.inventory.api.ApiClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.sql.SQLException;
import java.util.Base64;
import javafx.beans.property.ReadOnlyObjectProperty;
import javafx.beans.property.ReadOnlyObjectWrapper;
import javafx.scene.image.Image;

/**
 * Nama aplikasi dan logo PT. Sumbernya Pengaturan Aplikasi di server Web, supaya Web, Desktop, dan Surat Jalan selalu sama.
 * Yang terakhir diambil disimpan di komputer ini, jadi tetap tampil saat offline.
 */
public final class Branding {

    public record Info(String appName, String brand, boolean lightTile, Image logo,
                       boolean autoDelivery, boolean autoReceipt) { }

    private static final String SETTINGS = "/settings", LOGO = "/settings/logo";
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Image DEFAULT_LOGO = new Image(Branding.class.getResource("/img/logo.png").toExternalForm());
    private static final ReadOnlyObjectWrapper<Info> INFO = new ReadOnlyObjectWrapper<>(stored());

    private Branding() { }

    public static ReadOnlyObjectProperty<Info> infoProperty() { return INFO.getReadOnlyProperty(); }

    public static Info get() { return INFO.get(); }

    /** Baca ulang yang tersimpan, lalu ambil yang terbaru dari server. Tidak butuh login; bila gagal, yang lama tetap dipakai. */
    public static void refresh() {
        INFO.set(stored());
        ApiClient.run(() -> {
            fetch();
            return stored();
        }, INFO::set, e -> { });
    }

    private static synchronized void fetch() {
        try {
            // Server tanpa database hanya punya nilai bawaan
            if (!JSON.readTree(ApiClient.openGet("/auth/profile")).path("isDbConnected").asBoolean()) return;
            JsonNode settings = JSON.readTree(ApiClient.openGet(SETTINGS)).path("data");
            if (!settings.hasNonNull("appName")) return;
            long version = settings.path("logoVersion").asLong();
            LocalStore.Cached old = LocalStore.cached(LOGO);
            if (old == null || old.data().path("version").asLong(-1) != version) {
                ObjectNode logo = JSON.createObjectNode().put("version", version)
                        .put("image", Base64.getEncoder().encodeToString(ApiClient.openGet(LOGO)));
                LocalStore.saveCache(LOGO, logo);
            }
            LocalStore.saveCache(SETTINGS, settings);
        } catch (IOException | SQLException e) {
            System.err.println("Logo dan nama aplikasi belum bisa diperbarui: " + e.getMessage());
        }
    }

    private static Info stored() {
        JsonNode settings = JSON.createObjectNode();
        Image logo = DEFAULT_LOGO;
        try {
            LocalStore.Cached s = LocalStore.cached(SETTINGS), l = LocalStore.cached(LOGO);
            if (s != null) settings = s.data();
            if (l != null) {
                Image saved = new Image(new ByteArrayInputStream(Base64.getDecoder().decode(l.data().path("image").asText())));
                if (!saved.isError()) logo = saved;
            }
        } catch (SQLException | IllegalArgumentException e) {
            System.err.println("Logo tersimpan tidak bisa dibaca: " + e.getMessage());
        }
        return new Info(settings.path("appName").asText("StockKeeping"), settings.path("brand").asText("Nusatama Baja"),
                settings.path("logoBackground").asText().equals("light"), logo,
                !settings.path("numberDelivery").asText().isEmpty(), !settings.path("numberInbound").asText().isEmpty());
    }
}

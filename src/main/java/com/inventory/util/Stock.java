package com.inventory.util;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/** Membaca rincian stok per lokasi dari data barang: stocks = [{location_id, name, quantity}]. */
public final class Stock {

    private Stock() { }

    /** Stok di satu lokasi. Data lama yang belum punya rincian memakai totalnya. */
    public static int at(JsonNode asset, Integer locationId) {
        if (locationId == null || !asset.has("stocks")) return asset.path("quantity").asInt();
        for (JsonNode s : asset.path("stocks")) if (s.path("location_id").asInt() == locationId) return s.path("quantity").asInt();
        return 0;
    }

    /** "50 di Gudang Material dan 3 di Kantor (HO)", tanpa lokasi yang dikecualikan. */
    public static String elsewhere(JsonNode asset, Integer exceptId) {
        List<String> parts = new ArrayList<>();
        for (JsonNode s : asset.path("stocks")) {
            if (exceptId != null && s.path("location_id").asInt() == exceptId || s.path("quantity").asInt() <= 0) continue;
            parts.add(s.path("quantity").asInt() + " di " + s.path("name").asText());
        }
        return String.join(" dan ", parts);
    }

    /** Untuk tabel: satu lokasi cukup namanya, lebih dari satu disertai jumlahnya. */
    public static String summary(JsonNode asset) {
        JsonNode stocks = asset.path("stocks");
        if (stocks.size() == 1) return stocks.get(0).path("name").asText();
        List<String> parts = new ArrayList<>();
        for (JsonNode s : stocks) parts.add(s.path("name").asText() + ": " + s.path("quantity").asInt());
        return parts.isEmpty() ? "-" : String.join("\n", parts);
    }

    /** Lokasi yang menyimpan jenis barang terbanyak, dipakai sebagai pilihan awal. */
    public static Integer busiest(JsonNode assets, JsonNode locations) {
        Integer best = null;
        int most = -1;
        for (JsonNode l : locations) {
            int id = l.path("location_id").asInt(), count = 0;
            for (JsonNode a : assets) if (a.has("stocks") && at(a, id) > 0) count++;
            if (count > most) {
                most = count;
                best = id;
            }
        }
        return best;
    }
}

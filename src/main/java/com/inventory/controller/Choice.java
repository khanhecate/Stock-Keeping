package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/** Satu pilihan di dropdown. id null = pilihan "tidak ada" atau bawaan. */
record Choice(Integer id, String name, String address) {

    static List<Choice> list(JsonNode rows, String idKey, String noneLabel) {
        List<Choice> out = new ArrayList<>();
        if (noneLabel != null) out.add(new Choice(null, noneLabel, null));
        for (JsonNode r : rows) out.add(new Choice(r.path(idKey).asInt(), r.path("name").asText(), r.path("address").isTextual() ? r.path("address").asText() : null));
        return out;
    }

    /** Pilih menurut id; kosong bila tidak ada. */
    static void select(javafx.scene.control.ComboBox<Choice> box, Integer id) {
        box.setValue(box.getItems().stream().filter(c -> java.util.Objects.equals(c.id(), id)).findFirst().orElse(null));
    }

    @Override public String toString() { return name; }
}

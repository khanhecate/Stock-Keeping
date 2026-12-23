package com.inventory.offline;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;

/**
 * Satu transaksi di komputer ini yang belum selesai urusannya dengan server.
 * state: sending (sedang dikirim langsung), pending (menunggu), problem (ditolak server), review, rejected (keputusan admin).
 * attempted: pernah terkirim tanpa jawaban yang jelas, jadi mungkin sudah tercatat.
 * display: baris-baris berbentuk sama dengan riwayat dari server, untuk ditampilkan.
 */
public record QueueItem(String code, int userId, String username, String type, JsonNode payload, JsonNode display,
                        Instant recordedAt, String state, boolean attempted, String message) {

    /** Masih akan dikirim, jadi stoknya sudah ikut dihitung di komputer ini. */
    public boolean waiting() { return state.equals("pending") || state.equals("sending"); }
}

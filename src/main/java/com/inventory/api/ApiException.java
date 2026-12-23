package com.inventory.api;

/** Kegagalan memanggil server Web. Pesannya siap ditampilkan ke pengguna. */
public class ApiException extends Exception {

    public enum Kind {
        /** Permintaan tidak pernah sampai ke server. */
        UNREACHABLE,
        /** Permintaan terkirim tapi jawabannya tidak diterima: bisa jadi sudah diproses. */
        UNKNOWN,
        /** Server menjawab dan menolak: pasti tidak diproses. */
        REJECTED
    }

    private final Kind kind;
    private final int status;

    public ApiException(Kind kind, int status, String message) {
        super(message);
        this.kind = kind;
        this.status = status;
    }

    /** Server Web menyala tanpa database (mode demo): tidak pulih sendiri, harus dijalankan ulang. */
    public static class RestartServer extends ApiException {
        public RestartServer() {
            super(Kind.UNREACHABLE, 503, "Server Web menyala tapi belum terhubung ke database. Nyalakan MariaDB, lalu jalankan ulang server Web.");
        }
    }

    public Kind getKind() { return kind; }
    public int getStatus() { return status; }
}

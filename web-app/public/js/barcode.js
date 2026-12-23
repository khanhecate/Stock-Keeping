/**
 * Barcode Code 128 (set B), dibaca scanner umum. Dipakai halaman web (SVG) dan server (label PDF).
 * Tiap angka pola = lebar garis/spasi bergantian, dimulai dari garis.
 */
const CODE128_PATTERNS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 '
    + '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
    + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
    + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
    + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 '
    + '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
    + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 '
    + '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
    + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 '
    + '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
    + '114131 311141 411131 211412 211214 211232 2331112').split(' ');

const QUIET_ZONE = 10; // spasi kosong wajib di kiri dan kanan

/** Hasil: { width, bars: [{ x, w }] } dalam satuan modul, atau null bila kode kosong / di luar ASCII. */
function encodeCode128(text) {
    const code = String(text ?? '');
    if (!/^[\x20-\x7e]{1,60}$/.test(code)) return null;

    const START_B = 104, STOP = 106;
    const values = [...code].map(ch => ch.charCodeAt(0) - 32);
    const checksum = values.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103;

    const bars = [];
    let x = QUIET_ZONE;
    for (const symbol of [START_B, ...values, checksum, STOP]) {
        [...CODE128_PATTERNS[symbol]].forEach((digit, i) => {
            const w = Number(digit);
            if (i % 2 === 0) bars.push({ x, w });
            x += w;
        });
    }
    return { width: x + QUIET_ZONE, bars };
}

/** Lembar dan label pada ukuran awal (poin, A4). Dipakai PDF dan pratinjaunya supaya selalu sama. */
const LABEL_SHEET = {
    width: 595.28, height: 841.89, margin: 28, maxLabels: 2400, maxPages: 100,
    label: { width: 179.76, height: 98.236, pad: 8 },
    code: { y: 7, size: 11 },
    bars: { y: 23, height: 37.5 },
    name: { y: 66, size: 7.5 },
    company: { y: 77, size: 6 }
};

/** Tinggi garis barcode dalam px (96 px = 1 inci). Hanya ini yang diatur pengguna. */
const LABEL_SIZE = { min: 30, max: 150, initial: 50 };
const POINTS_PER_PX = 0.75;

/** Tata letak untuk satu tinggi barcode: seluruh label diperbesar dengan skala yang sama, jadi perbandingannya tetap. */
function labelLayout(size) {
    const S = LABEL_SHEET;
    const scale = size * POINTS_PER_PX / S.bars.height;
    const w = S.label.width * scale, h = S.label.height * scale;
    const cols = Math.floor((S.width - S.margin * 2) / w + 1e-6);
    const rows = Math.floor((S.height - S.margin * 2) / h + 1e-6);
    return {
        scale, cols, rows, perPage: cols * rows,
        barcodeWidth: (S.label.width - S.label.pad * 2) * scale / POINTS_PER_PX, // px, termasuk spasi kosong di kiri dan kanan
        /** Pojok kiri atas label ke-n pada halamannya. */
        position: slot => ({ x: (S.width - cols * w) / 2 + (slot % cols) * w, y: S.margin + Math.floor(slot / cols) * h })
    };
}

if (typeof module !== 'undefined') module.exports = { encodeCode128, CODE128_PATTERNS, LABEL_SHEET, LABEL_SIZE, labelLayout };

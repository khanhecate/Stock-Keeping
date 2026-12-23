/**
 * Template nomor surat, misalnya SR(TAHUN)(BULAN)(TANGGAL)(NOMOR URUT) menjadi SR20261223001.
 * Dipakai server untuk membuat nomor dan halaman Pengaturan untuk contoh langsung.
 */
const NUMBERING = (() => {
    const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
    const DATE_CODES = {
        'TAHUN': date => date.slice(0, 4),
        'BULAN': date => date.slice(5, 7),
        'BULAN ROMAWI': date => ROMAN[Number(date.slice(5, 7)) - 1],
        'TANGGAL': date => date.slice(8, 10)
    };
    const SEQUENCE = /^NOMOR URUT(?: ([1-9]))?$/; // angka = jumlah digit, bawaan 3
    const MAX_LENGTH = 60;
    const codeOf = raw => raw.trim().replace(/\s+/g, ' ').toUpperCase();

    /** Pesan kesalahan template, atau null bila benar. Kosong berarti nomor otomatis dimatikan. */
    function check(template) {
        if (!template) return null;
        if (template.length > MAX_LENGTH) return `maksimal ${MAX_LENGTH} karakter`;
        const codes = [...template.matchAll(/\(([^()]*)\)/g)].map(m => codeOf(m[1]));
        const unknown = codes.find(c => !DATE_CODES[c] && !SEQUENCE.test(c));
        if (unknown !== undefined) return `kode (${unknown}) tidak dikenal`;
        const literal = template.replace(/\([^()]*\)/g, '');
        if (/[()]/.test(literal)) return 'ada tanda kurung yang tidak berpasangan';
        if (!/^[A-Za-z0-9 ./_-]*$/.test(literal)) return 'hanya boleh huruf, angka, spasi, dan tanda . / _ -';
        if (codes.filter(c => SEQUENCE.test(c)).length !== 1) return 'harus berisi satu (NOMOR URUT)';
        return null;
    }

    /** @param date YYYY-MM-DD  @param sequence nomor urut; null = '#', untuk mengenali deret yang sama */
    function render(template, date, sequence) {
        return template.replace(/\(([^()]*)\)/g, (_, raw) => {
            const code = codeOf(raw);
            if (DATE_CODES[code]) return DATE_CODES[code](date);
            return sequence === null ? '#' : String(sequence).padStart(Number(SEQUENCE.exec(code)[1] || 3), '0');
        });
    }

    return { check, render, MAX_LENGTH };
})();

if (typeof module !== 'undefined') module.exports = NUMBERING;

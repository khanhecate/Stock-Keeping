const zlib = require('zlib');

const MAX_SIDE = 2000;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Periksa isi file (bukan sekadar Content-Type). PNG rusak harus ditolak di sini,
 * karena pdfkit bisa menjatuhkan server saat mendekodenya.
 * Mengembalikan tipe MIME, atau melempar Error dengan pesan untuk pengguna.
 */
function inspectImage(buf) {
    const tooBig = (w, h) => !w || !h || w > MAX_SIDE || h > MAX_SIDE;
    const sizeMessage = `Ukuran gambar maksimal ${MAX_SIDE} x ${MAX_SIDE} piksel.`;

    if (buf.length > 33 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        if (tooBig(width, height)) throw new Error(sizeMessage);
        if (buf[28] !== 0) throw new Error('PNG interlaced tidak didukung. Simpan ulang sebagai PNG biasa.');

        const idat = [];
        let complete = false;
        for (let pos = 8; pos + 12 <= buf.length;) {
            const length = buf.readUInt32BE(pos);
            const type = buf.toString('ascii', pos + 4, pos + 8);
            if (pos + 12 + length > buf.length) break;
            if (type === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + length));
            if (type === 'IEND') { complete = true; break; }
            pos += 12 + length;
        }
        try {
            if (!complete || idat.length === 0) throw new Error('incomplete');
            const pixels = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (width * 8 + 1) * height });
            if (pixels.length < height * 2) throw new Error('short');
        } catch {
            throw new Error('File PNG rusak atau tidak lengkap.');
        }
        return 'image/png';
    }

    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9) {
        for (let pos = 2; pos + 9 < buf.length;) {
            if (buf[pos] !== 0xff) break;
            const marker = buf[pos + 1];
            if (marker >= 0xc0 && marker <= 0xc3) {
                if (tooBig(buf.readUInt16BE(pos + 7), buf.readUInt16BE(pos + 5))) throw new Error(sizeMessage);
                return 'image/jpeg';
            }
            pos += 2 + buf.readUInt16BE(pos + 2);
        }
        throw new Error('File JPG tidak bisa dibaca.');
    }

    throw new Error('File harus berupa gambar PNG atau JPG.');
}

module.exports = { inspectImage };

/**
 * A small ZIP writer for text bundles such as the paper kit. Files are
 * stored without compression, which every unzip tool and Overleaf accept,
 * and names are marked as UTF-8.
 */

export type ZipEntry = { path: string; content: string | Uint8Array };

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n += 1) {
		let c = n;
		for (let bit = 0; bit < 8; bit += 1)
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

export function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes)
		crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date fields, in local time like other zip tools. */
function dosTimestamp(date: Date) {
	const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
	return {
		time:
			(date.getHours() << 11) |
			(date.getMinutes() << 5) |
			Math.floor(date.getSeconds() / 2),
		date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

const UTF8_NAMES = 0x0800;

export function createZip(
	entries: ZipEntry[],
	modified: Date = new Date(),
): Uint8Array<ArrayBuffer> {
	const encoder = new TextEncoder();
	const stamp = dosTimestamp(modified);
	const parts: Uint8Array[] = [];
	const directory: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = encoder.encode(entry.path);
		const data =
			typeof entry.content === "string"
				? encoder.encode(entry.content)
				: entry.content;
		const crc = crc32(data);

		const local = new Uint8Array(30 + name.length);
		const head = new DataView(local.buffer);
		head.setUint32(0, 0x04034b50, true);
		head.setUint16(4, 20, true);
		head.setUint16(6, UTF8_NAMES, true);
		head.setUint16(8, 0, true);
		head.setUint16(10, stamp.time, true);
		head.setUint16(12, stamp.date, true);
		head.setUint32(14, crc, true);
		head.setUint32(18, data.length, true);
		head.setUint32(22, data.length, true);
		head.setUint16(26, name.length, true);
		local.set(name, 30);

		const central = new Uint8Array(46 + name.length);
		const record = new DataView(central.buffer);
		record.setUint32(0, 0x02014b50, true);
		record.setUint16(4, 20, true);
		record.setUint16(6, 20, true);
		record.setUint16(8, UTF8_NAMES, true);
		record.setUint16(10, 0, true);
		record.setUint16(12, stamp.time, true);
		record.setUint16(14, stamp.date, true);
		record.setUint32(16, crc, true);
		record.setUint32(20, data.length, true);
		record.setUint32(24, data.length, true);
		record.setUint16(28, name.length, true);
		record.setUint32(42, offset, true);
		central.set(name, 46);

		parts.push(local, data);
		directory.push(central);
		offset += local.length + data.length;
	}
	const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
	const end = new Uint8Array(22);
	const tail = new DataView(end.buffer);
	tail.setUint32(0, 0x06054b50, true);
	tail.setUint16(8, entries.length, true);
	tail.setUint16(10, entries.length, true);
	tail.setUint32(12, directorySize, true);
	tail.setUint32(16, offset, true);

	const zip = new Uint8Array(offset + directorySize + end.length);
	let at = 0;
	for (const part of [...parts, ...directory, end]) {
		zip.set(part, at);
		at += part.length;
	}
	return zip;
}

/** Base64 for a data: URL, in chunks so large files don't overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let index = 0; index < bytes.length; index += 0x8000)
		binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
	return btoa(binary);
}

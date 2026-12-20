/**
 * Paper PDFs are kept in this browser's IndexedDB, keyed by paper ID. They are
 * too large for localStorage and are not part of the JSON workspace export.
 */

const DB_NAME = "regap-pdfs";
const STORE = "pdfs";

export type StoredPdf = {
	paperId: string;
	name: string;
	size: number;
	data: Blob;
	/** Printed page number of PDF page 1, when the PDF has no page labels. */
	firstPrintedPage?: number;
	/** When the file or its page numbering last changed in this browser. */
	savedAt: string;
	/** SHA-256 of the file, cached for team sync. */
	sha256?: string;
};

export const MAX_PDF_BYTES = 60_000_000;

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === "undefined") {
			reject(new Error("This browser cannot store PDFs."));
			return;
		}
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(STORE, { keyPath: "paperId" });
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () =>
			reject(request.error ?? new Error("Could not open PDF storage."));
	});
}

async function run<T>(
	mode: IDBTransactionMode,
	action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const transaction = db.transaction(STORE, mode);
			const request = action(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(request.result);
			transaction.onerror = () =>
				reject(transaction.error ?? new Error("PDF storage failed."));
			transaction.onabort = () =>
				reject(
					transaction.error ??
						new Error("PDF storage is full. Remove another PDF and try again."),
				);
		});
	} finally {
		db.close();
	}
}

export async function savePdf(record: StoredPdf) {
	await run("readwrite", (store) => store.put(record));
}

export async function loadPdf(paperId: string) {
	return (await run("readonly", (store) => store.get(paperId))) as
		| StoredPdf
		| undefined;
}

export async function deletePdf(paperId: string) {
	await run("readwrite", (store) => store.delete(paperId));
}

export async function listPdfs() {
	return (await run("readonly", (store) => store.getAll())) as StoredPdf[];
}

export async function listPdfPaperIds() {
	return (await run("readonly", (store) => store.getAllKeys())).map(String);
}

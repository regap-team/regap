/**
 * Small experiment images (CIFAR-10 is 32×32) are often stored nearest-neighbour
 * upscaled and then JPEG-compressed. Scaled up again in the browser, the JPEG
 * ringing inside each enlarged pixel turns them to mush. These helpers find
 * that block structure and average each block back to one clean pixel, so the
 * image can be drawn at its native resolution with crisp pixel edges.
 */

const MIN_NATIVE_SIDE = 8;
const MAX_FACTOR = 8;
/**
 * Inside-block change must be this much smaller than change across blocks.
 * JPEG chroma subsampling bleeds across block edges, so real 3× CIFAR upscales
 * measure 0.2–0.5; images without block structure measure close to 1.
 */
const MAX_INSIDE_RATIO = 0.6;
/** Mean channel change across block edges, 0–255, below which the image is flat. */
const MIN_EDGE_CHANGE = 2;

function channelDiff(data: ArrayLike<number>, a: number, b: number) {
	let sum = 0;
	for (let c = 0; c < 3; c++)
		sum += Math.abs((data[a + c] ?? 0) - (data[b + c] ?? 0));
	return sum / 3;
}

/**
 * The integer factor an RGBA image was nearest-neighbour upscaled by, or 1 when
 * it shows no such block structure.
 */
export function detectBlockFactor(
	data: ArrayLike<number>,
	width: number,
	height: number,
): number {
	let best = 1;
	let bestRatio = MAX_INSIDE_RATIO;
	for (let factor = 2; factor <= MAX_FACTOR; factor++) {
		if (width % factor || height % factor) continue;
		if (width / factor < MIN_NATIVE_SIDE || height / factor < MIN_NATIVE_SIDE)
			continue;
		let edge = 0;
		let edgeCount = 0;
		let inside = 0;
		let insideCount = 0;
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const here = (y * width + x) * 4;
				if (x + 1 < width) {
					const diff = channelDiff(data, here, here + 4);
					if (x % factor === factor - 1) {
						edge += diff;
						edgeCount++;
					} else {
						inside += diff;
						insideCount++;
					}
				}
				if (y + 1 < height) {
					const diff = channelDiff(data, here, here + width * 4);
					if (y % factor === factor - 1) {
						edge += diff;
						edgeCount++;
					} else {
						inside += diff;
						insideCount++;
					}
				}
			}
		}
		const edgeMean = edge / Math.max(1, edgeCount);
		const insideMean = inside / Math.max(1, insideCount);
		if (edgeMean < MIN_EDGE_CHANGE) continue;
		// Multiples of the true factor also score well, but less well, because
		// some true block edges then count as "inside": keep the best ratio.
		const ratio = insideMean / edgeMean;
		if (ratio < bestRatio) {
			best = factor;
			bestRatio = ratio;
		}
	}
	return best;
}

/** Average each factor×factor block of an RGBA image into one pixel. */
export function averageBlocks(
	data: ArrayLike<number>,
	width: number,
	height: number,
	factor: number,
): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
	const outWidth = Math.floor(width / factor);
	const outHeight = Math.floor(height / factor);
	const out = new Uint8ClampedArray(outWidth * outHeight * 4);
	const area = factor * factor;
	for (let by = 0; by < outHeight; by++) {
		for (let bx = 0; bx < outWidth; bx++) {
			const o = (by * outWidth + bx) * 4;
			for (let c = 0; c < 4; c++) {
				let sum = 0;
				for (let dy = 0; dy < factor; dy++)
					for (let dx = 0; dx < factor; dx++)
						sum +=
							data[((by * factor + dy) * width + bx * factor + dx) * 4 + c] ??
							0;
				out[o + c] = Math.round(sum / area);
			}
		}
	}
	return { data: out, width: outWidth, height: outHeight };
}

const cache = new Map<string, Promise<string>>();

/**
 * A PNG data URL of the image at its native resolution when it is a blocky
 * upscale, otherwise the source unchanged. Browser only.
 */
export function crispImageUrl(src: string): Promise<string> {
	const cached = cache.get(src);
	if (cached) return cached;
	const pending = (async () => {
		try {
			const image = new Image();
			image.src = src;
			await image.decode();
			const { naturalWidth: width, naturalHeight: height } = image;
			if (width > 1024 || height > 1024) return src;
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext("2d", { willReadFrequently: true });
			if (!context) return src;
			context.drawImage(image, 0, 0);
			const pixels = context.getImageData(0, 0, width, height);
			const factor = detectBlockFactor(pixels.data, width, height);
			if (factor === 1) return src;
			const native = averageBlocks(pixels.data, width, height, factor);
			canvas.width = native.width;
			canvas.height = native.height;
			context.putImageData(
				new ImageData(native.data, native.width, native.height),
				0,
				0,
			);
			return canvas.toDataURL("image/png");
		} catch {
			return src;
		}
	})();
	cache.set(src, pending);
	if (cache.size > 300) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
	return pending;
}

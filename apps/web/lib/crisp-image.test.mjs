import assert from "node:assert/strict";
import test from "node:test";

import { averageBlocks, detectBlockFactor } from "./crisp-image.ts";

/** A side×side RGBA image of random colours, each pixel repeated factor× per axis. */
function blocky(side, factor, jitter = 0) {
	let seed = 7;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const native = Array.from({ length: side * side }, () => [
		Math.floor(random() * 256),
		Math.floor(random() * 256),
		Math.floor(random() * 256),
	]);
	const width = side * factor;
	const data = new Uint8ClampedArray(width * width * 4);
	for (let y = 0; y < width; y++)
		for (let x = 0; x < width; x++) {
			const colour =
				native[Math.floor(y / factor) * side + Math.floor(x / factor)];
			const i = (y * width + x) * 4;
			for (let c = 0; c < 3; c++)
				data[i + c] = colour[c] + (random() - 0.5) * 2 * jitter;
			data[i + 3] = 255;
		}
	return { data, width, native };
}

test("finds the nearest-neighbour upscale factor of a blocky image", () => {
	for (const factor of [2, 3, 4, 8]) {
		const { data, width } = blocky(32, factor, 6);
		assert.equal(detectBlockFactor(data, width, width), factor);
	}
});

test("leaves images without block structure alone", () => {
	const { data, width } = blocky(96, 1);
	assert.equal(detectBlockFactor(data, width, width), 1);
	const flat = new Uint8ClampedArray(64 * 64 * 4).fill(128);
	assert.equal(detectBlockFactor(flat, 64, 64), 1);
});

test("averages blocks back to the native pixels", () => {
	const { data, width, native } = blocky(32, 3);
	const out = averageBlocks(data, width, width, 3);
	assert.equal(out.width, 32);
	assert.equal(out.height, 32);
	assert.deepEqual([...out.data.slice(0, 3)], native[0]);
	assert.deepEqual([...out.data.slice(-4, -1)], native.at(-1));
});

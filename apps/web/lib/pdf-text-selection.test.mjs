import assert from "node:assert/strict";
import test from "node:test";

import { nearestBox } from "./pdf-text-selection.ts";

const box = (name, left, top, width, height = 12) => ({
	span: name,
	rect: { left, right: left + width, top, bottom: top + height },
});

// Two lines of words with gaps between them, like a pdf.js text layer.
const line1 = [
	box("The", 100, 100, 30),
	box("quick", 140, 100, 40),
	box("fox.", 190, 100, 30),
];
const line2 = [box("Jumps", 100, 118, 45), box("over", 155, 118, 35)];
const boxes = [...line1, ...line2];

test("a point in a word gap or the margin picks a word on the same line", () => {
	assert.equal(nearestBox(boxes, 135, 106).span, "quick"); // gap: 5px to quick, 5px to The → later wins
	assert.equal(nearestBox(boxes, 133, 106).span, "The");
	assert.equal(nearestBox(boxes, 90, 106).span, "The"); // left margin
	assert.equal(nearestBox(boxes, 260, 106).span, "fox."); // far past the line end
	assert.equal(nearestBox(boxes, 260, 124).span, "over");
});

test("the line under the pointer beats a closer word on another line", () => {
	// x is inside "fox." (line 1) but y is on line 2: line 2's last word wins.
	assert.equal(nearestBox(boxes, 200, 124).span, "over");
	// Between lines, the nearer line wins.
	assert.equal(nearestBox(boxes, 150, 113).span, "quick");
	assert.equal(nearestBox(boxes, 120, 116.5).span, "Jumps");
});

test("overlapping boxes resolve to the later span, as the browser paints it on top", () => {
	const italic = [box("mn", 800, 100, 26), box(".", 824, 100, 4)];
	assert.equal(nearestBox(italic, 825, 106).span, ".");
	assert.equal(nearestBox([], 0, 0), null);
});

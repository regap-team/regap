/**
 * Mouse text selection in a pdf.js text layer.
 *
 * pdf.js draws every run of text as an absolutely positioned, transparent
 * span, so the text layer has no text flow of its own. When a mouse press or
 * drag lands between spans (a word gap, the margin, between lines), Chromium
 * cannot map the point to a text position: the selection does not start, jumps
 * to the top or end of the page, or stops part-way through a line. Where the
 * gaps fall depends on the zoom (span widths are rounded differently at each
 * scale), which is why a page can select well at 110% and badly at 125%.
 *
 * Instead of relying on the browser's hit testing, a mouse drag here places
 * both ends of the selection itself, at the character nearest the pointer:
 * first the nearest line, then the nearest character on it. Double and triple
 * clicks, keyboard selection and touch keep the browser's own behaviour.
 */

type Caret = { node: Node; offset: number };

type Box = { span: HTMLElement; rect: DOMRect };

/** Spans with visible text, measured once per drag (layout does not change). */
function measure(layer: HTMLElement): Box[] {
	const boxes: Box[] = [];
	for (const span of layer.querySelectorAll<HTMLElement>("span")) {
		if (span.childElementCount || !span.textContent?.trim()) continue;
		const rect = span.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) boxes.push({ span, rect });
	}
	return boxes;
}

function distance(start: number, end: number, value: number) {
	return value < start ? start - value : value > end ? value - end : 0;
}

/** The span nearest the point: the closest line first, then along it. */
export function nearestBox(boxes: Box[], x: number, y: number): Box | null {
	let best: Box | null = null;
	let bestScore = Number.POSITIVE_INFINITY;
	for (const box of boxes) {
		const { rect } = box;
		// Being on the right line matters far more than being close sideways.
		const score =
			distance(rect.top, rect.bottom, y) * 20 +
			distance(rect.left, rect.right, x);
		// On a tie (overlapping boxes, common around italics and math) the later
		// span wins, as it is painted on top, matching the browser's hit test.
		if (score <= bestScore) {
			bestScore = score;
			best = box;
		}
	}
	return best;
}

/**
 * Where x falls in a span: before the whole span, after it, or on character
 * `index` (with `before` true when x is in the character's left half).
 */
type Hit =
	| { node: Node; offset: number; char?: undefined }
	| { node: Node; char: number; before: boolean };

function hitInSpan(box: Box, x: number): Hit {
	const text = box.span.firstChild;
	if (!text || text.nodeType !== Node.TEXT_NODE)
		return { node: box.span, offset: 0 };
	const length = text.textContent?.length ?? 0;
	if (x <= box.rect.left) return { node: text, offset: 0 };
	if (x >= box.rect.right) return { node: text, offset: length };
	// Character rects include the span's transform (scaleX, rotation).
	const range = document.createRange();
	for (let i = 0; i < length; i += 1) {
		range.setStart(text, i);
		range.setEnd(text, i + 1);
		const rect = range.getBoundingClientRect();
		if (x < rect.right)
			return { node: text, char: i, before: x < rect.left + rect.width / 2 };
	}
	return { node: text, offset: length };
}

/** Where a press starts the selection: the nearer edge of the character. */
function startCaret(hit: Hit): Caret {
	if (hit.char === undefined) return hit;
	// The first character of a run takes all of it, so a press just inside a
	// line still selects its first letter.
	if (hit.char === 0) return { node: hit.node, offset: 0 };
	return { node: hit.node, offset: hit.before ? hit.char : hit.char + 1 };
}

/**
 * Where a drag ends the selection: the character under the pointer is always
 * included, whichever way the drag goes, so releasing on a final full stop or
 * a narrow letter selects it.
 */
function endCaret(hit: Hit, anchor: Caret): Caret {
	if (hit.char === undefined) return hit;
	const range = document.createRange();
	range.setStart(anchor.node, anchor.offset);
	const backwards = range.comparePoint(hit.node, hit.char) < 0;
	return { node: hit.node, offset: backwards ? hit.char : hit.char + 1 };
}

export function enableTextSelection(
	layer: HTMLElement,
	scroller: HTMLElement | null = null,
): { destroy(): void } {
	const abort = new AbortController();
	const { signal } = abort;
	let anchor: Caret | null = null;
	let boxes: Box[] = [];
	let lastPoint: { x: number; y: number } | null = null;
	let pressPoint: { x: number; y: number } | null = null;
	// A click is not a drag: nothing is selected until the pointer moves.
	const dragged = (x: number, y: number) =>
		!!pressPoint && Math.abs(x - pressPoint.x) + Math.abs(y - pressPoint.y) > 1;

	const hitAt = (x: number, y: number) => {
		const box = nearestBox(boxes, x, y);
		return box ? hitInSpan(box, x) : null;
	};

	const extendTo = (x: number, y: number) => {
		const hit = hitAt(x, y);
		if (!anchor || !hit) return;
		const focus = endCaret(hit, anchor);
		document
			.getSelection()
			?.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
	};

	layer.addEventListener(
		"mousedown",
		(event) => {
			// Left button only; double/triple clicks select words and lines natively.
			if (event.button !== 0 || event.detail > 1) return;
			boxes = measure(layer);
			const selection = document.getSelection();
			const hit = hitAt(event.clientX, event.clientY);
			if (!selection || !hit) return;
			const caret = startCaret(hit);
			event.preventDefault();
			if (
				event.shiftKey &&
				selection.rangeCount &&
				selection.anchorNode &&
				layer.contains(selection.anchorNode)
			) {
				anchor = {
					node: selection.anchorNode,
					offset: selection.anchorOffset,
				};
				extendTo(event.clientX, event.clientY);
			} else {
				anchor = caret;
				selection.setBaseAndExtent(
					caret.node,
					caret.offset,
					caret.node,
					caret.offset,
				);
			}
			lastPoint = { x: event.clientX, y: event.clientY };
			pressPoint = event.shiftKey ? null : lastPoint;
		},
		{ signal },
	);

	window.addEventListener(
		"mousemove",
		(event) => {
			if (!anchor) return;
			if (!(event.buttons & 1)) {
				anchor = null;
				return;
			}
			// Scroll the page while dragging near the top or bottom edge.
			if (scroller) {
				const edge = scroller.getBoundingClientRect();
				const step =
					event.clientY > edge.bottom - 28
						? 14
						: event.clientY < edge.top + 28
							? -14
							: 0;
				if (step) {
					scroller.scrollTop += step;
					boxes = measure(layer);
				}
			}
			lastPoint = { x: event.clientX, y: event.clientY };
			if (!pressPoint || dragged(event.clientX, event.clientY)) {
				pressPoint = null;
				extendTo(event.clientX, event.clientY);
			}
		},
		{ signal },
	);

	// Capture phase, so the selection is final before other mouseup listeners
	// (such as the reader's "save this passage" capture) read it.
	window.addEventListener(
		"mouseup",
		(event) => {
			if (!anchor) return;
			if (!pressPoint || dragged(event.clientX, event.clientY))
				extendTo(event.clientX, event.clientY);
			anchor = null;
			lastPoint = null;
			pressPoint = null;
		},
		{ signal, capture: true },
	);

	window.addEventListener(
		"blur",
		() => {
			if (anchor && lastPoint && !pressPoint)
				extendTo(lastPoint.x, lastPoint.y);
			anchor = null;
			pressPoint = null;
		},
		{ signal },
	);

	return { destroy: () => abort.abort() };
}

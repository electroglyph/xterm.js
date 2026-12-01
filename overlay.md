# Cell glyph overlays

Add a private terminal escape sequence that places one extra glyph over the cell at the cursor. A normal cell already has a background, a foreground, and a base glyph. The overlay has its own foreground color and shares the cell's position and baseline. Paint the background first, the base glyph second, and the overlay glyph third. Wherever the overlay has no ink, the base glyph and background show through. At intersections, the overlay ink covers the base ink, with partially covered pixels blended at antialiased edges. For example, a red `+` over a blue `O` on a dark background shows both glyphs in the same cell.

Setting the overlay again replaces it. Clearing the overlay reveals the base cell exactly as it would render on its own. Both commands leave the cursor and current SGR attributes in place.

## Proposed escape sequence

Use an experimental xterm.js private CSI command. The proposed identifier is `{ prefix: '>', intermediates: '+', final: 'z' }`. `CSI` is `ESC [` in the examples, `+` is a literal intermediate byte, and the command has no spaces. This exact identifier has no built-in handler in this checkout. Check other emulators and multiplexers for conflicts before publishing it as a stable extension. [XTerm control sequence reference](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html)

| Operation | Wire format | Meaning |
| --- | --- | --- |
| Set or replace | `CSI >codepoint;red;green;blue+z` | Draw one Unicode scalar in the specified RGB foreground. All four values are decimal, with color channels from 0 to 255. |
| Clear | `CSI >0+z` | Remove the overlay at the cursor. An omitted single parameter also resolves to zero under the CSI parser's defaulting rules. |

```js
// On a fresh terminal, write a blue O on black, then move back to its cell.
terminal.write('\x1b[34;40mO\x1b[1D');
terminal.write('\x1b[>43;255;64;64+z'); // Add a red + (U+002B, decimal 43).

// On a later update, with the cursor still there:
terminal.write('\x1b[>47;0;255;0+z');   // Replace the + with a green slash.
terminal.write('\x1b[>0+z');            // Reveal the blue O on black.
```

`CSI 1 D` moves left after printing `O`. For example, on a fresh terminal, `\x1b[5;12H\x1b[>43;255;0;0+z` places a red plus at row 5, column 12. CUP uses one-based screen coordinates and follows the usual origin-mode rules. Senders drawing adjacent overlays must advance the cursor explicitly. Resolve the target against the active buffer's screen (`ybase + y`), so scrolling the viewport into history does not redirect the command. During pending wrap (`x === cols`), target the last column without consuming the pending wrap. The normal CSI boundary ends a preceding Unicode join run.

For the first version, accept one printable scalar with a standalone width of one under the active Unicode provider. A blank, one-column base cell is a valid target. Ignore commands on either half of a double-width base cell. Ignore out-of-range RGB or scalar values, surrogate values, control characters, zero-width and wide overlay glyphs, CSI subparameters, and unexpected parameter counts. Empty RGB fields count as zero under existing CSI parameter handling. Leave the cell untouched when rejecting a command. Use a literal RGB color with normal weight and no glyph decorations. RGB keeps the prototype independent of palette and SGR changes. Multi-scalar graphemes, indexed colors, and multiple overlays per cell can be considered after the first version.

## Cell lifetime and text behavior

| Event | Expected result |
| --- | --- |
| Cursor moves, viewport scrolls, or the renderer is recreated | The overlay stays with its buffer cell. |
| Insert/delete shifts cells, or resizing reflows a logical line | Retained cells carry their overlays with them. Newly blank cells start with no overlay. Discarded cells lose their overlays. |
| Text replaces the base glyph, or an erase command actually clears the cell | Remove the overlay. A selective erase that skips a protected cell preserves its overlay. A combining change to the base glyph also removes its overlay. |
| Scrollback is trimmed, a line is recycled, or a buffer is cleared | Drop overlays belonging to discarded cells. Normal and alternate buffers keep their own overlays for as long as their cells are retained. |
| Selection, copy, search, accessibility, or public buffer text reads | Use the base text. Overlays are visual annotations. The first version also keeps the serialize addon's output base-only, so replaying serialized output drops overlays. |

For visual consistency, selection, inverse video, and decorations resolve the base cell using the renderer's existing rules. The overlay keeps its supplied RGB, including when the base glyph blinks or is concealed. Draw cursor bars, underlines, and outlines above the overlay. A filled block cursor should keep both glyphs visible over the cursor fill. Place the overlay by column even when its base cell participates in a rendered ligature. Painting the overlay independently preserves the shape of the original text. A fully filled overlay glyph can cover the entire base glyph. Transparency comes from glyph coverage, so the command needs no opacity parameter.

## Implementation plan

### 1. Make overlay ownership explicit in the buffer

Give each `BufferLine` an optional sparse map from column to an immutable pair of Unicode scalar and packed 24-bit RGB. Allocate on first set and release it after the last clear. Provide internal operations to look up, set, clear, and iterate overlays. Have set and clear report whether the value changed. A repeated identical set and a clear on an empty cell are idempotent. Keep ordinary lines on the existing packed-cell path. [BufferLine.ts](src/common/buffer/BufferLine.ts) and [buffer interfaces](src/common/buffer/Types.ts)

Use the following internal contract. A read-only view lets both renderers iterate annotated columns, including those past the last text cell.

```ts
interface ICellOverlay {
  readonly codePoint: number;
  readonly rgb: number; // 0xRRGGBB, including black (0)
}

// Members to add to the existing internal interfaces
interface IBufferLine {
  readonly overlays: ReadonlyMap<number, ICellOverlay> | undefined;
  setOverlay(column: number, value: ICellOverlay | undefined): boolean;
  getReflowLength(): number;
}

interface ICellData {
  overlay?: ICellOverlay;
}
```

Add the optional scratch field to the concrete `CellData` class as well. Implement `overlays` as a getter over a private mutable map. Compare code point and RGB by value in `setOverlay`. Use `undefined` to clear. Compute `getReflowLength()` from `getTrimmedLength()` and the map keys on demand. Keeping map entries immutable makes reference sharing safe when cells are copied. Keep these additions within the internal buffer interfaces. [CellData.ts](src/common/buffer/CellData.ts)

| Buffer path | Implementation detail |
| --- | --- |
| Base writes | Clear the destination entry in `set`, `setCellFromCodepoint`, and `addCodepointToCell`. In `setCell`, assign the incoming cell’s overlay, clearing the destination when it is absent. This also handles printing spaces, wide-character repairs, and fills. Honor protection at the point where erase decides which cells to replace. |
| Cell moves | Insert and delete currently move cells through `loadCell` and `setCell` using a scratch cell. Keep those loops. Have `loadCell` assign `cell.overlay = this._overlays?.get(index)` on every load, including misses. This carries overlays through shifts and through the image addon’s attribute-only load/modify/store cycle. Reset the scratch field in `setFromCharData` and keep null and whitespace fill templates overlay-free. For raw `copyCellsFrom`, transfer overlay entries inside the existing directional loop along with the other side maps. Copying a cell without an overlay deletes any destination entry. |
| Whole lines | In `clone(true)` and `copyFrom(line, true)`, the source is a blank template. Drop any destination map. For ordinary whole-line copies, give clones independent map containers. Replace the destination map in `copyFrom`, including its recycled-blank fast path. Ordinary line scrolling already moves the line object. Shrinking a line drops entries outside the new length so growing it again cannot resurrect them. |
| Trailing blanks | Compute the exclusive overlay extent as the highest annotated column plus one, or zero. For reflow use the maximum of base trimmed length and overlay extent. Apply this to the shrink fast skip, last-line source length, grow-time empty-line removal, and wrapped-line length calculation. Treat an annotated final blank as occupied when checking for wide-character wrap padding. Retain existing reflow eligibility and cursor-line options. |

Keep `getTrimmedLength()` and `translateToString()` on their current text semantics. Extending the shared text length for a trailing overlay would add spaces to copied or serialized text. Reflow and rendering are the consumers that need the extra extent. [Buffer.ts](src/common/buffer/Buffer.ts) and [BufferReflow.ts](src/common/buffer/BufferReflow.ts)

### 2. Handle the command once for browser and headless

Register the identifier in the common input handler using the existing CSI dispatch. Dispatch already supports the private prefix and intermediate byte, parses decimal parameters across writes, and resets the Unicode join state after a CSI. A new parser state is unnecessary. [InputHandler.ts](src/common/InputHandler.ts) and [EscapeSequenceParser.ts](src/common/parser/EscapeSequenceParser.ts)

1. Read the parsed parameter count and reject subparameters. Accept a single zero for clear or four parameters for set. Validate channel bounds before packing RGB. For set, reject scalars outside U+0020–U+10FFFF, DEL, C1 controls, surrogate code points, and standalone widths other than one. Ask the active Unicode provider for width with a fresh join state.
2. Get the active line at `ybase + y` and the column at `Math.min(x, cols - 1)`. Require an existing line and base width one. Complete validation before mutating the line. An invalid replacement preserves the previous overlay.
3. Set or clear the entry and mark buffer row `y` dirty if the entry changed. Return synchronously through normal CSI dispatch. Routing through `print()` would overwrite the base glyph and advance the cursor.
4. Keep the identifier provisional during development. An embedder that controls the child process can tell it explicitly that the extension is supported. A JavaScript option by itself cannot advertise support to a program running over a PTY. Protocol negotiation and a public JavaScript API are separate release decisions.

Implement the prototype as a built-in common handler. Use `params.length` for arity (`params.params` is a reusable typed array). For a recognized command, return `true` on success, clear, and validation failure to consume it. Inspect `params.hasSubParams(i)` only for live fields. Use `UnicodeService.extractWidth(this._unicodeService.charProperties(cp, 0))`. Match the ordinary print path’s special handling of U+00AD by ignoring it as an overlay. Pack RGB as `(r << 16) | (g << 8) | b`. Pass the screen-relative row to `_dirtyRowTracker.markDirty`. The enclosing parse already converts it to viewport coordinates.

| Bytes following `ESC [ >` | Expected result with a red plus already present |
| --- | --- |
| `47;0;0;0+z` | Replace it with a black slash. |
| `47;;255;0+z` | Replace it with a green slash. The first color field defaults to zero. |
| `0+z` or `+z` | Clear the entry. |
| `0;0;0;0+z`, `43;256;0;0+z`, `43:1;2;3;4+z`, `43;255;0+z` | Preserve the red plus. |
| `55296;0;0;0+z`, `1114112;0;0;0+z` | Preserve the red plus for a surrogate or an out-of-range scalar. |

### 3. Draw overlays independently of base text runs

**DOM.** Have the row factory finish the ordinary merged spans first, then append absolutely positioned overlay elements only for annotated columns. Anchor them to a positioned row, using the same CSS cell width, row height, font metrics and baseline as ordinary text. Clip each overlay's ink to its cell. Use the tinted glyph described below, the configured normal font weight, `aria-hidden`, `user-select: none` and `pointer-events: none`. This also draws overlays beyond the row's trimmed base text and inside multi-column ligatures. Both ordinary redraws and link-hover redraws call the same row factory. Test both paths. Block cursor fill belongs beneath both glyphs. For bar, underline and outline cursors, paint their strokes above the overlay where the existing span border or inset shadow would otherwise be covered. [DomRendererRowFactory.ts](src/browser/renderer/dom/DomRendererRowFactory.ts) and [DomRenderer.ts](src/browser/renderer/dom/DomRenderer.ts)

**WebGL.** Keep overlay instances per visible row. Limit both renderers to the current column count. The alternate buffer can retain wider lines after a resize, and their hidden cells become visible again when the terminal widens. When updating a dirty viewport row, rebuild its overlay entries from the buffer line at `ydisp + row`, including removal when the line is missing or empty. Do this outside the base-cell comparison loop. Its early exit compares only base code and attributes, and its joined-range handling can skip the target column. Draw the visible overlay instances after the base glyph batch and before the cursor stroke pass. Maintain an independent instance count so a mark on an otherwise empty row reaches the GPU. Release GPU resources through the renderer's existing disposal lifecycle. [WebglRenderer.ts](addons/addon-webgl/src/WebglRenderer.ts) and [GlyphRenderer.ts](addons/addon-webgl/src/GlyphRenderer.ts)

Rasterize overlay glyphs to a transparent alpha mask and tint with the requested RGB, with coverage applied exactly once in blending. The implementation caches tinted glyphs by code point and RGB in the existing atlas and draws them in a second batch using the existing shader. The ordinary atlas scratch context uses `alpha: config.allowTransparency`. Use an alpha-enabled scratch context for masks even on opaque terminals. The ordinary atlas can rasterize against a background and remove background-colored pixels. Reusing those pixels can leave a halo where the overlay crosses the base glyph. Keep mask entries distinct from normal atlas entries. Use alpha coverage even for a font with intrinsic glyph colors so the requested foreground wins. When WebGL custom glyphs are enabled, use the same custom shape as the base renderer and erase its cutouts from the overlay mask. Allocate an atlas page that fits the glyph in both dimensions. DOM text can also select an intrinsic-color font. For deterministic tinting, use a cell-sized transparent canvas for DOM overlay ink. Draw the glyph first, set the 2D composite operation to `source-in`, and fill with overlay RGB. This keeps glyph alpha and replaces intrinsic color. Wrap the canvas in the absolutely positioned span, explicitly size its CSS and backing-store dimensions for the current DPR, and match the measured terminal font baseline. Include a width-one color-font fixture in the parity tests. Rebuild cached instances on atlas invalidation, viewport resize and WebGL context restoration. Skip the overlay draw call when the visible instance count is zero. [TextureAtlas.ts](addons/addon-webgl/src/TextureAtlas.ts)

**Renderer wiring.** In the DOM path, make the row div the positioning ancestor in `_refreshRowElements`. Append overlays after the final base span has received its `textContent` in `createRow`. Place each at `left = column * cellWidth` and `top = 0` in CSS pixels. Clip only the overlay element so tall base glyphs can still extend above the row. Keep it outside the base cursor and blink spans. For a cursor stroke that intersects an overlay, use a stroke-only foreground element synchronized with the existing cursor visibility, style, focus, and blink rules. Keep block fill on the base cell.

In WebGL, collect the row's overlay instances once per dirty row in `_updateModel` and flush all visible cached rows on each rendered frame. Dropping or clearing the last overlay still requires drawing the base frame. The draw order in `renderRows` is `renderBackgrounds → base glyphs → overlays → renderCursor`. Block cursors already resolve through cell foreground/background overrides. `RectangleRenderer.updateCursor` builds geometry for strokes. Use the existing glyph renderer's coordinate and texture-page conventions. The existing shader samples straight-alpha atlas pixels. Rasterize into a cell-sized context first so the resulting atlas quad is already clipped to the cell. Participate in the existing atlas merge/retry cycle before drawing, since adding a mask can relocate previously cached glyphs. [RectangleRenderer.ts](addons/addon-webgl/src/RectangleRenderer.ts)

### 4. Prove the behavior end to end

| Check | Acceptance criterion |
| --- | --- |
| Shared input handler | Send the example as one write and split at every byte boundary. Check base character, attributes, cursor and overlay separately. Cover clear twice, black RGB, invalid replacement, pending wrap followed by a print, both halves of a wide cell, and switching buffers. |
| Buffer moves | Place distinct overlays on adjacent cells, then insert and delete through them. Check source and destination after overlapping copies in both directions. Erase through protected cells. Clone, recycle, shrink and grow a line. Check for lost or duplicated overlays. |
| Reflow and scrollback | Put an overlay on a trailing blank past the last text column. Move the cursor off that line, narrow and widen the terminal, and scroll it into and out of view. Check the logical cell, trimmed base string, and absence of stale marks at the old viewport coordinate. |
| Renderer parity | For each renderer, hide the cursor and capture a cell with contrasting base ink, overlay ink and background. Check base-only pixels, overlay strokes and untouched background. Clear and compare with that renderer's original capture. Repeat with an empty base, a ligature, selection, cursor styles and non-default cell dimensions. Test replacing just the RGB and swapping renderers while the overlay is visible. |
| Text and performance | Copy, search, accessible row text, and plain/HTML serialization expose the base text. On ordinary output, verify zero overlay map allocations and zero overlay draws. Compare ordinary print and scroll throughput with the baseline. |

**Small implementation checkpoints**

1. In `BufferLine.test.ts`, start with six columns containing `ABCDEF`, overlays at zero-based columns 1 and 3, and a plain blank fill cell. Insert one cell at 1. Expect `A BCDE` with overlays at 2 and 4. Delete two at 1. Expect `ACDE  ` with only the former column-3 overlay at 2. Reuse one scratch cell to load an annotated cell and then a plain one. Storing that scratch cell must clear an annotated destination. Check an attribute-only round trip on an annotated cell also preserves its overlay.
2. In `Buffer.test.ts` and `BufferReflow.test.ts`, use an eight-column normal buffer with room to scroll, base text `A`, and an overlay on blank column 6. Move the cursor to another logical line. Shrink to four columns. Expect the mark on column 2 of the continuation row, with an empty trimmed string on that row. Grow back to eight. Expect one mark at column 6 and trimmed text `A`.
3. In `InputHandler.test.ts`, drive `parseP` with the protocol table and inspect the real active line. To test wrap, print four narrow characters in a four-column terminal, set the overlay, then print a fifth. Assert that the mark stayed in the last cell of the first row and the fifth character wrapped. Separately position on the lead and continuation cells of a wide base and assert both set attempts are ignored.
4. In `DomRendererRowFactory.test.ts`, assert the base spans and their text before and after adding an overlay. Check the extra element’s column offset, clipping and accessibility attributes. For browser pixel tests, use the shared renderer harness and a fixed font. Capture the same cell in three states with the cursor hidden. Capture the base only, base plus overlay, and cleared. Compare the first and last images byte-for-byte within each renderer. For the middle image, require some base-colored pixels, overlay-colored pixels, and background pixels. Confirm the WebGL addon actually activated for its run. Its existing setup catches activation errors, which can silently leave the DOM renderer active. [SharedRendererTests.ts](test/playwright/SharedRendererTests.ts) and [WebglRenderer.test.ts](addons/addon-webgl/test/WebglRenderer.test.ts)

Start with the common buffer and parser tests, then use the DOM implementation to validate the protocol example. Ship renderer support together after the WebGL tests pass. For this checkout, build with `npm run build && npm run esbuild` before `npm run test-unit`. Build both demo bundles with `npm run esbuild-demo-client && npm run esbuild-demo-server` before running `npm run test-integration -- --suite=core test/playwright/Renderer.test.ts` and `npm run test-integration -- --suite=addon-webgl`. Run `npm run lint-changes` on the implementation.

/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { CellData } from '../../../common/buffer/CellData';
import type { IBufferLine } from '../../../common/buffer/Types';
import type { IDecorationService, ITerminalOptions } from '../../../common/services/Services';

/** Find words the browser can kern within their original terminal columns. */
export class FontKerning {
  private readonly _cell = new CellData();
  private _ctx?: CanvasRenderingContext2D;

  constructor(
    private readonly _document: Document,
    private readonly _decorations: IDecorationService
  ) {}

  public getRanges(line: IBufferLine, row: number, options: Required<ITerminalOptions>, cellWidth: number, dpr: number = 1): [number, number][] {
    const ranges: [number, number][] = [];
    const ctx = this._ctx ??= this._document.createElement('canvas').getContext('2d') ?? undefined;
    if (!ctx || !('fontKerning' in ctx) || options.letterSpacing !== 0) {
      return ranges;
    }

    const cell = this._cell;
    const end = line.getTrimmedLength();
    for (let x = 0; x < end;) {
      const start = x;
      line.loadCell(x, cell);
      const fg = cell.fg;
      const bg = cell.bg;
      if (cell.hasExtendedAttrs() || cell.isInvisible() || cell.isUnderline() || cell.isOverline() || cell.isStrikethrough()) {
        x++;
        continue;
      }
      // Stop at whitespace, artwork, wide cells and grapheme clusters. Keep
      // runs short so the texture atlas never has to cache an entire line.
      while (x < end && x - start < 16 && line.getFg(x) === fg && line.getBg(x) === bg &&
        line.getWidth(x) === 1 && !line.isCombined(x) && !line.overlays?.has(x) &&
        /^[!-~\p{L}\p{N}\p{P}]$/u.test(line.getString(x))) {
        x++;
      }
      if (x - start < 2) {
        if (x === start) {
          x++;
        }
        continue;
      }
      const text = line.translateToString(false, start, x);
      // Keep punctuation-only map features in their individual tiles.
      if (options.squareCells && !/[\p{L}\p{N}]/u.test(text)) {
        continue;
      }
      const weight = cell.isBold() ? options.fontWeightBold : options.fontWeight;
      ctx.font = `${cell.isItalic() ? 'italic ' : ''}${weight} ${options.fontSize * dpr}px ${options.fontFamily}`;
      ctx.fontKerning = 'none';
      const unkerned = ctx.measureText(text).width;
      ctx.fontKerning = 'normal';
      const metrics = ctx.measureText(text);
      const spare = cellWidth * (x - start) - metrics.width;
      // Square tiles intentionally reserve more space than the text needs.
      // Both renderers center the word without moving the following column.
      if (metrics.width === unkerned || spare < 0 || (!options.squareCells && spare >= cellWidth) ||
          metrics.actualBoundingBoxLeft > spare / 2 || metrics.actualBoundingBoxRight > metrics.width + spare / 2) {
        continue;
      }
      let decorated = false;
      for (let i = start; i < x && !decorated; i++) {
        this._decorations.forEachDecorationAtCell(i, row, undefined, () => decorated = true);
      }
      if (!decorated) {
        ranges.push([start, x]);
      }
    }
    return ranges;
  }
}

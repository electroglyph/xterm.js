/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { CellData } from '../../../common/buffer/CellData';
import { Content } from '../../../common/buffer/Constants';
import type { IBufferLine, ICellData } from '../../../common/buffer/Types';
import type { IDecorationService, ITerminalOptions } from '../../../common/services/Services';

/** Find text runs the browser can kern within their original terminal columns. */
export class FontKerning {
  private readonly _cell = new CellData();
  private _ctx?: CanvasRenderingContext2D;

  constructor(
    private readonly _document: Document,
    private readonly _decorations: IDecorationService
  ) {}

  public compactEnd(line: IBufferLine, start: number, first: ICellData, cursor: number, selected: (column: number) => boolean): number {
    const offset = (first.content & Content.CODEPOINT_MASK) - Content.COMPACT_BASE;
    if (offset < 0 || offset >= Content.COMPACT_LIMIT || first.getWidth() !== 1) {
      return start;
    }
    let end = start + 1;
    if (start === cursor || first.overlay) {
      return end;
    }
    const state = selected(start);
    while (end < line.length && end !== cursor && end - start + offset < Content.COMPACT_LIMIT) {
      const next = line.loadCell(end, this._cell);
      if (next.content !== first.content + end - start || next.fg !== first.fg || next.bg !== first.bg ||
          next.overlay || selected(end) !== state) {
        break;
      }
      end++;
    }
    return end;
  }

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
      // Keep a single word space inside a label. Padding, standalone
      // separators (such as " = ") and artwork retain their own columns.
      const limit = Math.min(end, start + (options.squareCells ? 64 : 16));
      while (x < limit && line.getFg(x) === fg && line.getBg(x) === bg &&
        line.getWidth(x) === 1 && !line.isCombined(x) && !line.overlays?.has(x)) {
        const char = line.getString(x);
        if (char === ' ') {
          if (x === start || x + 1 >= limit || !/^[\p{L}\p{N}]$/u.test(line.getString(x - 1)) ||
              !/^[\p{L}\p{N}]$/u.test(line.getString(x + 1))) {
            break;
          }
        } else if (!/^[!-~\p{L}\p{N}\p{P}]$/u.test(char)) {
          break;
        }
        x++;
      }
      // The next word can start with a different style or an overlay.
      if (x > start && line.getString(x - 1) === ' ') {
        x--;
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
      // The run starts at its first column and must fit before the next one.
      if (metrics.width === unkerned || spare < 0 || (!options.squareCells && spare >= cellWidth) ||
          metrics.actualBoundingBoxLeft > 0 || metrics.actualBoundingBoxRight > cellWidth * (x - start)) {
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

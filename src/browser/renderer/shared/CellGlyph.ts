/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

// Measure the font at high resolution so hinting at the display size cannot
// turn a shared cell boundary into two partially covered pixels.
const enum Metrics { SIZE = 144 }

export class CellGlyphRasterizer {
  private _context?: CanvasRenderingContext2D;
  private readonly _glyphs = new Map<string, HTMLCanvasElement | undefined>();

  constructor(
    private readonly _document: Document,
    private readonly _options: { readonly squareCells: boolean }
  ) {}

  public draw(text: string, family: string, style: string, color: string | CanvasGradient | CanvasPattern, columns = 1): HTMLCanvasElement | undefined {
    if (!text.trim() || columns < 1) {
      return undefined;
    }
    if (!this._context) {
      const canvas = this._document.createElement('canvas');
      canvas.width = canvas.height = Metrics.SIZE;
      this._context = canvas.getContext('2d') ?? undefined;
    }
    const ctx = this._context;
    if (!ctx) {
      return undefined;
    }
    const font = `${style} ${Metrics.SIZE}px ${family}`;
    ctx.font = font;
    // Square cells use the em box even when ASCII advances are narrower.
    const square = this._options.squareCells;
    const cell = ctx.measureText(square ? '█' : 'W');
    const advance = square ? Metrics.SIZE : cell.width;
    const width = Math.round(advance * columns);
    const ascent = cell.fontBoundingBoxAscent;
    const descent = cell.fontBoundingBoxDescent;
    const height = square ? Metrics.SIZE : Math.round(ascent + descent);
    const ink = ctx.measureText(text);
    // Fonts can extend joining strokes slightly beyond the advance or line box.
    // Clip that bleed to the shared grid while retaining larger text overhangs.
    const bleed = Metrics.SIZE / 32;
    const offset = square ? (width - ink.width) / 2 : 0;
    if (!(width > 0 && height > 0) || (!square && Math.abs(ink.width - advance * columns) > 1) ||
        ink.actualBoundingBoxLeft - offset > bleed || ink.actualBoundingBoxRight + offset > width + bleed ||
        ink.actualBoundingBoxAscent > ascent + bleed || ink.actualBoundingBoxDescent > descent + bleed ||
        (!square && -ink.actualBoundingBoxLeft > 1 && ink.actualBoundingBoxRight < width - 1 &&
         ink.actualBoundingBoxAscent < ascent - 1 && ink.actualBoundingBoxDescent < descent - 1)) {
      return undefined;
    }
    if (ctx.canvas.width !== width) {
      ctx.canvas.width = width;
    }
    if (ctx.canvas.height !== height) {
      ctx.canvas.height = height;
    }
    ctx.clearRect(0, 0, width, height);
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, offset, ascent);
    return ctx.canvas;
  }

  public get(text: string, family: string, style: string, color: string, columns = 1): HTMLCanvasElement | undefined {
    const key = JSON.stringify([text, family, style, color, columns, this._options.squareCells]);
    if (!this._glyphs.has(key)) {
      // Bound the total bitmap memory when output contains many colors.
      if (this._glyphs.size >= 128) {
        this._glyphs.clear();
      }
      const source = this.draw(text, family, style, color, columns);
      let glyph: HTMLCanvasElement | undefined;
      if (source) {
        glyph = source.cloneNode(false) as HTMLCanvasElement;
        glyph.getContext('2d')!.drawImage(source, 0, 0);
      }
      this._glyphs.set(key, glyph);
    }
    return this._glyphs.get(key);
  }

  public clear(): void { this._glyphs.clear(); }
}

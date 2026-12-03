/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

// A multiple of nine puts Kreative Square's 7:2 ascent/descent on integer pixels.
// Sample the whole em before fitting it to the cell. In particular, never fit
// the ink bounds: the empty portions of a partial tile belong to its design.
const enum Metrics { SIZE = 144 }

export function usesCellGlyphs(family: string): boolean {
  return /^\s*["']?Kreative Square(?: SM)?["']?\s*(?:,|$)/i.test(family);
}

export class CellGlyphRasterizer {
  private _context?: CanvasRenderingContext2D;
  private readonly _glyphs = new Map<string, HTMLCanvasElement | undefined>();

  constructor(private readonly _document: Document) {}

  public draw(text: string, family: string, style: string, color: string | CanvasGradient | CanvasPattern): HTMLCanvasElement | undefined {
    if (!text || text.length !== (text.codePointAt(0)! > 0xFFFF ? 2 : 1)) {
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
    ctx.font = `${style} ${Metrics.SIZE}px ${family}`;
    const m = ctx.measureText(text);
    // Leave ordinary inset text, wide glyphs and overhangs to text layout.
    if (Math.abs(m.width - Metrics.SIZE) > 0.01 ||
        m.actualBoundingBoxLeft > 1 || m.actualBoundingBoxRight > Metrics.SIZE + 1 ||
        m.actualBoundingBoxAscent > m.fontBoundingBoxAscent + 1 ||
        m.actualBoundingBoxDescent > m.fontBoundingBoxDescent + 1 ||
        (-m.actualBoundingBoxLeft > 1 && m.actualBoundingBoxRight < Metrics.SIZE - 1 &&
         m.actualBoundingBoxAscent < m.fontBoundingBoxAscent - 1 && m.actualBoundingBoxDescent < m.fontBoundingBoxDescent - 1)) {
      return undefined;
    }
    ctx.clearRect(0, 0, Metrics.SIZE, Metrics.SIZE);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, m.fontBoundingBoxAscent);
    return ctx.canvas;
  }

  public get(text: string, family: string, style: string, color: string): HTMLCanvasElement | undefined {
    const key = JSON.stringify([text, family, style, color]);
    if (!this._glyphs.has(key)) {
      // Bound the total bitmap memory when output contains many colors.
      if (this._glyphs.size >= 128) {
        this._glyphs.clear();
      }
      const source = this.draw(text, family, style, color);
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

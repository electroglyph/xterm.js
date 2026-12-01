/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import test, { expect } from '@playwright/test';
import { platform } from 'os';
import { ITestContext, createTestContext, openTerminal } from '../../../test/playwright/TestUtils';

interface ITestRendererWithAtlasCanvas {
  readonly _charAtlas?: {
    readonly _tmpCanvas?: HTMLCanvasElement;
    readonly pages: { canvas: HTMLCanvasElement }[];
    getRasterizedOverlay(codePoint: number, rgb: number): { size: { y: number }, texturePage: number, texturePosition: { y: number } };
  };
}

async function writeAndWaitForRender(ctx: ITestContext, data: string): Promise<void> {
  const renderPromise = new Promise<void>(resolve => {
    const disposable = ctx.proxy.onRender(() => {
      disposable.dispose();
      resolve();
    });
  });
  await ctx.proxy.write(data);
  await renderPromise;
}

test.describe('WebGL custom glyphs', () => {
  if (platform() === 'linux') {
    test.skip(({ browserName }) => browserName === 'firefox' || browserName === 'webkit');
  }

  test('stores the entire overlay when a cell is taller than a normal atlas page', async ({ browser }) => {
    const ctx = await createTestContext(browser);
    try {
      await openTerminal(ctx, { cols: 2, rows: 2, fontSize: 24, lineHeight: 40 });
      await ctx.page.evaluate(`
        window.addon = new window.WebglAddon({ customGlyphs: true });
        window.term.loadAddon(window.addon);
      `);
      await writeAndWaitForRender(ctx, '\x1b[>9608;255;0;0+z');
      const dimensions = await ctx.page.evaluate(() => {
        const renderer = window.term._core?._renderService?._renderer?.value as ITestRendererWithAtlasCanvas;
        const atlas = renderer._charAtlas!;
        const glyph = atlas.getRasterizedOverlay(0x2588, 0xFF0000);
        const canvas = atlas.pages[glyph.texturePage].canvas;
        return { height: glyph.size.y, bottom: glyph.texturePosition.y + glyph.size.y, pageHeight: canvas.height };
      });
      expect(dimensions.height).toBeGreaterThan(512);
      expect(dimensions.bottom).toBeLessThanOrEqual(dimensions.pageHeight);
    } finally {
      await ctx.page.close();
    }
  });

  test('pattern glyphs render after the terminal is adopted into another document', async ({ browser }) => {
    const ctx = await createTestContext(browser);
    const errors: string[] = [];
    const onError = (error: Error): void => { errors.push(error.message); };
    ctx.page.on('pageerror', onError);
    try {
      await openTerminal(ctx);
      await ctx.page.evaluate(`
        window.addon = new window.WebglAddon({ customGlyphs: true });
        window.term.loadAddon(window.addon);
      `);
      await ctx.page.evaluate(() => {
        const frame = document.createElement('iframe');
        document.body.appendChild(frame);
        const auxiliaryDocument = frame.contentDocument;
        if (!auxiliaryDocument?.body || !window.term.element) {
          throw new Error('Auxiliary document and terminal element must be available');
        }
        const renderer = window.term._core?._renderService?._renderer?.value as ITestRendererWithAtlasCanvas | undefined;
        const atlasCanvas = renderer?._charAtlas?._tmpCanvas;
        if (!atlasCanvas) {
          throw new Error('Texture atlas canvas must be available');
        }
        // Model the atlas state after an uncached glyph has attached the measurement canvas.
        window.term.element.appendChild(atlasCanvas);
        auxiliaryDocument.body.appendChild(window.term.element);
        if (atlasCanvas.ownerDocument !== auxiliaryDocument) {
          throw new Error('Texture atlas canvas must be adopted into the auxiliary document');
        }
        auxiliaryDocument.createElement = () => {
          throw new Error('Not allowed to create elements in the auxiliary document');
        };
      });

      await writeAndWaitForRender(ctx, '\u2591');
      await writeAndWaitForRender(ctx, 'X');

      const line = await ctx.page.evaluate(() => window.term.buffer.active.getLine(0)?.translateToString(true));
      expect(errors, `renderer must not create pattern canvases in the auxiliary document: ${errors[0] ?? ''}`).toEqual([]);
      expect(line).toBe('\u2591X');
    } finally {
      ctx.page.off('pageerror', onError);
      await ctx.page.close();
    }
  });
});

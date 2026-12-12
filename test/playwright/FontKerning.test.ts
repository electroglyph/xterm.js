/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { test, expect } from '@playwright/test';
import { createTestContext, openTerminal } from './TestUtils';

for (const renderer of ['DOM', 'WebGL']) {
  test(`${renderer} fits an explicit label before a fixed border and copies its full text`, async ({ browser, browserName }) => {
    test.skip(renderer === 'WebGL' && browserName !== 'chromium');
    const ctx = await createTestContext(browser);
    try {
      await openTerminal(ctx, { fontFamily: 'monospace', fontSize: 24, squareCells: true, fontKerning: true, cols: 24, rows: 2 });
      if (renderer === 'WebGL') {
        await ctx.page.evaluate(() => {
          const w = window as any;
          w.term.loadAddon(new w.WebglAddon());
        });
      }
      const label = 'shrine of light';
      test.skip(!await ctx.page.evaluate(() => 'fontKerning' in document.createElement('canvas').getContext('2d')!), 'Canvas kerning required');
      const run = (await ctx.proxy.compactText(label))!;
      expect(run.columns).toBeLessThan(label.length);
      await ctx.proxy.write(`\x1b[?25l${run.sequence}│`);
      const border = await ctx.page.evaluate(x => (window as any).term.buffer.active.getLine(0).getCell(x).getChars(), run.columns);
      expect(border).toBe('│');
      await ctx.proxy.select(0, 0, run.columns);
      expect(await ctx.proxy.getSelection()).toBe(label);
    } finally {
      await ctx.page.close();
    }
  });

  test(`${renderer} kerns text inside its columns without moving adjacent art`, async ({ browser, browserName }) => {
    test.skip(renderer === 'WebGL' && browserName !== 'chromium');
    const ctx = await createTestContext(browser);
    try {
      const supported = await ctx.page.evaluate(() => {
        const c = document.createElement('canvas').getContext('2d')!;
        c.font = '24px serif';
        c.fontKerning = 'none';
        const width = c.measureText('AV').width;
        c.fontKerning = 'normal';
        return c.measureText('AV').width < width;
      });
      test.skip(!supported, 'The browser needs a serif font with AV kerning');
      await openTerminal(ctx, { fontFamily: 'serif', fontSize: 24, cols: 8, rows: 2 });
      if (renderer === 'WebGL') {
        await ctx.page.evaluate(() => {
          const w = window as any;
          w.term.loadAddon(new w.WebglAddon());
        });
      }
      await ctx.proxy.write('\x1b[?25lAV█\r\nAV\x1b[1D\x1b[>43;255;0;0+z');
      const painted = () => ctx.page.evaluate(() => new Promise<void>(resolve => {
        const term = (window as any).term;
        const listener = term.onRender(() => {
          listener.dispose();
          resolve();
        });
        term.refresh(0, term.rows - 1);
      }));
      await painted();
      const screen = ctx.page.locator('.xterm-screen');
      const bounds = await screen.boundingBox();
      const width = bounds!.width / 8;
      const height = bounds!.height / 2;
      const pixels = (x: number, y: number, cols: number) => ctx.page.screenshot({
        clip: { x: bounds!.x + x * width, y: bounds!.y + y * height, width: cols * width, height }
      });
      const word = await pixels(0, 0, 2);
      const art = await pixels(2, 0, 1);
      const overlay = await pixels(0, 1, 2);
      await ctx.proxy.setOption('fontKerning', true);
      await painted();
      expect(await pixels(0, 0, 2)).not.toEqual(word);
      expect(await pixels(2, 0, 1)).toEqual(art);
      expect(await pixels(0, 1, 2)).toEqual(overlay);
      await ctx.proxy.select(0, 0, 1);
      expect(await ctx.proxy.getSelection()).toBe('A');
      await ctx.proxy.clearSelection();
      await ctx.proxy.write('\x1b[1;2H');
      await painted();
      expect(await pixels(0, 0, 2)).toEqual(word);
      await ctx.proxy.write('\x1b[2;4H');
      await ctx.proxy.setOption('fontKerning', false);
      await painted();
      expect(await pixels(0, 0, 2)).toEqual(word);
    } finally {
      await ctx.page.close();
    }
  });
}

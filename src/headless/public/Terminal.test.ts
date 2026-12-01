/**
 * Copyright (c) 2019 The xterm.js authors. All rights reserved.
 * @license MIT
 */

import { deepStrictEqual, ok, strictEqual, throws } from 'assert';
import { Terminal } from './Terminal';
import { ITerminalOptions } from '@xterm/headless';
import { ICellData } from '../../common/buffer/Types';

let term: Terminal;

describe('Headless color queries', () => {
  let terminal: Terminal;
  let replies: string[];
  const osc = (id: number, data: string): string => `\x1b]${id};${data}\x1b\\`;

  function create(options: ITerminalOptions = {}): void {
    terminal = new Terminal({ theme: {}, ...options });
    replies = [];
    terminal.onData(data => replies.push(data));
  }

  async function write(data: string | Uint8Array): Promise<string[]> {
    replies.length = 0;
    await new Promise<void>(resolve => terminal.write(data, resolve));
    return replies.slice();
  }

  afterEach(() => terminal.dispose());

  it('reports default colors and palette entries without a renderer', async () => {
    create();
    deepStrictEqual(await write('\x1b[5n' + osc(10, '?;?;?') + osc(4, '0;?;1;?;16;?;255;?')), [
      '\x1b[0n',
      osc(10, 'rgb:ffff/ffff/ffff'), osc(11, 'rgb:0000/0000/0000'), osc(12, 'rgb:ffff/ffff/ffff'),
      osc(4, '0;rgb:2e2e/3434/3636'), osc(4, '1;rgb:cccc/0000/0000'),
      osc(4, '16;rgb:0000/0000/0000'), osc(4, '255;rgb:eeee/eeee/eeee')
    ]);
  });

  it('reports constructor theme colors, named ANSI slots and extended ANSI slots', async () => {
    create({ theme: {
      foreground: '#eeeeee', background: '#222222', cursor: '#cccccc', red: '#ff0000',
      brightWhite: '#abcdef', extendedAnsi: ['#123456']
    } });
    deepStrictEqual(await write(osc(10, '?;?;?') + osc(4, '1;?;15;?;16;?')), [
      osc(10, 'rgb:eeee/eeee/eeee'), osc(11, 'rgb:2222/2222/2222'), osc(12, 'rgb:cccc/cccc/cccc'),
      osc(4, '1;rgb:ffff/0000/0000'), osc(4, '15;rgb:abab/cdcd/efef'), osc(4, '16;rgb:1212/3434/5656')
    ]);
  });

  it('sets and restores foreground, background and cursor to the configured theme', async () => {
    create({ theme: { foreground: '#112233', background: '#445566', cursor: '#778899' } });
    deepStrictEqual(await write(osc(10, '#aabbcc;rgb:1/2/3;#123456') + osc(10, '?;?;?')), [
      osc(10, 'rgb:aaaa/bbbb/cccc'), osc(11, 'rgb:1111/2222/3333'), osc(12, 'rgb:1212/3434/5656')
    ]);
    deepStrictEqual(await write('\x1b]110\x07\x1b]111\x07\x1b]112\x07' + osc(10, '?;?;?')), [
      osc(10, 'rgb:1111/2222/3333'), osc(11, 'rgb:4444/5555/6666'), osc(12, 'rgb:7777/8888/9999')
    ]);
  });

  it('sets palette entries and restores individual slots or the whole palette', async () => {
    create({ theme: { red: '#123456', extendedAnsi: ['#abcdef'] } });
    deepStrictEqual(await write(osc(4, '1;#010203;16;rgb:aa/bb/cc;255;#ffffff') + osc(4, '1;?;16;?;255;?')), [
      osc(4, '1;rgb:0101/0202/0303'), osc(4, '16;rgb:aaaa/bbbb/cccc'), osc(4, '255;rgb:ffff/ffff/ffff')
    ]);
    deepStrictEqual(await write('\x1b]104;1\x07' + osc(4, '1;?;255;?')), [
      osc(4, '1;rgb:1212/3434/5656'), osc(4, '255;rgb:ffff/ffff/ffff')
    ]);
    deepStrictEqual(await write('\x1b]104\x07' + osc(4, '16;?;255;?')), [
      osc(4, '16;rgb:abab/cdcd/efef'), osc(4, '255;rgb:eeee/eeee/eeee')
    ]);
  });

  it('updates reset defaults when the theme option changes', async () => {
    create();
    await write(osc(10, '#123456') + osc(4, '1;#abcdef'));
    terminal.options.theme = { foreground: '#654321', red: '#fedcba' };
    deepStrictEqual(await write(osc(10, '?') + osc(4, '1;?')), [
      osc(10, 'rgb:6565/4343/2121'), osc(4, '1;rgb:fefe/dcdc/baba')
    ]);
    await write(osc(10, '#000000') + osc(4, '1;#000000'));
    deepStrictEqual(await write('\x1b]110\x07\x1b]104;1\x07' + osc(10, '?') + osc(4, '1;?')), [
      osc(10, 'rgb:6565/4343/2121'), osc(4, '1;rgb:fefe/dcdc/baba')
    ]);
  });

  it('processes interleaved palette queries and changes in order', async () => {
    create({ theme: { red: '#123456' } });
    deepStrictEqual(await write(osc(4, '1;?;1;#abcdef;1;?')), [
      osc(4, '1;rgb:1212/3434/5656'), osc(4, '1;rgb:abab/cdcd/efef')
    ]);
  });

  it('ignores invalid color specifications and palette indices', async () => {
    create();
    deepStrictEqual(await write(osc(4, '-1;?;256;?') + osc(10, 'invalid') + osc(4, '1;invalid') + osc(10, '?') + osc(4, '1;?')), [
      osc(10, 'rgb:ffff/ffff/ffff'), osc(4, '1;rgb:cccc/0000/0000')
    ]);
  });

  it('uses defaults for unsupported theme color specifications', async () => {
    create({ theme: { foreground: 'invalid', cursor: 'invalid', red: 'invalid' } });
    deepStrictEqual(await write(osc(10, '?') + osc(12, '?') + osc(4, '1;?')), [
      osc(10, 'rgb:ffff/ffff/ffff'), osc(12, 'rgb:ffff/ffff/ffff'), osc(4, '1;rgb:cccc/0000/0000')
    ]);
  });

  it('blends a transparent cursor against the background like the browser theme', async () => {
    create({ theme: { background: '#000000', cursor: '#ff000080' } });
    deepStrictEqual(await write(osc(12, '?')), [osc(12, 'rgb:8080/0000/0000')]);
  });

  it('keeps color changes local to each terminal', async () => {
    create();
    const other = new Terminal();
    const otherReplies: string[] = [];
    other.onData(data => otherReplies.push(data));
    try {
      await write(osc(4, '1;#ffffff'));
      await new Promise<void>(resolve => other.write(osc(4, '1;?'), resolve));
      deepStrictEqual(otherReplies, [osc(4, '1;rgb:cccc/0000/0000')]);
      deepStrictEqual(await write(osc(4, '1;?')), [osc(4, '1;rgb:ffff/ffff/ffff')]);
    } finally {
      other.dispose();
    }
  });

  it('handles split UTF-8 writes and BEL-terminated queries', async () => {
    create();
    deepStrictEqual(await write(new Uint8Array([27, 93, 49, 48, 59])), []);
    deepStrictEqual(await write(new Uint8Array([63, 7])), [osc(10, 'rgb:ffff/ffff/ffff')]);
  });
});

describe('Headless API Tests', function (): void {
  beforeEach(() => {
    // Create default terminal to be used by most tests
    term = new Terminal({ allowProposedApi: true });
  });

  it('Default options', async () => {
    strictEqual(term.cols, 80);
    strictEqual(term.rows, 24);
  });

  it('Proposed API check', async () => {
    term = new Terminal({ allowProposedApi: false });
    throws(() => term.unicode, (error: any) => error.message === 'You must set the allowProposedApi option to true to use proposed API');
  });

  it('write', async () => {
    await writeSync('foo');
    await writeSync('bar');
    await writeSync('文');
    lineEquals(0, 'foobar文');
  });

  it('write with callback', async () => {
    let result: string | undefined;
    await new Promise<void>(r => {
      term.write('foo', () => { result = 'a'; });
      term.write('bar', () => { result += 'b'; });
      term.write('文', () => {
        result += 'c';
        r();
      });
    });
    lineEquals(0, 'foobar文');
    strictEqual(result, 'abc');
  });

  it('write - bytes (UTF8)', async () => {
    await writeSync(new Uint8Array([102, 111, 111])); // foo
    await writeSync(new Uint8Array([98, 97, 114])); // bar
    await writeSync(new Uint8Array([230, 150, 135])); // 文
    lineEquals(0, 'foobar文');
  });

  it('write - bytes (UTF8) with callback', async () => {
    let result: string | undefined;
    await new Promise<void>(r => {
      term.write(new Uint8Array([102, 111, 111]), () => { result = 'A'; }); // foo
      term.write(new Uint8Array([98, 97, 114]), () => { result += 'B'; }); // bar
      term.write(new Uint8Array([230, 150, 135]), () => { // 文
        result += 'C';
        r();
      });
    });
    lineEquals(0, 'foobar文');
    strictEqual(result, 'ABC');
  });

  it('resize after a write yield does not duplicate output or callbacks', async () => {
    await writeSync('> ');
    const callbacks: string[] = [];
    const now = performance.now;
    let time = 0;
    // Exhaust the write time budget after the echo, before the command output.
    performance.now = () => time += 20;
    try {
      await new Promise<void>(resolve => {
        const listener = term.onWriteParsed(() => {
          listener.dispose();
          term.resize(40, 10);
          resolve();
        });
        term.write('git status', () => { callbacks.push('echo'); });
        term.write('\r\nOn branch main\r\n', () => { callbacks.push('output'); });
      });
    } finally {
      performance.now = now;
    }
    lineEquals(0, '> git status');
    lineEquals(1, 'On branch main');
    deepStrictEqual(callbacks, ['echo', 'output']);
    await writeSync('> ');
    lineEquals(2, '> ');
  });

  it('keeps the cursor and writes in the viewport when narrowing without scrollback', async () => {
    term = new Terminal({ cols: 8, rows: 4, scrollback: 0, allowProposedApi: true });
    await writeSync('abcdef\r\nuvwxyz\r\n');
    term.resize(3, 4);

    const buffer = term.buffer.active;
    strictEqual(buffer.baseY, 0);
    strictEqual(buffer.viewportY, 0);
    strictEqual(buffer.length, term.rows);
    strictEqual(buffer.cursorY, 3);

    await writeSync('one\r\ntwo');
    lineEquals(2, 'one');
    lineEquals(3, 'two');
  });

  describe('parser', () => {
    it('should pause queued UTF8 writes before falling through to a built-in CSI handler', async () => {
      let resume!: (handled: boolean) => void;
      const paused = new Promise<boolean>(resolve => { resume = resolve; });
      let onHandlerEntered!: () => void;
      const handlerEntered = new Promise<void>(resolve => { onHandlerEntered = resolve; });
      const calls: (number | number[])[][] = [];
      const callbacks: string[] = [];
      const disposable = term.parser.registerCsiHandler({ final: 'H' }, params => {
        calls.push(params);
        onHandlerEntered();
        return paused;
      });
      const input = new TextEncoder().encode('A\x1b[2;3HX文Z');
      // Split 文 after its first UTF-8 byte.
      const split = input.length - 3;
      const written = new Promise<void>(resolve => {
        term.write(input.subarray(0, split), () => { callbacks.push('A'); });
        term.write(input.subarray(split), () => { callbacks.push('B'); resolve(); });
      });

      try {
        await handlerEntered;
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        deepStrictEqual(calls, [[2, 3]]);
        deepStrictEqual(callbacks, []);
        lineEquals(0, 'A');
        lineEquals(1, '');
        strictEqual(term.buffer.active.cursorX, 1);
        strictEqual(term.buffer.active.cursorY, 0);

        resume(false);
        await written;
        deepStrictEqual(calls, [[2, 3]]);
        deepStrictEqual(callbacks, ['A', 'B']);
        lineEquals(0, 'A');
        lineEquals(1, '  X文Z');
        strictEqual(term.buffer.active.cursorX, 6);
        strictEqual(term.buffer.active.cursorY, 1);
      } finally {
        resume(false);
        disposable.dispose();
        term.dispose();
      }
    });

    it('should suppress built-in SGR when a custom CSI handler returns true', async () => {
      const calls: (number | number[])[][] = [];
      const disposable = term.parser.registerCsiHandler({ final: 'm' }, params => {
        calls.push(params);
        return true;
      });

      try {
        await writeSync('\x1b[31mA');
        deepStrictEqual(calls, [[31]]);
        strictEqual(term.buffer.active.getLine(0)!.getCell(0)!.isFgDefault(), true);

        disposable.dispose();
        await writeSync('\x1b[31mB');
        deepStrictEqual(calls, [[31]]);
        lineEquals(0, 'AB');
        strictEqual(term.buffer.active.getLine(0)!.getCell(1)!.isFgPalette(), true);
        strictEqual(term.buffer.active.getLine(0)!.getCell(1)!.getFgColor(), 1);
      } finally {
        disposable.dispose();
        term.dispose();
      }
    });

    for (const { name, sequence, register } of [
      {
        name: 'OSC', sequence: '\x1b]1234;payload\x07',
        register: (handler: () => Promise<boolean>) => term.parser.registerOscHandler(1234, handler)
      },
      {
        name: 'DCS', sequence: '\x1bP1;2+qpayload\x1b\\',
        register: (handler: () => Promise<boolean>) => term.parser.registerDcsHandler({ intermediates: '+', final: 'q' }, handler)
      },
      {
        name: 'ESC', sequence: '\x1b(Z',
        register: (handler: () => Promise<boolean>) => term.parser.registerEscHandler({ intermediates: '(', final: 'Z' }, handler)
      },
      {
        name: 'APC', sequence: '\x1b_Xpayload\x1b\\',
        register: (handler: () => Promise<boolean>) => term.parser.registerApcHandler({ final: 'X' }, handler)
      }
    ]) {
      it(`should await an async ${name} handler before processing following input`, async () => {
        let calls = 0;
        let lineWhilePaused: string | undefined;
        const disposable = register(async () => {
          calls++;
          await Promise.resolve();
          lineWhilePaused = term.buffer.active.getLine(0)!.translateToString(true);
          return true;
        });

        try {
          await writeSync(`A${sequence}B`);
          strictEqual(calls, 1);
          strictEqual(lineWhilePaused, 'A');
          lineEquals(0, 'AB');
        } finally {
          disposable.dispose();
          term.dispose();
        }
      });
    }
  });

  it('writeln', async () => {
    await writelnSync('foo');
    await writelnSync('bar');
    await writelnSync('文');
    lineEquals(0, 'foo');
    lineEquals(1, 'bar');
    lineEquals(2, '文');
  });

  it('writeln with callback', async () => {
    let result: string | undefined;
    await new Promise<void>(r => {
      term.writeln('foo', () => { result = '1'; });
      term.writeln('bar', () => { result += '2'; });
      term.writeln('文', () => {
        result += '3';
        r();
      });
    });
    lineEquals(0, 'foo');
    lineEquals(1, 'bar');
    lineEquals(2, '文');
    strictEqual(result, '123');
  });

  it('writeln - bytes (UTF8)', async () => {
    await writelnSync(new Uint8Array([102, 111, 111]));
    await writelnSync(new Uint8Array([98, 97, 114]));
    await writelnSync(new Uint8Array([230, 150, 135]));
    lineEquals(0, 'foo');
    lineEquals(1, 'bar');
    lineEquals(2, '文');
  });

  it('clear', async () => {
    term = new Terminal({ rows: 5, allowProposedApi: true });
    for (let i = 0; i < 10; i++) {
      await writeSync('\n\rtest' + i);
    }
    term.clear();
    strictEqual(term.buffer.active.length, 5);
    lineEquals(0, 'test9');
    for (let i = 1; i < 5; i++) {
      lineEquals(i, '');
    }
  });

  it('clear disposes markers', async () => {
    term = new Terminal({ rows: 5, allowProposedApi: true });
    for (let i = 0; i < 10; i++) {
      await writeSync('\n\rtest' + i);
    }
    const markers = [
      term.registerMarker(1),
      term.registerMarker(2),
      term.registerMarker(3),
      term.registerMarker(4)
    ];
    let disposeCount = 0;
    for (const marker of markers) {
      marker.onDispose(() => disposeCount++);
    }
    term.clear();
    strictEqual(disposeCount, markers.length);
    for (const marker of markers) {
      strictEqual(marker.isDisposed, true);
    }
    strictEqual(term.markers.length, 0);
  });

  describe('options', () => {
    const termOptions = {
      cols: 80,
      rows: 24
    };

    beforeEach(async () => {
      term = new Terminal(termOptions);
    });
    it('get options', () => {
      const options: ITerminalOptions = term.options;
      strictEqual(options.lineHeight, 1);
      strictEqual(options.cursorWidth, 1);
    });
    it('set options', async () => {
      term.options.scrollback = 1;
      strictEqual(term.options.scrollback, 1);
      term.options= {
        fontSize: 12,
        fontFamily: 'Arial'
      };
      strictEqual(term.options.fontSize, 12);
      strictEqual(term.options.fontFamily, 'Arial');
    });
  });


  describe('loadAddon', () => {
    it('constructor', async () => {
      term = new Terminal({ cols: 5 });
      let cols = 0;
      term.loadAddon({
        activate: (t) => cols = t.cols,
        dispose: () => { }
      });
      strictEqual(cols, 5);
    });

    it('dispose (addon)', async () => {
      let disposeCalled = false;
      const addon = {
        activate: () => { },
        dispose: () => disposeCalled = true
      };
      term.loadAddon(addon);
      strictEqual(disposeCalled, false);
      addon.dispose();
      strictEqual(disposeCalled, true);
    });

    it('dispose (terminal)', async () => {
      let disposeCalled = false;
      term.loadAddon({
        activate: () => { },
        dispose: () => disposeCalled = true
      });
      strictEqual(disposeCalled, false);
      term.dispose();
      strictEqual(disposeCalled, true);
    });
  });

  describe('Events', () => {
    it('onCursorMove', async () => {
      let callCount = 0;
      term.onCursorMove(e => callCount++);
      await writeSync('foo');
      strictEqual(callCount, 1);
      await writeSync('bar');
      strictEqual(callCount, 2);
    });

    it('onData', async () => {
      const calls: string[] = [];
      term.onData(e => calls.push(e));
      await writeSync('\x1b[5n'); // DSR Status Report
      deepStrictEqual(calls, ['\x1b[0n']);
    });

    it('onLineFeed', async () => {
      let callCount = 0;
      term.onLineFeed(() => callCount++);
      await writelnSync('foo');
      strictEqual(callCount, 1);
      await writelnSync('bar');
      strictEqual(callCount, 2);
    });

    it('onRender', async () => {
      const calls: { start: number, end: number }[] = [];
      term.onRender(e => calls.push(e));
      await writeSync('foo');
      deepStrictEqual(calls, [{ start: 0, end: 0 }]);
      await writeSync('\n\nbar');
      deepStrictEqual(calls, [{ start: 0, end: 0 }, { start: 0, end: 2 }]);
    });

    it('onScroll', async () => {
      term = new Terminal({ rows: 5 });
      const calls: number[] = [];
      term.onScroll(e => calls.push(e));
      for (let i = 0; i < 4; i++) {
        await writelnSync('foo');
      }
      deepStrictEqual(calls, []);
      await writelnSync('bar');
      deepStrictEqual(calls, [1]);
      await writelnSync('baz');
      deepStrictEqual(calls, [1, 2]);
    });

    it('onResize', async () => {
      const calls: [number, number][] = [];
      term.onResize(e => calls.push([e.cols, e.rows]));
      deepStrictEqual(calls, []);
      term.resize(10, 5);
      deepStrictEqual(calls, [[10, 5]]);
      term.resize(20, 15);
      deepStrictEqual(calls, [[10, 5], [20, 15]]);
    });

    it('onTitleChange', async () => {
      const calls: string[] = [];
      term.onTitleChange(e => calls.push(e));
      deepStrictEqual(calls, []);
      await writeSync('\x1b]2;foo\x9c');
      deepStrictEqual(calls, ['foo']);
    });

    it('onBell', async () => {
      const calls: boolean[] = [];
      term.onBell(() => calls.push(true));
      deepStrictEqual(calls, []);
      await writeSync('\x07');
      deepStrictEqual(calls, [true]);
    });
  });

  describe('buffer', () => {
    it('cursorX, cursorY', async () => {
      term = new Terminal({ rows: 5, cols: 5, allowProposedApi: true });
      strictEqual(term.buffer.active.cursorX, 0);
      strictEqual(term.buffer.active.cursorY, 0);
      await writeSync('foo');
      strictEqual(term.buffer.active.cursorX, 3);
      strictEqual(term.buffer.active.cursorY, 0);
      await writeSync('\n');
      strictEqual(term.buffer.active.cursorX, 3);
      strictEqual(term.buffer.active.cursorY, 1);
      await writeSync('\r');
      strictEqual(term.buffer.active.cursorX, 0);
      strictEqual(term.buffer.active.cursorY, 1);
      await writeSync('abcde');
      strictEqual(term.buffer.active.cursorX, 5);
      strictEqual(term.buffer.active.cursorY, 1);
      await writeSync('\n\r\n\n\n\n\n');
      strictEqual(term.buffer.active.cursorX, 0);
      strictEqual(term.buffer.active.cursorY, 4);
    });

    it('viewportY', async () => {
      term = new Terminal({ rows: 5, allowProposedApi: true });
      strictEqual(term.buffer.active.viewportY, 0);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.viewportY, 0);
      await writeSync('\n');
      strictEqual(term.buffer.active.viewportY, 1);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.viewportY, 5);
      term.scrollLines(-1);
      strictEqual(term.buffer.active.viewportY, 4);
      term.scrollToTop();
      strictEqual(term.buffer.active.viewportY, 0);
    });

    it('baseY', async () => {
      term = new Terminal({ rows: 5, allowProposedApi: true });
      strictEqual(term.buffer.active.baseY, 0);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.baseY, 0);
      await writeSync('\n');
      strictEqual(term.buffer.active.baseY, 1);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.baseY, 5);
      term.scrollLines(-1);
      strictEqual(term.buffer.active.baseY, 5);
      term.scrollToTop();
      strictEqual(term.buffer.active.baseY, 5);
    });

    it('length', async () => {
      term = new Terminal({ rows: 5, allowProposedApi: true });
      strictEqual(term.buffer.active.length, 5);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.length, 5);
      await writeSync('\n');
      strictEqual(term.buffer.active.length, 6);
      await writeSync('\n\n\n\n');
      strictEqual(term.buffer.active.length, 10);
    });

    describe('getLine', () => {
      it('invalid index', async () => {
        term = new Terminal({ rows: 5, allowProposedApi: true });
        strictEqual(term.buffer.active.getLine(-1), undefined);
        strictEqual(term.buffer.active.getLine(5), undefined);
      });

      it('isWrapped', async () => {
        term = new Terminal({ cols: 5, allowProposedApi: true });
        strictEqual(term.buffer.active.getLine(0)!.isWrapped, false);
        strictEqual(term.buffer.active.getLine(1)!.isWrapped, false);
        await writeSync('abcde');
        strictEqual(term.buffer.active.getLine(0)!.isWrapped, false);
        strictEqual(term.buffer.active.getLine(1)!.isWrapped, false);
        await writeSync('f');
        strictEqual(term.buffer.active.getLine(0)!.isWrapped, false);
        strictEqual(term.buffer.active.getLine(1)!.isWrapped, true);
      });

      it('translateToString', async () => {
        term = new Terminal({ cols: 5, allowProposedApi: true });
        strictEqual(term.buffer.active.getLine(0)!.translateToString(), '     ');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(true), '');
        await writeSync('foo');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(), 'foo  ');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(true), 'foo');
        await writeSync('bar');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(), 'fooba');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(true), 'fooba');
        strictEqual(term.buffer.active.getLine(1)!.translateToString(true), 'r');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(false, 1), 'ooba');
        strictEqual(term.buffer.active.getLine(0)!.translateToString(false, 1, 3), 'oo');
      });

      it('getCell', async () => {
        term = new Terminal({ cols: 5, allowProposedApi: true });
        strictEqual(term.buffer.active.getLine(0)!.getCell(-1), undefined);
        strictEqual(term.buffer.active.getLine(0)!.getCell(5), undefined);
        strictEqual(term.buffer.active.getLine(0)!.getCell(0)!.getChars(), '');
        strictEqual(term.buffer.active.getLine(0)!.getCell(0)!.getWidth(), 1);
        await writeSync('a文');
        strictEqual(term.buffer.active.getLine(0)!.getCell(0)!.getChars(), 'a');
        strictEqual(term.buffer.active.getLine(0)!.getCell(0)!.getWidth(), 1);
        strictEqual(term.buffer.active.getLine(0)!.getCell(1)!.getChars(), '文');
        strictEqual(term.buffer.active.getLine(0)!.getCell(1)!.getWidth(), 2);
        strictEqual(term.buffer.active.getLine(0)!.getCell(2)!.getChars(), '');
        strictEqual(term.buffer.active.getLine(0)!.getCell(2)!.getWidth(), 0);
      });
    });

    it('active, normal, alternate', async () => {
      term = new Terminal({ cols: 5, allowProposedApi: true });
      strictEqual(term.buffer.active.type, 'normal');
      strictEqual(term.buffer.normal.type, 'normal');
      strictEqual(term.buffer.alternate.type, 'alternate');

      await writeSync('norm ');
      strictEqual(term.buffer.active.getLine(0)!.translateToString(), 'norm ');
      strictEqual(term.buffer.normal.getLine(0)!.translateToString(), 'norm ');
      strictEqual(term.buffer.alternate.getLine(0), undefined);

      await writeSync('\x1b[?47h\r'); // use alternate screen buffer
      strictEqual(term.buffer.active.type, 'alternate');
      strictEqual(term.buffer.normal.type, 'normal');
      strictEqual(term.buffer.alternate.type, 'alternate');

      strictEqual(term.buffer.active.getLine(0)!.translateToString(), '     ');
      await writeSync('alt  ');
      strictEqual(term.buffer.active.getLine(0)!.translateToString(), 'alt  ');
      strictEqual(term.buffer.normal.getLine(0)!.translateToString(), 'norm ');
      strictEqual(term.buffer.alternate.getLine(0)!.translateToString(), 'alt  ');

      await writeSync('\x1b[?47l\r'); // use normal screen buffer
      strictEqual(term.buffer.active.type, 'normal');
      strictEqual(term.buffer.normal.type, 'normal');
      strictEqual(term.buffer.alternate.type, 'alternate');

      strictEqual(term.buffer.active.getLine(0)!.translateToString(), 'norm ');
      strictEqual(term.buffer.normal.getLine(0)!.translateToString(), 'norm ');
      strictEqual(term.buffer.alternate.getLine(0), undefined);
    });

    it('registerMarker on alternate buffer', async () => {
      term = new Terminal({ cols: 5, allowProposedApi: true });
      await writeSync('\x1b[?47h');
      const marker = term.registerMarker(0);
      strictEqual(term.buffer.active.type, 'alternate');
      strictEqual(term.markers.length, 1);
      strictEqual(term.markers[0], marker);
    });
  });

  describe('parser', () => {
    it('isInSequence', async () => {
      strictEqual(term.parser.isInSequence, false);
      for (const [data, isInSequence] of [
        ['ab\x1b', true],
        ['[3', true],
        ['1mc', false],
        ['\x1b]0;title', true],
        ['\x07', false],
        ['\x1bP1$q', true],
        ['m\x1b\\', false],
        ['\x1b_Gdata', true],
        ['\x1b\\', false],
        ['\x1b[1$1', true],
        ['m', false],
        ['\x1bXsos', true],
        ['\x1b\\', false],
        ['\x1b]0;t\x1b', true],
        ['\\', false],
        ['\x1b[3\x18', false]
      ] as const) {
        await writeSync(data);
        strictEqual(term.parser.isInSequence, isInSequence, JSON.stringify(data));
      }
    });
  });

  describe('modes', () => {
    it('defaults', () => {
      deepStrictEqual(term.modes, {
        applicationCursorKeysMode: false,
        applicationKeypadMode: false,
        bracketedPasteMode: false,
        insertMode: false,
        mouseEncodingMode: 'default',
        mouseTrackingMode: 'none',
        originMode: false,
        reverseWraparoundMode: false,
        sendFocusMode: false,
        showCursor: true,
        synchronizedOutputMode: false,
        win32InputMode: false,
        wraparoundMode: true
      });
    });
    it('applicationCursorKeysMode', async () => {
      await writeSync('\x1b[?1h');
      strictEqual(term.modes.applicationCursorKeysMode, true);
      await writeSync('\x1b[?1l');
      strictEqual(term.modes.applicationCursorKeysMode, false);
    });
    it('applicationKeypadMode', async () => {
      await writeSync('\x1b[?66h');
      strictEqual(term.modes.applicationKeypadMode, true);
      await writeSync('\x1b[?66l');
      strictEqual(term.modes.applicationKeypadMode, false);
    });
    it('bracketedPasteMode', async () => {
      await writeSync('\x1b[?2004h');
      strictEqual(term.modes.bracketedPasteMode, true);
      await writeSync('\x1b[?2004l');
      strictEqual(term.modes.bracketedPasteMode, false);
    });
    it('insertMode', async () => {
      await writeSync('\x1b[4h');
      strictEqual(term.modes.insertMode, true);
      await writeSync('\x1b[4l');
      strictEqual(term.modes.insertMode, false);
    });
    it('mouseEncodingMode', async () => {
      await writeSync('\x1b[?1006h');
      strictEqual(term.modes.mouseEncodingMode, 'sgr');
      await writeSync('\x1b[?1006l');
      strictEqual(term.modes.mouseEncodingMode, 'default');
      await writeSync('\x1b[?1016h');
      strictEqual(term.modes.mouseEncodingMode, 'sgr-pixels');
      await writeSync('\x1b[?1016l');
      strictEqual(term.modes.mouseEncodingMode, 'default');
    });
    it('mouseTrackingMode', async () => {
      await writeSync('\x1b[?9h');
      strictEqual(term.modes.mouseTrackingMode, 'x10');
      await writeSync('\x1b[?9l');
      strictEqual(term.modes.mouseTrackingMode, 'none');
      await writeSync('\x1b[?1000h');
      strictEqual(term.modes.mouseTrackingMode, 'vt200');
      await writeSync('\x1b[?1000l');
      strictEqual(term.modes.mouseTrackingMode, 'none');
      await writeSync('\x1b[?1002h');
      strictEqual(term.modes.mouseTrackingMode, 'drag');
      await writeSync('\x1b[?1002l');
      strictEqual(term.modes.mouseTrackingMode, 'none');
      await writeSync('\x1b[?1003h');
      strictEqual(term.modes.mouseTrackingMode, 'any');
      await writeSync('\x1b[?1003l');
      strictEqual(term.modes.mouseTrackingMode, 'none');
    });
    it('originMode', async () => {
      await writeSync('\x1b[?6h');
      strictEqual(term.modes.originMode, true);
      await writeSync('\x1b[?6l');
      strictEqual(term.modes.originMode, false);
    });
    it('reverseWraparoundMode', async () => {
      await writeSync('\x1b[?45h');
      strictEqual(term.modes.reverseWraparoundMode, true);
      await writeSync('\x1b[?45l');
      strictEqual(term.modes.reverseWraparoundMode, false);
    });
    it('sendFocusMode', async () => {
      await writeSync('\x1b[?1004h');
      strictEqual(term.modes.sendFocusMode, true);
      await writeSync('\x1b[?1004l');
      strictEqual(term.modes.sendFocusMode, false);
    });
    it('wraparoundMode', async () => {
      await writeSync('\x1b[?7h');
      strictEqual(term.modes.wraparoundMode, true);
      await writeSync('\x1b[?7l');
      strictEqual(term.modes.wraparoundMode, false);
    });
  });

  it('dispose', async () => {
    term.dispose();
    strictEqual((term as any)._core._store.isDisposed, true);
  });
});

describe('DECRQSS SGR reports', () => {
  let terminal: Terminal;
  let replies: string[];
  const query = '\x1bP$qm\x1b\\';

  beforeEach(() => {
    terminal = new Terminal({ allowProposedApi: true });
    replies = [];
    terminal.onData(data => replies.push(data));
  });

  afterEach(() => terminal.dispose());

  const cases = [
    ['default', '0', '0'],
    ['rendition flags', '1;2;3;5;7;8;9;53', '0;1;2;3;5;7;8;9;53'],
    ['single underline', '4', '0;4'],
    ['double underline', '4:2', '0;21'],
    ['curly underline', '4:3', '0;4:3'],
    ['dotted underline', '4:4', '0;4:4'],
    ['dashed underline', '4:5', '0;4:5'],
    ['normal palette', '31;44', '0;31;44'],
    ['bright palette', '93;106', '0;93;106'],
    ['indexed colors', '38;5;123;48;5;234', '0;38:5:123;48:5:234'],
    ['RGB colors', '38;2;1;2;3;48;2;254;128;0', '0;38:2::1:2:3;48:2::254:128:0'],
    ['indexed underline color', '4:3;58;5;123', '0;4:3;58:5:123'],
    ['RGB underline color', '4:2;58:2::1:2:3', '0;21;58:2::1:2:3'],
    ['inactive underline color', '58;5;123', '0;58:5:123'],
    ['SGR 0 resets underline color', '4;31;58;5;123;0;4;31', '0;4;31'],
    ['reset attributes', '1;3;4;31;44;0', '0']
  ];

  for (const [name, sgr, expected] of cases) {
    it(`reports ${name}`, async () => {
      await new Promise<void>(resolve => terminal.write(`\x1b[${sgr}m${query}`, resolve));
      deepStrictEqual(replies, [`\x1bP1$r${expected}m\x1b\\`]);
    });
  }

  it('reports every normal and bright palette color', async () => {
    for (let index = 0; index < 16; index++) {
      const fg = index < 8 ? 30 + index : 90 + index - 8;
      const bg = index < 8 ? 40 + index : 100 + index - 8;
      replies.length = 0;
      await new Promise<void>(resolve => terminal.write(`\x1b[0;${fg};${bg}m${query}`, resolve));
      deepStrictEqual(replies, [`\x1bP1$r0;${fg};${bg}m\x1b\\`]);
    }
  });

  it('reports attributes without changing the current rendition', async () => {
    await new Promise<void>(resolve => terminal.write('\x1b[1;4:3;38;2;1;2;3;58;5;123mA' + query + 'B', resolve));
    const line = terminal.buffer.active.getLine(0)!;
    strictEqual(line.translateToString(true), 'AB');
    strictEqual(line.getCell(0)!.attributesEquals(line.getCell(1)!), true);
  });

  it('does not report a hyperlink render hint or close the active link', async () => {
    await new Promise<void>(resolve => terminal.write('\x1b[4:3m\x1b]8;;https://example.com\x1b\\A' + query + 'B', resolve));
    deepStrictEqual(replies, ['\x1bP1$r0;4:3m\x1b\\']);
    const line = terminal.buffer.active.getLine(0)!;
    ok((line.getCell(1)! as unknown as ICellData).extended.urlId);
    strictEqual(line.getCell(0)!.attributesEquals(line.getCell(1)!), true);
  });

  it('round-trips the reported rendition and pending underline color', async () => {
    for (const [, sgr] of cases) {
      terminal.reset();
      replies.length = 0;
      const restored = new Terminal({ allowProposedApi: true });
      try {
        await new Promise<void>(resolve => terminal.write(`\x1b[${sgr}m${query}A\x1b[4mB`, resolve));
        const reported = replies[0].slice('\x1bP1$r'.length, -'\x1b\\'.length);
        await new Promise<void>(resolve => restored.write(`\x1b[${reported}A\x1b[4mB`, resolve));
        for (const col of [0, 1]) {
          const original = terminal.buffer.active.getLine(0)!.getCell(col)!;
          strictEqual(original.attributesEquals(restored.buffer.active.getLine(0)!.getCell(col)!), true, sgr);
        }
      } finally {
        restored.dispose();
      }
    }
  });
});

function writeSync(text: string | Uint8Array): Promise<void> {
  return new Promise<void>(r => term.write(text, r));
}

function writelnSync(text: string | Uint8Array): Promise<void> {
  return new Promise<void>(r => term.writeln(text, r));
}

function lineEquals(index: number, text: string): void {
  strictEqual(term.buffer.active.getLine(index)!.translateToString(true), text);
}

import { DrivenSource } from './driven-source';
import { DrivenWindows } from './driven-windows';
import { FakeAudio } from './fake-audio';
import { FakeTransport } from './fake-transport';
import { withNavigator } from './navigator';

describe('test harness doubles', () => {
  describe('FakeAudio', () => {
    afterEach(() => {
      FakeAudio.restore();
    });

    it('restores the original global Audio even after a double install, and ignores restore when inactive', () => {
      const original = (globalThis as unknown as { Audio: unknown }).Audio;

      FakeAudio.restore();
      expect((globalThis as unknown as { Audio: unknown }).Audio).toBe(
        original,
      );

      FakeAudio.install();
      FakeAudio.install();
      expect((globalThis as unknown as { Audio: unknown }).Audio).toBe(
        FakeAudio,
      );

      FakeAudio.restore();
      expect((globalThis as unknown as { Audio: unknown }).Audio).toBe(
        original,
      );

      FakeAudio.restore();
      expect((globalThis as unknown as { Audio: unknown }).Audio).toBe(
        original,
      );
    });

    it('throws RangeError when volume is set outside [0, 1] or to a non-finite number', () => {
      const audio = new FakeAudio('test.mp3');

      audio.volume = 0;
      expect(audio.volume).toBe(0);
      audio.volume = 0.5;
      expect(audio.volume).toBe(0.5);
      audio.volume = 1;
      expect(audio.volume).toBe(1);

      for (const invalid of [
        -0.01,
        1.01,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        expect(() => {
          audio.volume = invalid;
        }).toThrow(RangeError);
      }
      expect(audio.volume).toBe(1);
    });
  });

  describe('withNavigator', () => {
    it('keeps the stubbed navigator across await boundaries and restores it after resolution', async () => {
      const original = globalThis.navigator;
      const stub = { mediaSession: { marker: 'async-resolve' } };

      const result = await withNavigator(stub, async () => {
        expect(globalThis.navigator).toBe(stub);
        await Promise.resolve();
        expect(globalThis.navigator).toBe(stub);
        return 'ok';
      });

      expect(result).toBe('ok');
      expect(globalThis.navigator).toBe(original);
    });

    it('restores the original navigator when an async callback rejects', async () => {
      const original = globalThis.navigator;
      const stub = { mediaSession: { marker: 'async-reject' } };

      await expect(
        withNavigator(stub, async () => {
          await Promise.resolve();
          expect(globalThis.navigator).toBe(stub);
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');

      expect(globalThis.navigator).toBe(original);
    });
  });

  describe('DrivenSource and DrivenWindows', () => {
    it('keeps DrivenSource.subscribers equal to active unique listeners across duplicate subscribe and unsubscribe', () => {
      const source = new DrivenSource();
      const listener = () => {};

      const unsub1 = source.subscribe(listener);
      const unsub2 = source.subscribe(listener);
      expect(source.subscribers).toBe(1);

      unsub1();
      expect(source.subscribers).toBe(0);

      unsub1();
      unsub2();
      expect(source.subscribers).toBe(0);
    });

    it('keeps DrivenWindows.subscribers equal to active unique listeners across duplicate subscribe and unsubscribe', () => {
      const windows = new DrivenWindows();
      const listener = () => {};

      const unsub1 = windows.subscribe(listener);
      const unsub2 = windows.subscribe(listener);
      expect(windows.subscribers).toBe(1);

      unsub1();
      expect(windows.subscribers).toBe(0);

      unsub1();
      unsub2();
      expect(windows.subscribers).toBe(0);
    });
  });

  describe('FakeTransport', () => {
    it('throws when fetch is called on an empty queue by default', () => {
      const transport = new FakeTransport();

      expect(() =>
        transport.fetch({
          via: 'library',
          url: 'https://example.com/stream',
          source: 'icy',
        }),
      ).toThrow(/empty answer queue/);
    });

    it('returns a pending promise on an empty queue in silent mode', async () => {
      const transport = new FakeTransport({ silent: true });
      const settled = vi.fn();

      void transport
        .fetch({
          via: 'library',
          url: 'https://example.com/stream',
          source: 'icy',
        })
        .then(settled);
      await Promise.resolve();

      expect(settled).not.toHaveBeenCalled();
    });
  });
});

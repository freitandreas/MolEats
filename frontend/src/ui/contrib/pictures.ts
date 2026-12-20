import { write } from '../../data/write';
import type { ImportPicture } from '../../domain/menuImport';
import { errorText } from '../../errors';
import { t, tn } from '../../i18n';
import type { WriteResult } from '../../types';
import { showNotice } from '../notice';
import { pictureJobs } from '../place/state';

type Args = { pictures?: ImportPicture[]; wiki?: string; scan?: boolean };

/** Imports per place run one after another (the dish pictures wait for the website scan). */
const queues = new Map<string, Promise<unknown>>();

function setRunning(placeId: string, on: boolean) {
  const next = new Set(pictureJobs.value);
  if (on) next.add(placeId);
  else next.delete(placeId);
  pictureJobs.value = next;
}

/**
 * Pictures from the web for a place and its dishes (server action place.importPictures): the links
 * from an AI answer, the Wikipedia article's picture and a scan of the restaurant's website. Runs in
 * the background: the pictures appear on the place page when the server is done (10–40 s).
 * `quiet`: no message when nothing was found or the lookup failed (automatic imports).
 */
export function importPictures(placeId: string, args: Args, opts: { quiet?: boolean } = {}): Promise<number> {
  const before = queues.get(placeId) ?? Promise.resolve();
  const run = before.then(() => runImport(placeId, args, opts));
  const tail = run.catch(() => 0);
  queues.set(placeId, tail);
  setRunning(placeId, true);
  void tail.then(() => {
    if (queues.get(placeId) !== tail) return; // another import was queued meanwhile
    queues.delete(placeId);
    setRunning(placeId, false);
  });
  return tail;
}

async function runImport(placeId: string, args: Args, opts: { quiet?: boolean }): Promise<number> {
  try {
    const res = await write<WriteResult & { added?: number }>(
      'place.importPictures',
      { placeId, pictures: args.pictures?.length ? args.pictures : undefined, wiki: args.wiki || undefined, scan: args.scan ?? true },
      180_000,
    );
    const added = res.added ?? 0;
    if (added) showNotice(tn('pictures.added', added));
    else if (!opts.quiet) showNotice(t('pictures.none'));
    return added;
  } catch (e) {
    if (!opts.quiet) showNotice(errorText(e), 'error');
    return 0;
  }
}

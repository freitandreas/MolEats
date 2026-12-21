import { describe, expect, it } from 'vitest';
import { notesFor, unread, type NoteData } from './domain/notifications';

const at = (d: number) => `2026-12-${String(d).padStart(2, '0')}T10:00:00.000Z`;
const data = (): NoteData => ({
  places: [
    { id: 'pho', name: 'Pho Bar', createdBy: 'ann', createdAt: at(1) },
    { id: 'tasca', name: 'Tasca', createdBy: 'bob', createdAt: at(10) },
    { id: 'gone', name: 'Gone', createdBy: 'bob', createdAt: at(11), deleted: true },
    { id: 'seed', name: 'From the starting list', createdBy: '', createdAt: at(11) },
  ],
  recipes: [
    { id: 'dal', title: { en: 'Dal' }, createdBy: 'ann', createdAt: at(2) },
    { id: 'dal-2', title: { en: 'Dal with spinach' }, createdBy: 'bob', createdAt: at(12), parentId: 'dal' },
    { id: 'soup', title: { en: 'Soup' }, createdBy: 'cem', createdAt: at(13) },
  ],
  menus: [
    { id: 'm1', placeId: 'pho', createdBy: 'ann', createdAt: at(3) },
    { id: 'm2', placeId: 'tasca', createdBy: 'cem', createdAt: at(14) },
  ],
  comments: [
    { id: 'c1', targetType: 'place', targetId: 'pho', kind: 'comment', text: 'Great broth', createdBy: 'bob', createdAt: at(5) },
    { id: 'c2', targetType: 'place', targetId: 'tasca', kind: 'comment', text: 'Lovely', createdBy: 'ann', createdAt: at(6) },
    { id: 'c3', targetType: 'place', targetId: 'tasca', parentId: 'c2', kind: 'comment', text: 'Agreed!', createdBy: 'cem', createdAt: at(7) },
    { id: 'c4', targetType: 'recipe', targetId: 'dal', kind: 'variation', data: { recipeId: 'dal-2' }, createdBy: 'bob', createdAt: at(12) },
    { id: 'c5', targetType: 'dish', targetId: 'pho.pho-bo', kind: 'comment', text: 'Ask for extra herbs', createdBy: 'cem', createdAt: at(8) },
    { id: 'c6', targetType: 'place', targetId: 'pho', kind: 'comment', text: 'Mine', createdBy: 'ann', createdAt: at(9) },
    { id: 'c7', targetType: 'place', targetId: 'pho', kind: 'comment', text: 'Deleted', createdBy: 'bob', createdAt: at(9), deleted: true },
    { id: 'c8', targetType: 'place', targetId: 'pho', kind: 'comment', text: 'Not sent yet', createdBy: 'bob', createdAt: at(9), pending: true },
  ],
  ratings: [
    { id: 'r1', targetType: 'recipe', targetId: 'dal', userId: 'cem', overall: 4, createdAt: at(4) },
    { id: 'r2', targetType: 'place', targetId: 'pho', userId: 'ann', overall: 5, createdAt: at(4) },
    { id: 'r3', targetType: 'place', targetId: 'tasca', userId: 'cem', overall: 3, createdAt: at(4) },
  ],
});

describe('notification centre', () => {
  it('collects what happened on the member’s contributions and what is new', () => {
    const notes = notesFor('ann', data(), '');
    expect(notes.map((n) => n.id)).toEqual([
      'menu:m2', 'recipe:soup', 'variation:c4', 'place:tasca', 'comment:c5', 'reply:c3', 'comment:c1', 'rating:r1',
    ]);
    const byId = Object.fromEntries(notes.map((n) => [n.id, n]));
    expect(byId['variation:c4']).toMatchObject({ personal: true, recipeId: 'dal-2', actorId: 'bob', targetType: 'recipe', targetId: 'dal' });
    expect(byId['reply:c3']).toMatchObject({ personal: true, text: 'Agreed!', targetId: 'tasca' });
    expect(byId['comment:c5']).toMatchObject({ personal: true, targetType: 'dish' }); // a dish of their restaurant
    expect(byId['rating:r1']).toMatchObject({ stars: 4, actorId: 'cem' });
    expect(byId['menu:m2']).toMatchObject({ personal: false, targetType: 'place', targetId: 'tasca' });
    expect(notes.some((n) => n.id === 'recipe:dal-2')).toBe(false); // the variation of their recipe is told once, as personal
  });

  it('leaves out their own doings, deleted and unsent rows, and what is older', () => {
    const notes = notesFor('bob', data(), at(6));
    // Cem's reply on Bob's restaurant counts; Ann's comment (at 6) and Bob's own rows do not
    expect(notes.map((n) => n.id)).toEqual(['menu:m2', 'recipe:soup', 'comment:c3']);
    expect(notesFor('ann', data(), at(12)).map((n) => n.id)).toEqual(['menu:m2', 'recipe:soup']);
    expect(notesFor('ann', data(), '', 3)).toHaveLength(3);
  });

  it('a reply counts only after the member joined the thread', () => {
    const d = data();
    d.comments.push({ id: 'c9', targetType: 'place', targetId: 'tasca', parentId: 'c2', kind: 'comment', text: 'Me too', createdBy: 'bob', createdAt: at(5) });
    expect(notesFor('ann', d, '').some((n) => n.id === 'reply:c9')).toBe(false); // before Ann's comment
    expect(notesFor('cem', d, '').some((n) => n.id === 'reply:c9')).toBe(false); // Cem wrote later
    expect(notesFor('bob', d, '').some((n) => n.id === 'reply:c3')).toBe(true); // Bob was in the thread before Cem's reply
  });

  it('counts unread from the seen time', () => {
    const notes = notesFor('ann', data(), '');
    expect(unread(notes, at(10)).map((n) => n.id)).toEqual(['menu:m2', 'recipe:soup', 'variation:c4']);
  });
});

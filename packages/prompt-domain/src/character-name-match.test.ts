import { it, expect } from 'vitest';
import { matchCharacterNames } from './character-name-match';
it('resolves full names and aliases without choosing a shared alias or matching a shorter overlapping name', () => {
  const cast = [
    { id: 'a', name: '王明', aliases: '老王' },
    { id: 'b', name: '王明月', aliases: '月月' },
    { id: 'c', name: 'Ann', aliases: null },
  ];
  expect(
    matchCharacterNames('王明月与月月是同一人，Joanna离开，ANN回来。', cast).characters.map(
      (x) => x.id,
    ),
  ).toEqual(['b', 'c']);
  const duplicate = [
    { id: 'a', name: '周建国', aliases: '老周' },
    { id: 'b', name: '周新', aliases: '老周' },
  ];
  expect(matchCharacterNames('老周走来', duplicate)).toMatchObject({
    characters: [],
    ambiguous: ['老周'],
  });
  expect(matchCharacterNames('老周走来', duplicate, ['b']).characters.map((x) => x.id)).toEqual([
    'b',
  ]);
});
it('does not confuse camera descriptions with a real character and supports JSON alias lists', () => {
  const cast = [{ id: 'a', name: '林岚', aliases: '["小岚","岚姐"]' }];
  expect(
    matchCharacterNames('【升降镜头】由院内升向二楼。岚姐放下手机。', cast).characters.map(
      (x) => x.id,
    ),
  ).toEqual(['a']);
  expect(matchCharacterNames('【升降镜头】由院内升向二楼。', cast).characters).toEqual([]);
});

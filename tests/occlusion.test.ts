import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBlockers, isCovering } from '../assets/scripts/logic/Occlusion';
import { makeItem } from './helpers';

test('层级高且明显重叠 → 压住', () => {
  const low = makeItem('l', 'a', 0, 0, 200, 200);
  const high = makeItem('h', 'a', 1, 1, 220, 220);
  assert.equal(isCovering(high, low), true);
  assert.equal(isCovering(low, high), false, '下层不能压住上层');
});

test('同层级互不遮挡', () => {
  const a = makeItem('a', 'a', 0, 1, 200, 200);
  const b = makeItem('b', 'a', 1, 1, 210, 210);
  assert.equal(isCovering(a, b), false);
  assert.equal(isCovering(b, a), false);
});

test('不重叠 → 不遮挡', () => {
  const a = makeItem('a', 'a', 0, 0, 100, 100);
  const b = makeItem('b', 'a', 1, 5, 400, 400);
  assert.equal(isCovering(b, a), false);
});

test('轻微擦边(重叠比例小于阈值)不算遮挡', () => {
  const a = makeItem('a', 'a', 0, 0, 200, 200);
  // 水平错开 100:重叠宽度 10,面积比约 9%
  const b = makeItem('b', 'a', 1, 1, 300, 200);
  assert.equal(isCovering(b, a), false);
});

test('computeBlockers:三层堆叠', () => {
  const items = [
    makeItem('a', 'x', 0, 0, 200, 200),
    makeItem('b', 'x', 1, 1, 210, 210),
    makeItem('c', 'x', 2, 2, 220, 220),
  ];
  const bl = computeBlockers(items);
  assert.deepEqual(bl[2], []);
  assert.deepEqual(bl[1], [2]);
  assert.deepEqual(bl[0].sort(), [1, 2]);
});

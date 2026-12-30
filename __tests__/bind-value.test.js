import { processTree } from '../src/registry.js';
import { findContext } from '../src/dom.js';
import '../src/directives/state.js';
import '../src/directives/binding.js';
import '../src/directives/loops.js';

describe('bind-value on form controls (#449)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('selects the initial option and tracks state updates on <select>', () => {
    document.body.innerHTML = `
      <div state="{ x: 'b' }">
        <select bind-value="x">
          <option value="a">a</option>
          <option value="b">b</option>
          <option value="c">c</option>
        </select>
      </div>
    `;
    const root = document.body.firstElementChild;
    processTree(root);

    const select = root.querySelector('select');
    const ctx = findContext(select);
    expect(select.value).toBe('b');

    ctx.x = 'c';
    expect(select.value).toBe('c');
  });

  test('updates <input> and <textarea> after user has typed in them', () => {
    document.body.innerHTML = `
      <div state="{ name: 'one', note: 'first' }">
        <input bind-value="name" />
        <textarea bind-value="note"></textarea>
      </div>
    `;
    const root = document.body.firstElementChild;
    processTree(root);

    const input = root.querySelector('input');
    const textarea = root.querySelector('textarea');
    const ctx = findContext(input);

    expect(input.value).toBe('one');
    expect(textarea.value).toBe('first');

    // Simulate user editing the fields (sets dirty value flag)
    input.value = 'typed by user';
    textarea.value = 'edited by user';

    ctx.name = 'two';
    ctx.note = 'second';

    expect(input.value).toBe('two');
    expect(textarea.value).toBe('second');
  });

  test('selects the matching option when <select> options are rendered by a loop after binding', async () => {
    document.body.innerHTML = `
      <div state="{ x: 'b', opts: ['a', 'b', 'c'] }">
        <select bind-value="x">
          <option each="opt in opts" bind-value="opt" bind="opt"></option>
        </select>
      </div>
    `;
    const root = document.body.firstElementChild;
    processTree(root);

    await Promise.resolve();

    const select = root.querySelector('select');
    const ctx = findContext(select);
    expect(select.value).toBe('b');

    // Dynamic options update (e.g. async load)
    ctx.opts = ['x', 'y', 'b'];
    await Promise.resolve();
    expect(select.value).toBe('b');
  });
});

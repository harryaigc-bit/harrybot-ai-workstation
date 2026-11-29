export function createPagingControls(ids: readonly string[]): HTMLDetailsElement {
  const panel = window.document.createElement('details');
  panel.id = 'paging-tools';
  panel.open = true;
  panel.innerHTML = `<summary>Async disk terrain · unsaved draft paging ≠ manual Save · DEVELOPMENT ONLY</summary><p>Only the selected tile is displayed. The rest of the world is outside display coverage; authoritative pages load on demand. CURRENT refers to this selected tile in both views.</p><select data-id="tile"></select><button data-id="load">Load display tile</button><button data-id="release">Flush draft and release pages</button><label>E<input data-id="east" type="number" value="0"></label><label>N<input data-id="north" type="number" value="0"></label><label>Height<input data-id="height" type="number" value="21"></label><button data-id="numeric">Numeric terrain edit</button><button data-id="undo">Undo paged edit</button><button data-id="redo">Redo paged edit</button><button data-id="save">Explicit Save immutable revision</button><output data-id="status"></output>`;
  window.document.getElementById('direct-controls')?.append(panel);
  const select = panel.querySelector('select');
  if (!select) throw new Error('Missing paging tile selector');
  select.replaceChildren(
    ...ids.map((id) => {
      const option = window.document.createElement('option');
      option.value = id;
      option.textContent = id;
      return option;
    }),
  );
  return panel;
}

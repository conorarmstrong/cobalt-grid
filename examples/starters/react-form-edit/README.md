# react-form-edit

A form-driven edit flow. Click a row and edit it in a React Hook Form form, with validation, instead of in the cells. Save writes the whole form as one undoable step.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

How it fits together:

- `useCobaltGrid` owns the rows. The grid is given its `engine`, and the form reads the clicked row from the same engine.
- The form validates before it saves. Nothing reaches the grid until it passes.
- `commitCellEdits` writes every field as one undo step and runs the grid's own change hooks.
- The form has a `key` of the row, so picking another row starts a fresh form.

What to try:

- Click a row, clear the name and press Save. The form refuses.
- Save a change, then press Ctrl + Z in the grid. The whole form undoes at once.

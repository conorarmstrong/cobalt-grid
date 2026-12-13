import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { CobaltGrid, useCobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import type { RowId } from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

interface Contact {
  id: number;
  name: string;
  email: string;
  seats: number;
}

const columns: CobaltGridColumn<Contact>[] = [
  { key: 'name', title: 'Name', flex: 1 },
  { key: 'email', title: 'Email', flex: 1 },
  { key: 'seats', title: 'Seats', dataType: 'number' },
];

const initialRows: Contact[] = [
  { id: 1, name: 'Ana Ruiz', email: 'ana@example.com', seats: 12 },
  { id: 2, name: 'Ben Okoye', email: 'ben@example.com', seats: 4 },
  { id: 3, name: 'Cy Marlow', email: 'cy@example.com', seats: 30 },
];

type Values = Omit<Contact, 'id'>;

// The form is the editor. The grid only shows the rows and says which one was clicked.
function ContactForm({ contact, onSave, onCancel }: { contact: Contact; onSave: (values: Values) => void; onCancel: () => void }) {
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<Values>({ defaultValues: { name: contact.name, email: contact.email, seats: contact.seats } });
  return (
    <form onSubmit={handleSubmit(onSave)} noValidate style={{ display: 'grid', gap: 8, maxWidth: 320 }}>
      <label>
        Name
        <input {...register('name', { required: 'Name is required.' })} aria-invalid={errors.name ? 'true' : 'false'} />
      </label>
      {errors.name && <span role="alert">{errors.name.message}</span>}
      <label>
        Email
        <input {...register('email', { required: 'Email is required.', pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter an email address.' } })} />
      </label>
      {errors.email && <span role="alert">{errors.email.message}</span>}
      <label>
        Seats
        <input type="number" {...register('seats', { valueAsNumber: true, min: { value: 0, message: 'Seats cannot be negative.' } })} />
      </label>
      {errors.seats && <span role="alert">{errors.seats.message}</span>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={!isDirty}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function App() {
  const api = useCobaltGrid<Contact>({ rows: initialRows, columns, getRowId: (row) => row.id });
  const [editing, setEditing] = useState<RowId | null>(null);
  const contact = useMemo(() => (editing === null ? undefined : api.engine.getRowById(editing)?.data), [api.engine, editing, api.state.rawRows]);

  const save = (values: Values) => {
    // One undoable step for the whole form
    api.commitCellEdits(
      (Object.keys(values) as Array<keyof Values>).map((colKey) => ({ rowId: editing!, colKey, value: values[colKey] })),
      'Edit contact',
    );
    setEditing(null);
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <CobaltGrid<Contact> engine={api.engine} columns={columns} theme="alpine" height={240} onRowClicked={(row) => setEditing(row.id)} />
      {contact ? (
        // The key resets the form when another row is picked
        <ContactForm key={String(editing)} contact={contact} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <p>Click a row to edit it in the form.</p>
      )}
    </div>
  );
}

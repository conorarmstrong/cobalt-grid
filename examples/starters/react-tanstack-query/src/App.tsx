import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CobaltGrid, type CellEditRequestParams, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import { fetchAccounts, saveAccount, type Account } from './api';

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company', flex: 1 },
  { key: 'owner', title: 'Owner', editable: true },
  { key: 'arr', title: 'ARR', dataType: 'currency', editable: true },
];

// One client for the page, made outside render
const client = new QueryClient();
const queryKey = ['accounts'];
const empty: Account[] = [];

function Accounts() {
  const queryClient = useQueryClient();
  const { data, isPending, error } = useQuery({ queryKey, queryFn: fetchAccounts });

  // The grid never writes a user's change itself in request mode. It asks, and the query cache is the source of truth.
  const save = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Partial<Account> }) => saveAccount(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Account[]>(queryKey);
      // Optimistic: the cell shows the new value at once
      queryClient.setQueryData<Account[]>(queryKey, (rows = []) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      return { previous };
    },
    onError: (_error, _vars, context) => queryClient.setQueryData(queryKey, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const onCellEditRequest = ({ changes }: CellEditRequestParams<Account>) => {
    for (const { row, column, after } of changes) {
      save.mutate({ id: row.data.id, patch: { [column.key]: after } });
    }
  };

  if (error) return <p role="alert">Could not load accounts.</p>;
  return (
    <>
      <CobaltGrid<Account>
        rows={data ?? empty}
        columns={columns}
        getRowId={(row) => row.id}
        theme="alpine"
        height={300}
        onCellEditRequest={onCellEditRequest}
      />
      <p aria-live="polite">
        {isPending ? 'Loading...' : save.isPending ? 'Saving...' : save.isError ? `Save failed: ${save.error.message}` : 'Up to date.'}
      </p>
    </>
  );
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <Accounts />
    </QueryClientProvider>
  );
}

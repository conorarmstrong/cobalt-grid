// A demo policy for the orders table. Start the server with DEMO_POLICY=1 to use it.
//
//   alice  token alice-secret  sees and edits the orders of Acme, Borealis, Cobalt Works and Delta Foods.
//   bob    token bob-secret    sees and edits the orders of Everline, Fathom, Granite and Harbour & Co,
//                              but cannot edit the price column.
//
// The owner of a row comes from its customer. Send the token as `Authorization: Bearer alice-secret`.

const OWNERS = {
  Acme: 'alice',
  Borealis: 'alice',
  'Cobalt Works': 'alice',
  'Delta Foods': 'alice',
  Everline: 'bob',
  Fathom: 'bob',
  Granite: 'bob',
  'Harbour & Co': 'bob',
};

const USERS = { 'alice-secret': { id: 'alice', name: 'Alice' }, 'bob-secret': { id: 'bob', name: 'Bob' } };

export const demoPolicy = {
  authenticate(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return (m && Object.hasOwn(USERS, m[1]) && USERS[m[1]]) || null;
  },
  authorise: {
    table: (user, table) => table === 'orders',
    row: (user, table, values) => OWNERS[values.customer] === user.id,
    column: (user, table, column, mode) => !(user.id === 'bob' && column === 'price' && mode === 'write'),
  },
};

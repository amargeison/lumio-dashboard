// A stand-in for supabase-js shared by the Impact app tests (no database, no network).
/** A stand-in for supabase-js: rpc answers from `rpcs`, tables from `tables`; every call is recorded. */
export function fakeDb({ rpcs = {}, tables = {}, errors = {} } = {}) {
  const calls = []
  const rpc = (name, args) => {
    calls.push(['rpc', name, args])
    if (errors[name]) return Promise.resolve({ data: null, error: { message: errors[name] } })
    const v = rpcs[name]
    return Promise.resolve({ data: typeof v === 'function' ? v(args) : v ?? null, error: null })
  }
  const from = table => {
    const q = { table, ops: [] }
    const b = {}
    for (const op of ['select', 'eq', 'in', 'is', 'not', 'order', 'limit', 'range', 'update', 'upsert', 'insert', 'delete', 'gte', 'lte', 'gt', 'lt']) b[op] = (...a) => { q.ops.push([op, ...a]); return b }
    b.maybeSingle = () => { q.single = true; return b }
    b.then = (ok, ko) => {
      calls.push(['from', table, q.ops])
      if (errors[table]) return Promise.resolve({ data: null, error: { message: errors[table] }, count: null }).then(ok, ko)
      let rows = tables[table] ?? []
      for (const [op, c, v] of q.ops) if (op === 'eq') rows = rows.filter(r => r[c] === v)
      const data = q.single ? rows[0] ?? null : rows
      return Promise.resolve({ data, error: null, count: rows.length }).then(ok, ko)
    }
    return b
  }
  return { rpc, from, calls }
}


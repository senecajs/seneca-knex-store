const Assert = require('node:assert/strict')
const NodeTest = require('node:test')
const Seneca = require('seneca')
const { before, after, describe, it, beforeEach, afterEach } = NodeTest
const Shared = require('@seneca/store-test')
const Async = require('async')
const Knex = require('knex')

const KnexStore = require('../dist/knex-store')

// Every Seneca instance and Knex instance made by this file is closed
// after all tests, which releases the connection pools, so the test
// process can exit.
const opened = []
const knexes = []

after(async function () {
  for (const si of opened) {
    await new Promise((resolve) => si.close(resolve))
  }
  for (const knex of knexes) {
    await knex.destroy()
  }
})

function makeKnex(config) {
  const knex = Knex(config)
  knexes.push(knex)
  return knex
}

const DbConfigPG = {
  client: 'pg',
  connection: {
    host: process.env.SENECA_TEST_PG_HOST || '127.0.0.1',
    port: parseInt(process.env.SENECA_TEST_PG_PORT || '55433', 10),
    user: process.env.SENECA_TEST_PG_USER || 'senecatest',
    password: process.env.SENECA_TEST_PG_PASSWORD || 'senecatest_0102',
    database: process.env.SENECA_TEST_PG_DATABASE || 'senecatest_knex',
  },
}

const DbConfigSQLite = {
  client: 'pg',
  connection: {
    host: process.env.SENECA_TEST_PG_HOST || '127.0.0.1',
    port: parseInt(process.env.SENECA_TEST_PG_PORT || '55433', 10),
    user: process.env.SENECA_TEST_PG_USER || 'senecatest',
    password: process.env.SENECA_TEST_PG_PASSWORD || 'senecatest_0102',
    database: process.env.SENECA_TEST_PG_DATABASE || 'senecatest_knex',
  },
}

describe('standard - postgres', () => {
  const senecaForTest = makeSenecaForTest(DbConfigPG)

  senecaStoreBasicTests(senecaForTest, DbConfigPG)

  senecaStoreSortTests(senecaForTest)

  senecaStoreLimitTests(senecaForTest)

  senecaStoreSQLTests(senecaForTest)

  // senecaStoreUpsertTests(senecaForTest)
})

describe('standard - sqlite', () => {
  const senecaForTest = makeSenecaForTest(DbConfigSQLite)

  senecaStoreBasicTests(senecaForTest, DbConfigSQLite)

  senecaStoreSortTests(senecaForTest)

  senecaStoreLimitTests(senecaForTest)

  senecaStoreSQLTests(senecaForTest)

  // senecaStoreUpsertTests(senecaForTest)
})

describe('smoke - postgres', function () {
  const senecaForTest = makeSenecaForTest(DbConfigPG)

  clearDb(senecaForTest)

  smokeTests(senecaForTest)
})

describe('smoke - sqlite', function () {
  const senecaForTest = makeSenecaForTest(DbConfigSQLite)

  clearDb(senecaForTest)

  smokeTests(senecaForTest)
})

function senecaStoreBasicTests(senecaForTest, DbConfig) {
  describe('basic tests', () => {
    Shared.basictest({
      seneca: senecaForTest,
      senecaMerge: makeSenecaForTest(DbConfig),
      script: NodeTest,
    })
  })
}

function senecaStoreSortTests(senecaForTest) {
  describe('sort tests', () => {
    Shared.sorttest({
      seneca: senecaForTest,
      script: NodeTest,
    })
  })
}

function senecaStoreLimitTests(senecaForTest) {
  describe('limit tests', () => {
    Shared.limitstest({
      seneca: senecaForTest,
      script: NodeTest,
    })
  })
}

function senecaStoreSQLTests(senecaForTest) {
  describe('sql tests', () => {
    Shared.sqltest({
      seneca: senecaForTest,
      script: NodeTest,
    })
  })
}

// function senecaStoreUpsertTests(senecaForTest) {
//   describe('upsert tests', () => {
//     Shared.upserttest({
//       seneca: senecaForTest,
//       script: NodeTest
//     })
//   })
// }

function smokeTests(senecaForTest) {
  let foo1_id

  it('save', async () => {
    const foo1 = await senecaForTest
      .entity('foo')
      .data$({ id: 'will-be-saved', p1: 'z1', p2: 'z2', p3: 'z3' })
      .save$()

    Assert.ok(foo1.id != null)
    Assert.equal(typeof foo1.id, 'string')
    Assert.equal(foo1.p1, 'z1')
    Assert.equal(foo1.p2, 'z2')
    Assert.equal(foo1.p3, 'z3')

    foo1_id = foo1.id
  })

  it('load', async () => {
    const row = await senecaForTest.entity('foo').load$({ id: foo1_id })

    Assert.ok(row.p1 != null)
    Assert.equal(typeof row.p1, 'string')
    Assert.equal(row.p1, 'z1')
    Assert.equal(row.p2, 'z2')
    Assert.equal(row.p3, 'z3')
  })

  it('list', async () => {
    const rows = await senecaForTest.entity('foo').list$({})

    Assert.ok(rows.length > 0)
  })

  it('filter', async () => {
    const row = await senecaForTest.entity('foo').load$({ p1: 'z1' })

    Assert.equal(row.p1, 'z1')
    Assert.equal(row.p2, 'z2')
    Assert.equal(row.p3, 'z3')
  })

  it('update', async () => {
    const foo1 = await senecaForTest
      .entity('foo')
      .data$({ p1: 't4', id: foo1_id })
      .save$()

    Assert.ok(foo1.id != null)
    Assert.equal(typeof foo1.id, 'string')
    Assert.equal(foo1.p1, 't4')
  })

  it('remove', async () => {
    const del = await senecaForTest
      .entity('foo')
      .data$({ id: foo1_id })
      .remove$()

    Assert.equal(del, null)
  })
}

// Transactions need entity.transaction/commit/rollback/adopt/state, which
// only seneca-entity 22.x provides. @seneca/entity has no transaction API,
// so these tests run only after `npm install --no-save seneca-entity@22.1.0`.
const entityHasTransactions = (() => {
  try {
    return /^22\./.test(require('seneca-entity/package.json').version)
  } catch (_err) {
    return false
  }
})()

// node:test does not run the body of a skipped suite, so only the test is
// skipped, which keeps it in the report as lab did.
describe('transaction', function () {
  if (!entityHasTransactions) {
    return it('requires seneca-entity 22.x', { skip: true }, () => {})
  }

  // Pass the module itself, so that the plugin is the version checked
  // above, whatever Seneca's own name lookup would find.
  const si = makeSenecaForTest(DbConfigPG, {
    entity: require('seneca-entity'),
    entity_opts: { transaction: { active: true } },
  })

  before(() => {
    return new Promise((done) => {
      si.ready(done)
    })
  })

  beforeEach(clearDb(si))

  afterEach(clearDb(si))

  it('happy', async () => {
    const s0 = await si.entity.transaction()
    // console.log(s0.entity.state())

    await s0.entity('foo').data$({ p1: 't1' }).save$()

    const tx0 = await s0.entity.commit()

    const isCompleted = tx0.handle.isCompleted()

    Assert.deepEqual(tx0.result, { done: true })
    Assert.equal(isCompleted, true)

    let foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 1)
    Assert.equal(foos[0].p1, 't1')
  })

  it('rollback-direct', async () => {
    const s0 = await si.entity.transaction()
    let txid = s0.entity.state().transaction.id
    Assert.ok(txid != null)

    await s0.entity('foo').data$({ p1: 't2' }).save$()

    let foos = await s0.entity('foo').list$()
    Assert.equal(foos.length, 1)

    // not visible outside tx
    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)

    const txr0 = await s0.entity.rollback()
    Assert.deepEqual(txr0.id, txid)

    Assert.deepEqual(txr0.result, { done: false, rollback: true })

    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)

    // idempotent
    const txe0 = await s0.entity.commit()
    Assert.deepEqual(txe0.id, txid)

    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)
  })

  it('rollback-on-error', async () => {
    si.message('foo:red', async function foo_red(msg) {
      await this.entity('foo').data$({ p1: 't1' }).save$()
      throw new Error('BAD')
    })

    let s0 = await si.entity.transaction()
    let txid = s0.entity.state().transaction.id
    Assert.ok(txid != null)

    try {
      await s0.post('foo:red')
    } catch (err) {
      // Seneca 4 does not wrap action errors.
      Assert.equal(err.message, 'BAD')

      let t0e = s0.entity.state()
      Assert.deepEqual(t0e.transaction.id, txid)

      let foos = await si.entity('foo').list$()
      Assert.equal(foos.length, 0)

      // idempotent
      const txe0 = await s0.entity.commit()
      Assert.deepEqual(txe0.id, txid)

      foos = await si.entity('foo').list$()
      Assert.equal(foos.length, 0)

      return
    }

    throw new Error('expected the call to throw')
  })

  it('adopt-happy', async () => {
    const trx = await makeKnex(DbConfigPG).transaction()

    const foo0s = await trx('foo').insert({ p1: 't0', id: 't0' }).returning('*')
    Assert.equal(foo0s[0].p1, 't0')

    const s0 = await si.entity.adopt(trx)
    await s0.entity('foo').data$({ p1: 't1' }).save$()

    const tx0 = await s0.entity.commit()

    const isCompleted = tx0.handle.isCompleted()

    Assert.deepEqual(tx0.result, { done: true })
    Assert.equal(isCompleted, true)

    let foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 2)
    // console.log(foos)
    Assert.equal(foos[0].p1, 't0')
    Assert.equal(foos[1].p1, 't1')
  })

  it('adopt-rollback', async () => {
    const trx = await makeKnex(DbConfigPG).transaction()

    const s0 = await si.entity.adopt(trx)

    let txid = s0.entity.state().transaction.id
    Assert.ok(txid != null)

    await s0.entity('foo').data$({ p1: 't2' }).save$()

    let foos = await s0.entity('foo').list$()
    Assert.equal(foos.length, 1)

    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)

    const txr0 = await s0.entity.rollback()
    Assert.deepEqual(txr0.id, txid)

    Assert.deepEqual(txr0.result, { done: false, rollback: true })

    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)

    const txe0 = await s0.entity.commit()
    Assert.deepEqual(txe0.id, txid)

    foos = await si.entity('foo').list$()
    Assert.equal(foos.length, 0)
  })

  it('adopt-rollback-on-error', async () => {
    const trx = await makeKnex(DbConfigPG).transaction()

    si.message('foo:red', async function foo_red(msg) {
      await this.entity('foo').data$({ p1: 't1' }).save$()
      throw new Error('BAD')
    })

    const s0 = await si.entity.adopt(trx)

    let txid = s0.entity.state().transaction.id
    Assert.ok(txid != null)

    try {
      await s0.post('foo:red')
    } catch (err) {
      // Seneca 4 does not wrap action errors.
      Assert.equal(err.message, 'BAD')

      let t0e = s0.entity.state()
      Assert.deepEqual(t0e.transaction.id, txid)

      let foos = await si.entity('foo').list$()
      Assert.equal(foos.length, 0)

      // idempotent
      const txe0 = await s0.entity.commit()
      Assert.deepEqual(txe0.id, txid)

      foos = await si.entity('foo').list$()
      Assert.equal(foos.length, 0)

      return
    }

    throw new Error('expected the call to throw')
  })

  it('adopt-rollback-direct', async () => {
    const trx = await makeKnex(DbConfigPG).transaction()

    const foo0s = await trx('foo').insert({ p1: 't0', id: 't0' }).returning('*')
    Assert.equal(foo0s[0].p1, 't0')

    trx.rollback()

    const isCompleted = await trx.isCompleted()
    Assert.equal(isCompleted, true)

    const foo1s = await makeKnex(DbConfigPG).select('*').from('foo')
    Assert.equal(foo1s.length, 0)
  })
})

function makeSenecaForTest(DbConfig, opts = {}) {
  const si = Seneca().test()
  opened.push(si)

  const {
    entity = '@seneca/entity',
    entity_opts = {},
    postgres_opts = {},
  } = opts

  si.use(entity, {
    mem_store: false,
    ...entity_opts,
  })

  si.use(KnexStore, { ...DbConfig, ...postgres_opts })

  return si
}

function clearDb(si) {
  return () =>
    new Promise((done) => {
      Async.series(
        [
          function clearFoo(next) {
            si.make('foo').remove$({ all$: true }, next)
          },

          function clearBar(next) {
            si.make('zen', 'moon', 'bar').remove$({ all$: true }, next)
          },

          function clearProduct(next) {
            si.make('products').remove$({ all$: true }, next)
          },

          function clearAutoIncrementors(next) {
            si.make('auto_incrementors').remove$({ all$: true }, next)
          },
        ],
        done
      )
    })
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { SavingsTransaction } from '../src/models/SavingsTransaction.js'
import { buildWithdrawalProposal } from '../src/services/savings-liquidity-core.js'

test('builds a full withdrawal proposal with the exact shortfall and remaining bucket balance', () => {
  const proposal = buildWithdrawalProposal({
    availableBalanceMinor: 12000,
    requiredAmountMinor: 50000,
    buckets: [{ name: 'Short-Term Savings', balanceMinor: 80000 }]
  })
  assert.deepEqual(proposal, {
    availableBalanceMinor: 12000,
    requiredAmountMinor: 50000,
    cashShortfallMinor: 38000,
    savingsBucket: 'Short-Term Savings',
    bucketBalanceMinor: 80000,
    withdrawalMinor: 38000,
    remainingSavingsMinor: 42000,
    remainingShortfallMinor: 0,
    canWithdraw: true
  })
})

test('caps a proposal at the selected bucket and leaves the remaining cash need visible', () => {
  const proposal = buildWithdrawalProposal({
    availableBalanceMinor: 12000,
    requiredAmountMinor: 50000,
    buckets: [{ name: 'Trip', balanceMinor: 30000 }, { name: 'Emergency', balanceMinor: 90000 }],
    bucketName: 'Trip'
  })
  assert.equal(proposal.savingsBucket, 'Trip')
  assert.equal(proposal.withdrawalMinor, 30000)
  assert.equal(proposal.remainingSavingsMinor, 0)
  assert.equal(proposal.remainingShortfallMinor, 8000)
})

test('does not propose a withdrawal when cash covers the requirement or savings are empty', () => {
  const covered = buildWithdrawalProposal({ availableBalanceMinor: 60000, requiredAmountMinor: 50000, buckets: [{ name: 'Main', balanceMinor: 20000 }] })
  const empty = buildWithdrawalProposal({ availableBalanceMinor: 10000, requiredAmountMinor: 50000, buckets: [{ name: 'Main', balanceMinor: 0 }] })
  assert.equal(covered.withdrawalMinor, 0)
  assert.equal(covered.canWithdraw, false)
  assert.equal(empty.withdrawalMinor, 0)
  assert.equal(empty.remainingShortfallMinor, 40000)
  assert.equal(empty.canWithdraw, false)
})

test('consent and non-completed withdrawal states are represented in the existing savings ledger', () => {
  assert.equal(SavingsTransaction.schema.path('status').enumValues.includes('pending'), true)
  assert.equal(SavingsTransaction.schema.path('status').enumValues.includes('completed'), true)
  assert.equal(SavingsTransaction.schema.path('status').enumValues.includes('failed'), true)
  assert.equal(SavingsTransaction.schema.path('status').enumValues.includes('reversed'), true)
  assert.equal(SavingsTransaction.schema.path('consentStatus').enumValues.includes('accepted'), true)
  assert.equal(SavingsTransaction.schema.path('consentStatus').enumValues.includes('declined'), true)
  const uniqueKey = SavingsTransaction.schema.indexes().find(([keys, options]) => keys.userId === 1 && keys.idempotencyKey === 1 && options.unique)
  assert.ok(uniqueKey)
})

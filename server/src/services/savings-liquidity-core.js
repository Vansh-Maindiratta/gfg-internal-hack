export function buildWithdrawalProposal({ availableBalanceMinor, requiredAmountMinor, buckets = [], bucketName = '' }) {
  const availableMinor = Number.isSafeInteger(availableBalanceMinor) ? availableBalanceMinor : 0
  const requiredMinor = Number.isSafeInteger(requiredAmountMinor) ? requiredAmountMinor : 0
  const cashShortfallMinor = Math.max(0, requiredMinor - availableMinor)
  const orderedBuckets = [...buckets].filter(bucket => bucket.balanceMinor > 0)
  const selected = orderedBuckets.find(bucket => bucket.name === bucketName) || orderedBuckets[0] || { name: bucketName || 'Short-Term Savings', balanceMinor: 0 }
  const withdrawalMinor = Math.min(cashShortfallMinor, selected.balanceMinor)
  return {
    availableBalanceMinor: availableMinor,
    requiredAmountMinor: requiredMinor,
    cashShortfallMinor,
    savingsBucket: selected.name,
    bucketBalanceMinor: selected.balanceMinor,
    withdrawalMinor,
    remainingSavingsMinor: Math.max(0, selected.balanceMinor - withdrawalMinor),
    remainingShortfallMinor: Math.max(0, cashShortfallMinor - withdrawalMinor),
    canWithdraw: withdrawalMinor > 0
  }
}

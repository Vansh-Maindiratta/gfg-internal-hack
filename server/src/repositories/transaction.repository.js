import { Transaction } from '../models/Transaction.js'

export const transactionRepository = {
  list: (filter, page, limit) => Transaction.find(filter).sort({ transactionDate: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
  count: filter => Transaction.countDocuments(filter),
  find: (filter, id) => Transaction.findOne({ ...filter, _id: id }),
  create: data => Transaction.create(data),
  update: (transaction, changes) => { Object.assign(transaction, changes); return transaction.save() },
  remove: transaction => transaction.deleteOne(),
  aggregate: pipeline => Transaction.aggregate(pipeline),
  potentialDuplicates: filter => Transaction.find(filter).select('_id amountMinor type transactionDate merchant description transactionReference').limit(30).lean()
}

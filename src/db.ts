import { MongoClient } from 'mongodb';
import { config } from './config.js';
export const mongo = new MongoClient(config.MONGODB_URI);
export const db = mongo.db(config.MONGODB_DATABASE);
export async function connectDatabase() { await mongo.connect(); await db.command({ ping: 1 }); await db.collection('contactRateLimits').createIndex({expiresAt:1},{expireAfterSeconds:0}); await db.collection('reviews').createIndex({bookingId:1},{unique:true}); await db.collection('transactions').createIndex({transactionId:1},{unique:true}); await db.collection('transactions').createIndex({bookingId:1},{unique:true,partialFilterExpression:{status:{$in:['Pending','Paid']}}}); await db.collection('notifications').createIndex({paymentTransactionId:1,userId:1},{unique:true,partialFilterExpression:{paymentTransactionId:{$exists:true}}}); }

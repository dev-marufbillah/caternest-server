import { MongoClient } from 'mongodb';
import { config } from './config.js';
export const mongo = new MongoClient(config.MONGODB_URI);
export const db = mongo.db(config.MONGODB_DATABASE);
export async function connectDatabase() { await mongo.connect(); await db.command({ ping: 1 }); await db.collection('reviews').createIndex({bookingId:1},{unique:true}); }

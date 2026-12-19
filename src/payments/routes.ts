import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireRole, verifyJWT } from '../middleware/auth.js';
import { createSession, gatewayConfigured, validatePayment } from './gateway.js';

export const payments=Router();
const id=z.string().refine(ObjectId.isValid,'Invalid identifier');
const checkout=z.object({bookingId:id,phone:z.string().trim().regex(/^\+?[0-9 -]{8,20}$/, 'Enter a valid phone number.')});
const callback=z.object({tran_id:z.string().min(1).max(30),val_id:z.string().min(1).max(100)});
const conflict=(message:string)=>({error:{code:'PAYMENT_UNAVAILABLE',message}});

payments.post('/checkout',verifyJWT,requireRole('customer'),async(req,res)=>{
  const body=checkout.parse(req.body);
  if(!gatewayConfigured()){res.status(503).json(conflict('Sandbox payments are not configured yet.'));return;}
  const bookingId=new ObjectId(body.bookingId);
  const booking=await db.collection('bookings').findOne({_id:bookingId,customerId:req.principal!.id});
  if(!booking){res.status(404).json({error:{code:'NOT_FOUND',message:'Booking not found.'}});return;}
  if(booking.status!=='Completed'||booking.paymentStatus==='Paid'){res.status(409).json(conflict('Payment is only available for completed, unpaid bookings.'));return;}
  if(!Number.isSafeInteger(booking.total)||booking.total<10||booking.total>500000){res.status(400).json(conflict('This booking amount is outside the sandbox gateway range.'));return;}
  if(booking.paymentStatus==='Pending'){
    const previous=await db.collection('transactions').findOne({bookingId:body.bookingId,transactionId:booking.paymentTransactionId,status:'Pending'});
    if(previous?.gatewayUrl){res.json({data:{url:previous.gatewayUrl,status:'Pending'}});return;}
    res.status(409).json(conflict('A payment is already being processed. Please contact support before retrying.'));return;
  }
  const user=await db.collection('user').findOne({_id:new ObjectId(req.principal!.id)},{projection:{name:1,email:1}});
  if(!user?.email||!user?.name){res.status(400).json(conflict('Your profile must contain a name and email address.'));return;}
  const transactionId=`CN${randomBytes(12).toString('hex')}`;
  const locked=await db.collection('bookings').findOneAndUpdate({_id:bookingId,customerId:req.principal!.id,status:'Completed',paymentStatus:{$in:['Unpaid','Failed']}},{$set:{paymentStatus:'Pending',paymentTransactionId:transactionId,updatedAt:new Date()}},{returnDocument:'after'});
  if(!locked){res.status(409).json(conflict('A payment is already in progress or has been paid.'));return;}
  const transaction={transactionId,bookingId:body.bookingId,customerId:req.principal!.id,managerId:booking.managerId,amount:booking.total,currency:'BDT',status:'Pending',createdAt:new Date()};
  try {
    await db.collection('transactions').insertOne(transaction);
    const session=await createSession({transactionId,amount:booking.total,name:user.name,email:user.email,phone:body.phone,address:booking.location});
    await db.collection('transactions').updateOne({transactionId,status:'Pending'},{$set:{gatewayUrl:session.url,sessionKey:session.sessionKey}});
    res.status(201).json({data:{url:session.url,status:'Pending'}});
  } catch(error) {
    // A timeout can occur after the provider has created a session. Never unlock on uncertainty.
    console.error('CaterNest sandbox checkout could not be initialized',error instanceof Error?error.message:'unknown error');
    res.status(503).json(conflict('Payment could not be started safely. Please contact support before retrying.'));
  }
});

async function verifyAndRecord(payload:unknown) {
  const {tran_id,val_id}=callback.parse(payload);
  const transaction=await db.collection('transactions').findOne({transactionId:tran_id});
  if(!transaction)return false;
  const result=await validatePayment(val_id);
  const currency=result.currency_type||result.currency;
  if(!['VALID','VALIDATED'].includes(result.status||'')||result.tran_id!==transaction.transactionId||Number(result.amount)!==transaction.amount||currency!=='BDT'||String(result.risk_level)!=='0'||(result.val_id&&result.val_id!==val_id))return false;
  const now=new Date();
  // Both operations are idempotent. Retried IPNs repair interruption between them.
  const booking=await db.collection('bookings').findOneAndUpdate({_id:new ObjectId(transaction.bookingId),status:'Completed',paymentTransactionId:tran_id,paymentStatus:{$in:['Pending','Paid']}},{$set:{paymentStatus:'Paid',paidAt:now,updatedAt:now}},{returnDocument:'after'});
  if(!booking)return false;
  await db.collection('transactions').updateOne({transactionId:tran_id,status:{$in:['Pending','Paid']}},{$set:{status:'Paid',paidAt:now,validationId:val_id},$unset:{gatewayUrl:''}});
  await db.collection('notifications').updateOne({paymentTransactionId:tran_id,userId:transaction.customerId},{$setOnInsert:{paymentTransactionId:tran_id,userId:transaction.customerId,bookingId:transaction.bookingId,message:'Your payment was verified successfully.',read:false,createdAt:now}},{upsert:true});
  return true;
}
payments.post('/ipn',async(req,res)=>{try{const valid=await verifyAndRecord(req.body);res.status(valid?200:400).json({ok:valid});}catch(error){if(error instanceof z.ZodError){res.status(400).json({ok:false});return;}console.error('Payment validation temporarily unavailable');res.status(503).json({ok:false});}});
payments.post('/callback/:outcome',async(req,res)=>{
  const outcome=z.enum(['success','fail','cancel']).parse(req.params.outcome);
  let verified=false;
  if(outcome==='success')try{verified=await verifyAndRecord(req.body);}catch{ /* IPN may verify later; never trust callback alone. */ }
  // Fail/cancel is informational: unverified callbacks must not release a payment lock.
  const status=verified?'verified':outcome==='success'?'pending':outcome;
  res.redirect(303,`${config.CLIENT_ORIGIN}/dashboard/customer/bookings?payment=${status}`);
});

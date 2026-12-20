import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireRole, verifyJWT } from '../middleware/auth.js';
import { createSession, gatewayConfigured, validatePayment } from './gateway.js';

export const legacyPayments=Router();
const id=z.string().refine(ObjectId.isValid,'Invalid identifier');
const checkout=z.object({bookingId:id,phone:z.string().trim().regex(/^\+?[0-9 -]{8,20}$/, 'Enter a valid phone number.')});
const gatewayId=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const conflict=(message:string)=>({error:{code:'PAYMENT_UNAVAILABLE',message}});
const payable=['Confirmed','Preparation','In Progress','Completed'];

legacyPayments.post('/checkout',verifyJWT,requireRole('customer'),async(req,res)=>{
 const body=checkout.parse(req.body);if(!gatewayConfigured()){res.status(503).json(conflict('Sandbox payments are not configured.'));return}
 const bookingId=new ObjectId(body.bookingId);const booking=await db.collection('bookings').findOne({_id:bookingId,customerId:req.principal!.id});
 if(!booking){res.status(404).json({error:{code:'NOT_FOUND',message:'Booking not found.'}});return}
 if(!payable.includes(booking.status)||booking.paymentStatus==='Paid'){res.status(409).json(conflict('Only confirmed, unpaid bookings can be paid.'));return}
 if(!Number.isSafeInteger(booking.total)||booking.total<10||booking.total>500000){res.status(400).json(conflict('This booking amount is outside the sandbox gateway range.'));return}
 if(booking.paymentStatus==='Pending'){
  const old=await db.collection('transactions').findOne({bookingId:body.bookingId,transactionId:booking.paymentTransactionId,status:'Pending',environment:'sandbox'});
  if(old?.gatewayOrderId){try{const outcome=await verifyAndRecord(old.gatewayOrderId);if(outcome==='verified'){res.json({data:{status:'Paid'}});return}if(outcome==='fail'||outcome==='cancel'){res.status(409).json(conflict('The previous sandbox attempt ended. Refresh before trying again.'));return}if(old.gatewayUrl){res.json({data:{url:old.gatewayUrl,status:'Pending'}});return}}catch{/* Never create another checkout when verification is uncertain. */}}
  res.status(409).json(conflict('Payment is being checked. Contact support before retrying.'));return
 }
 const user=await db.collection('user').findOne({_id:new ObjectId(req.principal!.id)},{projection:{name:1,email:1}});if(!user?.email||!user?.name){res.status(400).json(conflict('Your profile must contain a name and email address.'));return}
 const transactionId=`CN${randomBytes(12).toString('hex')}`;const locked=await db.collection('bookings').findOneAndUpdate({_id:bookingId,customerId:req.principal!.id,status:{$in:payable},paymentStatus:{$in:['Unpaid','Failed']}},{$set:{paymentStatus:'Pending',paymentTransactionId:transactionId,updatedAt:new Date()}},{returnDocument:'after'});
 if(!locked){res.status(409).json(conflict('A payment is already in progress or has been paid.'));return}
 const transaction={transactionId,bookingId:body.bookingId,customerId:req.principal!.id,managerId:booking.managerId,amount:booking.total,currency:'BDT',status:'Pending',environment:'sandbox',previousPaymentStatus:booking.paymentStatus,createdAt:new Date()};
 try{await db.collection('transactions').insertOne(transaction);const session=await createSession({transactionId,amount:booking.total,name:user.name,email:user.email,phone:body.phone,address:booking.location});await db.collection('transactions').updateOne({transactionId,status:'Pending'},{$set:{gatewayUrl:session.url,gatewayOrderId:session.gatewayOrderId}});res.status(201).json({data:{url:session.url,status:'Pending'}})}catch(error){console.error('Sandbox checkout initialization failed',error instanceof Error?error.message:'unknown');res.status(503).json(conflict('Payment could not be started safely. Contact support before retrying.'))}
});

type Outcome='verified'|'fail'|'cancel'|'pending';
async function verifyAndRecord(raw:unknown):Promise<Outcome>{
 const order=gatewayId.parse(raw);const transaction=await db.collection('transactions').findOne({gatewayOrderId:order,environment:'sandbox'});if(!transaction)return 'pending';
 const result=await validatePayment(order);if(result.order_id!==order||result.customer_order_id!==transaction.transactionId||Number(result.amount)!==transaction.amount||result.currency!=='BDT')return 'pending';
 const code=String(result.sp_code||''),bank=String(result.bank_status||'').toLowerCase(),state=String(result.transaction_status||'').toLowerCase();
 if(code==='1000'&&bank==='success'&&state==='success'){
  const now=new Date();
  // Claim the attempt first; a verified terminal failure must not race a success.
  const claimed=await db.collection('transactions').updateOne({transactionId:transaction.transactionId,status:{$in:['Pending','Paid']}},{$set:{status:'Paid'},$min:{paidAt:now},$unset:{gatewayUrl:''}});if(!claimed.matchedCount)return 'pending';
  const updated=await db.collection('bookings').findOneAndUpdate({_id:new ObjectId(transaction.bookingId),status:{$in:payable},paymentTransactionId:transaction.transactionId,paymentStatus:{$in:['Pending','Paid']}},{$set:{paymentStatus:'Paid',paymentEnvironment:'sandbox',updatedAt:now},$min:{paidAt:now}},{returnDocument:'after'});if(!updated)return 'pending';
  await db.collection('notifications').updateOne({paymentTransactionId:transaction.transactionId,userId:transaction.customerId},{$setOnInsert:{paymentTransactionId:transaction.transactionId,userId:transaction.customerId,bookingId:transaction.bookingId,message:'Sandbox payment verified. No real money was transferred.',read:false,createdAt:now}},{upsert:true});return 'verified';
 }
 const outcome:Outcome=code==='1001'&&bank==='failed'&&state==='failed'?'fail':code==='1061'&&bank==='cancel'&&state==='canceled'?'cancel':'pending';
 if(outcome!=='pending'){
  const failed=await db.collection('transactions').updateOne({transactionId:transaction.transactionId,status:{$in:['Pending','Failed']}},{$set:{status:'Failed',failureKind:outcome,updatedAt:new Date()},$unset:{gatewayUrl:''}});if(!failed.matchedCount)return 'pending';
  await db.collection('bookings').updateOne({_id:new ObjectId(transaction.bookingId),paymentTransactionId:transaction.transactionId,paymentStatus:'Pending'},{$set:{paymentStatus:transaction.previousPaymentStatus==='Failed'?'Failed':'Unpaid',updatedAt:new Date()},$unset:{paymentTransactionId:''}});
 }
 return outcome;
}
legacyPayments.post('/ipn',async(req,res)=>{try{const result=await verifyAndRecord(req.body?.order_id);res.status(result==='pending'?400:200).json({ok:result!=='pending'})}catch{res.status(503).json({ok:false})}});
const callback=async(req:import('express').Request,res:import('express').Response)=>{let status:Outcome='pending',transactionId='';try{const order=gatewayId.parse(req.query.order_id||req.body?.order_id);status=await verifyAndRecord(order);const t=await db.collection('transactions').findOne({gatewayOrderId:order,environment:'sandbox'},{projection:{transactionId:1}});if(t?.transactionId)transactionId=t.transactionId}catch{/* Unknown outcomes remain locked for manual reconciliation. */}res.set('Cache-Control','no-store');const target=status==='verified'?'success':status==='fail'?'failed':status==='cancel'?'cancelled':null;res.redirect(303,target&&transactionId?`${config.CLIENT_ORIGIN}/payment/${target}?transaction=${encodeURIComponent(transactionId)}`:`${config.CLIENT_ORIGIN}/dashboard/customer/bookings?payment=pending`)};
legacyPayments.get('/callback/:outcome',callback);legacyPayments.post('/callback/:outcome',callback);
